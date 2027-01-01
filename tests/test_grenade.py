"""The earnings grenade (1 Jan 2027, Gabriel): sell a butterfly the last morning before a report, out a week after; every other report is followed too. And V3's earnings rule."""
import json, os, sys, types
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import phoenix as P
from test_condor_v2 import chain, decide, record

G = P.GRENADE
D = date.fromisoformat


def fx(near=0.55, far=0.25, S=100.0, half=0.01, oi=2000, first="2027-01-22"):
    """A chain before a report on Thursday 14 Jan: the nearer an expiry, the more of the report is in its volatility."""
    return chain(S, near, oi, half, (first,)) + chain(S, (near + far) / 2, oi, half, ("2027-01-29", "2027-02-05")) + chain(S, far, oi, half, ("2027-03-19",))


def test_the_entry_is_the_last_morning_before_the_report():
    assert P._gr_days("2027-01-14", "bmo") == (D("2027-01-13"), D("2027-01-14"))                # before the open: in on Wednesday, the reaction is Thursday's close
    assert P._gr_days("2027-01-14", "amc") == (D("2027-01-14"), D("2027-01-15"))                # after the close: in that same day, the reaction is Friday's close
    assert P._gr_days("2027-01-14", "") == (D("2027-01-13"), D("2027-01-15"))                   # hour unknown: early in, late reaction
    assert P._gr_days("2027-01-19", "bmo") == (D("2027-01-15"), D("2027-01-19"))                # over the weekend and Martin Luther King Day


def test_the_hour_comes_from_the_companys_own_reports(monkeypatch):
    """The calendar had JPMorgan after the close on 14 January; it reports before the open, so a trade that morning would come after the news."""
    past = {"JPM": ["bmo"] * 4, "MSFT": ["amc"] * 4, "ONCE": ["amc", "bmo", "amc", "amc"], "MIX": ["amc", "bmo", "amc", "bmo"], "NEW": ["amc"]}
    monkeypatch.setattr(P, "_gr_reports", lambda t: [("2026-10-01", h) for h in past.get(t, [])])
    assert P._gr_hour("JPM", "amc") == "" and P._gr_days("2027-01-14", P._gr_hour("JPM", "amc"))[0] == D("2027-01-13")          # they disagree: in on the day before
    assert P._gr_hour("JPM", "bmo") == P._gr_hour("JPM", "") == "bmo"
    assert P._gr_hour("MSFT", "amc") == P._gr_hour("MSFT", "") == P._gr_hour("ONCE", "amc") == "amc" and P._gr_hour("MSFT", "bmo") == ""
    assert P._gr_hour("MIX", "amc") == P._gr_hour("NEW", "amc") == P._gr_hour("NONE", "amc") == ""


def test_the_reports_move_is_read_from_the_expiries():
    term = {"2027-01-15": 0.9, "2027-01-22": 0.50, "2027-01-29": 0.4, "2027-03-19": 0.30}
    m = P._gr_move(term, D("2027-01-13"), D("2027-01-14"))                                     # the first expiry at least three days after the reaction, against the first at 60 days or more
    assert abs(m - ((0.50 ** 2 - 0.30 ** 2) * 9 / 365) ** 0.5) < 1e-9
    assert P._gr_move({"2027-01-22": 0.25, "2027-03-19": 0.30}, D("2027-01-13"), D("2027-01-14")) == 0
    assert P._gr_move({"2027-01-22": 0.25}, D("2027-01-13"), D("2027-01-14")) is None
    assert P._gr_term([["e", "C", 100.0, 1, 0.3, 0, 1, 2], ["e", "P", 100.0, 1, 0.4, 0, 1, 2], ["e", "C", 105.0, 1, 0.9, 0, 1, 2]], 101.0) == {"e": 0.35}


