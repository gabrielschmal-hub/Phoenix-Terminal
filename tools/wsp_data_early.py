#!/usr/bin/env python3
"""
WSP EARLY DATA PULL (18 Dec 2026)

Daily bars and earnings dates for 2014-06 to 2021-01, so the frozen WSP v1.2 rules can be run blind on
2016-2020 (2015 is warm-up for the 200-day average and the 12-month RS). Same universe and same bar format as
tools/wsp_data_pull.py. Share counts are not pulled: the backtest ranks market cap with each company's latest
share count, which is already in the main pull.

Output: gzip CSV files in --out (bars_<n>.csv.gz, earnings.csv.gz, manifest.json, vercel.json with deployments
off). The workflow pushes them to the `wsp-data-early` branch. Backtest results are never written here.
Known bias: universe.csv lists only companies that exist today, so large caps delisted since 2016 are missing.
"""
import argparse, json, os, sys, time
from datetime import date, datetime, timezone

import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
from wsp_data_pull import BENCH, load_tickers, log, ysym   # noqa: E402

PART = 500


def pull_bars(tickers, start, end, yf, batch=100):
    frames, fails = [], {}
    for k in range(0, len(tickers), batch):
        chunk = tickers[k:k + batch]
        df = None
        for attempt in range(3):
            try:
                df = yf.download([ysym(t) for t in chunk], start=start, end=end, interval="1d", auto_adjust=False,
                                 actions=False, group_by="ticker", threads=True, progress=False)
                break
            except Exception as e:
                log("batch retry", attempt + 1, type(e).__name__, e)
                time.sleep(10 * (attempt + 1))
        if df is None or df.empty:
            fails.update({t: "download failed" for t in chunk})
            continue
        for t in chunk:
            try:
                d = df[ysym(t)] if isinstance(df.columns, pd.MultiIndex) else df
                d = d.dropna(subset=["Close"])
                if d.empty:
                    fails[t] = "no bars"
                    continue
                f = (d["Adj Close"] / d["Close"]).where(d["Close"] > 0) if "Adj Close" in d else 1.0
                frames.append(pd.DataFrame({
                    "ticker": t, "date": pd.to_datetime(d.index).date,
                    "open": (d["Open"] * f).round(4), "high": (d["High"] * f).round(4), "low": (d["Low"] * f).round(4),
                    "close": (d["Close"] * f).round(4), "close_raw": d["Close"].round(4),
                    "volume": d["Volume"].fillna(0).astype("int64")}).dropna(subset=["close"]))
            except Exception as e:
                fails[t] = type(e).__name__
        log(f"bars {min(k + batch, len(tickers))}/{len(tickers)}")
        time.sleep(1.0 if batch >= 100 else 3.0)
    return (pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()), fails


def pull_earnings(tickers, start, end, yf, pause=0.25):
    er, fails = [], {}
    for i, t in enumerate(tickers):
        if t in BENCH:
            continue
        try:
            e = yf.Ticker(ysym(t)).get_earnings_dates(limit=100)
            if e is not None and len(e):
                ds = [d for d in pd.to_datetime(e.index).tz_localize(None).date if start <= d <= end]
                if ds:
                    er.append(pd.DataFrame({"ticker": t, "date": ds}))
                else:
                    fails[t] = "no earnings dates in the window"
        except Exception as e2:
            fails[t] = f"earnings {type(e2).__name__}"
        if i % 200 == 0:
            log(f"earnings {i}/{len(tickers)}")
        time.sleep(pause)
    return (pd.concat(er, ignore_index=True).drop_duplicates() if er else pd.DataFrame(columns=["ticker", "date"])), fails


def main(argv=None, yf=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--universe", default="universe.csv")
    ap.add_argument("--start", default="2014-06-01")
    ap.add_argument("--end", default="2021-01-10")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--out", default="out")
    a = ap.parse_args(argv)
    if yf is None:
        import yfinance as yf
    start, end = date.fromisoformat(a.start), date.fromisoformat(a.end)
    tickers = load_tickers(a.universe, a.limit)
    log(f"{len(tickers)} tickers, {start} to {end}")
    t0 = time.time()
    bars, fb = pull_bars(tickers, start, end, yf)
    # 18 Dec 2026: Yahoo rate-limits big batches (XOM, PG, V came back empty on the first run). Retry every
    # failure in small batches with pauses; a ticker that still has no bars after three rounds did not trade then.
    for rnd in range(1, 4):
        retry = sorted(fb)
        if not retry:
            break
        log(f"retry round {rnd}: {len(retry)} tickers")
        time.sleep(60 * rnd)
        more, fb = pull_bars(retry, start, end, yf, batch=20)
        if len(more):
            bars = pd.concat([bars, more], ignore_index=True)
    earn, fe = pull_earnings([t for t in tickers if t not in fb], start, end, yf)
    os.makedirs(a.out, exist_ok=True)
    parts, names = [], sorted(bars.ticker.unique()) if len(bars) else []
    for n, k in enumerate(range(0, len(names), PART), 1):
        f = f"bars_{n}.csv.gz"
        bars[bars.ticker.isin(names[k:k + PART])].to_csv(os.path.join(a.out, f), index=False, compression="gzip")
        parts.append({"file": f, "tickers": len(names[k:k + PART])})
    earn.to_csv(os.path.join(a.out, "earnings.csv.gz"), index=False, compression="gzip")
    man = {"pulled_at": datetime.now(timezone.utc).isoformat(), "start": a.start, "end": a.end,
           "source": "Yahoo Finance via yfinance (daily bars, earnings dates)", "csv_parts": parts,
           "coverage": {"tickers_requested": len(tickers), "with_bars": len(names), "rows": int(len(bars)),
                        "with_earnings": int(earn.ticker.nunique()) if len(earn) else 0,
                        "first_date": str(bars.date.min()) if len(bars) else None, "last_date": str(bars.date.max()) if len(bars) else None},
           "failed_bars": fb, "failed_earnings": fe, "seconds": int(time.time() - t0),
           "bias": "survivorship: universe.csv lists only companies that exist today; delisted names are missing"}
    json.dump(man, open(os.path.join(a.out, "manifest.json"), "w"), indent=1)
    json.dump({"git": {"deploymentEnabled": False}}, open(os.path.join(a.out, "vercel.json"), "w"))
    log("done", json.dumps(man["coverage"]))
    if len(names) < 0.5 * len(tickers):
        sys.exit("fewer than half the tickers have bars")


if __name__ == "__main__":
    main()
