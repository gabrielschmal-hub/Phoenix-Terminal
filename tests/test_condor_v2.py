"""Condor V2 (29 Dec 2026): the Juri-style rule set on paper beside V1. V1 is frozen: these tests pin what it is.
Run: python -m pytest tests/test_condor_v2.py -q"""
import json, os, sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import phoenix as P
from test_option_data import bs

TODAY = date(2026, 12, 30)


def closes(vol=0.12, n=800, S=100.0, trend=0.0):
    """A made-up history that ends on S: the same quiet or wild steps up and down."""
    import math, random
    r = random.Random(7); x = [0.0]
    for _ in range(n - 1):
        x.append(x[-1] * 0.98 + trend + r.gauss(0, vol / math.sqrt(252)))                       # pulled back to its middle, so it has no drift of its own
    return [S * math.exp(v - x[-1]) for v in x]


def chain(S=100.0, vol=0.3, oi=2000, half=0.02, exps=("2027-02-19",)):
    rows = []
    for e in exps:
        T = (date.fromisoformat(e) - TODAY).days / 365
        for i in range(-30, 31):
            for cp in "CP":
                p = bs(S, S + i, T, vol, cp); rows.append([e, cp, float(S + i), oi, vol, 0.01, round(max(p - half, 0), 2), round(p + half, 2)])
    return rows


def test_v1_is_frozen_and_v2_differs_only_where_it_says():
    a, b = P.CONDOR_V1, P.CONDOR_V2
    assert (a["iv_max"], a["dte"], a["exit_dte"], a["tp_frac"], a["stop_frac"], a["credit_wing"], a["atm_em"], a["far_em"], a["retrace"], a["ema_cross_lookback"], a["ivr_min"], a["cover_min"],
            a["pop_min"], a["per_week"], a["max_open"], a["start"]) == (0.50, (35, 60), 18, 0.25, 0.50, (0.45, 0.60), 0.15, (0.4, 0.8), 0.30, 60, 50, 1.1, 0.45, 2, 6, "2026-12-10")
    assert not {"ev_floor", "range_em", "etf_first", "role"} & set(a)
    assert {k for k in b if b[k] != a.get(k)} == {"role", "name", "start", "retrace", "ema_cross_lookback", "ivr_min", "cover_min", "dte", "range_em", "credit_wing", "wing_pct", "ev_floor", "etf_first", "stop_frac", "sector", "sector_extra"}
    assert (b["retrace"], b["ema_cross_lookback"], b["ivr_min"], b["cover_min"], b["dte"], b["range_em"], b["credit_wing"], b["wing_pct"], b["ev_floor"], b["etf_first"], b["stop_frac"], b["start"]) == (
        None, None, 30, None, (31, 66), (0.2, 0.8), (0.35, 0.50), {"etf": (0.04, 0.12), "stock": (0.04, 0.12)}, -0.10, True, None, "2026-12-30")
    c = P.CONDOR_V3                                                                             # 31 Dec 2026: V2 plus two rules, nothing else
    assert {k for k in c if c[k] != b.get(k)} == {"role", "name", "start", "ev_floor", "own_ev", "earnings", "version"} and c["role"] == "condor_v3" and date.fromisoformat(c["start"]).weekday() in c["decide_weekdays"]
    assert c["ev_floor"] == -0.05 and c["own_ev"] == {"years": 3, "min_closes": 500, "min": 0.05, "harsh": 1.2, "harsh_min": 0.0}
    moved = {t for m in ("sector", "sector_extra") for t in b[m] if b[m][t] != a[m].get(t)}
    assert moved == {"GLD", "GDX", "SLV", "NEM"} and a["sector"]["SLV"] == "silver"              # gold and silver are one sector in V2 only