def test_the_butterfly_and_its_costs():
    c = {"spot": 100.0, "rows": fx()}
    t, why = P._gr_build(c, D("2027-01-13"), D("2027-01-14"), 0.06, G)
    L = t["legs"]; assert why is None and L["short_put"] == L["short_call"] == 100 and 15 <= (D(t["expiry"]) - D("2027-01-14")).days <= 40
    assert abs(100 - L["long_put"] - 12) <= 2.5 and abs(L["long_call"] - 100 - 12) <= 2.5      # two moves of 6%
    q = t["entry_quotes"]; spr = sum(v["ask"] - v["bid"] for v in q.values()); mid = sum((v["ask"] + v["bid"]) / 2 * (-1 if float(k[1:]) != 100 else 1) for k, v in q.items())
    assert abs(t["credit"] - (mid - 0.25 * spr)) < 0.011 and abs(t["max_loss_1"] - ((t["width"] - t["credit"]) * 100 + t["fees_1"])) < 0.02
    assert abs(t["cost"] - (0.5 * spr * 100 + t["fees_1"]) / t["max_loss_1"]) < 1e-3
    assert P._gr_build({"spot": 100.0, "rows": chain(exps=("2027-01-22", "2027-03-19"))}, D("2027-01-13"), D("2027-01-14"), 0.06, G)[1] == "no expiry 14-40 days after the report"
    assert P._gr_build({"spot": 100.0, "rows": fx(oi=5)}, D("2027-01-13"), D("2027-01-14"), 0.06, G) == (None, "no strikes fit the structure")
    k, _ = P._gr_build(c, D("2027-01-13"), D("2027-01-14"), 0.06, G, 1.0, 1.0)                 # the replay's second shape: a condor one move out
    assert k["legs"]["short_put"] < 100 < k["legs"]["short_call"]


def test_what_keeps_a_report_out():
    t = {"cost": 0.05}
    assert P._gr_judge(t, 0.06, 0.03, 8, G) is None
    assert P._gr_judge(t, 0.01, 0.03, 8, G).startswith("report barely in the price")
    assert P._gr_judge({"cost": 0.2}, 0.06, 0.03, 8, G) == "costs are 20% of the risk (at most 10%)"
    assert P._gr_judge(t, 0.06, 0.03, 3, G).startswith("usual move unknown") and P._gr_judge(t, 0.06, None, 0, G).startswith("usual move unknown")
    assert P._gr_judge(t, 0.06, 0.05, 8, G) == "options expect 4.8% and the name usually moves 5.0%"


def test_the_usual_move_uses_only_earlier_reports(monkeypatch):
    days = [(D("2026-01-02") + timedelta(days=i)).isoformat() for i in range(380)]; days = [x for x in days if P.is_trading_day(x)]
    C = [100.0] * len(days); i = days.index("2026-04-16"); C[i:] = [110.0] * (len(days) - i)      # +10% the day after a report in the evening of 15 April
    j = days.index("2026-10-14"); C[j:] = [99.0] * (len(days) - j)                               # -10% on the day of a report in the morning of 14 October
    monkeypatch.setattr(P, "_ic_closes_long", lambda tk, years=3: C); monkeypatch.setattr(P, "_IC_LONG_D", {"X": days})
    rep = [("2027-01-14", "bmo"), ("2026-12-02", "bmo"), ("2026-10-14", "bmo"), ("2026-07-15", "bmo"), ("2026-04-15", "amc")]   # 2 December is no quarter back: a sales update
    monkeypatch.setattr(P, "_gr_reports", lambda tk: rep)
    u, n = P._gr_usual("X", "2027-01-14", G); assert n == 3 and abs(u - (0.10 + 0 + 0.10) / 3) < 1e-9
    u, n = P._gr_usual("X", "2026-10-14", G, cut="2026-10-13"); assert n == 2 and abs(u - 0.05) < 1e-9   # the replay sees nothing later than its own day


