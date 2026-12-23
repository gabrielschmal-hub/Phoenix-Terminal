-- Phoenix Wealth · database script 008 · re-runnable
-- People who were invited can sign up: from a trip's private link, and from a shared budget.
-- Finished trips are easy to delete, or to take off your own list, and deleting can be undone.
-- On a trip made by the admin, each person in it can make one account straight away. On anyone else's trip they ask, and the admin decides.

alter table wealth_admin.invites add column if not exists via text;                     -- how they came: which trip or budget
alter table wealth.trip_people add column if not exists invite_email text;              -- the account this guest is making
alter table wealth.trip_people add column if not exists invite_tries int not null default 0;

-- Called by a guest, with their key for the trip. Answers:
-- go: here is your one-time code. have: that e-mail has an account, sign in. sent: that e-mail already has an invitation. asked: the admin has to let you in first.
create or replace function public.pw_trip_signup(p_trip uuid, p_key text, p_email text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid; e text := lower(trim(coalesce(p_email, ''))); t wealth.trips; p wealth.trip_people; c text; mine boolean; has boolean;
begin
  if p_key is null then raise exception 'no access to this trip' using errcode = '42501'; end if;
  me := wealth._tp_or_fail(p_trip, p_key);
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  select * into p from wealth.trip_people x where x.id = me for update;
  if p.invite_tries >= 8 then raise exception 'Too many tries. Ask the person who invited you for a link.'; end if;
  update wealth.trip_people x set invite_tries = x.invite_tries + 1 where x.id = me;
  select * into t from wealth.trips x where x.id = p_trip;
  mine := exists (select 1 from wealth_admin.admins a where a.user_id = t.owner);
  has := exists (select 1 from auth.users u where lower(u.email) = e);
  if exists (select 1 from wealth_admin.invites i where i.email = e) then
    if has then return jsonb_build_object('state', 'have'); end if;
    if p.invite_email is distinct from e then return jsonb_build_object('state', 'sent'); end if;       -- someone else's invitation: never hand out its code
    select i.code into c from wealth_admin.invites i where i.email = e; return jsonb_build_object('state', 'go', 'code', c);
  end if;
  -- the admin decides when: it's not his trip, he said no before, that account exists but was closed, or somebody's budget is waiting for that e-mail
  if not mine or has or exists (select 1 from wealth_admin.access_requests r where r.email = e and r.declined_at is not null) or exists (select 1 from wealth.plan_invites v where v.email = e) then
    insert into wealth_admin.access_requests (email, name, note) values (e, p.name, left('In the trip ' || t.name, 300)) on conflict (email) do nothing;
    if found then perform wealth_admin.ping_admins(); end if;
    return jsonb_build_object('state', 'asked');
  end if;
  -- one account for each person in the trip: a corrected e-mail replaces the one before, if nobody used it yet
  delete from wealth_admin.invites i where i.email = p.invite_email and i.code is not null and i.via is not null and not exists (select 1 from auth.users u where lower(u.email) = i.email);
  c := wealth_admin.new_code();
  insert into wealth_admin.invites (email, code, via) values (e, c, 'the trip “' || t.name || '”');
  delete from wealth_admin.access_requests r where r.email = e;
  update wealth.trip_people x set invite_email = e where x.id = me;
  insert into wealth.audit (action, detail) values ('invite', e || ' from trip ' || p_trip::text);
  return jsonb_build_object('state', 'go', 'code', c);
end $$;
revoke all on function public.pw_trip_signup(uuid, text, text) from public; grant execute on function public.pw_trip_signup(uuid, text, text) to anon, authenticated;

-- Sharing a budget. ready: they can open it at their next sign-in. link: they still need their personal link (the admin sends it). waiting: the admin has to let them in first.
create or replace function public.pw_share(p_plan uuid, p_email text, p_role text default 'editor') returns text language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(p_email)); has boolean;
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'only the plan owner can share it' using errcode = '42501'; end if;
  if p_role not in ('editor','viewer') then raise exception 'role must be editor or viewer'; end if;
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  if (select count(*) from wealth.plan_invites i where i.plan_id = p_plan) >= 20 then raise exception 'Too many open invitations'; end if;
  insert into wealth.plan_invites (plan_id, email, role, invited_by) values (p_plan, e, p_role, auth.uid()) on conflict (plan_id, email) do update set role = excluded.role;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'share', e || ' as ' || p_role);
  has := exists (select 1 from auth.users u where lower(u.email) = e);
  if wealth._admin() then
    insert into wealth_admin.invites (email, code, via) values (e, case when not has then wealth_admin.new_code() end, 'the budget “' || (select p.name from wealth.plans p where p.id = p_plan) || '”') on conflict (email) do nothing;
    delete from wealth_admin.access_requests r where r.email = e;
    return case when has then 'ready' else 'link' end;
  end if;
  if exists (select 1 from wealth_admin.invites a where a.email = e) then return 'ready'; end if;
  insert into wealth_admin.access_requests (email, via) values (e, auth.uid()) on conflict (email) do nothing;
  if found then perform wealth_admin.ping_admins(); end if;
  return 'waiting';
