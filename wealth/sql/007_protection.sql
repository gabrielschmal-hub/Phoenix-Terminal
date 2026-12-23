-- Phoenix Wealth · database script 007 · re-runnable
-- Two-step login, sign out everywhere, one-time invitations, who accepted the terms, space per person, messages, encrypted backups, service status.
-- As before: no table is readable from the browser. Every function checks who is asking.

-- ---------- tables ----------
create table if not exists wealth.accepts (user_id uuid not null, version text not null check (version ~ '^\d{4}-\d{2}-\d{2}$'), at timestamptz not null default now(), primary key (user_id, version));
alter table wealth_admin.invites add column if not exists code text;
create table if not exists wealth_admin.backup_key (id int primary key default 1 check (id = 1), pub jsonb not null, print text not null, made_at timestamptz not null default now());
create table if not exists wealth_admin.backup_runs (id uuid primary key default gen_random_uuid(), at timestamptz not null default now(), print text, bytes bigint, sha256 text, counts jsonb, checked boolean not null default false, stored_at timestamptz, note text);
create index if not exists backup_runs_at on wealth_admin.backup_runs (at desc);
alter table wealth_admin.settings add column if not exists mb_each int not null default 5 check (mb_each between 1 and 500);
alter table wealth_admin.invites add column if not exists mb int check (mb between 1 and 500);          -- more (or less) space for one person
create table if not exists wealth_admin.messages (id uuid primary key default gen_random_uuid(), at timestamptz not null default now(), user_id uuid, email text not null, body text not null check (length(body) between 1 and 2000), done_at timestamptz);
alter table wealth_admin.messages enable row level security; revoke all on wealth_admin.messages from public, anon, authenticated;
alter table wealth.accepts enable row level security; alter table wealth_admin.backup_key enable row level security; alter table wealth_admin.backup_runs enable row level security;
revoke all on wealth.accepts, wealth_admin.backup_key, wealth_admin.backup_runs from public, anon, authenticated;

-- ---------- who may come in ----------
-- ok: fine. no: not on the list. out: this device was signed out from another one. code: two-step login is on and the code is still missing.
create or replace function wealth._gate() returns text language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or not exists (select 1 from wealth_admin.invites a where a.email = wealth._email()) then 'no'
    when auth.jwt() ->> 'session_id' is not null and not exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid()) then 'out'
    when coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then 'code'
    else 'ok' end $$;
create or replace function wealth._allowed() returns boolean language sql stable security definer set search_path = '' as $$ select wealth._gate() = 'ok' $$;
create or replace function public.pw_gate() returns text language sql stable security definer set search_path = '' as $$ select wealth._gate() $$;
revoke all on function wealth._gate() from public, anon, authenticated;

-- ---------- invitations: the first sign-up needs the one-time code in the link Gabriel sends ----------
create or replace function wealth_admin.new_code() returns text language sql volatile set search_path = '' as $$ select substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 20) $$;
update wealth_admin.invites i set code = wealth_admin.new_code() where i.code is null and not exists (select 1 from auth.users u where lower(u.email) = i.email);
create or replace function wealth_admin.guard_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare e text := lower(coalesce(new.email, '')); c text; found_ boolean;
begin
  select i.code, true into c, found_ from wealth_admin.invites i where i.email = e;
  if found_ is null then
    if (select signups_open from wealth_admin.settings where id = 1) then return new; end if;
    raise exception 'SIGNUPS_CLOSED: Phoenix Wealth is not open to new sign-ups right now';
  end if;
  if c is not null and c is distinct from (new.raw_user_meta_data ->> 'invite') then raise exception 'INVITE_CODE: open the link from Gabriel to create this account'; end if;
  update wealth_admin.invites i set code = null where i.email = e;          -- used up
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite';
  return new;
end $$;
-- Access goes by e-mail address, so an account can't change its address to someone else's.
create or replace function wealth_admin.guard_email() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(coalesce(new.email, '')) is distinct from lower(coalesce(old.email, '')) then raise exception 'EMAIL_LOCKED: ask Gabriel to change your e-mail address'; end if;
  return new;
end $$;
drop trigger if exists wealth_guard_email on auth.users;
create trigger wealth_guard_email before update of email on auth.users for each row execute function wealth_admin.guard_email();
revoke all on function wealth_admin.new_code(), wealth_admin.guard_signup(), wealth_admin.guard_email() from public, anon, authenticated;

