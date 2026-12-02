#!/usr/bin/env python3
"""
Phoenix Bridge — connects Phoenix Terminal (the Vercel site) to Interactive Brokers, safely.

    IBKR  <->  Client Portal Gateway (runs on this computer, you log in to it)  <->  this script  <->  Supabase  <->  terminal

What it does
  1. Answers the terminal's IBKR questions (prices, option chains, history, your positions and orders).
     The terminal writes a request into ibkr_requests; this script reads it, asks the Gateway, writes the answer.
     Only these read-only tools exist here: search_contracts, get_price_snapshot, get_option_parameters, get_option_data,
     get_price_history, get_account_positions, get_account_orders, get_account_trades, get_account_summary.
  2. Keeps the Gateway session alive and stamps a heartbeat (lane 'ibkr_bridge') so the terminal knows it is up.
  3. Orders (Phase B) — OFF. The order code runs only if ORDERS_ENABLED=1 here AND order_controls.orders_enabled
     is true in the database AND Phoenix is not frozen AND the order has its approvals (each with the admin PIN)
     AND it is a paper account while paper_only is true AND it is under the size and age limits.
     Leave ORDERS_ENABLED unset until Gabriel and Aldemar have both given a dated go.

Secrets live only in this computer's environment (bridge.env), never in the repo:
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, IBKR_GATEWAY (default https://localhost:5000), IBKR_ACCOUNT (optional)

Run:  pip install -r requirements.txt && python phoenix_bridge.py
Test without IBKR:  python phoenix_bridge.py --selftest
"""
import json, os, re, sys, time, threading, traceback
from datetime import datetime, timezone, timedelta

import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)   # the Gateway uses a self-signed certificate on localhost

SB_URL = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
SB_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
GW = (os.environ.get("IBKR_GATEWAY") or "https://localhost:5000").rstrip("/") + "/v1/api"
ACCOUNT = os.environ.get("IBKR_ACCOUNT") or ""
ORDERS_ENABLED = os.environ.get("ORDERS_ENABLED") == "1"
READ_TOOLS = {"search_contracts", "get_price_snapshot", "get_option_parameters", "get_option_data", "get_price_history",
              "get_account_positions", "get_account_orders", "get_account_trades", "get_account_summary"}
US_EXCH = {"NASDAQ", "NYSE", "ARCA", "AMEX", "BATS", "NYSE AMERICAN", "CBOE", "IEX", "PINK", "RUSSELL", "SMART", "MEMX", "PSE", "CME", "CBOT", "NYMEX", "COMEX"}

def now_iso():
    return datetime.now(timezone.utc).isoformat()

def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)

# ------------------------------------------------------------------ Supabase (service key: this computer only)
SB = requests.Session()
SB.headers.update({"apikey": SB_KEY, "Authorization": "Bearer " + SB_KEY, "Content-Type": "application/json"})

def sb(method, path, **kw):
    r = SB.request(method, f"{SB_URL}/rest/v1/{path}", timeout=20, **kw)
    if r.status_code >= 300:
        raise RuntimeError(f"Supabase {method} {path.split('?')[0]}: HTTP {r.status_code} {r.text[:200]}")
    return r.json() if r.text else None

def heartbeat(ok, note):
    try:
        sb("POST", "heartbeats?on_conflict=lane", headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
           data=json.dumps({"lane": "ibkr_bridge", "ts": now_iso(), "ok": ok, "note": note[:200]}))
    except Exception as e:
        log("heartbeat failed:", e)

# ------------------------------------------------------------------ Gateway
GWS = requests.Session(); GWS.verify = False
_last_call = [0.0]; _gw_lock = threading.Lock()

def gw(method, path, **kw):
    with _gw_lock:                                   # the Gateway allows about 10 requests a second: stay under it
        wait = 0.12 - (time.time() - _last_call[0])
        if wait > 0: time.sleep(wait)
        _last_call[0] = time.time()
    r = GWS.request(method, GW + path, timeout=25, **kw)
    if r.status_code == 401:
        raise RuntimeError("IBKR Gateway is not logged in: open https://localhost:5000 on this computer and log in")
    if r.status_code >= 300:
        raise RuntimeError(f"IBKR {path.split('?')[0]}: HTTP {r.status_code} {r.text[:200]}")
    return r.json() if r.text else None

