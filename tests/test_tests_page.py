"""The Tests page (30 Dec 2026, Gabriel: "its just crazy messy"): one layout for every test, trades read by their own rules."""
import pathlib, re, subprocess, json
ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = (ROOT / "web/index.html").read_text(encoding="utf-8")
CORE = (ROOT / "web/px-core.js").read_text(encoding="utf-8")
PART = HTML[HTML.index("/* ================= Tests (30 Dec 2026"):HTML.index("/* ---------- Tests: WSP (28 Dec 2026).")]


def test_one_short_page_per_test():
    """30 Dec 2026, "a great simplification": the list of tests, then one page each with at most five trades; the rest opens in sheets."""
    assert "TSHOW=5" in PART and "function tPageHtml(p)" in PART and "function tSheet(k" in PART
    for page in ("function otPage(set)", "function mmPage()", "function wspPage()"):
        assert HTML.count(page) == 1, page
    for old in ("icTestHtml", "trkCard", "optTrackHtml", "scCard", "gtable", "allNames", "armSel", "tTabs(", "data-ottab", "data-mmtab"):
        assert old not in PART, old
    assert "data-wsptab" not in HTML and "wspHtml" not in HTML
    assert HTML.count("function renderTests(") == 1 and HTML.count("function renderPhoenix(") == 1 and "renderTests=(function" not in HTML


def test_an_open_trade_is_described_in_words():
    """30 Dec 2026, "the dot and bar can be a bit misleading": no drawing per trade, the distance to its limit in words instead."""
    for old in ("tBar(", "otBar(", "otMark", 'class="tbr"', ".tbr{", ".otb{"):
        assert old not in HTML, old
    js = PART[PART.index("const tPct="):PART.index("\n", PART.index("const tPct="))] + PART[PART.index("const otSay="):PART.index("const otLine=")]
    run = """const f2=(v,d=2)=>(+v).toFixed(d), OT_KIND={BFLY:"Butterfly"}, otK=v=>String(v), otPx=t=>t.p;""" + js + """
console.log(JSON.stringify([{p:671.26,sp:590,sc:680},{p:321.94,sp:310,sc:335},{p:129.58,sp:160,sc:null},{p:500.29,sp:null,sc:490},{p:731.54,sp:null,sc:765},{p:100.02,sp:null,sc:100.05},{p:null,sp:1,sc:2},{p:5,sp:null,sc:null,structure:"BFLY"}].map(otSay)));"""
    assert json.loads(subprocess.run(["node", "-e", run], capture_output=True, text=True, check=True).stdout) == [
        "1.3% below its 680 limit", "3.9% above its 310 limit", "19% past its 160 limit", "2.1% past its 490 limit",
        "4.4% below its 765 limit", "under 0.1% below its 100.05 limit", "No price yet", "Butterfly"]


def test_times_in_the_rules_are_real_times():
    """wspAt needs hours and minutes: at("10") printed "Invalid Date" in the MME rules."""
    assert not re.search(r'\bat\("\d+"\)', PART)


def test_a_trade_is_read_by_its_own_rules():
    """No made-up 50% checkpoints: the planned exit, take profit and stop are the ones Phoenix stored on the trade."""
    for f in ("model->'exits'", "model->'best_exit_dte'", "model->'take_profit'", "model->'stop_loss_frac'"):
        assert f in CORE and f in (ROOT / "supabase/migrations/20261201000300_terminal_views.sql").read_text(), f
    assert "TRK" not in PART and "profit:.5" not in HTML


