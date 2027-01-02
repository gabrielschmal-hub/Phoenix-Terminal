"""The sectors' line of the day (2 Jan 2027, Gabriel: "the daily charts for the sectors aren't loading"). The query was right and the answer wasn't: the
website's wrapper named the row t, this view has a column t, and Postgres then returned a bare list of tickers. Test pages answer with rows, so nothing showed."""
import json, pathlib, re, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = (ROOT / "web/index.html").read_text(encoding="utf-8")
CORE = (ROOT / "web/px-core.js").read_text(encoding="utf-8")
VIEWS = (ROOT / "supabase/migrations/20261201000300_terminal_views.sql").read_text(encoding="utf-8")
FN = (ROOT / "supabase/functions/universe_px/index.ts").read_text(encoding="utf-8")


def part(a, b):
    i = HTML.index(a)
    return HTML[i:HTML.index(b, i)]


def test_the_wrapper_returns_rows_whatever_the_columns_are_called():
    wrap = re.findall(r"execute 'select coalesce\(jsonb_agg\(to_jsonb\((\w+)\)\), ''\[\]''::jsonb\) from \(' \|\| q \|\| '\) (\w+)' into out", VIEWS)
    assert wrap == [("px_row_", "px_row_")] and "jsonb_agg(t), ''[]''" not in VIEWS
    body = VIEWS[VIEWS.index("q := case p_name"):VIEWS.index("else null end;")]
    assert "px_row_" not in body
    assert re.search(r"when 'sector_day' then.* q\.k t, ", body) and re.search(r"when 'sector_weeks' then.*sector t, ", body) and "*1000 t, last" in body      # the views it went wrong for


def test_the_line_of_the_day():
    js = part("const sxDayOk=", "function sxKept(") + "const SXN={};" + part("function sxLines(per,T){", "/* T: the lines in colour")
    run = """const OWN=()=>true, f=(a,b)=>Array.from({length:Math.floor((b-a)/STEP)+1},(_,i)=>a+i*STEP); let STEP=5;
const S={sx:{P:{},q:{SPY:{prev_close:100},XLK:{prev_close:50}},day:null}}, lastSessionDate=()=>"2026-12-31", nySession=()=>({k:"closed"}), sxOf=t=>({day:"2026-12-31",d1:t==="SPY"?-0.8:1.2});
const go=(p)=>{ S.sx.day={d:"2026-12-31",p}; const r=sxLines("d1",["SPY","XLK"]); return r&&[r.x.length,r.span,r.x[0],r.x[r.x.length-1],r.L.SPY[0],r.L.SPY[r.L.SPY.length-1],r.ticks.map(t=>t[0]),r.L.SPY.every(isFinite),r.L.XLK]; };
const five={SPY:f(0,390).map(m=>[m,100+m/100]),XLK:f(0,390).map(m=>[m,50])}; const a=go(five); STEP=1;
const b=go({SPY:f(0,390).map(m=>[m,100+m/100]),XLK:f(2,390).map(m=>[m,50])}), c=go({SPY:f(0,12).map(m=>[m,101]),XLK:[[0,50],[10,51],[12,51]]});
S.sx.day={d:undefined,p:{undefined:undefined}}; const gone=[sxDayOk(),sxMiss(),sxLines("d1",["SPY"])];
console.log(JSON.stringify([a.slice(0,8),b.slice(0,8),c,gone]));"""
    i = run.index("const go=")
    a, b, c, gone = json.loads(subprocess.run(["node", "-e", run[:i] + js + run[i:]], capture_output=True, text=True, check=True).stdout)
    assert a == [79, 78, "09:30 New York", "16:00 New York", 0, -0.8, [0, 30, 54, 78], True]            # stored every 5 minutes: 5-minute steps; it ends on the day's move
    assert b == [391, 390, "09:30 New York", "16:00 New York", 0, -0.8, [0, 150, 270, 390], True]       # a point a minute
    assert c[0] == 13 and c[1] == 390 and c[3] == "09:42 New York" and abs(c[8][5] - 1.0) < 1e-9          # twelve minutes after the open, and a gap is a straight line
    assert gone == [False, True, None]                                                                    # the old answer: not a day, so it is asked for again


def test_a_point_a_minute_from_the_exchanges_own_time():
    node = shutil.which("node")
    if not node or subprocess.run([node, "-e", 'process.exit(require("module").stripTypeScriptTypes?0:1)']).returncode:
        pytest.skip("this node cannot read TypeScript")
    src = FN[FN.index("const SECT = ["):FN.index("const newer = (")]
    run = src.replace("Record<string, Q>", "Record<string, any>") + """
const T=["SPY","XLK","XLF","XLV","XLY","XLC","XLI","XLP","XLE","XLU","XLRE","XLB"], got=(ts:string,qd:string,n=12)=>Object.fromEntries(T.slice(0,n).map((t,i)=>[t,{last:100+i,ts,qd}])), at=Date.parse;
const mon=got("2027-01-04T14:31:20Z","2027-01-04"), r=[sectorPoint(mon,at("2027-01-04T14:31:40Z")), sectorPoint(got("2026-12-31T21:00:00Z","2026-12-31"),at("2027-01-01T15:00:00Z")),
 sectorPoint(got("2027-01-04T14:29:50Z","2027-01-04"),at("2027-01-04T14:29:59Z")), sectorPoint(got("2027-07-06T20:00:00Z","2027-07-06"),at("2027-07-06T20:05:00Z")), sectorPoint(got("2027-01-04T15:00:00Z","2027-01-04",5),at("2027-01-04T15:00:10Z")), sectorPoint({},0)];
console.log(JSON.stringify(r.map(x=>x&&[x.d,x.m,Object.keys(x.px).length])));"""
    out = subprocess.run([node, "--input-type=module-typescript", "--experimental-strip-types", "-e", run], capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-600:]
    assert json.loads(out.stdout) == [["2027-01-04", 1, 12], None, None, ["2027-07-06", 390, 12], None, None]      # a holiday repeats the last session: no point
    assert "tier === \"top\") try {\n    const p = sectorPoint(got, t0);" in FN
    assert "from(\"prices_intraday\")" not in FN                                                          # the tests read that table: their prices stay 5 minutes apart


def test_an_answer_without_rows_is_an_error_not_data():
    assert 'throw {code:"bad_rows"' in CORE
