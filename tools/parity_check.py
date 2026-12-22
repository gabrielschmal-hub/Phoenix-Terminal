#!/usr/bin/env python3
"""
Parity check: does Phoenix Terminal's engine reach the same results as Phoenix?

Both run the same code on their own database during the parallel test. Each day this compares what matters:
  MME test orders and trades, options forward-test trades, the screener's signals, the brief's headline numbers,
  and whether each daily snapshot was written. It writes one row per check into the NEW database (parity_log)
  and a summary to the GitHub run page. It only reads Phoenix.

Env: OLD_SUPABASE_URL, OLD_SUPABASE_SERVICE_ROLE_KEY (read only here), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (the new project)
"""
import json, os, sys
from datetime import date, datetime, timedelta, timezone
import requests

def client(url, key):
    s = requests.Session(); s.headers.update({"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"})
    base = url.rstrip("/") + "/rest/v1/"
    def get(path):
        r = s.get(base + path, timeout=60)
        if r.status_code >= 300: raise RuntimeError(f"{path.split('?')[0]}: HTTP {r.status_code} {r.text[:160]}")
        return r.json()
    def post(path, body):
        r = s.post(base + path, data=json.dumps(body, default=str), headers={"Prefer": "return=minimal"}, timeout=60)
        if r.status_code >= 300: raise RuntimeError(f"{path}: HTTP {r.status_code} {r.text[:160]}")
    return get, post

OLD_GET, _ = client(os.environ["OLD_SUPABASE_URL"], os.environ["OLD_SUPABASE_SERVICE_ROLE_KEY"])
NEW_GET, NEW_POST = client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
# 22 Dec 2026: Phoenix's own Supabase project is paused. Then there is nothing to compare, which is not a disagreement.
try:
    OLD_GET("snapshots?select=name&limit=1")
except requests.exceptions.ConnectionError:
    print("Phoenix's database is paused or unreachable: no parity run today"); sys.exit(0)
except Exception:
    pass
DAY = (os.environ.get("PARITY_DAY") or "").strip() or (datetime.now(timezone.utc) - timedelta(hours=6)).date().isoformat()
SINCE = os.environ.get("PARITY_SINCE") or (date.fromisoformat(DAY) - timedelta(days=7)).isoformat()

def rnd(x, n=2):
    try: return round(float(x), n)
    except (TypeError, ValueError): return x

def keyset(rows, fn):
    return {json.dumps(fn(r), sort_keys=True, default=str) for r in rows}

results = []
def check(name, old, new, detail=None):
    same = old == new
    diff = {"only_phoenix": sorted(old - new)[:20], "only_terminal": sorted(new - old)[:20]} if isinstance(old, set) else {"phoenix": old, "terminal": new}
    results.append({"d": DAY, "check": name, "ok": same, "detail": None if same else {**diff, **(detail or {})}})

def safe(name, fn):
    try: fn()
    except Exception as e: results.append({"d": DAY, "check": name, "ok": False, "detail": {"error": str(e)[:300]}})

def mme():
    q = f"mme_ft_trades?select=arm,acct,ticker,d_open,status,entry,fill,stop,qty,d_close,exit_reason&d_open=gte.{SINCE}"
    f = lambda r: [r["arm"], r["acct"], r["ticker"], r["d_open"], r["status"], rnd((r.get("entry") or {}).get("limit")), rnd(r.get("stop")), rnd(r.get("fill")), rnd(r.get("qty"), 3), r.get("d_close"), r.get("exit_reason")]
    check("MME test trades since " + SINCE, keyset(OLD_GET(q), f), keyset(NEW_GET(q), f))

def mme_day():
    q = f"mme_ft_days?select=kind,data&d=eq.{DAY}"
    f = lambda r: [r["kind"], sorted(((r.get("data") or {}).get("orders") or (r.get("data") or {}).get("candidates") or []), key=lambda x: json.dumps(x, sort_keys=True, default=str)) if isinstance(r.get("data"), dict) else r.get("data")]
    check("MME decision and checks on " + DAY, keyset(OLD_GET(q), f), keyset(NEW_GET(q), f))

def options():
    q = f"ic_forward?select=opened,ticker,expiry,role,structure,legs,credit,status,closed&opened=gte.{SINCE}"
    f = lambda r: [r["opened"], r["ticker"], r["expiry"], r["role"], r.get("structure"), r["legs"], rnd(r["credit"]), r["status"], r.get("closed")]
    check("Options forward-test trades since " + SINCE, keyset(OLD_GET(q), f), keyset(NEW_GET(q), f))

def signals():
    q = f"signal_log?select=ticker,is_new,trigger,rank&date=eq.{DAY}"
    f = lambda r: [r["ticker"], r["is_new"], rnd(r.get("trigger")), r.get("rank")]
    check("Screener signals on " + DAY, keyset(OLD_GET(q), f), keyset(NEW_GET(q), f))

SNAPS = ["stocks.json", "mme_map.json", "macro.json", "dayscore.json", "auto_brief.json", "ic_screen.json", "sector_perf.json", "wire.json"]
def snapshots():
    def latest(get, n):
        r = get(f"snapshots?select=created_at,payload&name=eq.{n}&order=created_at.desc&limit=1")
        return r[0] if r else None
    for n in SNAPS:
        o, w = latest(OLD_GET, n), latest(NEW_GET, n)
        od = o and o["created_at"][:10]; nd = w and w["created_at"][:10]
        both = bool(od and od >= DAY) and bool(nd and nd >= DAY)
        check(f"{n} written by both on {DAY}", True, both, {"phoenix_at": o and o["created_at"], "terminal_at": w and w["created_at"]})
        if n == "macro.json" and o and w:
            check("Regime", (o["payload"] or {}).get("regime"), (w["payload"] or {}).get("regime"))
        if n == "dayscore.json" and o and w:
            check("Day score", rnd((o["payload"] or {}).get("score"), 1), rnd((w["payload"] or {}).get("score"), 1))
        if n == "stocks.json" and o and w:
            top = lambda p: [x.get("ticker") for x in (p or {}).get("trade_ranked", [])[:20]]
            check("Screener top 20", top(o["payload"]), top(w["payload"]))

for name, fn in [("MME trades", mme), ("MME day", mme_day), ("Options", options), ("Signals", signals), ("Snapshots", snapshots)]:
    safe(name, fn)

bad = [r for r in results if not r["ok"]]
lines = [f"## Parity {DAY}: {len(results) - len(bad)} of {len(results)} checks agree"]
for r in results:
    lines.append(("- ✅ " if r["ok"] else "- ❌ ") + r["check"] + ("" if r["ok"] else " · " + json.dumps(r["detail"], default=str)[:600]))
print("\n".join(lines))
if os.environ.get("GITHUB_STEP_SUMMARY"):
    open(os.environ["GITHUB_STEP_SUMMARY"], "a").write("\n".join(lines) + "\n")
try:
    NEW_POST("parity_log", results)
except Exception as e:
    print("could not save parity_log:", e)
sys.exit(0)
