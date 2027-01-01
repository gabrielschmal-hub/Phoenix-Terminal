"""The rules on the Tests page are the rules the engines apply (1 Jan 2027, Gabriel: "add every single rule for each test we are doing inside the
rules"). The page is read with node, the numbers come from phoenix.py and controls/*.json. A rule that changes in an engine and not on the page fails here."""
import json, pathlib, subprocess, sys
import pytest
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import phoenix as P
HTML = (ROOT / "web/index.html").read_text(encoding="utf-8")
C = lambda n: json.load(open(ROOT / "controls" / n))


def _between(a, b):
    i = HTML.index(a); return HTML[i:HTML.index(b, i)]


@pytest.fixture(scope="module")
def rules():
    js = ('const usd0=v=>"$"+v, esc=x=>x, tdD=d=>d, at=h=>h, st="2027-01-04", x={dry:true,eq:10000};\n'
          + _between("const OT_SHARE={", "/* the rules of a test as it shows them") + _between("const MM_WORDS=", 'S.mmArm="B";') + _between('  const rules=[["What it trades"', "\n  const open=")
          + '\nconst a={n:76,at,eq:10000,eq2:null}; console.log(JSON.stringify({...OT_RULES,B:MM_RULES.B(a),S5:MM_RULES.S5(a),wsp:rules}))')
    out = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    return {k: {g: dict(r) for g, r in v} for k, v in out.items()}


def has(rules, test, group, rule, *parts):
    text = rules[test][group][rule]
    for p in parts:
        assert str(p) in text, f"{test} / {group} / {rule}: {p!r} is not in {text!r}"


n = lambda v: f"{v:g}"
pc = lambda v: f"{round(v * 100)}%"


def test_every_running_test_lists_all_its_rules(rules):
    tabs = json.loads(_between("OT_TABS=[", "]")[len("OT_TABS="):] + "]")
    for t in tabs + ["B", "S5", "wsp"]:
        assert t in rules, t
        assert all(txt and "undefined" not in txt and "NaN" not in txt for g in rules[t].values() for txt in g.values())
    assert "tRules(OT_RULES[set])" in HTML and "tRules(MM_RULES[arm](" in HTML and "tRules(rules)" in HTML


def test_condor_rules(rules):
    for role, c in (("condor_v2", P.CONDOR_V2), ("condor_v3", P.CONDOR_V3)):
        T = lambda g, r, *p: has(rules, role, g, r, *p)
        T("Which names", "Volatility", pc(c["iv_max"]))
        T("Which names", "Shock", f"last {c['shock_lookback']} sessions", f"{c['shock_em_week']} times", pc(c["shock_iv_rise"]), "20-day low")
        T("Which names", "High for the name", f"rank of {c['ivr_min']}", f"{c['ivr_min_days']} days", "200 days")
        T("The trade", "Expiry", f"{c['dte'][0]} to {c['dte'][1]} days")
        T("The trade", "Sold strikes", f"{c['range_em'][0]} to {c['range_em'][1]} expected moves")
        assert c["wing_pct"]["etf"] == c["wing_pct"]["stock"]
        T("The trade", "Width", f"{round(c['wing_pct']['etf'][0] * 100)} to {pc(c['wing_pct']['etf'][1])}")
        T("The trade", "Credit", f"{round(c['credit_wing'][0] * 100)} to {pc(c['credit_wing'][1])}")
        T("The trade", "Breakevens", f"{n(c['walls_em'])} expected move")
        T("The trade", "Easy to trade", f"{c['min_oi']} open contracts", pc(c["max_leg_spread"]))
        T("The trade", "Odds", pc(c["pop_min"]))
        assert c["decide_weekdays"] == (0, 2, 4) and c["retrace"] is None and c["ema_cross_lookback"] is None and c["cover_min"] is None and c["etf_first"]
        T("How many", "Days", "Monday, Wednesday and Friday")
        T("How many", "Limits", f"{c['per_week']} new trades a week", f"{c['max_open']} open", f"{c['per_expiry']} with the same expiry")
        assert c["per_sector"] == 1 and c["sector"]["GLD"] == c["sector"]["SLV"] == c["sector"]["GDX"] == c["sector_extra"]["NEM"]
        assert c["tp_frac"] == 0.25 and c["stop_frac"] is None
        T("Getting out", "Take profit", "quarter of the credit"); T("Getting out", "Stop", "None"); T("Getting out", "Planned exit", f"{c['exit_dte']} days before expiry")
        fee = P._ic_fees_real({"long_put": 1, "short_put": 2, "short_call": 3, "long_call": 4})
        T("The test", "Prices", f"${fee:.2f}", "a quarter of each option's spread"); assert P.IC["slip"] == 0.25
        T("The test", "Start", str(int(c["start"][8:])), c["start"][:4])
    has(rules, "condor_v2", "The trade", "Costs", pc(-P.CONDOR_V2["ev_floor"]))
    o = P.CONDOR_V3["own_ev"]; assert P.CONDOR_V3["earnings"] == "after_expiry" and "earnings" not in P.CONDOR_V2
    has(rules, "condor_v3", "Only in V3", "Costs", f"most {pc(-P.CONDOR_V3['ev_floor'])}", pc(-P.CONDOR_V2["ev_floor"]))
    has(rules, "condor_v3", "Only in V3", "Own moves", f"{o['years']} years", pc(o["min"]))
    has(rules, "condor_v3", "Only in V3", "Bigger moves", f"{o['harsh']} times"); assert o["harsh_min"] == 0
    has(rules, "condor_v3", "Only in V3", "Price history", o["min_closes"])
    has(rules, "condor_v3", "Only in V3", "Earnings", "expire before the company's next report")


