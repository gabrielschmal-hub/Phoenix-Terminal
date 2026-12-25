-- 25 Dec 2026 · Six names whose old price could still show. They sat only in prices_live (left there by the retired GitHub price lane)
-- and were on no price list: BRK.A and RUSHB stopped in November, for example. The five that trade join the list; Whitestone (no price
-- since 13 July) is recorded as gone, and rows of names that no longer trade leave prices_live. Safe to re-run on every push.
insert into public.universe_meta (ticker, currency, tier)
select t, 'USD', 'all' from unnest(array['BRK-A','RUSHB','GOOGM','GOOGN','BACRP']) t
where not exists (select 1 from public.retired_tickers r where r.ticker = t)
on conflict (ticker) do nothing;
insert into public.retired_tickers (ticker, name, last_quote) values ('WSR', 'Whitestone REIT', '2026-07-13') on conflict (ticker) do nothing;
delete from public.prices_live l using public.retired_tickers r where r.ticker = l.ticker and l.quote_ts < now() - interval '10 days';
select public.px_universe_fill();
