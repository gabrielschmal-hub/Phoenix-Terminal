"""Three things of 2 Jan 2027: market caps that follow the price, the volatility forecast, and trades that are really one bet."""
import json, math, pathlib, random, re, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import phoenix

HTML = (ROOT / "web/index.html").read_text(encoding="utf-8")
CORE = (ROOT / "web/px-core.js").read_text(encoding="utf-8")


def node(js):
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)


def part(a, b):
    i = HTML.index(a)
    return HTML[i:HTML.index(b, i)]


# ---------------------------------------------------------------- market caps
def days(n, start="2026-06-22"):
    from datetime import date, timedelta
    d, out = date.fromisoformat(start), []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def bars(px, n=None):
    return [(d, c, c, c, c, 1) for d, c in zip(days(n or len(px)), px)]


def U(**k):
    return {t: {"market_cap": c * 1e9, "cap_csv": c * 1e9, "cap_day": "2026-06-22", "asset_type": "stock"} for t, c in k.items()}


def test_a_cap_moves_with_the_price_and_a_split_does_not_break_it():
    u = U(NVDA=5049.3, SNDK=336.7, V=615.4)
    b = {"NVDA": bars([208.08, 180.0, 134.85]), "SNDK": bars([284.22, 200.0, 83.77]), "V": bars([325.5, 400.0, 434.3])}    # SNDK split 8 for 1: the whole adjusted series is in new shares
    rows, rep = phoenix.fresh_market_caps(u, b, None, {"NVDA": 24.0, "SNDK": 0.142, "V": 0.469})
    assert rows["NVDA"][0] == round(24.0 * 134.85, 3) and rows["NVDA"][4] == "filing"             # both agree: the filing's share count, buybacks included
    assert abs(rows["SNDK"][0] - 99.24) < 0.01 and rows["SNDK"][4] == "price"                       # the filing counts the old shares: $11.9B would be wrong
    assert abs(rows["V"][0] - 821.1) < 0.2 and rows["V"][4] == "price"                              # the filing counts class A only: $204B would be wrong
    assert sorted(rep["ask"]) == ["SNDK", "V"]


def test_yahoo_settles_what_price_and_filing_cannot():
    u = U(HON=144.5, V=615.4)                                                                        # HON spun a part off: the price alone still holds it
    b = {"HON": bars([232.6, 230.0, 227.3]), "V": bars([325.5, 400.0, 434.3])}
    sh = {"HON": 0.317, "V": 0.469}
    rows, rep = phoenix.fresh_market_caps(u, b, None, sh, {"HON": 72.4, "V": 824.0})
    assert rows["HON"][0] == 72.4 and rows["HON"][4] == "yahoo" and rows["V"][0] == 824.0
    rows, _ = phoenix.fresh_market_caps(u, b, None, sh, {"HON": 400.0})                             # a third number that agrees with neither is not believed
    assert abs(rows["HON"][0] - 141.2) < 0.1


def test_day_by_day_ends_where_one_go_ends():
    px = [100 * (1 + 0.01 * math.sin(i)) * (1 + i / 200) for i in range(90)]
    u, prev = U(AAA=50.0, BBB=7.0), None
    b = {"AAA": bars(px), "BBB": bars(px[::-1])}
    for n in (1, 30, 31, 60, 90):
        rows, _ = phoenix.fresh_market_caps(u, {t: v[:n] for t, v in b.items()}, prev)
        prev = {"schema": 2, "caps": rows}
    once, _ = phoenix.fresh_market_caps(u, b)
    assert all(abs(rows[t][0] / once[t][0] - 1) < 1e-3 and rows[t][2] == once[t][2] for t in once)
    gap, _ = phoenix.fresh_market_caps(u, {"AAA": b["AAA"]}, prev)                                   # a name without prices keeps its last cap
    assert gap["BBB"] == rows["BBB"]


def test_a_new_export_is_dated_by_its_own_caps():
    random.seed(3)
    names = [f"T{i}" for i in range(80)]
    px = {t: [100.0] for t in names}
    for t in names:
        for _ in range(99):
            px[t].append(px[t][-1] * (1 + random.gauss(0, 0.03)))
    u = U(**{t: 10.0 + i for i, t in enumerate(names)}); b = {t: bars(px[t]) for t in names}
    rows, _ = phoenix.fresh_market_caps(u, {t: v[:60] for t, v in b.items()})
    new = U(**{t: (10.0 + i) * px[t][50] / px[t][0] for i, t in enumerate(names)})                  # exported on the 51st session, read on the 100th
    got, rep = phoenix.fresh_market_caps(new, b, {"schema": 2, "caps": rows})
    assert rep["export_day"] == days(100)[50]
    assert all(abs(got[t][0] / ((10.0 + i) * px[t][99] / px[t][0]) - 1) < 0.002 for i, t in enumerate(names))


