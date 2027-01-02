-- 2 Jan 2027 · the sectors' line of the day, a point a minute (Gabriel: "refresh every 1min like the rest of the universe"). Safe to re-run.
-- One row a minute of the regular session: the S&P 500 fund and the eleven sector funds, {ticker: price}. Written by universe_px with the prices it has just
-- read for the 1-minute tier, so no extra requests. Its own table: the tests read prices_intraday and must keep their 5-minute prices.
create table if not exists public.sector_minutes (d date not null, m smallint not null check (m between 0 and 390), px jsonb not null, primary key (d, m));
alter table public.sector_minutes enable row level security; revoke all on public.sector_minutes from anon, authenticated;
grant select, insert, update, delete on public.sector_minutes to service_role;
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'px-sector-minutes-prune';
  perform cron.schedule('px-sector-minutes-prune', '40 3 * * *', $c$delete from public.sector_minutes where d < current_date - 10$c$);
end $$;
