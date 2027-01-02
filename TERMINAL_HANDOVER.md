# Phoenix Terminal — handover README

*Written 10 Dec 2026, to continue in a new chat. Next chat's focus: **improving the terminal: looks, design and features**.*

Paste or attach this file at the start of the new chat. Everything below is the state as of 10 Dec 2026, 17:15 Rome time.

---

## 1. What Phoenix Terminal is

- **Phoenix Terminal** is Gabriel's in-house trading terminal, in Phoenix style. It is "Phoenix 2.0": it replaces `phoenix_app.html` and will replace Phoenix itself.
- It shows Phoenix's engine output (MME map, signals, briefs, screener, forward tests, research) together with live IBKR data: quotes, charts, option chains, positions.
- It is **independent of Phoenix**: its own repo, Supabase project, scheduled jobs, Finnhub key, GitHub engine and website.
- Plan: run it **in parallel with Phoenix for a few weeks**, then switch off Phoenix. The switch needs both Gabriel's and Aldemar's dated go.

### It runs in two places

| Where | What it is | Data source |
|---|---|---|
| **Website** · https://phoenix-terminal.vercel.app | Standalone site (Vercel), sign-in with Supabase Auth (email + password, or an email link). Only the 2 emails in `allowed_users` (Gabriel and his dad) can sign in. | The terminal's own Supabase project. IBKR through the **bridge**, which is not running yet, so without it the site uses its own fallbacks (section 5). |
| **claude.ai artifact** · https://claude.ai/artifact/6M7tt99bFRjBqEwAWtaxdk | Private artifact `2b4cd14d-dc71-430d-aaf2-b92023fcbbc7`, latest version `1796918495-db31` ("Draft 20"). | IBKR through the claude.ai IBKR connector (live). Supabase through the Supabase connector: **still Phoenix's project** (`tinribrtctphlmfytgqo`) during the parallel run. |

- The old artifact `97d99782…` (url `KkZe12GfumRukM9SoeCpFj`) is **public** and stale. Don't update it; it can't be written to.
- The artifact build = `web/index.html` from the repo minus 5 website-only tags (`config.js`, `px-standalone.js`, manifest, apple-touch-icon, apple-mobile-web-app-capable meta), and with `SB_PROJECT` set back to `tinribrtctphlmfytgqo`. The script that does this is in section 9.

---

## 2. Safety rules (verbatim, still in force)

- **"prevent order taking. This is super important, no trades should be allowed unless expressed otherwise and approved multiple times."** The terminal is **read-only**. Gabriel chose "Stay read-only for now".
- Orders are behind six locks:
  1. `ORDERS_ENABLED=1` in the bridge's environment
  2. `order_controls.orders_enabled = true`
  3. `system_state` not frozen
  4. at least 2 PIN approvals, 30 s apart
  5. `paper_only` on, so DU accounts only
  6. size and age limits (`max_order_usd` 2000, `max_age_min` 10)

  Currently `orders_enabled=false` and `paper_only=true`.
- **Production changes need both Gabriel's and Aldemar's dated go.**
- **Keys never go in the repo, Drive or chat.** Publishable keys are fine: the Supabase publishable key is in `web/config.js`.
- **Phoenix's own repo and database are only ever read**, never changed ("dont change phoenix yet or github yet"). Phoenix's repo is `gabrielschmal-hub/Project-Phoenix-`.
- **Push to GitHub** only to `gabrielschmal-hub/Phoenix-Terminal`; that is approved. Nothing goes to Phoenix's repo.

---

## 3. Where everything lives

| Thing | ID / location |
|---|---|
| Terminal repo | `gabrielschmal-hub/Phoenix-Terminal`, **private** (it was public 2–10 Dec by mistake; it contains the trade books), branch `main` |
| Phoenix repo (read only) | `gabrielschmal-hub/Project-Phoenix-` |
| Terminal Supabase | project **`xxvtefgkkyrzglkgsspb`** ("phoenix-terminal", eu-west-1). Publishable key `sb_publishable_hqnUixV2d829RcRhTsU-qw_2OqyzCPx` |
| Phoenix Supabase (read only) | `tinribrtctphlmfytgqo` (eu-west-1) |
| Phoenix Wealth Supabase | `jbhhgxgkypjotyaqehzu`, **paused** 9 Dec. Restore within 90 days (by about 2 Mar 2027). Plan: move it into the terminal later. |
| Website | Vercel project `phoenix-terminal` (team "Phoenix", Hobby), auto-deploys on every push to `main`. Publishes `web/`, plus `research/`, `wire/` and `outputs/charts/*.json` copied into `web/` at build (`vercel.json`). |
| Free-plan limits | Supabase: 2 active projects, 500 MB per database. GitHub Actions: 2,000 min/month shared by the private repos. Check usage, since both Phoenix and the terminal run engines. |

### Secrets (names only)

