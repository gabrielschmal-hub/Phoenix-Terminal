-- Phoenix Wealth v2.6 · database script 004 · re-runnable
-- Other people: asking for access, letting people in, managing who is in a plan,
-- names, deleting an account, and letter notices that say something.
-- Same rule as before: no table is readable from the browser. Every function checks who is asking.

-- ---------- tables ----------
create table if not exists wealth.profiles (user_id uuid primary key, name text not null check (length(name) between 1 and 40), updated_at timestamptz not null default now());
create table if not exists wealth_admin.admins (user_id uuid primary key);
create table if not exists wealth_admin.access_requests (
  email text primary key, name text, note text, via uuid, at timestamptz not null default now(), declined_at timestamptz);
alter table wealth.profiles enable row level security;
alter table wealth_admin.admins enable row level security;
alter table wealth_admin.access_requests enable row level security;
revoke all on wealth.profiles, wealth_admin.admins, wealth_admin.access_requests from public, anon, authenticated;
alter table wealth.push_subs add column if not exists quiet boolean not null default false;

insert into wealth_admin.admins (user_id) select id from auth.users where lower(email) = 'gabrielschmal@gmail.com' on conflict do nothing;

-- ---------- helpers ----------
create or replace function wealth._admin() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and wealth._allowed() and exists (select 1 from wealth_admin.admins a where a.user_id = auth.uid()) $$;
create or replace function wealth._name(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.name from wealth.profiles p where p.user_id = p_user),
    (select initcap(split_part(split_part(coalesce(u.email, ''), '@', 1), '.', 1)) from auth.users u where u.id = p_user), 'Someone') $$;
create or replace function wealth._ok_email(p text) returns boolean language sql immutable set search_path = '' as $$
  select p is not null and length(p) <= 200 and p ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' $$;
revoke all on function wealth._admin(), wealth._name(uuid), wealth._ok_email(text) from public, anon, authenticated;

-- Tell the admins' devices that someone asked (at most once every 10 minutes).
create or replace function wealth_admin.ping_admins() returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from wealth_admin.access_requests where at > now() - interval '10 minutes') > 1 then return; end if;
  perform net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"access"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'pw_cron_key')));
exception when others then null;   -- a notice that fails must never lose the request
end $$;
revoke all on function wealth_admin.ping_admins() from public, anon, authenticated;

-- ---------- asking for access (the only function anyone can call without signing in) ----------
-- Always answers the same way, so it can't be used to find out who has an account.
create or replace function public.pw_request_access(p_email text, p_name text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(p_email));
begin
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  if (select count(*) from wealth_admin.access_requests where at > now() - interval '1 hour') >= 30 then raise exception 'Too many requests right now. Try again in an hour.'; end if;
  if exists (select 1 from wealth_admin.invites i where i.email = e) then return; end if;
  insert into wealth_admin.access_requests (email, name, note) values (e, left(trim(coalesce(p_name, '')), 60), left(trim(coalesce(p_note, '')), 300)) on conflict (email) do nothing;
  if found then perform wealth_admin.ping_admins(); end if;
end $$;
revoke all on function public.pw_request_access(text,text,text) from public;
grant execute on function public.pw_request_access(text,text,text) to anon, authenticated;

-- ---------- me ----------
create or replace function public.pw_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return jsonb_build_object('name', (select p.name from wealth.profiles p where p.user_id = auth.uid()), 'admin', wealth._admin(),
    'waiting', case when wealth._admin() then (select count(*) from wealth_admin.access_requests r where r.declined_at is null) else 0 end);
