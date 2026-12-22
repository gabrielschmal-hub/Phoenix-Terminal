-- 23 Dec 2026 · 1-minute prices for the top ~1,150 US names (Gabriel, 22 Dec, after the 2-minute test: 200 runs,
-- no refusals, 99.8% each time, median quote 13 s old). Safe to re-run; runs after 20261222000100, which sets 2 minutes.
-- The slow-down in universe_px is unchanged: if Yahoo refuses, the top tier runs at most every 5 minutes for an hour.
-- Back to 2 minutes: set '*/2 13-21 * * 1-5' here and PX_REFRESH_S in web/index.html to 120.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'px-universe-top';
  perform cron.schedule('px-universe-top', '* 13-21 * * 1-5', $c$select public.px_call_fn('universe_px','{"tier":"top"}')$c$);
end $$;
