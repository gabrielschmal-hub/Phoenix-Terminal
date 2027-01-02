# Trips end to end: the real app against a real throwaway Postgres (never the live database).
# Needs http.server 8765 in web/, and a local database "w5" with 001 to 006 loaded (see HANDOVER). python3 tests/trips.py
import noclose
import asyncio, json, subprocess, uuid
from playwright.async_api import async_playwright
P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); print("  ok  " if ok else "  FAIL", n, "" if ok else str(x)[:300], flush=True)
class Pg:   # one psql session, as PostgREST would call it: role, claims, function
    def __init__(s): s.p = subprocess.Popen(["su", "postgres", "-c", "psql -q -At -d w5 -v VERBOSITY=verbose"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    def q(s, sql):
        m = uuid.uuid4().hex; s.p.stdin.write(sql + f"\n\\echo {m}\n"); s.p.stdin.flush(); out = []
        while True:
            l = s.p.stdout.readline().rstrip("\n")
            if l == m: return "\n".join(out)
            out.append(l)
    def rpc(s, fn, args, who):
        role = "authenticated" if who else "anon"; claims = json.dumps({"sub": who[0], "email": who[1]}) if who else ""
        lit = lambda v: "null" if v is None else "$z$" + (json.dumps(v) if isinstance(v, (dict,)) else str(v)) + "$z$"
        def arg(k, v): return f"{k} => array[{','.join(lit(x) for x in v)}]::{'uuid' if k == 'p_ids' else 'text'}[]" if isinstance(v, list) else f"{k} => {lit(v)}"
        o = s.q(f"begin; set local role {role}; select set_config('request.jwt.claims', $z${claims}$z$, true) as _; \\echo ---\nselect coalesce((select jsonb_agg(x) from public.{fn}({', '.join(arg(k, v) for k, v in args.items())}) x)::text, 'null');\ncommit;").split("---\n", 1)[-1]
        if "ERROR:" in o:
            l = [x for x in o.split("\n") if "ERROR:" in x][0].split("ERROR:")[1].strip(); code, msg = l.split(":", 1); return (403 if who else 401) if code == "42501" else 400, {"code": code, "message": msg.strip()}
        rows = json.loads(o.strip().split("\n")[0]); setof = fn in ("pw_my_plans", "pw_load", "pw_members")
        return 200, (rows or []) if setof else (rows[0] if rows else None)
A = ("00000000-0000-0000-0000-00000000000b", "bea@x.it"); B = ("00000000-0000-0000-0000-00000000000c", "carl@x.it")
META = lambda: {"settings": {"currency": "EUR"}, "accounts": [{"id": "a1", "name": "Current", "type": "checking", "onBudget": True}, {"id": "a2", "name": "Card", "type": "credit", "onBudget": True}], "groups": [{"id": "g1", "name": "Daily"}], "cats": [{"id": "c1", "group": "g1", "name": "Food"}, {"id": "c2", "group": "g1", "name": "Vacation"}, {"id": "c3", "group": "g1", "name": "Card payment", "ccAccount": "a2"}], "payees": {}}
async def main():
    pg = Pg(); pg.q("truncate wealth.plans, wealth.trips cascade;")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); lock = asyncio.Lock()
        async def person(who, w=390, h=844, start="signin"):
            c = await b.new_context(viewport={"width": w, "height": h}, locale="en-GB", timezone_id="Europe/Rome", service_workers="block"); g = await c.new_page(); await g.clock.set_fixed_time("2026-12-29T10:00:00+01:00"); g.errs, g.calls, g.off = [], [], False; g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            async def h_(r):
                u = r.request.url; fn = u.split("/")[-1].split("?")[0]
                if g.off: return await r.abort()
                if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": who[0], "email": who[1]}})
                signed = "authorization" in r.request.headers; g.calls.append(fn)
                async with lock: st, out = pg.rpc(fn, json.loads(r.request.post_data or "{}"), who if signed else None)
                await r.fulfill(status=st, body=json.dumps(out), content_type="application/json")
            await g.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await g.route("**/*.supabase.co/**", h_)
            await g.goto(start if start.startswith("http") else "http://localhost:8765/index.html#" + start, wait_until="commit"); return c, g
        async def signin(g, who):
            await g.wait_for_selector("#au-email"); await g.fill("#au-email", who[1]); await g.fill("#au-pw", "long enough"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_function("S.mode==='cloud'")
        # Bea signs in with a plan that has 1,000.00 in it
        for u in (A, B): pg.rpc("pw_accept", {"p_version": "2099-01-01"}, u)
        pid = pg.rpc("pw_create_plan", {"p_name": "Bea home", "p_currency": "EUR"}, A)[1]; pg.rpc("pw_save", {"p_plan": pid, "p_doc": "meta", "p_body": META(), "p_rev": 0}, A)
        pg.rpc("pw_save", {"p_plan": pid, "p_doc": "tx-2026-12", "p_body": {"list": [{"id": "s1", "date": "2026-12-01", "amount": 100000, "payee": "Salary", "cat": "rta", "account": "a1"}]}, "p_rev": 0}, A)
        ca, a = await person(A); await signin(a, A); await a.wait_for_selector("#bdBtn:not([hidden])")
        check("the budget's name is at the top", "Bea home" in await a.inner_text("#bdBtn")); await a.click("#bdBtn"); await a.wait_for_selector(".bd-l .tp-r"); t = await a.inner_text("#app")
        check("your budgets shows what's left to assign", "€1,000.00" in t and "Only you" in t, t)
        await a.click('[data-act=tpMake]'); await a.fill("#tp-n", "Sardinia"); await a.fill("#tp-w", "Paolo, Marta"); await a.click('[data-act=tpCreate]'); await a.wait_for_selector(".tp-hd h1"); check("a new trip opens with everyone in it", "You, Paolo and Marta" in await a.inner_text(".tp-hd"), await a.inner_text(".tp-hd"))
        async def add(g, title, amt, payer=None, off=(), mode=None, parts=None, day="2026-12-20"):
            await g.click("#fab"); await g.fill("#tx-t", title); await g.fill("#tx-a", amt); await g.fill("#tx-d", day)
            if payer: await g.select_option("#tx-p", label=payer)
            for n in off: await g.locator(".tp-p", has_text=n).locator("input").uncheck()
            if mode: await g.click(f'[data-act=tpMode][data-v={mode}]')
            for n, v in (parts or {}).items(): await g.locator(".tp-p", has_text=n).locator("input").fill(v)
            await g.click('[data-act=tpSave]'); await g.wait_for_selector(".sheet", state="detached"); await g.wait_for_timeout(150)
        await add(a, "Villa", "640"); t = await a.inner_text("#app"); check("640 split three ways: I'm owed the other two parts", "€426.6" in t, t)
        link = pg.q("select link from wealth.trips;"); tid = pg.q("select id from wealth.trips;")
        # Paolo has only the link
        url = await a.evaluate("tpUrl(TP.t)"); check("the link he shares goes through the page with the preview", url == "http://localhost:8765/t#t=" + link, url)
        cp, g = await person(None, start=url); await g.wait_for_selector(".tp-join h1"); check("and lands in the app, with one page in the history", g.url.startswith("http://localhost:8765/#t") or g.url.startswith("http://localhost:8765/#trip"), g.url); t = await g.inner_text("#app"); check("the link asks which name is his, without showing expenses", "Sardinia" in t and "Paolo" in t and "Villa" not in t and "640" not in t, t)
        check("no budget screens for a guest", not await g.is_visible("#pxlinks") and not await g.is_visible(".pxprof") and not await g.is_visible("#qsBtn") and not await g.is_visible("#hdBtn"))
        cf, f = await person(None, start="t=" + link); await f.wait_for_selector(".tp-join h1"); LG = "([l]) => window.LANG === l && window.PHOENIX_APP === 1"
        async def flag(l): await f.click("#pxnav .fl"); await f.click(f'#flm [data-v="{l}"]'); await f.wait_for_function(LG, arg=[l])
        await flag("it"); await f.wait_for_selector(".tp-join h1"); check("a guest taps the flag before joining: the invitation, in Italian", "Sardinia" in await f.inner_text("#app") and "Tu chi sei?" in await f.inner_text("#app"), await f.inner_text("#app"))
        await f.click('[data-act=tpJoin]:has-text("Marta")'); await f.wait_for_selector(".tp-e"); await flag("pt"); await f.wait_for_selector(".tp-e"); check("and inside the trip: still Marta, still the same trip, in Portuguese", "Villa" in await f.inner_text("#app") and await f.evaluate("TP.t.people.find(p => p.me)?.name ?? TP.t.me") is not None and not f.errs, (await f.inner_text("#app"), f.errs)); x = await f.evaluate("[document.querySelector('#gsUp').getBoundingClientRect().right, document.querySelector('#pxnav .fl').getBoundingClientRect().left]"); check("Create account sits next to the flag", 0 < x[1] - x[0] < 24, x); await cf.close()
        await g.click('[data-act=tpJoin]:has-text("Paolo")'); await g.wait_for_selector(".tp-e"); t = await g.inner_text("#app"); check("he sees the villa and what he owes", "Villa" in t and "€213.3" in t and "Bea paid" in t, t)
        check("nothing about anyone's budget reaches him", not ({"pw_my_plans", "pw_load", "pw_sync", "pw_trips"} & set(g.calls)) and "Bea home" not in t, g.calls)
        await add(g, "Car hire", "99,99", mode="amount", parts={"You": "50", "Bea": "29,99", "Marta": "20"}); check("he adds a car, split by amount", "Car hire" in await g.inner_text(".tp-e"))
        await g.click("#fab"); await g.fill("#tx-t", "Bad"); await g.fill("#tx-a", "10"); await g.click('[data-act=tpMode][data-v=amount]'); await g.locator(".tp-p", has_text="You").locator("input").fill("1"); check("parts that don't add up say how much is off", "too much" in await g.inner_text("#tx-s") or "left to divide" in await g.inner_text("#tx-s")); await g.locator(".tp-p", has_text="Marta").locator("input").fill("0"); await g.click('[data-act=tpSave]'); await g.wait_for_timeout(200); check("and aren't saved", await g.locator(".sheet").count() == 1); await g.click('[data-act=cancel]')
        await g.reload(); await g.wait_for_selector(".tp-e"); check("he comes back later without choosing again", "Car hire" in await g.inner_text(".tp-e"))
        # Bea sees it, counts her part
        await a.evaluate("tpLoad(TP.id, true)"); await a.wait_for_timeout(400); check("it reaches Bea", "Car hire" in await a.inner_text(".tp-e") and "your part €29.99" in await a.inner_text(".tp-e"))
        await a.click('[data-act=tpCount]'); check("a travel category is suggested", await a.eval_on_selector("#tp-cc", "e=>e.selectedOptions[0].text") == "Vacation"); await a.click('[data-act=tpCountGo]'); await a.wait_for_timeout(300)
        NUM = """()=>{const B=budgetFor('2026-12'),o=cats().find(c=>c.owed),v=cats().find(c=>c.id==='c2'),b=tpBal(TP.t)[TP.t.me];return {bal:engine().bal.a1,cc:engine().bal.a2||0,vac:B.rows.c2.activity,owed:o?B.rows[o.id].available:0,mine:b,part:TP.t.items.filter(i=>i.kind==='expense').reduce((s,i)=>s+Number(i.split[TP.t.me]||0),0),over:B.overspent.map(c=>c.name),rta:B.rta,av:B.availableT,spent:spendBetween('2026-12-01','2026-12-31'),flow:monthFlows('2026-12'),cash:accts().filter(a=>a.onBudget).reduce((s,x)=>s+(engine().bal[x.id]||0),0)}}"""
        n = await a.evaluate(NUM); ok = lambda n: n["vac"] == -n["part"] and n["owed"] == -n["mine"] and n["rta"] + n["av"] == n["cash"] and n["spent"] == n["part"]
        check("only her part is spending; what she's owed is kept apart; the money adds up", ok(n) and n["bal"] == 36000 and n["flow"]["out"] == n["part"], n); check("the owed money isn't called overspent", "Owed by friends" not in n["over"], n)
        J = await a.evaluate("(()=>{const m='2027-01',B=budgetFor(m),o=cats().find(c=>c.owed);return [B.rows[o.id].available,-tpBal(TP.t)[TP.t.me]]})()"); check("next month it is still owed, not taken from her money", J[0] == J[1], J)
        await a.evaluate("flush()"); await a.wait_for_timeout(300)
        # settling up
        await a.click('[data-act=tpSettleUp]'); t = await a.inner_text(".sheet"); check("settling takes two payments for three people", t.startswith("Settle up\n") and "2 payments" in t, t)
        while await a.locator('.sheet [data-act=tpPaid]').count(): await a.locator('.sheet [data-act=tpPaid]').first.click(); await a.wait_for_timeout(500)
        await a.evaluate("closeSheet()"); n = await a.evaluate(NUM); check("everyone even: owed is zero, her category holds exactly her part", ok(n) and n["mine"] == 0 and n["owed"] == 0 and n["bal"] == 100000 - n["part"], n); check("the screen says so", "You’re even" in await a.inner_text(".tp-me"))
        # changes, deletes, conflicts
        await g.evaluate("tpLoad(TP.id,true)"); await g.wait_for_timeout(300); await g.click('.tp-e .li:has-text("Villa")'); await a.click('.tp-e .li:has-text("Villa")'); await a.fill("#tx-a", "600"); await a.click("[data-act=tpSave]"); await a.wait_for_timeout(500); await g.fill("#tx-a", "700"); await g.click("[data-act=tpSave]"); await g.wait_for_timeout(500)
        check("two people changing the same expense: the second sees the first's change, nothing is overwritten", "€600.00" in await g.inner_text(".tp-e") and "Someone changed" in await g.inner_text(".toast"), await g.inner_text(".tp-e")); n = await a.evaluate(NUM); check("her budget follows the change", ok(n), n)
        await a.click('.tp-e .li:has-text("Car hire")'); await a.click("[data-act=tpDel]"); await a.wait_for_timeout(500); n = await a.evaluate(NUM); check("and a deletion", ok(n) and "Car hire" not in await a.inner_text(".tp-e"), n)
        await a.click("#fab"); await a.fill("#tx-t", "Boat"); await a.fill("#tx-a", "90"); await a.select_option("#tx-ac", label="Card"); await a.click("[data-act=tpSave]"); await a.wait_for_timeout(500); n = await a.evaluate(NUM); check("paid with the credit card: it goes on the card", n["cc"] == -9000 and n["vac"] == -n["part"], n)
        g.off = True; await g.click("#fab"); await g.fill("#tx-t", "Offline"); await g.fill("#tx-a", "5"); await g.click("[data-act=tpSave]"); await g.wait_for_timeout(300); check("no connection: says so and keeps what he typed", "No connection" in await g.inner_text(".toast") and await g.input_value("#tx-t") == "Offline"); g.off = False; await g.click("[data-act=tpSave]"); await g.wait_for_selector(".sheet", state="detached"); await g.wait_for_timeout(200); check("then it saves once", pg.q("select count(*) from wealth.trip_items where title='Offline';") == "1")
        # bank copy
        await a.evaluate("tpLoad(TP.id,true)"); await a.evaluate("putTx({id:'bank1',ts:1,date:'2026-12-21',amount:-60000,payee:'AIRBNB PAYMENTS',account:'a1',cleared:true}); render()"); d = await a.evaluate("tidyList().filter(x=>x.k==='dup').map(x=>[x.t.id,x.o.trip?1:0])"); check("the same payment from the bank is offered as a copy to remove", d == [["bank1", 1]], d); await a.evaluate("removeTx('bank1'); render()")
        # tapping it in the register
        await a.evaluate("go('accounts')"); await a.wait_for_timeout(300); await a.evaluate("S.account='a1'; render()"); await a.click('.li:has-text("Villa") [data-act=editTx]'); await a.wait_for_selector(".tp-hd h1"); check("tapping it in the budget opens the trip", True)
        # Carl has an account and joins as Marta
        cc, c = await person(B, start="t=" + link); await c.wait_for_selector(".tp-join"); await c.click("[data-act=tpSignin]"); await signin(c, B); await c.wait_for_selector(".tp-join h1"); check("signing in brings him back to the invitation", "It joins your account" in await c.inner_text("#app")); await c.click('[data-act=tpJoin]:has-text("Marta")'); await c.wait_for_selector(".tp-e"); check("he is in, as Marta", "Marta" in pg.q(f"select name from wealth.trip_people where user_id='{B[0]}';")); await c.click(".tp-back"); await c.wait_for_selector('.bd-l a:has-text("Sardinia")'); check("and it is in his list, with his own budget", "Bea home" not in await c.inner_text("#app"))
        # replacing the link
        await a.click("[data-act=tpSettings]"); await a.click('[data-act=tpDo][data-v=newlink]'); await a.wait_for_timeout(500); await g.evaluate("tpLoad(TP.id,true)"); await g.wait_for_timeout(400); t = await g.inner_text("#app"); check("after a new link the guest is out", "isn't open to you" in t and "Villa" not in t, t); await a.evaluate("closeSheet()")
        cx, x = await person(None, start="t=" + link); await x.wait_for_selector(".empty h2"); check("the old link says it no longer works", "doesn't work any more" in await x.inner_text("#app"))
        # stop counting
        await a.evaluate("V26.tpUncount()"); await a.click('[data-act=tpUncountGo][data-v=remove]'); n = await a.evaluate("[engine().bal.a1, allTx().length, cats().some(c=>c.owed)]"); check("stop counting: her budget is as before", n == [100000, 1, False], n)
        await a.evaluate("V26.tpDo('', 'delete')"); await a.click("[data-act=tpDrop2]"); await a.click("[data-act=tpDropGo]"); await a.wait_for_selector(".bd-new"); check("deleted trip leaves the list", "Sardinia" not in await a.inner_text("#app"))
        for w in ((a, "Bea"), (g, "Paolo"), (c, "Carl"), (x, "old link")): check("no errors for " + w[1], not w[0].errs, w[0].errs)
        # sums, by brute force
        r = await a.evaluate("""()=>{let bad=[];const R=n=>Math.floor(Math.random()*n);for(let k=0;k<4000;k++){const n=1+R(9),w={};for(let i=0;i<n;i++)w['p'+i]=R(4);if(!Object.values(w).some(Boolean))w.p0=1;const a=1+R(k%2?500:9e6),o=tpDivide(a,w,'s'+k),W=Object.values(w).reduce((x,y)=>x+y,0);if(Object.values(o).reduce((x,y)=>x+y,0)!==a||Object.keys(o).some(i=>Math.abs(o[i]-a*w[i]/W)>=1))bad.push(['divide',a,w,o]);}
          for(let k=0;k<1500;k++){const n=2+R(6),b={};let s=0;for(let i=0;i<n-1;i++){const v=(R(9)-4)*500;b['p'+i]=v;s+=v;}b['p'+(n-1)]=-s;const l=tpSettle(b),c={...b};l.forEach(p=>{c[p.from]+=p.amount;c[p.to]-=p.amount;});if(Object.values(c).some(Boolean)||l.some(p=>p.amount<=0||b[p.from]>=0||b[p.to]<=0))bad.push(['settle',b,l]);
            const v=Object.values(b).filter(Boolean);let best=0;const go=(rest,g)=>{if(!rest.length){best=Math.max(best,g);return;}const [h,...t]=rest;for(let m=0;m<1<<t.length;m++){let s=h,q=[];t.forEach((x,i)=>{if(m&1<<i)s+=x;else q.push(x);});if(s===0)go(q,g+1);}};if(v.length)go(v,0);if(l.length!==v.length-best)bad.push(['fewest',b,l.length,v.length-best]);}return bad.slice(0,3)}"""); check("5,500 random splits and settlements: exact to the cent, and never more payments than needed", not r, r)
        await b.close(); print(len(P), "passed,", len(F), "failed")
if __name__ == "__main__": asyncio.run(main())