end $$;
create or replace function public.pw_set_name(p_name text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Use a name of 1 to 40 letters'; end if;
  insert into wealth.profiles (user_id, name) values (auth.uid(), trim(p_name)) on conflict (user_id) do update set name = excluded.name, updated_at = now();
end $$;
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
  delete from wealth.push_subs s where s.user_id = me; delete from wealth.profiles p where p.user_id = me;
  delete from wealth_admin.invites i where i.email = e; delete from wealth_admin.access_requests r where r.email = e;
  insert into wealth.audit (action, detail) values ('delete_account', '');
  delete from auth.users u where u.id = me;
end $$;

-- ---------- who is in a plan ----------
create or replace function public.pw_members(p_plan uuid) returns table (user_id uuid, name text, role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if wealth._role(p_plan) is null then raise exception 'no access to this plan' using errcode = '42501'; end if;
  return query select m.user_id, wealth._name(m.user_id), m.role from wealth.plan_members m where m.plan_id = p_plan order by m.added_at;
end $$;
-- The owner also sees e-mail addresses and invitations still waiting; other members see names only.
create or replace function public.pw_plan_people(p_plan uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r text := wealth._role(p_plan);
begin
  if r is null then raise exception 'no access to this plan' using errcode = '42501'; end if;
  return jsonb_build_object(
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', wealth._name(m.user_id), 'role', m.role, 'email', case when r = 'owner' then (select u.email from auth.users u where u.id = m.user_id) end) order by m.added_at), '[]') from wealth.plan_members m where m.plan_id = p_plan),
    'invites', case when r = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'allowed', exists (select 1 from wealth_admin.invites a where a.email = i.email))), '[]') from wealth.plan_invites i where i.plan_id = p_plan) else '[]'::jsonb end);
end $$;
create or replace function public.pw_member_set(p_plan uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'Only the plan''s owner can do that' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'You can''t change your own access'; end if;
  if not exists (select 1 from wealth.plan_members m where m.plan_id = p_plan and m.user_id = p_user) then raise exception 'That person isn''t in this plan'; end if;
  if p_role = 'remove' then delete from wealth.plan_members m where m.plan_id = p_plan and m.user_id = p_user;
  elsif p_role = 'owner' then
    update wealth.plan_members m set role = 'owner' where m.plan_id = p_plan and m.user_id = p_user;
    update wealth.plan_members m set role = 'editor' where m.plan_id = p_plan and m.user_id = auth.uid();
  elsif p_role in ('editor', 'viewer') then update wealth.plan_members m set role = p_role where m.plan_id = p_plan and m.user_id = p_user;
  else raise exception 'unknown role'; end if;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'member', p_user::text || ' ' || p_role);
end $$;
create or replace function public.pw_invite_cancel(p_plan uuid, p_email text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'Only the plan''s owner can do that' using errcode = '42501'; end if;
  delete from wealth.plan_invites i where i.plan_id = p_plan and i.email = lower(trim(p_email));
  delete from wealth_admin.access_requests r where r.email = lower(trim(p_email)) and r.via = auth.uid();
end $$;
create or replace function public.pw_leave(p_plan uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r text := wealth._role(p_plan);
begin
  if r is null then raise exception 'no access to this plan' using errcode = '42501'; end if;
  if r = 'owner' then raise exception 'You own this plan. Make someone else the owner first.'; end if;
  delete from wealth.plan_members m where m.plan_id = p_plan and m.user_id = auth.uid();
end $$;
create or replace function public.pw_rename_plan(p_plan uuid, p_name text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'Only the plan''s owner can do that' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 60 then raise exception 'Use a name of 1 to 60 letters'; end if;
  update wealth.plans p set name = trim(p_name) where p.id = p_plan;
end $$;
create or replace function public.pw_delete_plan(p_plan uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'Only the plan''s owner can do that' using errcode = '42501'; end if;
  delete from wealth.plans p where p.id = p_plan;   -- documents, members and invitations go with it
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'delete_plan', '');
end $$;

-- Sharing with someone who isn't on the list yet now asks the admin to let them in.
drop function if exists public.pw_share(uuid, text, text);
create function public.pw_share(p_plan uuid, p_email text, p_role text default 'editor') returns text language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(p_email));
begin
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'only the plan owner can share it' using errcode = '42501'; end if;
  if p_role not in ('editor','viewer') then raise exception 'role must be editor or viewer'; end if;
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  if (select count(*) from wealth.plan_invites i where i.plan_id = p_plan) >= 20 then raise exception 'Too many open invitations'; end if;
  insert into wealth.plan_invites (plan_id, email, role, invited_by) values (p_plan, e, p_role, auth.uid()) on conflict (plan_id, email) do update set role = excluded.role;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'share', e || ' as ' || p_role);
  if exists (select 1 from wealth_admin.invites a where a.email = e) then return 'ready'; end if;
  insert into wealth_admin.access_requests (email, via) values (e, auth.uid()) on conflict (email) do nothing;
  if found then perform wealth_admin.ping_admins(); end if;
  return 'waiting';
end $$;

-- ---------- admin: who may use Phoenix Wealth. Never returns anything about money. ----------
create or replace function public.pw_admin_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('email', r.email, 'name', r.name, 'note', r.note, 'at', r.at, 'via', case when r.via is not null then wealth._name(r.via) end) order by r.at), '[]') from wealth_admin.access_requests r where r.declined_at is null),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'joined', u.id is not null, 'name', (select p.name from wealth.profiles p where p.user_id = u.id), 'seen', u.last_sign_in_at,
        'admin', exists (select 1 from wealth_admin.admins a where a.user_id = u.id)) order by i.added_at), '[]') from wealth_admin.invites i left join auth.users u on lower(u.email) = i.email));
