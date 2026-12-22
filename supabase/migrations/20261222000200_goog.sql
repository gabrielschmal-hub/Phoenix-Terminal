-- 22 Dec 2026 · Google is always GOOG (Gabriel): GOOG joins the 2-minute price list, GOOGL moves to the 15-minute one.
insert into public.universe_meta (ticker, currency, asset_type, tier) values ('GOOG','USD','stock','top')
  on conflict (ticker) do update set tier = 'top', updated_at = now();
update public.universe_meta set tier = 'all', updated_at = now() where ticker = 'GOOGL' and tier <> 'all';