-- ---------- space per person ----------
-- What someone takes up: the budgets they own and the trips they made, as really stored. Past versions kept for 30 days aren't counted.
create or replace function wealth._used(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(pg_column_size(d.body) + 80) from wealth.docs d join wealth.plan_members m on m.plan_id = d.plan_id and m.role = 'owner' and m.user_id = p_user), 0)
    + coalesce((select sum(pg_column_size(i)) from wealth.trip_items i join wealth.trips t on t.id = i.trip_id and t.owner = p_user and t.deleted_at is null where i.deleted_at is null), 0) $$;
create or replace function wealth._space(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select i.mb from wealth_admin.invites i join auth.users u on lower(u.email) = i.email where u.id = p_user), (select s.mb_each from wealth_admin.settings s where s.id = 1), 5)::bigint * 1048576 $$;
-- Over the limit nothing may grow. Making something smaller or removing it always works.
create or replace function wealth._docs_room() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid := (select m.user_id from wealth.plan_members m where m.plan_id = new.plan_id and m.role = 'owner' limit 1); n int;
begin
  select pg_column_size(d.body) into n from wealth.docs d where d.plan_id = new.plan_id and d.doc_id = new.doc_id;
  if tg_op = 'UPDATE' and n <= pg_column_size(old.body) then return null; end if;
  if wealth._used(o) > wealth._space(o) then raise exception 'STORAGE_FULL'; end if;
  return null;
end $$;
create or replace function wealth._trip_room() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid := (select t.owner from wealth.trips t where t.id = new.trip_id);
begin
  if new.deleted_at is not null or tg_op = 'UPDATE' and pg_column_size(new) <= pg_column_size(old) + 16 then return null; end if;
  if wealth._used(o) > wealth._space(o) then raise exception 'The person who made this trip has no space left. Ask them to make some.'; end if;
  return null;
end $$;
drop trigger if exists docs_room on wealth.docs; create trigger docs_room after insert or update of body on wealth.docs for each row execute function wealth._docs_room();
drop trigger if exists trip_room on wealth.trip_items; create trigger trip_room after insert or update on wealth.trip_items for each row execute function wealth._trip_room();
revoke all on function wealth._used(uuid), wealth._space(uuid), wealth._docs_room(), wealth._trip_room() from public, anon, authenticated;

-- ---------- messages: how people reach whoever runs the service, without an address on the page ----------
create or replace function wealth_admin.tell(p_kind text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := jsonb_build_object('kind', p_kind),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'pw_cron_key')));
exception when others then null;   -- a notice that fails must never lose the message
end $$;
revoke all on function wealth_admin.tell(text) from public, anon, authenticated;
create or replace function public.pw_message(p_text text, p_email text default null) returns void language plpgsql security definer set search_path = '' as $$
declare e text := case when auth.uid() is not null then wealth._email() else lower(trim(coalesce(p_email, ''))) end;
begin
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address, so you can get an answer'; end if;
  if length(trim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'Write a message of up to 2,000 letters'; end if;
  if (select count(*) from wealth_admin.messages m where m.at > now() - interval '1 hour') >= 20 or (select count(*) from wealth_admin.messages m where m.email = e and m.at > now() - interval '1 day') >= 5 then raise exception 'Too many messages right now. Try again later.'; end if;
  insert into wealth_admin.messages (user_id, email, body) values (auth.uid(), e, trim(p_text));
  if (select count(*) from wealth_admin.messages m where m.at > now() - interval '10 minutes') = 1 then perform wealth_admin.tell('message'); end if;
end $$;

-- ---------- me: also what I accepted and whether two-step login is on ----------
create or replace function public.pw_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return jsonb_build_object('name', (select p.name from wealth.profiles p where p.user_id = auth.uid()), 'admin', wealth._admin(),
    'accepted', (select max(a.version) from wealth.accepts a where a.user_id = auth.uid()),
    'codes', (select count(*) from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'),
    'used', wealth._used(auth.uid()), 'space', wealth._space(auth.uid()),
    'messages', case when wealth._admin() then (select count(*) from wealth_admin.messages m where m.done_at is null) else 0 end,
    'waiting', case when wealth._admin() then (select count(*) from wealth_admin.access_requests r where r.declined_at is null) else 0 end);
end $$;
create or replace function public.pw_accept(p_version text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  insert into wealth.accepts (user_id, version) values (auth.uid(), p_version) on conflict do nothing;
end $$;

-- ---------- admin ----------
create or replace function public.pw_admin_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'name', r.name, 'note', r.note, 'at', r.at, 'via', case when r.via is not null then wealth._name(r.via) end) order by r.at), '[]') from wealth_admin.access_requests r where r.declined_at is null),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'joined', u.id is not null, 'code', case when u.id is null then i.code end, 'name', (select p.name from wealth.profiles p where p.user_id = u.id),
        'seen', greatest(u.last_sign_in_at, (select max(s.refreshed_at) at time zone 'utc' from auth.sessions s where s.user_id = u.id)),
        'codes', (select count(*) from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
        'used', case when u.id is not null then wealth._used(u.id) end, 'space', coalesce(i.mb, (select s.mb_each from wealth_admin.settings s where s.id = 1)),
        'admin', exists (select 1 from wealth_admin.admins a where a.user_id = u.id)) order by i.added_at), '[]') from wealth_admin.invites i left join auth.users u on lower(u.email) = i.email));
