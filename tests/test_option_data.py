"""Option data is checked before it is used (28 Dec 2026): closing chains first, bad data named and left out, nothing opens on it.
Run: python -m pytest tests/test_option_data.py -q"""
import json, math, os, sys
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import phoenix as P
from trading import mme_ft as M

TODAY = date(2026, 12, 29)
EXPS = ["2027-01-15", "2027-01-29", "2027-02-19", "2027-03-19"]


def bs(S, K, T, v, cp):
    N = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
    d1 = (math.log(S / K) + 0.5 * v * v * T) / (v * math.sqrt(T)); d2 = d1 - v * math.sqrt(T)
    return S * N(d1) - K * N(d2) if cp == "C" else K * N(-d2) - S * N(-d1)


def chain(S=100.0, vol=0.3, quotes=True, vendor=None, priced_at=None, carry=0.01):
    """rows as Phoenix keeps them; priced_at = the price the options really belong to."""
    F0, rows = priced_at or S, []
    for e in EXPS:
        T = (date.fromisoformat(e) - TODAY).days / 365
        for i in range(-12, 13):
            K = round(S * (1 + i * 0.025), 2)
            for cp in "CP":
                p = bs(F0 * (1 + carry * T), K, T, vol, cp); b, a = (max(p - 0.03, 0), p + 0.03) if quotes else (0.0, 0.0)
                rows.append([e, cp, K, 700, vendor or vol, 0.01, round(b, 2), round(a, 2)])
    return rows


def test_good_chain_passes_and_every_kind_of_bad_one_is_named():
    ok = P._chain_check(chain(), 100.0, TODAY, 0.29)
    assert ok["prices"] and ok["levels"] and ok["why"] is None and ok["near"] == 1.0 and abs(ok["iv30"] - 0.3) < 1e-6
    night = P._chain_check(chain(quotes=False), 100.0, TODAY, 0.29)                       # Yahoo at 06:00: levels hold, prices do not
    assert night["levels"] and not night["prices"] and night["why"].startswith("prices for only 0%")
    zero = P._chain_check(chain(quotes=False, vendor=0.008), 100.0, TODAY, 0.27)           # CVX, 18 Dec: 0.8%
    assert not zero["levels"] and "impossible volatility" in zero["why"]
    half = P._chain_check(chain(quotes=False, vendor=0.0625), 100.0, TODAY, 0.27)          # a placeholder that looks possible
    assert not half["levels"] and "no prices to confirm it" in half["why"]
    wrong = P._chain_check(chain(vendor=0.62), 100.0, TODAY, 0.3)
    assert not wrong["levels"] and "does not match the price" in wrong["why"]
    moved = P._chain_check(chain(priced_at=108.0), 100.0, TODAY, 0.3)                      # quotes of another price than the close
    assert not moved["prices"] and "options are priced off" in moved["why"]
    assert not P._chain_check(chain()[:10], 100.0, TODAY)["prices"] and not P._chain_check(chain(), None, TODAY)["prices"]
    crash = P._chain_check(chain(vol=0.9), 100.0, TODAY, 0.3)                              # a real jump, confirmed by live prices, is kept
    assert crash["prices"] and crash["levels"]


def run(monkeypatch, tmp_path, cboe, close, night, fwd=(), pushes=None):
    out = tmp_path / "outputs"; out.mkdir(exist_ok=True); monkeypatch.chdir(tmp_path); monkeypatch.setattr(P, "OUTPUTS_DIR", str(out))
    files, beats = {}, {}
    names = sorted({*cboe, *close, *night})
    monkeypatch.setattr(P, "GEX_UNIVERSE", {"seed": names}); monkeypatch.setattr(P, "MME_SECTOR5", []); monkeypatch.setattr(P, "GAMMA_RECORD_ONLY", [])
    monkeypatch.setattr(P, "_load_trades", lambda: []); monkeypatch.setattr(P, "_open_trades", lambda: []); monkeypatch.setattr(P, "_sb_option_trades", lambda s: [])
    monkeypatch.setitem(P.IC, "extra", []); monkeypatch.setattr(P, "_ic_universe", lambda: {}); monkeypatch.setattr(P, "_closed_cutoff", lambda: "2026-12-28")
    monkeypatch.setattr(P, "write_json", lambda n, o: files.__setitem__(n, json.loads(json.dumps(o))))
    monkeypatch.setattr(P, "sb_heartbeat", lambda l, ok, note="": beats.__setitem__(l, (ok, note)))
    monkeypatch.setattr(P, "_cv1_push", lambda *a, **k: (pushes if pushes is not None else []).append(a))
    monkeypatch.setattr(P.time if hasattr(P, "time") else __import__("time"), "sleep", lambda s: None)
    monkeypatch.setattr(P, "_SPOT_CLOSE", {}); monkeypatch.setattr(P, "_OFFICIAL_CLOSE", {n: ("2026-12-28", 100.0) for n in names})
    class D(datetime):
        @classmethod
        def now(cls, tz=None): return datetime(2026, 12, 29, 5, 30, tzinfo=timezone.utc)
    import datetime as dtm
    monkeypatch.setattr(dtm, "datetime", D)
    def cb(tk):
        if tk not in cboe: return None, [], "stale file (quoted 2026-12-18, needs 2026-12-28)"
        r = cboe[tk]; osi = lambda e, cp, K: f"{tk}{e[2:4]}{e[5:7]}{e[8:]}{cp}{int(round(K * 1000)):08d}"
        return 101.5, [{"option": osi(*x[:3]), "open_interest": x[3], "iv": x[4], "gamma": x[5], "bid": x[6], "ask": x[7]} for x in r], "ok"
    monkeypatch.setattr(P, "_cboe_chain", cb)
    def sb(table, params, limit=5000):
        if table == "ic_forward": return [{"ticker": t} for t in fwd]
        if table == "ic_vol_history": return [{"d": "2026-12-28", "ticker": n, "iv30": 0.3} for n in names]
        if table == "option_close":
            assert params["d"] == "eq.2026-12-28"; ask = set(params["ticker"][4:-1].split(","))
            return [{"ticker": t, "spot": 100.0, "asof": "2026-12-28T21:00:01+00:00", "source": "yahoo", "near": 1, "status": "ok", "rows": r} for t, r in close.items() if t in ask]
        return []
    monkeypatch.setattr(P, "_sb_get", sb)
    monkeypatch.setattr(P, "_yahoo_chain_rows", lambda tk, *a, **k: (100.0, night[tk]) if tk in night else (_ for _ in ()).throw(RuntimeError("YFRateLimitError")))
    P.run_mme_chains()
    full = json.load(open(tmp_path / "_work" / "ic_chains_full.json"))
    return files, beats, full


