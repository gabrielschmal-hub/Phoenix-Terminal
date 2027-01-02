-- Gabriel, 2 January 2027: only the people he let in can sign in, and everyone else needs his link first. Re-runnable.
-- The data was already closed to anyone who isn't on the list (wealth._gate). Now the sign-in itself is too, and a trip no longer lets someone make an account
-- without his yes.

-- ---------- someone who isn't on the list can't sign in ----------
-- Their account is switched off in the sign-in service itself and every device signed out. Nothing is deleted: on the list again means in again.
create or replace function wealth_admin.door(p_email text) returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(p_email, ''))); u uuid;
begin
  select a.id into u from auth.users a where lower(a.email) = e; if u is null then return; end if;
  if exists (select 1 from wealth_admin.invites i where i.email = e) or exists (select 1 from wealth_admin.admins d where d.user_id = u) then
    update auth.users a set banned_until = null where a.id = u and a.banned_until is not null;
  else
    update auth.users a set banned_until = '2999-12-31 00:00:00+00' where a.id = u; delete from auth.sessions s where s.user_id = u;
  end if;
end $$;
create or replace function wealth_admin.door_moves() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then perform wealth_admin.door(old.email); end if;
  if tg_op <> 'DELETE' then perform wealth_admin.door(new.email); end if;
  return null;
end $$;
create or replace trigger doors after insert or delete or update of email on wealth_admin.invites for each row execute function wealth_admin.door_moves();
revoke all on function wealth_admin.door(text), wealth_admin.door_moves() from public, anon, authenticated;
-- the accounts that are there today
select wealth_admin.door(u.email) from auth.users u where u.email is not null;

-- ---------- from a trip you can ask for an account, and Gabriel decides ----------
-- Answers: have: that e-mail has an account, sign in. sent: that e-mail already has an invitation. asked: Gabriel has to let you in first.
create or replace function public.pw_trip_signup(p_trip uuid, p_key text, p_email text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid; e text := lower(trim(coalesce(p_email, ''))); t wealth.trips; p wealth.trip_people;
begin
  if p_key is null then raise exception 'no access to this trip' using errcode = '42501'; end if;
  me := wealth._tp_or_fail(p_trip, p_key);
  if not wealth._ok_email(e) then raise exception 'Enter a valid e-mail address'; end if;
  select * into p from wealth.trip_people x where x.id = me for update;
  if p.invite_tries >= 8 then raise exception 'Too many tries. Ask the person who invited you for a link.'; end if;
  update wealth.trip_people x set invite_tries = x.invite_tries + 1 where x.id = me;
  select * into t from wealth.trips x where x.id = p_trip;
  if exists (select 1 from wealth_admin.invites i where i.email = e) then
    return jsonb_build_object('state', case when exists (select 1 from auth.users u where lower(u.email) = e) then 'have' else 'sent' end);   -- never hand out someone's code
  end if;
  insert into wealth_admin.access_requests (email, name, note) values (e, p.name, left('In the trip ' || t.name, 300)) on conflict (email) do nothing;
  if found then perform wealth_admin.ping_admins(); end if;
  return jsonb_build_object('state', 'asked');
end $$;
revoke all on function public.pw_trip_signup(uuid, text, text) from public; grant execute on function public.pw_trip_signup(uuid, text, text) to anon, authenticated;
