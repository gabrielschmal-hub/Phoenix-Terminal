# Phoenix (was Phoenix Wealth) v2 — handover

Budgeting app (zero-based, YNAB-style) for Gabriel, Aldemar, close friends and family.
Goal: replace YNAB by 1 Feb 2027. Free tier only.

## Remember: a Phoenix account, later a company (Gabriel, 23 Dec 2026)
Gabriel wants his name out of the privacy notice. Later he creates an account for Phoenix, and eventually a company. Remind him; reminder set for 9 January 2027.
- **Until then** the notice names nobody. The law (GDPR article 13) asks for the name and contact of whoever is responsible, so this is only for friends and family he invites himself. **Before inviting anyone else, before charging, or before opening to the public, a name must be back in**: his, or the company's.
- **When the Phoenix account exists** (one e-mail address of its own, with two-step login): put it in `WHO` and `MAIL` at the top of `web/account.js` and change `LEGAL_V`; change the sender address in `supabase/functions/wealth-letters-push/index.ts`; add it as an admin (`wealth_admin.admins`; `sql/004_people.sql` names his private address); move GitHub, Vercel, Supabase and the web domain to it.
- **When the company exists**: its name, address and VAT number in the notice and terms, data contracts with Supabase and Vercel in its name, paid Vercel plan, lawyer's review, and everyone agrees to the new version once.
- His first name is still on the product page, the sign-in help and the invitations ("Gabriel lets people in himself"). Search for `Gabriel` in `web/`.

## Where things are
- Code: `web/` (`index.html` with the page and its styles, `app.js` with the program, PWA manifest, icons, `vercel.json`).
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

- 2026-12-20 · v2.3 · Quick add (+ opens a number pad; usual combos and recent categories as
  chips; payee picks its usual category). Payee memory (2+ uses, 60%+ share). Import matches
  bank rows to hand-typed entries (same account and amount within 3 days), fills their payee,
  and categorises new rows from history. Can I afford it? (Overview). Payday setting (Settings)
  drives Safe to spend and the weekly letter. Goal dates on balance/by-date targets. Month-end
  sweep card in the last 3 days. Shared plans: who added what (t.by), activity feed, optional
  equal split with settle up (meta.split). Face ID lock (passkey on the device, asks after 2 min
  away). Hide amounts (eye button). Letter notifications: sw.js, wealth.push_subs, edge function
  wealth-letters-push (verify_jwt off; checks x-cron-key from Vault), pg_cron Mon 06:30 UTC,
  1st 06:35, quarter 06:40; notices carry no figures. Line icons option. Month close summary
  (days 1–7, once per month per device). Scripts 002 and 003 applied. Tests: tests/features.py
  (20 checks incl. virtual passkey) + tour.

- 2026-12-20 · v2.4 · Overview spacing: every block 16 px apart. Safe to spend, next 7 days
  and Can I afford it? moved from Overview to Reports → Forecast. Forecast rebuilt with what-if
  scenarios saved in the plan (meta.whatif): income stops, income changes (% or €), spending
  changes (one category or all, % or €), one-offs; each from a chosen month, for N months or
  ongoing; they stack. Chart shows scenario vs as now; tiles show the gap; banner says the month
  money runs out; month-by-month table. Tests: features.py now 26 checks.

