-- 25 Dec 2026 · Fewer GitHub jobs, so the repo can go private on 1 January inside the 2,000 free minutes a month (Gabriel).
-- Safe to re-run (terminal-db.yaml applies every file on every push).

-- 1. MME-X has no job of its own any more: it takes no new trades since 22 Dec, and the hourly MME run catches up on its
--    15-minute stop checks (trading/mme_x.py, catch_up). It cost a GitHub minute 36 times a day.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'phoenix-mme-x';
end $$;

-- 2. Status rows of jobs that no longer exist, so no health check waits for them.
delete from public.heartbeats where lane in ('yahoo', 'sched_mme_x');

-- 3. The clean-up of 23 Dec retired names whose quote stood still in Yahoo's fast source although they still trade (Madison
--    Square Garden Sports, Serica Energy, Alzchem, several Swiss lines). The retired GitHub price lane read Yahoo's other
--    source and kept writing them back, which is how it showed. These names come back; universe_px now checks an old
--    quote against that other source, so one that is really gone retires again by itself. Only the 23 Dec batch: a name
--    retired later stays retired when this file runs again.
select r.ticker, public.px_unretire(r.ticker) as back
from public.retired_tickers r join public.prices_universe p using (ticker)
where r.at < '2026-12-24' and p.quote_date > r.last_quote and p.quote_date >= date '2026-12-20';