def test_gates_v2_needs_the_shock_and_rank_30_but_does_not_wait_for_calm():
    C = [100 + 0.01 * i for i in range(70)] + [99, 96, 92, 90, 89]                          # a fall that has not come back
    ivs = [(f"2026-11-{i + 1:02d}", 0.20 + 0.001 * i) for i in range(28)] + [("2026-12-20", 0.45)]
    ok1, _, why1 = P._cv1_gates_name("X", C, ivs, 0.33, TODAY); ok2, det, why2 = P._cv1_gates_name("X", C, ivs, 0.33, TODAY, P.CONDOR_V2)
    assert not ok1 and why1.startswith("shock not calming") and ok2 and why2 is None and 30 <= det["ivr"] < 60 and det["shock"]
    assert P._cv1_gates_name("X", C, ivs, 0.24, TODAY, P.CONDOR_V2)[2].startswith("IV rank")
    calm = [100 + 0.05 * (i % 2) for i in range(75)]
    assert P._cv1_gates_name("X", calm, [(f"2026-11-{i + 1:02d}", 0.3) for i in range(28)], 0.3, TODAY, P.CONDOR_V2)[2] == "no shock in the last 15 sessions"


def test_v2_sells_a_range_with_room_on_both_sides():
    t, why = P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain()}, TODAY, "neutral", 0.5, P.CONDOR_V2)
    assert t, why
    lo, hi = t["short_em"]
    assert -0.8 <= lo <= -0.2 and 0.2 <= hi <= 0.8 and 0.35 <= t["credit_wing"] <= 0.50 and t["lean"] == "neutral" and t["atm_side"] is None
    assert t["ev_mkt_1"] > -0.10 * t["max_loss_1"]                                             # costs stay under 10% of the risk
    assert P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain()}, TODAY, "neutral", 0.5)[1].startswith("options price 0.6x")      # V1 says too cheap
    assert "costs above 1% of the risk" in P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain(half=0.06)}, TODAY, "neutral", 0.5, dict(P.CONDOR_V2, ev_floor=-0.01))[1]
    assert P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain(oi=10)}, TODAY, "neutral", 0.5, P.CONDOR_V2)[1] == "no strikes fit the structure"
    assert P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain(exps=("2027-01-29",))}, TODAY, "neutral", 0.5, P.CONDOR_V2)[1] == "no monthly expiry 31-66 days out"


def decide(monkeypatch, tmp_path, names, rules, held=(), hist=None):
    out = tmp_path / "outputs"; out.mkdir(exist_ok=True); (tmp_path / "_work").mkdir(exist_ok=True); monkeypatch.chdir(tmp_path); monkeypatch.setattr(P, "OUTPUTS_DIR", str(out))
    (out / "ic_screen.json").write_text(json.dumps({"vol": {n: {"iv30": 0.3, "hv_cons": 0.25, "earnings": "2027-04-20"} for n in names}}))
    posts, dec, push = [], [], []
    monkeypatch.setattr(P, "_sb_get", lambda t, p, limit=0: [h for h in held if p["role"] == "eq." + h["role"]] if t == "ic_forward" else [])
    monkeypatch.setattr(P, "_sb_write", lambda m, t, rows, **k: posts.extend(rows)); monkeypatch.setattr(P, "_log_decisions", lambda e, d, r: dec.extend((e, x) for x in r))
    monkeypatch.setattr(P, "_cv1_push", lambda title, *a, **k: push.append((title, k.get("source")))); monkeypatch.setattr(P, "_cv1_gates_name", lambda *a: (True, {}, None))
    monkeypatch.setattr(P, "_ic_closes_long", lambda tk, years=3: (hist or {}).get(tk, closes()))
    note = P._cv1_run("2026-12-30", {"names": {n: {"spot": 100.0, "rows": chain(), "check": {"prices": True}} for n in names}, "groups": {}}, {}, [], rules)
    return posts, dec, push, note