end $$;
create or replace function public.pw_admin_set(p_email text, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(p_email)); t uuid := (select u.id from auth.users u where lower(u.email) = lower(trim(p_email)));
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  if p_action = 'approve' then insert into wealth_admin.invites (email, code) values (e, case when t is null then wealth_admin.new_code() end) on conflict do nothing; delete from wealth_admin.access_requests r where r.email = e;
  elsif p_action = 'decline' then update wealth_admin.access_requests r set declined_at = now() where r.email = e;
  elsif p_action = 'remove' then
    if exists (select 1 from wealth_admin.admins a where a.user_id = t) then raise exception 'You can''t block an admin'; end if;
    delete from wealth_admin.invites i where i.email = e;
  elsif p_action = 'codes_off' then                                         -- they lost the phone with their codes
    if t is null then raise exception 'No account with that e-mail'; end if;
    if t = auth.uid() then raise exception 'Turn off your own two-step login in Your account'; end if;
    delete from auth.mfa_factors f where f.user_id = t; delete from auth.sessions s where s.user_id = t;
  elsif p_action ~ '^mb:[0-9]{1,3}$' then                                  -- space for this person; mb:0 goes back to everyone's amount
    update wealth_admin.invites i set mb = nullif(substr(p_action, 4)::int, 0) where i.email = e;
  else raise exception 'unknown action'; end if;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), null, 'admin', p_action || ' ' || e);
end $$;
create or replace function public.pw_admin_space(p_mb int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_mb is null or p_mb not between 1 and 500 then raise exception 'Choose between 1 and 500 MB'; end if;
  update wealth_admin.settings s set mb_each = p_mb where s.id = 1;
end $$;
create or replace function public.pw_admin_done(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update wealth_admin.messages m set done_at = now() where m.id = p_id;
end $$;
-- How full the free plan is and how the backups are doing. Counts only, nothing about anyone's money.
create or replace function public.pw_admin_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object('db', pg_database_size(current_database()), 'db_max', 500 * 1024 * 1024,
    'people', (select count(*) from auth.users u where exists (select 1 from wealth_admin.invites i where i.email = lower(u.email))),
    'others', (select count(*) from auth.users u where not exists (select 1 from wealth_admin.invites i where i.email = lower(u.email))),
    'active', (select count(distinct s.user_id) from auth.sessions s where coalesce(s.refreshed_at at time zone 'utc', s.created_at) > now() - interval '30 days'),
    'plans', (select count(*) from wealth.plans), 'trips', (select count(*) from wealth.trips where deleted_at is null),
    'mb_each', (select s.mb_each from wealth_admin.settings s where s.id = 1),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'at', m.at, 'email', m.email, 'body', m.body) order by m.at), '[]') from wealth_admin.messages m where m.done_at is null),
    'key', (select jsonb_build_object('print', k.print, 'at', k.made_at) from wealth_admin.backup_key k),
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) - 'sha256' order by r.at desc), '[]') from (select * from wealth_admin.backup_runs b order by b.at desc limit 5) r),
    'good', (select max(b.stored_at) from wealth_admin.backup_runs b where b.checked), 'kept', (select count(*) from wealth_admin.backup_runs b where b.stored_at > now() - interval '30 days'));
end $$;