def test_the_loader_uses_the_fresh_caps_of_the_same_export_only(monkeypatch):
    u = U(NVDA=5049.3, AAPL=4362.3)
    phoenix._put_caps(u, {"NVDA": [3266.0, 134.85, "2026-12-31", 5049.3, "price"], "AAPL": [1.0, 337.3, "2026-12-31", 9999.0, "price"]})
    assert u["NVDA"]["market_cap"] == 3266e9 and u["AAPL"]["market_cap"] == 4362.3e9
    monkeypatch.chdir(ROOT); monkeypatch.setattr(phoenix, "_RETIRED", set()); monkeypatch.setattr(phoenix, "_OVERRIDE_CAPS", {})
    monkeypatch.setattr(phoenix, "_caps_file", lambda: {"schema": 2, "caps": {"NVDA": [3266.0, 134.85, "2026-12-31", 5049.3299, "price"]}})
    v = phoenix.load_universe_from_csv()
    assert v["NVDA"]["market_cap"] == 3266e9 and v["NVDA"]["cap_csv"] > 5e12 and v["NVDA"]["cap_day"] == "2026-06-22"
    e = phoenix.load_universe_from_csv(markets=("EU",))
    assert {i["cap_day"] for i in e.values() if i["market"] == "EU"} == {"2026-08-24"}


def test_stock_page_cap_follows_the_live_price():
    js = part("function finVal(f,px){", "/* the volatility of the next month")
    r = node(js + """console.log(JSON.stringify([
      finVal({cap:[821.2,434.34],shares_B:.469,ttm_ni_B:23.504},440), finVal({cap:[99.2,83.77],shares_B:.142,ttm_ni_B:19.422},83.77),
      finVal({shares_B:2,ttm_ni_B:10},50), finVal({mcap_B:7,pe:12},null), finVal({cap:[100,80],ttm_ni_B:-3},80), finVal({cap:[100,80],ttm_ni_B:5},8)]))""")
    assert round(r[0]["mcap"]) == 832 and round(r[0]["pe"], 1) == 35.4                               # Visa showed $204B and a P/E of 8.7
    assert round(r[1]["pe"], 1) == 5.1                                                               # SanDisk showed 0.6
    assert r[2] == {"mcap": 100, "pe": 10} and r[3] == {"mcap": 7, "pe": 12} and r[4]["pe"] is None
    assert r[5]["mcap"] == 100                                                                       # a tenth of the price overnight is a split, not a crash


# ---------------------------------------------------------------- the forecast
def walk(n, vol, seed=1):
    random.seed(seed); c, B = 100.0, []
    for i in range(n):
        s = vol(i) / math.sqrt(252); o = c * math.exp(random.gauss(0, s * 0.4)); p = [o]
        for _ in range(200):
            p.append(p[-1] * math.exp(random.gauss(0, s * 0.9 / math.sqrt(200))))
        c = p[-1]; B.append({"o": o, "h": max(p), "l": min(p), "c": c})
    for b, d in zip(B, days(n, "2026-01-05")):                                                      # 260 sessions from here end on 1 January
        b["d"] = d
    return B


def fc(B):
    return phoenix.vol_forecast(*[[b[k] for b in B] for k in "ohlcd"])


def test_forecast_comes_back_to_normal():
    flat = fc(walk(260, lambda i: 0.30))
    calm = fc(walk(260, lambda i: 0.15 if i >= 230 else 0.30)); storm = fc(walk(260, lambda i: 0.70 if i >= 230 else 0.30))
    assert 0.23 < flat[0] < 0.31                                                                    # steady: about what it has been
    assert 0.155 < calm[0] < flat[0] and storm[0] > flat[0] and storm[0] < 0.60                      # leans back, from both sides
    assert flat[1] < flat[0] < flat[2] and fc(walk(150, lambda i: 0.3)) is None
    quiet = walk(260, lambda i: 0.06 if i >= 253 else 0.30)                                          # the last days of December say nothing about January
    assert quiet[-1]["d"] == "2027-01-01" and abs(fc(quiet)[0] / flat[0] - 1) < 0.02
    bad = walk(260, lambda i: 0.30); bad[100]["h"] = 0; bad[50]["o"] = None
    assert abs(fc(bad)[0] - flat[0]) < 0.02