def test_v2_takes_etfs_first_two_a_week_and_keeps_its_own_book(monkeypatch, tmp_path):
    v1_open = [{"role": "condor_v1", "ticker": "GLD", "expiry": "2027-02-19", "opened": "2026-12-28", "status": "open", "model": {}}] * 2
    posts, dec, push, note = decide(monkeypatch, tmp_path, ["KO", "PM", "GLD", "TLT"], P.CONDOR_V2, v1_open)
    assert {r["ticker"] for r in posts} == {"GLD", "TLT"} and {r["role"] for r in posts} == {"condor_v2"}                # ETFs before stocks; V1's trades do not use up V2's places
    assert all(r["model"]["live_exits"] and r["model"]["exits"] == [18] and r["model"]["stop_loss_frac"] is None for r in posts)
    assert {e for e, _ in dec} == {"condor_v2"} and any(x["detail"].get("reason") == "weekly cap (2) reached" for _, x in dec)
    assert [t for t, _ in push] == ["Condor V2 · open GLD", "Condor V2 · open TLT"] or [t for t, _ in push] == ["Condor V2 · open TLT", "Condor V2 · open GLD"]
    assert {s for _, s in push} == {"condor_v2"} and note.startswith("condor_v2: ")


def test_only_v1_sends_the_no_trade_message(monkeypatch, tmp_path):
    assert decide(monkeypatch, tmp_path, [], P.CONDOR_V2)[2] == []
    assert [t for t, _ in decide(monkeypatch, tmp_path, [], None)[2]] == ["Condor v1 · no trade today"]


def v2_row():
    legs = {"long_put": 85.0, "short_put": 95.0, "short_call": 105.0, "long_call": 115.0}
    row = {"id": 1, "opened": "2026-12-30", "ticker": "TLT", "expiry": "2027-02-19", "role": "condor_v2", "structure": "IC", "grp": "etf", "status": "open", "legs": legs, "credit": 6.0, "max_loss_1": 408.0,
           "fees_1": 8.0, "entry_quotes": {}, "spot_entry": 100.0, "iv_atm": 30, "hv": 25, "marks": [], "result": {},
           "model": {"live_exits": True, "take_profit": 150.0, "stop_loss_frac": None, "exits": [18], "best_exit_dte": 18}}
    return row


def record(monkeypatch, tmp_path, row, rows, spot, day="2026-12-30"):
    out = tmp_path / "outputs"; out.mkdir(exist_ok=True); (tmp_path / "_work").mkdir(exist_ok=True); monkeypatch.chdir(tmp_path); monkeypatch.setattr(P, "OUTPUTS_DIR", str(out))
    patches, push = [], []
    monkeypatch.setattr(P, "_ic_load_chains", lambda: {"date": day, "close_of": day, "names": {"TLT": {"spot": spot, "rows": rows, "check": {"prices": True, "levels": True}}}, "groups": {}})
    monkeypatch.setattr(P, "_sb_get", lambda t, p, limit=0: [row] if t == "ic_forward" and p.get("status") == "eq.open" else [])
    monkeypatch.setattr(P, "_sb_write", lambda m, t, b, **k: patches.append((m, t, b))); monkeypatch.setattr(P, "sb_heartbeat", lambda *a, **k: None)
    monkeypatch.setattr(P, "_cv1_push", lambda title, *a, **k: push.append((title, k.get("source")))); monkeypatch.setattr(P, "_log_decisions", lambda *a: 0)
    P.run_ic_record()
    return next(b for m, t, b in patches if m == "PATCH" and t == "ic_forward"), [x for x in push if "close" in x[0]]


def test_a_v2_trade_closes_at_a_quarter_of_the_credit_and_says_so(monkeypatch, tmp_path):
    p, push = record(monkeypatch, tmp_path, v2_row(), chain(vol=0.12), 100.0)                  # volatility has fallen: the condor is worth far less than its credit
    assert p["status"] == "closed" and p["result"]["exit"]["reason"] == "take profit" and p["result"]["exit"]["pnl_1"] >= 150
    assert ("Condor V2 \u00b7 close TLT (take profit)", "condor_v2") in push


