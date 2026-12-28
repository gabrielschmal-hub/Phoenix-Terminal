-- 28 Dec 2026 · WSP v1.3: new entries are checked every hour of the US session (a step of mme-test.yaml -> trading/wsp_ft.py check).
-- "arm" keeps two books apart: hourly = v1.3, the test itself; close = v1.2, which buys at the closing price, as the comparison.
-- Safe to re-run.
alter table public.wsp_trades add column if not exists arm text not null default 'close';
alter table public.wsp_trades drop constraint if exists wsp_trades_ticker_d_open_dry_key;
create unique index if not exists wsp_trades_one on public.wsp_trades (arm, ticker, d_open, dry);

-- signed-in people may read today's checks; the rest of wsp_state (share counts, tomorrow's list, raw bars) stays with the jobs
grant select on public.wsp_state to authenticated;
drop policy if exists wsp_state_today on public.wsp_state; create policy wsp_state_today on public.wsp_state for select to authenticated using (k = 'today' and public.px_is_allowed());

-- the hourly check asks for today's 5-minute bars: the request is stored, then the wsp_bars function reads them from Yahoo
create or replace function public.px_wsp_pull(p_id text, p_tickers text[]) returns void language plpgsql security definer set search_path = public as $f$
begin
  insert into wsp_state (k, v, updated_at) values ('pull', jsonb_build_object('id', p_id, 'tickers', to_jsonb(p_tickers[1:80])), now())
    on conflict (k) do update set v = excluded.v, updated_at = now();
  perform px_call_fn('wsp_bars', '{}'::jsonb);
end $f$;
revoke execute on function public.px_wsp_pull(text, text[]) from public, anon, authenticated;
grant execute on function public.px_wsp_pull(text, text[]) to service_role;

-- notifications as for the MME test. A quiet first check or evening is a line in the Inbox ("summary", off by default); orders, stops,
-- closed trades and the gamma warning are "trades" (on). Same function as in 20261223000300, with WSP's two quiet titles added.
create or replace function public.px_push_topic(p_source text, p_title text) returns text
language sql immutable as $$
  select case
    when p_source in ('test','selftest') then 'always'
    when p_source = 'price_alert' then 'prices'
    when p_source = 'data_health' then 'data'
    when p_source = 'mme_hourly' and p_title ~* '· close' then 'summary'
    when p_source = 'mme_hourly' then 'hourly'
    when p_title ~* 'no trade|no new order|nothing' or p_title in ('MME test', 'WSP test', 'WSP practice') then 'summary'
    else 'trades' end;
$$;

-- a stop hit during the session, once per stock per day. The evening run books the exact result.
create table if not exists public.wsp_live_alerts (d date not null, ticker text not null, px numeric not null, at timestamptz not null default now(), primary key (d, ticker));
alter table public.wsp_live_alerts enable row level security; revoke all on public.wsp_live_alerts from anon, authenticated;
grant select on public.wsp_live_alerts to authenticated; grant select, insert, delete on public.wsp_live_alerts to service_role;
drop policy if exists wsp_live_read on public.wsp_live_alerts; create policy wsp_live_read on public.wsp_live_alerts for select to authenticated using (public.px_is_allowed());

create or replace function public.px_wsp_live_watch(p_test boolean default false) returns integer
language plpgsql security definer set search_path = public as $f$
declare
  et timestamp := now() at time zone 'America/New_York'; d_et date := (now() at time zone 'America/New_York')::date;
  lines text[] := '{}'; stops text[] := '{}'; r record; practice boolean := false;
begin
  if not p_test and (extract(isodow from et) > 5 or et::time < time '09:31' or et::time > time '16:05') then return 0; end if;
  for r in
    select t.ticker, t.stop, t.dry, p.last, (p.last - t.fill) / nullif(t.fill - (t.entry->>'stop0')::numeric, 0) rr
    from wsp_trades t join px_latest(array(select x.ticker from wsp_trades x where x.status = 'open' and x.arm = 'hourly')) p on p.ticker = t.ticker
    where t.status = 'open' and t.arm = 'hourly' and p.last <= t.stop and p.ts > now() - interval '15 minutes'
      and (p_test or (p.ts at time zone 'America/New_York')::time >= time '09:30') and (t.d_open < d_et or p.ts > t.updated_at)
      and coalesce(t.entry->>'sell_open', '9999') > d_et::text          -- sold at the open before earnings: no stop to hit
  loop
    insert into wsp_live_alerts (d, ticker, px) values (d_et, r.ticker, r.last) on conflict do nothing;
    if found then
      stops := stops || r.ticker; practice := practice or r.dry;
      lines := lines || format('%s stopped · %s went through the %s stop%s', r.ticker, round(r.last, 2), round(r.stop, 2),
        case when r.rr is not null then ' · about ' || case when r.rr >= 0 then '+' else '−' end || round(abs(r.rr), 2) || 'R' else '' end);
    end if;
  end loop;
  if array_length(lines, 1) is null then return 0; end if;
  insert into push_outbox (title, body, url, tag, source, target_endpoint)
  values (case when practice then 'WSP practice · ' else 'WSP test · ' end || array_to_string(stops, ', ') || ' stopped', array_to_string(lines, E'\n') || E'\nExact result after the US close.', '/#tests',
          'wsp-live-' || to_char(now(), 'HH24MI'), case when p_test then 'selftest' else 'wsp_live' end, case when p_test then 'https://nowhere.invalid/test' end);
  return array_length(lines, 1);
end $f$;
revoke execute on function public.px_wsp_live_watch(boolean) from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'phoenix-wsp-live';
select cron.schedule('phoenix-wsp-live', '* 13-21 * * 1-5', 'select public.px_wsp_live_watch()');
