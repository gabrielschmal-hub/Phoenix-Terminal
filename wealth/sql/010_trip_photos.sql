-- Phoenix Wealth · database script 010 · re-runnable
-- A trip's own photo, uploaded by the person who made the trip. It lives in the database next to the trip, so the same rules
-- decide who sees it: the people in the trip, and whoever holds the trip's private link (they already see its name on the join page).
-- The browser makes it small and re-draws it first, which leaves out where and when it was taken; a picture that still carries that is refused here.

create table if not exists wealth.trip_photos (
  trip_id uuid primary key references wealth.trips(id) on delete cascade,
  by_user uuid not null references auth.users(id) on delete cascade,          -- goes with the account of whoever added it, even if the trip stays with the others
  ver text not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  body text not null check (length(body) between 100 and 400000), small text not null check (length(small) between 100 and 16000),   -- JPEG, as base64, twice as wide as high: the photo, and a small copy for lists
  at timestamptz not null default now());
create index if not exists trip_photos_user on wealth.trip_photos (by_user);
alter table wealth.trip_photos enable row level security;
revoke all on wealth.trip_photos from public, anon, authenticated;

-- A real JPEG without camera notes (Exif holds the place), or null.
create or replace function wealth._jpeg_ok(p text) returns boolean language plpgsql immutable set search_path = '' as $$
declare b bytea;
begin
  if p is null or p !~ '^/9j/[A-Za-z0-9+/]+={0,2}$' then return false; end if;
  b := decode(p, 'base64');
  return substring(b from length(b) - 1) = '\xffd9'::bytea and position('\x457869660000'::bytea in b) = 0 and position('\x687474703a2f2f6e732e61646f62652e636f6d2f7861702f'::bytea in b) = 0;
exception when others then return false; end $$;

-- Add, replace (p_body, p_small) or remove (both null). Only the person who made the trip.
create or replace function public.pw_trip_photo_set(p_trip uuid, p_body text default null, p_small text default null) returns text language plpgsql security definer set search_path = '' as $$
declare v text; me uuid := auth.uid(); was int;
begin
  if wealth._tp(p_trip, null) is null or not exists (select 1 from wealth.trips t where t.id = p_trip and t.owner = me) then raise exception 'Only the person who made this trip can do that' using errcode = '42501'; end if;
  perform 1 from wealth.trips t where t.id = p_trip for update;
  if p_body is null then delete from wealth.trip_photos p where p.trip_id = p_trip;
  else
    if length(p_body) > 400000 or length(coalesce(p_small, '')) > 16000 then raise exception 'This photo is too big. Try another one.'; end if;
    if not wealth._jpeg_ok(p_body) or not wealth._jpeg_ok(p_small) then raise exception 'This photo can''t be used. Try another one.'; end if;
    if (select count(*) from wealth.audit a where a.user_id = me and a.action = 'trip' and a.detail like 'cover %' and a.at > now() - interval '1 day') >= 40 then raise exception 'That''s a lot of photos for one day. Try again tomorrow.'; end if;
    was := coalesce((select length(p.body) + length(p.small) from wealth.trip_photos p where p.trip_id = p_trip), 0);
    insert into wealth.trip_photos (trip_id, by_user, body, small) values (p_trip, me, p_body, p_small)
      on conflict (trip_id) do update set by_user = excluded.by_user, ver = excluded.ver, body = excluded.body, small = excluded.small, at = now() returning ver into v;
    if length(p_body) + length(p_small) > was and wealth._used(me) > wealth._space(me) then raise exception 'There''s no space left for this photo. Delete an old trip or budget first.'; end if;
    update wealth.trips t set photo = '' where t.id = p_trip and t.photo <> '';
  end if;
  update wealth.trips t set rev = t.rev + 1 where t.id = p_trip;
  insert into wealth.audit (user_id, action, detail) values (me, 'trip', 'cover ' || p_trip::text);
  return v;
end $$;
-- The full photo: for someone in the trip (account or guest key), or with the trip's private link.
create or replace function public.pw_trip_photo(p_trip uuid, p_key text default null, p_link text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ver', p.ver, 'body', p.body) from wealth.trip_photos p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null
  where p.trip_id = p_trip and (wealth._tp(p_trip, p_key) is not null or p_link is not null and t.link = p_link) $$;

-- ---------- the trip functions, now with 'cover' (which photo) and 'small' (the small copy) ----------
create or replace function public.pw_trips() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'currency', t.currency, 'photo', t.photo, 'cover', c.ver, 'small', c.small, 'rev', t.rev, 'closed', t.closed_at is not null, 'owner', t.owner = auth.uid(), 'me', p.id, 'at', t.created_at,
      'people', (select count(*) from wealth.trip_people x where x.trip_id = t.id),
      'spent', (select coalesce(sum(i.amount), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null and i.kind = 'expense'),
      'balance', (select coalesce(sum(case when i.payer = p.id then i.amount else 0 end - coalesce((i.split ->> p.id::text)::bigint, 0)), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null)) order by t.closed_at is not null, t.created_at desc), '[]'::jsonb)
    from wealth.trip_people p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null left join wealth.trip_photos c on c.trip_id = t.id where p.user_id = auth.uid() and not (p.hidden_at is not null and t.closed_at is not null));