def account_id():
    global ACCOUNT
    if not ACCOUNT:
        a = gw("GET", "/portfolio/accounts") or []
        ACCOUNT = (a[0] or {}).get("accountId") or (a[0] or {}).get("id") if a else ""
        if not ACCOUNT:
            raise RuntimeError("No IBKR account visible to the Gateway")
    return ACCOUNT

# ------------------------------------------------------------------ helpers
def num(x):
    if x is None: return None
    if isinstance(x, (int, float)): return float(x)
    s = str(x).strip().replace(",", "")
    m = re.match(r"^[CH]?(-?\d+(\.\d+)?)([KMB])?%?$", s)
    if not m: return None
    v = float(m.group(1)); mult = {"K": 1e3, "M": 1e6, "B": 1e9}.get(m.group(3) or "", 1)
    return v * mult

def cid_of(x):
    return int(str(x).split("@")[0])

_cache = {}
def cached(key, ttl, fn):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl: return hit[1]
    v = fn(); _cache[key] = (time.time(), v); return v

# ------------------------------------------------------------------ tools (answers shaped like the claude.ai IBKR connector)
def t_search_contracts(inp):
    q = str(inp.get("query") or "").strip()
    rows = gw("GET", "/iserver/secdef/search", params={"symbol": q, "name": "false"}) or []
    out = []
    for r in rows if isinstance(rows, list) else []:
        exch = str(r.get("description") or "").upper()
        out.append({"underlying_contract_id": num(r.get("conid")) and int(r["conid"]), "exchange": exch, "symbol": r.get("symbol"),
                    "description": r.get("companyName") or r.get("companyHeader"), "country_code": "US" if exch in US_EXCH else None,
                    "sections": [{"security_type": s.get("secType")} for s in (r.get("sections") or [])]})
    return {"results": out}

FIELDS = {"last": ["31"], "bid_ask": ["84", "86"], "change": ["82", "83"], "prior_close": ["7741"], "top_status": ["6509"],
          "volume": ["87"], "option_greeks": ["7308", "7309", "7310", "7311", "84", "86", "31"], "option_open_interest": ["7638"],
          "implied_vol_underlying": ["7283"], "implied_vol": ["7633"], "historical_vol": ["7087"], "open": ["7295"],
          "high": ["70"], "low": ["71"], "option_midpoint_iv": ["7633"]}
STATUS = {"R": "REALTIME", "D": "DELAYED", "Z": "FROZEN", "Y": "FROZEN_DELAYED", "N": "REJECT"}

def shape_snapshot(s, names):
    o = {}
    for n in names:
        if n == "last":
            raw = str(s.get("31") or "")
            o["last"] = {"price": num(raw), "ts": int((s.get("_updated") or 0) / 1000), "halted": raw.startswith("H"), "is_close": raw.startswith("C")}
        elif n == "bid_ask":
            o["bid-ask"] = {"bid": num(s.get("84")), "ask": num(s.get("86"))}
        elif n == "change":
            o["change"] = {"change": num(s.get("82")), "change_pct": num(s.get("83"))}
        elif n == "prior_close":
            o["prior-close"] = {"priorClose": num(s.get("7741"))}
        elif n == "top_status":
            st = str(s.get("6509") or "")[:1]
            o["top-status"] = {"status": STATUS.get(st, "DELAYED" if st else None)}
        elif n == "volume":
            o["volume"] = num(s.get("87"))
        elif n == "option_greeks":
            b, a, l = num(s.get("84")), num(s.get("86")), num(s.get("31"))
            o["option-greeks"] = {"delta": num(s.get("7308")), "gamma": num(s.get("7309")), "theta": num(s.get("7310")), "vega": num(s.get("7311")),
                                  "option_price": (b + a) / 2 if b and a else l}
        elif n == "option_open_interest":
            oi = num(s.get("7638")); o["option-open-interest"] = {"callInterest": oi, "putInterest": oi}
        elif n == "implied_vol_underlying":
            v = num(s.get("7283")); o["implied-vol-underlying"] = {"annual_iv": v / 100 if v is not None else None}
        elif n in ("implied_vol", "option_midpoint_iv"):
            v = num(s.get("7633")); o[n.replace("_", "-")] = v / 100 if v is not None else None
        elif n == "historical_vol":
            v = num(s.get("7087")); o["historical-vol"] = v / 100 if v is not None else None
        elif n in ("open", "high", "low"):
            o[n] = num(s.get(FIELDS[n][0]))
    return o