- 2026-12-20 · v2.5 · Spending report: exclude categories (per device, per plan) and tap a
  category to see each purchase by month (also from Overview's top spending). Letters open as
  full reports: key-figure tiles, day/week/month bars, where it went vs usual, biggest purchases,
  watch list and next 7 days (weekly), month-end state (monthly), subscriptions, goals, summary.
  Search: magnifier in the top bar, ⌘K / Ctrl+K or "/": pages, actions, categories, accounts,
  scheduled payments, transactions by payee, memo, category or amount. Scheduled payments
  (meta.scheduled): weekly to yearly or once, shown on the calendar, in next 7 days, letters and
  Subscriptions; optional auto-record on the day (uncleared, memo "Scheduled"), skipped if a
  matching entry exists within 3 days. Detected charges can be scheduled or hidden
  (meta.radarHide). Phone top bar: "Wealth" word hidden under 430 px to fit. Tests: 42.

## v2.6 · 22 Dec 2026 · product page, other people, 90 days
- **Overview** answers three things: where you stand, what to do now (`todoList()`, most urgent first), what's coming (`radar90()`: day-by-day balance from scheduled payments, detected charges, the usual pay found by `salaryGuess()` and an average daily spend). Floor and accounts are in the 90-day sheet (`settings.floor`, `settings.flowAcc`). Safe to spend stays on Forecast, as Gabriel asked.
- **Payday plan** `ppPlan(month)`; `settings.payDone` = the pay already dealt with. **Goals** `goalJudge()` compares with the money really left over in the last three full months.
- **Splits**: `t.parts=[{cat,amount}]`, `t.cat=null`. Totals go through `legs()/allLegs()`. **Refunds, duplicates**: `tidyList()`; answers are kept on the transaction (`refundOf`, `refundOk`, `dupOk`).
- `cat.ess` true/false (else guessed by name), `meta.renewals`, life events = several what-ifs with a `name`.
- **Letter**: opens as a story (`openStory`), full report behind it. Notices name a category and a percentage, never an amount (`headline.ts`); "discreet" is `push_subs.quiet`. `#story-weekly` and `#people` are the links notices open.
- **People** (sql/004): `pw_request_access` is the only function open to anyone; `pw_me`, `pw_set_name`, `pw_delete_account`, `pw_plan_people`, `pw_member_set`, `pw_invite_cancel`, `pw_leave`, `pw_rename_plan`, `pw_delete_plan`, `pw_admin_people`, `pw_admin_set`. Admins are in `wealth_admin.admins`. Sign-ups stay closed to anyone not let in. `#join` opens "Create your account".
- **Product page** (`web/landing.js`, photos in `web/landing/`, licences in `web/landing/CREDITS.md`): live since 22 Dec 2026, approved by Gabriel. Real photographs and pieces of the real app captured from the sample household. `LANDING = false` in index.html turns it off. It shows only to signed-out visitors in a browser, never in the Home Screen app or on `#join` / `#signin`. To change it, edit `tests/landing_build/landing.src.js` and run `build.py` (paths at the top); `cap.py` re-captures the app pieces. Tests: `tests/landing.py`. Rejected before: drawn or particle scenes ("super AI").
- **Checked against the design system and the checklist** (22 Dec 2026): sample data labelled on the product page, footer links at least 40 px tall, 90-day chart labels at least 11 px on phones. Deliberate differences on the product page only: black buttons instead of accent blue, white and light grey backgrounds, always light.
- **Tests**: `tests/features.py` (64), `tests/people.py` (25, pretend server), `tests/tour.py`, `node tests/headline.mjs`, `tests/people.sql` (62 access rules, on a local throwaway Postgres with stubs for auth, vault, net and cron; run 001 to 005 first), `tests/sync.py` (10).
- Order for a release: database script, then the notice function, then the site.

## Open
- Settings controls for text size, contrast, colour-blind colours, reduced motion.
- YNAB import of full history (use YNAB's own export, then the built-in importer; check
  balances match YNAB account by account).
- Signed-out page with sample data before sign-in.
- Letter preferences and read state are per device; move to the plan per person later.
- Notifications need a real iPhone test (Home Screen app, iOS 16.4+); the sender is tested with a dry run and a fake device.
- "Paid by" is set in quick add only; the full transaction sheet doesn't show it yet.
- Face ID lock is a screen lock on the device (passkey checked locally), not a second sign-in factor.
- Phone widget (after 1 Feb).

## v2.7 · 22 Dec 2026 · desert sign-in (live, approved by Gabriel)
- Sign in / Create account sit over the dune photo from the product page (`auBg()`, `#aubg`, `.au`). The background is one element outside `#app`, so redraws don't restart it; `up` moves closer for a new account, `leave` walks past the ridge into the app. The logo goes back to the product page. Enter now creates the account when that form is open.
- Accounts are created without confirming the e-mail address (auto-confirm is on). Before inviting more people: own e-mail sender + confirmation.

## v2.8 · 22 Dec 2026 · sending only what changed (live)
- The check every 60 seconds and on coming back to the app now calls `pw_sync(plan, {doc: rev})` (`sql/005_sync.sql`) instead of loading the whole plan. The answer holds only newer documents, the caller's plans and the people in the plan. Nothing new means no redraw. Measured on Gabriel's plan before compression: 290,894 bytes before, 773 after.
- `supaSync()` falls back to `supaLoad()` when the function is missing, the document count differs, or the person is no longer in the plan. `applyDocs` ignores a document older than the one already saved from this device. Versions are reset when the plan changes.
- Order to publish: `005_sync.sql` first, then the app. Tests: `tests/sync.py` (10), `tests/people.sql` (62; run 001 to 005 first, without the pg_net line locally).

## v2.8.1 · 22 Dec 2026 · desert lock screen (live, approved by Gabriel)
- The Face ID lock uses the dune photo (`#lk`, `showLock`/`hideLock`); unlocking fades past the ridge into the app. The sample-data note on the product page sits at the bottom of the first screen (`.lp-note`). Full-screen photos use `100lvh` so they reach behind Safari's floating bar, and the status-bar strip (`body::before`) is off on these screens.

## v2.9 · 22 Dec 2026 · Your budgets, and trips with friends (live 23 Dec)
- **Your budgets** (`#budgets`, `bdView` in `web/trips.js`): opens from the budget's name at the top of the app. Lists budgets (what's left to assign; for budgets not open, the last figure seen on this device) and trips (what you owe or are owed). New budget, new trip, share.
- **Trips** (`#trip/<id>`, `web/trips.js`, `sql/006_trips.sql`): own tables, never linked to a plan. Expenses split equally, by amount or by shares, whole cents; settle up in as few payments as possible (exact up to 12 people with a balance). Changing an expense needs its current version, so nobody overwrites anybody. The earlier version and removed expenses are kept 30 days.
- **Private link** (`#t=<32 hex>`): a friend picks a name and gets a key for that one trip, kept in their browser; the database stores only its fingerprint. With an account the trip joins the account. Everyone in the trip can send the link; whoever made it can replace it, which also signs out every guest. Signed-out visitors can call six trip functions, each useless without a valid link or key.
- **Your part in your budget** (`tpApply`): one transaction per expense you're in, id `tp_<item>_<person>`, split into your category and "Owed by friends" (`cat.owed`). That category carries a negative balance from month to month, is never "overspent" and never counts as spending (`budgetFor`, `spendTx`, `spendingByCat`, `monthFlows`, `chipCls`, `targetLine`). A bank copy of the same payment shows under "Worth a look".
- Not in yet: expenses in another currency than the trip's, receipts, notifications for trips.
- Checked: Gabriel's real plan, 42 months, every figure identical before and after the engine change.
- **Published** 23 Dec: `006_trips.sql` as migration `wealth_006_trips`, then the app. Publish in that order when rebuilding. Tests: `tests/trips.sql` (74 rules) and `tests/trips.py` (40, the real app against a local Postgres; `tests/fresh.sh` makes the database).


## v2.29 · 2 Jan 2027 · who can get in (live 2 Jan)
Gabriel, 2 Jan: Aldemar couldn't get in; only Aldemar may sign in, everyone else needs an approved link from Gabriel to register, nobody else gets in.
- **What happened to Aldemar**: he was on the list but never made his account. He tried to sign in on the normal page; the first time needs his personal link (`#join=` and a code that works once, for his e-mail only). In Settings, Who can use Phoenix, "Send link".
- **`sql/016_doors.sql`**: who isn't on the list is switched off in the sign-in service itself (`auth.users.banned_until`) and signed out everywhere; a trigger on `wealth_admin.invites` keeps that in step when Gabriel lets someone in or blocks them. Nothing is deleted. The admin is never switched off.
- Four accounts from November (before the list existed, no budgets) were switched off that way.
- **From a trip nobody makes an account by themselves any more**: guests ask with their e-mail (`pw_trip_signup` answers have, sent or asked), Gabriel gets the notification, says yes and sends the link. The trip waits on their device (`phoenix.wealth.tripAsked`) and moves in when they open it. Using a trip through its private link still needs no account.
- The sign-in page says what someone without an account needs, and what it means when an account is switched off.
- Tests: `tests/doors.sql` (21), `tests/invites.sql`, `tests/invites.py` (48).