def test_past_reports_come_from_yahoo_or_the_sec(monkeypatch, tmp_path):
    import pandas as pd
    monkeypatch.setattr(P, "OUTPUTS_DIR", str(tmp_path)); monkeypatch.setattr(P, "_GR_REP", {})
    idx = pd.to_datetime(["2030-01-20 06:00", "2026-10-14 06:45", "2026-07-15 16:05"]).tz_localize("America/New_York")
    class T:
        def __init__(self, t): self.t = t
        def get_earnings_dates(self, limit): return pd.DataFrame({"x": [1, 1, 1]}, index=idx) if self.t == "JPM" else None
    monkeypatch.setitem(sys.modules, "yfinance", types.SimpleNamespace(Ticker=T))
    assert P._gr_reports("JPM") == [("2026-10-14", "bmo"), ("2026-07-15", "amc")]
    monkeypatch.setattr(P, "_sec_ticker_cik_map", lambda: {"KO": 21344})
    class R:
        def json(self): return {"filings": {"recent": {"form": ["8-K", "10-Q", "8-K"], "items": ["2.02,9.01", "", "5.02"], "acceptanceDateTime": ["2026-10-27T10:55:12.000Z", "2026-10-28T20:00:00.000Z", "2026-09-01T20:00:00.000Z"]}}}
    import requests; monkeypatch.setattr(requests, "get", lambda *a, **k: R())
    assert P._gr_reports("KO") == [("2026-10-27", "bmo")]                                          # 10:55 UTC is 06:55 in New York
    kept = json.load(open(tmp_path / "ic_reports.json"))["names"]; assert kept["JPM"]["src"] == "yahoo" and kept["KO"]["src"] == "sec"


def morning(monkeypatch, tmp_path, names, held=(), day="2027-01-13", src="earnings state", usual=(0.02, 8), rows=None):
    out = tmp_path / "outputs"; out.mkdir(exist_ok=True); monkeypatch.setattr(P, "OUTPUTS_DIR", str(out))
    (out / "ic_screen.json").write_text(json.dumps({"vol": {n: {"group": "stock", "earnings": e, "earnings_src": src} for n, (e, h) in names.items()}}))
    posts, dec, push = [], [], []
    monkeypatch.setattr(P, "_load_earnings_state", lambda: {"next_hour": {n: h for n, (e, h) in names.items()}})
    monkeypatch.setattr(P, "_sb_get", lambda t, p, limit=0: [r for r in held if p["role"] == "eq." + r["role"]]); monkeypatch.setattr(P, "_sb_write", lambda m, t, r, **k: posts.extend(r))
    monkeypatch.setattr(P, "_log_decisions", lambda e, d, r: dec.extend(r)); monkeypatch.setattr(P, "_cv1_push", lambda title, msg, **k: push.append((title, msg)))
    monkeypatch.setattr(P, "_gr_usual", lambda tk, E, p, cut=None: usual); monkeypatch.setattr(P, "_gr_reports", lambda tk: [("2026-10-14", names[tk][1])] * 4)
    note = P._gr_run(day, {"names": {n: {"spot": 100.0, "rows": (rows or {}).get(n) or fx(), "check": {"prices": True, "levels": True}} for n in names}, "groups": {n: "stock" for n in names}}, {})
    return posts, dec, push, note


def test_a_morning_before_reports(monkeypatch, tmp_path):
    names = {"JPM": ("2027-01-14", "bmo"), "WFC": ("2027-01-14", "bmo"), "TSM": ("2027-01-14", "bmo"), "DEAR": ("2027-01-14", "bmo"), "LATE": ("2027-01-14", "amc"), "GE": ("2027-01-20", "bmo")}
    posts, dec, push, note = morning(monkeypatch, tmp_path, names, rows={"DEAR": fx(half=0.5)})
    role = {r["ticker"]: r["role"] for r in posts}
    assert set(role) == {"JPM", "WFC", "TSM", "DEAR"}                                            # LATE reports after Thursday's close: tomorrow morning. GE next week
    assert sorted(t for t, r in role.items() if r == "earn_fly") in (["JPM", "TSM"], ["TSM", "WFC"])       # one bank, and two a week
    left = {r["ticker"]: r["model"]["left_out"] for r in posts if r["role"] == "earn_fly_log"}
    assert left["DEAR"].startswith("costs are") and any(v == "a financials grenade is already open" or v.startswith("weekly cap") for v in left.values())
    m = next(r for r in posts if r["ticker"] == "TSM"); e = (D(m["expiry"]) - D("2027-01-14")).days
    assert m["model"]["exits"] == [e - 1, e - 8] and m["model"]["best_exit_dte"] == e - 8 and m["model"]["live_exits"] is False and m["model"]["earnings"]["usual"] == 0.02
    assert {t for t, _ in push} == {"Earnings grenade \u00b7 open " + t for t, r in role.items() if r == "earn_fly"} and "before the open" in push[0][1] and "Close Fri 22 Jan" in push[0][1]
    assert note.startswith("earn_fly: 4 reports before tomorrow, opened 2") and note.endswith("followed 2")
    assert {x["ticker"]: x["action"] for x in dec}["DEAR"] == "passed, not taken"