end $$;
create or replace function public.pw_trip_peek(p_link text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'photo', t.photo, 'cover', c.ver, 'small', c.small, 'closed', t.closed_at is not null,
    'mine', (select p.id from wealth.trip_people p where p.trip_id = t.id and p.user_id = auth.uid() and auth.uid() is not null),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'free', p.user_id is null) order by p.added_at) from wealth.trip_people p where p.trip_id = t.id))
  from wealth.trips t left join wealth.trip_photos c on c.trip_id = t.id where t.link = p_link and t.deleted_at is null $$;
create or replace function public.pw_trip_get(p_trip uuid, p_key text default null, p_rev integer default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, p_key); t wealth.trips;
begin
  select * into t from wealth.trips x where x.id = p_trip;
  if t.rev = p_rev then return jsonb_build_object('same', true, 'rev', t.rev); end if;
  return jsonb_build_object('id', t.id, 'name', t.name, 'currency', t.currency, 'photo', t.photo, 'cover', (select c.ver from wealth.trip_photos c where c.trip_id = t.id), 'small', (select c.small from wealth.trip_photos c where c.trip_id = t.id),
    'rev', t.rev, 'closed', t.closed_at is not null, 'link', t.link, 'me', me, 'owner', p_key is null and t.owner = auth.uid(),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'account', p.user_id is not null, 'joined', p.user_id is not null or exists (select 1 from wealth.trip_keys k where k.person_id = p.id)) order by p.added_at) from wealth.trip_people p where p.trip_id = p_trip),
    'items', (select coalesce(jsonb_agg(wealth._trip_item(i) order by i.day desc, i.created_at desc), '[]'::jsonb) from wealth.trip_items i where i.trip_id = p_trip and i.deleted_at is null));
end $$;
-- Picking one of the ready-made photos (or none) puts the own one away.
create or replace function wealth._photo_swap() returns trigger language plpgsql security definer set search_path = '' as $$
begin if new.photo <> '' then delete from wealth.trip_photos p where p.trip_id = new.id; end if; return null; end $$;
create or replace trigger photo_swap after update of photo on wealth.trips for each row execute function wealth._photo_swap();

-- Counts toward the space of the person who made the trip.
create or replace function wealth._used(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(pg_column_size(d.body) + 80) from wealth.docs d join wealth.plan_members m on m.plan_id = d.plan_id and m.role = 'owner' and m.user_id = p_user), 0)
    + coalesce((select sum(pg_column_size(i)) from wealth.trip_items i join wealth.trips t on t.id = i.trip_id and t.owner = p_user and t.deleted_at is null where i.deleted_at is null), 0)
    + coalesce((select sum(length(c.body) + length(c.small)) from wealth.trip_photos c join wealth.trips t on t.id = c.trip_id and t.owner = p_user and t.deleted_at is null), 0) $$;

revoke all on function wealth._jpeg_ok(text), wealth._photo_swap(), wealth._used(uuid) from public, anon, authenticated;
revoke all on function public.pw_trips(), public.pw_trip_photo_set(uuid, text, text) from public, anon; grant execute on function public.pw_trips(), public.pw_trip_photo_set(uuid, text, text) to authenticated;
revoke all on function public.pw_trip_peek(text), public.pw_trip_get(uuid, text, integer), public.pw_trip_photo(uuid, text, text) from public;
grant execute on function public.pw_trip_peek(text), public.pw_trip_get(uuid, text, integer), public.pw_trip_photo(uuid, text, text) to anon, authenticated;

-- The nightly locked copy takes the photos along.
create or replace function wealth_backup.tables() returns text[] language sql immutable set search_path = '' as $$
  select array['auth.users','auth.identities','auth.mfa_factors','wealth_admin.settings','wealth_admin.invites','wealth_admin.admins','wealth_admin.access_requests','wealth_admin.messages','wealth_admin.backup_key',
    'wealth.plans','wealth.plan_members','wealth.plan_invites','wealth.docs','wealth.profiles','wealth.accepts','wealth.push_subs','wealth.audit','wealth.trips','wealth.trip_people','wealth.trip_keys','wealth.trip_items','wealth.trip_log','wealth.pay_keys','wealth.pays','wealth.trip_photos'] $$;