def test_a_losing_v2_trade_has_no_stop_and_runs_to_the_planned_exit(monkeypatch, tmp_path):
    p, push = record(monkeypatch, tmp_path, v2_row(), chain(S=86.0, vol=0.10), 86.0)            # far below the short put: past half the max loss
    assert p["marks"][-1]["pnl_1"] < -0.5 * 408 and p["marks"][-1]["pnl_1"] > -1.1 * 408 and "status" not in p and "exit" not in p["result"] and push == []
    assert p["result"]["sl50"]["stopped"]["pnl_1"] == p["marks"][-1]["pnl_1"]                  # what a stop would have done is still written down
    v1 = v2_row(); v1["role"] = "condor_v1"; v1["model"]["stop_loss_frac"] = 0.5
    q, push = record(monkeypatch, tmp_path, v1, chain(S=86.0, vol=0.10), 86.0)
    assert q["status"] == "closed" and q["result"]["exit"]["reason"] == "stop" and push[0][0] == "Condor v1 \u00b7 close TLT (stop)"    # V1 keeps its stop


def test_v2_never_sells_gold_and_silver_together(monkeypatch, tmp_path):
    posts, dec, _, _ = decide(monkeypatch, tmp_path, ["GLD", "SLV", "TLT"], P.CONDOR_V2)
    got = {r["ticker"] for r in posts}
    assert len(got) == 2 and "TLT" in got and len(got & {"GLD", "SLV"}) == 1
    assert any(x["ticker"] in ("GLD", "SLV") and x["detail"].get("reason") == "a metals condor is already open" for _, x in dec)
    held = [{"role": "condor_v2", "ticker": t, "expiry": "2027-02-19", "opened": "2026-12-21", "status": "open", "model": {}} for t in ("GLD", "SLV")]
    assert decide(monkeypatch, tmp_path, ["GDX", "NEM"], P.CONDOR_V2, held)[0] == []             # the two already open block any further metals trade


# ---------- costs and expected value (31 Dec 2026, Gabriel: "yes build it") ----------
def legs_of(t):
    q, L = t["entry_quotes"], t["legs"]
    return [(cp, L[k], s, q[f"{cp}{L[k]:g}"]["bid"], q[f"{cp}{L[k]:g}"]["ask"]) for cp, k, s in (("P", "long_put", 1), ("P", "short_put", -1), ("C", "short_call", -1), ("C", "long_call", 1))]


def test_the_expected_value_is_the_average_over_the_names_own_moves():
    """Checked against the sum done by hand: every past move over the holding time, each leg at its own volatility, at the mid, as a share of the risk."""
    import math
    t, _ = P._cv1_build("X", "etf", {"spot": 100.0, "rows": chain()}, TODAY, "neutral", 0.5, P.CONDOR_V2)
    C, legs, rule = closes(0.3), legs_of(t), P.CONDOR_V3["own_ev"]
    h = round((51 - 18) * 252 / 365); cr = sum(-s * (b + a) / 2 for _, _, s, b, a in legs); risk = t["width"] - cr; old = C[-(756 + h):]
    def res(f):
        out = []
        for i in range(len(old) - h):
            x = 100 * (old[i + h] / old[i]) ** f
            out.append(cr + sum(s * P._ic_bs(x, K, 18 / 365, 0.3, cp) for cp, K, s, _, _ in legs))
        return out
    a, b = res(1), res(1.2); e = P._ic_own_ev(C, 100.0, 51, 18, rule)(legs)
    assert e["n"] == 756 and abs(e["ev"] - sum(a) / 756 / risk) < 0.004 and abs(e["harsh"] - sum(b) / 756 / risk) < 0.004
    assert abs(e["win"] - sum(v > 0 for v in a) / 756) < 0.01 and e["harsh"] < e["ev"]
    quiet = P._ic_own_ev(closes(0.10), 100.0, 51, 18, rule)(legs)
    assert quiet["ev"] > e["ev"] and quiet["win"] > e["win"]                                    # a calmer name keeps more of the same credit
    assert abs(P._ic_iv_mid(P._ic_bs(100, 95, 0.14, 0.37, "P"), 100, 95, 0.14, "P") - 0.37) < 1e-6


