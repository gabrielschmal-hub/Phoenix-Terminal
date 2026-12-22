-- Phoenix Wealth · database script 006 · re-runnable
-- Trips and groups: people share expenses without sharing a budget.
-- A trip lives in its own tables and never refers to a plan. Two ways in: an account that is in the trip, or a guest key
-- made when someone opens the trip's private link and picks a name. A guest key opens that one trip and nothing else.
-- As everywhere: no table is readable from the browser, and every function checks who is asking.

create table if not exists wealth.trips (
  id uuid primary key default gen_random_uuid(), name text not null check (length(name) between 1 and 60),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'), photo text not null default '' check (photo ~ '^[a-z]{0,20}$'),
  owner uuid not null, link text not null unique default replace(gen_random_uuid()::text, '-', ''), rev integer not null default 1,
  created_at timestamptz not null default now(), closed_at timestamptz, deleted_at timestamptz);
create table if not exists wealth.trip_people (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references wealth.trips(id) on delete cascade,
  name text not null check (length(name) between 1 and 40), user_id uuid, added_at timestamptz not null default clock_timestamp());
create unique index if not exists trip_people_name on wealth.trip_people (trip_id, lower(name));
create unique index if not exists trip_people_user on wealth.trip_people (trip_id, user_id) where user_id is not null;
create index if not exists trip_people_by_user on wealth.trip_people (user_id) where user_id is not null;
create table if not exists wealth.trip_keys (hash text primary key, person_id uuid not null references wealth.trip_people(id) on delete cascade, created_at timestamptz not null default now());
create index if not exists trip_keys_person on wealth.trip_keys (person_id);
create table if not exists wealth.trip_items (
  trip_id uuid not null references wealth.trips(id) on delete cascade, id text not null check (id ~ '^[A-Za-z0-9_-]{6,40}$'),
  kind text not null check (kind in ('expense','payment')), title text not null check (length(title) between 1 and 80), day date not null,
  amount bigint not null check (amount between 1 and 100000000000), payer uuid not null references wealth.trip_people(id),
  split jsonb not null, mode text not null default 'equal' check (mode in ('equal','amount','shares')), weights jsonb,
  by_person uuid, rev integer not null default 1, created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (trip_id, id));
-- What an expense said before it was changed or removed; kept 30 days.
create table if not exists wealth.trip_log (n bigint generated always as identity primary key, at timestamptz not null default now(), trip_id uuid not null references wealth.trips(id) on delete cascade, item_id text not null, by_person uuid, was jsonb not null);
create index if not exists trip_log_trip on wealth.trip_log (trip_id);
alter table wealth.trips enable row level security; alter table wealth.trip_people enable row level security; alter table wealth.trip_keys enable row level security;
alter table wealth.trip_items enable row level security; alter table wealth.trip_log enable row level security;
revoke all on wealth.trips, wealth.trip_people, wealth.trip_keys, wealth.trip_items, wealth.trip_log from public, anon, authenticated;