## v2.28 · 2 Jan 2027 · adding a transaction, scheduled payments that say so, a bar for what's left (live 2 Jan)
Gabriel, 2 Jan, from his iPhone: show what's left in a category while adding; pull the page down to close it; the AMEX check lay under the keyboard; letters slid sideways; different versions of the transaction page; his rent had been added without a word; a full green bar on a line with nothing left looked like money to spend.
- **The quick page** (`openQuickAdd`, `qaPaint`): he chose the tiles (the five categories used most, and "All categories"). The two others, a version close to the old page and one in two steps, are in the history of this file's commit of 2 January.
- **What's left** (`leftIn`, `leftLine`): now and after, on the quick page, the full page (an entry being changed is given back first), Apple Pay purchases and payments that ask first. The category pickers say it too (`catOptions(sel, in, day, ex)`).
- **Sheets** (`openSheet`): pull down to close (`sheetPull`), from the top only; with something typed, "Open it again" brings the same page back (`sheetAway`, `SHEET_KEEP`). `sheetFit` lifts a sheet above the iPhone's keyboard with visualViewport. Sideways scrolling is off; the letter's table fits the page.
- **Balance check**: on phones with Phoenix's own number pad, so no keyboard opens.
- **Scheduled payments**: a message of 2.6 seconds was all there was, and in the first week of a month "December is closed" opened on top of it. Now a card on the overview stays until it's seen (`scCard`, `t.told`). On the day: add and tell, ask first (`s.ask`, with `auto: false` so older copies of the app leave it alone), or calendar only. Adding the same payment by hand warns (`twinOf`). `scThere` also recognises the same name at nearly the same price.
- **Notification on the morning**: `sql/015_due.sql` (column `push_subs.due`, `pw_push_due`, `pw_push_due_set`, daily job 06:20 UTC) and `due.ts` in `wealth-letters-push`. **Order when publishing: database, function, app.** Names and amounts, unless the person chose discreet.
- **The bar** (`leftBar`): green is what's left of what there was this month, empty when all is spent; goals, yearly costs, tax and card payments are blue.
- **Tests**: `tests/add.py` (159), `tests/due.mjs` (70, same days as the app), `tests/due.sql` (14). `tests/noclose.py` keeps the new-month greeting out of tests that use today's date; `features.py` and `trips.py` now run on a fixed day.
- Not tried on a real iPhone: the keyboard fix, pulling down, the morning notification.

## v2.27 · 29 Dec 2026 · How Phoenix works: a tour, a routine, tips (live 29 Dec)
Gabriel, 29 Dec: a small walkthrough of the sections, with tips and tricks on how to use the app best.
- **`web/guide.js`** (new script, `gd-`; loaded with the others, translated and kept offline like them: `i18n/tool.js` FILES, `tests/stamp.py` counts 18).
- **The page** (`gdOpen`): the idea in three lines, a tour per screen, a routine (when paid, before buying, once a week, on the 1st), tips with "Try it". In Settings, "How Phoenix works", and in the search.
- **The tour** (`gdStart`, stops in `GD_S`): five screens, 3 to 6 stops each, on the person's own figures. A window around the real thing with the text beside it, and a dot that taps, holds, drags or swipes. A stop whose target isn't on the screen is left out. After each screen: go on, or enough. It never changes anything; the open report and month are put back.
- **Offered once** at the top of the overview (`gdCard`), to everyone who has an account in their budget, until it's taken or turned down. What was seen stays on the device (`phoenix.wealth.guide`).
- **A new feature worth knowing** gets a stop in `GD_S` or a line in `GD_T`; `tests/guide.py` walks through all of it in three languages and on seven screen sizes and fails when a target has moved.
- The Portuguese letter named the "One-off" button differently from the button itself; corrected.
- No database change.

## v2.26 · 29 Dec 2026 · Letters that say what to do, a realistic 90 days (live 29 Dec)
Gabriel, 29 Dec: the letter should change with the results, with concrete actions for the next month, name one-offs and teach new users to read their finances; the next 90 days should show what usually happens (food, takeout, gym), from the last 3, 6 or 12 months, in a pop-up.
- **What's usual** (block "hb-" in `app.js`), from full months only. Purchases are split into four: regular charges and scheduled payments (`isRegular`, on their own day), charges that stopped (an old rent, `radar().gone`, not counted), one-offs (`onces`), and the rest: usual spending per category (`habits`). Often bought: spread over the week the way it was; about once a month (gym): on its day; now and then: evenly. A weekly shop at a steady price is usual spending, not a subscription.
- **One-offs**: at least 4% of a normal month (and 50), 1.5 times the category's normal month, 3 times its normal purchase, not seen before from the same payee, not covered by a monthly amount. Needs three full months. `t.once` on a transaction is the person's own word (1 or 0), set with the "One-off" button in the letter. One bigger than a whole month (a house deposit) is left out of every estimate.
- **How far back** (`lookBack`): 3, 6 or 12 months; `settings.look` if picked, otherwise the length that would have been closest for the last three months. The pop-up says how far off it would have been.
- **Range** (`quarters`): the dearest and the cheapest three months in a row of the last year, one-offs included. One-offs in the line itself: the middle of those stretches (`settings.noOnce` turns it off). Needs six months.
- **A year ago** (`yearAgo`): one-offs of the same weeks last year, offered as "Plan it" (a yearly scheduled payment) or "Not again" (`t.again = 0`). Not counted until planned. Renewals with a cost are in the 90 days now.
- **Steps** (block "lr-", `monthSteps`, `weekSteps`): spending more than earning; an amount that's always missed (what it really takes, or how often the old one is enough for); one that's never used up, right after it; extra costs coming (`comingIn`); a category that cost more (more often, or dearer each time); a pot for one-offs (`cats` with `once`); a price rise; money without a job. At most three, biggest first; after a tap the next one takes its place. After the 20th they're about the next month. Savings and goals are never suggested for a cut.
- **The letter**: compared with and without one-offs, one thing that went well, one lesson that depends on what happened (`letterLesson`), steps with buttons, what's coming, "How to read this" (open for the first three monthly letters). The story ends with the steps. Old letters teach but ask nothing.
- `save("meta")` now always works everything out again: a payment just scheduled used to be missing from the 90 days until something else changed.
- Checked by looking back: in the made-up budget of `tests/coach.py` a 90-day guess from 1 October is off by its one-offs and little else. Not checked against Gabriel's real history.
- The sample budget has only three full months, so it shows no range and no one-offs.
- Tests: `tests/coach.py` (new). No database change.

## v2.25 · 28 Dec 2026 · paydays you set, nothing selected by accident (live 29 Dec)
- **Paydays** (`settings.pays`, block "paydays" in `app.js`): a list of `{ id, name, freq: month | twice | 2w | week, days, on, amount, next, payee, since }`. Gabriel is paid on the 27th and uses it for the next month, by an amount that changes a little; the old code ignored his payday and took the biggest income of each month, which in his imported history falls on other days and is mixed with balance corrections.
  - **Phoenix keeps calendar months.** Rent, bills, reports and budgets shared by two people with different paydays need that. Each monthly pay says which month it's for (`next`; from the 20th on, the next month is the suggestion). Pays that come more often fill this month first.
  - `pays()` falls back to a guess (`salaryGuess`, on the day in the old `settings.payday` if that was set) and says that it's one: "When are you paid, and how much?" on the overview.
  - `payHits` finds which incomes were that pay: a few days around the date, from the same payer if one was picked, balance corrections never. `payAmt` is the average of the last three, leaving out what is more than 35% off (a 13th, a bonus). Amounts that are expected are shown without cents.
  - `payUntil` is the day the money has to last to: the end of the month, or an earlier pay that's for this month too. "Safe to spend", the letters and "days to payday" use it. `earnedFor` counts a pay in the month it's for ("Spent in January, of … earned"). The payday planner opens on that month and says why. `payEvents` feeds the next 90 days, whose short list always has the next pay in it.
  - A scheduled payment that brings money in still wins over the paydays, so nothing is counted twice.
  - Changed in Settings, Your budget, Paydays, or by tapping the pay in "Next 90 days" (`pdOpen`, `pdEdit`). Asked in the starting budgets for Employed and Retired (`payFields`, shared by both). Freelancers and students have no payday to set, but can add one.
