import asyncio, json, subprocess, time, math
from playwright.async_api import async_playwright
srv = subprocess.Popen(["python3","-m","http.server","8766","--directory","/tmp/ownweb"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1); LOG=[]; FN=[]
NOW=time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
def chain(sym, exps):
    spot=650.0; rows=[]
    for e in ["20261211","20261218","20261224","20270115"]:
        if exps is not None and e not in exps: continue
        for i in range(-30,31):
            K=round(spot+i*5,2); m=(K-spot)/spot
            for t in "CP":
                intr=max(0,(spot-K) if t=="C" else (K-spot)); px=intr+8*math.exp(-60*m*m)
                rows.append([e,K,t,round(px-0.2,2),round(px+0.2,2),0.35,int(2000*math.exp(-40*m*m))+50,(0.5-m*3 if t=="C" else -0.5-m*3),0.004*math.exp(-40*m*m),round(px,2)])
    return {"symbol":sym,"spot":spot,"asof":"2026-12-09 14:05","expirations":["20261211","20261218","20261224","20270115"],**({"rows":rows} if exps is not None else {})}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); errs=[]
        pg = await (await b.new_context(viewport={"width":1280,"height":860})).new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append("c:"+m.text) if m.type=="error" and "favicon" not in m.text else None)
        await pg.add_init_script(path="/tmp/mock.js"); await pg.add_init_script(path="/tmp/mock12.js")
        await pg.add_init_script("window.__mockUse = window.claude.use; localStorage.clear();")
        async def supa(route):
            req=route.request; url=req.url; body=req.post_data or ""; LOG.append(url.split(".co")[1][:50])
            if "/auth/v1/token" in url: return await route.fulfill(json={"access_token":"tok","refresh_token":"r","expires_in":3600,"user":{"email":"g@x.com"}})
            if "/functions/v1/chain" in url:
                a=json.loads(body); FN.append(a); return await route.fulfill(json=chain(a["symbol"], a.get("exps")))
            if "/rpc/terminal_view" in url:
                a=json.loads(body); name,tk,tks=a["p_name"],a.get("p_tk"),a.get("p_tks")
                if name=="quotes":
                    px={"SPX":6850.2,"QQQ":610.5,"IWM":240.1,"DIA":470.0,"GLD":300.0,"USO":70.0,"UUP":27.0,"TLT":88.4,"META":647.75}
                    return await route.fulfill(json=[{"ticker":t,"last":px.get(t,100.0),"prev_close":px.get(t,100.0)/1.01,"chg_pct":1.0,"quote_ts":NOW} for t in tks])
                if name=="intra":
                    t0=time.time()*1000-6*3600e3
                    return await route.fulfill(json=[{"t":t0+i*300e3,"last":640+5*math.sin(i/6)} for i in range(72)])
                rows=await pg.evaluate("""([n,tk,tks])=>window.__mockUse('mcp').then(m=>m.callTool('Supabase','execute_sql',{query:PXCore.VIEWS[n].sql(tk||tks)})).then(r=>PXCore.parseSb(r.payload))""",[name,tk,tks])
                return await route.fulfill(json=rows)
            if "/rpc/ibkr_bridge_status" in url: return await route.fulfill(json={"alive":False})
            if "/rest/v1/terminal_kv" in url: return await route.fulfill(json=[]) if req.method=="GET" else await route.fulfill(status=201, body="")
            if "/rpc/" in url: return await route.fulfill(json=None)
            return await route.fulfill(status=404, body="")
        await pg.route("https://test-ref.supabase.co/**", supa)
        await pg.route("**/config.js", lambda r: r.fulfill(content_type="text/javascript", body='window.PX_CONFIG={supaUrl:"https://test-ref.supabase.co",supaKey:"sb_publishable_x",vapidPublic:"x"};'))
        await pg.goto("http://localhost:8766/#mission"); await pg.wait_for_timeout(1200)
        await pg.fill("#pxsE","g@x.com"); await pg.fill("#pxsP","pw"); await pg.click("#pxsGo"); await pg.wait_for_timeout(7000)
        print("pf names:", await pg.evaluate("allPfs().map(p=>p.name).join(', ')"))
        print("groups:", await pg.evaluate("[...document.querySelectorAll('#wl .wlg')].map(x=>x.textContent.trim()).join(' | ')"))
        await pg.click("#wlNew"); await pg.fill("#wlNewName","Semis"); await pg.press("#wlNewName","Enter"); await pg.wait_for_timeout(500)
        await pg.evaluate("location.hash='#stock-nvda'"); await pg.wait_for_timeout(2500)
        await pg.click("[data-wladd]"); await pg.wait_for_timeout(500)
        await pg.click("[data-wltog=mme]"); await pg.wait_for_timeout(400)
        print("groups after:", await pg.evaluate("[...document.querySelectorAll('#wl .wlg')].map(x=>x.textContent.trim()).join(' | ')"), "| stored:", await pg.evaluate("localStorage.getItem('pxt_wlists')"))
        print("logos in sidebar:", await pg.evaluate("document.querySelectorAll('#wl .tlogo').length"), "header:", await pg.evaluate("!!document.querySelector('#quote h1 .tlogo')"))
        await pg.screenshot(path="/tmp/v21_side.png")
        await pg.evaluate("location.hash='#mission'"); await pg.wait_for_timeout(3000)
        el=await pg.query_selector(".mcpf"); 
        if el: await el.scroll_into_view_if_needed()
        await pg.wait_for_timeout(800); await pg.screenshot(path="/tmp/v21_mc.png")
        await pg.evaluate("location.hash='#pf-core4'"); await pg.wait_for_timeout(3500); await pg.screenshot(path="/tmp/v21_pf.png", full_page=False)
        print("core4 rows:", await pg.evaluate("computePf(allPfs().find(p=>p.id==='core4')).rows.map(r=>r.h.t+':'+(r.p&&r.p.last?r.p.last.toFixed(1):'-')).join(' ')"))
        print("advice MA:", (await pg.evaluate("core4AdviceHtml(computePf(allPfs().find(p=>p.id==='core4')).rows[1],allPfs().find(p=>p.id==='core4'),computePf(allPfs().find(p=>p.id==='core4')))"))[:400])
        print("errors", errs[:8]); await b.close()
asyncio.run(main()); srv.terminate()