end $$;
create or replace function public.pw_admin_set(p_email text, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(p_email));
begin
  if not wealth._admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  if p_action = 'approve' then insert into wealth_admin.invites (email) values (e) on conflict do nothing; delete from wealth_admin.access_requests r where r.email = e;
  elsif p_action = 'decline' then update wealth_admin.access_requests r set declined_at = now() where r.email = e;
  elsif p_action = 'remove' then
    if exists (select 1 from auth.users u join wealth_admin.admins a on a.user_id = u.id where lower(u.email) = e) then raise exception 'You can''t block an admin'; end if;
    delete from wealth_admin.invites i where i.email = e;
  else raise exception 'unknown action'; end if;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), null, 'admin', p_action || ' ' || e);
end $$;

-- ---------- letter notices ----------
drop function if exists public.pw_push_prefs(text, boolean, boolean, boolean);
create or replace function public.pw_push_prefs(p_endpoint text, p_weekly boolean, p_monthly boolean, p_quarterly boolean, p_quiet boolean default false) returns void
language sql security definer set search_path = '' as $$
  update wealth.push_subs set weekly = p_weekly, monthly = p_monthly, quarterly = p_quarterly, quiet = p_quiet where endpoint = p_endpoint and user_id = auth.uid() $$;
drop function if exists public.pw_push_targets(text);
create function public.pw_push_targets(p_kind text) returns table (endpoint text, p256dh text, auth text, user_id uuid, quiet boolean) language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth, s.user_id, s.quiet from wealth.push_subs s join auth.users u on u.id = s.user_id
  where exists (select 1 from wealth_admin.invites i where i.email = lower(u.email))
    and ((p_kind = 'weekly' and s.weekly) or (p_kind = 'monthly' and s.monthly) or (p_kind = 'quarterly' and s.quarterly) or (p_kind = 'access' and exists (select 1 from wealth_admin.admins a where a.user_id = s.user_id))) $$;
-- What the sender needs to write one person's headline: their first plan's categories and recent months. Service role only.
create or replace function public.pw_push_digest(p_user uuid, p_from text) returns jsonb language sql stable security definer set search_path = '' as $$
  with pl as (select m.plan_id from wealth.plan_members m join wealth.plans p on p.id = m.plan_id where m.user_id = p_user order by p.created_at limit 1)
  select coalesce(jsonb_object_agg(d.doc_id, d.body), '{}') from wealth.docs d join pl on pl.plan_id = d.plan_id where d.doc_id = 'meta' or (d.doc_id like 'tx-%' and d.doc_id >= 'tx-' || p_from) $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array['pw_me()','pw_set_name(text)','pw_delete_account()','pw_members(uuid)','pw_plan_people(uuid)','pw_member_set(uuid,uuid,text)','pw_invite_cancel(uuid,text)','pw_leave(uuid)','pw_rename_plan(uuid,text)','pw_delete_plan(uuid)','pw_share(uuid,text,text)','pw_admin_people()','pw_admin_set(text,text)','pw_push_prefs(text,boolean,boolean,boolean,boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['pw_push_targets(text)','pw_push_digest(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
end $$;

-- ---------- backups: a deleted plan's copies also go after 30 days ----------
create or replace function wealth_backup.take_v2() returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into wealth_backup.docs (plan_id, doc_id, rev, body) select d.plan_id, d.doc_id, d.rev, d.body from wealth.docs d on conflict (plan_id, doc_id, rev) do nothing;
  get diagnostics n = row_count;
  delete from wealth_backup.docs s where s.taken_at < now() - interval '30 days'
    and (exists (select 1 from wealth_backup.docs t where t.plan_id = s.plan_id and t.doc_id = s.doc_id and t.rev > s.rev) or not exists (select 1 from wealth.plans p where p.id = s.plan_id));
  return n;
end $$;
revoke all on function wealth_backup.take_v2() from public, anon, authenticated;
