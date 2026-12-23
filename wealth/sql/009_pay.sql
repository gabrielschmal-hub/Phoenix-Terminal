-- Phoenix Wealth · database script 009 · re-runnable
-- Purchases from Apple Pay: an automation on the person's iPhone posts each one here. It waits until they add it to their budget, then it is deleted.
-- The phone proves who it is with a key of its own. The key can only add a purchase to the waiting list: it can't read anything.

create table if not exists wealth.pay_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id uuid not null references wealth.plans(id) on delete cascade,      -- the budget the purchases are meant for
  key_hash text not null unique,                                            -- the key itself is never stored
  made_at timestamptz not null default now(), last_at timestamptz);
create table if not exists wealth.pays (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  amount text not null default '', shop text not null default '', card text not null default '', at timestamptz not null default now());
create index if not exists pays_user on wealth.pays (user_id, at);
alter table wealth.pay_keys enable row level security; alter table wealth.pays enable row level security;
revoke all on wealth.pay_keys, wealth.pays from public, anon, authenticated;

create or replace function wealth._pay_hash(p text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(trim(p), 'UTF8')), 'hex') $$;
revoke all on function wealth._pay_hash(text) from public, anon, authenticated;

-- Called by the iPhone. The answer is a sentence, so the automation can show it as a notification.
create or replace function public.pw_pay(key text, amount text default '', shop text default '', card text default '') returns text language plpgsql security definer set search_path = '' as $$
declare k wealth.pay_keys; a text := left(trim(coalesce(pw_pay.amount, '')), 40); s text := left(trim(regexp_replace(coalesce(pw_pay.shop, ''), '\s+', ' ', 'g')), 120); c text := left(trim(coalesce(pw_pay.card, '')), 80);
begin
  select * into k from wealth.pay_keys x where x.key_hash = wealth._pay_hash(coalesce(pw_pay.key, '')) for update;
  if not found or not exists (select 1 from auth.users u join wealth_admin.invites i on i.email = lower(u.email) where u.id = k.user_id) then
    raise exception 'This key doesn''t work any more. Make a new one in Phoenix Wealth.' using errcode = '42501'; end if;
  if a = '' and s = '' then raise exception 'Nothing arrived. In the automation, pick Amount and Merchant from Shortcut Input.'; end if;
  if exists (select 1 from wealth.pays p where p.user_id = k.user_id and p.amount = a and p.shop = s and p.at > now() - interval '60 seconds') then return 'Already in Phoenix Wealth'; end if;
  if (select count(*) from wealth.pays p where p.user_id = k.user_id) >= 300 then raise exception 'Too many purchases are waiting. Open Phoenix Wealth and add them.'; end if;
  if (select count(*) from wealth.pays p where p.user_id = k.user_id and p.at > now() - interval '1 hour') >= 60 then raise exception 'Too many purchases in one hour'; end if;
  insert into wealth.pays (user_id, amount, shop, card) values (k.user_id, a, s, c);
  update wealth.pay_keys x set last_at = now() where x.user_id = k.user_id;
  return trim(both ' ' from concat_ws(' ', nullif(s, ''), nullif(a, ''))) || ' is in Phoenix Wealth';
end $$;
revoke all on function public.pw_pay(text, text, text, text) from public; grant execute on function public.pw_pay(text, text, text, text) to anon, authenticated;

-- A new key for my phone. The one before stops working. It is shown once.
create or replace function public.pw_pay_key(p_plan uuid) returns text language plpgsql security definer set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if coalesce(wealth._role(p_plan), '') not in ('owner', 'editor') then raise exception 'You can''t add purchases to this budget' using errcode = '42501'; end if;
  k := substr(k, 1, 32);
  insert into wealth.pay_keys (user_id, plan_id, key_hash) values (auth.uid(), p_plan, wealth._pay_hash(k)) on conflict (user_id) do update set plan_id = excluded.plan_id, key_hash = excluded.key_hash, made_at = now(), last_at = null;
  return k;
end $$;
-- Send them to another of my budgets.
create or replace function public.pw_pay_plan(p_plan uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(wealth._role(p_plan), '') not in ('owner', 'editor') then raise exception 'You can''t add purchases to this budget' using errcode = '42501'; end if;
  update wealth.pay_keys x set plan_id = p_plan where x.user_id = auth.uid();
end $$;
-- What is waiting for me.
create or replace function public.pw_pays() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  return jsonb_build_object('on', exists (select 1 from wealth.pay_keys k where k.user_id = auth.uid()),
    'plan', (select k.plan_id from wealth.pay_keys k where k.user_id = auth.uid()), 'last', (select k.last_at from wealth.pay_keys k where k.user_id = auth.uid()),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'shop', p.shop, 'card', p.card, 'at', p.at) order by p.at desc), '[]') from wealth.pays p where p.user_id = auth.uid()));
end $$;
-- Added to the budget, or skipped: either way it's deleted here.
create or replace function public.pw_pay_done(p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  delete from wealth.pays p where p.user_id = auth.uid() and p.id = any(p_ids);
end $$;
-- Off: the key stops working and nothing stays behind.
create or replace function public.pw_pay_off() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  delete from wealth.pay_keys k where k.user_id = auth.uid(); delete from wealth.pays p where p.user_id = auth.uid();
end $$;
revoke all on function public.pw_pay_key(uuid), public.pw_pay_plan(uuid), public.pw_pays(), public.pw_pay_done(uuid[]), public.pw_pay_off() from public, anon;
grant execute on function public.pw_pay_key(uuid), public.pw_pay_plan(uuid), public.pw_pays(), public.pw_pay_done(uuid[]), public.pw_pay_off() to authenticated;
-- Purchases nobody added go after 60 days.
select cron.schedule('wealth-pays-clean', '20 3 * * *', $c$delete from wealth.pays where at < now() - interval '60 days'$c$);

-- The nightly locked copy takes these two along.
create or replace function wealth_backup.tables() returns text[] language sql immutable set search_path = '' as $$
  select array['auth.users','auth.identities','auth.mfa_factors','wealth_admin.settings','wealth_admin.invites','wealth_admin.admins','wealth_admin.access_requests','wealth_admin.messages','wealth_admin.backup_key',
    'wealth.plans','wealth.plan_members','wealth.plan_invites','wealth.docs','wealth.profiles','wealth.accepts','wealth.push_subs','wealth.audit','wealth.trips','wealth.trip_people','wealth.trip_keys','wealth.trip_items','wealth.trip_log','wealth.pay_keys','wealth.pays'] $$;
