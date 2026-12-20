# Phoenix Wealth v2 — handover

Budgeting app (zero-based, YNAB-style) for Gabriel, Aldemar, close friends and family.
Goal: replace YNAB by 1 Feb 2027. Free tier only.

## Where things are
- Code: `web/` (single-file app `index.html`, PWA manifest, icons, `vercel.json`).
  Lives for now in the Phoenix-Terminal repo under `wealth/`; moves to its own repo later.
- Database: Supabase project `phoenix-wealth` (jbhhgxgkypjotyaqehzu, eu-central-1).
  Script: `sql/001_wealth.sql` (re-runnable). Applied 20 Dec 2026 as migration `pw_001_wealth_v2`.
- Tests: `tour.py` — every page at 390 px and 1440 px, light and dark, sample data;
  fails on console errors and sideways scroll. Screenshots land in `shots/`.

## How it works
- Data per plan as documents: `meta` (accounts, groups, categories, targets), `assign`
  (assigned per month), `moves` (log of money moved), `tx-YYYY-MM` (transactions).
- Browser calls only `pw_am_i_allowed`, `pw_my_plans`, `pw_create_plan`, `pw_load`,
  `pw_save`, `pw_share`. Tables have RLS on and no grants.
- Invite list: `wealth_admin.invites` (also blocks sign-up for anyone not on it).
- Roles per plan: owner, editor, viewer. Owner shares by e-mail; invite is claimed at the
  person's next sign-in. Viewers cannot save (checked in the database).
- Saves carry a version number; on conflict the app merges item by item (v1 engine).
- Backups: `wealth_backup.docs`, hourly (cron `wealth-backup-v2`), kept 30 days.
- `?demo` in the address: sample household, held in memory, nothing saved.
- v1 functions (`wealth_*`, table `public.wealth_docs`) untouched until v1 is retired.

## Log
- 2026-12-20 · v2.0-dev · Old Phoenix Supabase project paused (Terminal carries its jobs);
  Wealth project resumed. Database script 001 applied and tested (create, save, stale save
  refused, non-member load/share refused, viewer save refused, anon refused, direct table
  read refused — all in a rolled-back transaction). App re-skinned to the design system
  (light default, system font, blue accent, tokens with colour-blind and contrast hooks),
  moved onto plans, plan switcher and sharing in Settings, sample-data preview. Tour passes.

- 2026-12-20 · v2.1 · Press motion (spring), page entrances once per page, progress bars grow
  in, Ready to Assign counts up once a day; all off with reduced motion. Pinch and double-tap
  zoom off; fields 16 px on phones.
- 2026-12-20 · v2.2 · Reports → Calendar (daily spending heat map, Monday weeks, tap a day,
  expected charges marked, Safe today), Subscriptions (radar: steady payee + rhythm + price;
  price rises flagged; falls back to memo, then category + amount when there's no payee),
  Letters (weekly / monthly / quarterly, toggled in Settings, kept on the device; weekly judges
  everyday categories only and warns which ones run out before month end). Overview: unread
  letters on top, Safe to spend today + next 7 days. "Everyday" = categories used on 2.5+
  days a month over the last 3 full months.

## Open
- Settings controls for text size, contrast, colour-blind colours, reduced motion.
- YNAB import of full history (use YNAB's own export, then the built-in importer; check
  balances match YNAB account by account).
- Signed-out page with sample data before sign-in.
- Letter preferences and read state are per device; move to the plan per person later.
- Phone widget (after 1 Feb).
