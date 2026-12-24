# python3 tests/landing.py  (http.server 8765 running in web/). The product page, with LANDING switched on for the test.
import asyncio, json, pathlib
from playwright.async_api import async_playwright
SRC = (pathlib.Path(__file__).parent.parent / "web/index.html").read_text().replace("const LANDING = false;", "const LANDING = true;")
P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); print("  FAIL" if not ok else "  ok", n, x if not ok else "")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def open_(w=390, h=844, script=True, standalone=False, known=False, **k):
            c = await b.new_context(viewport={"width": w, "height": h}, locale="en-GB", service_workers="block", **k); await c.add_init_script(("Object.defineProperty(navigator,'standalone',{get:()=>true});" if standalone else "") + ("localStorage.setItem('phoenix.wealth.plan','x');" if known else "")); pg = await c.new_page(); pg.er = []; pg.sent = []
            pg.on("pageerror", lambda e: pg.er.append(str(e)))
            async def route(r):
                u = r.request.url
                if u.split("#")[0] == "http://localhost:8765/": return await r.fulfill(body=SRC, content_type="text/html")
                if "landing.js" in u and not script: return await r.fulfill(body="throw new Error('x')", content_type="text/javascript")
                if "pw_request_access" in u: pg.sent.append(json.loads(r.request.post_data)); return await r.fulfill(body="null", content_type="application/json")
                if "localhost" in u: return await r.continue_()
                await r.abort()
            await pg.route("**/*", route); await pg.goto("http://localhost:8765/", wait_until="commit"); return pg
        for w, h in ((320, 640), (390, 844), (768, 1024), (1024, 700), (1440, 900), (1920, 1080)):
            pg = await open_(w, h); await pg.wait_for_selector("#lp"); await pg.wait_for_timeout(400)
            T = await pg.evaluate("document.documentElement.scrollHeight"); y = 0
            while y < T: await pg.evaluate(f"scrollTo({{top:{y},behavior:'instant'}})"); await pg.wait_for_timeout(60); y += h
            await pg.wait_for_timeout(500)
            bad = await pg.evaluate("[...document.querySelectorAll('#lp img')].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.src)")
            over = await pg.evaluate("[...document.querySelectorAll('#lp h2,.au h1,.au .panel,#lp .lp-t,#lp button,#lp .go-c,#lp .r9,#lp .es,#lp .lp-nt')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.lp-fr')&&(r.left<-1||r.right>innerWidth+1)}).map(e=>e.className+e.textContent.slice(0,20))")
            check(f"{w}: photos load, nothing sideways or cut off, no errors", not bad and not over and not pg.er and await pg.evaluate("document.documentElement.scrollWidth<=innerWidth"), (bad, over, pg.er)); await pg.context.close()
        pg = await open_(color_scheme="dark"); await pg.wait_for_selector("#lp")
        check("light page on a dark phone", await pg.evaluate("document.documentElement.dataset.theme") == "light")
        await pg.evaluate("scrollTo({top:0,behavior:'instant'})"); await pg.evaluate("location.hash='ask'"); await pg.wait_for_timeout(900); r = await pg.evaluate("document.querySelector('.lp-ask .lp-tx').getBoundingClientRect().top"); check("a link to #ask goes to the form", -5 < r < 300, r)
        await pg.click('#lp form button'); check("asks for a name", "name" in await pg.inner_text(".lp-m"))
        await pg.fill('#lp [name=n]', "Dan"); await pg.fill('#lp [name=e]', "dan@x"); await pg.click('#lp form button'); check("asks for a full e-mail", "complete" in await pg.inner_text(".lp-m") and not pg.sent)
        await pg.fill('#lp [name=e]', "dan@x.it"); await pg.fill('#lp [name=w]', "Friend"); await pg.click('#lp form button'); await pg.wait_for_function("document.querySelector('.lp-m').textContent.startsWith('Sent.')")
        check("request sent once, with only name, e-mail and note", pg.sent == [{"p_email": "dan@x.it", "p_name": "Dan", "p_note": "Friend"}], pg.sent)
        await pg.click('.lp-mn'); await pg.click('.lp-menu [data-lp=in]'); await pg.wait_for_function("scrollY<4"); check("Sign in goes back up to the form", await pg.is_visible("#au-email") and not pg.er, pg.er); await pg.wait_for_timeout(450); check("the menu bar is there too, once", await pg.is_visible(".lp-nav") and not await pg.is_visible(".au .mark"))
        await pg.evaluate("S.mode='loading';render()"); check("signing in takes the product page away and gives the theme back", await pg.evaluate("!document.querySelector('#lp') && !document.documentElement.dataset.theme && !document.documentElement.classList.contains('lp-on') && scrollY===0")); await pg.evaluate("S.mode='auth';S.authMsg='That e-mail and password don\\'t match.';render()"); check("signed out again, or with a message: the same page", await pg.locator("#lp").count() == 1 and await pg.is_visible("#au-email")); await pg.context.close()
        # first screen, for someone new and someone who has been here
        for sa in (False, True):
            pg = await open_(standalone=sa); await pg.wait_for_selector("#au-email"); await pg.fill("#au-email", "typed@x.it"); await pg.wait_for_selector("#lp"); await pg.wait_for_timeout(300); w = "in the installed app" if sa else "in the browser"
            check(f"{w}: the form comes first and typing survives the page loading", await pg.input_value("#au-email") == "typed@x.it" and await pg.evaluate("document.querySelector('.au').getBoundingClientRect().height>=innerHeight-1 && document.querySelector('#lp').offsetTop>=innerHeight-1") and "New here?" in await pg.inner_text(".au"))
            await pg.click(".au-cue"); await pg.wait_for_function("Math.abs(document.querySelector('.lp-hero').getBoundingClientRect().top)<80", timeout=5000); check(f"{w}: the arrow leads into the product page", await pg.is_visible(".lp-nav")); await pg.context.close()
        pg = await open_(known=True); await pg.wait_for_selector("#lp"); check("someone who has been here is welcomed back", "Welcome back" in await pg.inner_text(".au")); await pg.context.close()
        pg = await open_(); await pg.wait_for_selector("#lp"); await pg.click(".lp-c [data-lp=try]"); await pg.wait_for_url("**/?demo**"); check("sample data opens the demo", True); await pg.context.close()
        pg = await open_(script=False); await pg.wait_for_selector("#app input[type=email]", timeout=8000); check("if the page can't load, people get the sign-in form", len(pg.er) < 3, len(pg.er)); await pg.context.close()
        pg = await open_(reduced_motion="reduce"); await pg.wait_for_selector("#lp"); check("reduced motion: nothing hidden, no long pinned scenes", await pg.evaluate("getComputedStyle(document.querySelector('.lp-nt')).opacity==='1' && document.querySelector('.lp-grow').offsetHeight<=innerHeight+2")); await pg.evaluate("scrollTo(0,document.querySelector('.lp-grow').offsetTop)"); await pg.wait_for_timeout(500); await pg.screenshot(path="/tmp/l_red.jpg", type="jpeg"); await pg.context.close()
        await b.close(); print(len(P), "passed", len(F), "failed")
asyncio.run(main())
