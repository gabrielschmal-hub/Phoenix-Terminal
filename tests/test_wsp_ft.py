"""WSP forward test: the rules on made-up prices, one evening at a time through the live path, and the read-only promise.
The same step() was held to the locked backtest's 381 recorded trades on 28 Dec 2026 (2025 and 2026: every trade). Run: pytest tests/test_wsp_ft.py"""
import json, os, re, sys
from datetime import date, datetime, timedelta, timezone
import numpy as np, pandas as pd, pytest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT)
from trading import wsp_ft as W

R = W.load_rules()
R0 = json.loads(json.dumps(R)); R0["universe"].update(top_n=5, min_dollar_volume=0, min_market_cap=0); R0["dry_run_from"] = "2026-06-01"; R0["start"] = "2026-06-01"
D_ = [d for d in pd.bdate_range("2025-01-02", "2026-07-31") if d.date().isoformat() not in ("2026-06-19", "2026-07-03")]
IDX = pd.DatetimeIndex(D_); B = IDX.get_loc(pd.Timestamp("2026-06-10"))              # the breakout day


def series(after, vol=1.5, breakout=1.012):
    """A slow climb, ten flat days, a close above them on day B, then `after`: the closes that follow, as a share of the breakout close."""
    n = len(IDX); c = 50 * 1.0015 ** np.arange(n); c[B - 10:B] = c[B - 11]; top = c[B - 11] * 1.006
    c[B] = top * breakout
    for i in range(B + 1, n):
        c[i] = c[B] * (after[i - B - 1] if i - B - 1 < len(after) else after[-1])
    o = np.r_[c[0], c[:-1]]; h = np.maximum(o, c) * 1.006; l = np.minimum(o, c) * 0.994; h[B - 10:B] = top; v = np.full(n, 1e6); v[B] = vol * 1e6
    return o, h, l, c, v


def frames(S):
    m = {k: pd.DataFrame({t: s[i] for t, s in S.items()}, index=IDX) for i, k in enumerate(("open", "high", "low", "close", "volume"))}
    spy = 400 * 1.0005 ** np.arange(len(IDX)); m["close_raw"] = m["close"].copy()
    for k in ("open", "high", "low", "close", "close_raw"):
        m[k]["SPY"] = spy; m[k]["^GSPC"] = spy * 10
    m["volume"]["SPY"] = m["volume"]["^GSPC"] = 1e7
    return m


class Fake(W.Data):
    def __init__(s, S, flip=1.0, dates=None, splits=None):
        s.m = frames(S); s.S = S; s.flip = flip; s.dates = dates if dates is not None else {t: "2027-06-01" for t in S}; s.sp = splits or {}
        s.t, s.st, s.days, s.pushed, s.now = {}, {"shares": {t: [1e9, "2026-06-01"] for t in S}}, {}, [], None
    def names(s, R, n=200): return list(s.S)
    def bars(s, names, start): return {k: v.loc[pd.Timestamp(start):pd.Timestamp(s.now)] for k, v in s.m.items()}, s.sp
    def ledger(s): return {t: {"mk": "US", "at": "stock", "sec": "S" + t, "ind": "I" + t, "nm": t + " Inc", "mc": 60, "last": 60} for t in s.S}
    def up(s): return {}, {}
    def flips(s): return {} if s.flip is None else {d.date().isoformat(): {"flip": s.flip, "net_B": 1} for d in IDX}
    def next_dates(s): return s.dates
    def earnings_now(s, tk, d): return None
    def shares_now(s, tk): return None
    def wsp_trades(s): return [json.loads(x) for x in s.t.values()]
    def wsp_state(s): return json.loads(json.dumps(s.st))
    def save(s, tr, day, dry, state):
        for t in tr: s.t[(t["ticker"], t["d_open"], t["dry"])] = json.dumps(t)
        s.days[day["d"]] = json.loads(json.dumps(day)); s.st.update(json.loads(json.dumps(state)))


def play(F, to="2026-07-31", rules=R0, skip=(), monkeypatch=None):
    for d in IDX:
        if not date(2026, 6, 1) <= d.date() <= date.fromisoformat(to) or d.date().isoformat() in skip: continue
        F.now = d.date(); W.run(rules, F, now=datetime(d.year, d.month, d.day, 21, 40, tzinfo=timezone.utc))
    return F.wsp_trades()


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    monkeypatch.setattr(W.M, "notify", lambda *a, **k: True); monkeypatch.setattr(W.time, "sleep", lambda s: None); monkeypatch.setattr(W, "SHARES", "/none")