def test_grenade_rules(rules):
    g = P.GRENADE; T = lambda a, b, *p: has(rules, "earn_fly", a, b, *p)
    T("Which reports", "In the price", f"{g['move_min'] * 100}%"); T("Which reports", "More than usual", f"last {g['reports'][1]}", f"least {g['reports'][0]}"); assert g["over_usual"] == 1.0
    T("The trade", "Width", f"{n(g['wings'])} expected report moves"); T("The trade", "Expiry", f"{g['expiry_after'][0]} to {g['expiry_after'][1]} days")
    T("The trade", "Costs", pc(g["cost_max"])); T("The trade", "Easy to trade", g["min_oi"])
    T("In and out", "Out", "A week"); assert g["hold_days"] == 7
    T("How many", "Limits", f"{g['per_week']} a week", f"{g['max_open']} open"); T("The test", "Start", "4 January 2027"); assert g["start"] == "2027-01-04"


def test_phoenix_picks_rules(rules):
    c = P.IC; T = lambda a, b, *p: has(rules, "proposed", a, b, *p)
    T("The trade", "Expiry", f"{c['dte_min']} to {c['dte_max']} days", f"Up to {c['tiers'][0][1]} days")
    T("The trade", "Sold strikes", f"{round(c['short_delta_ic'][0] * 100)} to {round(c['short_delta_ic'][1] * 100)} delta", f"{round(c['ic_max_delta_gap'] * 100)} delta"); assert c["short_delta_vert"] == c["short_delta_ic"]
    T("The trade", "Bought strikes", f"{round(c['long_delta_any'][0] * 100)} to {round(c['long_delta_any'][1] * 100)} delta")
    T("The trade", "Credit", pc(c["min_credit_width"])); assert c["min_credit_width_vertical"] == c["min_credit_width"]
    T("The trade", "Easy to trade", pc(c["max_leg_spread"]), pc(c["max_spread_of_credit"]), f"${c['min_short_bid']}"); T("The trade", "Biggest loss", f"${c['risk_per_trade']:,}")
    T("Getting out", "Planned exit", "{}, {} or {} days".format(*c["exits"]), f"{c['min_hold_days']} days after")


def test_mme_and_s5_rules(rules):
    m, s = C("mme_rules_v1_5_0.json"), C("s5_rules_v1_0.json")["arm"]; e, r, g = m["entry"], m["risk"], m["manage"]
    assert e["r03_min_em"] == e["r04_min_spacing_em"] == e["stop_em"] == m["spx"]["amber_em"] == 1 and e["band_em"] == g["r10_hold_em"] == 0.25 and m["entry_window_et"]["checks_et"] == [10, 11, 12, 13, 14, 15]
    assert e["r06_days_before_expiry"] == 3 and r["tiers_pct"] == [1.0, 1.5, 2.0] and r["total_cap_pct"] == 100 and r["qty_step"] == 0.1
    for t in ("B", "S5"):
        T = lambda a, b, *p: has(rules, t, a, b, *p)
        T("When it buys", "SPX", "more than 1 expected move"); T("When it buys", "The stock", "More than 1 expected move"); T("When it buys", "Buy zone", "a quarter of an expected move")
        T("When it buys", "Walls apart", "at least 1 expected move"); T("When it buys", "Earnings", f"next {e['r05_trading_days']} trading days"); T("When it buys", "Monthly expiry", "Tuesday to the Friday")
        T("How much", "Points", f"more than {n(e['points_stock_em'])} expected moves", f"at least {e['points_walls_em']}", f"SPX more than {n(e['points_spx_em'])}"); T("How much", "Risk", "1%", "1.5%", "2%")
        T("How much", "Wild stock", f"{n(r['em_pct_cap_for_1pct'])}%"); T("Getting out", "Open air", f"more than {n(g['r11_gap_em'])} expected moves"); T("Words", "Expected move", f"÷ {m['spx']['em_div']} × {m['spx']['em_scale']}")
        T("The test", "Costs", "$1 for a buy and a sell", "0.05%", "0.1%"); assert m["costs"]["buy"] + m["costs"]["sell"] == 1 and m["costs"]["slip"] == 0.0005 and m["costs"]["slip_gap"] == 0.001
    has(rules, "B", "How much", "Limits", f"{r['position_cap_pct']}%"); has(rules, "B", "Getting out", "In profit", "up 1R"); assert g["t1_trigger_r"] == g["t1_em"] == 1 and m["arms"]["B"]["trail"]
    has(rules, "B", "Getting out", "SPX turns amber", "a quarter of every open trade"); has(rules, "B", "Getting out", "SPX turns red", "everything is sold"); assert m["regime_cuts"]["amber_sell_pct"] == 25 and "B" not in m["regime_cuts"]["red_keep_arms"] + m["regime_cuts"]["exempt_arms"]
    has(rules, "B", "The test", "Length", f"{m['min_days']} to {m['max_days']} trading days", f"{m['min_trades_arm_b']} finished trades"); has(rules, "B", "The test", "Version", m["version"])
    has(rules, "S5", "Getting out", "First stop", f"{n(s['stop_atr'])} ATR"); has(rules, "S5", "Getting out", "Take profit", "twice the risk"); assert s["tp_r"] == 2 and s["trail_atr"] == s["stop_atr"] and not s["t1"] and not s["regime_cuts"] and s["position_cap_pct"] == 100
    has(rules, "S5", "The test", "Account", f"${s['account_step_usd']:,}"); assert s["account_step_when_flat"] and "after 50 closed" in C("s5_rules_v1_0.json")["review"] and "2027-05-31" in C("s5_rules_v1_0.json")["review"]


