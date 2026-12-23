"""Yahoo outside US hours (23 Dec 2026): placeholder vols are rebuilt from last trades, a price of an older session is
refused, and a daily history that is a session late gets that session from the hourly bars.
Run: python -m pytest tests/test_yahoo_late.py -q"""
import math, os, sys, types
from datetime import date, datetime, timedelta, timezone

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import phoenix as P


def bs(S, K, T, v, cp):
    N = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
    d1 = (math.log(S / K) + 0.5 * v * v * T) / (v * math.sqrt(T)); d2 = d1 - v * math.sqrt(T)
    return S * N(d1) - K * N(d2) if cp == "C" else K * N(-d2) - S * N(-d1)


CLOSE = datetime(2026, 12, 22, 21, 0, 1, tzinfo=timezone.utc)


def fake_chain(price_time=CLOSE, spot=208.36, vol=0.8):
    class T:
        options = ["2026-12-31", "2027-01-15"]
        def __init__(self, t): pass
        def option_chain(self, e):
            t = (datetime.strptime(e, "%Y-%m-%d").replace(hour=21, tzinfo=timezone.utc) - CLOSE).total_seconds() / 86400 / 365
            def side(cp):
                rows = []
                for i, K in enumerate(range(150, 270, 5)):
                    old = i % 7 == 0                                     # some contracts last traded days ago, at another price
                    rows.append({"strike": K, "openInterest": 500, "impliedVolatility": [0.03126, 0.0625, 0.125, 0.25, 1e-5][i % 5], "bid": 0, "ask": 0,
                                 "lastPrice": round(bs(spot * (1.15 if old else 1), K, t, vol, cp), 2),
                                 "lastTradeDate": pd.Timestamp(CLOSE - timedelta(days=6 if old else 0, hours=1))})
                return pd.DataFrame(rows)
            return types.SimpleNamespace(calls=side("C"), puts=side("P"),
                                         underlying={"regularMarketPrice": spot, "regularMarketTime": int(price_time.timestamp())})
    return types.SimpleNamespace(Ticker=T)


def test_placeholder_vols_are_rebuilt(monkeypatch):
    monkeypatch.setitem(sys.modules, "yfinance", fake_chain()); monkeypatch.setattr("time.sleep", lambda s: None)
    monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-22")
    spot, rows = P._yahoo_chain_fetch("ALAB", date(2026, 12, 23))
    assert spot == 208.36 and len(rows) == 96
    ivs = [r[4] for r in rows if abs(r[2] / spot - 1) < 0.15]
    assert min(ivs) > 0.74 and max(ivs) < 0.86                # the true 80%, not Yahoo's 3-25%
    m = P._mme_compute_from_chains({"close_of": "2026-12-23", "names": {"ALAB": {"spot": spot, "rows": rows}}})["ALAB"]
    assert 9.5 < m["em"] < 11.5                               # was 1.77 on 23 Dec


def test_old_price_is_refused(monkeypatch):
    monkeypatch.setitem(sys.modules, "yfinance", fake_chain(CLOSE - timedelta(days=1))); monkeypatch.setattr("time.sleep", lambda s: None)
    monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-22")
    try:
        P._yahoo_chain_fetch("ALAB", date(2026, 12, 23)); assert False, "a price of 21 Dec was accepted on 23 Dec"
    except RuntimeError as e:
        assert "2026-12-21" in str(e)


def hourly(syms, **kw):
    assert kw["interval"] == "60m"
    idx = pd.DatetimeIndex([pd.Timestamp(f"2026-12-{d} {h}:30", tz="America/New_York") for d in (21, 22) for h in range(9, 16)]).tz_convert("UTC")
    cols = {}
    for s in syms:
        if s == "GONE": continue
        base = 200.0 if s == "NVDA" else 50.0
        px = [base + i for i in range(14)]
        for f, off in (("Open", 0), ("High", 1), ("Low", -1), ("Close", .5)): cols[(s, f)] = [x + off for x in px]
        cols[(s, "Volume")] = [100] * 14
    return pd.DataFrame(cols, index=idx)


def test_late_session_is_filled(monkeypatch):
    monkeypatch.setitem(sys.modules, "yfinance", types.SimpleNamespace(download=hourly))
    monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-22"); monkeypatch.setattr(P, "_OFFICIAL_CLOSE", {})
    old = lambda d, c: [(d, c, c, c, c, 1.0)]
    bars = {"NVDA": old("2026-12-21", 205.0), "F": old("2026-12-22", 10.0), "SAP.DE": old("2026-12-21", 100.0),
            "GONE": old("2026-12-21", 5.0), "DEAD": old("2026-08-04", 50.0), "SPLIT": old("2026-12-21", 500.0)}
    late, n = P.fill_last_session(bars)
    assert (late, n) == (3, 1)                                # NVDA, GONE and SPLIT are behind; only NVDA can be filled safely
    assert bars["NVDA"][-1] == ("2026-12-22", 207.0, 214.0, 206.0, 213.5, 700.0)
    assert P._OFFICIAL_CLOSE == {"NVDA": ("2026-12-22", 213.5)}
    assert all(len(bars[t]) == 1 for t in ("F", "SAP.DE", "GONE", "DEAD", "SPLIT"))


def test_index_gets_the_hourly_close(monkeypatch):
    def dl(sym, **kw):
        if kw.get("interval") == "60m": return hourly(["^GSPC"], **kw)
        return pd.DataFrame()
    monkeypatch.setitem(sys.modules, "yfinance", types.SimpleNamespace(download=dl)); monkeypatch.setattr("time.sleep", lambda s: None)
    monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-22")
    out = P._yf_fill_last("^GSPC", [{"date": "2026-12-21", "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}])
    assert [b["date"] for b in out] == ["2026-12-21", "2026-12-22"] and out[-1]["c"] == 63.5


def test_stop_stays_below_the_entry():
    """A run during the session: the option chain's price is far above the last close, so the wall can sit above the entry."""
    def stop(entry, stop, wall, spot):
        row = {"t": "X", "entry": entry, "stop": stop, "score": 60}
        return P._tactical_flags(row, {"state": "ok"}, {}, {"X": {"support": wall, "spot": spot, "em": 1}}, {})["stop"]
    assert stop(48.58, 44.92, 50.0, 50.6) == 44.92            # BIP, 23 Dec 2026: was raised to 49.5, above the entry
    assert stop(47.83, 44.08, 45.0, 47.83) == 44.55           # the wall is below the entry: raised as before
