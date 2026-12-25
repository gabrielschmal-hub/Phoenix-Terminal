"""The stock page's price loading, run with node on the real code of web/index.html (25 Dec 2026: PANW had no chart, and Smart money
stayed empty when a stock's filings arrived before its prices)."""
import json, shutil, subprocess
from pathlib import Path
import pytest
HTML = (Path(__file__).resolve().parents[1] / "web" / "index.html").read_text(encoding="utf-8")
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node not installed")


def cut(a, b):
    i = HTML.index(a); return HTML[i:HTML.index(b, i)]


def run(body):
    js = """
const wait=ms=>new Promise(z=>setTimeout(z,ms)); let asked=0, answer=null; const S={hist:{},mk:null,live:false}, MACRO_OF={}, location={origin:""};
const bars=n=>({chart:{daily:{d:Array.from({length:n},(_,i)=>new Date(Date.now()-(n-1-i)*864e5).toISOString().slice(0,10)),o:Array(n).fill(9),h:Array(n).fill(11),l:Array(n).fill(8),c:Array.from({length:n},(_,i)=>10+i/10),v:Array(n).fill(1)}}});
const OWN=()=>true, own=()=>S.own||(S.own={files:{},q:{},cx:{}}), fetch=async()=>{ await wait(5); return {ok:false}; };
const window={PXS:{fn:async()=>{ asked++; await wait(40); return answer; }}};
const PXCore={get:async()=>[]};
""" + cut("function ownFile(sym){", "function ownToday(") + cut("function histFor(t){", "const histBusy={};") + "(async()=>{" + body + "})().catch(e=>{ console.error(e); process.exit(1); });"
    r = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def test_everyone_who_asks_gets_the_prices_and_yahoo_is_asked_once():
    o = run("""answer=bars(60); const a=histFor("PANW"); await wait(20); const b=ownFile("PANW"), c=histFor("PANW");
      const [x,y,z]=await Promise.all([a,b,c]); console.log(JSON.stringify({x:x.bars.length,y:y.chart.daily.d.length,z:z.bars.length,asked}));""")
    assert o == {"x": 60, "y": 60, "z": 60, "asked": 1}


def test_a_stock_without_a_quote_shows_its_last_daily_close():
    o = run("""answer=bars(60); S.sym="PANW"; S.wl={}; const q=await ownQuote("PANW"); console.log(JSON.stringify({last:q.last,pct:+q.chg_pct.toFixed(2),eod:S.wl.PANW.eod}));""")
    assert o == {"last": 15.9, "pct": 0.63, "eod": True}


def test_no_prices_anywhere_is_an_answer_not_a_wait():
    o = run("""answer={error:"Yahoo HTTP 404"}; const h=await histFor("XXXX"); console.log(JSON.stringify({n:h.bars.length,loading:!!S.hist.XXXX.loading,q:await ownQuote("XXXX")}));""")
    assert o == {"n": 0, "loading": False, "q": None}
