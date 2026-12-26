-- Phoenix · database script 013 · re-runnable
-- 1. Bills: how many photos of a bill may be read. The photo is never stored, and who had what lives in the expense itself (trip_items.weights).
-- 2. News: a notification when someone else adds an expense to a trip or a shared budget. Off until a person turns it on for that one trip or budget.
-- 3. Reminders: a short text to the others in a trip or budget, on the devices where they turned notifications on. Three a day per trip or budget.

create table if not exists wealth.trip_reads (n bigint generated always as identity primary key, at timestamptz not null default now(), trip_id uuid not null references wealth.trips(id) on delete cascade, person_id uuid not null);
create index if not exists trip_reads_at on wealth.trip_reads (at);
create table if not exists wealth.follows (user_id uuid not null references auth.users(id) on delete cascade, ref uuid not null, kind text not null check (kind in ('trip', 'plan')), at timestamptz not null default now(), primary key (user_id, ref));
create index if not exists follows_ref on wealth.follows (ref);
create table if not exists wealth.reminders (id uuid primary key default gen_random_uuid(), at timestamptz not null default now(), kind text not null check (kind in ('trip', 'plan')), ref uuid not null, by_user uuid not null references auth.users(id) on delete cascade, body text not null check (length(body) between 1 and 160));
create index if not exists reminders_ref on wealth.reminders (ref, by_user, at);
alter table wealth.trip_reads enable row level security; alter table wealth.follows enable row level security; alter table wealth.reminders enable row level security;
revoke all on wealth.trip_reads, wealth.follows, wealth.reminders from public, anon, authenticated;

-- ---------- 1. may this person have a bill read now? ----------
create or replace function public.pw_trip_read(p_trip uuid, p_key text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key);
begin
  if exists (select 1 from wealth.trips t where t.id = p_trip and t.closed_at is not null) then raise exception 'This trip is finished. Reopen it to make changes.'; end if;
  perform pg_advisory_xact_lock(7013);                                                      -- counted one at a time
  delete from wealth.trip_reads r where r.at < now() - interval '2 days';
  if (select count(*) from wealth.trip_reads r where r.trip_id = p_trip and r.at > now() - interval '1 day') >= 40
    or (select count(*) from wealth.trip_reads r where r.person_id = me and r.at > now() - interval '1 hour') >= 15
    or (select count(*) from wealth.trip_reads r where r.at > now() - interval '1 day') >= 300 then raise exception 'No more bills can be read today. You can still add the items yourself.'; end if;
  insert into wealth.trip_reads (trip_id, person_id) values (p_trip, me);
  return (select jsonb_build_object('currency', t.currency) from wealth.trips t where t.id = p_trip);
end $$;
revoke all on function public.pw_trip_read(uuid, text) from public; grant execute on function public.pw_trip_read(uuid, text) to anon, authenticated;

-- ---------- 2. news ----------
create or replace function wealth._in(p_kind text, p_ref uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select wealth._allowed() and case p_kind when 'trip' then wealth._tp(p_ref, null) is not null when 'plan' then wealth._role(p_ref) is not null else false end $$;
-- The others in it who have an account. Guests of a trip have no account, so no notification can reach them.
create or replace function wealth._others(p_kind text, p_ref uuid, p_not uuid) returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  select p.user_id from wealth.trip_people p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null where p_kind = 'trip' and p.trip_id = p_ref and p.user_id is not null and p.user_id is distinct from p_not
  union select m.user_id from wealth.plan_members m where p_kind = 'plan' and m.plan_id = p_ref and m.user_id is distinct from p_not $$;
create or replace function public.pw_follow(p_kind text, p_ref uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._in(p_kind, p_ref) then raise exception 'You''re not part of this any more' using errcode = '42501'; end if;
  if p_on then insert into wealth.follows (user_id, ref, kind) values (auth.uid(), p_ref, p_kind) on conflict do nothing;
  else delete from wealth.follows f where f.user_id = auth.uid() and f.ref = p_ref; end if;
end $$;
create or replace function public.pw_follows() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(f.ref), '[]'::jsonb) from wealth.follows f where wealth._allowed() and f.user_id = auth.uid() $$;
create or replace function wealth._tell(p_body jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'pw_cron_key')));
exception when others then null;   -- a notification that fails must never lose what was being saved
end $$;
create or replace function wealth._trip_news() returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid := (select p.user_id from wealth.trip_people p where p.id = new.by_person);
begin
  if new.deleted_at is null and exists (select 1 from wealth.follows f join wealth._others('trip', new.trip_id, u) o on o.user_id = f.user_id where f.ref = new.trip_id)
    then perform wealth._tell(jsonb_build_object('kind', 'trip', 'ref', new.trip_id, 'item', new.id)); end if;
  return null;
