# The website around the app: every page, every width, the films, the menu, the links and the split calculator.
# Needs: python3 -m playwright, Chrome, and web/ served on localhost:8765 with /pricing answering pricing.html (as on Vercel) and vercel.json's headers. python3 tests/site.py [folder for screenshots]
import noclose
import asyncio, pathlib, random, re, sys
from playwright.async_api import async_playwright
U = "http://localhost:8765/"; PG = ["what-you-get", "trips", "pricing", "your-data", "about"]; OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None; P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); print(("  ok   " if ok else "  FAIL ") + n, "" if ok else x)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def new(w=1440, h=900, **k):
            c = await b.new_context(viewport={"width": w, "height": h}, locale="en-GB", service_workers="block", **k); g = await c.new_page(); g.errs = []; g.out = []
            g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("console", lambda m: g.errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
            async def r(x):
                if "localhost" in x.request.url: return await x.continue_()
                g.out.append(x.request.url); await x.abort()
            await g.route("**/*", r); return g
        # every page at every width
        for w, h in ((320, 640), (390, 844), (820, 1180), (1024, 768), (1440, 900), (1920, 1080)):
            for pg in PG:
                g = await new(w, h); await g.goto(U + pg); H = await g.evaluate("document.documentElement.scrollHeight"); y = 0
                while y < H: await g.evaluate(f"scrollTo(0,{y})"); await g.wait_for_timeout(60); y += h
                await g.wait_for_timeout(250)
                bad = await g.evaluate("""()=>{const W=innerWidth,o=[];if(document.documentElement.scrollWidth>W)o.push('sideways '+document.documentElement.scrollWidth);
                  for(const i of document.images)if(i.offsetParent&&!(i.complete&&i.naturalWidth))o.push('picture '+i.src);
                  for(const e of document.querySelectorAll('h1,h2,h3,p,dt,dd,li,a,td,th')){const r=e.getBoundingClientRect();if(r.width&&(r.right>W+1||r.left<-1)&&!e.closest('.menu,.skip')&&e.className!=='skip')o.push('cut '+e.tagName+' '+e.textContent.slice(0,30))}
                  for(const e of document.querySelectorAll('a,button')){const r=e.getBoundingClientRect();if(r.width&&r.height<34&&!e.closest('p,dd')&&e.className!=='skip')o.push('small '+e.textContent.slice(0,20)+' '+Math.round(r.height))} return [...new Set(o)].slice(0,5)}""")
                check(f"{pg} at {w}", not bad and not g.errs and not g.out, [bad, g.errs, g.out]); 
                if OUT and w in (390, 1440): OUT.mkdir(parents=True, exist_ok=True); await g.evaluate("scrollTo(0,0)"); await g.wait_for_timeout(3000); await g.screenshot(path=OUT / f"{pg} {w}.png")
                await g.context.close()
        # one title, one h1, descriptions, headings in order
        g = await new(); seen = set()
        for pg in PG:
            await g.goto(U + pg); i = await g.evaluate("({t:document.title,h:document.querySelectorAll('h1').length,d:document.querySelector('meta[name=description]').content.length,o:[...document.querySelectorAll('main h1,main h2,main h3')].map(e=>+e.tagName[1]),alt:[...document.images].filter(i=>!i.hasAttribute('alt')).length,cur:document.querySelector('.nav [aria-current]')?.getAttribute('href')})"); seen.add(i["t"])
            check("words for search and screen readers: " + pg, i["h"] == 1 and 50 < i["d"] < 175 and not i["alt"] and all(b_ - a_ <= 1 for a_, b_ in zip(i["o"], i["o"][1:])) and i["cur"] == "/" + pg, i)
        check("every page has its own title", len(seen) == 5); words = ""
        for pg in PG + [""]: await g.goto(U + pg); await g.wait_for_timeout(400 if pg else 1800); t = await g.evaluate("document.documentElement.innerHTML"); words += t; check("called Phoenix, in beta: " + (pg or "home"), "Phoenix Wealth" not in t and "Ask to join" not in t and await g.locator(".logo em, .lp-logo em").first.inner_text() == "Beta")
        # all links lead somewhere
        L = set()
        for pg in PG: await g.goto(U + pg); L |= set(await g.evaluate("[...document.querySelectorAll('a')].map(a=>a.getAttribute('href'))"))
        dead = [x for x in L if not (x.startswith("#") or (await g.request.get(U + x.lstrip("/").split("#")[0])).ok)]; check(f"{len(L)} links, none dead", not dead, dead); print("      ", sorted(L))
        # menu on a phone
        m = await new(390, 844); await m.goto(U + "pricing"); await m.click(".mn"); check("menu opens, page behind it is out of reach", await m.is_visible(".menu") and await m.evaluate("document.querySelector('main').inert")); await m.keyboard.press("Escape"); check("Escape closes it", not await m.is_visible(".menu") and await m.evaluate("document.activeElement.className") == "mn"); await m.click(".mn"); await m.click('.menu a[href="/trips"]'); await m.wait_for_selector(".tr-h"); check("and it leads to the page", m.url.endswith("/trips"))
        # films
        st = "(()=>{const v=document.querySelector('.fm video');return [v.paused,v.muted,v.currentTime,!!v.getAttribute('src')]})()"
        g = await new(); await g.goto(U + "trips"); await g.wait_for_timeout(1500); s = await g.evaluate(st); check("the film starts by itself, without sound", not s[0] and s[1] and s[2] > .3, s)
        await g.evaluate("scrollTo(0,2500)"); await g.wait_for_timeout(500); check("stops when it's off the screen", (await g.evaluate(st))[0]); await g.evaluate("scrollTo(0,0)"); await g.wait_for_timeout(600); check("goes on when it's back", not (await g.evaluate(st))[0])
        await g.click('[data-fm=play]'); await g.evaluate("scrollTo(0,2500)"); await g.wait_for_timeout(300); await g.evaluate("scrollTo(0,0)"); await g.wait_for_timeout(500); check("paused by hand stays paused", (await g.evaluate(st))[0]); await g.click('[data-fm=sound]'); await g.wait_for_timeout(500); s = await g.evaluate(st); check("sound on starts it from the beginning", not s[0] and not s[1] and s[2] < 1.2, s); check("its buttons say what they do", await g.get_attribute('[data-fm=sound]', "aria-label") == "Turn the sound off" and await g.get_attribute('[data-fm=play]', "aria-label") == "Pause the film")
        await g.evaluate("document.querySelector('.fm video').currentTime=28.7"); await g.wait_for_timeout(1200); s = await g.evaluate(st); check("starts over at the end", not s[0] and s[2] < 2, s)
        g = await new(reduced_motion="reduce"); await g.goto(U + "trips"); await g.wait_for_timeout(900); s = await g.evaluate(st); check("less motion asked for: nothing plays or downloads", s[0] and not s[3] and await g.is_visible(".fm-big"), s); await g.click(".fm-big"); await g.wait_for_timeout(900); check("until you press play", not (await g.evaluate(st))[0])
        g = await new(); await g.goto(U + "what-you-get"); await g.wait_for_timeout(700); check("a film far down isn't downloaded", not (await g.evaluate(st))[3])
        # home page: three in a row take turns
        al = "[...document.querySelectorAll('.lp-fm video')].map(v=>!v.paused)"; g = await new(1440, 1000); await g.goto(U); await g.wait_for_selector(".lp-fm .fm", state="attached"); await g.evaluate("document.querySelector('.lp-fr').scrollIntoView({block:'center'})"); await g.wait_for_timeout(1500); check("home: the first film plays", await g.evaluate(al) == [True, False, False], await g.evaluate(al)); await g.evaluate("document.querySelector('.lp-fm video').currentTime=27.8"); await g.wait_for_timeout(1500); check("then the second", await g.evaluate(al) == [False, True, False], await g.evaluate(al)); await g.hover('.lp-fr article:nth-child(3) .fm'); await g.click('.lp-fr article:nth-child(3) [data-fm=play]'); await g.wait_for_timeout(700); check("or the one you press", await g.evaluate(al) == [False, False, True], await g.evaluate(al)); check("home without errors", not g.errs, g.errs)
        m = await new(390, 844, has_touch=True, is_mobile=True); await m.goto(U); await m.wait_for_selector(".lp-fm .fm", state="attached"); await m.evaluate("document.querySelector('.lp-fr').scrollIntoView({block:'center'})"); await m.wait_for_timeout(1300); a = await m.evaluate(al); await m.evaluate("document.querySelector('.lp-fr').scrollLeft=330"); await m.wait_for_timeout(1300); check("on a phone, the one in view", a == [True, False, False] and await m.evaluate(al) == [False, True, False], [a, await m.evaluate(al)])
        await m.click(".lp-mn"); check("home: menu", await m.is_visible(".lp-menu")); await m.click('.lp-menu [data-lp=in]'); await m.wait_for_timeout(900); check("Sign in from the menu", not await m.is_visible(".lp-menu") and await m.evaluate("scrollY") < 4 and not await m.is_visible(".lp-si"))
        # links from the pages into the home page and the app
        g = await new(); await g.goto(U + "pricing"); check("Sign in is the only button in the bar", await g.evaluate("[...document.querySelectorAll('.nav .b')].map(e=>e.textContent).join()") == "Sign in"); await g.click('.end [data-join]'); await g.wait_for_function("document.activeElement?.name==='n'", timeout=6000); check("Join the beta opens the form, ready to type", "Join the beta" in await g.inner_text(".lp-ask"))
        await g.goto("about:blank"); await g.goto(U + "#questions"); await g.wait_for_timeout(1500); check("Questions", await g.evaluate("Math.abs(document.querySelector('#lp-faq').getBoundingClientRect().top)<140")); 
        for h, t in (("privacy", "Privacy notice"), ("terms", "Terms of use"), ("write", "Send a message")): await g.goto("about:blank"); await g.goto(U + "#" + h); await g.wait_for_selector(".sheet"); check("opens from a link: " + t, t in await g.inner_text(".sheet"))
        await g.goto("about:blank"); await g.goto(U + "?demo#overview"); await g.wait_for_selector(".pxhead"); check("sample data opens", "Sample data" in await g.inner_text("body"))
        g = await new(); await g.add_init_script("localStorage.setItem('phoenix.wealth.auth','{}')"); await g.goto(U + "about"); check("signed in here: back to the app instead", await g.inner_text(".nav [data-sign]") == "Open Phoenix" and await g.get_attribute(".nav [data-sign]", "href") == "/" and not await g.locator("[data-join]").count())
        # calculator
        g = await new(); await g.goto(U + "trips#calc"); t = await g.inner_text("#cr-out"); check("dinner for four", "3 payments" in t and "€396.00 in all, €99.00 each" in t and re.search(r"Marta pays you\s+€99.00", t), t)
        a = g.locator(".cr input"); await a.nth(1).fill("100,10"); await a.nth(3).fill("0"); await a.nth(5).fill(""); await a.nth(7).fill("abc"); t = await g.inner_text("#cr-out"); check("commas, nothing and nonsense", "€100.10 in all" in t and "€25.02 each" in t, t); await a.nth(1).fill("1.250,50"); check("thousands", "€1,250.50 in all" in await g.inner_text("#cr-out")); await a.nth(1).fill(""); check("nobody paid", "Type what each person paid" in await g.inner_text("#cr-out"))
        await a.nth(0).fill('<img src=x onerror=alert(1)>'); await a.nth(1).fill("10"); check("names are only words", await g.locator("#cr-out img").count() == 0); 
        for _ in range(4): await g.click("#cr-add")
        check("eight at most", await g.locator(".cr").count() == 8 and await g.is_disabled("#cr-add"))
        r = await g.evaluate("""()=>{let bad=0,most=0;for(let k=0;k<6000;k++){const n=2+Math.floor(Math.random()*7),b=Array.from({length:n-1},()=>Math.floor(Math.random()*40001)-20000);b.push(-b.reduce((x,y)=>x+y,0));const S=__settle(b),e=b.slice();for(const[a,z,v]of S){if(v<=0||a===z)bad++;e[a]+=v;e[z]-=v}if(e.some(x=>x)||S.length>n-1)bad++;most=Math.max(most,S.length)}return [bad,most]}"""); check("6,000 random dinners come out even to the cent", r[0] == 0, r); check("nothing left the page", not g.out, g.out); check("no errors", not g.errs, g.errs)
        await b.close(); print(len(P), "passed,", len(F), "failed")
asyncio.run(main())