def test_wsp_rules(rules):
    w = C("wsp_rules_v1_3.json"); T = lambda a, b, *p: has(rules, "wsp", a, b, *p); u, t, b, e, s, k, a = (w[x] for x in ("universe", "trend", "box", "entry", "stop", "risk", "account"))
    T("What it trades", "Names", f"{u['top_n']} largest"); T("What it trades", "Big enough", f"${u['min_price']}", f"${u['min_dollar_volume'] // 10**6} million", f"${u['min_market_cap'] // 10**9} billion"); T("What it trades", "Calm", f"{n(u['max_atr_pct'])}%")
    T("What it trades", "Uptrend", f"{t['sma50_rising_days']} sessions", f"{t['sma200_rising_days']} sessions"); T("What it trades", "Not stretched", f"{t['max_stretch_atr']} ATR")
    T("The box", "Length", ", ".join(map(str, sorted(b["lengths"])[:-1])) + f" or {max(b['lengths'])} sessions"); T("The box", "Height", f"{n(b['max_height_atr'])} times", f"{b['atr_n']} sessions"); T("The box", "Quiet days", "twice"); assert b["max_bar_atr"] == 2 and b["max_mean_range_atr"] == 1
    T("When it buys", "Breakout", f"{n(e['max_above_box_pct'])}%"); T("When it buys", "Volume", f"{e['vol_min_x']} to {n(e['vol_max_x'])} times"); T("When it buys", "Stop", f"{n(s['max_pct'])}%"); T("When it buys", "Earnings", f"{w['earnings']['no_entry_days']} days"); assert w["earnings"]["unknown_blocks"] and w["light"]["size"]["NEGATIVE"] == "none"
    T("How much", "Risk", f"{n(k['pct'])}%"); T("How much", "Best setups", f"{n(k['aplus_pct'])}%", "twice"); assert k["aplus_vol_x"] == 2
    T("How much", "Limits", f"{a['max_positions']} trades", f"{a['max_per_sector']} per sector", f"{a['max_position_pct']}%"); T("How much", "Open risk", f"{a['max_open_risk_pct']}%"); T("How much", "Cash", "less than half"); assert a["min_share_of_plan"] == 0.5
    T("Getting out", "Stop", f"{s['below_box_atr']} ATR"); T("Getting out", "Trailing", f"{n(s['trail_from_r'])}R", f"{n(s['trail_atr'])} ATR"); c = w["costs"]; T("The test", "Costs", "$1 to buy", f"${c['sell']}", "half a cent", "0.05%", "0.1%"); T("The test", "Version", w["version"])


def test_a_wide_screen_uses_its_whole_width():
    """1 Jan 2027: the test's card was capped at 560 px, so a Mac showed a third of the page empty."""
    css = _between("/* Tests: the list, and one short page per test.", "/* the scorecard: a card per test")
    assert "560px" not in css and "max-width:720px" not in css and "container:tests/inline-size" in css and "@container tests (min-width:1060px)" in css
    assert "${tSide(p)}" in HTML and HTML.count("function tSide(p)") == 1 and 'data-tside="${l}"' in HTML
