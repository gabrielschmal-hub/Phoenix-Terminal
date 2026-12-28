-- Phoenix · database script 014 · re-runnable
-- Checking the Apple Pay automation without buying anything: the play button in Shortcuts sends the key with no purchase.
-- Until now that was an error. Now it's noted as "this iPhone is connected", and Phoenix shows it.
alter table wealth.pay_keys add column if not exists test_at timestamptz;

create or replace function public.pw_pay(key text, amount text default '', shop text default '', card text default '') returns text language plpgsql security definer set search_path = '' as $$
declare k wealth.pay_keys; a text := left(trim(coalesce(pw_pay.amount, '')), 40); s text := left(trim(regexp_replace(coalesce(pw_pay.shop, ''), '\s+', ' ', 'g')), 120); c text := left(trim(coalesce(pw_pay.card, '')), 80);
begin
  select * into k from wealth.pay_keys x where x.key_hash = wealth._pay_hash(coalesce(pw_pay.key, '')) for update;
  if not found or not exists (select 1 from auth.users u join wealth_admin.invites i on i.email = lower(u.email) where u.id = k.user_id) then
    raise exception 'This key doesn''t work any more. Make a new one in Phoenix.' using errcode = '42501'; end if;
  if a = '' and s = '' then update wealth.pay_keys x set test_at = now() where x.user_id = k.user_id; return 'Phoenix is connected. Now pay for something with your iPhone.'; end if;
  if exists (select 1 from wealth.pays p where p.user_id = k.user_id and p.amount = a and p.shop = s and p.at > now() - interval '60 seconds') then return 'Already in Phoenix'; end if;
  if (select count(*) from wealth.pays p where p.user_id = k.user_id) >= 300 then raise exception 'Too many purchases are waiting. Open Phoenix and add them.'; end if;
  if (select count(*) from wealth.pays p where p.user_id = k.user_id and p.at > now() - interval '1 hour') >= 60 then raise exception 'Too many purchases in one hour'; end if;
  insert into wealth.pays (user_id, amount, shop, card) values (k.user_id, a, s, c);
  update wealth.pay_keys x set last_at = now() where x.user_id = k.user_id;
  return trim(both ' ' from concat_ws(' ', nullif(s, ''), nullif(a, ''))) || ' is in Phoenix';
end $$;

create or replace function public.pw_pay_key(p_plan uuid) returns text language plpgsql security definer set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if coalesce(wealth._role(p_plan), '') not in ('owner', 'editor') then raise exception 'You can''t add purchases to this budget' using errcode = '42501'; end if;
  k := substr(k, 1, 32);
  insert into wealth.pay_keys (user_id, plan_id, key_hash) values (auth.uid(), p_plan, wealth._pay_hash(k)) on conflict (user_id) do update set plan_id = excluded.plan_id, key_hash = excluded.key_hash, made_at = now(), last_at = null, test_at = null;
  return k;
end $$;

create or replace function public.pw_pays() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix invite list' using errcode = '42501'; end if;
  return jsonb_build_object('on', exists (select 1 from wealth.pay_keys k where k.user_id = auth.uid()),
    'plan', (select k.plan_id from wealth.pay_keys k where k.user_id = auth.uid()), 'last', (select k.last_at from wealth.pay_keys k where k.user_id = auth.uid()),
    'test', (select k.test_at from wealth.pay_keys k where k.user_id = auth.uid()),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'shop', p.shop, 'card', p.card, 'at', p.at) order by p.at desc), '[]') from wealth.pays p where p.user_id = auth.uid()));
end $$;