def test_page_and_engine_work_out_the_same_forecast():
    js = part("const VFC={", "async function loadSymPx(")
    w = json.loads(re.sub(r"(\w+):", r'"\1":', re.search(r"const VFC=(\{.*?\});", js).group(1)).replace(":-0.", ":-0."))
    assert w == phoenix.VOL_FC
    for seed, v in ((1, 0.2), (2, 0.6), (3, 1.1)):          # 260 sessions: over the year end
        B = walk(260, lambda i: v, seed)
        r = node(js + f"const r=volFc({json.dumps(B)}.map(b=>({{...b,t:Date.parse(b.d+'T21:00:00Z')}}))); console.log(JSON.stringify([r.f,r.lo,r.hi]));")
        assert all(abs(a - b) < 1e-3 for a, b in zip(r, fc(B)))


def test_no_rule_reads_the_forecast():
    """It is shown and recorded beside the numbers the rules use, until the tests say whether it helps."""
    src = (ROOT / "phoenix.py").read_text(encoding="utf-8")
    for ln in src.splitlines():
        if "fc30" in ln and not ln.strip().startswith(("#", "fc ", "h_")):
            assert not re.match(r"\s*(if|elif|while|return)\b", ln) and ("\"fc30\":" in ln), ln
    assert "<th>Forecast</th>" in HTML and '"fc30"' in CORE


# ---------------------------------------------------------------- separate bets
def test_trades_that_move_together_are_one_bet():
    js = part("function betsN(Z){", "/* the same for holdings of different sizes")
    random.seed(7)
    mk = lambda: [random.gauss(0, 100) for _ in range(120)]
    m = mk(); same = [m] * 5; free = [mk() for _ in range(8)]
    half = [[0.77 * a + 0.64 * b for a, b in zip(m, mk())] for _ in range(11)]                       # correlation about 0.6: 11 chip stocks
    a, b, c, d, e = node(js + f"console.log(JSON.stringify([{json.dumps(same)},{json.dumps(free)},{json.dumps(half)},{json.dumps(free[:2])},{json.dumps([x[:30] for x in free])}].map(betsN)))")
    assert abs(a - 1) < 1e-6 and 6 < b <= 8 and 1.3 < c < 2.1 and d is None and e is None
    import numpy as np                                                                               # the same as n squared over the sum of the correlation matrix
    assert abs(c - 121 / np.corrcoef(np.array(half)).sum()) < 1e-6


def test_moves_file_covers_what_the_tests_can_hold(tmp_path, monkeypatch):
    monkeypatch.setattr(phoenix, "OUTPUTS_DIR", str(tmp_path))
    (tmp_path / "ic_universe.json").write_text(json.dumps({"names": {"SPY": "etf", "ODD": "ext"}}))
    (tmp_path / "mme_map.json").write_text(json.dumps({"groups": {"a": [{"ticker": "BRK.B"}]}}))
    n = 130; b = {t: bars([100 + i % 7 for i in range(n)]) for t in ("SPY", "ODD", "BRK-B", "EUX")}; b["NEWCO"] = b["ODD"][-20:]
    uni = {"BRK-B": {"market": "US", "asset_type": "stock", "market_cap": 1e12}, "EUX": {"market": "EU", "asset_type": "stock", "market_cap": 9e12},
           "NEWCO": {"market": "US", "asset_type": "stock", "market_cap": 2e9}}
    out = phoenix.write_moves(b, uni); j = json.loads((tmp_path / "moves.json").read_text())
    assert set(out) == {"SPY", "ODD", "BRK.B"} and len(j["days"]) == phoenix.MOVES_DAYS == len(j["r"]["SPY"])
    assert j["r"]["SPY"][0] == round((b["SPY"][-120][4] / b["SPY"][-121][4] - 1) * 1e4)
    names = re.findall(r"^  (\w+): +\{ ", CORE[CORE.index("const VIEWS = {"):CORE.index("\n};", CORE.index("const VIEWS = {"))], re.M)
    assert len(names) > 40 and len(set(names)) == len(names)                                        # a second view of the same name replaces the first without a word
    assert "cap" in names and "comove" in names and 'PXCore.get("comove",q)' in HTML
    sql = (ROOT / "supabase/migrations/20261201000300_terminal_views.sql").read_text()
    assert "when 'cap' then" in sql and "when 'comove' then" in sql and "prices_universe p join universe_meta" in sql.split("when 'moves' then")[1][:200]
