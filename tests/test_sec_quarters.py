"""Quarters out of the SEC's filings: real filings of companies the first readers got wrong (1 Jan 2027)."""
import json, pathlib, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
FN = ROOT / "supabase/functions"
CASES = json.loads((ROOT / "tests/fixtures_sec_quarters.json").read_text())
NODE = shutil.which("node")


def run(expr, **data):
    if not NODE:
        pytest.skip("node is not installed")
    code = (f'const M=await import({json.dumps((FN / "_shared/quarters.ts").as_uri())}); const D={json.dumps(data)};'
            f'console.log(JSON.stringify((()=>{{{expr}}})()));')
    r = subprocess.run([NODE, "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], capture_output=True, text=True, timeout=60)
    if "bad option" in r.stderr or "ERR_UNKNOWN_FILE_EXTENSION" in r.stderr:
        pytest.skip("this node cannot read TypeScript")
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout)


def facts(tk):
    return {k: {"units": {"USD": [dict(zip(("start", "end", "val", "filed", "form"), x)) for x in v]}} for k, v in CASES[tk].items()}


def revenue(tk):
    return {k: round(v / 1e9, 3) for k, v in run("return Object.fromEntries([...M.revenueOf(D.g,D.t)].map(([k,q])=>[k,q.val]))", g=facts(tk), t=tk).items()}


def gaps(q):
    e = sorted(q)
    return run("return D.e.slice(1).map((x,i)=>(Date.parse(x)-Date.parse(D.e[i]))/864e5).filter(x=>x>130)", e=e)


def test_costco_has_its_16_week_quarter_and_a_right_year():
    q = revenue("COST")
    assert q["2025-08-31"] == 86.156 and q["2026-08-30"] == 95.723 and gaps(q) == []
    assert run('return M.lastTwelve(D.g,["NetIncomeLoss"],"2026-11-22")', g=facts("COST")) == 9739000000


def test_a_report_missing_at_the_sec_is_worked_out_from_the_nine_months():
    q = revenue("DOW")
    assert q["2026-06-30"] == 12.092 and gaps(q) == []


def test_full_year_numbers_are_never_shown_as_a_quarter():
    q = revenue("LHX")
    assert q["2025-01-03"] == 5.523 and q["2026-01-02"] == 5.648
    assert max(revenue("FIX").values()) < 4 and min(revenue("FIX").values()) > 1      # was -4.624


def test_a_restated_year_after_a_spin_off_is_not_mixed():
    assert revenue("SPGI")["2025-12-31"] == 3.916                                      # was 5.219


def test_a_bank_is_measured_on_all_its_revenue():
    assert revenue("AXP")["2026-03-31"] == 18.907 and revenue("HBAN")["2026-03-31"] == 2.573


def test_the_year_is_right_even_when_two_quarters_are_missing():
    q = revenue("CAH")
    assert "2026-03-31" not in q and "2026-06-30" not in q                            # two unknown quarters are never guessed
    assert run('return M.lastTwelve(D.g,["Revenues"],"2026-09-30")', g=facts("CAH")) == 257752000000


def profit(tk):
    return {k: round(v / 1e9, 3) for k, v in run("return Object.fromEntries([...M.profitOf(D.g)].map(([k,q])=>[k,q.val]))", g=facts(tk)).items()}


def test_after_a_sale_or_spin_off_both_numbers_count_the_same_way():
    b = revenue("BAC")
    assert b["2024-12-31"] == 25.347 and b["2025-12-31"] == 28.367                    # was 31.18: a restated year minus nine months that weren't
    assert revenue("OXY")["2025-12-31"] == 5.112                                       # was 1.752
    assert revenue("HON")["2025-09-30"] == 9.437                                       # the version that fits its neighbours, not 4.929 after the spin-off
    yoy = run("const Q=M.revenueOf(D.g);return [...Q.values()].filter(q=>q.end>='2026-07').map(q=>[q.end,Math.round(M.yearOn(q,Q)*10)/10,M.yearBefore(q,Q).step])", g=facts("HON"))
    assert yoy == [["2026-09-30", 1.3, True]]                                          # against the same company a year earlier, not -47%


def test_a_quarter_that_cannot_be_worked_out_stays_empty():
    u = run("const u=[];const Q=M.revenueOf(D.g,'',undefined,u);return [u,[...Q.keys()]]", g=facts("MSGE"))
    assert "2026-06-30" in u[0] and "2026-06-30" not in u[1] and "2026-03-31" in u[1]
    R = [row("2025-12-31", 11), row("2026-03-31", 12), row("2026-09-30", 15)]
    assert run("return M.withYahoo({quarters:D.R,unsure:['2026-06-30']},D.Y)", R=R, Y=[row("2026-03-31", 12), row("2026-06-30", 13)]) is None


def test_slips_inside_a_filing():
    assert profit("HRB")["2025-03-31"] == 0.722                                        # the autumn's loss stood there a second time under the spring's dates
    assert profit("UHAL")["2025-12-31"] == -0.037                                      # a loss filed without its minus
    assert profit("AMSC")["2026-03-31"] == 0.005                                       # six months filed a second time as nine
    assert "2026-09-30" in revenue("FDX") and revenue("FDX")["2026-09-30"] == 22.855   # not the four months of its new calendar


def test_months_are_never_counted_twice_when_a_fiscal_year_moves():
    e = run("return M.inTurn(M.revenueOf(D.g))", g=facts("FDX"))
    assert e[-5:] == ["2025-08-31", "2025-11-30", "2026-02-28", "2026-05-31", "2026-09-30"]      # its restated July to September 2025 stays out
    assert run("const Q=M.revenueOf(D.g);return Math.round(M.yearOn(Q.get('2026-09-30'),Q)*10)/10", g=facts("FDX")) == 11.9      # and is still what growth is measured against


def test_the_right_label_counts():
    assert revenue("PLXS")["2026-04-04"] == 1.164 and revenue("CPT")["2026-09-30"] == 0.381
    assert revenue("WMB")["2025-03-31"] == 3.048                                       # hedging losses come off the total: it is not too small
    assert revenue("TAP")["2025-03-31"] == 2.304                                       # without the excise tax, as it reports
    assert profit("THC")["2026-09-30"] == 1.0                                          # without the partners' part


def row(q, rev, ni=1.0, **k):
    return {"q": q, "revenue_B": rev, "net_income_B": ni, "rev_qoq": None, "rev_yoy": None, **k}


def test_growth_and_pe_need_neighbouring_quarters():
    R = [row("2025-09-30", 10), row("2025-12-31", 11), row("2026-03-31", 12), row("2026-09-30", 15)]
    f = run("return M.finish({mcap_B:100,pe:99,quarters:D.R})", R=R)
    assert f["pe"] is None and f["ttm_ni_B"] is None and f["holes"] == ["2026-06-30"] and f["quarters"][-1]["rev_qoq"] is None
    f = run("return M.withYahoo(M.finish({mcap_B:100,quarters:D.R}),D.Y)", R=R, Y=[row("2026-03-31", 12.1), row("2026-06-30", 13.2, 2.0)])
    assert "holes" not in f and f["pe"] == 20 and f["quarters"][3]["src"] == "Yahoo" and f["quarters"][3]["rev_qoq"] == 10


def test_yahoo_only_fills_when_it_agrees_with_the_filings():
    R = [row("2025-12-31", 11), row("2026-03-31", 12), row("2026-09-30", 15)]
    assert run("return M.withYahoo({quarters:D.R},D.Y)", R=R, Y=[row("2026-03-31", 22), row("2026-06-30", 23)]) is None


def test_both_copies_of_the_reader_are_the_same():
    assert (FN / "sec_data/index.ts").read_text() == (FN / "sec_data_fin/index.ts").read_text()


def test_reports_kept_under_a_partners_number_are_found():
    """NextEra's reports since spring 2026 stand under Florida Power & Light only; what the partner files about itself stays out."""
    def fact(s, e, v, a, filed):
        return {"start": s, "end": e, "val": v, "accn": a, "filed": filed, "form": "10-Q"}
    names = ["Revenues", "NetIncomeLoss", "OperatingIncomeLoss", "ProfitLoss", "InterestExpense", "IncomeTaxExpenseBenefit", "GrossProfit", "Depreciation", "CostOfRevenue"]
    main, partner = {}, {}
    for n in names:
        main[n] = {"units": {"USD": [fact("2025-04-01", "2025-06-30", 100, "a1", "2025-07-25"), fact("2026-01-01", "2026-03-31", 110, "a2", "2026-04-25")]}}
        partner[n] = {"units": {"USD": [fact("2025-04-01", "2025-06-30", 100, "b1", "2026-07-25"), fact("2026-04-01", "2026-06-30", 120, "b1", "2026-07-25"),     # the joint report
                                        fact("2025-04-01", "2025-06-30", 40, "b2", "2026-07-26"), fact("2026-04-01", "2026-06-30", 45, "b2", "2026-07-26")]}}       # its own
    out = run("const r=M.adopt({facts:{'us-gaap':D.a}},{facts:{'us-gaap':D.b}});return [...M.quartersOf(r.facts['us-gaap'],['Revenues']).values()].map(q=>[q.end,q.val])", a=main, b=partner)
    assert sorted(out) == [["2025-06-30", 100], ["2026-03-31", 110], ["2026-06-30", 120]]
    strange = {n: {"units": {"USD": [f for f in c["units"]["USD"] if f["accn"] == "b2"]}} for n, c in partner.items()}
    assert run("return M.adopt({facts:{'us-gaap':D.a}},{facts:{'us-gaap':D.b}})", a=main, b=strange) is None


def test_a_moved_fiscal_year_is_no_missing_quarter():
    R = [row("2025-07-31", 8), row("2025-10-31", 8.1), row("2026-03-31", 7.5, moved=True), row("2026-06-30", 8.7)]
    f = run("return M.finish({mcap_B:100,quarters:D.R})", R=R)
    assert "holes" not in f and f["ttm_ni_B"] is None                                   # nothing is missing, but four quarters no longer make a year
    assert page("return [finGaps(D.r),finRows(D.r).length]", r=R) == [0, 4]


def test_yahoo_margins_that_mean_something_else_stay_out():
    R = [row("2025-12-31", 11, op_margin=50), row("2026-03-31", 12, op_margin=52), row("2026-09-30", 15, op_margin=51)]
    Y = [row("2025-12-31", 11, op_margin=30), row("2026-03-31", 12, op_margin=31), row("2026-06-30", 13, op_margin=29, net_margin=8)]
    q = run("return M.withYahoo({quarters:D.R},D.Y).quarters[2]", R=R, Y=Y)
    assert q["revenue_B"] == 13 and q["op_margin"] is None and q["net_margin"] == 8


# ---- the page: two sources joined, an empty place for a quarter nobody has, and the next earnings date ----
PAGE = (ROOT / "web/index.html").read_text()


def page(expr, **data):
    names = ("FIN_STEP", "finGaps", "finJoin", "finRows", "finLastQ", "finPick", "nextEarn")
    src = []
    for n in names:
        i = PAGE.index(f"const {n}=" if n == "FIN_STEP" else f"function {n}(")
        j = PAGE.index("\n", i)
        while n != "FIN_STEP" and PAGE[i:j].count("{") != PAGE[i:j].count("}"):
            j = PAGE.index("\n", j + 1)
        src.append(PAGE[i:j])
    if not NODE:
        pytest.skip("node is not installed")
    r = subprocess.run([NODE, "-e", "const S={};" + "\n".join(src) + f";const D={json.dumps(data)};console.log(JSON.stringify((()=>{{{expr}}})()))"], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout)


def test_page_fills_a_quarter_from_the_other_source():
    full = [row("2025-12-31", 11), row("2026-03-31", 12), row("2026-06-30", 13), row("2026-09-30", 15)]
    hole = {"quarters": [full[0], full[1], full[3]], "source": "SEC XBRL company facts"}
    assert [q["q"] for q in page("return finPick(D.a,D.b).quarters", a={"quarters": full[:3]}, b=hole)] == [q["q"] for q in full]
    other = [dict(q, revenue_B=q["revenue_B"] * 2) for q in full[:3]]                 # other money, other meaning: never mixed
    assert len(page("return finPick(D.a,D.b).quarters", a={"quarters": other}, b=hole)) == 3
    assert [x["q"] for x in page("return finRows(D.r).filter(x=>x.none)", r=hole["quarters"])] == ["2026-06-30"]


def test_next_earnings_date_falls_back_when_the_calendars_has_passed():
    q = "S.earn={next_dates:{LOW:'2026-11-18',AAA:'2999-01-02'},next_hour:{AAA:'amc'}};S.ern={LOW:{next:{d:'2999-02-24',when:'bmo'}},AAA:{next:{d:'2999-03-01',when:'bmo'}}};return [nextEarn('LOW'),nextEarn('AAA'),nextEarn('ZZZ')]"
    low, aaa, zzz = page(q)
    assert low["d"] == "2999-02-24" and low["h"] == "bmo" and aaa["d"] == "2999-01-02" and aaa["h"] == "amc" and zzz is None