def t_get_price_snapshot(inp):
    names = inp.get("market_data_names") or ["last", "bid_ask"]
    keys = inp.get("contract_id_exs") or ([f"{inp['contract_id']}@{inp.get('exchange') or 'SMART'}"] if inp.get("contract_id") else [])
    if not keys: raise ValueError("contract_id or contract_id_exs is required")
    fields = sorted({f for n in names for f in FIELDS.get(n, [])} | {"6509"})
    conids = ",".join(str(cid_of(k)) for k in keys)
    data = []
    for attempt in range(3):                         # the first snapshot call only subscribes; ask again for the values
        data = gw("GET", "/iserver/marketdata/snapshot", params={"conids": conids, "fields": ",".join(fields)}) or []
        if all(any(f in d for f in fields if f != "6509") for d in data) and len(data) >= len(keys): break
        time.sleep(0.6)
    by = {int(d.get("conid") or d.get("conidEx") or 0): d for d in data}
    out = {k: (shape_snapshot(by[cid_of(k)], names) if cid_of(k) in by else None) for k in keys}
    return out if inp.get("contract_id_exs") else (out[keys[0]] or {})

PERIOD = {"ONE_DAY": "1d", "TWO_DAYS": "2d", "THREE_DAYS": "3d", "ONE_WEEK": "1w", "TWO_WEEKS": "2w", "ONE_MONTH": "1m",
          "THREE_MONTHS": "3m", "SIX_MONTHS": "6m", "ONE_YEAR": "1y", "TWO_YEARS": "2y", "FIVE_YEARS": "5y"}
BAR = {"THIRTY_SECS": "30secs", "ONE_MIN": "1min", "TWO_MINS": "2mins", "FIVE_MINS": "5mins", "TEN_MINS": "10mins", "FIFTEEN_MINS": "15mins",
       "THIRTY_MINS": "30mins", "ONE_HOUR": "1h", "TWO_HOURS": "2h", "FOUR_HOURS": "4h", "ONE_DAY": "1d", "ONE_WEEK": "1w", "ONE_MONTH": "1m"}
BAR_DAYS = {"1d": 1, "1w": 7, "1m": 31}

def t_get_price_history(inp):
    bar = BAR.get(inp.get("step") or "ONE_DAY", "1d")
    if inp.get("period"):
        period = PERIOD.get(inp["period"], "1m")
    else:                                             # step_count bars: ask for enough calendar time
        n = int(inp.get("step_count") or 30)
        if bar in BAR_DAYS: d = n * BAR_DAYS[bar] * 1.5 + 5; period = f"{int(d)}d" if d < 365 else f"{int(d // 365) + 1}y"
        else: period = f"{max(1, int(n / 60) + 2)}d"
    params = {"conid": int(inp["contract_id"]), "period": period, "bar": bar, "outsideRth": "true" if inp.get("outside_rth") else "false"}
    if inp.get("exchange"): params["exchange"] = inp["exchange"]
    h = gw("GET", "/iserver/marketdata/history", params=params) or {}
    rows = h.get("data") or []
    if inp.get("step_count"): rows = rows[-int(inp["step_count"]):]
    iso = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"time": [iso(r["t"]) for r in rows], "open": [r.get("o") for r in rows], "high": [r.get("h") for r in rows],
            "low": [r.get("l") for r in rows], "close": [r.get("c") for r in rows], "volume": [r.get("v") for r in rows],
            "source": "Last", "delayed": 0 if h.get("mdAvailability", "").startswith("R") else 900}

MON = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}

def third_friday(y, m):
    d = datetime(y, m, 15)
    while d.weekday() != 4: d += timedelta(days=1)
    return d.strftime("%Y%m%d")

def option_months(conid):
    def load():
        info = gw("GET", "/trsrv/secdef", params={"conids": conid}) or {}
        sym = ((info.get("secdef") or [{}])[0]).get("ticker") or ((info.get("secdef") or [{}])[0]).get("symbol")
        rows = gw("GET", "/iserver/secdef/search", params={"symbol": sym, "name": "false"}) or []
        row = next((r for r in rows if str(r.get("conid")) == str(conid)), rows[0] if rows else {})
        sec = next((s for s in (row.get("sections") or []) if s.get("secType") == "OPT"), None)
        return [m for m in (sec or {}).get("months", "").split(";") if m]
    return cached(("months", conid), 3600, load)

