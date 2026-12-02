-- Phoenix Terminal: runs once, after the copy of Phoenix's database (see .github/workflows/clone-phoenix-db.yaml).
-- The workflow replaces __NEW_REF__ with the new project's reference before running this file.
-- 1. functions that call Phoenix's own project URL now call the new one
-- 2. the scheduled jobs (pg_cron) are created in the new project
-- 3. housekeeping for the IBKR bridge table

-- 1 ---------------------------------------------------------------------------------------
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc like '%tinribrtctphlmfytgqo%' loop
    def := replace(pg_get_functiondef(f.oid), 'tinribrtctphlmfytgqo', '__NEW_REF__');
    execute def;
  end loop;
end $$;

-- 2 ---------------------------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare j record;
begin
  for j in select jobname from cron.job where jobname like 'phoenix-%' or jobname like 'terminal-%' loop
    perform cron.unschedule(j.jobname);
  end loop;
end $$;

select cron.schedule('phoenix-expire-freeze',     '* * * * *',            $$select public.expire_freeze()$$);
select cron.schedule('phoenix-prune-intraday',    '15 2 * * *',           $$delete from public.prices_intraday where ts < now() - interval '7 days'$$);
select cron.schedule('phoenix-screener-watchers', '40 21 * * 1-5',        $$select public.refresh_screener_watchers(60)$$);
select cron.schedule('phoenix-mme-live',          '2-57/5 13-21 * * 1-5', $$select public.px_mme_live_watch()$$);
select cron.schedule('phoenix-sched-daily',       '0 5 * * 1-5',          $$select public.px_dispatch('daily.yaml')$$);
select cron.schedule('phoenix-sched-mme-s',       '5 14 * * 1-5',         $$select public.px_dispatch('mme-test.yaml')$$);
select cron.schedule('phoenix-sched-mme-w',       '5 15 * * 1-5',         $$select public.px_dispatch('mme-test.yaml')$$);
select cron.schedule('phoenix-sched-mme-shadow',  '5 16-20 * * 1-5',      $$select public.px_dispatch('mme-test.yaml')$$);
select cron.schedule('phoenix-sched-watchdog',    '*/10 5-17 * * 1-5',    $$select public.px_sched_watchdog()$$);
select cron.schedule('phoenix-mme-hourly',        '35 14-20 * * 1-5',     $$select public.px_mme_hourly()$$);
select cron.schedule('phoenix-mme-close',         '7 20,21 * * 1-5',      $$select public.px_mme_hourly()$$);
select cron.schedule('phoenix-fast-lane',         '*/5 13-21 * * 1-5',    $$
  select net.http_post(
    url     := 'https://__NEW_REF__.supabase.co/functions/v1/quotes',
    headers := jsonb_build_object('Content-Type','application/json',
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'phoenix_fn_jwt')),
    body    := '{}'::jsonb);
$$);
select cron.schedule('phoenix-screener-scan',     '2-59/5 13-21 * * 1-5', $$
  select net.http_post(
    url     := 'https://__NEW_REF__.supabase.co/functions/v1/screener_scan',
    headers := jsonb_build_object('Content-Type','application/json',
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'phoenix_fn_jwt')),
    body    := '{}'::jsonb);
$$);

-- 3 ---------------------------------------------------------------------------------------
select cron.schedule('terminal-ibkr-requests-prune', '20 3 * * *',
  $$delete from public.ibkr_requests where created_at < now() - interval '2 days'$$);
select cron.schedule('terminal-ibkr-requests-expire', '* * * * *',
  $$update public.ibkr_requests set status = 'error', error = 'The Phoenix Bridge did not answer in time', done_at = now()
    where status in ('pending','working') and created_at < now() - interval '45 seconds'$$);
select cron.schedule('terminal-orders-expire', '* * * * *',
  $$update public.order_requests r set status = 'expired', updated_at = now()
    from public.order_controls c
    where c.id = 1 and r.status in ('awaiting_approval','approved') and r.created_at < now() - make_interval(mins => c.max_age_min)$$);