def test_v3_needs_the_expected_value_and_low_costs():
    c = {"spot": 100.0, "rows": chain()}
    t, why = P._cv1_build("X", "etf", c, TODAY, "neutral", 0.5, P.CONDOR_V3, closes(0.12))
    assert t, why
    assert t["ev_mkt_1"] > -0.05 * t["max_loss_1"] and t["own_ev"]["ev"] >= 0.05 and t["own_ev"]["harsh"] >= 0
    t, why = P._cv1_build("X", "etf", c, TODAY, "neutral", 0.5, P.CONDOR_V3, closes(0.9))
    assert t is None and why.startswith("expected value too low on its own moves (best -")
    assert P._cv1_build("X", "etf", c, TODAY, "neutral", 0.5, P.CONDOR_V3, None)[0] is None      # no history, no trade
    loose = dict(P.CONDOR_V3, own_ev=dict(P.CONDOR_V3["own_ev"], harsh_min=-9))                # good enough as it was, not with moves 1.2 times as big
    t = P._cv1_build("X", "etf", c, TODAY, "neutral", 0.5, loose, closes(0.26))[0]
    assert t["own_ev"]["ev"] >= 0.05 and t["own_ev"]["harsh"] < 0 and P._cv1_build("X", "etf", c, TODAY, "neutral", 0.5, P.CONDOR_V3, closes(0.26))[0] is None
    dear = {"spot": 100.0, "rows": chain(half=0.10)}                                          # wide spreads: too dear, and it says so
    assert P._cv1_build("X", "etf", dear, TODAY, "neutral", 0.5, P.CONDOR_V3, closes(0.12))[1].startswith("costs above 5% of the risk")


def test_v2_and_v3_decide_on_the_same_names_in_books_of_their_own(monkeypatch, tmp_path):
    wild = {"TLT": closes(0.9)}
    posts2, dec2, push2, _ = decide(monkeypatch, tmp_path, ["GLD", "TLT"], P.CONDOR_V2, hist=wild)
    posts3, dec3, push3, note = decide(monkeypatch, tmp_path, ["GLD", "TLT"], dict(P.CONDOR_V3, start="2026-12-30"), held=[dict(r, status="open") for r in posts2], hist=wild)
    assert {r["ticker"] for r in posts2} == {"GLD", "TLT"} and {r["role"] for r in posts2} == {"condor_v2"} and not any("own_ev" in r["model"] for r in posts2)
    assert [(r["ticker"], r["role"]) for r in posts3] == [("GLD", "condor_v3")] and posts3[0]["model"]["own_ev"]["ev"] >= 0.05                # V2's two trades don't use up V3's places
    assert {e for e, _ in dec3} == {"condor_v3"} and next(x for _, x in dec3 if x["ticker"] == "TLT")["detail"]["reason"].startswith("expected value too low")
    assert [t for t, _ in push3] == ["Condor V3 \u00b7 open GLD"] and note.startswith("condor_v3: ")


def test_v3_waits_for_its_first_day(monkeypatch, tmp_path):
    assert decide(monkeypatch, tmp_path, ["GLD"], P.CONDOR_V3)[0] == []                         # 30 Dec is before 1 Jan


def test_no_history_or_the_wrong_one_means_no_trade(monkeypatch, tmp_path):
    posts, dec, _, _ = decide(monkeypatch, tmp_path, ["GLD", "TLT", "XLE"], dict(P.CONDOR_V3, start="2026-12-30"), hist={"GLD": closes(n=300), "TLT": [], "XLE": closes(S=50.0)})
    why = {x["ticker"]: x["detail"]["reason"] for _, x in dec if x["action"] == "skipped"}
    assert posts == [] and why["GLD"].startswith("price history too short") and why["TLT"].startswith("price history too short") and why["XLE"].startswith("price history does not match")


