# Phoenix Bridge

The only piece that talks to Interactive Brokers. It runs on a computer you own that stays on (a Mac mini, an old laptop, a Raspberry Pi, a small VPS). The terminal never holds IBKR credentials, and nothing on the internet can reach this computer: the bridge only makes outgoing calls, to Supabase.

```
IBKR ⇄ Client Portal Gateway (this computer, you log in) ⇄ phoenix_bridge.py ⇄ Supabase ⇄ Phoenix Terminal
```

## Set up (about 20 minutes, once)

1. **Java.** Install Java 11 or newer (`java -version` to check).
2. **IBKR's Client Portal Gateway.** Download it from IBKR's Web API page ("Client Portal Gateway", the `clientportal.gw.zip` file), unzip it in a folder, e.g. `~/ibkr-gateway`.
3. **Start the Gateway:** `cd ~/ibkr-gateway && bin/run.sh root/conf.yaml` (Windows: `bin\run.bat root\conf.yaml`).
4. **Log in:** open `https://localhost:5000` on that computer, accept the certificate warning, and log in with your IBKR user and 2FA. The page says "Client login succeeds".
5. **The bridge:**
   ```
   mkdir -p /opt/phoenix-bridge && cp phoenix_bridge.py requirements.txt /opt/phoenix-bridge/
   cd /opt/phoenix-bridge && python3 -m pip install -r requirements.txt
   cp bridge.env.example bridge.env    # then fill in SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of the NEW project
   python3 phoenix_bridge.py --selftest
   set -a; . ./bridge.env; set +a; python3 phoenix_bridge.py
   ```
   It prints `Phoenix Bridge starting`. In the terminal the IBKR status turns green within a minute.
6. **Keep it running** (Linux / Raspberry Pi): copy `phoenix-bridge.service` to `/etc/systemd/system/`, then `sudo systemctl enable --now phoenix-bridge`. On a Mac, a Login Item that runs the same command works.

## Day to day

- The Gateway session ends from time to time (IBKR asks for a fresh login, at the latest after about 24 hours and after IBKR's nightly reset). The terminal then shows "Gateway reachable but not logged in": open `https://localhost:5000` on that computer and log in again. Tools exist that automate this login, but they need your IBKR password stored on the computer; decide that deliberately.
- If the computer is off, the terminal still works: Phoenix's data is all there, only live IBKR prices, option chains and your account are missing.

## Security

- `bridge.env` holds the new project's service-role key. It stays on this computer: never in GitHub, Drive or chat.
- The bridge answers only the nine read-only tools. Anything else is refused, in the database and here.
- Use an IBKR user with read-only permissions if you want a second wall: Account Management → Users & Access Rights lets you create one for the Gateway.

## Orders (Phase B) — off

The order code is in `phoenix_bridge.py` but does nothing unless **all** of these are true at the same time:

1. `ORDERS_ENABLED=1` in this computer's `bridge.env`
2. `order_controls.orders_enabled = true` in the database (only from Supabase's SQL editor; no button can change it)
3. Phoenix is not frozen (`system_state.mode = 'live'`)
4. the order has at least 2 approvals, each with the admin PIN, at least 30 seconds apart
5. while `paper_only` is on (the default), the account is a paper account (`DU…`)
6. the order is under `max_order_usd` and younger than `max_age_min`

If IBKR asks for a confirmation, the bridge stops and marks the order "blocked" for a person to decide. The protective stop after a fill is not placed yet: that step gets written and tested on the paper account before Phase B is switched on. Do not open these locks until Gabriel and Aldemar have both given a dated go.