def test_rules_file_is_v12_with_the_gamma_light():
    assert R["version"] == "1.2" and R["approved"] and R["light"]["size"] == {"POSITIVE": "full", "NEGATIVE": "none"}
    assert R["universe"]["top_n"] == 60 and R["box"]["lengths"] == [20, 15, 10, 7, 5] and R["stop"]["trail_from_r"] == 2 and R["earnings"]["no_entry_days"] == 15
    assert R["account"]["start_usd"] == 10000 and R["risk"]["pct"] == 1 and R["start"] == "2027-01-04"


def test_gamma_is_the_same_sum_as_the_mission_control_card():
    assert W.gamma_light(7430.93, 7384.26) == "POSITIVE" and W.gamma_light(7384.26, 7384.26) == "POSITIVE" and W.gamma_light(7384.25, 7384.26) == "NEGATIVE"
    assert W.gamma_light(None, 7384) is None and W.gamma_light(7400, None) is None
    assert "pos:q.p>=flip" in open(os.path.join(ROOT, "web", "index.html"), encoding="utf-8").read()


def test_buys_the_breakout_at_the_close_with_the_stop_under_the_box():
    F = Fake({"AAA": series([1.0])}); T = play(F, "2026-06-10"); assert len(T) == 1; t = T[0]; c = F.m["close"]["AAA"].iloc[B]
    assert t["d_open"] == "2026-06-10" and t["status"] == "open" and t["fill"] == pytest.approx(c * 1.0005, abs=1e-3)
    assert t["stop"] < t["entry"]["box_lo"] < t["entry"]["box_hi"] < c and t["qty"] * (t["fill"] - t["stop"]) <= 100.01 and t["qty"] * t["fill"] <= 2500.01


def test_negative_gamma_or_no_flip_buys_nothing_and_says_why():
    F = Fake({"AAA": series([1.0])}, flip=1e9); assert play(F, "2026-06-10") == []
    d = F.days["2026-06-10"]; assert d["light"] == "NEGATIVE" and d["log"]["skipped"] == [{"ticker": "AAA", "why": "SPX gamma negative"}]
    F = Fake({"AAA": series([1.0])}, flip=None); assert play(F, "2026-06-10") == [] and F.days["2026-06-10"]["light"] is None


def test_negative_gamma_leaves_an_open_trade_alone():
    F = Fake({"AAA": series([1.001])}); play(F, "2026-06-10"); F.flip = 1e9; T = play(F, "2026-06-24")
    assert T[0]["status"] == "open" and F.days["2026-06-24"]["light"] == "NEGATIVE"


def test_volume_chase_and_earnings_block():
    assert play(Fake({"AAA": series([1.0], vol=1.05)}), "2026-06-10") == [] and play(Fake({"AAA": series([1.0], vol=3.2)}), "2026-06-10") == []
    assert play(Fake({"AAA": series([1.0], breakout=1.035)}), "2026-06-10") == []
    F = Fake({"AAA": series([1.0])}, dates={"AAA": "2026-06-25"}); assert play(F, "2026-06-10") == [] and "earnings on 2026-06-25" in F.days["2026-06-10"]["log"]["skipped"][0]["why"]
    F = Fake({"AAA": series([1.0])}, dates={}); assert play(F, "2026-06-10") == [] and F.days["2026-06-10"]["log"]["skipped"][0]["why"] == "earnings date unknown"


def test_stop_gap_and_earnings_exit():
    T = play(Fake({"AAA": series([0.995, 0.93])}), "2026-06-15"); assert T[0]["exit_reason"] == "stop" and T[0]["d_close"] == "2026-06-12" and -1.1 < T[0]["r"] < -1.0
    S = series([0.995, 0.9]); S[0][B + 2] = S[3][B] * 0.9; S[1][B + 2] = S[3][B] * 0.91; T = play(Fake({"AAA": S}), "2026-06-15"); assert T[0]["exit_reason"] == "stop (gap)" and T[0]["r"] < -1.1
    F = Fake({"AAA": series([1.001])}, dates={"AAA": "2026-06-30"}); T = play(F, "2026-06-30"); o = F.m["open"]["AAA"][pd.Timestamp("2026-06-29")]
    assert T[0]["exit_reason"] == "earnings" and T[0]["d_close"] == "2026-06-29" and T[0]["exit_px"] == pytest.approx(o * 0.9995, abs=1e-3)       # the open of the session before the report


def test_trail_starts_at_two_r_and_never_falls():
    F = Fake({"AAA": series([1.01, 1.02, 1.03, 1.05, 1.08, 1.1, 1.12, 1.11, 1.10, 1.03, 0.98])}); T = play(F); t = T[0]
    assert t["stop_hist"] and all(b["to"] > b["from"] for b in t["stop_hist"]) and t["exit_reason"].startswith("trail") and t["r"] > 1
    first = t["stop_hist"][0]["d"]; hi = F.m["high"]["AAA"]; assert hi[pd.Timestamp("2026-06-11"):pd.Timestamp(first)].max() >= t["entry"]["target"] > hi[pd.Timestamp("2026-06-11"):pd.Timestamp(first) - pd.Timedelta(days=1)].max()