- **Selecting text** is off in the app and its sheets; fields, texts meant to be copied and the legal texts keep it (`[style*="user-select:text"]`, `.ac-doc`, `.ac-key`). The website stays selectable.
- **Press and hold**: the line sinks while held, then lifts out with the menu beside it. A tick you can feel: Android vibrates. iPhones have no vibration for web apps; the only tick is a native switch being toggled, since iOS 26.5 only by the finger that taps it. So the hold itself can't tick there. The menu's buttons and the number pads carry an invisible switch (`tickOn`, `.tk`) that should tick on a tap. **Not tried on a real iPhone.**
- **Hide amounts** also hides the rounded ones now (`moneyR`); they used to stay visible.
- Tests: `tests/pays.py` (new), the payday part of `tests/start.py`, `tests/features.py`. No database change.

## v2.24 · 28 Dec 2026 · + and − on the number pad, starting budgets, Apple Pay check (live 28 Dec)
- **Changing a set-aside amount**: on a phone the amount on the Budget page opens one pad with + and − keys (Gabriel, 28 Dec: no separate Add section, and small quiet keys: big coloured ones "look terrible"). Shown to him as 1; 2 is round buttons beside the amount. A number alone is the new total, + and − change what's there, several can follow each other. The sum, the result and both sides show before saving; the money comes from or goes to what's left to plan or another category. "Move money" opens the same pad. Code: `AS`, `V26.asOpen`, `asSum`, `asPaint` in `app.js`; the keypad (`padHtml`, `padKey`, `padCents`) is shared with quick add.
- **On a computer** the amount is still a field that does sums (`typedSum`), and the sheet takes the same signs. Which one someone gets depends on the pointer (`pointer: coarse`), not the width.
- **Starting budgets** (`OB_KINDS`, `ob-` in `app.js`), asked as "How does your money come in?" because that changes how you plan:
  - Employed (`steady`): payday, bills first, yearly costs typed per year and set aside monthly.
  - Freelancer (`varies`): planned on a slow month; a share of all income is set aside for tax first; what a good month leaves goes to "Slow months". The overview says how many months the money covers without work (`runway`, `rwOpen`), tax already taken off.
  - Student (`last`): money until a date; the overview shows what can be spent each week (`lastWeek`, `weekFor`). Bills are counted per whole month, so paying a planned bill doesn't change the week.
  - Retired (`pension`): health, home and family lines; savings lived on become an account outside the budget, and the overview says how long they last (`drawLasts`, no interest counted).
  - **Questions** (`OB_ASK`, three for students, four for the others, all optional): every answer has to change the budget, and says how. Lines are switched on or off (`life`, `home`), a 13th or 14th salary pays for yearly costs (`extra`: `obCov`, `year` on the category, "From your extra pay" in the payday planner when income is 1.5 times the usual), what's left goes to what matters most (`aim`), what goes first when money is short is marked as not essential (`cut`), months of tax give reminders (`tax`).
  - "I share this budget" is a switch on any of them: own money for each, children to add, and a reminder on the overview to invite the other person.
  - The amounts are our own first guesses, thousandths of a month's money next to each line in `OB_KINDS`. No statistics behind them; the screen says they are guesses.
  - **Skip** on every step gives an empty budget. The empty Budget page offers "Use a starting budget" again (`obAgain`). YNAB and bank history are behind "I have my history in YNAB or at my bank".
- New kind of target, `{type: "share", pct}`: a share of the income of that month, starting balances not counted. Anyone can use it on any category. The payday planner has "Set aside first" at the top and "For slow months" at the end.
- New marks: on a category `day` (everyday, used until there is history, so "safe to spend" works from day one) `slow` and `year`; in the settings `kind`, `until`, `inMonth`, `room`, `share`, `pay`, `extra`, `ready`, `taxMonths`, `draw`. Nothing changes for budgets that don't have them. No database change.
- **Apple Pay, checking without buying** (`sql/014_pay_test.sql`): the play button in Shortcuts sends the key without a purchase. That used to be an error; now it's noted (`pay_keys.test_at`, `test` in `pw_pays`) and Phoenix says "Your iPhone is connected", in the steps and in Settings, Purchases from Apple Pay. When nothing has ever arrived, that page says "Not connected yet" and offers the steps again, with a new key. The steps themselves (iOS 27, with iOS 26 folded below) were compared with other apps' guides on 28 Dec and still match. The play button hasn't been tried on a real iPhone yet.
- Tests: `tests/start.py` (new), the v2.24 part of `tests/features.py`, `tests/people.py`, `tests/pay.py`, `tests/pay.sql`.
- Published in this order: `014_pay_test.sql` (migration `wealth_014_pay_test`), then the site.

## v2.23 · 26 Dec 2026 · White app icon, sharp bird everywhere
- **App icon** (Gabriel's choice, 26 Dec): the existing bird in Phoenix orange `#F28C28` on plain white, no word on it. `icon-512`, `icon-192`, `apple-touch-icon`, `icon-round` (new, smaller bird, for Android's circles), `favicon.svg`, `favicon-32`. `icon.svg` is gone.
- **The bird**: the clean drawing replaces the rough one in `web/index.html`, and from there in every page of the website (`site/build.py` reads it from there). Its colour still comes from the page: orange, black or white, whatever suits the background. Gabriel likes that and wants it kept.
- Turned down: the glowing icon, and the new climbing bird (four versions).
- A phone keeps the icon it was given: remove Phoenix from the Home Screen and add it again.