def test_results_count_at_the_planned_exit():
    """The same choice as phoenix.py _ic_planned_exit, on every kind of trade, and a stale price is never called now."""
    js = PART[PART.index("const otCan=(t,v)=>"):PART.index("function otStat(role){")]
    run = """
const num=v=>v==null||v===""||!isFinite(+v)?null:+v, f2=(v,d=2)=>(+v).toFixed(d), OT_KIND={}, parseTs=s=>Date.parse(s); const icApply=()=>{};
const S={otQ:{A:{last:"100",quote_ts:new Date(Date.now()-864e5).toISOString()},B:{last:"90",quote_ts:"2026-08-27T20:00:00Z"}},ict:{trades:[
 {id:1,ticker:"A",status:"open",opened:"2026-11-06",expiry:"2027-01-15",dte:70,be:10,res:{18:430,25:524},l_pnl:507,legs:{short_put:95,short_call:105}},
 {id:2,ticker:"B",status:"open",opened:"2026-11-06",expiry:"2027-01-15",dte:70,be:25,res:{18:-5,25:-7},l_spot:80,legs:{short_call:85}},
 {id:3,ticker:"B",status:"closed",opened:"2026-10-28",expiry:"2026-11-28",dte:null,be:25,res:{10:1,18:2,25:3},legs:{short_put:85}},
 {id:4,ticker:"A",status:"closed",opened:"2026-12-08",expiry:"2027-01-15",dte:38,be:18,exits:[18],res:{18:200},out:["2026-12-28","his call"],legs:{short_put:101}},
 {id:5,ticker:"A",status:"pending",be:22,exits:[22]}]}};
""" + js + """
const R=otRows(); console.log(JSON.stringify(R.map(t=>[t.id,t.pe,t.done,t.pnl,t.outD,otOut(t),otFresh(t)])));"""
    r = json.loads(subprocess.run(["node", "-e", run], capture_output=True, text=True, check=True).stdout)
    assert r == [[1, 10, False, 507, "2027-01-05", False, True],      # still running: its exit day hasn't come
                 [2, 25, True, -7, "2026-12-21", False, False],       # finished at 25 days, a price from August isn't used (80 < 85)
                 [3, 18, True, 2, "2026-11-10", None, False],          # opened 31 days out: 25 would break the week's minimum hold, so 18
                 [4, 18, True, 200, "2026-12-28", True, True]]        # closed early by his own call, on his own day


def test_every_condor_test_shows_on_mission_control():
    assert 'OT_NOW=["condor_v3","condor_v2","earn_fly","coach","mine"]' in PART and "opt=otMiniHtml()" in HTML


def test_v2_and_v3_run_side_by_side_on_the_page():
    """31 Dec 2026, "keep both versions going to see which one is best"."""
    assert 'OT_TABS=["condor_v3","condor_v2","earn_fly","coach","proposed"]' in PART and "op=R?OT_TABS.map" in PART
    assert "condor_v3:[[" in PART and '/^(condor_v[23]|earn_fly)/.test(t.role)?kv("Stop","none")' in PART and "skipped" not in PART
    assert "x.ticker===t.ticker).length>1?OTN[t.role]:null" in HTML                             # the same stock in two tests: the row says which


def test_the_grenade_page_and_the_reports_it_only_follows():
    """1 Jan 2027: a butterfly's limits are its break-evens, and the followed reports have a list of their own and count nowhere."""
    assert 'otStat("earn_fly_log")' in PART and '["left","Other reports followed",f0(kn)]' in PART and "earn_fly:[[" in PART
    for name in ("OT_NOW", "OT_TABS", "OT_OLD"):
        assert "earn_fly_log" not in re.search(name + r"=\[(.*?)\]", PART).group(1)
    assert "sp:+L.short_put-(+t.credit||0),sc:+L.short_call+(+t.credit||0)" in PART
    assert 'otRow(t,t.role==="earn_fly"||' in HTML                                              # on Mission Control a grenade always says it is one


