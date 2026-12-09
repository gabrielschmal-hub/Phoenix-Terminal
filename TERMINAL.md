# Phoenix Terminal — the new repo, and how it replaces Phoenix

Phoenix Terminal is a full copy of Phoenix: the same engine (`phoenix.py`, `trading/mme_ft.py`, every workflow), the same database design, and the same tests (MME, S5, options). It runs on its own GitHub repo, its own Supabase project and its own Vercel site, so it depends on nothing of Phoenix's. The one difference is the front end: the terminal replaces `phoenix_app.html`.

During the parallel run, both systems run every day, side by side. Each morning and afternoon, a comparison checks that they reach the same results. Phoenix is switched off only when the terminal has matched it for long enough, and only after a dated go from both Gabriel and Aldemar.

```
                     Phoenix (today, unchanged)                Phoenix Terminal (new)
GitHub          gabrielschmal-hub/Project-Phoenix-        gabrielschmal-hub/phoenix-terminal
Database        Supabase tinribrtctphlmfytgqo             a new Supabase project (a copy of Phoenix's data on day 1)
Front end       phoenix_app.html on Vercel                web/ (the terminal) on a new Vercel site
IBKR            —                                         the Phoenix Bridge on a computer you own (optional, read-only)
Orders          none                                      none. The code exists but is locked (see bridge/README.md)
```

## What this repo adds on top of Phoenix's files

| Path | What it is |
|---|---|
| `web/` | The terminal: `index.html`, `chart.js`, `px-core.js`, `px-books.js`, plus `px-standalone.js` (sign-in, data, bridge) and `config.js` (which database to read). This is all Vercel serves. |
| `vercel.json` | Serves `web/` only (outputs, CSVs and the book are never published). It also copies `research/` and `wire/` in for the report links, and sets strict security headers. |
| `supabase/migrations/` | The terminal's tables and functions. `terminal_view` runs the terminal's views inside the database for signed-in people only, and is generated from `web/px-core.js`. Also the bridge queue, private saved portfolios, locked order tables and the parity log. |
| `supabase/setup/cron_and_repoint.sql` | Run once after the copy. It points the copied functions and schedules at the new project. |
| `supabase/functions/gh_dispatch/` | Starts workflows in whichever repo the `GH_REPO` secret names. |
| `trading/mme_ft.py`, `tests/test_mme_ft.py` | Same as Phoenix, except notifications now open the terminal's MME test (`/#tests`). |
| `bridge/` | The Phoenix Bridge: IBKR ⇄ Client Portal Gateway ⇄ Supabase ⇄ terminal. |
| `tools/gen_views_sql.js` | Rebuilds `terminal_view` after a view changes in `px-core.js`. |
| `tools/parity_check.py` | The daily comparison with Phoenix. |
| `.github/workflows/clone-phoenix-db.yaml` | Copies Phoenix's database into the new project, once. |
| `.github/workflows/parity.yaml` | Compares the two systems each weekday. |
| `.github/workflows/terminal-db.yaml` | Applies `supabase/migrations/` whenever they change. |
| `.github/workflows/terminal-checks.yaml` | Checks that the scripts parse, the views are in sync, no secret is in `web/`, and the bridge self-test passes. |

## Step by step

Each step can be undone. Nothing in steps 1–9 changes Phoenix: it is only read.

### 1. Create the empty repo (2 min, iPad is fine)
GitHub → **+** → **New repository** → name `phoenix-terminal` → **Private** → no README → **Create**.

### 2. Fill it (Claude does this, or you upload)
- **Easiest:** tell Claude "push it". Claude copies Phoenix's current files (engine, data, outputs, research, wire) into the new repo, adds this overlay on top as one commit, and pushes to `main`.
- **By hand:** copy every file of Project-Phoenix- into the new repo, then upload this overlay's files over them.

### 3. Stop its schedules for now
New repo → **Settings → Actions → General → Disable actions**. This stops the copied schedules from running before the database exists. You turn Actions back on in step 7.

### 4. Create the new Supabase project (5 min)
Supabase → **New project**, in the same organisation and region as Phoenix. Name it `phoenix-terminal` and choose a strong database password. Then copy these into a note (keep it private):
- **Project reference:** the `xxxx` in `https://xxxx.supabase.co`.
- **Publishable key:** Settings → API Keys, the `sb_publishable_…` value.
- **Service-role key:** the legacy `service_role` JWT, which starts with `eyJ`. It's under Settings → API Keys → Legacy API keys.
- **Connection string:** the **Session pooler** URI, from Connect → Session pooler, with your password filled in.
- **Phoenix's connection string:** the same Session pooler URI, from Phoenix's own project.

### 5. Add the repo secrets
New repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://<new ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the new service_role key |
| `SUPABASE_PROJECT_REF` | the new reference |
| `SUPABASE_ACCESS_TOKEN` | your Supabase personal access token (the same kind Phoenix uses) |
| `FINNHUB_API_KEY`, `FRED_API_KEY` | the same values Phoenix uses |
| `NEW_DB_URL`, `NEW_PROJECT_REF`, `NEW_FN_JWT` | the new connection string, the new reference, the new service_role key |
| `OLD_DB_URL` | Phoenix's connection string. **Temporary:** delete it after step 6. |
| `OLD_SUPABASE_URL`, `OLD_SUPABASE_SERVICE_ROLE_KEY` | Phoenix's URL and service key, for copying the stored files in step 6 and for the daily comparison. Delete them when Phoenix is retired. |