def test_its_limits_and_what_it_will_not_touch(monkeypatch, tmp_path):
    names = {"TSM": ("2027-01-14", "bmo")}
    wk = [{"role": "earn_fly", "ticker": t, "opened": "2027-01-11", "status": "closed"} for t in ("A", "B")]
    posts, _, push, _ = morning(monkeypatch, tmp_path, names, wk); assert posts[0]["role"] == "earn_fly_log" and posts[0]["model"]["left_out"] == "weekly cap (2) reached" and push == []
    assert morning(monkeypatch, tmp_path, names, [{"role": "earn_fly_log", "ticker": "TSM", "opened": "2027-01-12", "status": "open"}])[0] == []          # a second run does not follow it twice
    assert morning(monkeypatch, tmp_path, names, src="estimated (last + 91d)")[0] == []
    assert morning(monkeypatch, tmp_path, {"TSM": ("2026-12-31", "bmo")}, day="2026-12-30")[3] == "earn_fly: starts 2027-01-04"
    two = morning(monkeypatch, tmp_path, {"JPM": ("2027-01-14", "bmo"), "WFC": ("2027-01-14", "bmo")})[0]
    assert sorted(r["role"] for r in two) == ["earn_fly", "earn_fly_log"] and [r["model"].get("left_out") for r in two if r["role"] == "earn_fly_log"] == ["a financials grenade is already open"]
    posts = morning(monkeypatch, tmp_path, names, usual=(0.09, 8))[0]; assert posts[0]["role"] == "earn_fly_log" and posts[0]["model"]["left_out"].startswith("options expect")


def test_out_a_week_after_with_the_next_morning_kept(monkeypatch, tmp_path):
    row = {"id": 1, "opened": "2027-01-13", "ticker": "TLT", "expiry": "2027-02-05", "role": "earn_fly", "structure": "IC", "grp": "stock", "status": "open", "credit": 7.0, "max_loss_1": 308.0, "fees_1": 8.0,
           "legs": {"long_put": 90.0, "short_put": 100.0, "short_call": 100.0, "long_call": 110.0}, "entry_quotes": {}, "spot_entry": 100.0, "marks": [], "result": {},
           "model": {"live_exits": False, "take_profit": None, "stop_loss_frac": None, "exits": [21, 14], "best_exit_dte": 14}}
    ch = chain(vol=0.2, exps=("2027-02-05",))
    p, push = record(monkeypatch, tmp_path, dict(row), ch, 100.0, day="2027-01-14"); assert "status" not in p and "21" not in p["result"] and push == []       # the morning of the report itself
    p, push = record(monkeypatch, tmp_path, dict(row), ch, 100.0, day="2027-01-15"); assert p["result"]["21"] > 0 and "status" not in p and push == []
    row["result"] = p["result"]; row["marks"] = p["marks"]
    p, push = record(monkeypatch, tmp_path, dict(row), ch, 100.0, day="2027-01-22"); assert "status" not in p and p["marks"][-1]["old_price"]     # the very same quotes as a week before: an old file, the exit waits
    ch2 = chain(S=100.5, vol=0.2, exps=("2027-02-05",)); row["marks"] = p["marks"]
    p, push = record(monkeypatch, tmp_path, dict(row), ch2, 100.5, day="2027-01-25"); assert p["status"] == "closed" and p["result"]["14"] > 0 and p["result"]["21"] > 0 and p["result"]["last"]["dte"] == 11 and "old_price" not in p["marks"][-1]
    assert push == [("Earnings grenade \u00b7 close TLT (planned exit (11 days to expiry))", "earn_fly")]
    row["role"] = "earn_fly_log"; assert record(monkeypatch, tmp_path, dict(row, marks=p["marks"][:-1]), ch2, 100.5, day="2027-01-25")[1] == []                                       # a followed report sends nothing