-- ---------- helpers ----------
create or replace function wealth._khash(p text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
-- Who is asking, as a person in this trip. Null means no access.
create or replace function wealth._tp(p_trip uuid, p_key text) returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from wealth.trip_people p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null
  where p.trip_id = p_trip and case when p_key is not null then p.user_id is null and exists (select 1 from wealth.trip_keys k where k.person_id = p.id and k.hash = wealth._khash(p_key))
    else p.user_id = auth.uid() and wealth._allowed() end $$;
create or replace function wealth._tp_or_fail(p_trip uuid, p_key text) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := wealth._tp(p_trip, p_key);
begin if v is null then raise exception 'no access to this trip' using errcode = '42501'; end if; return v; end $$;
create or replace function wealth._trip_open(p_trip uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from wealth.trips t where t.id = p_trip for update;            -- one change at a time per trip
  if exists (select 1 from wealth.trips t where t.id = p_trip and t.closed_at is not null) then raise exception 'This trip is finished. Reopen it to make changes.'; end if;
end $$;
create or replace function wealth._trip_item(i wealth.trip_items) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'day', i.day, 'amount', i.amount, 'payer', i.payer, 'split', i.split, 'mode', i.mode, 'weights', i.weights, 'by', i.by_person, 'rev', i.rev, 'at', i.created_at) $$;
revoke all on function wealth._khash(text), wealth._tp(uuid,text), wealth._tp_or_fail(uuid,text), wealth._trip_open(uuid), wealth._trip_item(wealth.trip_items) from public, anon, authenticated;

-- ---------- with an account ----------
create or replace function public.pw_trips() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'currency', t.currency, 'photo', t.photo, 'rev', t.rev, 'closed', t.closed_at is not null, 'owner', t.owner = auth.uid(), 'me', p.id, 'at', t.created_at,
      'people', (select count(*) from wealth.trip_people x where x.trip_id = t.id),
      'spent', (select coalesce(sum(i.amount), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null and i.kind = 'expense'),
      'balance', (select coalesce(sum(case when i.payer = p.id then i.amount else 0 end - coalesce((i.split ->> p.id::text)::bigint, 0)), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null)) order by t.closed_at is not null, t.created_at desc), '[]'::jsonb)
    from wealth.trip_people p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null where p.user_id = auth.uid());
end $$;
create or replace function public.pw_trip_new(p_name text, p_currency text, p_photo text, p_people text[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; n text; mine text := left(wealth._name(auth.uid()), 40);
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 60 then raise exception 'Give the trip a name of up to 60 letters'; end if;
  if (select count(*) from wealth.trips t where t.owner = auth.uid() and t.deleted_at is null) >= 100 then raise exception 'You have 100 trips. Delete an old one first.'; end if;
  if coalesce(array_length(p_people, 1), 0) > 39 then raise exception 'A trip can have up to 40 people'; end if;
  insert into wealth.trips (name, currency, photo, owner) values (trim(p_name), upper(coalesce(p_currency, 'EUR')), coalesce(p_photo, ''), auth.uid()) returning id into v;
  insert into wealth.trip_people (trip_id, name, user_id) values (v, mine, auth.uid());
  foreach n in array coalesce(p_people, '{}') loop
    n := trim(n); if n = '' then continue; end if;
    if length(n) > 40 then raise exception 'Names can have up to 40 letters'; end if;
    insert into wealth.trip_people (trip_id, name) values (v, n) on conflict do nothing;
  end loop;
  return v;
end $$;
-- The person who made the trip: rename, photo, finish, reopen, delete, new link.
create or replace function public.pw_trip_set(p_trip uuid, p_action text, p_value text default null) returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if wealth._tp(p_trip, null) is null or not exists (select 1 from wealth.trips t where t.id = p_trip and t.owner = auth.uid()) then raise exception 'Only the person who made this trip can do that' using errcode = '42501'; end if;
  if p_action = 'rename' then
    if length(trim(coalesce(p_value, ''))) not between 1 and 60 then raise exception 'Use a name of 1 to 60 letters'; end if;
    update wealth.trips t set name = trim(p_value) where t.id = p_trip;
  elsif p_action = 'photo' then update wealth.trips t set photo = coalesce(p_value, '') where t.id = p_trip;
  elsif p_action = 'close' then update wealth.trips t set closed_at = now() where t.id = p_trip;
  elsif p_action = 'reopen' then update wealth.trips t set closed_at = null where t.id = p_trip;
  elsif p_action = 'delete' then update wealth.trips t set deleted_at = now() where t.id = p_trip;
  elsif p_action = 'newlink' then     -- the old link stops working and every guest has to come in again through the new one
    update wealth.trips t set link = replace(gen_random_uuid()::text, '-', '') where t.id = p_trip returning t.link into v;
    delete from wealth.trip_keys k using wealth.trip_people p where p.id = k.person_id and p.trip_id = p_trip;
  else raise exception 'unknown action'; end if;
  update wealth.trips t set rev = t.rev + 1 where t.id = p_trip;
  insert into wealth.audit (user_id, action, detail) values (auth.uid(), 'trip', p_action || ' ' || p_trip::text);
  return v;
end $$;

-- ---------- through the private link ----------
create or replace function public.pw_trip_peek(p_link text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'photo', t.photo, 'closed', t.closed_at is not null,
    'mine', (select p.id from wealth.trip_people p where p.trip_id = t.id and p.user_id = auth.uid() and auth.uid() is not null),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'free', p.user_id is null) order by p.added_at) from wealth.trip_people p where p.trip_id = t.id))
  from wealth.trips t where t.link = p_link and t.deleted_at is null $$;
