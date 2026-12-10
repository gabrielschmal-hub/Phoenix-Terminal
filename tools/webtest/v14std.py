import asyncio, json, subprocess, time
from playwright.async_api import async_playwright
srv = subprocess.Popen(["python3","-m","http.server","8765","--directory","/home/claude/terminal-overlay/web"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
KV = {}; REQ = {}; N = [0]; LOG = []
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); errs = []
        ctx = await b.new_context(viewport={"width":1180,"height":820})
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append("c:"+m.text) if m.type=="error" and "favicon" not in m.text else None)
        await pg.add_init_script(path="/tmp/mock.js"); await pg.add_init_script(path="/tmp/mock12.js")
        await pg.add_init_script("window.__mockUse = window.claude.use; localStorage.clear();")
        async def supa(route):
            req = route.request; url = req.url; body = req.post_data or ""
            LOG.append(url.split(".co")[1][:60])
            if "/auth/v1/token" in url:
                return await route.fulfill(json={"access_token":"tok","refresh_token":"r","expires_in":3600,"user":{"email":"g@x.com"}})
            if "/rpc/terminal_view" in url:
                a = json.loads(body); name, tk, tks = a["p_name"], a.get("p_tk"), a.get("p_tks")
                rows = await pg.evaluate("""([n,tk,tks])=>window.__mockUse('mcp').then(m=>m.callTool('Supabase','execute_sql',{query:PXCore.VIEWS[n].sql(tk||tks)})).then(r=>PXCore.parseSb(r.payload))""", [name, tk, tks])
                return await route.fulfill(json=rows)
            if "/rpc/ibkr_bridge_status" in url: return await route.fulfill(json={"alive":True})
            if "/rpc/ibkr_request" in url:
                N[0] += 1; REQ[N[0]] = json.loads(body); return await route.fulfill(json=N[0])
            if "/rpc/ibkr_result" in url:
                r = REQ[json.loads(body)["p_id"]]
                try:
                    res = await pg.evaluate("""([t,i])=>window.__mockUse('mcp').then(m=>m.callTool('Interactive Brokers (IBKR)',t,i)).then(r=>r.payload)""", [r["p_tool"], r["p_input"]])
                    return await route.fulfill(json={"status":"done","result":res})
                except Exception as e:
                    return await route.fulfill(json={"status":"error","error":str(e)[:100]})
            if "/rest/v1/terminal_kv" in url:
                if req.method == "POST": d = json.loads(body); KV[d["path"]] = d["data"]; return await route.fulfill(status=201, body="")
                path = url.split("path=eq.")[1]; from urllib.parse import unquote; path = unquote(path)
                return await route.fulfill(json=[{"data":KV[path]}] if path in KV else [])
            if "/rpc/" in url: return await route.fulfill(json=None)
            return await route.fulfill(status=404, body="")
        await pg.route("https://test-ref.supabase.co/**", supa)
        await pg.route("**/config.js", lambda r: r.fulfill(content_type="text/javascript", body='window.PX_CONFIG={supaUrl:"https://test-ref.supabase.co",supaKey:"sb_publishable_x",vapidPublic:"x"};'))
        await pg.goto("http://localhost:8765/#mission"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path="/tmp/v14_gate.png")
        print("gate visible:", await pg.locator("#pxsGate").count())
        await pg.fill("#pxsE","g@x.com"); await pg.fill("#pxsP","pw"); await pg.click("#pxsGo")
        await pg.wait_for_timeout(9000)
        await pg.screenshot(path="/tmp/v14_mc.png")
        txt = await pg.evaluate("document.body.innerText")
        print("brief:", "Nasdaq" in txt or "brief" in txt.lower(), "| ibkr:", await pg.evaluate("document.getElementById('ibTxt').textContent"), "| sb:", await pg.evaluate("document.getElementById('sbTxt').textContent"))
        await pg.click("#tabSeg [data-t=options]"); await pg.wait_for_timeout(4000)
        print("chain rows:", await pg.evaluate("PXT.S.chain.length"), "live:", await pg.evaluate("PXT.S.live"))
        await pg.click("#tabSeg [data-t=portfolio]"); await pg.wait_for_timeout(2500); await pg.screenshot(path="/tmp/v14_pf.png")
        await pg.click("#pxsAcct"); await pg.wait_for_timeout(500); await pg.screenshot(path="/tmp/v14_acct.png")
        print("errors", errs[:8]); print("calls", sorted(set(LOG))[:30])
        await b.close()
asyncio.run(main()); srv.terminate()
