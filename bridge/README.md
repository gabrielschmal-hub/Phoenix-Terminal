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
- The bridge answers only the nine read-only tools, and can only call IBKR's read-only endpoints (see below). Anything else is refused, in the database and here.
- Use an IBKR user with read-only permissions if you want a second wall: Account Management → Users & Access Rights lets you create one for the Gateway.

## Orders — not possible in this build

This is the **read-only** bridge. It was cut down on 17 Dec 2026 so that connecting IBKR gives the terminal data only:

- **No order code.** The functions that sent orders (`orders_once`, `order_locks`) are deleted, not switched off. There is no `ORDERS_ENABLED` setting any more; if one is set in `bridge.env` it is ignored and the bridge says so at start-up.
- **A wall in front of IBKR.** Every call to the Gateway goes through `gw()`, which only allows the read-only endpoints it lists: prices, history, contract and option-chain look-ups, positions, account summary, and the *lists* of your open orders and recent trades. Anything else (place, preview, confirm, modify or cancel an order) is refused on this computer before it reaches IBKR. `--selftest` checks this.
- **Nothing reads the order queue.** The bridge no longer looks at `order_requests` in the database, so an approved request there goes nowhere.

**Recommended second wall:** log the Gateway in with an IBKR user that has no trading rights. In Client Portal, Settings → Users & Access Rights, add a user for the bridge and leave its trading permissions off. Then even a faulty bridge could not trade.

Placing orders would need a different, separately reviewed bridge file, and Gabriel's and Aldemar's dated go.