-- Pick a name on the list or add your own. With an account the trip joins your account; without one you get a key for this trip only.
create or replace function public.pw_trip_join(p_link text, p_person uuid default null, p_name text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t wealth.trips; v uuid := p_person; k text; acc boolean := wealth._allowed();
begin
  select * into t from wealth.trips x where x.link = p_link and x.deleted_at is null for update;
  if t.id is null then raise exception 'This link doesn''t work any more. Ask your friend for a new one.'; end if;
  if acc then select p.id into v from wealth.trip_people p where p.trip_id = t.id and p.user_id = auth.uid(); if v is not null then return jsonb_build_object('trip', t.id, 'me', v); end if; v := p_person; end if;
  if v is not null then
    if not exists (select 1 from wealth.trip_people p where p.id = v and p.trip_id = t.id and p.user_id is null) then raise exception 'That name belongs to someone with an account. Pick another or add yours.'; end if;
  else
    if length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Type your name'; end if;
    if t.closed_at is not null then raise exception 'This trip is finished, so nobody new can be added.'; end if;
    if (select count(*) from wealth.trip_people p where p.trip_id = t.id) >= 40 then raise exception 'A trip can have up to 40 people'; end if;
    if exists (select 1 from wealth.trip_people p where p.trip_id = t.id and lower(p.name) = lower(trim(p_name))) then raise exception 'That name is already on the list. Pick it, or add an initial.'; end if;
    insert into wealth.trip_people (trip_id, name) values (t.id, trim(p_name)) returning id into v;
    update wealth.trips x set rev = x.rev + 1 where x.id = t.id;
  end if;
  if acc then
    update wealth.trip_people p set user_id = auth.uid() where p.id = v; delete from wealth.trip_keys x where x.person_id = v;
    update wealth.trips x set rev = x.rev + 1 where x.id = t.id;
    return jsonb_build_object('trip', t.id, 'me', v);
  end if;
  if (select count(*) from wealth.trip_keys x where x.person_id = v) >= 10 then delete from wealth.trip_keys x where x.hash in (select y.hash from wealth.trip_keys y where y.person_id = v order by y.created_at limit 1); end if;
  k := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into wealth.trip_keys (hash, person_id) values (wealth._khash(k), v);
  return jsonb_build_object('trip', t.id, 'me', v, 'key', k);
end $$;

-- ---------- in a trip, with either ----------
create or replace function public.pw_trip_get(p_trip uuid, p_key text default null, p_rev integer default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key); t wealth.trips;
begin
  select * into t from wealth.trips x where x.id = p_trip;
  if t.rev = p_rev then return jsonb_build_object('same', true, 'rev', t.rev); end if;
  return jsonb_build_object('id', t.id, 'name', t.name, 'currency', t.currency, 'photo', t.photo, 'rev', t.rev, 'closed', t.closed_at is not null, 'link', t.link, 'me', me, 'owner', p_key is null and t.owner = auth.uid(),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'account', p.user_id is not null, 'joined', p.user_id is not null or exists (select 1 from wealth.trip_keys k where k.person_id = p.id)) order by p.added_at) from wealth.trip_people p where p.trip_id = p_trip),
    'items', (select coalesce(jsonb_agg(wealth._trip_item(i) order by i.day desc, i.created_at desc), '[]'::jsonb) from wealth.trip_items i where i.trip_id = p_trip and i.deleted_at is null));