- **Repo secrets (Phoenix-Terminal):**
  - `SUPABASE_URL` (terminal project), `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF`, `NEW_PROJECT_REF`
  - `NEW_DB_URL`, `NEW_FN_JWT`
  - `OLD_SUPABASE_URL` and `OLD_SUPABASE_SERVICE_ROLE_KEY` (Phoenix's; kept for the daily comparison)
  - `SUPABASE_ACCESS_TOKEN` (scoped: Edge Functions read/write, Project settings read-only)
  - `FINNHUB_API_KEY` (**the terminal's own key**, separate from Phoenix's), `FRED_API_KEY`
  - `OLD_DB_URL`: was to be deleted after the copy. Check that it's gone.
- **Supabase function secrets (terminal project):**
  - `GH_REPO` = `gabrielschmal-hub/Phoenix-Terminal`
  - `GH_DISPATCH_TOKEN` (fine-grained token: Phoenix-Terminal only, Actions read/write)
  - `FINNHUB_API_KEY` (the terminal's own)
- **Vault:** `phoenix_fn_jwt` (used by the scheduled jobs to call the functions).
- Phoenix's database password was reset on 9 Dec. Nothing in Phoenix uses it, and Phoenix kept running.

---

## 4. Architecture

### Files in `web/` (about 3,500 lines)

- **`index.html`** (2,560 lines): the whole app. Tabs: Mission Control, Screener, Stocks (chart), Options, MME, Tests, Portfolio, Research. Global state lives in `S`; `window.PXT` is a test handle (`PXT.S`).
- **`chart.js`**: canvas chart.
  - candles, indicators, drawings
  - option overlays from the open date, with break-even tags
  - GEX panel right of the price axis: `gexW`, `gexBins`, `drawGexPanel`; puts red on the left, calls green on the right, label "Puts | Calls"; scales with zoom
  - volume profile by price (`st.ind.vp`), point of control in gold, same bins as GEX
- **`px-core.js`**: data layer.
  - `VIEWS`: about 31 named SQL views, e.g. `quotes`, `intra`, `mme_x`, `street`, `heatmap`, `my_opts`
  - cache settings `CACHE_MIN` and `LOW`
  - adapters: MCP (artifact), REST (website) and mirror (shared copy)
- **`px-standalone.js`**: website only.
  - Supabase Auth (password or email OTP)
  - shims `window.claude.use`:
    - `mcp`: IBKR tools through the bridge RPCs `ibkr_request`/`ibkr_result`
    - `db`: the `terminal_kv` table
    - `user`
  - `window.PXS` helpers: `fn` (call an edge function), `rpc`, `signStreet` (signed links to the private "street" bucket), `pushOn`, `signOut`
- **`px-books.js`**: trade book normalisation.
- **`config.js`**: `window.PX_CONFIG` with `supaUrl`, `supaKey`, `vapidPublic`.

### Website data path

- `PXCore.useRest` calls the RPC **`terminal_view(p_name, p_tk, p_tks)`**. It is generated from `VIEWS` by `tools/gen_views_sql.js` into `supabase/migrations/20261201000300_terminal_views.sql`, and checks `px_require_allowed()`.
- **After changing `VIEWS`, run `node tools/gen_views_sql.js`.** The `terminal-db.yaml` workflow applies migrations on push.

### Supabase (terminal project)

- **Tables:** all 41 of Phoenix's tables (copied 9 Dec, with permissions and policies matching Phoenix), plus the terminal's own:
  - `terminal_kv`: per-user saved data
  - `ibkr_requests`
  - `order_controls`, `order_requests`, `order_log`
  - `parity_log`
- **Storage:** private buckets `street` (88 files, read policy `street_read`) and `phoenix-archive` (76).
- **Edge functions:**
  - `quotes`: 5-minute Finnhub prices into `prices_live`/`prices_intraday`
  - `screener_scan`
  - `gh_dispatch`: starts workflows in Phoenix-Terminal. It refuses to run unless `GH_REPO` names the terminal's repo.
  - `push`: web push
  - **`chain`** (new): CBOE 15-min delayed option chains for signed-in allowed users. **Not yet verified from Supabase's servers.** If the Options tab shows "CBOE HTTP 403", move the chain download to a GitHub workflow.
- **Scheduled jobs (pg_cron), all pointed at the terminal project:**
  - Phoenix's 14 `phoenix-*` jobs: expire-freeze, fast-lane `*/5 4-22 * * 1-5`, mme-live, mme-hourly, mme-close, mme-x `1-59/15 4-22 * * 1-5`, sched-daily **`20 5 * * 1-5`** (moved 20 min after Phoenix's), sched-mme-s/w/shadow, sched-watchdog, screener-scan, screener-watchers, prune-intraday
  - plus `terminal-ibkr-requests-expire`, `terminal-ibkr-requests-prune`, `terminal-orders-expire`
- New Supabase projects **don't grant table access by default**. Every new table needs explicit `grant`s; see `20261209000100_terminal_grants.sql`.

### Engine (GitHub Actions in Phoenix-Terminal)

- It is Phoenix's engine (`phoenix.py`, `trading/`, `street_research.py` and others) running against the terminal's Supabase. Workflows: daily, mme-test (also catches up MME-X's stop checks), signal_log, street-research, briefing_gex, and so on.
- The daily run commits `outputs/` (including `outputs/charts/*.json`), which redeploys the site.
- Terminal-only workflows:
  - `terminal-db.yaml`: applies migrations on push
  - `terminal-checks.yaml`
  - `supabase-deploy.yaml`: deploys functions on push
- On 10 Dec Gabriel uploaded a new `phoenix.py` to Phoenix-Terminal directly. **During the parallel run, keep engine changes in step between the two repos.**

### IBKR bridge (`bridge/`): not running yet

- `phoenix_bridge.py` runs next to IBKR's Client Portal Gateway on Gabriel's computer.
- It serves the 9 read tools, shaped like the connector's results.
- Its order code sits behind the six locks above.
- Setup is "step 9" in `TERMINAL.md`. **When it runs, IBKR data always takes priority over every fallback.**

---

## 5. Website without IBKR (built 9 Dec)

`OWN()` is true on the website when IBKR isn't connected. The fallbacks:

| Part | Source |
|---|---|
| Stock chart 1D/1W | engine chart files `/charts/SYM.json` (`ownFile`, `ownSeries`) + today's bar from `prices_live` (`ownToday`) |
| Chart 5m/15m/1h | `prices_intraday` ticks bucketed (view `intra`; only names on the 5-minute watch list) |
| Price header / sidebar | `prices_live` (5-min Finnhub), refreshed every 5 min |
| Option chain + builder | CBOE delayed through the `chain` function (`ownExps`, `loadChainOwn`, `cboeInfo`, `cboeRows`) |
| GEX windows 0DTE/7D/30D/monthly | `gexCboe` (gamma × OI × 100 × spot² × 0.01 / 1e6, $M per 1%) |
| Mission Control tiles | `loadMkOwn`: SPX and TLT direct; NDX/RUT/DOW/GOLD/OIL/DXY moved by their ETF's % change (QQQ, IWM, DIA, GLD, USO, UUP), labelled "est. from …" |

Limits:
- European listings (CSSPX, SGLD, DBXP) have no 5-minute price on Finnhub's free plan.
- `prices_live` covers about 145 active watch tickers.

---

## 6. Features as of 10 Dec (most recent first)

**29 Dec — price history that grows every day (Gabriel: "at least 2 years and every day that goes forward just adds the day", on all time frames).**
- *Nine time frames*: 1m 5m 15m 30m 1h 4h 1D 1W 1M. Four series are stored, the rest is built in the browser (`web/bars.js`, `window.PXBars`): `1d` from 2015 (1D, 1W, 1M), `1h` two years back and growing (1h, 4h), `5m` (5m, 15m, 30m) and `1m`, both growing from the day this went live, plus the 60 and 30 days Yahoo still had.
- *Store*: private bucket `bars`, `<series>/<TICKER>/<YYYY-MM or all>.gz`, table `bars_state` (service role only): which files exist, the splits, the last session stored. About 0.65 MB per stock per year; the free plan has 1 GB for all buckets.
- *Server*: `supabase/functions/history`. Any stock opened for the first time is read from Yahoo on the spot and kept from then on. `px_bars_tick()` (cron `px-bars`, every 2 minutes) calls it only when something is due: from 16:25 New York time it adds the session to 6 stocks at a time. At most 300 stocks grow; 47 are pinned (MME list, index funds, sectors, SPX, VIX, BTC), the 89 biggest others start with them.
- *Splits*: every file names the splits it includes (`sp`); one that comes later is applied when the file is read or rewritten, also when Yahoo reports it a few days late.
- *Page*: `HIST` in index.html. The engine's one-year file shows first, the older years slide in behind it, and it stays as the way out when the function doesn't answer. `chart.setData` keeps the view on the same day when older bars arrive in front; `chart.onNeed` asks for older months as you drag back. `S.daily` is still the last 252 days (other panels count on it), `S.dayAll` is everything.
- *Minutes from before the store began* are not at Yahoo. Free sources that have them: Massive (data only, two years, 5 calls a minute) and Alpaca (since 2016, but it is a broker's account). Neither is connected; it needs a key that Gabriel puts in Supabase himself.
- Tests: `tests/test_history.py` runs the real function against a pretend Yahoo (`tests/history_lab.mjs`): first opening, a year of evenings, a split, refusals.

**28 Dec — new chart (Gabriel: "its seriously bad", rethink it).** `web/chart.js` rewritten; the controls live in `window.PXChartUI`.
- *Movement*: swipe pans with roll-on and a soft end; pinch zooms; double tap resets; the price scale eases instead of jumping. A vertical swipe scrolls the page.
- *Crosshair*: tap or hold, then drag across days and prices. It snaps to a bar, with a date tag, a price tag (% from the last price) and that day's O H L C on the line above.
- *Earnings*: a lane along the bottom. "E" green/red by the stock's move after the report, blue for the next date. Dates come from the SEC (`tk_extra` `kind:"earn"`: 8-K item 2.02 matched to each 10-Q/10-K by `pickReports`), EPS actual/expected from Finnhub (last four). The next date is `macro/earnings.json`.
- *Drawing tools only in full screen*: a bottom bar on the phone, a rail on the left on wide screens, with two tabs, Draw and Indicators (the second flips the same switches as the settings sheet). 29 Dec (Gabriel: "none of my measuring tools actually stay"): every drawing, Measure too, stays with its stock until deleted (localStorage `pxt_draw_SYM` on that device, and `window.__pxDraw` in memory when storage is refused). The pin ("Keep on") keeps the tool selected. A touch selects a drawing with a tap; a drag still moves the chart.
- *Tools*: Measure, Line, Level, Zone, Channel (second line fits itself), Trend (best-fit line with two deviations), Avg price (volume-weighted from a day on), Volume (shares by price over a period), Fibonacci, Risk, Arrow, Ray, Day, Pen, Note. *Strips below the prices*: RSI, MACD, Against SPY (`chart.setCompare`, `loadCmp`).
- *Changing stock in full screen*: the ticker wheel on the phone (`html.fsOn .tkw`), ‹ › and a list behind the name on wide screens, arrow up/down on a keyboard.
- *Earnings report* (`web/earn.js`, `window.PXEarn`): opened from an E or its card. Results = the quarter against expectations and the year before, eight quarters, the stock the day after, the company's outlook; Company report = the press release from the SEC filing, rebuilt as plain text and tables (nothing in the file runs or loads). Data through `tk_extra`: `earn` (rows with accession number, expected EPS and revenue, next date), `facts` (all quarters in dollars from SEC company facts; Q4 = year minus nine months; share splits undone), `report` (exhibit 99.1). `PXEarn.reports` joins them for the badges and the screen. EPS from Finnhub is the adjusted figure, the SEC's is the official one; the screen says so when they differ. Tesla files its report as pictures, so that one only links to the SEC.
- If a copy of the Terminal is built for claude.ai, `earn.js` has to go in with `chart.js`.
- Checked live on 29 Dec: Finnhub's free feed gives expected EPS for the last four reports and expected revenue only for the next one. Companies that file a 20-F or 40-F (TSM, ASML) get no expectations (Finnhub gives those in their own currency) and no past E, because they send the SEC no 8-K. Berkshire's figures are per A share and are divided by 1,500 for BRK.B. Banks show no cash flow rows.
- *Settings sheet* (`#indMenu`, `IND_GROUPS`) replaces the old dropdown.
- `chart.setData` for the same stock and time frame keeps zoom and position; before, the every-minute refresh threw you back to the end.
- `loadChartEarn` never remembers a call made before sign-in, and retries a failed one after 6 minutes.
- Dark mode: the "Got it" button on "Since your last visit" used a colour that didn't exist (white on white).
- Tests: `tests/test_chart.py`.
- Never parse SEC company facts inside Postgres: on 29 Dec one such query over six companies made the database restart (09:09, back within a minute). Do it in an edge function.

**30 Dec — Condor V2: gold and silver count as one sector (Gabriel).** On its first day V2 sold GLD and SLV together, nearly the same bet. GLD, GDX, SLV and NEM are now `metals` in V2's own sector map, for new trades only; V1's map is unchanged. Same day, data only: Juri's CVX exit card entered (+$200, 28 Dec), EWY made to count on his scorecard, and FXI, UBER, IGV and GLD (1 Dec) set to the early exits printed on his cards, because Phoenix had run them to the planned exit (old results in `model.phoenix_run`; full rows in `mme_ft_state` keys `juri_rows_before_2026_12_30` and `juri_four_before_2026_12_30`). His 2026 list of 51 trades is in `mme_ft_state` key `juri_tuesday_targets_2026`: condors 16 won, 5 lost, average win 21% of the risk, average loss 34%.

**29 Dec — Condor V2, Juri-style rules on paper beside V1 (Gabriel: V1 too strict, "did we not loosen them too much compared to how Juri does the trades?").** V1 is frozen as the reference; `_cv1_run`, `_cv1_gates_name` and `_cv1_build` now take a rule set, and V1's output was identical on ten mornings before and after. `CONDOR_V2` (phoenix.py) lists only what differs: shock still required, no 30% calming, no 40/50 cross, IV rank 30 (V1 50), no 1.1x cover rule, both shorts 0.2-0.8 expected moves from the price, credit 35-50% of the wing, wings 4-12% of the price, 31-66 days, costs up to 10% of the risk, ETFs first. Set from his 13 recorded trades, so only new trades test it. Exits: a quarter of the credit, or the planned exit 18 days before expiry; NO STOP (Gabriel, same evening), the wings cap the loss. The what-if exits (tp50, tp70, sl30, sl40, sl50, sl67) are still recorded on every row. On the 60 condors Phoenix had closed, the quarter take with the 18-day exit lost 14.7% of the risk without a stop and 19.9% with the half-loss stop. Role `condor_v2` in ic_forward, engine `condor_v2` in decisions, own caps, own scorecard, own open/close pushes; only V1 sends the "no trade today" message. The V1 card now says when it first decided (16 Dec), not when the rules were switched on (10 Dec). Known bad row: ic_forward id 300 (SHEL, calibration) closed at -965 on max loss 311 because of blank Yahoo prices on 18-22 Dec. Many early-December CBOE files were stale (WFC at 80.59 for days), so the archive cannot be used to backtest these rules before 22 Dec without a price check. Tests: test_condor_v2.py, test_ic_scorecard.py.

**28 Dec — option data is checked before it is used (Gabriel: "options data is always 100% correct and in").** CBOE stopped rebuilding the option files of about 95 of our ~160 names, so Phoenix reads those from Yahoo, and at 06:00 Italy Yahoo has blanked bid and ask (2-6% quoted; 98% in and just after the session). (1) Edge function `option_close` + table `option_close` (migration 20261228000100, cron `px-option-close`, from 16:20 New York) read every chain right after the close; vols come from the mids and the forward the options imply, checked against IBKR on 18 contracts. (2) `run_mme_chains` uses the closing chain first, the overnight Yahoo read only for names the close did not get, and replaces a CBOE chain that fails its check. (3) `_chain_check` tests every chain: "levels" (walls, flip, expected move, vol history) and "prices" (opening a condor, live exits). A failure is named with its reason in outputs/chain_check.json and heartbeat `option_data`, and that name is left out: Condor v1 and the screen skip it, MME gets R00 (`chain_ok`). (4) 156 wrong rows of `ic_vol_history` (mostly 18 and 21 Dec, vols like 0.8%) were emptied; copy in `mme_ft_state` key `iv_history_fixed_2026_12_28`. They had made the IV rank look high: 39 of 57 passes of Condor v1's volatility gates in those runs were false. No rule was changed. Tests: test_option_data.py, test_option_close.mjs. **First night:** all 169 names were read and none saved, because service_role had no grant on the new table and the function ignored the refusal. Fixed the same evening with the grant (now in the migration); `option_close` now reports a refused write in its heartbeat and stops. Any new table that a function writes to needs its own `grant ... to service_role` (tests/test_table_grants.py).

**28 Dec — Condor V1 on the scorecards.** It had no card because ic_recap left its role out and it has no trades yet. `ic_recap.condor_v1` now carries its last decision day (names checked, opened, what held the rest back); `compare.*` carries `avg_win`, `avg_loss`, `breakeven_wr` and `curve`, shown on every options card. The Phoenix picks curve is now its own closed trades; it used to be the whole options test, all arms. V1 stays out of the old book's totals. Test: test_ic_scorecard.py.

**28 Dec — MME buys on SPX GREEN only, MME-X removed (Gabriel).** Arm C ("SPX any colour") was the only arm that had ever bought: all 13 of its trades and the 5 of MME-X were opened with SPX RED or AMBER. Arm C is off (`"off": "2026-12-28"` in controls/mme_rules_v1_5_0.json, read in `_entries`); every other arm and S5 already needed GREEN, so the v1.5.0 entry rules are unchanged. MME-X is gone: `trading/mme_x.py`, its rules file, its test, its step in `mme-test.yaml`, its page in Tests, the `mme_x` view. The Scorecards now read arm B ("MME rules") and arm S5; until today the card called "MME · S5" showed arm C. The 36 rows were taken out of `mme_ft_trades` and the equity history of arms C and X set flat; the full copy is in `mme_ft_state`, key `removed_2026_12_28`.

**1 Jan 2027, the top of a stock page on iPad and computer** (Gabriel, photo of his Mac: numbers too small, SPCX without a logo and its name not beside the middle of the logo). From 701 px wide: name and logo on one line, price 28 px, key figures 25 px in two even rows (`--qc`, one row from 1800 px). The phone is unchanged. 304 logos added to `LOGO_DOM`, each address tried at the logo service (it answers 404 for a name it doesn't know and 429 after about 190 quick requests). Still two letters: COF, RCL, E, TTWO, FTAI, VMRK.
**1 Jan 2027, the sector line of the day came up empty.** The page asked once for `sector_day`; that answer got lost on the phone (the server had sent it), and with the market closed the next try was 30 minutes later. Now a missing `sectors` or `sector_day` is asked for again after 2, 4 and 6 seconds and then every 20 (`sxMiss`, `S.sx.tries`), the last good line stays on the device (`pxt_sxday`), and the view takes the last day with a real SPY price, because prices are stored on holidays too. `nySession` and `lastSessionDate` also use `NYSE_SHUT`, for when the calendar of the brief isn't loaded.
**1 Jan 2027, the scorecard as cards.** Tests page: a card per test with the total of closed and open trades, a small line of that total day by day (`tDaily`, `tMini`; green in profit, red in loss), then closed and open apart. The days come with the views `opt_test` and `trades` as `pth` = [days since 1 Jan 2026, whole dollars] from Phoenix's marks, without the marks after a trade's exit. The open condors and Juri's trades follow the market every minute while the cards are on screen (`tLiveOpts` in `icTick`); Phoenix picks use the mark of the morning. Marks a trade can't reach (above its credit, below its maximum loss) are left out by `otGood`: Phoenix stored +$4,045 for a DIA condor on 21 to 23 Dec 2026 that can earn $1,072. Phoenix's record itself is untouched.
**25 Dec — fewer GitHub jobs (Gabriel).** Both repos go private on 1 Jan 2027, where the free plan gives 2,000 Actions minutes a month; the pace of 21-25 Dec was ~3,000. Now ~1,600 by the same count. (1) `mme-x.yaml` gone: `trading/mme_x.py` `catch_up` replays its 15-minute checks (13:01-21:46 UTC) from `prices_intraday` inside `mme-test.yaml`; same exits, booked up to an hour later, evening ones the next session. (2) `phoenix-fast.yaml` and `phoenix_fast.py` gone: `universe_px` has done that work since 17 Dec. The only thing the old lane still fed alone was EURUSD, now in `universe_px`'s index list. (3) `_cboe_get`: second tries are a probe (`CBOE_PROBES` = 6 a run) and a file 4+ days old is asked for once a run; in 12 runs not one of ~320 second tries a day had helped. About 7 minutes off the daily run. (4) Signal log: the spare nightly run stops when today's mark is done with at least 90% of the tickers fetched. (5) Gone because the daily run already does the same: `refresh_detail.yml`, `smart_money.yml`; because nothing read the result: `portfolio_backtest.yaml` (the script stays); because Phoenix's database is paused: `parity.yaml`, `clone-phoenix-db.yaml`, `copy-storage.yaml`. (6) `quotes` no longer deletes old `prices_intraday` rows on every run; `phoenix-prune-intraday` does it nightly. (7) In Project-Phoenix- the eight workflows with a GitHub schedule are disabled (Actions, workflow, Enable workflow brings one back); no file changed there. Migration 20261225000100.

**25 Dec — names wrongly retired on 23 Dec.** 33 of the 87 retired names still trade (MSGS, SQZ.L, ACT.DE, ILCB, Swiss lines): Yahoo's spark endpoint stands still for them while the chart endpoint is current. `universe_px` now checks a quote older than 5 days against the chart endpoint's daily bars (`chartBars`: its "last price" can be just as old, only the bars run on; they count when shares changed hands in the past five sessions), so `px_retire_dead` only sees names old in both. An old answer never replaces a newer stored price. The 33 come back through `px_unretire`, which had never worked (it wrote the generated column `chg_pct`) and is fixed.

**22 Dec — MME-X wound down (Gabriel).** `"entries": false` in controls/mme_x_rules_v0_1.json: no new trades; NVDA and SOFI (21 Dec) run to their exits. The cron job now runs 13-21 UTC and only while an arm X trade is open, so it ends itself. Why: no quotes outside 09:30-16:00 ET, 3 of 5 names repeated arm C. Restart steps are in migration 20261222000300.

**22 Dec — Bottom bar and iPhone safe area.** `viewport-fit=cover` added (env() was 0 without it, so the bar sat on the edge); `--bb` is the gap under the bar and ticker wheel (safe area minus 4px, at least 10px, at least 24px in the home-screen app); the page fades out behind the bar.

**25 Dec — stocks without a price or chart (PANW), and the empty Smart money chart.** Three causes. (1) The page asked for a stock's Yahoo bars from three places at once and the later ones got an empty answer; `ownFile` and `histFor` now share one request per stock (387 of the 586 stocks in Big money depend on it, because their engine chart file is missing or old). (2) `renderSmart` never drew again when the filings arrived before the prices; it now redraws once when `histFor` answers. (3) universe.csv had dropped 108 mid and large US companies: `20261225000200_missing_names.sql` adds them to `universe_meta`, and `px_universe_fill()` (07:40 UTC, weekdays) adds every new name in Big money and takes out names Yahoo never prices (5 days, kept in `retired_tickers`). `universe_overrides.csv` gives 100 of them a sector and industry so the engine, the screener and the signal log know them; its market caps are estimates until `sec_fin` has one (`override_caps`). When universe.csv is exported again, check it against that file. A stock without a quote shows its last daily close ("Daily price"). Names that stopped trading don't take a place in the Big money lists; they stay under See all. Tests: test_stock_page.py, test_universe_overrides.py.

**22 Dec — Big money (Gabriel's ask).** Mission Control panel and a strip above each stock's Smart money: are politicians and funds buying or selling in size, trades of $50k+ only. View `big_moves` (px-core, ~75 ms), cleaned by `T.bigMoves`; UI in index.html (`bigHtml`, `bigSheet`, `paintBigStock`). Politicians file ranges, so totals are the low end; window 30/90/365 days by filing date; Congress and President apart (Trump's disclosures crowd out Congress); option trades listed, never summed. Funds: 13F roster, latest quarter, |share change| x quarter-end price. "High buying/selling" = one side at least twice the other. Duquesne and Baupost file values in thousands (1,000x too small in institutional_holdings.json): detected against market prices and scaled in the page. Also fixed: `renderSmart` redrew forever and froze the page for a stock with no price history (`S.smHist`).

**22 Dec — clean-up after a full check.** (1) Opening: a fresh open goes to Mission Control whatever stock the address still holds (`FRESH_OPEN`, `INIT_HASH`); a reload within 30 s stays on the page; with IBKR the page no longer waits for IBKR. (2) Per-ticker GEX: the Yahoo fallback first added that morning asked Yahoo for ~100 chains, got rate-limited (92 of 150 GEX names failed) and left `iv_em` with 160 failures. Now `run_gex_ticker` asks CBOE only, and `gex_yahoo` (`run_gex_from_chains`, after mme_chains) scores the stale names from the Yahoo chains already read; per-stock floors come from `GEX_STOCKS`; a chain Yahoo refuses in part is dropped, not used. (3) Fact pack: sectors come from universe.csv ("accumulating / distributing" was always empty). (4) `mme_chains` health counts Yahoo names, so no daily false alarm. (5) Tests: `requests` installed in CI, two outdated tests corrected. (6) Phoenix's own Supabase project is PAUSED: parity skips, and the claude.ai version must read this project (SB_PROJECT). Known, not fixed: MME-X gets no quotes outside 09:30-16:00 ET (0/76 fresh), so its extended hours are untested; the OCC volume sampler (`gexu`) has failed since August; scanned House filings cannot be read. This repo is PUBLIC (checked 22 Dec).

**22 Dec — Google is always GOOG; signal log repaired.** `PREFERRED_CLASS` in phoenix.py makes GOOG the primary line on load (universe.csv is rebuilt upstream with GOOGL); the site sends GOOGL to GOOG in search and links, keeps one Alphabet tile in the heat map, and the GOOG page's Smart money includes GOOGL filings. ETF holdings still list both classes, because the funds hold both. GOOG is on the 2-minute price list. Signal log: an upload on 20 Sep replaced signal_log.py with an older copy (mixed-case `mcap_B` / `dollar_vol_M`, no `check`), so nothing was appended after 18 Sep. Now: the 3 Sep version's names, twin and check, plus the 20 Sep batched mark, reads paged past 1,000 rows, and `seed/signal_backfill.json` (3,900 signals over 65 days, rebuilt from each day's committed stocks.json; same method gives 598 of 600 known rows), appended by the first run with `engine='rebuilt_from_git'` and no entry_ref. Phoenix's own repo has the same broken file (not touched).

**23 Dec — new signed-out page: the market as terrain (Gabriel approved the preview).** `gate()` in px-standalone.js. Eight full-screen landscapes (`#pl-dune` … `#pl-mesa`), each with a giant number standing inside it, partly hidden behind a cut-out of the scenery; the number counts to its value and rises as you scroll. All classes are prefixed `pl-` and the CSS (`LAND_CSS`) is scoped to `#pxsGate`; `main` needs `!important` resets because the terminal styles it. The page scrolls inside `#pxsGate`, not the window. Sign-in ids (pxsE, pxsP, pxsGo, pxsCode, pxsC, pxsVer, pxsErr) and flows are unchanged. All numbers are invented: never put real Phoenix levels or holdings here. Pictures are free to use (`web/landing/CREDITS.txt`); the six unlicensed Pinterest photos, the time-of-day headlines and the mock app window of v35/v36 are gone. Replaces v35 and v36 below.

**23 Dec — 1-minute prices (Gabriel).** `px-universe-top` runs every minute, `PX_REFRESH_S=60`. The 22 Dec 2-minute test: 200 runs (14:40 UTC skipped), no refusals, 99.8% each time, median quote 13 s old, nine runs 2-4 min old, up to 7.6 s per run. The slow-down to 5 minutes is unchanged. Judge the first day in `px_price_runs` (~400 runs). Going back: see migration 20261223000100. The `all` tier stays at 15 min.

**22 Dec — 2-minute prices (test before 1 minute).** `px-universe-top` runs every 2 min (was 5) for ~1,156 US names; the rest stay at 15 min. `prices_universe.quote_ts` holds the exchange's own time; the `quotes` view returns the newer of `prices_live` (Finnhub, 5 min) and `prices_universe`. The website refreshes every 120 s (`PX_REFRESH_S`), 20 s after each collection; the claude.ai version stays at 5 min. Slow-down: if Yahoo refuses (401/403/429/999) or a fifth of the groups fail, one-by-one retries stop and the top tier runs at most every 5 min for an hour. Every run is logged in `px_price_runs` (coverage, failures, blocked, median quote age): judge the test there, then set the cron to `* 13-21 * * 1-5` and `PX_REFRESH_S=60`. The forward tests, alerts and screener still read `prices_live`: unchanged. GEX and EM stay once a day (Gabriel's choice); IBKR may later supply the daily option chains.

**22 Dec — CBOE stale files → Yahoo fallback, with tracking.** CBOE's own server stopped rebuilding option files for many symbols (cache-busted requests still return ALAB 23 Nov, LRCX 12 Dec, SNOW 15 Dec; AAPL/SPY rebuild on request; plain quotes fresh for all; not a block on us). 22 Dec map: 13 names on old levels (ALAB, MA, PM, WMB, CEG, SO, BRK.B, LLY, PG, TJX, COST, SNOW, ARM) and 14 missing (LRCX, CAT, GEV, LIN, SHW, ECL, DUK, AEP, WELL, PLD, EQIX, AMT, SPG, OKTA). Fix: `CHAIN_YAHOO_FOR_MME = True`, `GEX_YAHOO_FALLBACK = True` (Yahoo when CBOE's file is older than the previous weekday; indices stay CBOE), one Yahoo fetch per name per run, IV solved from the last trade when Yahoo reports ≈0 outside US hours (`_iv_from_price`). Website `chain` function does the same and labels `source`. Tracking: `outputs/chain_sources.json` (snapshot row too) — per name 60 days of source, spot, flip, walls, net GEX and day-on-day change; `switches` = every source change with flip before/after; `gex_yahoo` = per-ticker GEX names from Yahoo per day; `chain_src` also in history/mme_levels_YYYY.jsonl; log line `[chainsrc]`. Temporary function `cboe_probe` (service role only) still deployed.

**v48 (17 Dec, evening) — layout fixes, news and bars for any ticker, retries.**
- *Sector ETF cards:* one fixed layout (ticker | price; sector | today; 1M/3M/YTD in three equal columns; 50-day line). The old 3-column grid made the sector name and the 1M/3M/YTD numbers collide when the sidebar was open.
- *Collapsed sidebar:* toggle icon centred (it hung 9 px right), active row 40 px like the others (was 34), settings centred; the connection dots and theme switch stay visible when collapsed.
- *Edge function `tk_extra`* (signed-in allowed users; service-role JWT allowed for checks): `kind:"news"` → Finnhub company news, last 3 days, in the news-file shape; `kind:"bars"` → Yahoo 1 y daily + 5 y weekly in the chart-file shape. The page uses news only when Phoenix's news file has none for the ticker, and bars when `/charts/<TK>.json` is missing or its last bar is older than the previous weekday (2,132 of 2,820 engine chart files were behind on 17 Dec; AXP's ended 9 Nov, which made the chart jump and showed −8.01% for a +3.2% day).
- *Retries:* smart money and financials retry once quietly; failed panels show "Try again" (Safari reports a dropped request as "Load failed"). The server logs for 18:45–19:05 UTC showed every terminal_view call answered 200.
- *New-version note:* the build writes `web/version.txt` (hash of the page's code, not the commit, so engine data commits don't trigger it); an open page checks every 5 minutes and offers "Reload" when the code changed — a tab left open since the morning had missed v47.
- *Core v4:* GOOGL → GOOG.

**v47 (17 Dec) — SEC insider trades and financials for every US stock.** Edge function `sec_data` (also deployed as `sec_data_fin`, same code, so the financials lane never shares a worker). Tables: `sec_cik` (2,507 US tickers → CIK, daily from company_tickers.json), `sec_state` (daily-index cursor), `sec_f4_queue`, `sec_insider_tx`, `sec_fin`. Lanes (pg_cron, migration 20261217000200): `px-sec-cik` 04:17 UTC daily; `px-sec-index` :07/:37 reads SEC daily form indexes from the cursor (first run 180 days back) and queues every Form 4/4A of our issuers; `px-sec-f4` every 3 min parses ≤600 filings per call (port of phoenix.py `_form4_parse`; ticker taken from the issuer CIK inside the filing); `px-sec-fin` every minute, 12 companies per call (46 in one call hit WORKER_RESOURCE_LIMIT), builds the fin_bundle.json quarterly shape from XBRL company facts (labels merged across the years; ROE/D/E blank when equity ≤ 0; mcap from shares outstanding × prices_universe; P/E from TTM net income), refreshed weekly. SEC pacing ~6 requests/s with the same User-Agent as the daily run. Views `fin_sec` and `ins_sec` (terminal DB only, no phx adapter) are read by the website only when Phoenix's own snapshot has nothing for a ticker (`OWN()` fallback in the fin loader and `loadSmart`). Heartbeat lanes sec_cik/sec_index/sec_f4/sec_fin.

**v46 (17 Dec) — universe prices on Supabase; SPX price in the gamma grid.**
- *Why:* the 15-min GitHub feed (phoenix-fast.yaml, ~10 min per run) never actually ran from pg_cron — `gh_dispatch` only allows daily/mme-test/mme-x — and at ~5,700 Actions minutes a month it would have blown the private repo's 2,000 free minutes (906 used 1–17 Dec without it), which would stop MME-X and the daily run too. Cron job `phoenix-universe-15m` removed.
- *Now:* edge function `universe_px` (Yahoo spark, 20 symbols per request, chart fallback) writes `prices_universe` only (overwrites, no table growth). Table `universe_meta` (6,830 rows) says who is in which tier: **top** = 1,000 largest US stocks + 150 largest US ETFs + index/sector ETFs (1,156) every 5 min, 09:25–16:10 ET (`px-universe-top`, */5 13-21 UTC); **all** = the other 5,674 (smaller US + Europe) every 15 min from the European open (`px-universe-all`, 2-59/15 7-21 UTC; function gates 03:00–16:10 ET). Calls go through `px_call_fn(fn, body)` with the vault JWT. 17 Dec tests: top 1,154/1,156 in 1 s, all 5,674/5,674 in 3 s. Heartbeat lanes `yahoo_top`, `yahoo_all`. Pence: Yahoo's own currency field decides (GBp → ÷100), fixing London lines quoted in pounds (VWRP.L was 1.38, now 137.92). The quotes view already falls back to prices_universe, so every stock page has ≤5-min prices for the top tier. No intraday ticks for these names (DB is on Supabase free: 500 MB, 200 MB used).
- *Mission Control:* the SPX gamma grid has a first cell "SPX now" (price, day change, live time or close); the page asks for new prices every minute while visible (the loader itself waits 4–5 min), so it follows the 5-minute lane.

**v45 (17 Dec) — SPX dealer gamma in Mission Control.** New view `gex_idx` (px-core.js → terminal_view migration) reads the SPX, SPY and QQQ rows of Phoenix's `mme_map.json` (all expiries, written each morning; profile stripped). Mission Control shows a 4-cell grid under the Regime panel (`spxGexHtml`): Gamma (positive/negative vs the flip), To the flip (% and EM, MME colour: <0 EM red, 0–1 amber, >1 green), Net GEX (dollars per 1% move, **at the close** — not extrapolated, it would need a full re-price), Walls (support/resistance). The flip, EM and walls are Phoenix's own numbers; only the price moves: the SPX 5-minute lane price during regular hours (`S.mkLive.SPX`), otherwise the close in the map. A toast fires when SPX crosses the flip live. The SPX/SPY/QQQ stock pages now use the same all-expiry Phoenix levels in auto GEX mode (`gexSrcFor`/`gexPhx`/`gammaState` wrappers) instead of a 0DTE CBOE chain, so both views agree. Checked 16 Dec close: 6,974.08 vs flip 7,343.40 = −5.03%, −5.0 EM (matches Phoenix's dist_flip_em). Test-rig note: #stock-spx doesn't finish rendering with the mocks, before or after v45 (stuck drawing the Smart money panel on mock data); SPY/AAPL pages and Mission Control are clean.

**16 Dec — 15-minute universe feed restored.** prices_universe had been stuck since 3 Dec because GitHub dropped phoenix-fast.yaml's */15 schedule (it fired ~once a day outside market hours, so the script skipped). Now driven by pg_cron in the terminal DB: job `phoenix-universe-15m`, '8-53/15 13-21 * * 1-5' → `select public.px_dispatch('phoenix-fast.yaml')` (script self-gates to 09:25–16:10 ET). One run ≈ 9½ min for ~6,880 symbols (98.5% coverage); timeout raised 12→14 min. Fixed FX upsert into prices_live (chg_pct is a generated column — no longer sent). Re-activated DIA/IWM/GLD/USO/UUP/XL* in watch_tickers for the 5-minute quote lane. Terminal DB only; Phoenix's repo/DB untouched.

**v44 (16 Dec) · heat map on iPhone, honest prices, ETF sheets.** Sector headers are plain divs (the old `<button>` picked up global button padding and sat under the tiles). 1D shows the 48 (phone) / 200 (computer) biggest names, no pooled tiles; names are sized to fit, never cut with "…". A close-to-close move of exactly 0.00 between two ledger files is treated as "no price" (the 16 Dec ledger repeated the 15 Dec prices for most names): those tiles are dark with "—", and the note counts them. Sector ETF cards show today's move (5-minute run) and open a sheet (`etfSheet`) with 1D/1M/3M/YTD, close vs 50-day and the fund's top 10 holdings (new view `etf_top` on etf_profiles.json) with each holding's day move.
- Data gap found 16 Dec: Phoenix's `prices_universe` (Yahoo batch, all ~6,800 names) last updated 3 Dec; the 5-minute run covers ~120 names; DIA/IWM/GLD/USO/UUP and the XL* ETFs are inactive in `watch_tickers`.

**v43 (16 Dec) · heat map redesign** (`heatHtml` replaced at the end of the main script): laid out in real pixels from the panel width (phone 1.45:1, computer up to 680 px tall), so sector headers get a true 17 px band and never overlap tiles (the old version reserved 16 units of a 1000-unit grid, about 6 px on a phone). 1D shows only names whose tile would be at least ~650-900 px² (max 110 on a phone, 260 on a computer); each sector's smaller names are pooled into a striped "+N more" tile that opens the sector sheet. Finviz-style colour scale per period (±3% 1D, ±6% 1W, ±10% 1M, ±15% 3M) on a dark map; "—" for no price instead of +0.00%; sector headers show the sector's weighted move; industry names wrap to two lines and shrink to fit. Re-renders on resize.

**v42 (15 Dec)** · Mission Control has one "Open trades" card with a Stocks | Options switch (`openTradesHtml`, choice in localStorage `pxt_posv`; a red dot on Options when a trade needs a look). The heat map view's ledger part took ~11 s (it re-read the 2 MB previous ledger once per stock) and hit the 8 s timeout for signed-in users, so the heat map showed an error; it is now built with materialized CTEs and runs in ~1.2 s.

**v41 (12 Dec) · Mission Control and heat map**
- Market tiles: Phoenix's macro_daily is written before the US open (05:20 UTC, weekdays), so its last bar is the previous session and Friday never arrives before Monday. `loadMkOwn` now appends the 5-minute quote's own session (not only "today"); `mkFredMerge` appends newer FRED closes (SP500, DJIA, NASDAQ100, DCOILWTICO, BAMLH0A0HYM2) and replaces US10Y with DGS10 when Phoenix's value is under 2 (Phoenix stores ^TNX ten times too small: 0.49 for 4.9%). FRED series are fetched at Vercel build by tools/terminal_static.js.
- Stale tiles: DIA, IWM, GLD, USO, UUP and the XL* ETFs are inactive in `watch_tickers` (terminal DB) since 17 Nov, so prices_live has no fresh rows for them.
- Mission Control order: ... Economy, Sector ETFs (card grid, tap = ETF stock page), Open positions (trade_book open rows + MME S5/MME-X $10k rows, prices from the quotes view), Your portfolio, Option trades, Heat map.
- Heat map: the `heatmap` view now adds every US stock above $10B from universe_ledger.json (stocks.json only holds the screener's 472 names, without the mega caps). Day move = prices_live where fresh, else the change between the last two ledger files. Sector headers and industry tiles open a sector sheet (`sectorSheet`): 1D/1W/1M/3M (mcap-weighted industries), leaders and laggards, biggest names, industries with their names; any name opens its stock page.
- Weekly brief and computePf are wrapped so one bad piece of data cannot blank Mission Control.
- `fredRows` re-rendered only when `S.tab==="mission"`, a tab that does not exist (it is "markets"); fixed.
- Collapsed sidebar: no sliding pill, plain square highlight, no shadow on the toggle.

**v40 (12 Dec) · sidebar and Analysis**
- Collapsible sidebar above 1100 px (iPad landscape, computers): button `#railTog` next to the logo, or the \\ key. Collapsed = 64 px icon rail with page icons and Settings; state in localStorage `pxt_railc` (html class `railC`).
- The Analysis button and panel exist only on Stocks and Options (`anaSync` in `renderTabs`; `setAna` refuses to open elsewhere).
- Tapping a ticker in the sidebar watchlist opens its stock page from any page; on Options it stays on that ticker's options.

**v39 (12 Dec) · Gabriel's iPhone review**
- The ticker header (`#quote`) shows only on Stocks and Options (html class `qHide` on every other page, phone included).
- Mission Control markets keep their sparklines on the phone.
- Portfolio rows (`tr.hold[data-hold]`) open a holding sheet (`holdSheet`): numbers, a 3-month line, the "what to do if" plan, Buy/Sell (locked tickets), Open stock page. The inline "What to do if…" rows are gone.
- Stock page key numbers (`quoteExtra`, `.qx`): IV 30-day with its rank since history began (new view `vol` on `ic_vol_history`), realised vol, expected move, support / resistance / flip and net GEX (MME map), 52-week range and 14-day average range (daily bars), market cap and P/E (fin bundle). Always visible on desktop; behind Details on the phone.
- Smart money draws from the daily bars on file when the chart has not loaded 1D yet (it used to stay empty until a filter was clicked).
- Phone: the GEX profile leaves the chart and gets its own "Dealer gamma" card below it (`gexCard`, wraps `updateGex` / `chart.setGex`).
- Phone: `.pstrip` numbers sit in two clean columns.
- 12 Dec: the terminal's copy of the MME engine opened ECL (S5 + MME-X) on 10 Dec; Phoenix's own database did not. Worth a look in the parity run.

**v38 (12 Dec) · tracker, scorecards, "since you last looked", motion, notifications nudge** (all in one appended block at the end of index.html's main script, functions prefixed trk/sc/seen/px):
- **Option trade tracker** (`optTrackHtml`): open trades with role mine / coach (Juri) / proposed (Phoenix picks), from the `opt_test` view (no new view). Checkpoints `TRK`: profit 50% of the credit, stop 50% of max loss, exit window from 25 days left, "close" = within 2% of a short strike. Short strikes are parsed from the label (`IC Jan15 320/345 …` or `−165C`). Full grid with role pills in Tests → Options (moved there from Portfolio on 12 Dec; replaces the old "My option trades" table); Mission Control shows only the ones needing a look (max 4).
- **Scorecards**: new first sub-tab "Scorecards" in Tests (`scoreHtml`). MME S5 = arm C, MME-X = arm X, $10k account rows; options from `ic_recap` (edge.role.proposed, compare.coach, daily cum for the curve); WSP shows "not running yet". Evidence bar towards 30 closed trades (`EVID`).
- **Since you last looked** (`sinceHtml`): snapshot in localStorage `pxt_seen`. The first visit saves a baseline; after that the snapshot only moves when Gabriel taps "Got it", so the strip stays (across reloads and app switches) until he has acknowledged it. Hidden when nothing moved.
- **Motion** (`pxAnimIn`): panels rise, numbers count up, sparklines wipe in; once per day on Mission Control (sessionStorage `pxt_mcanim`), on each Scorecards visit. New ticker's chart wipes in from the left (wraps `chart.setData`). Off with Reduce Motion.
- **Notifications nudge** (`pushNudgeHtml`, website only): `push_subs` was empty on 12 Dec although Phoenix writes ~60 messages a week to `push_outbox`. Mission Control offers "Turn on" (calls `PXS.pushOn`) until the device is subscribed or the card is dismissed (`pxt_pushnudge`).
- Simple view for Aldemar: mock-up only; Gabriel decided (12 Dec) not to build it, Mission Control is simple enough.

**v36 (12 Dec) · animated sneak peek on the signed-out page (website only).** The Product section's single chart is now a mock app window (`pxMockWindow()` in px-standalone.js) that cycles Mission Control → Stocks → Options every 6.5 s, with tab pills, a progress bar and clickable sidebar items (a click pauses the cycle for 20 s). Everything is invented sample data (tickers ALPHA…SAMPLE). Entrance animations run once the window scrolls into view and replay on each view change: candles grow, moving averages and the payoff line draw, levels and GEX bars wipe in, the dial needle swings to 58, numbers count up (`pxCount`, `.pk-cnt[data-to]`). The feature-card numbers (06:00, 71, 26, +2.0, 0 counting down from 99) count up too. All peek classes are prefixed `pk-` to avoid the terminal's global CSS. The window is drawn at 1180 px (840 px without the sidebar on narrow screens) and scaled with `--k`. Reduced motion: no animation, no auto-cycle.

- **v35** (11 Dec): **signed-out page** rebuilt as a dark, photo-led product page (px-standalone.js `gate()`): full-screen hero photo picked by local time of day (`pxWhen`: dawn mist, day sail, golden car, dusk/night moon), "LESS SCREEN. MORE LIFE.", a scroll-tilted product mock-up drawn in SVG from invented data (`pxMockChart`, "SAMPLE" ticker: no Phoenix levels), a bento feature grid with an invented morning brief, "Rise above the noise" photo band, trust row, final CTA. Sign-in moved into a sheet (`[data-signin]` opens it; ids pxsE/pxsP/pxsGo/pxsCode/pxsC/pxsVer/pxsErr unchanged). Class names are prefixed (lk, lchip, lrow, lcard, lbrand…) because the terminal's global CSS styles .kick, .chip, .row, .b etc. **Photos in web/landing/ are Gabriel's Pinterest references, used only because the terminal is private to Gabriel and Aldemar; they are not licensed. Replace them (e.g. Unsplash-licensed matches listed in the 11 Dec chat) before any public launch.** Site set to noindex (meta robots + web/robots.txt). Test scripts open the sheet before filling the sign-in fields.
- **v34** (11 Dec): fixes — Phoenix view trade rows no longer inherit the pill radius (their divider bent up at the ends); the Settings switch class is now `.tgl` (it was `.sw`, which the portfolio colour squares and the chart colour picker already use, so those turned into switches). **News card** on the Stocks page above Smart money (`renderNews`, view `news`): Phoenix's morning headlines per ticker (Finnhub, last 3 days), 5 shown, "Show all". **Earnings**: view `earnings` (Phoenix `earnings_state.json`); badge in the quote header (`earnBadge`, amber within 7 days), "Next earnings" in At a glance, and watchlist earnings in the next 4 weeks merged into Mission Control's "Coming up" (tap opens the stock). **FRED rows** in the Economy card on the website: Fed funds target range, unemployment and payrolls (`fredRows`, view `fred`). Build step `tools/terminal_static.js` (run by vercel.json) publishes `web/macro/macro_series.json`, `web/macro/earnings.json`, `web/news/<TICKER>.json` and `web/macro/fred.json` (FRED public CSV, no key; every step optional). These files are public on the website, like `charts/`. In the claude.ai artifact news and earnings come by SQL from Phoenix's snapshots; FRED rows are website-only.
- **v33** (11 Dec): **ticker wheel fix on iPhone**: the wheel's contents are rebuilt while you swipe, and iOS stops delivering touches whose target was removed, so the list froze half-way and the page scrolled. Now `.tkw *{pointer-events:none}` keeps the wheel itself as the touch target, the page is locked while dragging (`html.tkwDrag`), and a watchdog snaps to the nearest ticker if the release never arrives (`TKW.dog`). Tested with real touch events (CDP). **Economy card** on Mission Control (`economyHtml`, under the regime row): CPI y/y, 2Y, 10Y, real 10Y, HY spread, dollar and oil from Phoenix's `macro_series.json` with 1-year sparklines and the change vs 13 weeks earlier; "Coming up" lists CPI, NFP, PCE, GDP, FOMC, minutes, ECB and BoJ from `calendar.json` in the viewer's time (`relWhen`, `zoneInstant`). New PXCore view `macro_series` (artifact: SQL on Phoenix snapshots; website: static `/macro/macro_series.json`, copied from `outputs/` by the Vercel build — `view.file` in the REST adapter, no database change). Releases today or tomorrow show in the brief's Today list. Data download in the claude.ai artifact goes through the `downloads` capability.
- **v32** (11 Dec): **Settings** sheet (`openSettings(sec)`, gear `#setBtn` in the rail, "Settings" in More, `,` key, Quick search): account, theme Automatic/Light/Dark, text size (`html[data-text]` zooms `.app`, `.modal`, `.toast`; the chart's `.cbody` counter-zooms so the pointer stays exact), reduce motion (`html.rm`; `RM()` honours it), increase contrast (`html.hc`), blue/orange up-down colours (`html.cb`, overrides `--green`/`--red`, the chart follows), pop-up messages on/off and duration, problem notes on/off, price alerts list, Data & privacy (privacy notice draft `privacySheet()`, `exportData()` JSON download, `clearDevice()` keeps `pxt_session` and `pxt_wlists`), Connections. Preferences live in `localStorage.pxt_prefs` (device only). **Price alerts**: `S.wls.alerts` saved with the lists (`wlSave`, terminal DB only), added from the Analysis panel card (`alertCard`), above/below set from the price when added, `checkAlerts()` every 10 s, toast + Inbox + system notification when the tab is hidden; alert tickers are added to `loadPhxQuotes`. **Problem notes** `#pstate` under the toolbar (`problemNow()`): offline; Phoenix unreachable (Try again); prices >25 min old while New York is open; IBKR error (Try again); IBKR not connected (What this means → Settings › Connections, Hide for today via `pxt_pdis`). `setIb`/`setSb` repaint it. **iPad portrait** (701–1100 px, portrait; `PHQ`, `html.tabp`): phone header, ticker wheel and bottom tab bar with all eight pages + More, Analysis button in the header, Analysis panel slides over from the right. Preconnect to the terminal's Supabase. px-standalone.js: `PXS.email()`; the old "Account · notifications" button is replaced by Settings. IBKR connection plan: doc "Connecting IBKR to Phoenix Terminal" (claude.ai, 11 Dec) — recommends IB Gateway with a weekly manual login next to the existing bridge; orders stay behind the six locks.
- **v27–v31** (11 Dec, commits 3d89e34, 79730a7): phone ticker header price-first (`.qhero`, Details toggles `#quote.qopen`); Phoenix view trade rows (`.trow`); toasts 8 s with countdown, logged to localStorage `pxt_notes` and shown in the Inbox ("Recent on this device"); phone chart caps expiry room under 600 px (`futurePad`); ticker picker (`#tkp`, drag 1:1 with momentum, snaps, loads on settle); watchlists: drag tickers in user lists and whole lists by name (`S.wls.order`, saved with lists), swipe-left remove in the phone sheet, per-ticker notes (`S.wls.notes`, Analysis panel textarea); shortcuts sheet (`?`, `keysSheet`), 1–8/A/I/F/T keys; 2 px accent focus rings.
- **v23–v26** (11 Dec, commits 6d8c051 → f9c2c50): Options page restyle (proposal card, Build neutral, divider-row Greeks, payoff chart in accent blue); quick search (`qsOpen`, `qsItems`; Cmd/Ctrl+K, "/", toolbar `#qsBtn` that rests as a magnifier and widens on hover; phone `#qsPh`); Analysis overview (`anaOverview`); watchlist price flashes (`S._wlPx`); phone layout (≤700 px): sticky slim header with status and Inbox moved in by `placeTop()`, ticker wheel `#tkw` bottom left (swipe up/down through `wlTickers()`, loads on release; tap opens `tkwSheet()`), tab bar Mission/Stocks/Portfolio/More with Tests in More.
- **Design rounds v21–v22** (11 Dec, commit fa30990): status badge as dot + word (`#srcBadge`, titles explain each state); drawing tools fold into a Draw menu under 1500 px (`#drawWrap`, `#drawBtn`); Mission Control "Today" list (`todayHtml`: stops within 3 %, options expiring ≤10 days, today's alerts, reconcile notes) and `human()` for codes; Phoenix view signals grid (`.sigs`/`.sig`) replaces chips (option trades and picks stay as `.optchip` buttons); screener `.pstrip` restyle; sign-in gate restyled in `px-standalone.js` (website only); loading placeholders (`.skel`, plus a MutationObserver that marks any `.empty` starting with "Reading").
- **Design rounds v17–v20** (10 Dec, commits 6c5402f, b2c3712, 0c56d0b): one type family (`--mono`/`--serif` map to SF; the serif stays only on the morning-brief headline; canvas and SVG chart labels in SF); Portfolio polish (centred switcher, calmer allocation palette `PAL` without green/red, quiet "What to do if" rows, columns hide on narrow screens); MME/Tests/Research restyle (gamma bars match the chart's GEX colours, flip in accent blue, reconciliation warnings folded into `.tnotes`); watchlist sparklines (`wlSpark`, `wlSparkKick`, loads via `histFor` two at a time, desktop only); swipe between tickers on the quote header or `]`/`[` keys (`swipeTo`); bigger page logos (40 px header, 20 px tables); Gabriel/Aldemar views fixed (switcher card, `<b>` in commentary, stats strip); touch screens use the in-page full screen (`.chartbox.max`, `fsOff`) instead of Safari's.
- **Folding page list v16** (10 Dec, commit 0692bfc): on screens wider than 1100 px the sidebar page list folds to the current page 5 s after the last interaction (`navLater`, `navSet`, class `.sidenav.col`); tapping the current page opens it; it stays open while a mouse rests on it. `navTrack` makes the sliding highlight follow during the fold. Added so the watchlist keeps its room.
- **Sidebar navigation v15** (10 Dec, commit 33ecf2c, on trial): `#tabSeg` now lives in `<nav class="sidenav">` in the rail under the search box, with line icons (`svg.ni`). Desktop (>1100 px) shows a vertical list with the sliding highlight; 701–1100 px a horizontal pill row; phone a bottom tab bar with icons. CSS block "v15". Gabriel wants to see how it works and may switch back, because he values the watchlist in the sidebar (on iPad landscape it now shows about 5 rows). To revert only the navigation, restore v14's `index.html` from commit 69f3fae and keep v15's spacing fixes (`.tabsec>:empty`, `.pxv` card, More sheet, wlg fix).
- **Motion v14** (10 Dec, commit 69f3fae): CSS block "v14 · Motion" at the end of `<style>` plus helpers before `renderTabs()` (`moveInd`, `syncInds`, `tabEnter`, `dismissModal`). Sliding highlight on `#tabSeg` and `#viewSeg` (an `<i class="ind">` added at run time), pages slide in from the side of their tab (`--dx`), Mission Control cards rise in order, buttons give on press, the modal pops in (slides up on phone) and closes with an animation (only the Close button, backdrop and Escape; other closes stay instant), the last price flashes green/red on change (`S._tick`). Everything is off under `prefers-reduced-motion`. Timings are in the "Phoenix design rules" doc, Motion section.
- **Design system v13** (10 Dec, commit a033fea): Apple-style light theme. Tokens in the CSS block "v13 · Phoenix design system" (light default, dark variant, theme key `pxt_theme2`); one blue accent (`--accent` #0A66E4) for the single primary button per screen; green/red only on numbers. Mission Control rebuilt on a 12-column grid (`.mc`, `ordersActionHtml()`), calmer heat map (`heatCol`), chart label collision fixes in `chart.js`. Rules: doc "Phoenix design rules" (claude.ai artifact HDEmmfHsu57i1eX6HZMJBa); mockups: design canvas WkAypCC7TmXZLUjb7PpKwz, "apple" page.
- **Core v4 replaces the Phoenix long-term book** (`CORE4` const; `allPfs()` id `core4`; `core4AdviceHtml`). Source: artifact "Core v4 · Portfolio Report · 8 Dec 2026" (`a0e5aa1c-769e-4b98-b33b-d0000d8a0c12`).
  - €17,000: CSSPX 54% (target 52, plus the CVX 2% parked), MA 5, AXP 4, GOOGL 3, JNJ 3, KO 3, CVX 0 (target 2, gated ≤ $168), SGLD 13, DBXP 15.
  - Block bands: equities 72 ±5, gold 13 ±3, liquidity 15 ±3.
  - Buy/trim gates in USD: MA 845/1040, AXP 451/556, GOOGL 364/448, JNJ 266/328, KO 94/116, CVX 168/208.
  - Thesis-break triggers per stock.
- **Sidebar watchlists**:
  - MME and Core v4 built in; user lists to create, add (+ on the header), remove (× on the row), delete and fold
  - saved in `terminal_kv` doc `watchlists`, plus localStorage `pxt_wlists`
  - `renderWl`, `wlAll`, `wlSave`
  - The ticker search no longer adds to the MME list.
- **Ticker logos**:
  - `logoHtml(t)` uses the Ticker Logos CDN (`https://cdn.tickerlogos.com/{domain}`, no key; a `LOGO_DOM` map of about 100 tickers)
  - unknown or failed tickers fall back to a letter badge
  - a MutationObserver adds logos to every `.tk` element
  - the attribution "Logos by AllInvestView" in the sidebar is required by the service
  - the CSP in `vercel.json` allows the host
- **Gamma badge** (positive/negative vs the flip, live, with a toast when price crosses the flip). **GEX by strike** beside the chart with a DTE filter (`#gexSel`: off/auto/phx/d0/d7/d30/m1) and a Puts | Calls / Net mode. **Volume profile.**
- **Compact sidebar status row** (`#sumBtn`), longer watchlist.
- **MME-X** sub-tab under Tests; **Street research** table under Research (filters, signed PDF links).
- **Symbol sync**: Stocks, Options, MME and Research follow the selected ticker.
- **Option overlays from the open date.** The META iron condor 550/570 · 680/700 (exp 18 Dec 2026, opened 28 Oct) shows across the terminal ("My option trades").
- **Ladder fit/drag; data timestamps**; Mission Control heat map as a market-cap treemap (`squarify`, `heatHtml`).
- **Shared copy** for artifact viewers: the owner's page writes view results to the artifact db `phx/<key>`.

---

## 7. Open items and known issues

- **Phoenix account, later a company** (Gabriel, 23 Dec 2026): he will create an account for Phoenix and eventually a company. GitHub, Vercel, Supabase and any public contact address move to it then. Steps are in `wealth/HANDOVER.md`, section "Remember". Reminder set for 9 January 2027.

1. **Verify CBOE from Supabase:** Options tab on META on the website should say "CBOE delayed quotes (15 min)".
2. **Email sign-in codes:** templates can't be edited on Supabase's built-in email. To get a 6-digit code (needed for the iPhone home-screen app), set custom SMTP (Gmail app password) in the terminal project, then add `{{ .Token }}` to the Magic Link and Confirm signup templates. Built-in email allows only a few messages per hour.
   - Auth URL config: Site URL `https://phoenix-terminal.vercel.app`, redirect `https://phoenix-terminal.vercel.app/**`.
   - Gabriel and his dad were recreated with passwords on 9 Dec.
3. **Bridge (step 9)** not set up, so there is no live IBKR on the website and no IBKR positions there.
4. **Notifications** (web push) on the new site not yet re-subscribed; `push_subs` was emptied in the copy.
5. **Switch from Phoenix:** the comparison ended (Phoenix's database is paused, its daily run stopped on 18 Dec). The formal switch still needs both owners' dated go; then delete the `OLD_SUPABASE_*` secrets.
6. **Phoenix Wealth:** resume it or fold it into the terminal before about 2 Mar 2027. `api/ping.js` and `wealth/` still reference it.
7. **GitHub Actions minutes:** both repos are private. Check usage after a few days.
8. Legacy files in the repo still point at Phoenix but aren't used by the site: `phoenix_app.html`, `portfolio_builder.html`, `MacroFlow_Command_Dashboard.html`.
9. European ETFs (CSSPX, SGLD, DBXP) show "—" in the sidebar; portfolio moves use the S&P 500 and gold as proxies. A free source for EU listings would fix this.

---

## 8. Ideas for the next chat (looks, design, features)

Raw list, not yet agreed:

- **Branding:** many labels still say "Phoenix …" (badges "PHOENIX 5-MIN QUOTE", "Phoenix view", "Phoenix daily brief"). Decide the terminal's own voice and name.
- **Design (next steps agreed in direction, 10 Dec):** move navigation into the sidebar as in the Apple-style mockups; logo (no feathers, must work at 16 px); restyle the More sheet buttons; Analysis button wraps at 1280 px; option-chain caption still says "Gold line"; polish Portfolio and Tests inline styles; phone parity and a dark-mode check.
- **Sidebar:** drag to reorder lists and tickers, rename lists, a sort selector (by % change), mini sparklines, a scrollable list per group.
- **Logos:** wider coverage (map more tickers, or a keyed service such as Brandfetch or logo.dev with a free publishable key), logos for European ETFs.
- **Mission Control:** layout polish, a customisable tile set, an IV expected-range cone (offered earlier, not built).
- **"Speculative upside" valuation chart:** multiple bands × earnings with estimates going forward. Not built: needs EPS history and estimates; Phoenix has only about 6 quarters.
- **Core v4 page:** show the gates as a visual (price vs buy/trim bar), drift vs bands, the €300 monthly-buy suggestion, the thesis tracker with dated review lines.
- **Mobile/PWA:** the home-screen app needs the email code (open item 2).

---

## 9. How to work on it (for the next chat)

### Setup

```bash
# clone (the session needs the repo added: owner gabrielschmal-hub, repo Phoenix-Terminal)
git clone https://github.com/gabrielschmal-hub/Phoenix-Terminal pt-repo && cd pt-repo
node --check web/px-core.js web/chart.js web/px-standalone.js
node tools/gen_views_sql.js        # after any change to VIEWS
```

### Browser tests (Playwright + Chrome, mocked data)

The tests are in `tools/webtest/`:
- `mock.js` / `mock12.js`: mocked connectors and data
- `v14std.py`: website with IBKR connected
- `v20own.py`: website without IBKR (CBOE, own data)
- `v21run.py`: watchlists, Core v4, logos
- `v12test.py` and `v15gex.py`: artifact mode

The scripts use hard-coded paths (`/tmp/mock.js`, `/tmp/ownweb`, `/home/claude/phoenix-terminal`), so copy the mocks to `/tmp` and adjust the paths first. The website tests serve a copy of `web/` (plus a few `outputs/charts/*.json` in `charts/`) on localhost and intercept `https://test-ref.supabase.co/**`.

### Artifact build from the repo page

```python
s=open('web/index.html').read()
for l in ['<script src="config.js"></script>\n','<script src="px-standalone.js"></script>\n',
          '<link rel="manifest" href="/manifest.webmanifest">\n','<link rel="apple-touch-icon" href="/icons/phoenix-180.png">\n',
          '<meta name="apple-mobile-web-app-capable" content="yes">\n']: s=s.replace(l,'',1)
s=s.replace('SB_PROJECT = "xxvtefgkkyrzglkgsspb";   // the terminal\'s own project (Phoenix: tinribrtctphlmfytgqo)','SB_PROJECT = "tinribrtctphlmfytgqo";')
open('artifact/index.html','w').write(s)   # publish index.html + px-core.js (+ chart.js, px-books.js if changed)
```

Publish with `publish_files` to slug `2b4cd14d-dc71-430d-aaf2-b92023fcbbc7`, using the live version as `base_version`.

### Deploy

- Push to `main`. Vercel redeploys the site, and `supabase-deploy.yaml` redeploys functions when `supabase/functions/**` changes.
- `terminal-db.yaml` applies migrations.
- Commit messages end with the Co-Authored-By / Claude-Session lines.

### Habits that worked

- Test with mocks before publishing.
- Screenshot every visual change.
- Check the effect on Phoenix whenever a terminal job touches a shared outside service. The two projects once shared a Finnhub key and pushed each other over its limit.

## 28 Dec 2026 · WSP forward test
- `trading/wsp_ft.py` (engine), `controls/wsp_rules_v1_2.json` (rules), `controls/wsp_shares.json` (share counts of the backtest, refreshed a dozen a day), `.github/workflows/wsp-test.yaml` (21:40 UTC, started by pg_cron `phoenix-sched-wsp`; `phoenix-sched-wsp-again` at 22:45 only if the day is missing), tables `wsp_trades`, `wsp_days`, `wsp_state`, view `wsp`, Tests → WSP. Paper only.
- Market light (Gabriel, 28 Dec 2026): SPX at the US close against that morning's gamma flip (first line of the day in `outputs/history/gex_spec_daily.jsonl`). At or above = positive = full size; below = no new trades. The backtest used SPY's 50/200-day averages. The SPY light is stored beside it every day.
- `step()` was held to the 381 trades on the v1.2 results page: with the recorded portfolio fixed each day, 375 of 381 buys match and 6 are missed (all 2016-2017); free-running, 2018, 2020, 2025 and 2026 contain every recorded trade.
- Where the locked code says more than the written rules, the code was followed: ATR is a plain average; when the longest box still holds but a shorter one inside it is broken, the shorter one counts; ranking uses adjusted close x latest shares, after the floors; a trade is skipped, not shrunk, when planned open risk would pass 5% of the account; it is also skipped when cash covers less than half the planned size; an unknown earnings date blocks.
- Practice from 28 Dec 2026, the real count from 4 Jan 2027 with a fresh $10,000.
- **Hourly checks, rules v1.3 (Gabriel, 28 Dec 2026: "test for new entries every hour").** `python -m trading.wsp_ft check` is the last step of `mme-test.yaml` (10:05 to 15:05 New York time = 16:05 to 21:05 in Milan), so it uses no extra run; a problem there never fails the MME test. It looks at the list the evening run left (`wsp_state` "prep": every valid box plus each stock's own volume profile), asks for today's 5-minute bars through `px_wsp_pull` -> `supabase/functions/wsp_bars` (Yahoo often refuses GitHub's addresses), and buys what is above its box if the volume so far, divided by the part normally done by then, is 1.1 to 3 times the 50-day average. SPX now against the morning's flip decides whether it may buy. This replaces the older idea of no entries in the first three hours.
- Two books in `wsp_trades.arm`: `hourly` = v1.3, the test on the page; `close` = v1.2 (`wsp_rules_v1_2.json`), buying at the close, for comparison. The evening run books exits and trailing stops for both. A stop hit on the day of the buy is found in the 5-minute bars after the buy.
- **Check hours and notifications are the MME test's (Gabriel, 28 Dec 2026); the entry rules for the stocks are WSP's own.** Pushed (topic trades): new orders at a check ("WSP test · 1 new order", "WSP 12:00 ET · 1 new order"), a warning when SPX falls below its flip after an order went out that day, a stop hit during the session (`px_wsp_live_watch`, every minute, once per stock per day in `wsp_live_alerts`), and the exact result after the evening run. Quiet days ("No orders today", "No stops or exits") only reach the Inbox, like MME's (topic summary, off by default). MME's hourly status lines (off by default) have no WSP version. A stock waiting for volume is on the page, not pushed.
- Page: Tests → WSP (`wspHtml`), short on purpose (Gabriel found the first version too long): one summary card (account, gamma, the six checks), one card with four tabs (Open, Setups, Today, Closed) built from one row (`wspRow`), and SPY, the at-the-close comparison and the rules folded away.

## 29 Dec 2026 · Dealer gamma on round prices
- Gabriel: "hard to understand with all the .5". The phone card used to average groups of six strikes, which gave labels like 7,832.5. `PXStrikes.niceStep` / `binStrikes` in `web/chart.js` now gather strikes on round prices (50 points for SPX, $5 for AAPL, $10 for COST, $0.50 for SOFI); a strike exactly halfway counts half in each row, so the total stays the same. The computer panel uses the same function.
- Price and Flip are solid tags that never overlap; no decimals from 1,000 up.
- Every view of gamma by strike takes its step from `PXStrikes.gexStep(rows, spot, em)`: the phone card (`gexCard`), the MME graph (`drawGex`) and the panel beside the chart (`gexBins`, which only goes wider when zoomed far out and finer when zoomed far in). The MME graph's two axes stand on round numbers, in $M or $B.

## 29 Dec 2026 · No borrowed prices
- META's gamma card showed one row (650), AXP, INTC and SNDK often none. `loadSymbol` filled `S.spot` with an old sample price (META 612, INTC 100, SNDK 1300) or the previous stock's price until the quote came, and `gexPhx` kept it for an hour. It also caused false "crossed its gamma flip" messages. Now `S.spot` is 0 until the stock's own price is there, and the card follows the price; until then it uses the spot the levels were worked out at.

## 29 Dec 2026 · Sectors: lines against the S&P 500, holdings and trends, every day
- Gabriel: "all the sectors etfs populated with data and tickers, updating every day", then "all of them as a line graph vs spx", tap to show or hide, a small button for the deep dive, and trends in the briefs: flat BASE, increasing GROWING, going down DOWNHILL, leading LEADING.
- Before: Phoenix's `etf_profiles.json` holds five of the eleven Select Sector funds and no weights, and the page only asked for prices of those five.
- `supabase/functions/sectors` (+ `calc.ts`, no network in it) reads State Street's daily holdings workbook for all eleven, two years of daily closes and a month of hours from Yahoo (8 requests), and Phoenix's `industry.json`. One row a day in `sector_etfs` (about 65 KB): ten biggest companies with weights, a year of closes, trends, industries, and per ticker the closes that 1W, 1M, 3M, 6M, YTD and 12M are measured from (for this session and the next). `px_sectors_tick` every 10 minutes calls it only when the last session is missing (8 tries, 20 minutes apart), when Phoenix's new industry file is in, and once from 07:00 New York time for the newest holdings. A file that can't be read keeps that fund's last list. Heartbeat lane `sectors`; `{"save":false}` = check only.
- Trend rule (`trend` in calc.ts): straight line through the last 50 closes as a move per month. GROWING above +1% with the price over its 50-day average, LEADING when also ahead of the S&P 500 over 21 and 63 sessions, DOWNHILL below -1% and under the average, else BASE. A new label must hold three sessions. Checked on two years: about one change a month per sector, 21/21/40/19% of the time. It describes, it doesn't predict: LEADING sectors did 0.2 points worse than the S&P 500 over the next month, DOWNHILL ones 1.4 better.
- GOOG and GOOGL count as one position, GOOG. Cash, money market and futures lines are left out. YTD is measured from the last close of the year before (Phoenix used the first days of January). Returns without dividends.
- Page (`web/index.html`): `etfCardHtml`, `sxLines` / `sxDraw` (one chart for the card and the deep dive), `etfSheet`, `sxBriefHtml` (daily and weekly brief card, and at the end of the uploaded wire and weekly). Views `sectors` and `sector_day` (5-minute prices of the latest session), website only; inside claude.ai the card falls back to Phoenix's figures without lines. Picked sectors are remembered per device (`pxt_sxpick`).
- Simplified the same evening ("simplify a bit ... the risk becomes too much info"): the card says one sentence (best and weakest sector of the period) and shows the two best, the S&P 500 and the two weakest in colour, the other sectors as grey lines without a name. A tap focuses on a sector: only the picked ones and the S&P 500 stay, and its Deep dive button appears. "Show all 11 sectors" opens the full list. The trend labels are in the briefs and the deep dive, not in the card, because a label over 10 weeks next to today's number reads like a contradiction. Deep dive: one period at a time, five holdings, ten on request. Brief: two sentences, industries behind a tap. Keep it this way: add nothing to the card without taking something out.
- Week by week (same evening: "keep track week after week ... it went from downhill to growth due to Iran war for example that boosted energy"). `sector_weeks` keeps one line per sector (and SPY) and week for good: trend at the week's end, the week before's, the move, the S&P 500's, the two holdings that did most of it, and a reason. The running week is updated every evening; from the next Monday's run it is `done` and never rewritten. The first run fills in the 52 weeks before from closing prices (`later`).
- Reasons (`why.ts`) are sentences from the daily and weekly wire, never written by us: a sentence counts when it names the sector (or what it lives on: oil, chips, banks), a direction and a cause, and is only used when the sector really went that way that week. Sentences about positions are left out. No sentence: the page names the two holdings that moved it. The SPY line carries the weekly brief's headline. `px_sectors_tick` calls the function with `{"why":true}` when a new `wire.json` is in (lane `sector_why`); a finished week can still get its reason for two weeks, because the weekly brief comes on Saturday. `sector_notes` keeps the candidates; the briefs of 27 Nov to 24 Dec are seeded.
- Page: `weekSheet` (link "Week by week" on the card and in the briefs), three weeks in the deep dive, at most two changes in a brief. `sxRun`: three or more weeks in a row against the trend, the first sign of a turn.
- 1 Jan 2027, an open option trade is drawn (Gabriel: "see the payoff like the first image of the Juri screen", second round: numbers first, but not as boxes in boxes). The list is one table: price, breakevens, P&L (`icRow`). A trade opens its payoff (`icPayoff`): filled at expiry, thick line on the planned exit day with its breakevens, dashed for today; under it the three results at the price of now or under the finger, five numbers and the exit in one sentence. "Open chart" draws the same trade on the price chart (`S.icOn`, `icOverlay`, `tradeZone` in chart.js) and hides the volume profile while it is there. "See the payoff" is gone: it only ever worked for Phoenix's picks and his own trades.
- The prices come from the `chain` function, one request per ticker and expiry, kept five minutes (`icLoad`), only for the trades on screen. The sums are Phoenix's own (`_ic_mark`: mid plus a quarter of each spread, less fees, Black-Scholes at zero rate), so the P&L equals the morning mark at the same quotes, and it replaces that mark wherever the trade is shown (`icApply`). No option prices: only the payoff at expiry, and it says so. Test: `test_the_payoff_matches_phoenix_and_the_coachs_card`.
- 1 Jan 2027, open option trades follow the market (Gabriel: "make sure that the pnl graph moves accordingly and also the spot price"). `icTick` runs with the minute refresh (`pxRefresh`): new stock prices for the trades on screen, option prices every two minutes for the trade that is open and every five for the list, and the payoff glides to its new place (`icGlide`; not while a finger is on it). In the session the options are carried to the stock price of now with their own volatility (`icNow`), because the option prices are 15 minutes old. So the stock price moves the P&L, and the breakevens of the exit day move with the option prices and the days. "was" under the breakevens: the same sum with the prices the trade was opened at (`opt_test` now brings `spot_entry` and `entry_quotes`). "Live" only with a price of this session (`icHot`), never on a holiday.
- The result line (`tCurve`, `tcDraw`) has a dollar scale, a dot for every day something closed (green or red) and reads a day under the finger.
- 30 Dec 2026, Tests page rebuilt (Gabriel: "particularly the options test page as its just crazy messy"; on a phone it was 12 screens, 3,139 words and 15 tables to scroll sideways). A list of all tests (he likes it: keep it), and behind each row one short page (second round the same evening: "a great simplification"): the result, one sentence, the line of that result, at most five trades, then links that open sheets (`renderTests`, `tPageHtml`, `tSheet`; `otPage`, `mmPage`, `wspPage` return the content). No tabs. A phone shows the list or a test, from 1000px both side by side.
- An open option trade is described in words: how far its price is from the strike it sold, "1.3% below its 680 limit" or "19% past its 160 limit" (`otSay`). A version with a small bar and a dot per trade was tried and dropped the same evening (Gabriel: "the dot and bar can be a bit misleading"): every row had its own scale and a losing trade could sit in green. Don't bring it back. The one picture is the result over time (`tCurve`, one step per day, real time axis up to today, from five finished trades).
- An option trade is read by its own rules, which Phoenix stores on the trade: planned exit (`best_exit_dte` within `exits`, else the longest allowed: the same choice as `_ic_planned_exit`), take profit, stop. The old tracker put a made-up 50% target and 50% stop on every trade, flagged 26 of 31, and left Condor V1 and V2 out. The view `opt_test` brings those fields (`legs, exits, be, tp, slf, res, out`). Totals are added up from the trades, not from the morning summary, so they match the list under them (checked for all ten sets on 30 Dec; Juri's differed because the summary was hours older).
- "Past its limit" is past a strike that was sold. A price is "now" only when it is under four days old (`otFresh`): names without a steady feed can carry one from months ago (BHP, PFE). Mission Control's Open trades card uses the same rows (`otMiniHtml`): V1, V2, Juri and your own; Phoenix picks as one line. The older sets, the splits and the exit days open from Phoenix picks; the tables by period and by market regime are gone.
- 30 Dec 2026, tabs and money. The card has four tabs (`pxt_sxtab`): Overview, Chart, Money, Weeks. No MME or WSP in this part (Gabriel, 30 Dec: "lets leave the MME and WSP out of this section").
- Overview (`sxShift`, `sxAllHtml`): three readings of the same period next to each other: price against the S&P 500, how many of the sector's stocks beat it, and the money in or out of all its ETFs. Gaining or Losing only when all three agree (`SXT`: 1M 1 point and 0.5% of the funds' size, 3M 2 points and 1%, 1W 0.5 and 0.3%); price up with money leaving and price down with money coming in are their own groups. A first version gave votes for trend, money, smart money and macro; dropped the same day: it mixed today's data with the funds' lists of 30 September, counted price twice and looked like a buy signal, while LEADING sectors beat the S&P 500 the next month only 42% of the time (DOWNHILL 59%). Don't bring a score back without a test.
- Money and stocks (`flows.ts`, table and view `sector_flows`, lane `sector_flows`): two lists and SPY from TradingView's screener (unofficial, like Yahoo): all unleveraged sector ETFs listed in the US with size and flows over 1M, 3M, this year and 12M (the whole list, about 950 rows with the themes, of which about 520 count; gold and silver miners and foreign listings left out) and the 503 stocks of the S&P 500 with their returns. One row per session after the close, once more from 07:00 New York when the new share counts are out. `funds[x].all` (State Street's holdings files) says which stock belongs to which sector.
- How far to trust the money (checked 30 Dec, Gabriel: "this can mislead us if its not correct"). The dollars are right: XLF's month (-$3,193M) is the sum of the four weeks etf.com and ETFdb published (-$3,192M), and all 33 directions (11 sectors over 1M, 3M and this year) match ETF Action; amounts differ because sources sort funds differently (Technology 1M: $1.1B against $4.2B). The reading was the weak part: Financials and Materials were called Losing because of one fund each (XLF, PICK). So `sxCash`: money counts for a sector only when the other funds move the same way at least half as clearly; otherwise the page names the fund and leaves it out. No one-week money: big funds swap billions in and out around a rebalance (SOXX +$2.3B, then -$5.0B within two weeks), and first counts get revised. The Overview and a sector's page use the last close for the price too (`sxEnd`), because the stocks and the money are counted after the close: with live prices a sector jumped between groups during the day. Only the Chart tab is live. The job drops today's price until 16:15 New York (`over`), and the tick asks for money and stocks only outside trading hours: Yahoo's and TradingView's last price is live before the close. Prices are without dividends (up to half a point in a dividend month). TradingView counts a month from that day's opening price, Terminal from the close: on 110 big stocks both gave the same ahead or behind for 104 over 1M and 110 over 3M. `p.to` is the day the money is counted up to, found by matching the funds' value per share with State Street's 11 closes (the list has no date; normally one session behind). Research (Brown, Davies, Ringgenberg, Review of Finance 2021) finds funds with big inflows do worse afterwards: never turn this into a buy signal.
- Sector page: `sxChain`, three short rows: Price, ETF money, Why. The reason comes from the briefs; the macro link (oil 4%, S&P 500 2%, held in both halves of 12 months) only stands in when there is none. Gabriel found the first version too complicated (30 Dec): the map in the Money tab and the rows Stocks and Big buyers were taken out. The briefs get one sentence about money, when price, stocks and money agree.

## 31 Dec 2026 · Condor V3 beside V2: costs and expected value
- Gabriel: "I know an important metric is the EV", "yes build it", and after seeing the replay "lets keep both versions going to see which one is best". V3 = V2 plus two rules, its own trades, places and scorecard, first decision on Friday 1 January. V1 and V2 don't change: same rows and decisions as before on 16 stored mornings.
- **Costs** at most 5% of the risk (V2: 10%). Of 135 condors Phoenix had closed, 44 of 72 won with costs under 5%, 20 of 46 between 5 and 10%, 0 of 17 above 10%. "Costs" is the value at the market's own odds with one volatility per expiry, so on SPY and QQQ it can come out positive (their puts are dearer than that).
- **Expected value on the name's own moves** (`_ic_own_ev`): every move over the holding time in the last three years, put on today's price, each leg repriced at the planned exit with its own volatility, at the mid; the average as a share of the risk must be 5% or more, and not under zero with moves 1.2 times as big. Juri's cards say he scores "three years of the fund's own moves and a harsher version of them"; the 1.2 is ours. Prices come from Yahoo (`_ic_closes_long`, 5 years asked for, 3 used), only for names that passed the gates. Under 500 sessions, or a last close more than 5% from the chain's price: no trade. The numbers are on the trade (`model.own_ev`) and in the decision log.
- No separate list of trades the rules turned down (it was built and dropped the same morning): V2 can still make them, and V3's decision log says why it didn't.
- Known before it went in: the rules take 5 of Juri's 9 trades with known prices, and the three finished ones they turn down (UBER, GLD of 1 Dec, CVX) all won. December replayed with the real limits: V2 8 trades, 4 won, -0.2% of the risk on average; V3 4 trades, 2 won, +0.7%. A tie. Every signal without limits: V3 7 of 21 won (-11.6%), the ones it turned down 15 of 25 (+3.7%), mostly SPY, QQQ and AMZN sold just before the rebound of mid-December. Compare them from about 30 finished trades each. V2 has two trades from before V3 started (GLD and SLV, 30 December).
- Page: V3 is the first row under Options. On Mission Control a stock that is open in two tests shows which test each row belongs to.

## 1 Jan 2027 · Condor V3 3.1 (earnings) and the earnings grenade
- Gabriel: "Having our exit 2 days before the AMZN earnings wont it ... make us earn less", then "lets try these two builds ... the more data we can get the better so we can later backtest on real situations".
- **Condor V3 3.1**: on a company the options must expire before its next report (`"earnings": "after_expiry"`). V2 still only asks that the report comes after the planned exit; V1 and V2 give the same rows and decisions as before on 16 stored mornings. AMZN was opened the morning before this rule and runs on. Rows carry `model.version`.
- **Earnings grenade** (`GRENADE`, role `earn_fly`, from 4 January): sells a butterfly on the last morning before a report, wings two expected report moves away, the cheapest expiry 14 to 40 days after the reaction, out a week after. Taken only if the round trip costs at most 10% of the risk and the options expect more than the name's average past report move. Two a week, six open, one per sector, no stop.
- **Every other report is followed** with the same trade (role `earn_fly_log`, `model.left_out` says why), no messages, in no result. `model.earnings` holds the report date, the implied move, the usual move, the costs. Results: the next morning (`exits[0]`) and a week after (`exits[1]`).
- **The hour of a report** comes from the company's own last four reports (`_gr_hour`), not from Finnhub's calendar: on 1 January that had JPM, C and GE after the close, who report before the open. When the two disagree or nothing is known: in a day earlier, reaction read a day later.
- **Past reports**: Yahoo's earnings dates, else the SEC's 8-K filings with item 2.02. Kept in `outputs/ic_reports.json`.
- **Replay on real prices**: `python phoenix.py --engine grenade_backtest`, or the workflow "Earnings grenade replay" (by hand). It reads the archive of full option chains (Supabase storage `phoenix-archive/chains`, every morning since 27 Oct 2026, expiries to 100 days) and trades every report with the live code: butterfly and condor, out the next morning, after a week and after two, at mid and after costs. Writes `outputs/grenade_backtest.json`.
- Known before it went in (modelled prices, 27 Oct to 17 Dec): a condor sold the evening before won 31 of 39 a week later, +13% of the risk at mid, about -6% after costs on New Year's Eve quotes. A test to learn from, not a shown edge.

## 1 Jan 2027 · Old option prices out of the scores, exits wait for a real price, Condor V1 stopped
- Gabriel: "options data is always 100% correct" (28 Dec), "Do we need Condor V1 and 2? Build what you are proposing" (1 Jan).
- **What was wrong**: from 24 November to 10 December CBOE did not refresh the files of about 95 names, and Phoenix kept reading them (about 70% of the names had the same price as the session before). The check of 28 December stops that for new trades; the trades settled in those weeks were never corrected.
- **The data** (`tools/data_fixes/2027-01-01_old_option_prices.sql`, run once by hand): 75 trades get status `void` (70 settled and 5 opened on an old file: 16 Phoenix picks, 32 not picked, 21 rules B, 6 of Juri's board). Their old status and result stay in `result.before`. 28 more keep their result but lose the numbers of other exit days that fell on an old file (`result.old_price`). Full copy: `mme_ft_state` key `old_price_before_2027_01_01`. A void trade is not open, not finished and in no score; the page says how many are left out. Phoenix picks: 61 finished, 38 won, -$2,475 becomes 45, 28 won, -$1,786 (62% both times). Juri's own trades don't change: their results come from his cards, and DIA (+23% of the risk here) matches his scoreboard (+21%).
- **From now on** (`run_ic_record`): a mark on a chain that failed its check, or on which neither the price nor the result moved since an earlier session (`_ic_frozen`), is kept with `old_price: true`, and every exit waits for the next good morning. Within two days of expiry it no longer waits.
- **The replay** (`run_grenade_backtest`) leaves out old files and chains more than 3% away from the close, and for an entry never uses a close that already knows the report.
- **`ic_vol_history` is left as it is**: the rank uses only the highest and lowest value, and it moved for 5 of 108 names without the repeated values.
- **Condor V1 stopped** (`CONDOR_V1_ON = False`): eight decision mornings, 1,132 checks, nothing passed. Its rules stay in the code as the base of V2 and V3, its page is under the older tests once it has trades, and its "no trade today" messages end. V2 runs on as the one thing V3 can be compared with.

## 1 Jan 2027 · Tests over the full width, and every rule of every test

- **Width** (Gabriel, photo of his Mac: "massive space that isn't used"). The test's card was capped at 560 px. `#tsTab` is now a size container (`tests`): from 1,060 px it has three columns (cards, the test, `.tsx`), below that and from a 1,000 px window two, over the full width. The third column (`tSide`) shows what the links of a test open, without the tap; its choice (`S.tSd`) stays when another test is picked, and its scroll position survives a redraw. Phones are unchanged.
- **The rules** (Gabriel: "add every single rule for each test we are doing inside the rules"). `MM_RULES`, `OT_RULES` and the WSP rules are now complete lists in groups, drawn by `tRules`. Source: `phoenix.py` (`CONDOR_V2`, `CONDOR_V3`, `GRENADE`, `IC`), `controls/*.json`, `trading/mme_ft.py`, `trading/wsp_ft.py`.
- **`tests/test_rules_page.py` reads the page with node and holds the numbers against the engines.** Change a rule in an engine and the test fails until the page says the same.

## 1 Jan 2027 · The earnings card on the chart can be clicked with a mouse

- **What was wrong** (Gabriel: "it disappears before I can click it"): the card sat in the bottom left corner and closed the moment the mouse left the earnings day, so its button could not be reached, and a click on the E of a day already under the mouse closed it.
- **Now** (`web/chart.js`): with a mouse the card opens beside its day (`eventSpot`), stays 500 ms after the mouse has left it (`evLeave`) and as long as the mouse is on the card (`eventHeld`). A click on the day or its E keeps it open (`evPin`) until a click elsewhere, on the same E or on the ×. The E of the next report also opens on hover. Touch is unchanged.

## 1 Jan 2027 · One price line over chart and gamma, and the averages in any colour

- **One line** (Gabriel, "one line of the spot price across both chart and gex"). `priceLine` draws the chart's last price in `--ink`, dashed, from the left edge through the axis to the end of the gamma panel, in three pieces with one dash pattern. The panel used to draw its own line from `g.spot`, which could be a different price. `around` keeps the price tag on its line; the tags of near levels move.
- **Colours** ("be able to change the colors of the MA to what we want"). Chart settings: a dot on the 20, 50, 200 and 21-day average and VWAP opens ten colours, any other (the device's picker) and "Usual colour". Choosing one shows the line. Kept per device in `pxt_macol`; `ink` is black on light, white on dark. Full screen's Indicators icons take the same colours.

## 1 Jan 2027 · The large chart stays inside the browser window

- Gabriel: "dont let it go actually fullscreen but just on the webapp". `#fsBtn` now puts `.max` on the chart on every device (`fsSet`), as it already did on iPhone and iPad; `requestFullscreen` is gone. The chart covers the whole page, menu included, and the browser and its tabs stay where they are. Close it with × or Esc. Esc first closes what is on top (settings, search, a window); windows now open above the large chart.

## 2 Jan 2027 · Market caps that follow the price, a volatility forecast, and trades that are really one bet
- **Market caps.** The US caps in `universe.csv` were from 22 June 2026 (found by matching them with prices) and every weight, gate and heatmap size used them; `market_caps.json` used closes of 14 August. Now `run_stocks` moves them with the prices it has just pulled (`fresh_market_caps`, `update_market_caps`), keeps them in `outputs/market_caps.json` (schema 2: `[cap $B, close, date, the export's cap, how]`), and `load_universe_from_csv` puts them on every universe it loads. A split can't break it, because both closes come from the same adjusted pull. Where the filing's share count and the price disagree (about 58 names: several share classes, splits, spin-offs) Yahoo's own cap settles it, each name once a week. A new export of `universe.csv` is dated by its own caps. ETFs keep their fund size. Health check `caps.fresh`.
- **What changed with it:** on 17 December the 3-month returns of the sectors moved by 2.2 points on average (Electronic technology from -19.6% to -15.1%), because shares x price now uses the same day for both. The rotation history is unchanged.
- **The stock page** reads that cap (view `cap`) and moves it with the live price (`finVal`). Before: shares from the last filing x price, which gave Visa $204B (class A only) and SanDisk a P/E of 0.6 (share count from before its 8 for 1 split).
- **Forecast vol.** `vol_forecast` in `phoenix.py` and `volFc` on the page, the same sum (`tests/test_forecast.py` holds them together). Shown on the stock page and in the options screen, stored on new condors (`model.fc30`) and in `ic_hist.json`. **No rule reads it.** How it was fitted and tested is in the comment above `VOL_FC`.
- **Separate bets.** `betsN` (tests, equal risk) and `betsPf` (portfolios, by weight): n squared over the sum of all correlations. For a condor or butterfly any large move counts as bad. The moves come from `outputs/moves.json` (view `comove`), 120 sessions, written by `run_stocks`.
- **Needs after a push:** the database update for the two views, then one daily run to write the two files. Until then the page shows what it showed before.

## 2 Jan 2027 · The sectors' line of the day, and every view with a column called t
- **Cause:** `terminal_view` wrapped each query as `(...) t` and returned `jsonb_agg(t)`. A view with its own column `t` then came back as a bare list of that column. Since 29 December that hit `sector_day` (no line of the day), `sector_weeks` (Weeks tab, the Why on a sector's page) and `intra` (today's line on the order card), and on 2 January `comove` (separate bets on the Tests page). Only on the website: inside claude.ai the query runs without the wrapper, and the test pages answer with rows. The row is now called `px_row_`, and px-core refuses an answer that isn't rows.
- **A point a minute:** `universe_px` writes the twelve funds' prices of each minute to `sector_minutes` (kept 10 days) with what it has just read, so no extra requests. `sector_day` uses those and fills gaps, and days before 4 January 2027, from the 5-minute prices. `prices_intraday` is untouched: the tests read it.
