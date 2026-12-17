-- 17 Dec 2026 · universe prices on Supabase instead of GitHub Actions (see supabase/functions/universe_px).
-- universe_meta: which tickers the price lanes cover and how often. tier 'top' (~1,150: 1,000 largest US stocks,
-- 150 largest US ETFs, index/sector ETFs) every 5 minutes; tier 'all' (the rest) every 15 minutes in 5 slices.
-- Seeded on 17 Dec from universe.csv (see TERMINAL_HANDOVER.md). Safe to re-run: nothing here deletes data.
create table if not exists public.universe_meta (
  ticker text primary key, currency text, market_cap numeric, market text, asset_type text,
  tier text not null default 'all', updated_at timestamptz default now());
alter table public.universe_meta enable row level security;
revoke all on public.universe_meta from anon, authenticated;
grant select, insert, update, delete on public.universe_meta to service_role;

-- Call one of the terminal's own edge functions with the vault JWT (same pattern as px_dispatch).
create or replace function public.px_call_fn(p_fn text, p_body jsonb default '{}'::jsonb)
returns bigint language sql security definer set search_path to 'public' as $$
  select net.http_post(
    url := 'https://xxvtefgkkyrzglkgsspb.supabase.co/functions/v1/' || p_fn,
    headers := jsonb_build_object('Content-Type','application/json',
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='phoenix_fn_jwt')),
    body := p_body, timeout_milliseconds := 140000);
$$;
revoke all on function public.px_call_fn(text, jsonb) from public, anon, authenticated;

-- Schedules (UTC; the function gates hours itself: top 09:25-16:10 New York, all from the European open). A run takes seconds.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('phoenix-universe-15m','px-universe-top','px-universe-all');
  perform cron.schedule('px-universe-top', '*/5 13-21 * * 1-5',     $c$select public.px_call_fn('universe_px','{"tier":"top"}')$c$);
  perform cron.schedule('px-universe-all', '2-59/15 7-21 * * 1-5',  $c$select public.px_call_fn('universe_px','{"tier":"all"}')$c$);
end $$;
