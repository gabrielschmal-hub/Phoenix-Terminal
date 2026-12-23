# Purchases from Apple Pay, the check against the bank, and the colours of Safari's bars: the real app against a throwaway Postgres (never the live database).
# Same set-up as trips.py, with 001 to 009 loaded. python3 tests/pay.py [folder for pictures]
import pathlib, sys
exec((pathlib.Path(__file__).parent / "trips.py").read_text().split("async def main")[0])
SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
async def main():
    import datetime as dt
    pg = Pg(); pg.q("truncate wealth.plans, wealth.trips cascade; delete from wealth.pays; delete from wealth.pay_keys;"); pg.rpc("pw_accept", {"p_version": "2099-01-01"}, A)
    day = lambda n: (dt.date.today() - dt.timedelta(days=n)).isoformat()
    meta = json.loads(json.dumps(META())); acc = [a["id"] for a in meta["accounts"]]; cats = [c for c in meta["cats"] if not c.get("ccAccount")]; print("accounts", [(a["id"], a["name"], a["type"]) for a in meta["accounts"]], "cats", [c["name"] for c in cats][:4])
    pid = pg.rpc("pw_create_plan", {"p_name": "Home", "p_currency": "EUR"}, A)[1]; pg.rpc("pw_save", {"p_plan": pid, "p_doc": "meta", "p_body": meta, "p_rev": 0}, A)
    tx = {}
    def add(n, amount, payee, cat, **k): d = day(n); tx.setdefault(d[:7], []).append({"id": "t" + str(sum(map(len, tx.values()))), "ts": 1, "date": d, "account": acc[0], "amount": amount, "payee": payee, "cat": cat, "cleared": True, **k})
    add(50, 100000, "Starting balance", "rta", start=True)
    for n in (30, 20, 10): add(n, -4000, "Esselunga", cats[0]["id"])
    add(2, -1550, "Libreria", cats[0]["id"]); add(1, -900, "Farmacia", cats[0]["id"], cleared=False)
    for m, l in tx.items(): pg.rpc("pw_save", {"p_plan": pid, "p_doc": "tx-" + m, "p_body": {"list": l}, "p_rev": 0}, A)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); lock = asyncio.Lock()
        async def person(who, start="overview", w=390, h=844):
            c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, locale="en-GB", timezone_id="Europe/Rome", service_workers="block", user_agent=IPHONE, permissions=["clipboard-read", "clipboard-write"]); g = await c.new_page(); g.who, g.errs = who, []; g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            async def h_(r):
                u = r.request.url; fn = u.split("/")[-1].split("?")[0]; body = json.loads(r.request.post_data or "{}")
                if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": g.who[0], "email": g.who[1]}} if g.who else {})
                async with lock: st, out = pg.rpc(fn, body, g.who if "authorization" in r.request.headers else None)
                await r.fulfill(status=st, body=json.dumps(out), content_type="application/json")
            await g.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await g.route("**/*.supabase.co/**", h_)
            await g.goto("http://localhost:8765/index.html#signin", wait_until="commit"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", who[1]); await g.fill("#au-pw", "correct horse battery"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_function("S.mode==='cloud'"); await g.wait_for_timeout(700); return g
        async def shot(g, n, full=False):
            if SHOTS: await g.wait_for_timeout(700); await g.screenshot(path=f"{SHOTS}/{n}.png", full_page=full)
        txt = lambda g, s="#app": g.inner_text(s)
        phone = lambda key, amount, shop, card="Fineco Visa": pg.rpc("pw_pay", {"key": key, "amount": amount, "shop": shop, "card": card}, None)
        saved = lambda: json.loads(pg.q(f"select coalesce(jsonb_agg(x),'[]') from wealth.docs d, jsonb_array_elements(case when jsonb_typeof(d.body)='array' then d.body else d.body->'list' end) x where d.plan_id='{pid}' and d.doc_id like 'tx-%';"))
        g = await person(A); check("the account and its purchases are there", await g.evaluate(f"allTx().length") == 6, await g.evaluate("allTx().length"))
        await g.evaluate("S.todoAll=true;render()"); check("on an iPhone it offers to set this up", "Let Apple Pay fill in" in await txt(g))
        # ---- setting it up
        await g.click('[data-act=pyOpen]'); await g.wait_for_selector(".sheet [data-act=pyKey]"); check("says what is sent, and that the bank isn't connected", "bank isn't connected" in await txt(g, ".sheet")); await shot(g, "off"); await g.click('.sheet [data-act=pyKey]'); await g.wait_for_selector("#py-wait"); key = await g.evaluate("PY.key"); t = await txt(g, ".sheet"); check("a key and the steps", len(key) == 32 and "Get Contents of URL" in t and "Waiting for your first purchase" in t); await shot(g, "steps"); await g.evaluate("document.querySelector('.sheet').scrollTo(0,9999)"); await shot(g, "steps2"); await g.evaluate("document.querySelector('.sheet').scrollTo(0,0)")
        await g.click('[data-act=pyCopy][data-v=key]'); check("Copy key copies the key", await g.evaluate("navigator.clipboard.readText()") == key); await g.click('[data-act=pyCopy][data-v=url]'); u = await g.evaluate("navigator.clipboard.readText()"); check("Copy address copies one working address", u.startswith("https://") and "/rest/v1/rpc/pw_pay?apikey=sb_publishable_" in u, u)
        await g.reload(); await g.wait_for_function("S.mode==='cloud'"); await g.wait_for_timeout(900); await g.evaluate("V26.pyOpen()"); await g.wait_for_selector("#py-wait"); check("if the phone reloads the app halfway, the key is still there", await g.evaluate("PY.key") == key)
        for w in (390, 320): await g.set_viewport_size({"width": w, "height": 844}); check(f"steps fit at {w}", await g.evaluate("document.querySelector('.sheet').scrollWidth<=document.querySelector('.sheet').clientWidth+1"))
        await g.set_viewport_size({"width": 390, "height": 844}); check("the phone sends a purchase", phone(key, "€32.10", "ESSELUNGA MILANO 214")[0] == 200); await g.wait_for_function("document.querySelector('#py-wait').textContent.includes('It works')", timeout=9000); check("the steps say it works", "Esselunga" in await txt(g, "#py-wait"), await txt(g, "#py-wait")); await shot(g, "works")
        await g.click('[data-act=pyShut]'); check("the key isn't kept on the device", await g.evaluate("PY.key===null") and key not in await g.evaluate("JSON.stringify(localStorage)+JSON.stringify(sessionStorage)"))
        # ---- the list
        phone(key, "12,40 €", "BAR LUCE"); phone(key, "£8.00", "PRET A MANGER"); phone(key, "", "Trenord"); phone(key, "€15.50", "LIBRERIA"); await g.evaluate("pyLoad(true)"); await g.wait_for_selector("[data-act=pyMore]"); await g.click("[data-act=pyMore]"); await g.wait_for_selector(".py-r >> nth=4"); t = await txt(g, ".py")
        n_acc = len([a for a in meta["accounts"] if a["type"] in ("checking", "credit")])
        check("each one says what it needs", "Paid £8.00. Type it in EUR" in t and "The amount didn't arrive" in t and "Looks like one you added" in t, t); await shot(g, "list")
        if n_acc > 1: check("an unknown card asks once", "Which account?" in t, t)
        await g.click('.py-r:has-text("Esselunga")'); await g.wait_for_selector("#py-amt"); check("filled in from your history", await g.input_value("#py-amt") == "32.10" and await g.input_value("#py-shop") == "Esselunga" and await g.input_value("#py-cat") == cats[0]["id"], (await g.input_value("#py-shop"), await g.input_value("#py-cat"))); await g.select_option("#py-acc", acc[0]); await shot(g, "edit"); await g.click("[data-act=pySave]"); await g.wait_for_timeout(200)
        t = await txt(g, ".py"); check("the card is remembered for the others, now one needs a category", "Which account?" not in t and "Needs a category" in t, t)
        await g.click('.py-r:has-text("Bar Luce")'); await g.select_option("#py-cat", cats[1]["id"]); await g.click("[data-act=pySave]"); await g.wait_for_timeout(200)
        await g.click('.py-r:has-text("Pret")'); check("another currency asks for the amount", await g.input_value("#py-amt") == "" and "Your bank app shows" in await txt(g, ".sheet")); await g.click("[data-act=pySave]"); check("and won't add without it", await g.locator("#py-amt").count() == 1); await g.fill("#py-amt", "9,45"); await g.select_option("#py-cat", cats[1]["id"]); await g.click("[data-act=pySave]")
        await g.click('.py-r:has-text("Libreria")'); check("a double is pointed out", "You already have €15.50" in await txt(g, ".sheet"), await txt(g, ".sheet")); await g.click("[data-act=pySkip]"); await g.click('.py-r:has-text("Trenord")'); await g.click("[data-act=pySkip]"); check("the list goes away when it's empty", not await g.locator(".py").count())
        await g.wait_for_function("!dirty.size && !inflight.size && !(PY.out && PY.out.size)", timeout=20000); l = [x for x in saved() if x["id"].startswith("ap-")]
        check("three purchases saved, right amounts, categories and day", sorted(x["amount"] for x in l) == [-3210, -1240, -945] and all(x["account"] == acc[0] and x["cat"] and x["date"] == day(0) and x["cleared"] is False for x in l), l); check("and nothing left waiting in the database", pg.q("select count(*) from wealth.pays;") == "0")
        phone(key, "€4.20", "BAR LUCE 02"); phone(key, "€40.00", "Esselunga"); await g.evaluate("pyLoad(true)"); await g.wait_for_selector("[data-act=pyAddAll]"); check("next time both are ready, without the branch number", "Add all 2" in await txt(g, ".py") and "02" not in await txt(g, ".py"), await txt(g, ".py")); await shot(g, "ready")
        # ---- two devices at once
        h = await person(A); await h.wait_for_selector("[data-act=pyAddAll]"); await asyncio.gather(g.click("[data-act=pyAddAll]"), h.click("[data-act=pyAddAll]")); await g.wait_for_timeout(300); check("one tap adds them all", not await g.locator(".py").count())
        for q in (g, h): await q.wait_for_function("!dirty.size && !inflight.size && !(PY.out && PY.out.size)", timeout=30000)
        l = [x for x in saved() if x["id"].startswith("ap-")]; check("added on two devices, still in once", len(l) == 5 and len({x["id"] for x in l}) == 5, [(x["id"], x["amount"]) for x in l])
        # ---- closing the app before the list is cleared
        phone(key, "€7.00", "Bar Luce"); await g.evaluate("pyLoad(true)"); await g.wait_for_selector("[data-act=pyAddAll]"); await g.route("**/pw_pay_done**", lambda r: r.abort()); await g.click("[data-act=pyAddAll]"); await g.wait_for_function("!dirty.size && !inflight.size", timeout=15000); await g.reload(); await g.wait_for_function("S.mode==='cloud'"); await g.wait_for_timeout(1500); check("a purchase already in the budget isn't offered again", not await g.locator(".py").count() and len([x for x in saved() if x["id"].startswith("ap-")]) == 6); await g.unroute("**/pw_pay_done**"); await g.evaluate("pyFlush()"); await g.wait_for_timeout(600); check("and leaves the list later", pg.q("select count(*) from wealth.pays;") == "0")
        # ---- settings
        await g.evaluate("openSettings()"); check("Settings says it's on", "Purchases from Apple Pay" in await txt(g, ".sheet")); await g.click('.sheet [data-act=pyOpen]'); await g.wait_for_selector(".sheet [data-act=pyOff]"); check("with the last one and what to do when one is missing", "The last purchase arrived today" in await txt(g, ".sheet") and "mobile data" in await txt(g, ".sheet"), await txt(g, ".sheet")); await shot(g, "on")
        # ---- checking against the bank
        await g.evaluate("closeSheet()"); await g.evaluate("go('accounts')"); await g.click(f'[data-act=openAcct][data-id="{acc[0]}"]'); await g.wait_for_selector(".bk-l"); bal = await g.evaluate(f"engine().bal['{acc[0]}']"); f = lambda c: f"{c/100:.2f}"
        check("not checked yet", "Not checked with your bank yet" in await txt(g, ".bk-l")); await g.click(".bk-l [data-act=bkOpen]"); await g.fill("#bk-v", f(bal - 1550)); await g.click("[data-act=bkGo]"); t = await txt(g, ".sheet"); check("less at the bank: it says how much", "Your bank has €15.50 less" in t and "Add the missing purchase" in t, t); await shot(g, "less")
        await g.click("[data-act=bkAdd]"); await g.wait_for_selector("#t-amt"); check("the missing purchase opens filled in", await g.input_value("#t-amt") == "15.50" and await g.input_value("#t-acc") == acc[0] and await g.evaluate("TXK") == "out", await g.input_value("#t-amt")); await g.evaluate("closeSheet()")
        await g.click(".bk-l [data-act=bkOpen]"); await g.fill("#bk-v", f(bal + 1550)); await g.click("[data-act=bkGo]"); t = await txt(g, ".sheet"); check("more at the bank: it finds the purchase it could be", "€15.50 more" in t and "Libreria" in t, t); await shot(g, "more")
        await g.fill("#bk-v", f(bal + 900)); check("typing again clears the answer", not await txt(g, "#bk-out")); await g.click("[data-act=bkGo]"); t = await txt(g, ".sheet"); check("not booked yet: it matches once the bank catches up", "once these are booked" in t and "Farmacia" in t, t); await g.click("[data-act=bkEnd]"); check("remembered as matched today", "Matched your bank today" in await txt(g, ".bk-l"))
        await g.wait_for_function("!dirty.size && !inflight.size", timeout=15000); check("the rest is marked as cleared, the pending one isn't", {x["payee"]: x["cleared"] for x in saved()}["Farmacia"] is False and all(x["cleared"] for x in saved() if x["payee"] != "Farmacia"))
        await g.click(".bk-l [data-act=bkOpen]"); await g.fill("#bk-v", f(bal)); await g.click("[data-act=bkGo]"); check("the same balance: it matches", "It matches." in await txt(g, ".sheet")); await shot(g, "match"); await g.click("[data-act=bkEnd]")
        await g.click(".bk-l [data-act=bkOpen]"); await g.fill("#bk-v", f(bal - 333)); await g.click("[data-act=bkGo]"); await g.click(".bk-fix summary"); check("the correction fits", await g.evaluate("(()=>{const s=document.querySelector('.sheet').getBoundingClientRect();return [...document.querySelectorAll('.bk-fix *')].every(e=>e.getBoundingClientRect().right<=s.right)})()")); await shot(g, "fix"); await g.click("[data-act=bkFix]"); check("a correction closes the gap", await g.evaluate(f"engine().bal['{acc[0]}']") == bal - 333 and "Matched" in await txt(g, ".bk-l"))
        # ---- off
        await g.evaluate("go('overview');V26.pyOpen()"); await g.wait_for_selector(".sheet [data-act=pyOff]"); await g.click(".sheet [data-act=pyOff]"); await g.wait_for_timeout(400); check("off: the phone's key stops", phone(key, "€1", "X")[0] != 200)
        # ---- the bars
        await g.evaluate("signOut?signOut():0") if await g.evaluate("typeof signOut==='function'") else await g.evaluate("session=null;S.mode='auth';render()"); await g.wait_for_selector("#lp"); await g.wait_for_timeout(400)
        bars = lambda: g.evaluate("(()=>{const e=[...document.querySelectorAll('.sf-e')].map(x=>getComputedStyle(x).backgroundColor);return [...e,getComputedStyle(document.body).backgroundColor,!!document.querySelector('#aubg')&&getComputedStyle(document.querySelector('#aubg')).display]})()")
        B = await bars(); check("signed out: sky above, sand below", B == ["rgb(158, 188, 241)", "rgb(184, 58, 9)", "rgb(158, 188, 241)", "block"], B)
        await g.evaluate("scrollTo({top:document.querySelector('.lp-pay').getBoundingClientRect().top+scrollY-200,behavior:'instant'})"); await g.wait_for_timeout(300); B = await bars(); check("in the white part both are white and the photograph is gone", B == ["rgb(255, 255, 255)"] * 3 + ["none"], B)
        await g.evaluate("scrollTo({top:document.body.scrollHeight,behavior:'instant'})"); await g.wait_for_timeout(300); B = await bars(); check("at the end the bottom is grey like the footer", B[1] == "rgb(245, 245, 247)", B)
        await g.evaluate("scrollTo({top:0,behavior:'instant'})"); await g.wait_for_timeout(300); B = await bars(); check("back up: sky again", B[0] == "rgb(158, 188, 241)" and B[3] == "block", B); check("the strips can't be seen or tapped", await g.evaluate("[...document.querySelectorAll('.sf-e')].every(e=>getComputedStyle(e).backgroundClip==='text'&&getComputedStyle(e).pointerEvents==='none')"))
        await g.evaluate("S.mode='loading';render();S.mode='unreachable';render()"); check("signed in: the app's own colours", await g.evaluate("!document.querySelector('.sf-e') && !document.body.style.backgroundColor"))
        for q in (g, h): check("no errors", not q.errs, q.errs)
        await b.close(); print(len(P), "passed,", len(F), "failed")
asyncio.run(main())
