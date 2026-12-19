#!/usr/bin/env python3
"""
WSP HOURLY PULL (18 Dec 2026)

Intraday bars around every trade of the WSP v1.2 authoritative backtest, to study how entries and exits would
have executed. Input: wsp_hourly_windows.csv (one row per trade: ticker, box start, signal, entry, exit dates
and prices), read from the `wsp-hourly-input` branch. For each trade it covers the box start minus 7 days to the
exit plus 3 days (at least the entry plus 14 days).

Source 1: Dukascopy 1-minute BID and ASK candles (free, no key; the same method as Phoenix_SMC_candles_dukascopy).
          Mid = (bid + ask) / 2, regular hours 09:30-16:00 New York, flat filler minutes dropped. The integer
          price scale is matched to Yahoo's raw daily close.
Source 2: Yahoo 60-minute bars, only for stocks Dukascopy lacks and only within Yahoo's 730-day limit.
Output (pushed to the `wsp-data-hourly` branch, deployments off; no backtest results):
  hourly.csv.gz   ticker, time (bar start, New York), open, high, low, close, volume, source
  m5.csv.gz       the same in 5-minute bars (Dukascopy only)
  coverage.csv    per trade: source, bars on the signal/entry day, whether the box start to exit is covered
  manifest.json   counts, failures, and a check of Dukascopy's last mid against Yahoo's daily close
"""
import argparse, json, lzma, os, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import numpy as np, pandas as pd, requests

REC = np.dtype([("t", ">u4"), ("o", ">u4"), ("c", ">u4"), ("l", ">u4"), ("h", ">u4"), ("v", ">f4")])
http = requests.Session(); http.headers["User-Agent"] = "Mozilla/5.0 (phoenix wsp research)"
NY = "America/New_York"


def log(*a):
    print("[wsp-hourly]", *a, flush=True)


# Dukascopy sometimes keeps a stock under an older ticker
ALT_CODES = {"META": ["METAUSUSD", "FBUSUSD"], "TTE": ["TTEUSUSD", "TOTUSUSD"], "BRK-B": ["BRKBUSUSD", "BRKB.USUSD"]}


def duka_codes(t):
    return ALT_CODES.get(t, [t.replace("-", "").replace(".", "") + "USUSD"])


def duka_code(t):
    return duka_codes(t)[0]


def fetch(code, day, side):
    url = f"https://datafeed.dukascopy.com/datafeed/{code}/{day.year}/{day.month - 1:02d}/{day.day:02d}/{side}_candles_min_1.bi5"
    for attempt in range(3):
        try:
            r = http.get(url, timeout=20)
            if r.status_code == 404:
                return day, side, None
            if r.status_code == 200:
                return day, side, (np.frombuffer(lzma.decompress(r.content), dtype=REC) if r.content else None)
        except Exception:
            pass
        time.sleep(1.0 * (attempt + 1))
    return day, side, "FAILED"


def windows(W):
    days = {}
    for r in W.itertuples():
        # the whole trade: box start - 7 days to exit + 3 days (at least entry + 14 days)
        end = max(pd.Timestamp(r.closed) + pd.Timedelta(days=3), pd.Timestamp(r.opened) + pd.Timedelta(days=14))
        for a, b in ((pd.Timestamp(r.box_from) - pd.Timedelta(days=7), end),):
            days.setdefault(r.ticker, set()).update(d.date() for d in pd.bdate_range(a, min(b, pd.Timestamp.today())))
    return days


def yahoo_daily(yf, t, d0, d1):
    try:
        x = yf.download(t, start=str(d0), end=str(d1 + timedelta(days=1)), interval="1d", auto_adjust=False, progress=False)
        c = x["Close"]
        c = c.iloc[:, 0] if isinstance(c, pd.DataFrame) else c
        c.index = pd.to_datetime(c.index).date
        return c.dropna()
    except Exception as e:
        log("yahoo daily failed", t, e); return pd.Series(dtype=float)


def bars(df, rule):
    """Regular-hours bars anchored at 09:30 New York."""
    df = df.set_index("time")
    g = df.groupby(df.index.date)
    out = []
    for d, x in g:
        o = x.resample(rule, origin=pd.Timestamp(f"{d} 09:30", tz=NY), label="left", closed="left").agg(
            {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}).dropna(subset=["open"])
        out.append(o)
    r = pd.concat(out) if out else pd.DataFrame()
    return r.reset_index().rename(columns={"index": "time"})


