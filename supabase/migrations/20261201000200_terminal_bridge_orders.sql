-- Phoenix Terminal: what the Vercel terminal needs on top of Phoenix's own schema.
--   1. terminal_kv      each person's saved terminal data (model portfolios), private to them
--   2. ibkr_requests    the terminal asks, the Phoenix Bridge (next to IBKR's Gateway) answers; read-only tools only
--   3. order_requests   orders the terminal may one day send. OFF: nothing is sent unless every lock below is opened
-- Safe to run twice.

-- ============================================================ 1. per-person storage
create table if not exists public.terminal_kv (
  email      text not null,
  path       text not null,
  data       jsonb,
  updated_at timestamptz not null default now(),
  primary key (email, path)
);
alter table public.terminal_kv enable row level security;
drop policy if exists kv_own on public.terminal_kv;
create policy kv_own on public.terminal_kv for all to authenticated
  using (email = public.px_jwt_email() and public.px_is_allowed())
  with check (email = public.px_jwt_email() and public.px_is_allowed() and octet_length(data::text) < 500000);

-- ============================================================ 2. IBKR through the bridge (read-only)
create table if not exists public.ibkr_requests (
  id         bigserial primary key,
  email      text not null,
  tool       text not null,
  input      jsonb not null default '{}'::jsonb,
  status     text not null default 'pending' check (status in ('pending','working','done','error')),
  result     jsonb,
  error      text,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists ibkr_requests_open on public.ibkr_requests (status, created_at) where status in ('pending','working');
alter table public.ibkr_requests enable row level security;   -- no policies: only the functions below, and the bridge (service key)

create or replace function public.ibkr_request(p_tool text, p_input jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  perform public.px_require_allowed();
  if p_tool not in ('search_contracts','get_price_snapshot','get_option_parameters','get_option_data','get_price_history',
                    'get_account_positions','get_account_orders','get_account_trades','get_account_summary') then
    raise exception 'tool not allowed: %', p_tool using errcode = '42501';
  end if;
  if octet_length(coalesce(p_input, '{}'::jsonb)::text) > 6000 then raise exception 'input too large' using errcode = '22023'; end if;
  if (select count(*) from public.ibkr_requests where email = public.px_jwt_email() and status in ('pending','working')
        and created_at > now() - interval '2 minutes') >= 30 then
    raise exception 'too many IBKR requests waiting' using errcode = '53400';
  end if;
  insert into public.ibkr_requests (email, tool, input) values (public.px_jwt_email(), p_tool, coalesce(p_input, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.ibkr_result(p_id bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', status, 'result', result, 'error', error)
  from public.ibkr_requests where id = p_id and email = public.px_jwt_email();
$$;

-- is the bridge alive? (it stamps heartbeats lane 'ibkr_bridge' every 20 s)
create or replace function public.ibkr_bridge_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('alive', coalesce(max(ts) > now() - interval '90 seconds', false), 'ts', max(ts), 'note', max(note))
  from public.heartbeats where lane = 'ibkr_bridge';
$$;

revoke all on function public.ibkr_request(text, jsonb), public.ibkr_result(bigint), public.ibkr_bridge_status() from public, anon;
grant execute on function public.ibkr_request(text, jsonb), public.ibkr_result(bigint), public.ibkr_bridge_status() to authenticated;

-- ============================================================ 3. orders (Phase B). Every lock starts closed.
-- Locks, all of which must be open before the bridge sends anything:
--   a. bridge environment ORDERS_ENABLED=1 (on the bridge box only)
--   b. order_controls.orders_enabled = true (changed only in the SQL editor: no function can change it)
--   c. system_state.mode = 'live' (Phoenix's freeze button stops it)
--   d. approvals_required (at least 2) separate approvals, each with the admin PIN, at least 30 s apart
--   e. paper account only while paper_only = true; size under max_order_usd; request younger than max_age_min
create table if not exists public.order_controls (
  id                 int primary key default 1 check (id = 1),
  orders_enabled     boolean not null default false,
  paper_only         boolean not null default true,
  approvals_required int     not null default 2 check (approvals_required >= 2),
  max_order_usd      numeric not null default 2000 check (max_order_usd > 0),
  max_age_min        int     not null default 10 check (max_age_min between 1 and 120),
  updated_at         timestamptz not null default now(),
  note               text
);
insert into public.order_controls (id) values (1) on conflict (id) do nothing;

create table if not exists public.order_requests (
  id              bigserial primary key,
  created_at      timestamptz not null default now(),
  created_by      text not null,
  ref             text,                                   -- e.g. PHX-MME-128
  ticker          text not null check (ticker ~ '^[A-Z]{1,6}(\.[A-Z]{1,2})?$'),
  conid           bigint,
  side            text not null check (side in ('BUY','SELL')),
  qty             numeric not null check (qty > 0),
  order_type      text not null check (order_type in ('LMT','STP','STP LMT')),
  limit_price     numeric,
  stop_price      numeric,
  tif             text not null default 'DAY' check (tif in ('DAY','GTC')),
  protective_stop numeric,                                -- placed as its own order after the fill
  plan            jsonb,
  status          text not null default 'awaiting_approval'
                  check (status in ('awaiting_approval','approved','sending','sent','filled','rejected','cancelled','expired','blocked')),
  approvals       jsonb not null default '[]'::jsonb,
  broker_order_id text,
  broker          jsonb,
  note            text,
  updated_at      timestamptz not null default now()
);
create index if not exists order_requests_status on public.order_requests (status, created_at);

create table if not exists public.order_log (
  id       bigserial primary key,
  order_id bigint references public.order_requests(id),
  at       timestamptz not null default now(),
  who      text,
  event    text not null,
  detail   jsonb
);

alter table public.order_controls enable row level security;
alter table public.order_requests enable row level security;
alter table public.order_log      enable row level security;
drop policy if exists oc_read on public.order_controls;  create policy oc_read on public.order_controls for select to authenticated using (public.px_is_allowed());
drop policy if exists or_read on public.order_requests;  create policy or_read on public.order_requests for select to authenticated using (public.px_is_allowed());
drop policy if exists ol_read on public.order_log;       create policy ol_read on public.order_log      for select to authenticated using (public.px_is_allowed());

create or replace function public.order_request_create(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  perform public.px_require_allowed();
  insert into public.order_requests (created_by, ref, ticker, conid, side, qty, order_type, limit_price, stop_price, tif, protective_stop, plan)
  values (public.px_jwt_email(), left(p->>'ref', 40), upper(p->>'ticker'), nullif(p->>'conid','')::bigint, upper(p->>'side'),
          (p->>'qty')::numeric, coalesce(p->>'order_type','LMT'), nullif(p->>'limit_price','')::numeric, nullif(p->>'stop_price','')::numeric,
          coalesce(p->>'tif','DAY'), nullif(p->>'protective_stop','')::numeric, p->'plan')
  returning id into new_id;
  insert into public.order_log (order_id, who, event, detail) values (new_id, public.px_jwt_email(), 'created', p);
  return jsonb_build_object('ok', true, 'id', new_id, 'status', 'awaiting_approval');
end $$;

-- one approval per call, PIN required each time; becomes 'approved' when the count is reached
create or replace function public.order_request_approve(p_id bigint, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare h text; o public.order_requests; c public.order_controls; n int; last_at timestamptz;
begin
  perform public.px_require_allowed();
  if (select count(*) from public.pin_fails where ts > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('ok', false, 'error', 'too many attempts — locked for 15 minutes'); end if;
  select pin_hash into h from public.admin_pins where id = 1;
  if h is null or extensions.crypt(p_pin, h) <> h then insert into public.pin_fails default values; return jsonb_build_object('ok', false, 'error', 'wrong PIN'); end if;
  select * into o from public.order_requests where id = p_id for update;
  if o.id is null or o.status <> 'awaiting_approval' then return jsonb_build_object('ok', false, 'error', 'order is not waiting for approval'); end if;
  select * into c from public.order_controls where id = 1;
  select max((a->>'at')::timestamptz) into last_at from jsonb_array_elements(o.approvals) a;
  if last_at is not null and now() - last_at < interval '30 seconds' then
    return jsonb_build_object('ok', false, 'error', 'wait 30 seconds between approvals'); end if;
  update public.order_requests set approvals = approvals || jsonb_build_array(jsonb_build_object('email', public.px_jwt_email(), 'at', now())),
         updated_at = now() where id = p_id;
  n := jsonb_array_length(o.approvals) + 1;
  if n >= c.approvals_required then update public.order_requests set status = 'approved', updated_at = now() where id = p_id; end if;
  insert into public.order_log (order_id, who, event, detail) values (p_id, public.px_jwt_email(), 'approval', jsonb_build_object('n', n, 'of', c.approvals_required));
  return jsonb_build_object('ok', true, 'approvals', n, 'required', c.approvals_required, 'status', case when n >= c.approvals_required then 'approved' else 'awaiting_approval' end);
end $$;

create or replace function public.order_request_cancel(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.px_require_allowed();
  update public.order_requests set status = 'cancelled', updated_at = now() where id = p_id and status in ('awaiting_approval','approved');
  if not found then return jsonb_build_object('ok', false, 'error', 'too late to cancel here: cancel it in IBKR'); end if;
  insert into public.order_log (order_id, who, event) values (p_id, public.px_jwt_email(), 'cancelled');
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.order_request_create(jsonb), public.order_request_approve(bigint, text), public.order_request_cancel(bigint) from public, anon;
grant execute on function public.order_request_create(jsonb), public.order_request_approve(bigint, text), public.order_request_cancel(bigint) to authenticated;
