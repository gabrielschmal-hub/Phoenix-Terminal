-- 25 Dec 2026 · Stocks that were missing from Terminal's price list (Gabriel: PANW was a top Congress buy without a price or chart).
-- The list was seeded from universe.csv, whose newest export left out 108 mid and large US companies (Palo Alto Networks, Schwab, Intuit,
-- Lululemon, First Solar...). 1. adds them; 2. from now on every stock in Mission Control's Big money is added by itself each morning;
-- 3. a name for which Yahoo never has a price is taken out after 5 days, so it isn't asked for ever. Safe to re-run on every push.

insert into public.universe_meta (ticker, currency, tier)
select x.t, 'USD', x.tier from (
  select regexp_split_to_table(btrim('
      PANW SCHW IBKR EQNR INTU PCAR MPWR COHR VMRK HONA CARR BSBR BIDU BSP ECHO DLTR TROW ROKU FSLR AMCR UTHR CHTR
      CHRW FUTU BMNR LAMR LULU MAIR DOCU ICLR ARWR CONE AMKR AVTR FWONA', E' \n'), '\s+') t, 'top' tier
  union all
  select regexp_split_to_table(btrim('
      OSCR KYMR SBSW PCOR BRKR REXR VICR FIGR MTDR CIFR VCTR BLDR MBGL LOAR INGR DPC SNDR LSTR FTDR KLAR PIPR ACIW
      XMTR SPHR LAUR INSW ACMR JMKE CGAU ACHR USAR ITGR PARR ATMU SKYW OTTR UUUU IPAR PLMR LIFE FOUR NESR IOND GPCR
      GPOR BTDR ATKR EROC CSQR BBAR XNDU HAYW WTTR EXTR DNOW KALU ETOR SIND BANR NKTR INTR LIME BVC SSMR AEHR CDLR
      LASR LUNR COHU CMPR CEPU ICHR JBLU XIFR LLYVA ZG BATRA FOX NWS UA LILA LBTYB LBTYK FCNCB MANU', E' \n'), '\s+'), 'all') x
where not exists (select 1 from public.retired_tickers r where r.ticker = x.t)
on conflict (ticker) do nothing;

-- Names from the filings that can have no price: five were bought or delisted (not in the SEC's list, no trades at Yahoo), Trulieve
-- trades over the counter and Yahoo doesn't carry it. Without this they would be asked for in vain for five days first.
insert into public.retired_tickers (ticker, name, last_quote, reason) values
  ('SKYT', 'SkyWater Technology', '2026-07-30', 'stopped trading'), ('LBRDA', 'Liberty Broadband A', '2026-08-21', 'stopped trading'),
  ('CPRX', 'Catalyst Pharmaceuticals', null, 'stopped trading'), ('SILA', 'Sila Realty Trust', null, 'stopped trading'),
  ('TMHC', 'Taylor Morrison', null, 'stopped trading'), ('TCNNF', 'Trulieve Cannabis', null, 'no price at Yahoo')
on conflict (ticker) do nothing;

create or replace function public.px_universe_fill() returns jsonb
language plpgsql security definer set search_path = public as $$
declare d_et date := (now() at time zone 'America/New_York')::date; added text[]; gone text[] := '{}'; tr text;
begin
  -- every stock Big money can show: politicians' trades of $50k or more (12 months) and the tracked funds' latest quarter
  with pp as materialized (select payload->'members' m from snapshots where name = 'politicians.json' order by created_at desc limit 1),
       ih as materialized (select payload->'tickers' t, payload->>'latest_quarter' q from snapshots where name = 'institutional_holdings.json' order by created_at desc limit 1),
       w as (select t->>'ticker' tk from pp, jsonb_each(pp.m) m, jsonb_array_elements(m.value->'trades') t
             where t->>'amount' like '$%-%$%' and coalesce(t->>'reported', t->>'date') >= (current_date - 370)::text
               and nullif(regexp_replace(split_part(t->>'amount', '-', 1), '[^0-9]', '', 'g'), '')::numeric >= 50000
             union select e.key from ih, jsonb_each(ih.t) e, jsonb_array_elements(e.value) f where f->>'quarter' = ih.q),
       n as (select distinct regexp_replace(upper(btrim(tk)), '^([A-Z]+)\.([A-C])$', '\1-\2') t from w),
       i as (insert into universe_meta (ticker, currency, tier) select t, 'USD', 'all' from n
             where t ~ '^[A-Z]{1,5}(-[A-C])?$' and t <> 'BK'          -- BK trades as BNY; the site reads it as BNY
               and not exists (select 1 from retired_tickers r where r.ticker = n.t)
             on conflict (ticker) do nothing returning ticker)
  select array_agg(ticker order by ticker) into added from i;

  -- never priced after 5 days: not a listed stock (any more). Only while the price lane itself is alive, and never many at once.
  if (select max(quote_date) from prices_universe) >= d_et - 5 then
    select coalesce(array_agg(m.ticker order by m.ticker), '{}') into gone from universe_meta m
      where m.updated_at < now() - interval '5 days' and not exists (select 1 from prices_universe p where p.ticker = m.ticker);
    if cardinality(gone) between 1 and 60 then
      insert into retired_tickers (ticker, reason, backup) select m.ticker, 'no price at Yahoo', jsonb_build_object('meta', to_jsonb(m)) from universe_meta m where m.ticker = any(gone)
        on conflict (ticker) do nothing;
      delete from universe_meta where ticker = any(gone);
    else gone := '{}'; end if;
  end if;

  -- new names: fetch their price and their SEC filings now, also when the market is closed
  for tr in select distinct m.tier from universe_meta m where m.updated_at > now() - interval '10 minutes' and not exists (select 1 from prices_universe p where p.ticker = m.ticker) loop
    perform px_call_fn('universe_px', jsonb_build_object('tier', tr, 'force', true));
  end loop;
  if found then perform px_call_fn('sec_data', '{"mode":"cik"}'); end if;
  return jsonb_build_object('added', coalesce(added, '{}'), 'removed', gone);
end $$;
revoke all on function public.px_universe_fill() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'px-universe-fill';
select cron.schedule('px-universe-fill', '40 7 * * 1-5', 'select public.px_universe_fill()');   -- after the daily run has published the new filings
select public.px_universe_fill();
