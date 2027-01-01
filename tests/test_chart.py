"""The stock chart: earnings dates matched to quarters, and the view staying put on a price refresh."""
import json, pathlib, re, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHART = (ROOT / "web/chart.js").read_text()
PAGE = (ROOT / "web/index.html").read_text()
FN = (ROOT / "supabase/functions/_shared/quarters.ts").read_text() + (ROOT / "supabase/functions/tk_extra/index.ts").read_text()
NODE = shutil.which("node")


def node(code):
    if not NODE:
        pytest.skip("node is not installed")
    r = subprocess.run([NODE, "--input-type=module", "-e", code], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout)


def edge(call):
    """The edge function's own helpers, run on their own (no network, no database)."""
    src = re.sub(r"^import .*$", "", FN, flags=re.M).replace("Deno.serve(", "(()=>{})(")
    src = "const createClient=()=>({}), Deno={env:{get:()=>''}};" + re.sub(r"^export ", "", src, flags=re.M)
    out = node('import * as M from "node:module"; const f=M.stripTypeScriptTypes; if(!f) console.log(\'"skip"\'); else '
               f'console.log(JSON.stringify(new Function(f({json.dumps(src)})+";return {{v:" + {json.dumps(call)} + "}};")()));')
    if out == "skip":
        pytest.skip("this node cannot read TypeScript")
    return out["v"]


def pick(filings):
    f = {k: [x[n] for x in filings] for n, k in enumerate(("form", "items", "filingDate", "reportDate", "acceptanceDateTime"))}
    f["accessionNumber"] = [f"0000000000-26-{n:06d}" for n in range(len(filings))]
    return edge(f"pickReports({json.dumps(f)})")


def test_earnings_date_is_the_results_filing_of_that_quarter():
    # newest first, as the SEC lists them; the 2 July and 2 October filings are Tesla-style delivery numbers
    out = pick([("8-K", "2.02,9.01", "2026-10-21", "2026-10-21", "2026-10-21T20:05:00.000Z"),
                ("8-K", "2.02,9.01", "2026-10-02", "2026-10-02", "2026-10-02T13:05:00.000Z"),
                ("10-Q", "", "2026-07-23", "2026-06-30", "2026-07-23T21:00:00.000Z"),
                ("8-K", "2.02,9.01", "2026-07-22", "2026-07-22", "2026-07-22T20:06:00.000Z"),
                ("8-K", "2.02", "2026-07-02", "2026-07-02", "2026-07-02T13:00:00.000Z"),
                ("8-K", "5.02", "2026-06-10", "2026-06-10", "2026-06-10T13:00:00.000Z")])
    assert [x["d"] for x in out][0] == "2026-07-22" and out[0]["end"] == "2026-06-30"
    assert not any(x["d"] == "2026-07-02" for x in out)
    assert out[0]["acc"].endswith("000003")          # the press release opened later is the one of this filing


def test_no_filings_gives_no_dates():
    assert pick([("4", "", "2026-10-21", "", "2026-10-21T20:05:00.000Z")]) == []


def test_a_call_before_sign_in_is_not_remembered():
    i = PAGE.index("kind:\"earn\""); assert 'e.code==="signed_out") delete S.ern[sym]' in PAGE[i:i + 400]


def test_chart_has_no_order_code():
    assert not re.search(r"placeorder|place_order|create_order|submitOrder", CHART, re.I)


def test_dark_mode_button_uses_a_colour_that_exists():
    rule = re.search(r"\.sinceOk\{[^}]*\}", PAGE).group(0)
    for v in re.findall(r"var\((--[\w-]+)\)", rule):
        assert re.search(re.escape(v) + r"\s*:", PAGE), v + " is never set"


def fact(start, end, val, filed="2026-10-30", form="10-Q"):
    return {"start": start, "end": end, "val": val, "filed": filed, "form": form}


def test_last_quarter_is_the_year_minus_nine_months_and_splits_are_undone():
    usd = lambda v: {"units": {"USD": v}}
    cf = {"facts": {"us-gaap": {
        "Revenues": usd([fact("2025-01-01", "2025-09-30", 300e9), fact("2025-07-01", "2025-09-30", 110e9), fact("2025-01-01", "2025-12-31", 420e9, form="10-K"), fact("2024-01-01", "2024-03-31", 80e9)]),
        "NetIncomeLoss": usd([fact("2025-07-01", "2025-09-30", 20e9), fact("2024-01-01", "2024-03-31", 10e9)]),
        "NetCashProvidedByUsedInOperatingActivities": usd([fact("2025-07-01", "2025-09-30", 30e9)]), "PaymentsToAcquirePropertyPlantAndEquipment": usd([fact("2025-07-01", "2025-09-30", 12e9)]),
        "WeightedAverageNumberOfDilutedSharesOutstanding": {"units": {"shares": [fact("2025-07-01", "2025-09-30", 10e9)]}},
        "EarningsPerShareDiluted": {"units": {"USD/shares": [fact("2025-07-01", "2025-09-30", 2.0), fact("2024-01-01", "2024-03-31", 10.0)]}}}}}
    q = {x["end"]: x for x in edge(f"pickQuarters({json.dumps(cf)})")}
    assert q["2025-12-31"]["rev"] == 120e9
    assert q["2025-09-30"]["fcf"] == 18e9 and q["2025-09-30"]["eps"] == 2.0
    assert q["2024-03-31"]["eps"] == 1.0             # $10 a share before a 10 for 1 split


