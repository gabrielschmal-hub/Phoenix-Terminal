-- 29 Dec 2026 · price history that grows by a day every day (supabase/functions/history). The bars live in the private storage bucket "bars"; this
-- table says which stocks are kept, which files exist and up to which session they go. Safe to re-run.
insert into storage.buckets (id, name, public) values ('bars', 'bars', false) on conflict (id) do nothing;

create table if not exists public.bars_state (
  ticker text primary key, keep boolean not null default true, pin boolean not null default false,        -- pin: always kept, never dropped for space
  have jsonb not null default '{}'::jsonb, splits jsonb not null default '[]'::jsonb,
  done_for date, tried_at timestamptz, fails int not null default 0, err text, seen_at timestamptz, updated_at timestamptz not null default now());
alter table public.bars_state enable row level security; revoke all on public.bars_state from anon, authenticated;
grant select, insert, update, delete on public.bars_state to service_role;

-- the names that are always kept: the MME list, the index funds, the sectors, SPX, VIX, gold, bonds and bitcoin. Any other stock joins when it is opened.
insert into public.bars_state (ticker, pin)
select t, true from unnest(string_to_array('AAPL ALAB AMD AMZN ARM AVGO CRWD DELL GOOG HOOD IBIT IBM INTC LRCX META MRVL MSFT MU NVDA ORCL PLTR QCOM SNDK SNOW SOFI TSLA '
  || 'SPY QQQ IWM DIA SPX VIX XLK XLF XLE XLV XLY XLP XLI XLU XLB XLRE XLC SMH GLD TLT BTC', ' ')) t
on conflict (ticker) do update set pin = true, keep = true;
-- the 110 biggest names on the US exchanges on 29 Dec 2026
insert into public.bars_state (ticker)
select t from unnest(string_to_array('NVDA AAPL GOOG MSFT AMZN TSM AVGO SPCX META TSLA MU BRK.B LLY JPM WMT AMD ASML V XOM JNJ INTC MA BAC ABBV CSCO ORCL COST '
  || 'PLTR LRCX PANW AMAT CAT CVX GE KO UNH HSBC MS HD PG MRK NFLX DELL GS RY RTX ARM BABA PM NVS GEV WFC KLAC MUFG TXN ANET '
  || 'SHEL SNDK AZN SAP C AXP TM AMGN LIN CRWD IBM STX BHP TMO SAN APH TD VZ NVO MRVL SHOP TMUS TTE MCD ABT PEP ADI DIS BA BLK '
  || 'NEE UBS WDC ETN UNP QCOM GILD T WELL TJX SMFG SCHW DE CRM BKNG BBVA BUD SCCO RIO UBER COP PFE BX HON', ' ')) t
on conflict (ticker) do nothing;

-- the last finished US session (Yahoo's figures are final some 25 minutes after the close)
create or replace function public.px_last_session() returns date language sql stable as $$
  select max(d)::date from generate_series((now() at time zone 'America/New_York')::date - 5, (now() at time zone 'America/New_York')::date, interval '1 day') d
  where extract(isodow from d) < 6 and (d::date < (now() at time zone 'America/New_York')::date or (now() at time zone 'America/New_York')::time >= time '16:25');
$$;

-- the next stocks to add a day to; a stock that failed waits 20 minutes, one that keeps failing a day
create or replace function public.px_bars_pick(p_n int default 6) returns table (ticker text, session date)
language sql security definer set search_path = public as $$
  update bars_state b set tried_at = now() from (
    select x.ticker from bars_state x where x.keep and (x.done_for is null or x.done_for < px_last_session())
      and (x.tried_at is null or x.tried_at < now() - case when x.fails >= 6 then interval '1 day' else interval '20 minutes' end)
    order by x.pin desc, x.done_for nulls first, x.seen_at desc nulls last, x.ticker limit least(p_n, 12) for update skip locked) q
  where b.ticker = q.ticker returning b.ticker, px_last_session();
$$;
create or replace function public.px_bars_fail(p_ticker text, p_err text) returns void language sql security definer set search_path = public as $$
  update bars_state set fails = fails + 1, err = p_err, updated_at = now() where ticker = p_ticker; $$;

-- every 2 minutes: a call only when something is due, so after the evening round it costs nothing. At most 300 stocks are kept (room on the
-- free plan for years); beyond that the ones not opened for the longest time stop growing. What they have stays.
create or replace function public.px_bars_tick() returns bigint language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from bars_state where keep and (done_for is null or done_for < px_last_session()) and (tried_at is null or tried_at < now() - case when fails >= 6 then interval '1 day' else interval '20 minutes' end)) then return null; end if;
  update bars_state set keep = false where ticker in (select ticker from bars_state where keep and not pin order by seen_at desc nulls last, ticker offset greatest(0, 300 - (select count(*)::int from bars_state where keep and pin)));
  return px_call_fn('history', '{"mode":"tick","n":6}'::jsonb);
end $$;
revoke execute on function public.px_bars_pick(int), public.px_bars_fail(text, text), public.px_bars_tick() from public, anon, authenticated;
grant execute on function public.px_bars_pick(int), public.px_bars_fail(text, text) to service_role;
do $$ begin perform cron.unschedule('px-bars'); exception when others then null; end $$;
select cron.schedule('px-bars', '*/2 * * * *', 'select public.px_bars_tick()');