def test_the_payoff_matches_phoenix_and_the_coachs_card():
    """1 Jan 2027: the lines and breakevens of an open option trade. Phoenix's own mark (_ic_mark) of GLD 310/335 on 1 Jan was -85.61 at these
    quotes; Juri's card of 31 Dec has breakevens 312.20 and 352.90 on 29 Jan at mid prices (no spread, no fees)."""
    cut = lambda a, b: HTML[HTML.index(a):HTML.index(b, HTML.index(a))]
    js = cut("const ncdf =", "const npdf =") + cut("S.otC={};", "/* the profit and loss with the option prices of now")
    run = """const S={}, OWN=()=>true, window={}, num=v=>v==null||v===""||!isFinite(+v)?null:+v;
const RealDate=Date; globalThis.Date=class extends RealDate{ constructor(...a){ if(a.length) super(...a); else super(TODAY); } static now(){ return RealDate.parse(TODAY); } }; let TODAY="2027-01-01T12:00:00Z";
""" + js + """
const q=(rows)=>new Map(rows.map(([cp,K,bid,ask])=>[cp+K,{cp,K,bid,ask,iv:0}]));
const v2={ticker:"GLD",expiry:"2027-02-19",outD:"2027-02-01",cr:10.8,ml:1928.36,legs:{long_put:280,long_call:365,short_put:310,short_call:335}};
const none=icModel({...v2}).bex; S.otC["GLD|2027-02-19"]={got:1,spot:327.27,q:q([["P",280,1.14,1.21],["P",310,5.2,5.45],["C",335,9.75,10.05],["C",365,2.6,2.73]])}; const m=icModel(v2);
TODAY="2026-12-31T18:00:00Z"; S.otC["GLD|2027-02-19"]={got:2,spot:327.53,q:q([["P",290,1.97,1.97],["P",325,10.62,10.62],["C",340,8.37,8.37],["C",375,1.86,1.86]])}; const j=icModel({ticker:"GLD",expiry:"2027-02-19",outD:"2027-01-29",cr:15.16,ml:1984,legs:{long_put:290,long_call:375,short_put:325,short_call:340}});
const st={P290:{mid:1.97},P325:{mid:10.62},C340:{mid:8.37},C375:{mid:1.86}}; TODAY="2027-01-04T15:30:00Z"; S.otC["GLD|2027-02-19"]={got:3,spot:333,q:q([["P",290,.9,.9],["P",325,7.6,7.6],["C",340,9.6,9.6],["C",375,1.9,1.9]])}; const o=icModel({ticker:"GLD",expiry:"2027-02-19",outD:"2027-01-29",cr:15.16,ml:1984,dte:50,se:327.53,eq:st,legs:{long_put:290,long_call:375,short_put:325,short_call:340}});
console.log(JSON.stringify({none,pnl:+m.pnl.toFixed(2),through:+(m.now(327.27)-m.pnl).toFixed(2),max:+m.max.toFixed(2),j:j.be.map(x=>+x.toFixed(2)),jx:j.bex.map(x=>+x.toFixed(2)),jp:+j.pnl.toFixed(2),was:o.be0.map(x=>+x.toFixed(2)),is:o.be.map(x=>+x.toFixed(2)),up:+(o.now(334)-o.now(333)).toFixed(1)}));"""
    r = json.loads(subprocess.run(["node", "-e", run], capture_output=True, text=True, check=True).stdout)
    assert r["pnl"] == -85.61 and r["through"] == 0 and r["max"] == 1071.64
    assert abs(r["none"][0] - 299.28) < .02 and abs(r["none"][1] - 345.72) < .02          # strikes and credit, with the fees
    assert abs(r["j"][0] - 312.20) < .1 and abs(r["j"][1] - 352.90) < .1 and r["jx"] == [309.84, 355.16] and r["jp"] == 0
    # four days later: the breakevens of the start are kept next to those of now, and the result follows the stock price
    assert abs(r["was"][0] - 312.20) < .1 and abs(r["was"][1] - 352.90) < .1 and r["is"] != r["was"] and r["up"] != 0


def test_an_open_trade_follows_the_market():
    """1 Jan 2027, "make sure that the pnl graph moves accordingly and also the spot price": the minute refresh carries the open trade along."""
    assert "pxRefresh(); icTick(); }" in HTML
    tick = HTML[HTML.index("function icTick("):HTML.index("\n", HTML.index("icLoad(A,110e3)"))]
    assert 'PXCore.get("quotes",tk)' in tick and "icApply(); icShow();" in tick
    assert "Date.now()-(parseTs(q.quote_ts)||0)<35*6e4" in HTML      # never "Live" on a holiday
    core = (ROOT / "web" / "px-core.js").read_text(encoding="utf-8") if "ROOT" in globals() else open("web/px-core.js", encoding="utf-8").read()
    assert '"out","se","eq","pth"]' in core and "spot_entry,case when status='open' then entry_quotes end," in core