def test_the_press_release_is_exhibit_99_1_and_only_from_the_sec():
    row = lambda t, h: f'<tr><td>1</td><td scope="row">{t}</td><td><a href="{h}">x</a></td><td scope="row">{t}</td></tr>'
    a = "/Archives/edgar/data/1/2/"
    assert edge("pickExhibit(" + json.dumps(row("8-K", a + "f.htm") + row("EX-99.2", a + "b.htm") + row("EX-99.1", a + "a.htm")) + ")") == a + "a.htm"
    assert edge("pickExhibit(" + json.dumps(row("EX-99.1", "https://example.com/a.htm")) + ")") is None


def test_reports_join_filings_quarters_and_expectations():
    js = (ROOT / "web/earn.js").read_text()
    out = node("globalThis.window={PXChart:{earnMove:()=>-7}};globalThis.document={};" + js + """
      const R=window.PXEarn.reports({rows:[{d:'2026-10-21',end:'2026-09-30',eps:7.4,est:6.5},{d:'2026-10-21',end:'2026-09-30'},{d:'bad'}],fin:[{q:'2026-09-30',revenue_B:64.6,op_margin:20,net_income_B:9.9,rev_yoy:26.1}],facts:[{end:'2025-09-30',rev:51.2e9},{end:'2026-09-30',rev:64.6e9,eps:3.83}],daily:[{t:0},{t:1}]}); console.log(JSON.stringify(R));""")
    assert len(out) == 1 and out[0]["x"]["eps"] == 3.83 and out[0]["eps"] == 7.4 and out[0]["move"] == -7
    assert round(out[0]["yoy"]) == 26 and round(out[0]["x"]["op"] / 1e9, 1) == 12.9


def test_drawings_are_kept_and_no_file_from_a_filing_runs():
    assert "st.measure" not in CHART and "MEM[st.sym]" in CHART
    js = (ROOT / "web/earn.js").read_text()
    assert "script,style" in js and "srcdoc" not in js


def test_foreign_currency_and_a_shares_never_show_as_dollars_per_share():
    assert "/^(20|40)-F/" in FN and '"BRK.B": 1500' in FN


def test_gamma_rows_stand_on_round_prices_and_lose_nothing():
    i = CHART.index("const niceStep="); src = CHART[i:CHART.index("window.PXStrikes", i)]
    out = node(src + """const R=[]; for(let k=7375;k<=7425;k+=5) R.push({K:k,c:1,p:-2}); const b=binStrikes(R,50);
      console.log(JSON.stringify({b,steps:[46.7,5.6,2.2,.17,1.2].map(niceStep),half:binStrikes([{K:142.5,c:4,p:-2}],5)}))""")
    assert [r["K"] for r in out["b"]] == [7350, 7400, 7450]
    assert sum(r["c"] for r in out["b"]) == 11 and sum(r["p"] for r in out["b"]) == -22
    assert out["b"][0]["c"] == out["b"][2]["c"] == 0.5            # 7,375 and 7,425 lie halfway and count half on either side
    assert out["steps"] == [50, 10, 5, 0.5, 2]
    assert [(r["K"], r["c"]) for r in out["half"]] == [(140, 2), (145, 2)]


def test_every_gamma_view_uses_the_same_step():
    i = CHART.index("const niceStep="); src = CHART[i:CHART.index("window.PXStrikes", i)]
    out = node(src + """const S=(a,z,g)=>{ const r=[]; for(let k=a;k<=z;k+=g) r.push({K:k,c:1,p:-1}); return r; };
      console.log(JSON.stringify([gexStep(S(6600,8200,5),7400,44.5),gexStep(S(300,385,2.5),343.4,3.3),gexStep(S(925,1175,5),1051,14.3),gexStep(S(10,16,.5),12.98,.35),gexStep(S(500,900,5),729,10),gexStep(S(655,795,2.5),727.25,11.99),gexStep(S(80,96,.5),87.7,4.44)]))""")
    assert out == [50, 5, 10, 0.5, 5, 5, 2]
    html = (ROOT / "web/index.html").read_text(encoding="utf-8")
    assert html.count("PXStrikes.gexStep(") == 2 and "gexStep(g.rows" in CHART        # phone card, MME graph, panel beside the chart


