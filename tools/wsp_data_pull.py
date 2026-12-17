#!/usr/bin/env python3
"""
WSP BACKTEST DATA PULL (17 Dec 2026)

Collects everything the WSP backtest needs, for every US stock in universe.csv plus the benchmarks:
  1. daily bars (open, high, low, close, volume; split- and dividend-adjusted) and the raw close,
  2. shares outstanding over time, so the $1B market-cap floor is judged on each day's market cap,
     not today's,
  3. past earnings dates (rule R08 skips trades with earnings within 5 trading days).

Default window: 7 years = 6 years to test + 1 year of warm-up (the 12-month RS, the 200-day SMA and the
52-week high all need a year before the first signal).

Output goes to Supabase storage, bucket phoenix-archive, folder wsp/data/:
  bars_<n>.parquet     daily bars, in parts of ~500 tickers (the free tier caps one file at 50 MB)
  shares.parquet       ticker, date, shares
  earnings.parquet     ticker, date
  manifest.json        what was pulled, coverage, and every ticker that failed and why
and a heartbeat row (lane wsp_data), so a failed pull shows in Phoenix like any other step.

Known bias, stated rather than hidden: universe.csv lists only companies that exist today, so stocks that
were delisted between 2019 and now are missing (survivorship bias). The backtest report must say so.

Run by .github/workflows/wsp-data.yaml (Actions -> WSP backtest data -> Run workflow). No local steps.
"""
import argparse, io, json, os, sys, time
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd

BENCH = ["SPY", "QQQ", "IWM", "XLK", "XLF", "XLV", "XLE", "XLI", "XLY", "XLP", "XLU", "XLB", "XLC", "XLRE"]
BUCKET = "phoenix-archive"
PREFIX = "wsp/data"
PART = 500


def log(*a):
    print("[wsp-data]", *a, flush=True)


def ysym(t):
    return t.replace(".", "-")          # Yahoo writes BRK.B as BRK-B


def load_tickers(path, limit=0):
    u = pd.read_csv(path)
    u = u[(u.asset_type == "stock") & (u.market == "US")]
    if "ticker_status" in u.columns:
        u = u[u.ticker_status.fillna("ok") == "ok"]
    t = sorted(set(u.ticker.astype(str)))
    if limit:
        t = t[:limit]
    return t + [b for b in BENCH if b not in t]


def pull_bars(tickers, start, yf, batch=100):
    """Daily bars for every ticker. Returns (long DataFrame, {ticker: reason} for failures)."""
    frames, fails = [], {}
    for k in range(0, len(tickers), batch):
        chunk = tickers[k:k + batch]
        df = None
        for attempt in range(3):
            try:
                df = yf.download([ysym(t) for t in chunk], start=start, interval="1d", auto_adjust=False,
                                 actions=False, group_by="ticker", threads=True, progress=False)
                break
            except Exception as e:
                log("batch retry", attempt + 1, type(e).__name__, e)
                time.sleep(10 * (attempt + 1))
        if df is None or df.empty:
            for t in chunk:
                fails[t] = "download failed"
            continue
        for t in chunk:
            try:
                d = df[ysym(t)] if isinstance(df.columns, pd.MultiIndex) else df
                d = d.dropna(subset=["Close"])
                if d.empty:
                    fails[t] = "no bars"
                    continue
                f = (d["Adj Close"] / d["Close"]).where(d["Close"] > 0) if "Adj Close" in d else 1.0
                out = pd.DataFrame({
                    "ticker": t,
                    "date": pd.to_datetime(d.index).date,
                    "open": (d["Open"] * f).astype("float32"),
                    "high": (d["High"] * f).astype("float32"),
                    "low": (d["Low"] * f).astype("float32"),
                    "close": (d["Close"] * f).astype("float32"),
                    "close_raw": d["Close"].astype("float32"),       # for market cap = shares x raw close
                    "volume": d["Volume"].fillna(0).astype("int64"),
                })
                frames.append(out.dropna(subset=["close"]))
            except Exception as e:
                fails[t] = f"{type(e).__name__}"
        log(f"bars {min(k + batch, len(tickers))}/{len(tickers)}")
        time.sleep(1.0)
    bars = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
    return bars, fails


def pull_shares_and_earnings(tickers, start, yf, pause=0.25):
    """Shares outstanding over time and past earnings dates, one Yahoo call each per ticker."""
    sh, er, fails = [], [], {}
    for i, t in enumerate(tickers):
        if t in BENCH:
            continue
        tk = yf.Ticker(ysym(t))
        try:
            s = tk.get_shares_full(start=str(start))
            if s is not None and len(s):
                s = s[~s.index.duplicated(keep="last")]
                sh.append(pd.DataFrame({"ticker": t, "date": pd.to_datetime(s.index).tz_localize(None).date,
                                        "shares": s.values.astype("float64")}))
            else:
                fails[t] = "no share history"
        except Exception as e:
            fails[t] = f"shares {type(e).__name__}"
        try:
            e = tk.get_earnings_dates(limit=40)
            if e is not None and len(e):
                ds = pd.to_datetime(e.index).tz_localize(None).date
                er.append(pd.DataFrame({"ticker": t, "date": [d for d in ds if d >= start]}))
        except Exception as e2:
            fails[t] = (fails.get(t, "") + f" earnings {type(e2).__name__}").strip()
        if i % 200 == 0:
            log(f"shares/earnings {i}/{len(tickers)}")
        time.sleep(pause)
    shares = pd.concat(sh, ignore_index=True) if sh else pd.DataFrame(columns=["ticker", "date", "shares"])
    earn = pd.concat(er, ignore_index=True).drop_duplicates() if er else pd.DataFrame(columns=["ticker", "date"])
    return shares, earn, fails