def test_a_missed_evening_is_played_by_the_next_one():
    S = {"AAA": series([1.001, 1.002])}; a = play(Fake(S), "2026-06-18"); F = Fake(S); b = play(F, "2026-06-18", skip=("2026-06-10", "2026-06-11")); assert a == b and "2026-06-10" in F.days
    F.now = date(2026, 6, 18); assert "skipped" in W.run(R0, F, now=datetime(2026, 6, 18, 22, 45, tzinfo=timezone.utc))


def test_before_the_close_nothing_new_is_played():
    F = Fake({"AAA": series([1.0])}); play(F, "2026-06-09"); F.now = date(2026, 6, 10)
    assert "skipped" in W.run(R0, F, now=datetime(2026, 6, 10, 18, 0, tzinfo=timezone.utc))


def test_incomplete_prices_stop_the_run_and_save_nothing():
    F = Fake({"AAA": series([1.0]), "BBB": series([1.0]), "CCC": series([1.0])}); play(F, "2026-06-09"); n = len(F.days)
    for t in ("AAA", "BBB", "CCC"): F.m["volume"].loc[pd.Timestamp("2026-06-10"), t] = 0
    F.now = date(2026, 6, 10)
    with pytest.raises(RuntimeError, match="not complete"): W.run(R0, F, now=datetime(2026, 6, 10, 21, 40, tzinfo=timezone.utc))
    assert len(F.days) == n and F.st["last"] == "2026-06-09"


def test_split_and_dividend_move_the_levels_not_the_result():
    F = Fake({"AAA": series([1.001])}); a = play(F, "2026-06-12")[0]
    for k in ("open", "high", "low", "close", "close_raw"): F.m[k]["AAA"] = F.m[k]["AAA"] / 4                             # a 4-for-1 split: Yahoo restates the past
    F.m["volume"]["AAA"] *= 4; F.sp = {"AAA": {"2026-06-15": 4.0}}; b = play(F, "2026-06-16")[0]
    assert b["qty"] == pytest.approx(a["qty"] * 4) and b["fill"] == pytest.approx(a["fill"] / 4, abs=1e-3) and b["stop"] == pytest.approx(a["stop"] / 4, abs=1e-3) and b["entry"]["paid"] == a["entry"]["paid"]
    assert F.days["2026-06-16"]["equity"] == pytest.approx(F.days["2026-06-12"]["equity"], abs=3)


def test_practice_ends_when_the_count_starts():
    r = json.loads(json.dumps(R0)); r["start"] = "2026-06-15"; F = Fake({"AAA": series([1.001])}); T = play(F, "2026-06-15", rules=r)
    assert [(t["dry"], t["status"], t["exit_reason"]) for t in T] == [(True, "cancelled", "practice ended")] and F.days["2026-06-15"]["equity"] == 10000 and F.days["2026-06-12"]["dry"] is True


def test_open_risk_cap_skips_and_two_per_sector():
    F = Fake({t: series([1.0]) for t in "ABCDE"}); F.ledger = lambda: {t: {"mk": "US", "at": "stock", "sec": "Same", "ind": "I", "nm": t, "mc": 60, "last": 60} for t in "ABCDE"}
    T = play(F, "2026-06-10"); assert len(T) == 2 and sum("sector" in s["why"] for s in F.days["2026-06-10"]["log"]["skipped"]) == 3


def test_it_cannot_place_an_order():
    src = open(os.path.join(ROOT, "trading", "wsp_ft.py")).read(); wf = open(os.path.join(ROOT, ".github", "workflows", "wsp-test.yaml")).read()
    assert not re.search(r"ib_insync|ibapi|ibkr|place_?order|create_order|alpaca|trade_book", src, re.I) and "contents: read" in wf and "git push" not in wf
    assert set(re.findall(r'self\._post\("(\w+)"', src)) == {"wsp_trades", "wsp_days", "wsp_state"}


def test_page_and_database_agree():
    core = open(os.path.join(ROOT, "web", "px-core.js")).read(); mig = open(os.path.join(ROOT, "supabase", "migrations", "20261201000300_terminal_views.sql")).read()
    own = open(os.path.join(ROOT, "supabase", "migrations", "20261228000200_wsp_test.sql")).read(); fn = open(os.path.join(ROOT, "supabase", "functions", "gh_dispatch", "index.ts")).read()
    assert "when 'wsp' then" in mig and "from wsp_trades t" in core and '"wsp-test.yaml": {}' in fn and own.count("enable row level security") == 3 and "px_is_allowed()" in own
