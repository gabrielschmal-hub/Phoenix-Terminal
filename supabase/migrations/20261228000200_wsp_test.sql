-- 28 Dec 2026 · The WSP forward test (WSP Trading Rules v1.2): its own three tables, readable by signed-in people only and written
-- only by the evening job (.github/workflows/wsp-test.yaml -> trading/wsp_ft.py). Paper trades: no table here is read by anything
-- that could place an order. Safe to re-run.
create table if not exists public.wsp_trades (
  id bigint generated always as identity primary key, ticker text not null, d_open date not null, dry boolean not null default true,
  status text not null check (status in ('open','closed','cancelled')), fill numeric not null, qty numeric not null, stop numeric not null,
  stop_hist jsonb not null default '[]'::jsonb, marks jsonb not null default '[]'::jsonb, entry jsonb not null default '{}'::jsonb,
  d_close date, exit_px numeric, exit_reason text, pnl numeric, r numeric, updated_at timestamptz not null default now(), unique (ticker, d_open, dry));
create table if not exists public.wsp_days (
  d date primary key, dry boolean not null default true, light text, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.wsp_state (k text primary key, v jsonb, updated_at timestamptz not null default now());

alter table public.wsp_trades enable row level security; alter table public.wsp_days enable row level security; alter table public.wsp_state enable row level security;
revoke all on public.wsp_trades, public.wsp_days, public.wsp_state from anon, authenticated;
grant select on public.wsp_trades, public.wsp_days to authenticated;
grant select, insert, update on public.wsp_trades, public.wsp_days, public.wsp_state to service_role;
drop policy if exists wsp_trades_read on public.wsp_trades; create policy wsp_trades_read on public.wsp_trades for select to authenticated using (public.px_is_allowed());
drop policy if exists wsp_days_read on public.wsp_days; create policy wsp_days_read on public.wsp_days for select to authenticated using (public.px_is_allowed());

-- The US close is 21:00 UTC in winter and 20:00 in summer; 21:40 UTC is after both. An hour later it is started once more, only if
-- today's session is not in yet. If both fail, the next evening plays the missed session first.
select cron.unschedule(jobid) from cron.job where jobname in ('phoenix-sched-wsp', 'phoenix-sched-wsp-again');
select cron.schedule('phoenix-sched-wsp', '40 21 * * 1-5', $c$select public.px_dispatch('wsp-test.yaml')$c$);
select cron.schedule('phoenix-sched-wsp-again', '45 22 * * 1-5',
  $c$select public.px_dispatch('wsp-test.yaml') where not exists (select 1 from public.wsp_state where k = 'last' and v #>> '{}' >= (now() at time zone 'America/New_York')::date::text)$c$);
