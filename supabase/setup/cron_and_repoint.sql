-- Phoenix Terminal: runs once, after the copy of Phoenix's database (see .github/workflows/clone-phoenix-db.yaml).
-- The workflow replaces __NEW_REF__ with the new project's reference before running this file.
-- 1. functions that call Phoenix's own project URL now call the new one
-- 2. the scheduled jobs: cleared here, then copied from Phoenix by the workflow; the terminal's own jobs below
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

-- Phoenix's own scheduled jobs are copied from Phoenix's database by the workflow (cron_from_phoenix.sql),
-- so whatever Phoenix runs on the day of the copy, the terminal runs too.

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