end $$;
revoke all on function public.pw_share(uuid, text, text) from public, anon; grant execute on function public.pw_share(uuid, text, text) to authenticated;

-- The admin's list also says how each person came.
create or replace function public.pw_admin_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'name', r.name, 'note', r.note, 'at', r.at, 'via', case when r.via is not null then wealth._name(r.via) end) order by r.at), '[]') from wealth_admin.access_requests r where r.declined_at is null),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'joined', u.id is not null, 'code', case when u.id is null then i.code end, 'via', i.via, 'name', (select p.name from wealth.profiles p where p.user_id = u.id),
        'seen', greatest(u.last_sign_in_at, (select max(s.refreshed_at) at time zone 'utc' from auth.sessions s where s.user_id = u.id)),
        'codes', (select count(*) from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
        'used', case when u.id is not null then wealth._used(u.id) end, 'space', coalesce(i.mb, (select s.mb_each from wealth_admin.settings s where s.id = 1)),
        'admin', exists (select 1 from wealth_admin.admins a where a.user_id = u.id)) order by i.added_at), '[]') from wealth_admin.invites i left join auth.users u on lower(u.email) = i.email));
end $$;
revoke all on function public.pw_admin_people() from public, anon; grant execute on function public.pw_admin_people() to authenticated;

-- ---------- finished trips ----------
alter table wealth.trip_people add column if not exists hidden_at timestamptz;          -- taken off this person's list; it comes back if the trip is reopened
create or replace function public.pw_trips() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'currency', t.currency, 'photo', t.photo, 'rev', t.rev, 'closed', t.closed_at is not null, 'owner', t.owner = auth.uid(), 'me', p.id, 'at', t.created_at,
      'people', (select count(*) from wealth.trip_people x where x.trip_id = t.id),
      'spent', (select coalesce(sum(i.amount), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null and i.kind = 'expense'),
      'balance', (select coalesce(sum(case when i.payer = p.id then i.amount else 0 end - coalesce((i.split ->> p.id::text)::bigint, 0)), 0) from wealth.trip_items i where i.trip_id = t.id and i.deleted_at is null)) order by t.closed_at is not null, t.created_at desc), '[]'::jsonb)
    from wealth.trip_people p join wealth.trips t on t.id = p.trip_id and t.deleted_at is null where p.user_id = auth.uid() and not (p.hidden_at is not null and t.closed_at is not null));
end $$;
revoke all on function public.pw_trips() from public, anon; grant execute on function public.pw_trips() to authenticated;
-- For people who didn't make the trip: off my list, or back on it. The trip itself stays for the others.
create or replace function public.pw_trip_hide(p_trip uuid, p_hide boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := wealth._tp_or_fail(p_trip, null);
begin
  if p_hide and not exists (select 1 from wealth.trips t where t.id = p_trip and t.closed_at is not null) then raise exception 'Only a finished trip can be taken off your list'; end if;
  update wealth.trip_people p set hidden_at = case when p_hide then now() end where p.id = me;
end $$;
-- Undo a deletion, by the person who made the trip, while it is still kept (30 days).
create or replace function public.pw_trip_undelete(p_trip uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  update wealth.trips t set deleted_at = null, rev = t.rev + 1 where t.id = p_trip and t.owner = auth.uid() and t.deleted_at is not null;
  if not found then raise exception 'This trip can''t be brought back' using errcode = '42501'; end if;
end $$;
revoke all on function public.pw_trip_hide(uuid, boolean), public.pw_trip_undelete(uuid) from public, anon; grant execute on function public.pw_trip_hide(uuid, boolean), public.pw_trip_undelete(uuid) to authenticated;