def strikes_for(conid, month):
    return cached(("strikes", conid, month), 3600, lambda: gw("GET", "/iserver/secdef/strikes", params={"conid": conid, "sectype": "OPT", "month": month}) or {})

def contracts_for(conid, month, strike, right):
    return cached(("info", conid, month, strike, right), 6 * 3600, lambda: gw("GET", "/iserver/secdef/info",
                  params={"conid": conid, "sectype": "OPT", "month": month, "strike": strike, "right": right}) or [])

def t_get_option_parameters(inp):
    conid = int(inp["underlying_contract_id"])
    months = option_months(conid)[:9]
    exps = []
    for m in months:
        st = strikes_for(conid, m); calls = st.get("call") or []
        if not calls: continue
        mid = calls[len(calls) // 2]
        for c in contracts_for(conid, m, mid, "C"):
            d = str(c.get("maturityDate") or ""); tc = c.get("tradingClass") or ""
            if len(d) != 8: continue
            exps.append({"id": f"{conid}|{m}|{d}|{tc}", "date": d, "regular": d == third_friday(int(d[:4]), int(d[4:6])), "trading_class": tc})
    seen, uniq = set(), []
    for e in sorted(exps, key=lambda e: (e["date"], e["trading_class"])):
        if e["id"] not in seen: seen.add(e["id"]); uniq.append(e)
    today = datetime.now().strftime("%Y%m%d")
    cur = next((e["id"] for e in uniq if e["regular"] and e["date"] >= today), uniq[0]["id"] if uniq else None)
    return {"expirations": uniq, "current_expiration": cur, "exchanges": ["SMART"], "current_exchange": "SMART"}

def t_get_option_data(inp):
    conid, month, date, tc = str(inp["expiration_id"]).split("|")
    conid = int(conid); st = strikes_for(conid, month)
    lo, hi = inp.get("min_strike"), inp.get("max_strike")
    ks = sorted(set(st.get("call") or []) | set(st.get("put") or []))
    ks = [k for k in ks if (lo is None or k >= lo) and (hi is None or k <= hi)]
    if len(ks) > 80:                                  # keep the bridge quick: 80 strikes around the middle of the range
        mid = len(ks) // 2; ks = ks[max(0, mid - 40): mid + 40]
    out = []
    for k in ks:
        row = {"strike": f"{k:g}"}
        for right, key in (("C", "call"), ("P", "put")):
            hit = next((c for c in contracts_for(conid, month, k, right) if str(c.get("maturityDate")) == date and (not tc or c.get("tradingClass") == tc)), None)
            if hit:
                row[f"{key}_contract_id"] = int(hit["conid"]); row[f"{key}_contract_id_ex"] = f"{hit['conid']}@SMART"
                row[f"{key}_description"] = hit.get("desc2") or hit.get("desc1") or ""
        if row.get("call_contract_id") or row.get("put_contract_id"): out.append(row)
    return {"contracts": out, "exchange": "SMART", "currency": "USD"}

def t_get_account_positions(inp):
    acct, rows, page = account_id(), [], 0
    while page < 10:
        p = gw("GET", f"/portfolio/{acct}/positions/{page}") or []
        rows += p; page += 1
        if len(p) < 100: break
    return {"positions": [{"symbol": r.get("ticker") or r.get("contractDesc"), "description": r.get("contractDesc"), "conid": r.get("conid"),
                           "asset_class": r.get("assetClass"), "position": r.get("position"), "avgCost": r.get("avgCost"), "avgPrice": r.get("avgPrice"),
                           "mktPrice": r.get("mktPrice"), "mktValue": r.get("mktValue"), "unrealizedPnl": r.get("unrealizedPnl"),
                           "realizedPnl": r.get("realizedPnl"), "currency": r.get("currency")} for r in rows]}

def t_get_account_orders(inp):
    o = gw("GET", "/iserver/account/orders", params={"force": "true"}) or {}
    rows = o.get("orders") or []
    if not inp.get("show_completed"):
        rows = [r for r in rows if str(r.get("status")) not in ("Filled", "Cancelled", "Inactive")]
    return {"orders": [{"order_id": r.get("orderId"), "symbol": r.get("ticker"), "side": r.get("side"), "order_type": r.get("orderType"),
                        "status": r.get("status"), "quantity": r.get("totalSize"), "filled": r.get("filledQuantity"), "price": r.get("price"),
                        "aux_price": r.get("auxPrice"), "description": r.get("orderDesc"), "time": r.get("lastExecutionTime_r")} for r in rows]}

def t_get_account_trades(inp):
    days = {"TODAY": 1, "DAYS_7": 7}.get(inp.get("period") or "TODAY", 7)
    rows = gw("GET", "/iserver/account/trades", params={"days": days}) or []
    return {"trades": [{"trade_id": r.get("execution_id"), "symbol": r.get("symbol"), "side": r.get("side"), "size": r.get("size"),
                        "price": num(r.get("price")), "commission": num(r.get("commission")), "time": r.get("trade_time")} for r in rows]}

def t_get_account_summary(inp):
    return gw("GET", f"/portfolio/{account_id()}/summary") or {}

TOOLS = {n: globals()["t_" + n] for n in READ_TOOLS}

# ------------------------------------------------------------------ request loop
def serve_once():
    rows = sb("GET", "ibkr_requests?select=id,tool,input&status=eq.pending&order=id.asc&limit=8") or []
    for r in rows:
        got = sb("PATCH", f"ibkr_requests?id=eq.{r['id']}&status=eq.pending", headers={"Prefer": "return=representation"},
                 data=json.dumps({"status": "working"}))
        if not got: continue                           # another bridge took it
        try:
            if r["tool"] not in READ_TOOLS: raise ValueError("tool not allowed")
            res = TOOLS[r["tool"]](r.get("input") or {})
            sb("PATCH", f"ibkr_requests?id=eq.{r['id']}", data=json.dumps({"status": "done", "result": res, "done_at": now_iso()}))
        except Exception as e:
            sb("PATCH", f"ibkr_requests?id=eq.{r['id']}", data=json.dumps({"status": "error", "error": str(e)[:300], "done_at": now_iso()}))
            log("request", r["id"], r["tool"], "failed:", e)
    return len(rows)

def keepalive_loop():
    while True:
        try:
            gw("POST", "/tickle")
            st = gw("GET", "/iserver/auth/status") or {}
            ok = bool(st.get("authenticated"))
            heartbeat(ok, "Gateway logged in" if ok else "Gateway reachable but not logged in: log in at https://localhost:5000")
        except Exception as e:
            heartbeat(False, str(e))
        time.sleep(20)

# ------------------------------------------------------------------ orders (Phase B) — off unless every lock is open
def order_locks(o, ctl, frozen):
    why = []
    if not ORDERS_ENABLED: why.append("ORDERS_ENABLED is not set on the bridge")
    if not ctl.get("orders_enabled"): why.append("order_controls.orders_enabled is false")
    if frozen: why.append("Phoenix is frozen")
    if len(o.get("approvals") or []) < int(ctl.get("approvals_required") or 2): why.append("not enough approvals")
    age = datetime.now(timezone.utc) - datetime.fromisoformat(str(o["created_at"]).replace("Z", "+00:00"))
    if age > timedelta(minutes=int(ctl.get("max_age_min") or 10)): why.append("request too old")
    px = o.get("limit_price") or o.get("stop_price")
    if not px or float(o["qty"]) * float(px) > float(ctl.get("max_order_usd") or 0): why.append("over the size limit")
    if not o.get("conid"): why.append("no IBKR contract id on the order")
    if ctl.get("paper_only") and not str(account_id()).startswith("DU"): why.append("paper_only is on and this is not a paper account")
    return why

def orders_once():
    ctl = (sb("GET", "order_controls?id=eq.1") or [{}])[0]
    frozen = ((sb("GET", "system_state?id=eq.1&select=mode") or [{}])[0].get("mode") == "frozen")
    for o in sb("GET", "order_requests?status=eq.approved&order=id.asc&limit=5") or []:
        why = order_locks(o, ctl, frozen)
        if why:
            if ORDERS_ENABLED:                            # say why it is held, once it would otherwise have gone
                sb("PATCH", f"order_requests?id=eq.{o['id']}&status=eq.approved", data=json.dumps({"status": "blocked", "note": "; ".join(why), "updated_at": now_iso()}))
                sb("POST", "order_log", data=json.dumps({"order_id": o["id"], "who": "bridge", "event": "blocked", "detail": {"why": why}}))
            continue
        claimed = sb("PATCH", f"order_requests?id=eq.{o['id']}&status=eq.approved", headers={"Prefer": "return=representation"},
                     data=json.dumps({"status": "sending", "updated_at": now_iso()}))
        if not claimed: continue
        body = {"orders": [{"acctId": account_id(), "conid": int(o["conid"]), "orderType": o["order_type"], "side": o["side"],
                            "quantity": float(o["qty"]), "tif": o["tif"], "cOID": f"PHX-{o['id']}",
                            **({"price": float(o["limit_price"])} if o.get("limit_price") is not None else {}),
                            **({"auxPrice": float(o["stop_price"])} if o.get("stop_price") is not None else {})}]}
        try:
            r = gw("POST", f"/iserver/account/{account_id()}/orders", json=body)
            first = (r or [{}])[0]
            if first.get("id") and first.get("message"):  # IBKR asks for a confirmation: a person decides, not the bridge
                sb("PATCH", f"order_requests?id=eq.{o['id']}", data=json.dumps({"status": "blocked", "broker": r, "note": "IBKR asked: " + " ".join(first.get("message") or []), "updated_at": now_iso()}))
                sb("POST", "order_log", data=json.dumps({"order_id": o["id"], "who": "bridge", "event": "needs_confirmation", "detail": r}))
                continue
            sb("PATCH", f"order_requests?id=eq.{o['id']}", data=json.dumps({"status": "sent", "broker_order_id": str(first.get("order_id") or ""), "broker": r, "updated_at": now_iso()}))
            sb("POST", "order_log", data=json.dumps({"order_id": o["id"], "who": "bridge", "event": "sent", "detail": r}))
            log("order", o["id"], "sent to IBKR")
        except Exception as e:
            sb("PATCH", f"order_requests?id=eq.{o['id']}", data=json.dumps({"status": "rejected", "note": str(e)[:300], "updated_at": now_iso()}))
            sb("POST", "order_log", data=json.dumps({"order_id": o["id"], "who": "bridge", "event": "error", "detail": {"error": str(e)[:300]}}))

# ------------------------------------------------------------------ main
def selftest():
    assert num("C123.45") == 123.45 and num("1.2M") == 1.2e6 and num("-0.5%") == -0.5 and num(None) is None
    s = shape_snapshot({"31": "C629.00", "84": "628.9", "86": "629.1", "82": "19.1", "83": "3.13", "7741": "609.89", "6509": "DPB", "_updated": 1795802399000},
                       ["last", "bid_ask", "change", "prior_close", "top_status"])
    assert s["last"]["price"] == 629.0 and s["last"]["is_close"] and s["bid-ask"]["ask"] == 629.1 and s["top-status"]["status"] == "DELAYED"
    assert third_friday(2026, 12) == "20261218"
    o = {"approvals": [{}, {}], "created_at": now_iso(), "qty": 1, "limit_price": 100}
    assert "ORDERS_ENABLED is not set on the bridge" in order_locks(o, {"orders_enabled": True, "approvals_required": 2, "max_order_usd": 2000, "max_age_min": 10}, False) or ORDERS_ENABLED
    print("selftest ok")

def main():
    if "--selftest" in sys.argv: return selftest()
    if not SB_URL or not SB_KEY:
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in bridge.env, never in the repo).")
    log("Phoenix Bridge starting ·", SB_URL, "· Gateway", GW, "· orders", "ENABLED" if ORDERS_ENABLED else "off")
    threading.Thread(target=keepalive_loop, daemon=True).start()
    last_orders = 0
    while True:
        try:
            busy = serve_once()
            if time.time() - last_orders > 3:
                last_orders = time.time(); orders_once()
            time.sleep(0.15 if busy else 0.5)
        except KeyboardInterrupt:
            break
        except Exception:
            log("loop error:", traceback.format_exc(limit=2)); time.sleep(3)

if __name__ == "__main__":
    main()
