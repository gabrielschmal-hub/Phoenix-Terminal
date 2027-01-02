"""The Orders card of Mission Control (2 Jan 2027): which order is needed now, for how many shares, and that nothing on the page can send one.
Takes the card's own code out of web/index.html and runs it in node. Run: python -m pytest tests/test_orders_page.py -q"""
import json, os, re, subprocess, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = open(os.path.join(ROOT, "web", "index.html"), encoding="utf-8").read()
CARD = PAGE[PAGE.index("/* ================= Orders for IBKR and what you bought"):PAGE.rindex("}\n</script>")]
STUB = """
const NOW=Date.parse("2027-01-04T18:41:30Z"); Date.now=()=>NOW; globalThis.localStorage={getItem:()=>null,setItem:()=>{}}; globalThis.window={}; globalThis.document={addEventListener(){},querySelector(){},querySelectorAll(){return []}};
const S={pfAcct:"gabriel",tab:"x",px:{trades:[],at:1},wsp:{trades:[]},book:[],wl:{}}; const MM_ARM={B:{n:"MME"},S5:{n:"S5"}}, NYSE_SHUT=new Set(), num=v=>v==null||v===""?null:+v, esc=s=>String(s), f2=(v,d=2)=>v==null?"--":(+v).toFixed(d), f0=v=>String(Math.round(v)), usd0=v=>"$"+Math.round(v), cls=v=>v>0?"up":"dn";
const parseTs=s=>s?Date.parse(s):null, nyToday=()=>"2027-01-04", alertPx=t=>S.wl[t]??null, bookFor=a=>S.book.filter(b=>b.account===a&&b.body).map(b=>({...b.body,_status:b.status})), wspR=v=>v.toFixed(2)+"R", logoHtml=()=>"", tGroup=t=>"["+t+"]", mmSpx=()=>null, loadWsp=()=>{}; let ordersActionHtml, sxBriefs=()=>{}; const $=()=>null, toastMsg=()=>{};
const mme=(id,tk,o)=>({id,arm:"B",acct:10000,ticker:tk,d_open:"2027-01-04",status:"open",qty:9,stop:376.07,fill:386.57,entry:{decided_at:"2027-01-04T18:05:30Z",wall:385,band_hi:387.23,stop0:376.07},...o});
const own=(acct,key,tk,b,status="open")=>({id:"sig_"+acct+"_"+key.replace(":","_"),account:acct,status,ticker:tk,body:{ticker:tk,signal:key,entry:387,qty:2,current_stop:376.07,initial_stop:376.07,signal_stop:376.07,account_size:2000,setup:"MME",...b}});
const at=(px,t,b)=>{ S.wl={AVGO:px}; S.px.trades=t?[t]:[]; S.book=b?[b]:[]; const o=ordAll()[0]; return o?o.k:null; };
"""


def run(js):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
        f.write("(()=>{" + STUB + CARD + "\n" + js + "})()")
    r = subprocess.run(["node", f.name], capture_output=True, text=True); os.unlink(f.name)
    assert r.returncode == 0, r.stderr[:1500]
    return json.loads(r.stdout)


def test_the_order_follows_the_price_and_the_trade():
    out = run("""const t=mme(412,"AVGO"), m=(b,s)=>own("gabriel","mme:412","AVGO",b,s), T=x=>mme(412,"AVGO",x);
      console.log(JSON.stringify([at(386,t),at(387.23,t),at(387.96,t),at(384.9,t),at(null,t),at(386,T({d_open:"2026-12-31"})),at(386,T({acct:2000})),at(386,T({arm:"C"})),
        at(390,t,m()),at(390,T({stop:384.5}),m()),at(390,T({stop:384.5}),m({current_stop:384.5,signal_stop:384.5})),at(390,t,m({current_stop:375.5})),at(376,t,m()),at(390,T({status:"closed",exit_reason:"SPX RED at 10:00"}),m()),at(390,T({status:"closed",exit_reason:"stop"}),m()),
        at(400,t,m({target:399})),at(390,null,m()),at(390,t,m({exit_date:"2027-01-04",exit_price:392},"closed")),at(390,t,m({exit_date:"2027-01-02",exit_price:392},"closed")),at(386,t,own("aldemar","mme:412","AVGO",{}))]));""")
    assert out == ["buy", "buy", "wait", "off", "buy", None, None, None, "in", "move", "in", "in", "check", "sell", "check", "check", "in", "done", None, "buy"]


def test_shares_fit_the_account_and_the_ticket_fits_the_order():
    out = run("""S.wl={AVGO:386,XOM:163.3}; S.px.trades=[mme(412,"AVGO")]; S.wsp.trades=[{id:7,arm:"hourly",dry:false,ticker:"XOM",d_open:"2027-01-04",status:"open",fill:162.49,qty:15.3,stop:159.4,entry:{box_hi:162.1,at:"13:05",paid:162.41,acct:10000}}];
      S.book=[{id:"tr_1",account:"gabriel",status:"closed",ticker:"OKTA",body:{account_size:2000,entry:100,exit_price:110,qty:10}}]; const A=ordAll(), txt=h=>h.replace(/<[^>]+>/g," ").replace(/\\s+/g," "); const a=A.find(o=>o.tk==="AVGO"), x=A.find(o=>o.tk==="XOM");
      S.book.push(own("gabriel","mme:412","AVGO",{qty:1.8})); const i=ordAll().find(o=>o.tk==="AVGO");
      console.log(JSON.stringify([ordMoney(),a.qty,a.lim,x.qty,x.lim,ordHm(x.at),txt(ordTicket(a)),txt(ordTicket(i)),ordRes({entry:100,qty:2,initial_stop:95},110)]));""")
    money, qa, la, qx, lx, when, buy, held, res = out
    assert (money, qa, la) == (2100, 1.8, 387.23) and (qx, lx) == (3.2, 163.22) and when.endswith(":05")      # 9 and 15.3 shares on $10,000; WSP pays at most 0.5% above the signal
    assert "Order type Limit" in buy and "Time in force Day" in buy and "Stop loss attach as Stop, GTC 376.07" in buy and "Order type Stop" in held and "Time in force GTC" in held
    assert res == {"u": 20, "r": 2}


def test_the_card_never_talks_to_a_broker():
    assert not re.search(r"create_order|place_order|order_instruction|\bib\(", CARD)
    assert set(re.findall(r"PXS\.(?:rpc|fn)\(\"(\w+)\"", CARD)) == {"px_my_account", "px_my_trade"}
