-- 29 Dec 2026 · the reasons in the briefs of the last weeks, read by supabase/functions/sectors/why.ts from the wire.json versions in this repo's history.
-- From here on every new brief is read when it comes in. Sentences about sectors only, nothing about anyone's positions. Safe to re-run.
insert into public.sector_notes (w, sector, dir, d, kind, txt, score) values
  ('2026-11-23', 'XLK', 1, '2026-11-27', 'weekly', 'Nvidia rose 31% on Monday after Huang''s reinstatement.', 12),
  ('2026-11-23', 'XLE', 1, '2026-11-27', 'weekly', 'Attacks on Saudi oil sites lifted Brent about 3% for the week.', 11),
  ('2026-11-23', 'SPY', 0, '2026-11-27', 'weekly', 'Stocks win back most of a crash week — up 5.6% as Huang returns to Nvidia.', 99),
  ('2026-12-07', 'XLK', -1, '2026-12-10', 'daily', 'An AI data centre slowdown hits tech.', 8),
  ('2026-12-07', 'XLK', 1, '2026-12-10', 'daily', 'Broadcom rose 1.99% after revenue nearly doubled.', 8),
  ('2026-12-07', 'XLE', -1, '2026-12-11', 'daily', 'Oil falls 6% on Iran peace hopes.', 10),
  ('2026-12-07', 'XLC', 1, '2026-12-11', 'daily', 'Meta rose about 5% after JPMorgan named it a top pick for 2027.', 8),
  ('2026-12-07', 'XLE', -1, '2026-12-11', 'weekly', 'Oil fell 7% on politics. A House vote against the war and a new Israeli government cut the risk premium.', 12.5),
  ('2026-12-07', 'SPY', 0, '2026-12-11', 'weekly', 'A Fed hike, AI funding fears and a 7% oil drop — the S&P falls 3.2% and nears a correction.', 99),
  ('2026-12-14', 'XLK', 1, '2026-12-16', 'daily', 'Chipmakers lead a rebound on China export hopes.', 10),
  ('2026-12-14', 'XLE', 1, '2026-12-16', 'daily', 'Oil jumps 3% on a surprise crude draw.', 10),
  ('2026-12-14', 'XLK', 1, '2026-12-17', 'daily', 'Nvidia leads a 3% rally as Lutnick defends it.', 9),
  ('2026-12-14', 'XLE', 1, '2026-12-17', 'daily', 'Oil jumps 4% after eight tankers are hit.', 10),
  ('2026-12-14', 'XLE', 1, '2026-12-18', 'daily', 'Brent gained 6.19% for the week and WTI 5.25%, oil''s biggest weekly gain in two months, after Thursday''s strikes on at least eight tankers.', 10),
  ('2026-12-14', 'XLE', 1, '2026-12-18', 'weekly', 'Oil rose about 5% on tanker attacks.', 12),
  ('2026-12-14', 'XLE', -1, '2026-12-18', 'weekly', 'Oil fell to four-month lows on Tuesday on growth worries and a projected surplus, despite continuing attacks on shipping.', 12),
  ('2026-12-14', 'SPY', 0, '2026-12-18', 'weekly', 'From Tuesday''s lows to a 3.3% weekly gain — the Nasdaq rises 5.5% as Washington eases the pressure on Nvidia.', 99),
  ('2026-12-21', 'XLE', 1, '2026-12-22', 'daily', 'Oil jumps 3% as tankers burn near Hormuz.', 10),
  ('2026-12-21', 'XLE', -1, '2026-12-23', 'daily', 'Oil drops 3.6% on Trump''s Iran comments.', 10),
  ('2026-12-21', 'XLK', -1, '2026-12-24', 'weekly', 'The chip export bill hit semiconductors on Tuesday, and the trade-truce extension helped on Wednesday.', 12),
  ('2026-12-21', 'SPY', 0, '2026-12-24', 'weekly', 'A second weekly gain and the Dow above 50,000 — in a holiday week driven by Washington.', 99)
on conflict do nothing;