-- ---------- encrypted backups ----------
-- The lock (public key) is kept here; the key that opens a backup is made on the admin's own device and never sent.
create or replace function public.pw_backup_key_set(p_pub jsonb, p_print text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_pub ->> 'kty' is distinct from 'EC' or p_pub ->> 'crv' is distinct from 'P-256' or length(p_pub ->> 'x') <> 43 or length(p_pub ->> 'y') <> 43 or p_pub ? 'd' or p_print !~ '^[0-9A-F]{8}$' then raise exception 'That is not a backup lock'; end if;
  insert into wealth_admin.backup_key (id, pub, print) values (1, jsonb_build_object('kty', 'EC', 'crv', 'P-256', 'x', p_pub ->> 'x', 'y', p_pub ->> 'y'), p_print) on conflict (id) do update set pub = excluded.pub, print = excluded.print, made_at = now();
  insert into wealth.audit (user_id, action, detail) values (auth.uid(), 'backup_key', p_print);
end $$;
create or replace function wealth_backup.tables() returns text[] language sql immutable set search_path = '' as $$
  select array['auth.users','auth.identities','auth.mfa_factors','wealth_admin.settings','wealth_admin.invites','wealth_admin.admins','wealth_admin.access_requests','wealth_admin.messages','wealth_admin.backup_key',
    'wealth.plans','wealth.plan_members','wealth.plan_invites','wealth.docs','wealth.profiles','wealth.accepts','wealth.push_subs','wealth.audit','wealth.trips','wealth.trip_people','wealth.trip_keys','wealth.trip_items','wealth.trip_log'] $$;
create or replace function wealth_backup.print(p_rows jsonb) returns text language sql immutable set search_path = '' as $$ select md5(coalesce(string_agg(md5(r::text), '' order by md5(r::text)), '')) from jsonb_array_elements(p_rows) r $$;
create or replace function public.pw_backup_dump() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t text; r jsonb; tabs jsonb := '{}'; prints jsonb := '{}'; counts jsonb := '{}'; k wealth_admin.backup_key;
begin
  select * into k from wealth_admin.backup_key where id = 1;
  if k.id is null then return jsonb_build_object('skip', 'no key'); end if;
  if exists (select 1 from wealth_admin.backup_runs b where b.checked and b.stored_at > now() - interval '20 hours') then return jsonb_build_object('skip', 'done already'); end if;
  foreach t in array wealth_backup.tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from %s x', t) into r;
    tabs := tabs || jsonb_build_object(t, r); prints := prints || jsonb_build_object(t, wealth_backup.print(r)); counts := counts || jsonb_build_object(t, jsonb_array_length(r));
  end loop;
  return jsonb_build_object('pub', k.pub, 'print', k.print, 'counts', counts, 'data', jsonb_build_object('v', 1, 'app', 'Phoenix Wealth', 'at', now(), 'prints', prints, 'tables', tabs));
end $$;
-- Puts a finished copy back into empty look-alike tables and compares every row with what was taken.
create or replace function public.pw_backup_drill(p_data jsonb) returns text language plpgsql volatile security definer set search_path = '' as $$
declare t text; r jsonb; n int := 0;
begin
  foreach t in array wealth_backup.tables() loop
    if p_data -> 'tables' -> t is null then return 'missing ' || t; end if;
    execute 'drop table if exists pg_temp.drill'; execute format('create temp table drill (like %s) on commit drop', t);
    execute format('insert into pg_temp.drill select * from jsonb_populate_recordset(null::pg_temp.drill, $1)') using p_data -> 'tables' -> t;
    execute 'select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from pg_temp.drill x' into r;
    if wealth_backup.print(r) is distinct from p_data -> 'prints' ->> t then return 'different ' || t; end if;
    n := n + 1;
  end loop;
  execute 'drop table if exists pg_temp.drill';
  return 'ok';
end $$;
create or replace function public.pw_backup_log(p_id uuid, p_run jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  if v is null then insert into wealth_admin.backup_runs (print, bytes, sha256, counts, checked, note) values (p_run ->> 'print', (p_run ->> 'bytes')::bigint, p_run ->> 'sha256', p_run -> 'counts', coalesce((p_run ->> 'checked')::boolean, false), left(p_run ->> 'note', 200)) returning id into v;
  else update wealth_admin.backup_runs b set stored_at = case when p_run ->> 'sha256' = b.sha256 then now() end, note = left(p_run ->> 'note', 200) where b.id = v and b.stored_at is null; end if;
  return v;
end $$;
-- The shared key between /api/backup and the backup function. It only fetches locked copies.
create or replace function public.pw_push_config() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(substr(s.name, 4), s.decrypted_secret) from vault.decrypted_secrets s where s.name in ('pw_vapid_public', 'pw_vapid_private', 'pw_cron_key', 'pw_backup_key') $$;
-- Every morning: tell the admin's devices if last night's copy isn't there.
create or replace function wealth_backup.watch() returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from wealth_admin.backup_key k where k.made_at < now() - interval '30 hours') then return 'not set up'; end if;
  if exists (select 1 from wealth_admin.backup_runs b where b.checked and b.stored_at > now() - interval '30 hours') then return 'fine'; end if;
  perform net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"backup"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'pw_cron_key')));
  return 'told';
end $$;
select cron.schedule('wealth-backup-watch', '30 7 * * *', 'select wealth_backup.watch()');
revoke all on function wealth_backup.tables(), wealth_backup.print(jsonb), wealth_backup.watch() from public, anon, authenticated;