## v2.22 · 26 Dec 2026 · A bill from a photo, swiping, news and reminders (live 26 Dec)
- **Bills in trips** (`web/trips.js`, "a bill: who had what"): an expense can have items. They live in the expense's `weights` as `{v, who, on, l:[[name, cents, how many, {position: portions}]]}` and it's saved as mode `amount`, so sums, older copies of the app and the database need nothing new. Unclaimed portions are split between everyone who was there until claimed; what the bill says beyond its items (service, tax, tip, discount) follows what each person had. Two views: "What I had" (friends land here) and "Who had what". Taps made at the same time are merged (`blMerge`); only if both changed the items does the first one stay.
- **Photo** (`api/receipt.js`): made smaller and stripped on the device, sent once, never stored. The database decides who may (`pw_trip_read`: 15 an hour each, 40 a day per trip, 300 a day in all). Reader: `google/gemini-3.5-flash-lite` on Google Vertex in the EU through Vercel AI Gateway, no training; `gemini-3.8-flash` only when the first reading doesn't add up. No key: the function uses its deployment's own token (`x-vercel-oidc-token`; `AI_GATEWAY_API_KEY` wins if set). Vercel gives $5 a month free on eligible models; its docs don't say whether these are. **Not reading yet**: tried live on 26 Dec with `tests/bill.b64`, and Vercel answered `customer_verification_required`: Gabriel has to add a credit card under AI Gateway in the Vercel dashboard. No new publish is needed afterwards; try the test bill again then. If it isn't switched on, the app says so and items can be typed. Strict zero retention needs bought credit, so the notice doesn't promise it.
- **Swiping** (`sw-`): in Your budgets, a row slides left: Notify me or Mute, Remind, Delete or Leave (alone in it: Invite or Share, Delete). Never acts by swiping alone. With a mouse or VoiceOver: "Options".
- **News** (`sql/013_bills_news.sql`, `news.ts`): off until switched on for one trip or budget (`wealth.follows`). Triggers on `trip_items` and on the `tx-` documents call the same function as the letters. Not for your own expenses. Someone who chose discreet gets no names or amounts. Following doesn't turn letters on (`PUSH_L`).
- **Reminders**: a notification to those who have them on, a message with the link for everyone else. Three a day per trip or budget, kept 30 days.
- **Deleting** takes two steps: trips ask twice (Undo stays), a budget wants its name typed. The only budget can't be deleted.
- The glowing icon was turned down (Gabriel, 26 Dec), so the old icon stays for now; four new ones with a climbing bird were shown.
- Privacy notice of 26 December 2026 (bills, Google, reminders): everyone except the admin is asked once to agree again. Server functions now run in Frankfurt (`vercel.json`).
- Tests: `tests/news.sql` (49), `tests/bill.py` (72), `tests/receipt.mjs` (28, pretend model), `tests/news.mjs` (17). Not tried yet: a real iPhone.
- Published in this order: `013_bills_news.sql` (migration `wealth_013_bills_news`), the function `wealth-letters-push` (three files), then the site.

## v2.21 · 26 Dec 2026 · Changing language on an iPhone  (live 26 Dec)
- **What was wrong**: with Face ID on, choosing a language reloads Phoenix, and the lock screen came straight back over it. The list also hung inside the top bar, which clips and animates; an iPhone may show that badly (suspected, not seen here: there is no iPhone browser to test with).
- **Now**: the list (`#flm`) hangs on the page itself over a clear sheet (`V26.flOpen`, `flShut` in `web/app.js`). It stays open while the page redraws, scrolls or changes size, and works from the keyboard. The website's own flag (`site/build.py`) is still the old list with plain links.
- **Face ID**: `phoenix.open` in sessionStorage lets that one reload through, for 20 seconds, only if Phoenix was unlocked. The next opening asks again.
- **Quicker**: the other language's files are fetched together, and a slow store can hold the change up for 1.5 seconds at most.
- **Tests**: `tests/lang.py` (104). `tests/trips.py` needs the local Postgres running (`pg_ctlcluster 16 main start`), or it hangs.

## v2.20 · 25 Dec 2026 · Italian and Brazilian Portuguese  (live 25 Dec)
- **What it does**: app, home page, website, trip page and letter notifications in English, Italian and Brazilian Portuguese. A new visitor gets the phone's language; anyone already signed in on a device keeps English until they choose in Settings, Look, Language. `?lang=it` in an address wins. Amounts, dates and bank files follow the language; the sample household is in reais for Portuguese.
- **The flag at the top right** (home page, website, sign-in, app, trip guests): tap, choose. `FLAGS` and `langMenu` in `web/app.js`; `site/build.py` takes the flags from there. On phones the app's "Saved" became a tick to make room.
- **English is the only source.** The program moved from `index.html` to `web/app.js`. Everything in `web/it/` and `web/pt/` is generated: never edit it by hand.
- **To change or add a text**: write it in English in `web/*.js`, add its translation to `i18n/words.json` (website pages: `i18n/pages.json`; texts that stay as they are: `i18n/keep.json`), run `python3 i18n/build.py`. It stops at a text without a translation. `near` in the list gives one text two translations in two places. `say("…")` in the code marks a text the tool wouldn't recognise by itself.
- **Order of building**: home page `tests/landing_build/build.py` → website `site/build.py` → `i18n/build.py` (runs `tests/stamp.py` too). Pictures of the app in another language: `tests/site_pics.py it`.
- **Notifications**: `sql/012_lang.sql` (migration `pw_012_lang`) and the function `wealth-letters-push` (version 6) are live since 25 Dec. The app tells the database its language when it opens (`pushLang`), so a device's notices follow its flag. The admin's own notices (someone asks to join, a new message, a backup is missing) too. On a database without the script the app falls back to the old way of saving the choices (`pushSyncPrefs`).
- **Stays English**: the three films and their voices (the pages say so), the link preview `share.jpg`, the backup note only the admin sees, and what people typed themselves.
- **To be checked by a person**: the legal texts in both languages (a lawyer, before strangers use Phoenix) and the names of the iPhone Shortcuts steps on a phone set to Italian or Portuguese (`web/pay.js`).
- **Words we chose**: Italian says "tu", Portuguese "você"; payday is "stipendio" / "salário"; the word to delete everything is ELIMINA / EXCLUIR.
- **Tests**: `tests/lang.py` (100: same figures in all three, local amounts, bank files, widths), `tests/offline.py language` (12: each language opens without a connection), `tests/lang.sql` (12, on the local database), `tests/headline.mjs` (notifications). All earlier sets pass unchanged in English.
- **When the web address changes**: search for `phoenix-wealth-beryl.vercel.app` in `site/`, `tests/landing_build/`, `i18n/` and `web/`, rebuild, and add the new address in Supabase, Authentication, URL configuration.

