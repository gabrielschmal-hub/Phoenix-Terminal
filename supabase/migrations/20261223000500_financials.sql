-- 23 Dec 2026 · Financials: the companies the SEC file cannot keep current are read from Yahoo (sec_data mode "yfin").
alter table public.sec_fin add column if not exists y_checked_at timestamptz;
select cron.unschedule(jobid) from cron.job where jobname = 'px-fin-yahoo';
select cron.schedule('px-fin-yahoo', '4-59/5 * * * *', 'select public.px_call_fn(''sec_data'',''{"mode":"yfin"}'')');
