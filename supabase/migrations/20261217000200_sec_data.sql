-- 17 Dec 2026 · SEC data for the whole US universe, filled by the edge function sec_data (no GitHub minutes).
-- Insider trades (Form 4) for every US stock in universe_meta, and quarterly financials from SEC XBRL company facts.
-- The terminal reads these only when Phoenix's own snapshots (insider_trades.json / fin_bundle.json) have nothing
-- for a ticker (views fin_sec and ins_sec). Safe to re-run: nothing here deletes data.

create table if not exists public.sec_cik (ticker text primary key, cik bigint not null, name text, updated_at timestamptz default now());
create index if not exists sec_cik_cik on public.sec_cik(cik);

create table if not exists public.sec_state (k text primary key, v text, updated_at timestamptz default now());

create table if not exists public.sec_f4_queue (
  accession text primary key, cik bigint, ticker text, filed date, form text, path text,
  status text not null default 'new', tries int not null default 0, err text, updated_at timestamptz default now());
create index if not exists sec_f4_queue_new on public.sec_f4_queue(status, filed desc);

create table if not exists public.sec_insider_tx (
  accession text not null, n int not null, ticker text not null, filed date, date date, name text, role text,
  code text, acq_disp text, side text, shares numeric, price numeric, value numeric, held_after numeric,
  plan_10b5_1 boolean, amended boolean, url text, primary key (accession, n));
create index if not exists sec_insider_tx_tk on public.sec_insider_tx(ticker, date desc);

create table if not exists public.sec_fin (
  ticker text primary key, cik bigint, f jsonb, nq int, last_q date, checked_at timestamptz, updated_at timestamptz default now());

do $$ declare t text; begin
  foreach t in array array['sec_cik','sec_state','sec_f4_queue','sec_insider_tx','sec_fin'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Schedules (UTC). sec_data paces itself under SEC's 10 requests/second limit.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('px-sec-cik','px-sec-index','px-sec-f4','px-sec-fin');
  perform cron.schedule('px-sec-cik',   '17 4 * * *',     $c$select public.px_call_fn('sec_data','{"mode":"cik"}')$c$);
  perform cron.schedule('px-sec-index', '7,37 * * * *',   $c$select public.px_call_fn('sec_data','{"mode":"index"}')$c$);
  perform cron.schedule('px-sec-f4',    '1-59/3 * * * *', $c$select public.px_call_fn('sec_data','{"mode":"f4"}')$c$);
  perform cron.schedule('px-sec-fin',   '* * * * *',      $c$select public.px_call_fn('sec_data_fin','{"mode":"fin"}')$c$);
end $$;