## v2.19 · 25 Dec 2026 · Phoenix without a connection  (live 25 Dec)
- **What it does**: opens without a signal with the last figures, keeps what's added, sends it when the connection is back. One line under the bar says how old the figures are and what is waiting; the button at the top says Waiting. Needs one visit with a connection after the update. Trips, sharing, the Apple Pay list and signing in still need a connection and say so.
- **`web/sw.js`** keeps the app's own files (page, four scripts, icons, the dune). The server is always asked first; the kept files are used after 3 seconds of silence or an error. A new version is shown only once page and scripts have all arrived. Website pages, films, photos and figures are never kept there.
- **Before every publish: `python3 tests/stamp.py`**. It puts a fingerprint of `trips.js, account.js, pay.js, offline.js` into their addresses in `index.html`. Forgetting it would leave devices on the old script; `tests/offline.py basics` fails if it was forgotten.
- **`web/offline.js`** (`Copy`): the budget in the browser's own store (IndexedDB `phoenix-copy`), written after every change. Record types are explained at the top of the file. The copy opens when the server is unreachable or silent for 2.5 seconds (`openPlan` in `index.html`). Older than 30 days: not shown until there's a connection.
- **Privacy**: deleted on sign-out, when another person signs in, when this device is signed out from another one, when access to a budget ends, and with the budget. If the sign-in runs out while something is unsent, only the unsent months stay, unseen, for the same person, 30 days at most. Switch in Settings, Privacy and lock. Not encrypted: it's as protected as the sign-in next to it. A lost phone that stays offline keeps the copy, so its own lock and the Face ID lock matter. Privacy notice, "Who can see what" and two website pages say so; terms version is now 2026-12-25.
- **Requests** go through `net()`: no answer, a dropped line or a server that's down is `e.net`; it's retried quietly with growing pauses, never treated as signed out.
- **Merging** (`merge3`): lists inside the settings are merged entry by entry; entries are compared with sorted fields, because Postgres returns them in its own order; saves whose answer got lost are remembered (`SENT`, `settled`), so our own entries aren't mistaken for someone else's. Scheduled payments get an id made of the payment and the day, and are never recorded from a copy.
- **Two older faults found and fixed**: a purchase deleted while someone else was saving came back; "Delete my budget" always failed ("Some data couldn't be deleted").
- `site/build.py` had fallen behind the pages edited by hand in v2.18; it produces the current pages again.
- **Tests**: `tests/offline.py` (real service worker and store): 100 checks in seven groups, plus `soak`, two people with random connection trouble (`python3 tests/offline.py soak "" 1,2,3 pg` uses the real database code). Not tried on a real iPhone.

## v2.18 · 25 Dec 2026 · A shorter home page, Settings in groups  (live 25 Dec)
- **Home page** (`tests/landing_build/landing.src.js`, built with `build.py` into `web/landing.js`): about 9 phone screens instead of 17. Order: what it is, what it does, three films, payday plan, next 90 days, "Have a look around" (`DOORS`: four tiles to the other pages), questions, Join the beta. Goals, sharing, the Monday message, "how long without pay" and the feature list left it: `what-you-get.html` and `your-data.html` cover them. `tests/landing.py` fails if the page grows past 9.6 screens.
- **Settings** (`openSettings`, `stList`, `ST_PG`, classes `pf-`): one list that shows how things stand, and one small page per group. Everything is saved the moment it changes (`setApply`, `data-set`); there is no Save button. `S.setPg` is the open page. "Running Phoenix" only shows for the admin. Note: `.st` belongs to the full-screen letter, so don't use `st-` for new styles.
- What you get: two leftover YNAB phrases replaced, "Shared costs" added.

## v2.17 · 25 Dec 2026 · A shorter Overview, our own words, link previews  (live 25 Dec)
- **Overview** (`overviewView`): the headline, two figures (in your accounts, left to plan), Apple Pay purchases if any wait, what to do now, the letter, the next 90 days. The rest is one line each under "Everything else". Computers keep four figures (`.ov-w`), phones get the last two as lines (`.ov-n`). About two phone screens instead of more than four.
- **Two new pages** opened from there: `#goals` and `#latest` (last 40 transactions, and what others added). `SUBS` keeps Overview lit in the menu.
- **Month-end sweep and shared costs** are now lines in "What to do now" (`sweepInfo`, `splitMine`); when you're owed money it's a line under "Everything else" (`spOpen`).
- **Reports**: the strip follows the open tab (`rpTabs`). Before, Cash flow, Net worth and Forecast were off screen.
- **Words**: "Left to plan" (was "Ready to assign"), "Set aside" (was "Assigned"), "Left" (was "Available"), "Fill in" (was "Auto-assign"), "Covered" (was "Funded"), "Income" for money that comes in. Don't bring YNAB's words back; `tests/features.py` checks it. The YNAB import still reads their column names. Names inside the code (`rta`, `assign`) are unchanged, and so is every calculation.
- **Link previews**: `index.html` has its own picture and text. Trip invitations are now `/t#t=<key>`: `web/t.html` holds the preview and passes straight on to the app. The key stays behind the `#`, so it never reaches a server. Old `/#t=` links still work. Pictures: `web/landing/share.jpg`, `share-trip.jpg`, made by `tests/landing_build/share.py`. **When the address changes, change it in `index.html`, `t.html` and the five pages.**
- Website: the phone on the first screen, the payday panel and one label in the Payday film were redone to match.