def main(argv=None):
    ap = argparse.ArgumentParser(); ap.add_argument("--windows", default="input/wsp_hourly_windows.csv")
    ap.add_argument("--out", default="out"); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--offset", type=int, default=0); ap.add_argument("--workers", type=int, default=12); ap.add_argument("--tickers", default=""); ap.add_argument("--days", default="", help="CSV of ticker,date: pull exactly these days (buy-stop test)"); ap.add_argument("--stockdir", default="", help="Folder for per-stock files (default stocks / stocks_buystop)")
    a = ap.parse_args(argv)
    import yfinance as yf
    if a.days:
        # buy-stop test: exactly the listed ticker-days, no trade windows
        X = pd.read_csv(a.days); D = {}
        for t, d in zip(X.ticker, X.date):
            D.setdefault(t, set()).add(pd.Timestamp(d).date())
        W = pd.DataFrame(columns=["id", "ticker", "box_from", "signal", "opened", "closed"])
    else:
        W = pd.read_csv(a.windows); D = windows(W)
    tickers = sorted(D)[a.offset: (a.offset + a.limit) if a.limit else None]
    if a.tickers:
        tickers = [t for t in a.tickers.split(",") if t in D]
    log(f"{len(W)} trades, {len(tickers)} stocks, {sum(len(D[t]) for t in tickers)} stock-days")
    os.makedirs(a.out, exist_ok=True)
    tag = (a.stockdir + "_" if a.stockdir else ("bs_" if a.days else "")) + f"{a.offset:03d}"
    H, M5, man, failed = [], [], {"stocks": {}}, []
    yahoo_floor = date.today() - timedelta(days=725)
    t0 = time.time()
    for n, t in enumerate(tickers, 1):
        days = sorted(D[t]); code, have = duka_code(t), False
        # probe: a stock Dukascopy lacks returns 404 for every day; a throttled answer ("FAILED") is retried, not read as missing
        for c in duka_codes(t):
            for d in days[:: max(1, len(days) // 8)][:8]:
                for _ in range(4):
                    p = fetch(c, d, "BID")[2]
                    if not isinstance(p, str):
                        break
                    time.sleep(5)
                if isinstance(p, np.ndarray) and len(p):
                    code, have = c, True
                    break
            if have:
                break
        info = {"days": len(days), "source": None, "code": code}
        if have:
            parts = {"BID": [], "ASK": []}
            with ThreadPoolExecutor(a.workers) as ex:
                for f in as_completed([ex.submit(fetch, code, d, s) for d in days for s in ("BID", "ASK")]):
                    d, s, arr = f.result()
                    if isinstance(arr, str):
                        failed.append([t, str(d), s]); continue
                    if arr is None or not len(arr):
                        continue
                    base = pd.Timestamp(d, tz="UTC")
                    parts[s].append(pd.DataFrame({"time": base + pd.to_timedelta(arr["t"].astype("int64"), unit="s"),
                                                  "o": arr["o"].astype(float), "h": arr["h"].astype(float), "l": arr["l"].astype(float),
                                                  "c": arr["c"].astype(float), "v": arr["v"].astype(float)}))
            if parts["BID"] and parts["ASK"]:
                b = pd.concat(parts["BID"]); s_ = pd.concat(parts["ASK"])
                m = b.merge(s_, on="time", suffixes=("_b", "_a"))
                df = pd.DataFrame({"time": m["time"].dt.tz_convert(NY)})
                for col, name in zip("ohlc", ["open", "high", "low", "close"]):
                    df[name] = (m[f"{col}_b"] + m[f"{col}_a"]) / 2
                df["volume"] = m["v_b"] + m["v_a"]
                mins = df.time.dt.hour * 60 + df.time.dt.minute
                df = df[(mins >= 570) & (mins < 960) & ~((df.volume == 0) & (df.high == df.low))].sort_values("time")
                # price scale: the power of 10 that best matches Yahoo's raw daily close
                yd = yahoo_daily(yf, t, days[0], days[-1])
                last = df.groupby(df.time.dt.date).close.last()
                j = last.to_frame("raw").join(yd.rename("y"), how="inner")
                if len(j):
                    p = int(np.round(np.median(np.log10(j.raw / j.y))))
                    k = 10 ** p
                    for c in ("open", "high", "low", "close"):
                        df[c] = (df[c] / k).round(4)
                    err = float(((j.raw / k) / j.y - 1).abs().median())
                    info.update(source="dukascopy", scale=k, median_close_diff=round(err, 5), rows_1m=int(len(df)),
                                sessions=int(df.time.dt.date.nunique()))
                    if err > 0.01:
                        info["warning"] = "Dukascopy close differs from Yahoo by more than 1%"
                    h = bars(df, "60min"); h["ticker"] = t; h["source"] = "dukascopy"; H.append(h)
                    m5 = bars(df, "5min"); m5["ticker"] = t; M5.append(m5)
        if info["source"] is None:
            ds = [d for d in days if d >= yahoo_floor]
            if ds:
                try:
                    x = yf.download(t, start=str(ds[0]), end=str(ds[-1] + timedelta(days=1)), interval="60m", auto_adjust=False, progress=False)
                    if len(x):
                        if isinstance(x.columns, pd.MultiIndex):
                            x.columns = x.columns.get_level_values(0)
                        h = pd.DataFrame({"time": pd.to_datetime(x.index).tz_convert(NY), "open": x.Open.values, "high": x.High.values,
                                          "low": x.Low.values, "close": x.Close.values, "volume": x.Volume.values})
                        mins = h.time.dt.hour * 60 + h.time.dt.minute
                        h = h[h.time.dt.date.isin(set(ds)) & (mins >= 570) & (mins < 960)]; h["ticker"] = t; h["source"] = "yahoo"; H.append(h)
                        info.update(source="yahoo", sessions=int(h.time.dt.date.nunique()))
                except Exception as e:
                    info["yahoo_error"] = str(e)[:120]
            if info["source"] is None:
                info["source"] = "none"
        man["stocks"][t] = info
        sd = os.path.join(a.out, a.stockdir or ("stocks_buystop" if a.days else "stocks")); os.makedirs(sd, exist_ok=True)
        for lst, suffix in ((H, "hourly"), (M5, "m5")):
            got = [x for x in lst if len(x) and x["ticker"].iloc[0] == t]
            if got:
                g = pd.concat(got).copy(); g["time"] = pd.to_datetime(g["time"]).dt.strftime("%Y-%m-%d %H:%M")
                g.to_csv(os.path.join(sd, f"{t}_{suffix}.csv.gz"), index=False, compression="gzip")
        json.dump(info, open(os.path.join(sd, f"{t}_info.json"), "w"), default=str)
        log(f"{n}/{len(tickers)} {t}: {info.get('source')} {info.get('sessions', 0)} sessions ({time.time() - t0:.0f}s)")
    hourly = pd.concat(H, ignore_index=True) if H else pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume", "ticker", "source"])
    m5 = pd.concat(M5, ignore_index=True) if M5 else pd.DataFrame()
    for df_, fn in ((hourly, f"hourly_{tag}.csv.gz"), (m5, f"m5_{tag}.csv.gz")):
        if len(df_):
            df_ = df_.copy(); df_["time"] = pd.to_datetime(df_["time"]).dt.strftime("%Y-%m-%d %H:%M")
            df_[["ticker", "time", "open", "high", "low", "close", "volume"] + (["source"] if "source" in df_ else [])].to_csv(os.path.join(a.out, fn), index=False, compression="gzip")
    # coverage per trade
    have = hourly.assign(d=pd.to_datetime(hourly.time).dt.date) if len(hourly) else None
    cov = []
    for r in W.itertuples():
        x = have[have.ticker == r.ticker] if have is not None else pd.DataFrame()
        ds = set(x.d) if len(x) else set()
        need = [d.date() for d in pd.bdate_range(r.box_from, r.closed)]
        cov.append({"id": r.id, "ticker": r.ticker, "source": man["stocks"].get(r.ticker, {}).get("source"),
                    "signal_day_bars": int((x.d == pd.Timestamp(r.signal).date()).sum()) if len(x) else 0,
                    "box_to_exit_share": round(sum(d in ds for d in need) / max(1, len(need)), 3)})
    C = pd.DataFrame(cov, columns=["id", "ticker", "source", "signal_day_bars", "box_to_exit_share"]); C[C.ticker.isin(tickers)].to_csv(os.path.join(a.out, f"coverage_{tag}.csv"), index=False)
    man.update(pulled_at=datetime.now(timezone.utc).isoformat(), trades=len(W), trades_with_signal_day=int((C.signal_day_bars > 0).sum()),
               trades_fully_covered=int((C.box_to_exit_share >= 0.95).sum()), hourly_rows=int(len(hourly)), m5_rows=int(len(m5)),
               failed_files=len(failed), failed_sample=failed[:30], seconds=int(time.time() - t0))
    json.dump(man, open(os.path.join(a.out, f"manifest_{tag}.json"), "w"), indent=1, default=str)
    json.dump({"git": {"deploymentEnabled": False}}, open(os.path.join(a.out, "vercel.json"), "w"))
    log("done", {k: man[k] for k in ("trades", "trades_with_signal_day", "trades_fully_covered", "hourly_rows", "failed_files", "seconds")})


if __name__ == "__main__":
    main()