def coverage(bars, shares, tickers, start):
    """How complete the pull is: tickers with bars, with a full warm-up year, and with a market cap history."""
    n_bars = bars.ticker.nunique() if len(bars) else 0
    first = bars.groupby("ticker").date.min() if len(bars) else pd.Series(dtype=object)
    full = int((first <= start + timedelta(days=10)).sum())
    n_sh = shares.ticker.nunique() if len(shares) else 0
    return {"tickers_requested": len(tickers), "with_bars": n_bars, "with_full_history": full,
            "with_share_history": n_sh, "rows": int(len(bars)),
            "first_date": str(bars.date.min()) if len(bars) else None,
            "last_date": str(bars.date.max()) if len(bars) else None}


def to_parquet_bytes(df):
    buf = io.BytesIO()
    df.to_parquet(buf, index=False, compression="zstd")
    return buf.getvalue()


def upload(name, data, ctype="application/octet-stream"):
    import requests
    url = os.environ["SUPABASE_URL"].rstrip("/"); key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    r = requests.post(f"{url}/storage/v1/object/{BUCKET}/{PREFIX}/{name}", data=data, timeout=300,
                      headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": ctype,
                               "x-upsert": "true"})
    if r.status_code >= 300:
        raise RuntimeError(f"upload {name}: HTTP {r.status_code} {r.text[:200]}")
    log(f"uploaded {name} ({len(data) / 1e6:.1f} MB)")


def heartbeat(ok, note):
    import requests
    url = (os.environ.get("SUPABASE_URL") or "").rstrip("/"); key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not url or not key:
        return
    try:
        requests.post(f"{url}/rest/v1/heartbeats", timeout=15, params={"on_conflict": "lane"},
                      headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json",
                               "Prefer": "resolution=merge-duplicates,return=minimal"},
                      json={"lane": "wsp_data", "ts": datetime.now(timezone.utc).isoformat(), "ok": bool(ok),
                            "note": str(note)[:400]})
    except Exception as e:
        log("heartbeat failed", e)


def main(argv=None, yf=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--universe", default="universe.csv")
    ap.add_argument("--years", type=int, default=7)
    ap.add_argument("--limit", type=int, default=0, help="first N tickers only (a quick test)")
    ap.add_argument("--out", default="_work/wsp_data", help="local copy of every file")
    ap.add_argument("--no-upload", action="store_true")
    a = ap.parse_args(argv)
    if yf is None:
        import yfinance as yf
    start = date.today() - timedelta(days=int(a.years * 365.25))
    tickers = load_tickers(a.universe, a.limit)
    log(f"{len(tickers)} tickers from {start}")
    t0 = time.time()
    bars, f_bars = pull_bars(tickers, start, yf)
    shares, earn, f_meta = pull_shares_and_earnings([t for t in tickers if t not in f_bars], start, yf)
    cov = coverage(bars, shares, tickers, start)
    manifest = {"pulled_at": datetime.now(timezone.utc).isoformat(), "start": str(start), "years": a.years,
                "source": "Yahoo Finance via yfinance (daily bars, shares outstanding, earnings dates)",
                "coverage": cov, "parts": [], "failed_bars": f_bars, "failed_meta": f_meta,
                "bias": "survivorship: universe.csv lists only companies that exist today; delisted names are missing",
                "seconds": int(time.time() - t0)}
    os.makedirs(a.out, exist_ok=True)
    files = {}
    names = sorted(bars.ticker.unique()) if len(bars) else []
    for i in range(0, len(names), PART):
        part = bars[bars.ticker.isin(names[i:i + PART])]
        fn = f"bars_{i // PART + 1}.parquet"
        files[fn] = to_parquet_bytes(part); manifest["parts"].append({"file": fn, "tickers": len(names[i:i + PART]),
                                                                       "rows": int(len(part))})
    files["shares.parquet"] = to_parquet_bytes(shares)
    files["earnings.parquet"] = to_parquet_bytes(earn)
    files["manifest.json"] = json.dumps(manifest, indent=1, default=str).encode()
    for fn, b in files.items():
        with open(os.path.join(a.out, fn), "wb") as f:
            f.write(b)
    ok = cov["with_bars"] >= 0.9 * cov["tickers_requested"] and cov["with_share_history"] >= 0.8 * cov["with_bars"]
    note = (f"{cov['with_bars']}/{cov['tickers_requested']} tickers with bars, {cov['with_full_history']} with the full "
            f"window, {cov['with_share_history']} with share history, {len(earn)} earnings dates, "
            f"{cov['first_date']} to {cov['last_date']}")
    log(note)
    if not a.no_upload:
        for fn, b in files.items():
            upload(fn, b, "application/json" if fn.endswith(".json") else "application/octet-stream")
        heartbeat(ok, note)
    return manifest


if __name__ == "__main__":
    m = main()
    sys.exit(0 if m["coverage"]["with_bars"] else 1)