def test_the_scorecard_adds_closed_and_open():
    """1 Jan 2027, "add also the pnl not only closed but open": the line of a card is both together by day and ends on the big number."""
    a, b = HTML.index("const dayN=d=>"), HTML.index("/* a line starts at the left on the first day")
    T = [{"a": 10, "z": 14, "v": 100, "m": [[10, -20], [12, 50], [14, 90], [15, 999]]},      # closed on day 14: its result counts from then on
         {"a": 12, "z": None, "v": 33, "m": [[12, -10], [16, 20], [20, 77]]},                # open: the last point is the price of now, not today's mark
         {"a": 20, "z": None, "v": None, "m": []}]                                           # not priced yet: left out
    run = HTML[a:b] + "const T=" + json.dumps(T) + ";console.log(JSON.stringify([tDaily(T,20),tDaily([T[2]],20),dayN('2026-01-01'),dayN('2027-01-01')]))"
    r = json.loads(subprocess.run(["node", "-e", run], capture_output=True, text=True, check=True).stdout)
    assert r[0] == [[9, 0], [10, -20], [12, 40], [14, 90], [16, 120], [20, 133]] and r[1] is None and r[2:] == [0, 365]
    core = open("web/px-core.js", encoding="utf-8").read()
    assert 'PTH_ROLES = ["condor_v1","condor_v2","condor_v3","earn_fly","coach","proposed"]' in core


def test_v1_is_an_old_test_and_old_price_trades_count_nowhere():
    assert 'OT_OLD=["condor_v1",' in PART and 'condor_v1:"The first, strict condor rules. Stopped' in PART
    assert 'vd=R.filter(t=>t.status==="void").length' in PART and PART.count("otVoid(") == 2 and 'live:!done&&t.status==="open"' in PART


def test_an_impossible_price_is_left_out():
    """DIA, 21 Dec 2026: Phoenix marked +$4,045 on a condor that can earn $1,072 at most. The last good price counts, on the line and in the open profit."""
    a, b = HTML.index("const otCan=(t,v)=>"), HTML.index("function otRows(){")
    t = {"credit": 10.72, "max_loss_1": 1436.16, "l_pnl": 3870.78, "pth": [[351, -750], [354, 4045], [355, 3846], [358, 785]]}
    run = "const num=v=>v==null||v===''?null:+v;" + HTML[a:b] + "const t=" + json.dumps(t) + ";console.log(JSON.stringify([otGood(t),otGood({...t,l_pnl:-57.36}),otGood({...t,l_pnl:null,pth:null}),otCan(t,1072),otCan(t,-1436),otCan(t,-1600)]))"
    r = json.loads(subprocess.run(["node", "-e", run], capture_output=True, text=True, check=True).stdout)
    assert r == [{"pth": [[351, -750], [358, 785]], "l_pnl": 785}, {"pth": [[351, -750], [358, 785]], "l_pnl": -57.36}, {"pth": [], "l_pnl": None}, True, True, False]


def test_the_sector_line_of_the_day_comes_back_by_itself():
    """1 Jan 2027: one lost answer left the chart empty for half an hour, and on a holiday it would have drawn a flat line."""
    core = open("web/px-core.js", encoding="utf-8").read()
    day = core[core.index("  sector_day: {"):core.index("\n", core.index("  sector_day: {"))]
    assert "from prices_live where ticker='SPY'), now())" in day                       # the last day with a real price, not the last day on the calendar
    assert 'localStorage.setItem("pxt_sxday"' in HTML and "if(!S.sx.day) sxKept();" in HTML
    assert "S.sx.tries<4) setTimeout(" in HTML and "S.sx.tries&&S.sx.tries<12?20e3:" in HTML
    assert '"sectors",null,{fresh:!S.sx.P||' in HTML                                   # an empty answer isn't kept as the answer


def test_the_stock_header_on_a_computer():
    """1 Jan 2027, "make the numbers in the top part bigger ... the SPCX logo isnt updated and the name is not centered": name beside the middle of its logo, figures in even rows."""
    css = HTML[HTML.index("/* iPad and computer: the name next to"):HTML.index("#gexPhSvg{display:block")]
    assert "@media(min-width:701px)" in css and "#quote h1{display:flex;align-items:center" in css and "repeat(var(--qc,4)" in css
    assert "--qc:${n<6?n:Math.ceil(n/2)};--qn:${n}" in HTML and 'SPCX:"spacex.com"' in HTML
    logos = HTML[HTML.index("const LOGO_DOM={"):HTML.index("};", HTML.index("const LOGO_DOM={"))]
    names = [a or b for a, b in re.findall(r'(?:"([A-Z.]+)"|\b([A-Z]+)):"', logos)]
    assert len(names) == len(set(names)) > 380