def test_the_close_is_used_before_the_blank_overnight_chain(monkeypatch, tmp_path):
    pushes = []
    files, beats, full = run(monkeypatch, tmp_path, {"AAA": chain()}, {"BBB": chain()}, {"BBB": chain(quotes=False), "CCC": chain(quotes=False)}, fwd=["CCC"], pushes=pushes)
    n, c = full["names"], files["chain_check"]
    assert n["AAA"]["check"]["prices"] and n["BBB"]["check"]["prices"] and not n["CCC"]["check"]["prices"] and n["CCC"]["check"]["levels"]
    assert n["BBB"]["read_at"].startswith("2026-12-28T21:00") and "read_at" not in n["CCC"]
    assert c["sources"] == {"cboe": 1, "yahoo_close": 1, "yahoo_overnight": 1} and list(c["bad"]) == ["CCC"] and c["bad_forward"] == ["CCC"]
    assert n["AAA"]["spot"] == 100.0 and n["AAA"]["spot_live"] == 101.5                       # options are priced against the close they belong to
    assert files["mme_chains"]["names"]["AAA"]["spot"] == 101.5                                # the map keeps the live price
    assert files["ic_universe"]["wanted"] == ["AAA", "BBB", "CCC"]
    assert beats["option_data"][0] is False and "CCC" in beats["option_data"][1] and pushes    # an open trade without prices is said, not hidden


def test_a_wrong_cboe_chain_is_replaced_by_the_close(monkeypatch, tmp_path):
    files, beats, full = run(monkeypatch, tmp_path, {"AAA": chain(priced_at=112.0), "BBB": chain()}, {"AAA": chain()}, {})
    assert full["names"]["AAA"]["source"] == "yahoo" and full["names"]["AAA"]["check"]["prices"]
    assert files["chain_check"]["prices_ok"] == 2 and beats["option_data"][0] is True


def test_no_table_yet_reads_yahoo_as_before(monkeypatch, tmp_path):
    files, _, full = run(monkeypatch, tmp_path, {}, {}, {"CCC": chain(quotes=False)})
    assert full["names"]["CCC"]["check"]["levels"] and files["chain_check"]["prices_ok"] == 0


def test_condor_v1_skips_unverified_names(monkeypatch, tmp_path):
    out = tmp_path / "outputs"; out.mkdir(); (tmp_path / "_work").mkdir(); monkeypatch.chdir(tmp_path); monkeypatch.setattr(P, "OUTPUTS_DIR", str(out))
    monkeypatch.setattr(P, "_sb_get", lambda *a, **k: []); monkeypatch.setattr(P, "_cv1_push", lambda *a, **k: None); got = []
    monkeypatch.setattr(P, "_log_decisions", lambda e, d, rows: got.extend(rows)); monkeypatch.setitem(P.CONDOR_V1, "etf", ["AAA"]); monkeypatch.setitem(P.CONDOR_V1, "stock", ["BBB"])
    bad = {"spot": 100.0, "rows": chain(quotes=False), "check": {"prices": False, "levels": True, "why": "prices for only 0% of the contracts near the price"}}
    good = {"spot": 100.0, "rows": chain(), "check": {"prices": True, "levels": True, "why": None}}
    P._cv1_run("2026-12-30", {"names": {"AAA": bad, "BBB": good}, "groups": {}}, {}, [])
    why = {r["ticker"]: r["detail"]["reason"] for r in got}
    assert why["AAA"].startswith("option data not verified (prices for only 0%") and not why["BBB"].startswith("option data")


def test_mme_does_not_buy_on_levels_that_failed_their_check():
    R = M.load_rules()
    row = {"ticker": "AAA", "em": 4.0, "em_src": "atm_iv", "flip": 190.0, "support": 200.0, "resist": 206.0, "support_tiered": [200.0, 192.0], "stale_days": 0}
    ch = [["2026-12-18", "P", 200, 5000, .3, .02], ["2026-12-18", "C", 206, 4000, .3, .02], ["2026-12-18", "C", 210, 4000, .3, .02], ["2026-12-18", "P", 192, 4000, .3, .02]]
    ev = lambda r: M.evaluate("AAA", r, 200.8, ch, {"colour": "GREEN", "dist": 2.0}, R, ("2027-02-01", False), date(2026, 11, 24), True)
    assert ev(row)["blocked"] is None and ev(dict(row, chain_ok=True))["blocked"] is None
    assert ev(dict(row, chain_ok=False))["blocked"] == "R00"