create or replace function public.pw_push_targets(p_kind text) returns table (endpoint text, p256dh text, auth text, user_id uuid, quiet boolean) language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth, s.user_id, s.quiet from wealth.push_subs s join auth.users u on u.id = s.user_id
  where exists (select 1 from wealth_admin.invites i where i.email = lower(u.email))
    and ((p_kind = 'weekly' and s.weekly) or (p_kind = 'monthly' and s.monthly) or (p_kind = 'quarterly' and s.quarterly) or (p_kind in ('access', 'backup', 'message') and exists (select 1 from wealth_admin.admins a where a.user_id = s.user_id))) $$;

-- ---------- deleting an account also removes what was accepted and the notes about that person ----------
create or replace function public.pw_delete_account() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e text := wealth._email(); solo uuid[];
begin
  if me is null or wealth._gate() in ('out', 'code') then raise exception 'sign in first' using errcode = '42501'; end if;
  if exists (select 1 from wealth_admin.admins a where a.user_id = me) then raise exception 'The admin account can''t be deleted from the app'; end if;
  if exists (select 1 from wealth.plan_members m where m.user_id = me and m.role = 'owner' and exists (select 1 from wealth.plan_members o where o.plan_id = m.plan_id and o.user_id <> me))
    then raise exception 'You own a plan other people use. Make someone else the owner first, or remove them.'; end if;
  solo := array(select m.plan_id from wealth.plan_members m where m.user_id = me and m.role = 'owner');
  delete from wealth.plans p where p.id = any(solo);                       -- documents, members and invitations go with it
  delete from wealth.plan_members m where m.user_id = me;
  delete from wealth.plan_invites i where i.email = e;
  update wealth.trips t set owner = o.user_id from (select distinct on (p.trip_id) p.trip_id, p.user_id from wealth.trip_people p where p.user_id is not null and p.user_id <> me order by p.trip_id, p.added_at) o where o.trip_id = t.id and t.owner = me;
  delete from wealth.trips t where t.owner = me;
  update wealth.trip_people p set user_id = null where p.user_id = me;
  delete from wealth.push_subs s where s.user_id = me; delete from wealth.profiles p where p.user_id = me; delete from wealth.accepts a where a.user_id = me;
  delete from wealth_admin.invites i where i.email = e; delete from wealth_admin.access_requests r where r.email = e; delete from wealth_admin.messages m where m.email = e or m.user_id = me;
  delete from wealth.audit a where a.user_id = me or position(e in a.detail) > 0;
  insert into wealth.audit (action, detail) values ('delete_account', '');
  delete from auth.users u where u.id = me;
end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array['pw_gate()','pw_me()','pw_accept(text)','pw_admin_people()','pw_admin_set(text,text)','pw_admin_status()','pw_admin_space(int)','pw_admin_done(uuid)','pw_backup_key_set(jsonb,text)','pw_delete_account()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['pw_push_config()','pw_push_targets(text)','pw_backup_dump()','pw_backup_drill(jsonb)','pw_backup_log(uuid,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  revoke all on function public.pw_message(text,text) from public; grant execute on function public.pw_message(text,text) to anon, authenticated;
end $$;

-- ---------- housekeeping, with the hourly copy ----------
create or replace function wealth_backup.take_v2() returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into wealth_backup.docs (plan_id, doc_id, rev, body) select d.plan_id, d.doc_id, d.rev, d.body from wealth.docs d on conflict (plan_id, doc_id, rev) do nothing;
  get diagnostics n = row_count;
  delete from wealth_backup.docs s where s.taken_at < now() - interval '30 days'
    and (exists (select 1 from wealth_backup.docs t where t.plan_id = s.plan_id and t.doc_id = s.doc_id and t.rev > s.rev) or not exists (select 1 from wealth.plans p where p.id = s.plan_id));
  delete from wealth.trip_log l where l.at < now() - interval '30 days';
  delete from wealth.trip_items i where i.deleted_at < now() - interval '30 days';
  delete from wealth.trips t where t.deleted_at < now() - interval '30 days';
  delete from wealth.audit a where a.at < now() - interval '1 year';
  delete from wealth_admin.access_requests r where r.declined_at < now() - interval '90 days' or r.at < now() - interval '1 year';
  delete from wealth_admin.messages m where m.done_at < now() - interval '90 days' or m.at < now() - interval '1 year';
  delete from wealth_admin.backup_runs b where b.at < now() - interval '90 days';
  return n;
end $$;
revoke all on function wealth_backup.take_v2() from public, anon, authenticated;
