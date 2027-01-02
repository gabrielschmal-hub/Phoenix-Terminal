# People who were invited making their own account, and deleting finished trips: the real app against a throwaway Postgres (never the live database).
# Same set-up as trips.py, with 001 to 008 loaded. python3 tests/invites.py [folder for pictures]
import noclose
import pathlib, sys
exec((pathlib.Path(__file__).parent / "trips.py").read_text().split("async def main")[0])
SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
G = ("00000000-0000-0000-0000-00000000000a", "gabrielschmal@gmail.com")
async def main():
    pg = Pg(); pg.q("truncate wealth.plans, wealth.trips cascade; delete from wealth_admin.access_requests;")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); lock = asyncio.Lock()
        async def person(who, start="signin", w=390, h=844):
            c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, locale="en-GB", timezone_id="Europe/Rome", service_workers="block"); g = await c.new_page(); g.who, g.errs = who, []; g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            async def h_(r):
                u = r.request.url; fn = u.split("/")[-1].split("?")[0]; body = json.loads(r.request.post_data or "{}")
                if "/auth/v1/signup" in u:
                    uid = str(uuid.uuid4()); lit = lambda x: "$z$" + x + "$z$"
                    async with lock: o = pg.q(f"insert into auth.users(id,email,raw_user_meta_data) values('{uid}',{lit(body['email'].lower())},jsonb_build_object('invite',{lit(body['data']['invite'])}));")
                    if "ERROR" in o: return await r.fulfill(status=500, json={"code": 500, "msg": "Database error saving new user"})
                    g.who = (uid, body["email"].lower())
                if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": g.who[0], "email": g.who[1]}} if g.who else {})
                async with lock: st, out = pg.rpc(fn, body, g.who if "authorization" in r.request.headers else None)
                await r.fulfill(status=st, body=json.dumps(out), content_type="application/json")
            await g.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await g.route("**/*.supabase.co/**", h_)
            await g.goto("http://localhost:8765/index.html#" + start, wait_until="commit"); return g
        async def signin(g, who):
            g.who = who; await g.wait_for_selector("#au-email"); await g.fill("#au-email", who[1]); await g.fill("#au-pw", "correct horse battery"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_function("S.mode==='cloud'")
        async def shot(g, n):
            if SHOTS: await g.wait_for_timeout(2900); await g.screenshot(path=f"{SHOTS}/{n}.png")
        async def signup(g, email, name=None, ok=True):
            if name: await g.fill("#au-name", name)
            await g.fill("#au-email", email); await g.fill("#au-pw", "walnut river candle 42"); await g.check("#au-ok"); await g.click('[data-act="auth"][data-v="signup"]')
            if ok: await g.wait_for_function("S.mode==='cloud'")
        async def ask(g, email): await g.fill("#au-email", email); await g.click('[data-act="auth"][data-v="ask"]')
        txt = lambda g, s="#app": g.inner_text(s)
        for u in (G, A): pg.rpc("pw_accept", {"p_version": "2099-01-01"}, u)
        def plan(who, name): pid = pg.rpc("pw_create_plan", {"p_name": name, "p_currency": "EUR"}, who)[1]; pg.rpc("pw_save", {"p_plan": pid, "p_doc": "meta", "p_body": META(), "p_rev": 0}, who); return pid
        home = plan(G, "Home"); plan(A, "Bea home")
        trip = pg.rpc("pw_trip_new", {"p_name": "Amsterdam", "p_currency": "EUR", "p_photo": "city", "p_people": ["Dad", "Marta"]}, G)[1]; link = pg.q("select link from wealth.trips;"); me = pg.q("select id from wealth.trip_people where user_id is not null;"); ids = pg.q("select id from wealth.trip_people where user_id is null order by name;").split("\n")
        pg.rpc("pw_trip_item", {"p_trip": trip, "p_key": None, "p_item": {"id": "dinner-one", "kind": "expense", "title": "Dinner", "day": "2026-12-22", "amount": 9000, "payer": me, "mode": "equal", "split": {me: 3000, ids[0]: 3000, ids[1]: 3000}, "weights": None}, "p_rev": 0}, G)
        # ---- a guest makes an account
        d = await person(None, "t=" + link); await d.wait_for_selector(".tp-join h1"); check("no account button before choosing a name", not await d.is_visible("#gsUp")); await d.click('[data-act=tpJoin]:has-text("Dad")'); await d.wait_for_selector(".tp-e")
        check("inside the trip there's a way to an account, at the top and below", await d.is_visible("#gsUp") and await d.locator(".tp-own [data-act=tpSignup]").count() == 2); await shot(d, "guest")
        await d.click("#gsUp"); await d.wait_for_selector('[data-v="ask"]'); t = await txt(d); check("he can only ask: an e-mail, no password, and it says who decides", "Ask for an account" in t and "Gabriel lets people in one by one" in t and "Amsterdam" in t and not await d.locator("#au-pw, #au-ok").count(), t); await shot(d, "form")
        await d.click('[data-act=tpBack]'); await d.wait_for_selector(".tp-e"); check("he can go back to the trip", True); await d.click("#gsUp"); await d.wait_for_selector('[data-v="ask"]')
        await ask(d, "bea@x.it"); await d.wait_for_selector(".banner.gold"); check("an e-mail that has an account goes to sign in", "already has an account" in await txt(d) and "Amsterdam" in await txt(d, ".banner.gold")); await d.click('[data-act=authUp][data-v="1"]')
        await ask(d, "Dad@x.it"); await d.wait_for_selector(".panel[role=status]"); check("the request is with Gabriel, and there is no account or invitation", "Your request is with Gabriel" in await txt(d) and pg.q("select count(*) from auth.users where email='dad@x.it';") == "0" and pg.q("select count(*) from wealth_admin.invites where email='dad@x.it';") == "0"); await shot(d, "asked")
        await d.click('.panel [data-act=tpBack]'); await d.wait_for_selector(".tp-hd h1"); check("the trip goes on working", "Amsterdam" in await txt(d))
        pg.rpc("pw_admin_set", {"p_email": "dad@x.it", "p_action": "approve"}, G); dc = pg.q("select code from wealth_admin.invites where email='dad@x.it';"); check("Gabriel's yes makes his personal link", len(dc) == 20, dc)
        await d.click("#gsUp"); await d.wait_for_selector('[data-v="ask"]'); await ask(d, "dad@x.it"); await d.wait_for_selector(".banner[role=alert]"); check("asking again says to open the link", "Open the personal link" in await txt(d)); await d.click('[data-act=tpBack]')
        await d.goto("about:blank"); await d.goto("http://localhost:8765/index.html#join=" + dc, wait_until="commit"); await d.wait_for_selector("#au-pw"); t = await txt(d); check("his link opens the form, and the trip comes along", "Create your account" in t and "Amsterdam" in t and await d.input_value("#au-name") == "Dad", t); await shot(d, "link")
        await signup(d, "Dad@x.it", "Aldemar"); await d.wait_for_selector(".bd-l a:has-text('Amsterdam')"); await d.wait_for_timeout(300); t = await txt(d)
        check("he has his own budget and the trip", "My plan" in t and "Only you" in t and "Amsterdam" in t and "€30.00" in t and "Home" not in t, t); check("the guest key is gone and the name in the trip is still his", await d.evaluate("localStorage.getItem('phoenix.wealth.trips')") == "{}" and pg.q("select p.name from wealth.trip_people p join auth.users u on u.id=p.user_id where u.email='dad@x.it';") == "Dad"); await shot(d, "mine")
        check("his name is on the account and the terms are recorded", pg.q("select p.name||(a.version is not null)::text from auth.users u join wealth.profiles p on p.user_id=u.id left join wealth.accepts a on a.user_id=u.id where u.email='dad@x.it';").startswith("Aldemar"), pg.q("select p.name from wealth.profiles p;"))
        await d.wait_for_timeout(1500); check("someone with their own budget isn't asked about one", not await d.locator(".sheet").count())
        await d.click('.bd-l [data-act=bdPlan]'); await d.wait_for_selector("#ob-n"); check("his budget starts with the first steps", await d.input_value("#ob-n") == "Aldemar", await d.input_value("#ob-n"))
        # a guest who has an account already
        m = await person(None, "t=" + link); await m.wait_for_selector(".tp-join h1"); await m.click('[data-act=tpJoin]:has-text("Marta")'); await m.wait_for_selector(".tp-own"); await m.click('.tp-own [data-v=in]'); await signin(m, A); await m.wait_for_selector(".bd-l a:has-text('Amsterdam')"); check("with an account already: sign in and it moves too", "Bea home" in await txt(m) and pg.q(f"select name from wealth.trip_people where user_id='{A[0]}';") == "Marta")
        # ---- on someone else's trip the admin is asked
        t2 = pg.rpc("pw_trip_new", {"p_name": "Oslo", "p_currency": "EUR", "p_photo": "", "p_people": ["Kim"]}, A)[1]; l2 = pg.q(f"select link from wealth.trips where id='{t2}';"); k = await person(None, "t=" + l2); await k.wait_for_selector(".tp-join h1"); await k.click('[data-act=tpJoin]:has-text("Kim")'); await k.wait_for_selector(".tp-own"); await k.click("#gsUp"); await k.wait_for_selector('[data-v="ask"]')
        await ask(k, "kim@x.it"); await k.wait_for_selector('.panel[role=status]'); check("on Bea's trip, Kim asks and Gabriel decides", "Your request is with Gabriel" in await txt(k) and pg.q("select name||note from wealth_admin.access_requests where email='kim@x.it';") == "KimIn the trip Oslo", await txt(k)); await k.click('.panel [data-act=tpBack]'); await k.wait_for_selector(".tp-hd h1"); check("and the trip still works", "Oslo" in await txt(k))
        # ---- the sign-in page for someone without an account (what happened to Aldemar on 2 January)
        n = await b.new_context(viewport={"width": 390, "height": 844}, locale="en-GB", service_workers="block"); q = await n.new_page(); ans = {}
        await q.route("**/*.supabase.co/**", lambda r: r.fulfill(status=ans["s"], json=ans["j"])); await q.goto("http://localhost:8765/index.html#signin"); await q.wait_for_selector("#au-email")
        async def says(v, s, j): ans.update(s=s, j=j); await q.fill("#au-email", "dad@x.it"); await q.fill("#au-pw", "walnut river candle 42"); await q.click(f'[data-act="auth"][data-v="{v}"]'); await q.wait_for_selector(".banner[role=alert]"); return await q.inner_text(".banner[role=alert]")
        t = await says("signin", 400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"}); check("wrong password, or no account: it says what's needed", "don't match" in t and "personal link Gabriel sends you" in t, t); await q.screenshot(path="/tmp/w/v28/door.png")
        t = await says("link", 500, {"code": 500, "error_code": "unexpected_failure", "msg": "Database error saving new user"}); check("a sign-in link without an account", "no account with this e-mail yet" in t and "personal link" in t, t)
        t = await says("signin", 400, {"code": 400, "error_code": "user_banned", "msg": "User is banned"}); check("an account that was switched off", "can't open Phoenix" in t and "Ask Gabriel" in t, t); await n.close()
        # ---- the admin shares his budget
        g = await person(None); await signin(g, G); await g.wait_for_selector("#bdBtn:not([hidden])"); await g.evaluate("V26.plOpen()"); await g.wait_for_selector("#sh-email"); await g.fill("#sh-email", "sis@x.it"); await g.click('[data-act=sharePlan]'); await g.wait_for_selector('.sheet [data-act=adLink]'); code = await g.get_attribute('.sheet [data-act=adLink]', "data-v"); check("after sharing, the personal link is there to send", len(code) == 20 and "sis@x.it" in await txt(g, ".sheet"), code); await shot(g, "share")
        await g.click('.sheet [data-act=plOpen]'); await g.wait_for_selector('.sheet [data-act=plLink]'); check("and later too, next to their name", True)
        s = await person(None, "join=" + code); await s.wait_for_selector("#au-email"); await signup(s, "sis@x.it"); await s.wait_for_selector("#bdBtn:not([hidden])"); check("she sees the shared budget", "Home" in await txt(s, "#bdBtn")); await s.wait_for_selector(".sheet [data-v=own]", timeout=4000); check("and hears she can have her own", "nobody else sees it" in await txt(s, ".sheet")); await shot(s, "own")
        await s.click(".sheet [data-act=cancel]"); await s.click("#bdBtn"); await s.wait_for_selector(".bd-l"); check("it stays in Your budgets", "Start your own budget" in await txt(s)); await s.click('.bd-l [data-v=own]'); await s.click("#p-ok"); await s.wait_for_selector("#ob-n"); check("her own budget opens, empty", await s.evaluate("S.plans.length===2 && S.plan.role==='owner' && !S.meta?.settings")); await s.evaluate("go('budgets')"); await s.wait_for_timeout(300); check("the offer goes away once she has one", "Start your own budget" not in await txt(s))
        await s.reload(); await s.wait_for_function("S.mode==='cloud'"); await s.wait_for_timeout(2000); check("she isn't asked again", not await s.locator(".sheet").count())
        await g.evaluate("V26.adOpen()"); await g.wait_for_selector(".ad-p"); t = await txt(g, ".sheet"); check("Gabriel sees how each person came", "Only these people can sign in" in t and "came through the budget “Home”" in t and "In the trip Oslo" in t, t); await shot(g, "admin"); await g.evaluate("closeSheet()")
        # ---- finished trips
        await g.evaluate(f"location.hash='trip/{trip}'"); await g.wait_for_selector(".tp-hd h1"); check("not offered to finish while someone owes", not await g.locator('.tp-me [data-v=close]').count()); await g.click('[data-act=tpSettleUp]')
        while await g.locator('.sheet [data-act=tpPaid]').count(): await g.locator('.sheet [data-act=tpPaid]').first.click(); await g.wait_for_timeout(500)
        await g.evaluate("closeSheet()"); await g.wait_for_selector('.tp-me [data-v=close]'); check("everyone even: it offers to finish", "Is the trip over?" in await txt(g, ".tp-me")); await shot(g, "even"); await g.click('.tp-me [data-v=close]'); await g.wait_for_selector(".tp-done [data-act=tpDrop]"); check("finished: delete is right there", True); await shot(g, "finished")
        await d.evaluate(f"location.hash='trip/{trip}'"); await d.wait_for_selector(".tp-done [data-act=tpHide]"); check("Dad can't delete it for everyone, only take it off his list", not await d.locator("[data-act=tpDrop]").count()); await d.click(".tp-done [data-act=tpHide]"); await d.wait_for_selector(".tp-un"); check("gone from his list, with Undo", "Amsterdam" not in await txt(d)); await d.click(".tp-un button"); await d.wait_for_selector(".tp-fin"); check("Undo brings it back, under Finished", "Amsterdam" in await txt(d, ".tp-fin")); await d.click(".tp-fin [data-act=tpHide]"); await d.wait_for_selector(".tp-un"); await d.wait_for_timeout(300)
        await g.click(".tp-back"); await g.wait_for_selector(".tp-fin"); check("still there for Gabriel", "Amsterdam" in await txt(g, ".tp-fin")); await shot(g, "list"); await g.click(".tp-fin [data-act=tpDrop]"); check("it says what goes", "all 3 people" in await txt(g, ".sheet"), await txt(g, ".sheet")); await shot(g, "ask"); await g.click(".sheet [data-act=tpDrop2]"); await g.click(".sheet [data-act=tpDropGo]"); await g.wait_for_selector(".tp-un"); await g.wait_for_timeout(300); check("deleted from the list after two questions", "Amsterdam" not in await txt(g)); await shot(g, "undo")
        await g.click(".tp-un button"); await g.wait_for_selector(".tp-fin"); check("Undo brings the whole trip back", pg.q(f"select count(*) from wealth.trip_items i join wealth.trips t on t.id=i.trip_id where t.deleted_at is null and t.id='{trip}';") >= "3"); await g.click(".tp-fin [data-act=tpDrop]"); await g.click(".sheet [data-act=tpDrop2]"); await g.click(".sheet [data-act=tpDropGo]"); await g.wait_for_selector(".tp-un"); await m.evaluate(f"location.hash='trip/{trip}'"); await m.wait_for_selector(".empty h2"); check("others see it's gone", "deleted" in await txt(m))
        for w in (390, 320):
            for q in (d, m, g, s, k): await q.set_viewport_size({"width": w, "height": 760})
            await g.wait_for_timeout(200); bad = [await q.evaluate("document.documentElement.scrollWidth>innerWidth") for q in (d, m, g, s, k)]; check(f"nothing sideways at {w}", not any(bad), bad)
        for q, n in ((d, "Dad"), (m, "Marta"), (k, "Kim"), (g, "Gabriel"), (s, "sister")): check("no errors for " + n, not q.errs, q.errs)
        await b.close(); print(len(P), "passed,", len(F), "failed")
asyncio.run(main())