def test_the_replay_trades_the_archive_with_the_same_code(monkeypatch, tmp_path):
    monkeypatch.setattr(P, "OUTPUTS_DIR", str(tmp_path)); monkeypatch.setattr(P, "_sb_env", lambda: ("u", "k")); monkeypatch.setattr(P, "_gr_usual", lambda *a, **k: (0.02, 8))
    days = ["2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-22", "2027-01-29"]
    import requests; monkeypatch.setattr(requests, "post", lambda *a, **k: types.SimpleNamespace(status_code=200, json=lambda: [{"name": d + ".json.gz"} for d in days]))
    def arch(path):
        d = path[7:17]; rows = fx() if d <= "2027-01-14" else fx(0.25, 0.25)                     # the report is out on the 14th: its volatility is gone from the 15th on
        rows = [[*r[:6], r[6] + k, r[7] + k] for r in rows] if (k := days.index(d) * 0.01) else rows
        return {"names": {"TSM": {"spot": 100.0 + days.index(d) / 10, "rows": rows, "check": {"prices": True}}, "SPY": {"spot": 100.0, "rows": rows}}, "groups": {"SPY": "etf"}}
    monkeypatch.setattr(P, "_sb_storage_get", arch); monkeypatch.setattr(P, "_gr_reports", lambda tk: [("2027-01-14", "bmo"), ("2026-10-14", "bmo")])
    out = P.run_grenade_backtest(); x = out["butterfly"]["meets the rules"]
    b = json.load(open(tmp_path / "grenade_backtest.json")); t = b["trades"][0]
    assert b["reports"] == 1 and t["opened"] == "2027-01-13" and {k: v["d"] for k, v in t["res"].items()} == {"next": "2027-01-15", "week": "2027-01-22", "two_weeks": "2027-01-29"}
    assert x["next"]["mid"]["n"] == x["week"]["mid"]["won"] == 1 and x["next"]["mid"]["avg"] > x["next"]["after costs"]["avg"] > 0


def test_the_grenade_and_the_condors_keep_out_of_each_others_way(monkeypatch, tmp_path):
    """1 Jan 2027, Gabriel: "make sure that earnings are different than the v2 and v3": own trades, own places, own name."""
    for rules in (P.CONDOR_V2, dict(P.CONDOR_V3, start="2026-12-30")):
        full = [{"role": r, "ticker": t, "expiry": "2027-02-19", "opened": "2026-12-28", "status": "open", "model": {}} for r in ("earn_fly", "earn_fly_log") for t in ("GLD", "TLT", "A", "B", "C", "D")]
        assert {r["ticker"]: r["role"] for r in decide(monkeypatch, tmp_path, ["GLD", "TLT"], rules, full)[0]} == {"GLD": rules["role"], "TLT": rules["role"]}
    held = [{"role": r, "ticker": t, "opened": "2027-01-11", "status": "open"} for r in ("condor_v1", "condor_v2", "condor_v3") for t in ("TSM", "A", "B", "C", "D", "E")]
    posts, _, push, _ = morning(monkeypatch, tmp_path, {"TSM": ("2027-01-14", "bmo")}, held)
    assert [r["role"] for r in posts] == ["earn_fly"] and push[0][0] == "Earnings grenade \u00b7 open TSM"
    assert len({P.CONDOR_V1.get("role", "condor_v1"), P.CONDOR_V2["role"], P.CONDOR_V3["role"], P.GRENADE["role"], P.GRENADE["log_role"]}) == 5


