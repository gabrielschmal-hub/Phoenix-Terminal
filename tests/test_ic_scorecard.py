"""The options scorecards (28 Dec 2026): break-even win rate beside the win rate, and Condor v1 on the board before its first trade.
Run: python -m pytest tests/test_ic_scorecard.py -q"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import phoenix as P


def trade(i, role, pnl, date="2026-12-08", status="closed"):
    return {"id": i, "opened": "2026-10-30", "ticker": f"T{i}", "expiry": "2026-12-18", "credit": 5, "max_loss_1": 1000, "fees_1": 5, "entry_quotes": {}, "status": status, "role": role,
            "structure": "IC", "grp": "stock", "iv_atm": 30, "hv": 25, "model": {"best_exit_dte": 10, "dte_entry": 49, "exits": [10]},
            "marks": [{"dte": 49, "date": "2026-10-30", "pnl_1": -5}, {"dte": 10, "date": date, "pnl_1": pnl}], "result": {"10": pnl, "last": {"pnl_1": pnl}}}


def run(monkeypatch, trades, decisions):
    out = {}
    def sb(table, params, limit=5000):
        if table == "ic_forward": return json.loads(json.dumps(trades))
        if table == "decisions": return ([{"d": "2026-12-16"}] if params["order"] == "d.asc" else [{"d": decisions[0]["d"]}]) if params["select"] == "d" and decisions else decisions
        return []
    monkeypatch.setattr(P, "_sb_get", sb); monkeypatch.setattr(P, "_sb_write", lambda *a, **k: None); monkeypatch.setattr(P, "sb_heartbeat", lambda *a, **k: None)
    monkeypatch.setattr(P, "write_json", lambda n, o: out.__setitem__(n, json.loads(json.dumps(o)))); monkeypatch.setattr(P, "_ic_regime_today", lambda: {})
    P.run_ic_recap(); return out["ic_recap"]


def test_a_good_win_rate_with_big_losses_shows_what_it_needs(monkeypatch):
    c = run(monkeypatch, [trade(1, "proposed", 200, "2026-12-01"), trade(2, "proposed", 300), trade(3, "proposed", -600)], [])["compare"]["proposed"]
    assert c["win_rate"] == 0.667 and c["avg_win"] == 250 and c["avg_loss"] == 600 and c["breakeven_wr"] == round(600 / 850, 3) and c["pnl"] == -100
    assert c["curve"] == [200, 500, -100]
    assert P._ic_win_loss([5, 6])["breakeven_wr"] is None and P._ic_win_loss([]) == {"avg_win": None, "avg_loss": None, "breakeven_wr": None}


def test_condor_v1_is_there_without_and_with_trades(monkeypatch):
    row = lambda t, a, why=None: {"d": "2026-12-28", "ticker": t, "action": a, "detail": {"reason": why} if why else {}}
    dec = [row("A", "skipped", "IV 60% at or above 50%"), row("B", "skipped", "IV rank 7 under 50"), row("C", "skipped", "shock not calming yet (13% retraced)"),
           row("D", "skipped", "shock not calming yet (0% retraced)"), row("E", "skipped", "IV history too short for a rank"), row("F", "opened")]
    r = run(monkeypatch, [trade(1, "proposed", 200)], dec); v = r["condor_v1"]
    assert v["since"] == "2026-12-16" and v["d"] == "2026-12-28" and v["checked"] == 6 and v["opened"] == ["F"] and v["blocked"][0] == ["shock not calming yet", 2] and len(v["blocked"]) == 4
    assert "condor_v1" not in r["compare"] and r["condor_v2"]["checked"] == 6
    r = run(monkeypatch, [trade(1, "proposed", 200), trade(2, "condor_v1", 90), trade(3, "condor_v2", -40)], dec)
    assert r["compare"]["condor_v2"]["pnl"] == -40
    assert r["compare"]["condor_v1"]["closed"] == 1 and r["trades"] == 1                       # V1 is its own test: it never enters the old book's totals


def test_no_decisions_yet(monkeypatch):
    assert run(monkeypatch, [trade(1, "proposed", 200)], [])["condor_v1"] is None
