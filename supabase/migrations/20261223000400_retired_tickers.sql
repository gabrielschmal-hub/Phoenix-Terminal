-- 23 Dec 2026 · Tickers that stopped trading (bought, merged, renamed, delisted). Gabriel's rule: a name outside the 100
-- largest US stocks that has had no price for 10 days (30 for European listings: some small ETFs trade rarely) is taken out of Terminal; one of the 100 largest is kept and flagged.
-- Every row removed is kept here in `backup`, so a name can be put back. Trade history and test results are never touched.
create table if not exists public.retired_tickers (
  ticker text primary key, name text, last_quote date, market_cap_b numeric, reason text not null default 'stopped trading',
  at timestamptz not null default now(), backup jsonb not null default '{}'::jsonb);
alter table public.retired_tickers enable row level security;
revoke all on public.retired_tickers from anon, authenticated;
grant select, insert, update, delete on public.retired_tickers to service_role;

create or replace function public.px_retire_dead(p_days int default 10) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d_et date := (now() at time zone 'America/New_York')::date; led jsonb; kept text[]; gone text[]; newest date;
begin
  -- only when the price lane itself is alive: a stopped lane must never look like dead companies
  select max(quote_date) into newest from prices_universe;
  if newest is null or newest < d_et - 5 then return jsonb_build_object('skipped', 'prices are not updating'); end if;
  select payload->'rows' into led from snapshots where name = 'universe_ledger.json' order by created_at desc limit 1;
  if led is null then return jsonb_build_object('skipped', 'no universe list'); end if;

  create temp table _dead on commit drop as
    with us as (select e.k, (e.v->>'mc')::numeric mc, e.v->>'nm' nm, row_number() over (order by (e.v->>'mc')::numeric desc nulls last) rk
                from jsonb_each(led) e(k, v) where e.v->>'at' = 'stock' and e.v->>'mk' = 'US')
    select p.ticker, p.quote_date, coalesce(us.nm, led->p.ticker->>'nm') nm, us.mc, us.rk
    from prices_universe p left join us on us.k = p.ticker
    where p.quote_date < d_et - case when p.ticker ~ '\.[A-Z]{2}$|\.L$' then greatest(30, p_days) else p_days end;
  select array_agg(ticker) into kept from _dead where rk <= 100;
  delete from _dead where rk <= 100;
  delete from _dead d where exists (select 1 from mme_ft_trades t where t.ticker = d.ticker and t.status in ('open','pending'))
     or exists (select 1 from trade_book t where t.ticker = d.ticker and t.status = 'open')
     or exists (select 1 from ic_forward t where t.ticker = d.ticker and t.status in ('open','pending'))
     or exists (select 1 from option_trades t where t.ticker = d.ticker and t.status = 'open');
  -- a runaway guard: more than 3% of the list at once is a data fault, not 200 takeovers in a day
  if (select count(*) from _dead) > greatest(150, (select count(*) * 0.03 from prices_universe)) then
    return jsonb_build_object('skipped', 'too many at once', 'n', (select count(*) from _dead)); end if;

  insert into retired_tickers(ticker, name, last_quote, market_cap_b, backup)
    select d.ticker, d.nm, d.quote_date, d.mc, jsonb_build_object('price', to_jsonb(p), 'meta', to_jsonb(m), 'live', to_jsonb(l), 'watch', to_jsonb(w))
    from _dead d left join prices_universe p using (ticker) left join universe_meta m using (ticker) left join prices_live l using (ticker)
    left join lateral (select jsonb_agg(to_jsonb(x)) w from watch_tickers x where x.ticker = d.ticker) w on true
  on conflict (ticker) do update set last_quote = excluded.last_quote, at = now(), backup = excluded.backup;
  delete from prices_live x using _dead d where x.ticker = d.ticker;
  delete from prices_universe x using _dead d where x.ticker = d.ticker;
  delete from universe_meta x using _dead d where x.ticker = d.ticker;
  delete from watch_tickers x using _dead d where x.ticker = d.ticker;
  delete from sec_fin x using _dead d where x.ticker = d.ticker;          -- public filings: can be downloaded again
  select array_agg(ticker order by ticker) into gone from _dead;
  return jsonb_build_object('removed', coalesce(array_length(gone, 1), 0), 'tickers', gone, 'kept_top_100', kept);
end $$;
revoke all on function public.px_retire_dead(int) from public, anon, authenticated;

-- put one back (after a trading halt, say): select public.px_unretire('XYZ');
create or replace function public.px_unretire(p_ticker text) returns boolean
language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  select backup into b from retired_tickers where ticker = p_ticker;
  if b is null then return false; end if;
  if jsonb_typeof(b->'meta') = 'object' then insert into universe_meta select * from jsonb_populate_record(null::universe_meta, b->'meta') on conflict do nothing; end if;
  if jsonb_typeof(b->'price') = 'object' then insert into prices_universe(ticker, last, prev_close, volume, currency, source, quote_date, updated_at, quote_ts)      -- chg_pct is worked out by the table
    select ticker, last, prev_close, volume, currency, source, quote_date, updated_at, quote_ts from jsonb_populate_record(null::prices_universe, b->'price') on conflict do nothing; end if;
  if jsonb_typeof(b->'watch') = 'array' then insert into watch_tickers select x.* from jsonb_array_elements(b->'watch') e, jsonb_populate_record(null::watch_tickers, e) x on conflict do nothing; end if;
  delete from retired_tickers where ticker = p_ticker;
  return true;
end $$;
revoke all on function public.px_unretire(text) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'px-retire-dead';
select cron.schedule('px-retire-dead', '45 4 * * 1-5', 'select public.px_retire_dead()');
select public.px_retire_dead();
