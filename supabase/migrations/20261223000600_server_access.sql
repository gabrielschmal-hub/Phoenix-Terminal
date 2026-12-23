-- 23 Dec 2026 · The server functions could not read two tables made this afternoon (new tables no longer get these rights by
-- themselves). push: each person's choices in "What to send" were saved but not followed. chain: the levels worked out for
-- a stock were not kept for the day, so every visit asked for its options again. Safe to re-run.
grant select on public.push_prefs to service_role;
grant select, insert, update, delete on public.chain_levels to service_role;