end $$;
-- Save an expense or a payment. Its parts must add up to the amount exactly, and everyone in it must be in the trip.
create or replace function public.pw_trip_item(p_trip uuid, p_key text, p_item jsonb, p_rev integer default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key); cur wealth.trip_items; v_amount bigint; v_split jsonb := p_item -> 'split'; v_sum numeric; v_payer uuid; r wealth.trip_items;
begin
  perform wealth._trip_open(p_trip);
  if length(p_item::text) > 12000 or jsonb_typeof(v_split) is distinct from 'object' or v_split = '{}'::jsonb then raise exception 'That expense isn''t complete'; end if;
  select * into cur from wealth.trip_items i where i.trip_id = p_trip and i.id = p_item ->> 'id';
  if cur.id is not null and cur.rev <> p_rev then return jsonb_build_object('ok', false, 'item', case when cur.deleted_at is null then wealth._trip_item(cur) end); end if;
  if cur.id is null and p_rev <> 0 then return jsonb_build_object('ok', false, 'item', null); end if;
  if cur.id is null and (select count(*) from wealth.trip_items i where i.trip_id = p_trip) >= 3000 then raise exception 'This trip has 3,000 expenses. Start a new one.'; end if;
  v_amount := (p_item ->> 'amount')::bigint; v_payer := (p_item ->> 'payer')::uuid;
  if exists (select 1 from jsonb_each_text(v_split) s where s.value !~ '^[0-9]{1,12}$') then raise exception 'Every part has to be zero or more'; end if;
  select sum(s.value::numeric) into v_sum from jsonb_each_text(v_split) s;
  if v_amount is null or v_sum <> v_amount then raise exception 'The parts don''t add up to the total'; end if;
  if exists (select 1 from jsonb_object_keys(v_split) k where not exists (select 1 from wealth.trip_people p where p.trip_id = p_trip and p.id::text = k))
    or not exists (select 1 from wealth.trip_people p where p.trip_id = p_trip and p.id = v_payer) then raise exception 'Someone in this expense isn''t in the trip'; end if;
  if p_item ->> 'kind' = 'payment' and ((select count(*) from jsonb_object_keys(v_split)) <> 1 or v_split ? v_payer::text) then raise exception 'A payment goes from one person to another'; end if;
  if cur.id is not null then insert into wealth.trip_log (trip_id, item_id, by_person, was) values (p_trip, cur.id, me, wealth._trip_item(cur)); end if;
  insert into wealth.trip_items (trip_id, id, kind, title, day, amount, payer, split, mode, weights, by_person)
    values (p_trip, p_item ->> 'id', p_item ->> 'kind', trim(p_item ->> 'title'), (p_item ->> 'day')::date, v_amount, v_payer, v_split, coalesce(p_item ->> 'mode', 'equal'), p_item -> 'weights', me)
    on conflict (trip_id, id) do update set kind = excluded.kind, title = excluded.title, day = excluded.day, amount = excluded.amount, payer = excluded.payer, split = excluded.split, mode = excluded.mode, weights = excluded.weights, rev = wealth.trip_items.rev + 1, updated_at = now(), deleted_at = null
    returning * into r;
  update wealth.trips t set rev = t.rev + 1 where t.id = p_trip;
  return jsonb_build_object('ok', true, 'item', wealth._trip_item(r));
end $$;
create or replace function public.pw_trip_item_del(p_trip uuid, p_key text, p_id text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key);
begin
  perform wealth._trip_open(p_trip);
  insert into wealth.trip_log (trip_id, item_id, by_person, was) select p_trip, i.id, me, wealth._trip_item(i) from wealth.trip_items i where i.trip_id = p_trip and i.id = p_id and i.deleted_at is null;
  update wealth.trip_items i set deleted_at = now(), rev = i.rev + 1 where i.trip_id = p_trip and i.id = p_id and i.deleted_at is null;
  update wealth.trips t set rev = t.rev + 1 where t.id = p_trip;
