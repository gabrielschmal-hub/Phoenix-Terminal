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
        await pg.screenshot(path="/tmp/v20_mc.png")
        print("tiles live:", await pg.evaluate("Object.entries(PXT.S.mkLive).map(([k,v])=>k+':'+v.src+':'+v.bars[v.bars.length-1].c.toFixed(1)).join(' ')"))
        await pg.evaluate("location.hash='#stock-meta'"); await pg.wait_for_timeout(5000)
        await pg.screenshot(path="/tmp/v20_chart.png")
        print("live:", await pg.evaluate("PXT.S.live"), "spot:", await pg.evaluate("PXT.S.spot"), "daily:", await pg.evaluate("PXT.S.daily.length"), "gex:", await pg.evaluate("JSON.stringify(Object.entries(PXT.S.gex.data).map(([k,v])=>[k,(v.rows||[]).length,v.label,v.err]))"))
        await pg.click("#tfSeg [data-tf='15m']"); await pg.wait_for_timeout(2000); await pg.screenshot(path="/tmp/v20_15m.png")
        await pg.click("#tabSeg [data-t=options]"); await pg.wait_for_timeout(3500); await pg.screenshot(path="/tmp/v20_opt.png")
        print("chain rows:", await pg.evaluate("PXT.S.chain.length"), "| exps:", await pg.evaluate("PXT.S.exps.length"), "| note:", await pg.evaluate("PXT.S.chainNote"), "| legs:", await pg.evaluate("PXT.S.legs.length"))
        await pg.click("#tabSeg [data-t=chart]") if await pg.locator("#tabSeg [data-t=chart]").count() else await pg.evaluate("location.hash='#stock-meta'")
        await pg.wait_for_timeout(1500)
        await pg.select_option("#gexSel","d7"); await pg.wait_for_timeout(2500)
        print("gex d7:", await pg.evaluate("JSON.stringify(Object.entries(PXT.S.gex.data).map(([k,v])=>[k,(v.rows||[]).length,v.label,v.flip,v.err]))"))
        await pg.screenshot(path="/tmp/v20_gex.png")
        await pg.evaluate("location.hash='#mission'"); await pg.wait_for_timeout(2500)
        el=await pg.query_selector(".tile"); 
        if el: await el.scroll_into_view_if_needed()
        await pg.screenshot(path="/tmp/v20_tiles.png")
        print("fn calls:", [ (f['symbol'], f.get('exps')) for f in FN])
        print("errors", errs[:8]); await b.close()
asyncio.run(main()); srv.terminate()