exception when others then return null;
end $$;
create or replace trigger trip_news after insert on wealth.trip_items for each row execute function wealth._trip_news();
-- A shared budget keeps a month of purchases in one document, so what's new is whatever wasn't in it before. Nothing is looked at when nobody asked for news.
create or replace function wealth._plan_news() returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid := new.updated_by; ids jsonb; was jsonb := case when tg_op = 'UPDATE' then old.body -> 'list' end;
begin
  if not exists (select 1 from wealth.follows f join wealth._others('plan', new.plan_id, u) o on o.user_id = f.user_id where f.ref = new.plan_id) then return null; end if;
  select jsonb_agg(x ->> 'id') into ids from jsonb_array_elements(new.body -> 'list') x
    where (x ->> 'amount')::numeric < 0 and coalesce(x ->> 'xfer', '') = '' and not coalesce((x ->> 'start')::boolean, false)
      and x ->> 'id' not in (select o ->> 'id' from jsonb_array_elements(coalesce(was, '[]'::jsonb)) o where o ->> 'id' is not null);
  if ids is not null then perform wealth._tell(jsonb_build_object('kind', 'plan', 'ref', new.plan_id, 'doc', new.doc_id, 'item', ids ->> 0, 'n', jsonb_array_length(ids), 'by', u)); end if;
  return null;
exception when others then return null;
end $$;
create or replace trigger plan_news after insert or update of body on wealth.docs for each row when (new.doc_id like 'tx-%') execute function wealth._plan_news();