end $$;
create or replace function public.pw_trip_person(p_trip uuid, p_key text, p_action text, p_person uuid default null, p_name text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key); own boolean := p_key is null and exists (select 1 from wealth.trips t where t.id = p_trip and t.owner = auth.uid()); v uuid := p_person; nm text := trim(coalesce(p_name, ''));
begin
  perform wealth._trip_open(p_trip);
  if p_action in ('add', 'rename') then
    if length(nm) not between 1 and 40 then raise exception 'Use a name of 1 to 40 letters'; end if;
    if exists (select 1 from wealth.trip_people p where p.trip_id = p_trip and lower(p.name) = lower(nm) and p.id is distinct from p_person) then raise exception 'That name is already on the list'; end if;
  end if;
  if p_action = 'add' then
    if (select count(*) from wealth.trip_people p where p.trip_id = p_trip) >= 40 then raise exception 'A trip can have up to 40 people'; end if;
    insert into wealth.trip_people (trip_id, name) values (p_trip, nm) returning id into v;
  elsif p_action = 'rename' then
    if not (own or v = me) then raise exception 'You can only change your own name' using errcode = '42501'; end if;
    update wealth.trip_people p set name = nm where p.trip_id = p_trip and p.id = v;
  elsif p_action = 'remove' then
    if not (own or v = me) then raise exception 'Only the person who made this trip can remove people' using errcode = '42501'; end if;
    if exists (select 1 from wealth.trips t join wealth.trip_people p on p.user_id = t.owner and p.trip_id = t.id where t.id = p_trip and p.id = v) then raise exception 'The person who made the trip stays in it'; end if;
    if exists (select 1 from wealth.trip_items i where i.trip_id = p_trip and i.deleted_at is null and (i.payer = v or i.split ? v::text)) then raise exception 'They are part of an expense. Take them out of it first.'; end if;
    delete from wealth.trip_items i where i.trip_id = p_trip and i.deleted_at is not null and i.payer = v;
    delete from wealth.trip_people p where p.trip_id = p_trip and p.id = v;
  else raise exception 'unknown action'; end if;
  update wealth.trips t set rev = t.rev + 1 where t.id = p_trip;
  return v;
end $$;

-- ---------- grants: the last six also work without an account, but only with a valid link or key ----------
do $$ declare f text; begin
  foreach f in array array['pw_trips()','pw_trip_new(text,text,text,text[])','pw_trip_set(uuid,text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['pw_trip_peek(text)','pw_trip_join(text,uuid,text)','pw_trip_get(uuid,text,integer)','pw_trip_item(uuid,text,jsonb,integer)','pw_trip_item_del(uuid,text,text)','pw_trip_person(uuid,text,text,uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public'; execute 'grant execute on function public.' || f || ' to anon, authenticated'; end loop;
end $$;

-- ---------- deleting an account: trips only you can open go; others pass to someone with an account, and your name stays on what you paid ----------
create or replace function public.pw_delete_account() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e text := wealth._email(); solo uuid[];
begin
  if me is null then raise exception 'sign in first' using errcode = '42501'; end if;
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
  delete from wealth.push_subs s where s.user_id = me; delete from wealth.profiles p where p.user_id = me;
  delete from wealth_admin.invites i where i.email = e; delete from wealth_admin.access_requests r where r.email = e;
  insert into wealth.audit (action, detail) values ('delete_account', '');
  delete from auth.users u where u.id = me;
end $$;
revoke all on function public.pw_delete_account() from public, anon; grant execute on function public.pw_delete_account() to authenticated;

-- ---------- housekeeping, with the hourly backup: removed expenses, old versions and deleted trips go after 30 days ----------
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
  return n;
end $$;
revoke all on function wealth_backup.take_v2() from public, anon, authenticated;
