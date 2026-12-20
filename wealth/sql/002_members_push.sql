-- Phoenix Wealth v2.3 · database script 002 · re-runnable
-- Plan members (for "who added what" and splitting costs) and letter notifications.

-- Members of a plan, by first part of their e-mail. Only members of the plan can ask.
create or replace function public.pw_members(p_plan uuid)
returns table (user_id uuid, name text, role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if wealth._role(p_plan) is null then raise exception 'no access to this plan' using errcode = '42501'; end if;
  return query
    select m.user_id, initcap(split_part(split_part(coalesce(u.email, ''), '@', 1), '.', 1)), m.role
    from wealth.plan_members m left join auth.users u on u.id = m.user_id
    where m.plan_id = p_plan order by m.added_at;
end $$;
revoke all on function public.pw_members(uuid) from public, anon;
grant execute on function public.pw_members(uuid) to authenticated;

-- Push subscriptions: one row per device. Holds no financial data, only where to send
-- "your letter is ready" and which letters the person wants.
create table if not exists wealth.push_subs (
  endpoint    text primary key,
  user_id     uuid not null,
  p256dh      text not null,
  auth        text not null,
  weekly      boolean not null default true,
  monthly     boolean not null default true,
  quarterly   boolean not null default false,
  created_at  timestamptz not null default now(),
  last_sent   timestamptz
);
alter table wealth.push_subs enable row level security;
revoke all on wealth.push_subs from anon, authenticated;

create or replace function public.pw_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_weekly boolean, p_monthly boolean, p_quarterly boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then raise exception 'bad endpoint'; end if;
  insert into wealth.push_subs (endpoint, user_id, p256dh, auth, weekly, monthly, quarterly)
    values (p_endpoint, auth.uid(), p_p256dh, p_auth, p_weekly, p_monthly, p_quarterly)
    on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
      weekly = excluded.weekly, monthly = excluded.monthly, quarterly = excluded.quarterly;
end $$;

create or replace function public.pw_push_prefs(p_endpoint text, p_weekly boolean, p_monthly boolean, p_quarterly boolean)
returns void language sql security definer set search_path = '' as $$
  update wealth.push_subs set weekly = p_weekly, monthly = p_monthly, quarterly = p_quarterly
  where endpoint = p_endpoint and user_id = auth.uid();
$$;

create or replace function public.pw_push_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from wealth.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.pw_push_subscribe(text,text,text,boolean,boolean,boolean), public.pw_push_prefs(text,boolean,boolean,boolean), public.pw_push_unsubscribe(text) from public, anon;
grant execute on function public.pw_push_subscribe(text,text,text,boolean,boolean,boolean), public.pw_push_prefs(text,boolean,boolean,boolean), public.pw_push_unsubscribe(text) to authenticated;

-- For the sender only (service role): who wants this kind of letter; drop dead devices.
create or replace function public.pw_push_targets(p_kind text)
returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth from wealth.push_subs s
  where (p_kind = 'weekly' and s.weekly) or (p_kind = 'monthly' and s.monthly) or (p_kind = 'quarterly' and s.quarterly);
$$;
create or replace function public.pw_push_done(p_sent text[], p_gone text[])
returns void language sql security definer set search_path = '' as $$
  update wealth.push_subs set last_sent = now() where endpoint = any(p_sent);
  delete from wealth.push_subs where endpoint = any(p_gone);
$$;
revoke all on function public.pw_push_targets(text), public.pw_push_done(text[], text[]) from public, anon, authenticated;
grant execute on function public.pw_push_targets(text), public.pw_push_done(text[], text[]) to service_role;