def test_a_stock_never_borrows_another_price():
    """29 Dec 2026: META was drawn around a sample price of 612 and AXP around the stock before it."""
    html = (ROOT / "web/index.html").read_text(encoding="utf-8")
    assert "S.spot = S.wl[sym]?.last || (OWN()?+(own().q[sym]||{}).last||0:" in html
    assert "spot:+r0.spot||S.spot,label:" in html and "spot:S.spot||(S.wl[sym]||{}).last||d.spot" in html


def test_the_earnings_card_waits_for_the_mouse():
    """1 Jan 2027, "I'm not able to click it as it disappears": the card opens beside its day, stays half a second after the mouse has left the day and for
    as long as the mouse is on it, and a click keeps it. A finger works as before: then the card goes with the crosshair."""
    assert "if(st._ms) st._evT=setTimeout(off,500); else off();" in CHART and "if(st._evTap||st._evIn) return;" in CHART
    assert 'if(e.pointerType==="mouse") chart.eventHeld(true);' in CHART and 'if(e.pointerType==="mouse") chart.eventHeld(false);' in CHART
    leave = CHART[CHART.index('cv.addEventListener("pointerleave"'):]; leave = leave[:leave.index("\n")]
    assert "evLeave()" in leave and "pickEvent(null)" not in leave                 # leaving the chart for the card does not close it at once
    assert "card.style.left=q.mouse&&" in CHART and 'e?e.d:""].join("|")' in CHART  # beside its day, also for the next report, which has no bar


def test_one_price_line_over_the_chart_and_the_gamma_panel():
    """1 Jan 2027, "one line of the spot price across both chart and gex": one price, one style, from the candles to the end of the gamma bars, and its tag
    stays on the line while the tags of near levels make room."""
    assert CHART.count("priceLine(") == 4 and "priceLine(L.l,X1,now,C)" in CHART and "priceLine(X1,W-gexW(),now,C)" in CHART and "priceLine(x0,W,now,C)" in CHART
    assert "yOf(g.spot)" not in CHART                                              # the panel no longer draws a price of its own
    fn = CHART[CHART.index("  function spread(items"):CHART.index("  /* GEX by strike: a panel right")]
    ar = CHART[CHART.index("  function around(items"):CHART.index("  /* labels that would sit on top")]
    got = node("const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));" + fn + ar + """
      const T=(...a)=>a.map(([t,y,pr])=>({txt:t,y,pr:pr||1})), R=(A)=>Object.fromEntries(around(A,18,10,300).map(o=>[o.txt,o.y]));
      console.log(JSON.stringify([R(T(["470",100],["460",112],["now",106,9])),R(T(["a",105],["b",104],["now",106,9],["far",250])),R(T(["a",12],["now",14,9])),R(T(["a",50],["now",900,9]))]));""")
    assert got[0] == {"now": 106, "470": 88, "460": 124} and got[1] == {"now": 106, "a": 88, "b": 70, "far": 250}
    assert got[2] == {"now": 14} and got[3] == {"a": 50}                            # no room at the edge: the price wins; price off the chart: as before


def test_the_averages_take_any_colour():
    """1 Jan 2027, "be able to change the colors of the MA to what we want": a dot per average in the chart settings, kept on the device."""
    for k in ("sma20", "sma50", "sma200", "ema21", "vwap"):
        assert f'lcol("{k}",C)' in CHART and f'lc("{k}")' in CHART, k
    assert 'data-mpick="${k}"' in CHART and "setLineColor(k,c)" in CHART and 'localStorage.setItem("pxt_macol"' in PAGE
    assert "/^(#[0-9a-f]{6}|ink)$/i.test(q[k])" in PAGE                             # only a colour is ever read back into the page


def test_the_large_chart_stays_inside_the_window():
    """1 Jan 2027, "dont let it go actually fullscreen but just on the webapp": a layer over the page on every device, never the browser's own full screen."""
    earn = (ROOT / "web/earn.js").read_text()
    for src in (PAGE, CHART, earn):
        assert "requestFullscreen" not in src and "fullscreenElement" not in src
    assert 'function fsIs(){ return $("chartBox").classList.contains("max"); }' in PAGE and "html.fsOn .modal{z-index:120}" in PAGE
    assert 'fsEsc=fsIs()&&!$("modal").classList.contains("show")&&$("qs").hidden; },true)' in PAGE     # Esc closes a window on top of it first
