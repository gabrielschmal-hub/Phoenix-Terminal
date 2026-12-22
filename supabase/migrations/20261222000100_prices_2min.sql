-- 22 Dec 2026 · 2-minute prices for the top ~1,150 US names (test before 1 minute). Safe to re-run.
-- To go to 1 minute after the test: change the schedule below to '* 13-21 * * 1-5' and PX_REFRESH_S in web/index.html to 60.
alter table public.prices_universe add column if not exists quote_ts timestamptz;   -- the quote's own time at the exchange

-- One row per price run: what the test is judged on, and what the automatic slow-down reads.
create table if not exists public.px_price_runs (
  id bigint generated always as identity primary key, ts timestamptz not null default now(), tier text not null,
  symbols int, written int, seconds numeric, requests int, failed int, blocked boolean not null default false,
  median_age_s int, note text);
create index if not exists px_price_runs_tier_ts on public.px_price_runs (tier, ts desc);
alter table public.px_price_runs enable row level security;
revoke all on public.px_price_runs from anon, authenticated;
grant select, insert on public.px_price_runs to service_role;

do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('px-universe-top','px-price-runs-prune');
  perform cron.schedule('px-universe-top', '*/2 13-21 * * 1-5', $c$select public.px_call_fn('universe_px','{"tier":"top"}')$c$);
  perform cron.schedule('px-price-runs-prune', '25 3 * * *', $c$delete from public.px_price_runs where ts < now() - interval '30 days'$c$);
end $$;