Leave `NTFY_TOPIC` and `MME_EMAIL` out during the parallel run: otherwise every alert reaches you twice. The terminal's own web push works without them.

### 6. Copy Phoenix's database (10–20 min, automatic)
Turn Actions back on: Settings → Actions → **Allow all actions**. From now on the copied engine runs on its own schedule, against the new database, so its first runs may fail until the copy is done. Then go to Actions → **One-time · copy Phoenix's database into Phoenix Terminal** → **Run workflow** → type `COPY`.

The workflow:
- refuses to run if the new project is Phoenix's
- copies the tables, functions and rules, then the data, with notifications switched off during the copy
- adds the terminal's tables and `terminal_view`
- copies Phoenix's scheduled jobs as they are today (MME-X and the 5-minute fast lane included), pointed at the new project, plus the terminal's own jobs
- creates the private storage buckets `street` and `phoenix-archive`, with the same read rule as Phoenix, and copies their files (about 160)
- prints a row count for both databases side by side

Check that the counts match, then **delete the `OLD_DB_URL` secret**.

### 7. Functions, scheduler and Actions
1. **Function secrets:** Supabase (new project) → **Edge Functions → Secrets** → add these three:
   - `GH_REPO` = `gabrielschmal-hub/Phoenix-Terminal`
   - `GH_DISPATCH_TOKEN` = a fine-grained GitHub token for **phoenix-terminal** with *Actions: Read and write*
   - `FINNHUB_API_KEY`
2. **Deploy the functions:** Actions → **Phoenix Supabase Deploy** → Run workflow.
3. **Shift the morning run:** in the new project's SQL editor, run `select cron.alter_job((select jobid from cron.job where jobname='phoenix-sched-daily'), schedule := '20 5 * * 1-5');`. Phoenix and the terminal then don't download prices from Yahoo in the same minute.

### 8. The website (Vercel, 5 min)
1. **Point the terminal at the new database:** edit `web/config.js` in the repo and set `supaUrl` to `https://<new ref>.supabase.co` and `supaKey` to the new **publishable** key. Commit. The publishable key is meant to be public; never put the service key there.
2. **Create the Vercel project:** Vercel → **Add New → Project** → import `phoenix-terminal` → Framework: **Other** → Deploy. `vercel.json` does the rest.
3. **Tell Supabase the site's address:** Supabase (new) → **Authentication → URL Configuration** → set **Site URL** to the Vercel address, and add it under **Redirect URLs**.
4. **Sign in:** open the site and sign in with "E-mail me a sign-in code". The same people as in Phoenix's `allowed_users` can sign in; anyone else sees nothing.
5. **iPhone and iPad:** in Safari use **Share → Add to Home Screen**, then open the terminal from the icon and tap **More → Notifications on this device**. A test notification arrives.

### 9. The Phoenix Bridge for live IBKR (optional, 20 min)
Follow `bridge/README.md`: it runs on a computer you own that stays on. Without it, the terminal still has all of Phoenix. With it, you also get live prices, option chains and your own IBKR account, read-only.

### 10. Parallel run: 2–3 weeks
- **The comparison:** every weekday the **Parity with Phoenix** workflow compares the two systems:
  - MME orders and trades
  - options test trades
  - the screener's signals and top 20
  - regime and day score
  - whether each daily snapshot was written

  The result is on the run page and in the terminal's **Checks** panel.
- **When they differ:** small differences in live prices can push a borderline name to the other side of a rule, because each project fetches its own quotes a few minutes apart. Note every difference in the parity log with its reason.
- **Ready to switch when:**
  - 10 trading days in a row are all green, or every difference is explained
  - the MME and options trades are identical
  - notifications arrive on your phones
  - the morning run finishes on time every day

### 11. Switch (needs both owners' dated go)
1. **Stop Phoenix's schedules:** in Phoenix's SQL editor, run `select cron.unschedule(jobname) from cron.job where jobname like 'phoenix-%';`. Then, in the Project-Phoenix- repo, disable its Actions.
2. **Turn on the alerts you want** in phoenix-terminal: `NTFY_TOPIC` and `MME_EMAIL`, if you still use them.
3. **Remove the comparison:** delete the parity workflow and the `OLD_*` secrets.
4. **Keep Phoenix read-only for a month,** then archive the Project-Phoenix- repo and pause its Supabase project.

### Orders, later
The terminal's Send button stays locked (`ORDER_SENDING_ENABLED = false`). The database and bridge parts for orders exist, with six locks closed (see `bridge/README.md`). Opening them is a separate decision: paper account first, two PIN approvals per order, and a dated go from both owners.

## Day-to-day maintenance

- **Changing a view:** edit `web/px-core.js`, then run `node tools/gen_views_sql.js` and commit both files. **Terminal database update** applies the new view, and **Terminal checks** fails if you forget.
- **Changing the engine:** the same as in Phoenix. Edit, commit, and the workflows pick it up.
- **Keys:** the service keys live only in GitHub secrets, Supabase function secrets and the bridge computer's `bridge.env`. Never in the repo, Drive or chat.
