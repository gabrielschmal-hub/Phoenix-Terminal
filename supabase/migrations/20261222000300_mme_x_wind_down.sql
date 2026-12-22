-- 22 Dec 2026 · MME-X takes no new trades (controls/mme_x_rules_v0_1.json, "entries": false). The job now runs only in the hours that have
-- prices and only while an arm X trade is open, so it stops by itself after the last exit. To restart: entries true, and
-- schedule '1-59/15 4-22 * * 1-5' with the plain px_dispatch call.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname = 'phoenix-mme-x';
  perform cron.schedule('phoenix-mme-x', '1-59/15 13-21 * * 1-5',
    $c$select public.px_dispatch('mme-x.yaml') where exists (select 1 from public.mme_ft_trades where arm = 'X' and status = 'open')$c$);
end $$;