-- ---------- 3. reminders ----------
create or replace function wealth._bell(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from wealth.push_subs s where s.user_id = p_user) $$;
-- Everyone else in it, and whether a reminder would reach them.
create or replace function public.pw_remind_who(p_kind text, p_ref uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._in(p_kind, p_ref) then raise exception 'You''re not part of this any more' using errcode = '42501'; end if;
  return coalesce(case when p_kind = 'trip'
    then (select jsonb_agg(jsonb_build_object('name', p.name, 'can', p.user_id is not null and wealth._bell(p.user_id)) order by p.added_at) from wealth.trip_people p where p.trip_id = p_ref and p.user_id is distinct from auth.uid())
    else (select jsonb_agg(jsonb_build_object('name', wealth._name(m.user_id), 'can', wealth._bell(m.user_id))) from wealth.plan_members m where m.plan_id = p_ref and m.user_id <> auth.uid()) end, '[]'::jsonb);
end $$;
create or replace function public.pw_remind(p_kind text, p_ref uuid, p_text text) returns integer language plpgsql security definer set search_path = '' as $$
declare v uuid; n int; b text := trim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
begin
  if not wealth._in(p_kind, p_ref) then raise exception 'You''re not part of this any more' using errcode = '42501'; end if;
  if length(b) not between 1 and 160 then raise exception 'Write up to 160 letters'; end if;
  select count(*) into n from wealth._others(p_kind, p_ref, auth.uid()) o where wealth._bell(o.user_id);
  if n = 0 then return 0; end if;
  perform pg_advisory_xact_lock(7014, hashtext(auth.uid()::text)); delete from wealth.reminders r where r.at < now() - interval '30 days';
  if (select count(*) from wealth.reminders r where r.ref = p_ref and r.by_user = auth.uid() and r.at > now() - interval '1 day') >= 3 then raise exception 'You sent three reminders here today. Try again tomorrow.'; end if;
  insert into wealth.reminders (kind, ref, by_user, body) values (p_kind, p_ref, auth.uid(), b) returning id into v;
  perform wealth._tell(jsonb_build_object('kind', 'remind', 'item', v)); return n;
end $$;

-- ---------- what the notification says, and to which devices: only for the function that sends it ----------
create or replace function public.pw_push_news(p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k text := p ->> 'kind'; v_ref uuid := (p ->> 'ref')::uuid; i wealth.trip_items; r wealth.reminders; t wealth.trips; x jsonb; v_by uuid; out jsonb;
begin
  if k = 'trip' then
    select * into i from wealth.trip_items a where a.trip_id = v_ref and a.id = p ->> 'item' and a.deleted_at is null; select * into t from wealth.trips a where a.id = v_ref and a.deleted_at is null;
    if i.id is null or t.id is null then return null; end if; select a.user_id into v_by from wealth.trip_people a where a.id = i.by_person;
    out := jsonb_build_object('name', t.name, 'who', (select a.name from wealth.trip_people a where a.id = i.by_person), 'payer', (select a.name from wealth.trip_people a where a.id = i.payer), 'same', i.payer = i.by_person, 'item', i.kind, 'what', i.title, 'amount', i.amount, 'currency', t.currency, 'bill', coalesce(jsonb_typeof(i.weights -> 'l') = 'array', false),
      'to', case when i.kind = 'payment' then (select a.name from wealth.trip_people a where a.trip_id = v_ref and i.split ? a.id::text limit 1) end);
  elsif k = 'plan' then
    v_by := (p ->> 'by')::uuid; select a into x from wealth.docs d, jsonb_array_elements(d.body -> 'list') a where d.plan_id = v_ref and d.doc_id = p ->> 'doc' and a ->> 'id' = p ->> 'item' limit 1; if x is null then return null; end if;
    out := (select jsonb_build_object('name', l.name, 'who', wealth._name(v_by), 'what', left(x ->> 'payee', 60), 'amount', abs((x ->> 'amount')::numeric), 'n', (p ->> 'n')::int,
      'currency', coalesce((select d.body -> 'settings' ->> 'currency' from wealth.docs d where d.plan_id = v_ref and d.doc_id = 'meta'), 'EUR')) from wealth.plans l where l.id = v_ref);
  elsif k = 'remind' then
    select * into r from wealth.reminders a where a.id = (p ->> 'item')::uuid; if r.id is null then return null; end if; v_ref := r.ref; v_by := r.by_user;
    out := jsonb_build_object('on', r.kind, 'who', wealth._name(v_by), 'text', r.body, 'name', case r.kind when 'trip' then (select a.name from wealth.trips a where a.id = v_ref) else (select a.name from wealth.plans a where a.id = v_ref) end);
  else return null; end if;
  return out || jsonb_build_object('ref', v_ref, 'targets', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'quiet', s.quiet, 'lang', s.lang,
      'part', case when k = 'trip' then coalesce((select (i.split ->> a.id::text)::bigint from wealth.trip_people a where a.trip_id = v_ref and a.user_id = s.user_id), 0) end)), '[]'::jsonb)
    from wealth.push_subs s join wealth._others(case when k = 'remind' then r.kind else k end, v_ref, v_by) o on o.user_id = s.user_id join auth.users u on u.id = s.user_id
    where exists (select 1 from wealth_admin.invites a where a.email = lower(u.email)) and (k = 'remind' or exists (select 1 from wealth.follows f where f.user_id = s.user_id and f.ref = v_ref))));
end $$;

do $$ declare f text; begin
  foreach f in array array['pw_follow(text,uuid,boolean)','pw_follows()','pw_remind_who(text,uuid)','pw_remind(text,uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon; grant execute on function public.%s to authenticated', f, f); end loop; end $$;
revoke all on function public.pw_push_news(jsonb) from public, anon, authenticated; grant execute on function public.pw_push_news(jsonb) to service_role;
revoke all on function wealth._in(text, uuid), wealth._others(text, uuid, uuid), wealth._tell(jsonb), wealth._trip_news(), wealth._plan_news(), wealth._bell(uuid) from public, anon, authenticated;

-- Which trips and budgets someone wants to hear about goes into the nightly locked copy. Reminders and photo counts don't: they're gone in days.
create or replace function wealth_backup.tables() returns text[] language sql immutable set search_path = '' as $$
  select array['auth.users','auth.identities','auth.mfa_factors','wealth_admin.settings','wealth_admin.invites','wealth_admin.admins','wealth_admin.access_requests','wealth_admin.messages','wealth_admin.backup_key',
    'wealth.plans','wealth.plan_members','wealth.plan_invites','wealth.docs','wealth.profiles','wealth.accepts','wealth.push_subs','wealth.audit','wealth.trips','wealth.trip_people','wealth.trip_keys','wealth.trip_items','wealth.trip_log','wealth.pay_keys','wealth.pays','wealth.trip_photos','wealth.follows'] $$;