## v2.16 · 24 Dec 2026 · A first visit starts with what Phoenix is (live 24 Dec)
- **First visit** (`authIntro()` in `web/index.html`): someone who has never signed in on this device gets the product page from the top, no form: the headline, what Phoenix is, "Join the beta", "Try it with sample data", the app looking in from below, and "Sign in" at the top right. `landing.js` gets the class `lp-new` (`PhoenixLanding.mount(true)`).
- **Straight to the form**: `#signin` (the website's Sign in links), a personal link, a trip, a message about signing in, the Home Screen app, and anyone who has signed in on this device before (`phoenix.wealth.plan` is on it). Same page as before, with the product page under the form.
- Sign in sets `#signin`, so the browser's back button returns to the introduction. If `landing.js` can't load, the form appears.
- The demo's "Sign in" link goes to `./#signin`. Tests: `tests/landing.py`.

## v2.15.2 · 24 Dec 2026 · Apple Pay steps for iOS 27 (live 24 Dec)
- iOS 27 has no Automation tab: a trigger is the first block of a normal shortcut, "Run Immediately" became "Confirm Before Run" (off), the variable is called Transaction and the card is "Card or Pass". The steps by hand in `web/pay.js` say that now; iOS 26 and older are under "iOS 26 or older?". Written from other apps' guides (Qalta, Fwrd), not tried on a real iPhone.
- Tests: `tests/pay.py`.

## v2.15.1 · 24 Dec 2026 · Lock screen sharp (live 24 Dec)
- **Blur**: since iOS 26 a Home Screen app that draws behind the clock (`apple-mobile-web-app-status-bar-style: black-translucent`) gets a system blur from the top edge down to about 97 points. The page can't turn it off (WebKit bug 317153). The lock screen's logo and title now sit below it.
- **Decided by Gabriel (24 Dec): leave the clock and the top of the screen as they are**, the photo running up behind the clock. So the setting stays, and inside the app the blur still touches the logo and top buttons. Taking the setting out would end that, but turns the strip behind the clock into one flat colour and needs the icon to be added again.
- **Photo**: `landing/hike-p.webp` 1500x2460 (was 1100x1804), `landing/hike.webp` 2560x1707, about 120 KB each. The lock screen also says Beta.
- Tests: `tests/features.py`.

## v2.15 · 24 Dec 2026 · The app is called Phoenix, and it's in beta (live 24 Dec)
- **Name**: "Phoenix Wealth" became "Phoenix" in the app, the website, the legal texts, notifications, the Home Screen name and the films on the website. `sql/011_name.sql` rewrites the sentences inside the database functions (migration `wealth_011_name`). Unchanged on purpose: the address, the folder, schema and storage names (`wealth`, `phoenix.wealth.*`), the backup format.
- Published: scripts 010 and 011, the edge function `wealth-letters-push` (version 4), then the app. `wealth-backup` was left as it was: its only change is a sentence that never runs on the server. An icon already on a Home Screen keeps its old name until it is added again.
- **First screen**: signing in and the desert, nothing else. "Create your account" shows only with a personal link or from a trip. "Sign in" is the only button in the menu bar.
- **Beta**: a small tag beside the logo, the line under "Sign in", pricing, about, questions, the join form, terms, privacy notice and the app's footer. "Ask to join" is now "Join the beta": the form at the end of the home page, linked from the end of each page.
- The privacy notice and terms no longer say "for friends and family". **Before strangers are let in, the notice needs a responsible name or company** (reminder set for 9 January).
- The voiced films for social media still say "Phoenix Wealth"; record the lines again with the new name on the paid ElevenLabs plan.
- "Phoenix" is a common name in finance (Phoenix Group in the UK was renamed Standard Life in March 2026): check the trademark before starting a company.

## v2.14 · 24 Dec 2026 · The website around the app (live 24 Dec)
- **Pages**: `/what-you-get` (one month, seven moons), `/trips` (Rome film, four steps, a split calculator that works on the page), `/pricing` (a printed receipt, total 0.00), `/your-data` (who can see what), `/about`. Words in `site/build.py` (run it to write `web/*.html`), look in `web/site.css`, behaviour in `web/site.js`.
- **Home page** (`landing.js`, source `tests/landing_build`): menu from the first screen, three films in a row, links to the pages. Hash links: `#ask`, `#questions`, `#films`, `#write`, `#privacy`, `#terms`, `#signin`.
- **Films** (`web/film.js`, `web/film/`): 720x1280, start without sound while in view, one at a time, pause and sound buttons, nothing for people who asked for less motion or data. **The sound is music only**: the voice was made on ElevenLabs' free plan, which has no commercial licence. After the lines are recorded again on a paid plan, replace the three .mp4 files (cached for a day).
- **No name on the website**: the product page and the pages say "we" (asked 24 Dec: open it up, not only friends). Texts for people already invited still say Gabriel.
- Promises made on these pages, keep them true: free while being built and a warning before it ever costs something, no adverts, data not sold, no trackers or cookies, stored in Frankfurt, deleted from backups within 30 days, people let in one at a time, a phone widget is next.
- Test: `tests/site.py` (73). Reminder for later: Phoenix account and company, responsible name in the privacy notice.

## v2.13 · 24 Dec 2026 · Your own photo on a trip (live 24 Dec)
- **What**: the person who made a trip can use their own photo instead of ours: in "New trip or group", under Edit, and with "Change photo" on the photo itself. Drag, pinch or slide to choose what shows (always 2:1). It shows on the trip, in the list and on the invitation.
- **On the device** (`web/trips.js`, "the trip's photo"): the photo is drawn again at 1280x640 (about 0.1 to 0.2 MB) plus a 240x120 copy, and `tpBare` cuts out every note a phone adds (Exif with the place, XMP, colour profile). iPhones add an Exif block even to a drawn picture, so don't remove `tpBare`: the database refuses anything that still has one.
- **Database** (`sql/010_trip_photos.sql`, migration name `wealth_010_trip_photos`): `wealth.trip_photos`, one per trip, no table access from the browser. `pw_trip_photo_set` (owner only, 40 a day, counts toward their space), `pw_trip_photo` (people in the trip, or with the trip's private link). `pw_trips`, `pw_trip_peek`, `pw_trip_get` now also give `cover` (which photo) and `small`. Picking one of ours erases it; it goes with the trip (30 days, so undo works) and with the account of whoever added it, even if the trip stays with the others. In the nightly copy.
- **Privacy notice and terms** now mention trip photos, so their date is 2026-12-24: everyone except the admin is asked once to agree again.
- **Product page**: "Free for friends and family." is gone (Gabriel, 24 Dec); the cost question says "Nothing for now, while it's being built."
- Tests: `tests/photos.sql` (48 rules), `tests/photos.py` (36, with a 12-megapixel photo lying on its side with a place in it). Publish: script 010 first, then the app.

## v2.12 · 23 Dec 2026 · Purchases from Apple Pay, check against the bank, Safari's bars (live 23 Dec)
- **Purchases from Apple Pay** (`sql/009_pay.sql`, `web/pay.js`): a personal automation in Shortcuts (trigger Transaction, "Wallet" on iOS 26 and later) posts `key, amount, shop, card` to `pw_pay`. The address carries the public key as `?apikey=`, checked live, so no headers are needed. Only a fingerprint of the person's key is stored; the key can add to that person's waiting list and nothing else (60 an hour, 300 waiting). Purchases wait in `wealth.pays` until added or skipped, 60 days at most (cron `wealth-pays-clean`). The app fills in shop name, category (own choice in `meta.payCats`, else payee memory) and account (`meta.payCards`, by card name). Other currencies and missing amounts are asked for; the same amount within 2 days is flagged. Transaction id = `ap-` + purchase id, so two devices can't add it twice; the list is cleared only after the budget is saved.
- Known limit: Apple's trigger sometimes times out, and online payments may not come. Not tried on a real iPhone yet. Mention it on the product page only when it works on Gabriel's phone.
- **Short setup, built, waiting for the shortcut**: `PAY_LINK` at the top of `web/pay.js` is empty, so people see the steps to build it by hand. Put the iCloud link of the ready-made shortcut there and they get three steps instead: add the shortcut (the key is copied for them), switch its automation on, pay. A web page can't create an automation and a shortcut file must be signed on an Apple device, so Gabriel builds the master once: a shortcut called exactly "Phoenix Wealth"; a Text action holding a placeholder with an import question on it; Get Contents of URL (POST, JSON: key = that Text, amount, shop, card from Shortcut Input); the Transaction/Wallet automation; Allow Running When Locked; Share, Copy iCloud Link. On iOS 27 the automation travels with it, switched off; older iPhones add it by picking the shortcut.
- **Check against the bank** (`bk-` in `pay.js`): Accounts, an account, "Check with bank". Matches, matches once pending ones are booked, or shows the difference with likely causes and a correction line. Remembers `account.chk`; the overview reminds after two weeks for the account used most.
- **Safari's bars**: Safari 26 colours its bars from whatever is fixed to each edge and keeps a colour until that element is gone. `barTint(top, bottom)` puts two strips there that paint nothing, new ones at each change; `#aubg.off` is now `display:none`. Tested in Chrome only: look at it on the iPhone.
- The nightly copy includes `wealth.pay_keys` and `wealth.pays`. Tests: `tests/pay.sql`, `tests/pay.py`.
- Published in this order: `009_pay.sql` (migration `wealth_009_pay`), then the site.

## v2.11 · 23 Dec 2026 · Invited people sign up, trips easy to delete, one signed-out page (live 23 Dec)
- **From a trip** (`sql/008_invites.sql`, `pw_trip_signup`): a guest taps "Create account" in the trip. On a trip made by the admin, each person in it can make one account straight away (a one-time code for that e-mail; a corrected e-mail replaces an unused one; 8 tries at most). On anyone else's trip it becomes a request for the admin. It also becomes a request when the admin declined that e-mail, when the account exists but was blocked, or when somebody's budget is waiting for that e-mail. After signing up the trip moves into the account (`tpMoveIn` in `trips.js`) and the guest key is deleted. So whoever holds a trip link of the admin can sign up: replacing the link stops it.
- **From a shared budget**: when the admin shares with someone new, they are let in at once and the app offers their personal link ("Send link", also next to pending names). Other people's shares still wait for the admin. Whoever only has shared budgets sees "Start your own budget" in Your budgets, and is told once.
- The admin's list says how each person came (`invites.via`).
- **Trips**: when everyone is even the owner is offered "Finish trip"; finished trips have their own section with Delete (owner, for everyone) or Remove (others, only from their list: `trip_people.hidden_at`, `pw_trip_hide`). Both have Undo (`pw_trip_undelete`, possible for the 30 days a deleted trip is kept).
- **Signed out is one page**, in the browser and in the Home Screen app: the form is the first screen, the product page (`landing.js`) is under it, both over the same fixed photograph (`#aubg`). `landing.js` loads after the form and never redraws it. Always light; the person's theme comes back after sign-in (`auLight`).
- Tests: `tests/invites.sql` (rules), `tests/invites.py` (screens against the throwaway Postgres).
- Published in this order: `008_invites.sql` (migration `wealth_008_invites`), then the site.

## v2.10 · 23 Dec 2026 · Protection, legal basics, backups (live 23 Dec, backup storage still to be made)
- **Terms and privacy** (`web/account.js`, addresses `#privacy`, `#terms`): version `LEGAL_V`. Agreed at sign-up (box, 18+), stored by `pw_accept`; anyone who hasn't agreed to the current version is asked once, except the admin. Change the text → change `LEGAL_V`.
- **Invitations**: letting someone in makes a one-time code; the link is `#join=<code>`. Without it an invited e-mail can't be claimed (`guard_signup`). An account can't change its e-mail (`guard_email`).
- **Two-step login**: authenticator codes through Supabase Auth. The database enforces it: `wealth._gate()` answers ok / no / out / code and `_allowed()` needs ok, so every function is covered. `out` = that session was ended elsewhere, effective at once. Lost codes: admin → Who can use → Reset codes. Gabriel's own: delete his row in `auth.mfa_factors` from the Supabase dashboard.
- **Passwords**: 10+ characters, checked against haveibeenpwned.com (first five characters of the SHA-1 only; carries on if the list is down). Only in the app; the server minimum is a Supabase Auth setting.
- **Backups**: Vercel cron 02:10 UTC → `/api/backup` → function `wealth-backup` (dump → lock with the admin's public key → open again → `pw_backup_drill` puts it back into empty tables and compares every row) → private Vercel Blob store, read back, 30 days kept. `wealth_backup.watch()` at 07:30 UTC sends a notice if last night's copy is missing. The opening key is made on Gabriel's device (Settings → Service) and exists nowhere else.
  - To restore: empty project, run sql/001…007, `node --experimental-strip-types tools/open_backup.mjs copy.pwbackup key.txt out`, run `out.sql` as postgres, delete both out files.
  - Good to about 100 people in one go (2.5 s here, about 6 s live, limit 8 s). Split by plan before that.
- **Space per person**: 5 MB each (`wealth_admin.settings.mb_each`, changed on the Service page; one person's own amount in `wealth_admin.invites.mb`). Counts the budgets someone owns and the trips they made, as stored; the 30-day versions aren't counted. Enforced by triggers `docs_room` and `trip_room`: over the limit nothing may grow, making things smaller always works. In the app: Your account → Your space, a to-do from 80%, and changes stay on the screen until there's room. Members see only their own numbers; the whole database and the number of people are for the admin.
- **Messages** (`pw_message`, "Send a message"): how people reach whoever runs the service, also without an account. They show on the Service page; answered ones go after 90 days.
- **Housekeeping** (hourly job): safety records 1 year, declined requests 90 days.
- **Measured** with 500 pretend people (pgbench on a throwaway database, script not kept), budgets the size of a real one: 0.32 MB each after 30 days of daily use; about 1,000 mixed calls a second here, the live database is about 2.3 times slower on the same sum. Only database time, not the network. Opening the app moves about 0.23 MB, so the 5 GB monthly traffic runs out first (roughly 350 people opening it twice a day, Terminal's use not counted).
- **To publish, in this order**: `007_protection.sql`; secret `pw_backup_key` in Vault; functions `wealth-backup` (no JWT check, shared key) and `wealth-letters-push`; private Blob store connected to the project (Gabriel makes it in the Vercel dashboard: the connection used here isn't allowed to), then redeploy; `PW_BACKUP_KEY` in Vercel; push and deploy. Then Gabriel sets up his key.
- Tests: `tests/protection.sql` (94), `tests/backup.mjs` (20, whole chain incl. rebuilding a database), `tests/account.py` (91).