def test_a_v3_trade_closes_by_the_same_rules_under_its_own_name(monkeypatch, tmp_path):
    row = v2_row(); row["role"] = "condor_v3"
    p, push = record(monkeypatch, tmp_path, row, chain(vol=0.12), 100.0)
    assert p["status"] == "closed" and p["result"]["exit"]["reason"] == "take profit" and push[0] == ("Condor V3 \u00b7 close TLT (take profit)", "condor_v3")


def test_the_three_year_history_stops_at_the_last_closed_session(monkeypatch):
    import types
    import pandas as pd
    asked = []
    class Ticker:
        def __init__(self, t): self.t = t
        def history(self, **k):
            asked.append((self.t, k["period"]))
            if self.t == "BAD": raise RuntimeError("refused")
            return pd.DataFrame({"Close": [10.0, None, 11.0, 12.0]}, index=pd.to_datetime(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]))
    monkeypatch.setitem(sys.modules, "yfinance", types.SimpleNamespace(Ticker=Ticker)); monkeypatch.setattr(P, "_IC_LONG", {}); monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-30")
    assert P._ic_closes_long("KO") == [10.0, 11.0] and P._ic_closes_long("KO") == [10.0, 11.0] and asked == [("KO", "5y")]     # the running day and the gap are out, and it asks once
    assert P._ic_closes_long("BAD") is None


def test_an_exit_waits_for_a_real_price(monkeypatch, tmp_path):
    """1 Jan 2027: 70 older trades were settled on option files that had stopped updating. A mark on such a file is kept and flagged, the exit waits."""
    assert P._ic_session("2026-11-30") == P._ic_session("2026-11-28") == "2026-11-27" and P._ic_session("2026-11-27") == "2026-11-25"      # a weekend and Thanksgiving: same close, nothing old about it
    c = chain(vol=0.3); pnl = P._ic_mark(v2_row()["legs"], 6.0, 8.0, P._ic_quotes(c, "2027-02-19"), 100.0, 17)
    row = v2_row(); row["marks"] = [{"date": "2027-02-01", "dte": 18, "spot": 100.0, "pnl_1": pnl}]; row["model"]["exits"] = [17]; row["model"]["best_exit_dte"] = 17
    p, push = record(monkeypatch, tmp_path, dict(row, marks=list(row["marks"])), c, 100.0, day="2027-02-02")
    assert "status" not in p and "17" not in p["result"] and p["marks"][-1]["old_price"] and push == []                                     # nothing moved since the session before
    p, _ = record(monkeypatch, tmp_path, dict(row, marks=list(p["marks"])), chain(S=101.0, vol=0.3), 101.0, day="2027-02-03")
    assert p["status"] == "closed" and p["result"]["17"] == p["marks"][-1]["pnl_1"] and "old_price" not in p["marks"][-1]
    monkeypatch.setattr(P, "_ic_frozen", lambda *a: True); q, _ = record(monkeypatch, tmp_path, dict(row, marks=[]), c, 100.0, day="2027-02-17"); assert q["status"] == "closed"      # two days before expiry it no longer waits


def test_v1_has_stopped_but_stays_the_base(monkeypatch, tmp_path):
    monkeypatch.delenv("GITHUB_EVENT_NAME", raising=False)                                       # on GitHub a push run opens nothing by design
    ran = []; monkeypatch.setattr(P, "_cv1_run", lambda d, ch, ctx, notes, R=None: ran.append((R or {}).get("role", "condor_v1")) or "x")
    record(monkeypatch, tmp_path, v2_row(), chain(vol=0.3), 100.0)
    assert ran == ["condor_v2", "condor_v3"] and P.CONDOR_V1_ON is False and P.CONDOR_V2["sector"]["QQQ"] == P.CONDOR_V1["sector"]["QQQ"]