def test_the_replay_leaves_out_old_files(monkeypatch, tmp_path):
    """1 Jan 2027: from 24 November to 10 December about 70% of the archived chains were old files, and a chain saved the evening after a report already knows it."""
    monkeypatch.setattr(P, "OUTPUTS_DIR", str(tmp_path)); monkeypatch.setattr(P, "_sb_env", lambda: ("u", "k")); monkeypatch.setattr(P, "_gr_usual", lambda *a, **k: (0.02, 8))
    days = ["2027-01-12", "2027-01-13", "2027-01-15", "2027-01-22"]; import requests
    monkeypatch.setattr(requests, "post", lambda *a, **k: types.SimpleNamespace(status_code=200, json=lambda: [{"name": d + ".json.gz"} for d in days]))
    spot = {"OLD": [100.0, 100.0, 101.0, 102.0], "LATE": [100.0, 108.0, 109.0, 110.0], "STUCK": [99.0, 100.0, 100.0, 100.0], "FINE": [99.0, 100.0, 101.0, 102.0]}
    close = {"2027-01-11": 99.5, "2027-01-12": 100.2, "2027-01-13": 100.1, "2027-01-14": 101.0, "2027-01-15": 101.0, "2027-01-21": 102.0, "2027-01-22": 102.0}
    monkeypatch.setattr(P, "_sb_storage_get", lambda path: {"names": {t: {"spot": v[days.index(path[7:17])], "rows": fx(), "check": {"prices": True}} for t, v in spot.items()}, "groups": {}})
    monkeypatch.setattr(P, "_gr_reports", lambda tk: [("2027-01-14", "bmo")]); monkeypatch.setattr(P, "_ic_closes_long", lambda tk, years=3: list(close.values())); monkeypatch.setattr(P, "_IC_LONG_D", {t: list(close) for t in spot})
    P.run_grenade_backtest(); b = json.load(open(tmp_path / "grenade_backtest.json"))
    got = {t["ticker"]: sorted(t["res"]) for t in b["trades"] if t["shape"] == "butterfly"}
    assert got == {"FINE": ["next", "week"], "STUCK": []} and b["dropped"]["old quotes"] == 1 and b["dropped"]["price does not match the close"] == 1 and b["old_marks_skipped"] == 4


# ---------- Condor V3: a company's options must expire before its next report ----------
def test_v3_sells_nothing_that_lives_through_a_report(monkeypatch, tmp_path):
    v3 = dict(P.CONDOR_V3, start="2026-12-30")
    def go(rules, when):
        out = tmp_path / "outputs"; posts, dec, _, _ = decide(monkeypatch, tmp_path, ["GLD"], rules) if when is None else (None,) * 4
        if when is None: return posts, dec
        keep = json.dumps
        monkeypatch.setattr(json, "dumps", lambda o, **k: keep(o, **k).replace("2027-04-20", when)); r = decide(monkeypatch, tmp_path, ["KO"], rules); monkeypatch.setattr(json, "dumps", keep); return r[0], r[1]
    for when, v2, v3_ in (("2027-02-08", 1, 0), ("2027-02-19", 1, 0), ("2027-02-20", 1, 1), ("2027-01-20", 0, 0)):      # the options expire on 19 February, the planned exit is 1 February
        assert len(go(P.CONDOR_V2, when)[0]) == v2 and len(go(v3, when)[0]) == v3_, when
    posts, dec = go(v3, "2027-02-08"); assert dec[-1][1]["detail"]["reason"] == "earnings 2027-02-08 before the options expire"
    posts, _ = go(v3, None); assert posts[0]["model"]["version"] == "3.1" and "version" not in go(P.CONDOR_V2, None)[0][0]["model"]       # a fund has no report
