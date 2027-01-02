# Adding a transaction, sheets you can pull down, the iPhone keyboard, scheduled payments that say so, the bar that shows what's left (v2.28).
# Usage: python3 tests/add.py  (web server on 8765)
import asyncio, sys
from playwright.async_api import async_playwright
P, F = [], []
def check(n, ok, d=""): (P if ok else F).append(n + ("" if ok else f" — {str(d)[:600]}"))
NOW = "2027-01-15T10:00:00+01:00"
# a small budget: food 200 with 80 spent, investing 50 all spent, gym untouched, coach 34.09 left over from before, a goal, one category that went over
FIX = r"""() => { const C = (id, name, emoji, target) => ({ id, group: 'g', name, emoji, ...(target ? { target } : {}) }), T = a => ({ type: 'monthly', amount: a });
  S.members = []; S.plan = null; S.moves = []; S.tx = {}; if (window.PY) PY.list = [];
  S.meta = { settings: { currency: 'EUR', created: '2026-11-01', app: 1, schema: 1 }, accounts: [{ id: 'a1', name: 'Main account', type: 'checking', onBudget: true }, { id: 'cc', name: 'AMEX', type: 'credit', onBudget: true }, { id: 'inv', name: 'Funds', type: 'investment', onBudget: false }], groups: [{ id: 'cg', name: 'Credit card payments', sys: 'cc' }, { id: 'g', name: 'Monthly' }],
    cats: [{ id: 'ccp', group: 'cg', name: 'AMEX', ccAccount: 'cc' }, C('food', 'Food', '🛒', T(20000)), C('inv1', 'Investing', '📈', T(5000)), C('gym', 'Gym', '🏋️', T(12000)), C('coach', 'Coach', '🏷️'), C('hol', 'Holiday', '🏖️', { type: 'balance', amount: 100000 }), C('shop', 'Shopping', '🛍️'), C('rent', 'Rent', '🏠', T(95000)), C('none', 'Nothing here', '📦')] };
  const put = (id, date, amount, payee, cat, x) => { const m = date.slice(0, 7); (S.tx[m] = S.tx[m] || []).push({ id, ts: 1, date, account: 'a1', amount, payee, cat, cleared: true, ...x }); };
  put('s0', '2026-12-01', 500000, 'Starting balance', 'rta', { start: true }); put('t1', '2027-01-03', -5000, 'Esselunga', 'food'); put('t2', '2027-01-10', -3000, 'Esselunga', 'food'); put('t3', '2027-01-05', -5000, 'Broker', 'inv1'); put('t4', '2027-01-06', -4000, 'Zara', 'shop');
  S.assign = { '2026-12': { coach: 3409, hol: 30000 }, '2027-01': { food: 20000, inv1: 5000, gym: 12000, shop: 2500, rent: 95000 } }; invalidate(); go('overview'); render(); }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def new(lang="en", w=393, h=852, try_=None, touch=True, fix=True, opt=None):
            c = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, locale="en-GB", timezone_id="Europe/Rome", **(opt or {})); g = await c.new_page(); g.errs = []; g.on("pageerror", lambda e: g.errs.append(str(e)))
            await g.clock.set_fixed_time(NOW); await g.add_init_script("localStorage.setItem('phoenix.wealth.closed.demo', '2026-12'); localStorage.setItem('phoenix.wealth.guide', '{\"no\":1}');" + (f"window.PX_TRY = {try_};" if try_ else ""))
            await g.goto(f"http://localhost:8765/index.html?demo&lang={lang}#overview"); await g.wait_for_selector(".ov-now"); await g.wait_for_timeout(300)
            if fix: await g.evaluate(FIX)
            g.cdp = await c.new_cdp_session(g); return g
        async def end(g, n): check("no errors: " + n, not g.errs, g.errs); await g.context.close()
        T = lambda g, s=".sheet": g.inner_text(s)
        J = lambda g, x: g.evaluate(x)
        async def keys(g, s, act="qaKey"):
            for k in s: await g.tap(f'[data-act="{act}"][data-v="{k}"]')
        async def drag(g, x0, y0, x1, y1, n=12, ms=12):
            await g.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
            for i in range(1, n + 1): await g.cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * i / n, "y": y0 + (y1 - y0) * i / n}]}); await asyncio.sleep(ms / 1000)
            await g.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); await g.wait_for_timeout(420)
        sheet = lambda g: g.locator(".sheet").count()

        # ---------- what's left while you add, on each of the pages ----------
        for v in VARIANTS:
            g = await new(try_=f"{{qa:{v}}}"); n = f"page {v}: "; await g.tap("#fab"); await keys(g, "24")
            if v == 3: await g.tap("[data-act=qaNext]"); t = await T(g, "#qa-list"); check(n + "every category says what it has and what it will have", "€120.00" in t and "€96.00 after" in t and "€24.00 too much" in t and "€34.09" in t, t); await g.tap('[data-act=qaPick][data-v="food"]')
            else:
                check(n + "says to pick one first", "Tap the category" in await T(g, "#qa-left"), await T(g, "#qa-left")); t = await T(g, "#qa-tiles" if v == 2 else "#qa-cats"); check(n + "the categories say what they have", ("€120" if v == 2 else "€120.00") in t and "Food" in t, t)
                await g.tap('[data-act=qaCat][data-v="food"]'); t = await T(g, "#qa-left"); check(n + "now and after", t == "Food: €120.00 now, €96.00 after this", t)
                await keys(g, "0"); t = await T(g, "#qa-left"); check(n + "and when it's too much", t == "Food has €120.00. This is €120.00 too much.", t); await keys(g, "⌫")
                await J(g, "(() => { const s = document.querySelector('[data-qa=all]'); s.value = 'coach'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); t = await T(g, "#qa-left"); check(n + "one from the long list", t.startswith("Coach: €34.09 now, €10.09"), t)
                o = await J(g, "[...document.querySelectorAll('[data-qa=all] option')].map(x => x.textContent).join('|')"); check(n + "the long list says it too", "Coach · €34.09" in o and "Gym · €120.00" in o, o)
                if v == 2: check(n + "the chosen one is among the tiles", await g.locator('.qt.on[data-v="coach"]').count() == 1)
                await g.tap('[data-act=qaCat][data-v="food"]'); await g.tap("[data-act=qaSave]")
            check(n + "saved, and the message says what's left", "€24.00" in await T(g, ".toast") and "€96.00" in await T(g, ".toast"), await T(g, ".toast")); check(n + "it's in", await J(g, "budgetFor('2027-01').rows.food.available") == 9600); check(n + "closed", await sheet(g) == 0)
            # money in, an account that isn't in the budget
            await g.tap("#fab"); await keys(g, "5"); await g.tap('[data-act=qaKind][data-v="in"]')
            if v == 3: await g.tap("[data-act=qaNext]")
            check(n + "money in needs no category", "Adds to the money left to plan" in await T(g)); await g.tap("[data-act=qaSave]"); check(n + "money in is saved", "Received €5.00" in await T(g, ".toast"))
            await g.tap("#fab"); await keys(g, "7")
            if v == 3: await g.tap("[data-act=qaNext]")
            await g.select_option("#qa-acc", "inv"); check(n + "an account outside the budget", "isn't part of your budget" in await T(g)); await g.tap("[data-act=qaSave]"); check(n + "saved without a category", await J(g, "allTx().find(t => t.account === 'inv' && t.amount === -700)?.cat") is None)
            s = await J(g, "openQuickAdd(), (() => { const s = document.querySelector('.sheet'); return [s.scrollWidth - s.clientWidth, s.scrollHeight - s.clientHeight] })()"); check(n + "fits the screen", s[0] <= 0 and (v == 3 or s[1] <= 0), s); await end(g, f"page {v}")
        # small phone, larger text, other languages
        for lang in ("en", "it", "pt"):
            for w, h in ((320, 568), (375, 667), (430, 932), (768, 1024)):
                g = await new(lang, w, h); await g.tap("#fab"); await keys(g, "24"); await g.tap('[data-act=qaCat][data-v="food"]'); r = await J(g, "(() => { const s = document.querySelector('.sheet'), b = document.querySelector('[data-act=qaSave]').getBoundingClientRect(); return [s.scrollWidth - s.clientWidth, b.bottom <= innerHeight + 1 || s.scrollHeight > s.clientHeight, [...document.querySelectorAll('.qt-n b')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)] })()"); check(f"{lang} {w}: fits, no amount cut off", r[0] <= 0 and r[1] and not r[2], r)
                if h == 568: await J(g, "document.querySelector('[data-act=qaSave]').scrollIntoView()"); await g.tap("[data-act=qaSave]"); check(f"{lang} {w}: can be saved", await sheet(g) == 0)
                await end(g, f"{lang} {w}")
        # ---------- the full page ----------
        g = await new(); await J(g, "openTxSheet(null)"); await g.fill("#t-amt", "30"); await g.select_option("#t-cat", "food"); check("full page: now and after", await T(g, "#t-left") == "Food: €120.00 now, €90.00 after this", await T(g, "#t-left"))
        await g.tap('[data-act=txKind][data-v="in"]'); check("full page: nothing about money in", not await T(g, "#t-left")); await J(g, "closeSheet()")
        await J(g, "openTxSheet(findTx('t2').t)"); check("changing one: what it took is given back first", await T(g, "#t-left") == "Food: €150.00 now, €120.00 after this", await T(g, "#t-left")); await g.fill("#t-amt", "150"); check("all of it", "€0.00 after" in await T(g, "#t-left")); await g.fill("#t-date", "2026-12-20"); check("another month is named", "December 2026" in await T(g, "#t-left"), await T(g, "#t-left")); await J(g, "closeSheet()")
        await J(g, "toggleHide()"); await g.tap("#fab"); await g.tap('[data-act=qaCat][data-v="food"]'); check("hidden amounts stay hidden", "120" not in await T(g, ".sheet"), await T(g)); await J(g, "toggleHide()"); await end(g, "full page")

        # ---------- pulling a page down ----------
        g = await new(); await g.tap("#fab"); y = (await g.locator(".sheet").bounding_box())["y"]
        await drag(g, 200, y + 30, 200, y + 70, n=10, ms=40); check("a small pull does nothing", await sheet(g) == 1); check("and it goes back", await J(g, "getComputedStyle(document.querySelector('.sheet')).transform") in ("none", "matrix(1, 0, 0, 1, 0, 0)"))
        await drag(g, 200, y + 30, 200, y + 330); check("pulled down: closed", await sheet(g) == 0); check("nothing typed, nothing asked", await g.locator(".toast").count() == 0)
        await g.tap("#fab"); await keys(g, "42"); await g.tap('[data-act=qaCat][data-v="gym"]'); await g.fill("#qa-payee", "Virgin"); n0 = await J(g, "allTx().length"); await drag(g, 200, y + 30, 200, y + 330); check("closed with something typed: says so", "Closed without saving" in await T(g, ".toast"), await T(g, ".toast")); check("nothing was saved", await J(g, "allTx().length") == n0)
        await g.tap(".toast.do button"); check("open it again", await sheet(g) == 1); check("with everything in it", "42" in await T(g, "#qa-amt") and await g.input_value("#qa-payee") == "Virgin" and await g.locator('.on[data-v="gym"]').count() == 1); await keys(g, "0"); check("and it still works", "420" in await T(g, "#qa-amt")); await keys(g, "⌫"); await g.tap("[data-act=qaSave]"); check("saved after all", await J(g, "allTx().length") == n0 + 1)
        await g.tap("#fab"); by = await g.locator('[data-v="5"][data-act=qaKey]').bounding_box(); await drag(g, by["x"] + 30, by["y"] + 20, by["x"] + 30, by["y"] + 280); check("from the number pad too", await sheet(g) == 0)
        await g.tap("#fab"); await keys(g, "1"); by = await g.locator('[data-v="5"][data-act=qaKey]').bounding_box(); await drag(g, by["x"] + 10, by["y"] + 20, by["x"] + 130, by["y"] + 30); check("sideways isn't down", await sheet(g) == 1); await g.touchscreen.tap(200, 20); await g.wait_for_timeout(100); check("a tap beside it can be taken back too", await g.locator(".toast.do").count() == 1); await g.tap("#fab"); check("a new page clears that message", await g.locator(".toast.do").count() == 0 and "0.00" in await T(g, "#qa-amt")); await J(g, "closeSheet()")
        await J(g, "openLetter('monthly')"); await J(g, "document.querySelector('.sheet').scrollTop = 300"); await drag(g, 200, 300, 200, 560); check("in the middle of a letter a pull scrolls, it doesn't close", await sheet(g) == 1); await J(g, "document.querySelector('.sheet').scrollTop = 0"); await drag(g, 200, 300, 200, 620); check("from the top it closes", await sheet(g) == 0); await end(g, "pulling")
        g = await new(opt={"reduced_motion": "reduce"}); await g.tap("#fab"); await drag(g, 200, 300, 200, 600); check("less motion: closes", await sheet(g) == 0); await end(g, "less motion")

        # ---------- the keyboard of an iPhone lies over the page ----------
        KB = "h => { Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => h }); visualViewport.dispatchEvent(new Event('resize')); }"
        g = await new()
        for name, open_, fld in (("schedule", "openScheduleSheet()", "#sc-name"), ("schedule, amount", "openScheduleSheet()", "#sc-amt"), ("full page, amount", "openTxSheet(null)", "#t-amt"), ("full page, last field", "openTxSheet(null)", "#t-memo"), ("account", "openAccountSheet()", "#a-bal"), ("afford", "openAfford()", "#af-amt"), ("quick add, shop", "openQuickAdd()", "#qa-payee")):
            await g.evaluate(KB, 852); await J(g, open_); await g.evaluate(f"document.querySelector('{fld}').focus()"); await g.evaluate(KB, 500); await g.wait_for_timeout(450)
            r = await J(g, f"(() => {{ const s = document.querySelector('.sheet').getBoundingClientRect(), f = document.querySelector('{fld}').getBoundingClientRect(); return [s.top, s.bottom, f.top, f.bottom] }})()"); check(f"keyboard, {name}: the page sits above it", r[1] <= 501 and r[0] >= 0, r); check(f"keyboard, {name}: the field is in view", r[2] >= r[0] and r[3] <= 500, r)
            await J(g, "document.activeElement.blur()"); await g.evaluate(KB, 852); await g.wait_for_timeout(450); r = await J(g, "document.querySelector('.sheet').getBoundingClientRect().bottom"); check(f"keyboard gone, {name}: back at the bottom", abs(r - 852) < 2, r); await J(g, "closeSheet()")
        # checking a balance: our own keys, no keyboard
        await J(g, "V26.bkOpen('cc')"); check("balance: no field that opens a keyboard", await g.locator(".sheet input:visible").count() == 0); await keys(g, "12,50", "bkKey"); check("balance: what you type", await T(g, "#bk-amt") == "€12.50"); await g.tap("[data-act=bkGo]"); t = await T(g); check("balance: compared", "You owe €12.50 more than Phoenix says." in t, t); check("balance: the keys make room", not await g.locator("#bk-pad").is_visible())
        await g.tap("#bk-amt"); check("balance: a tap brings them back", await g.locator("#bk-pad").is_visible() and not await T(g, "#bk-out")); await keys(g, "⌫⌫⌫⌫⌫0", "bkKey"); await g.tap("[data-act=bkGo]"); check("balance: nothing owed matches", "It matches." in await T(g), await T(g)); await g.tap("[data-act=bkEnd]")
        await J(g, "V26.bkOpen('a1')"); await keys(g, "40", "bkKey"); await g.tap("[data-act=bkNeg]"); check("balance: below zero", "€40.00" in await T(g, "#bk-amt") and "-" in (await T(g, "#bk-amt")).replace("−", "-"), await T(g, "#bk-amt")); await g.tap("[data-act=bkGo]"); check("balance: compared below zero", "less" in await T(g, "#bk-out"), await T(g, "#bk-out")); await end(g, "keyboard")
        g = await new(w=1280, h=800, touch=False); await J(g, "V26.bkOpen('cc')"); check("balance on a computer: a field", await g.locator("#bk-v:visible").count() == 1 and await g.evaluate("document.activeElement.id") == "bk-v"); await end(g, "computer")

        # ---------- letters don't slide sideways ----------
        for lang in ("en", "it", "pt"):
            g = await new(lang, fix=False); await J(g, "(() => { for (const m in S.tx) for (const t of S.tx[m]) t.amount *= 7; S.meta.cats.forEach((c, i) => { if (i % 3 === 0 && !c.ccAccount) c.name += ' and everything else'; }); invalidate(); render(); })()")
            for k in ("weekly", "monthly", "quarterly"):
                r = await J(g, f"openLetter('{k}'), (() => {{ const s = document.querySelector('.sheet'); s.scrollLeft = 50; return [s.scrollWidth - s.clientWidth, s.scrollLeft] }})()"); check(f"{lang} {k}: nothing wider than the page", r == [0, 0], r)
            await end(g, f"{lang} letters")

        # ---------- scheduled payments say so ----------
        g = await new(); await J(g, "(() => { S.meta.scheduled = [{ id: 'r1', name: 'Rent', amount: -95000, cat: 'rent', account: 'a1', freq: 'month', start: '2027-01-15', auto: true }]; scRunDue(); })()")
        t = await T(g, ".sc-n"); check("added: the overview says so", "A scheduled payment was added" in t and "Rent" in t and "Added today, Main account" in t and "€950.00" in t, t); check("added once", await J(g, "allTx().filter(t => t.sched).length") == 1); await J(g, "scRunDue()"); check("not again", await J(g, "allTx().filter(t => t.sched).length") == 1)
        # adding it by hand as well
        await g.tap("#fab"); await keys(g, "950"); t = await T(g, "#qa-left"); check("by hand too: it warns", "Rent is already in." in t and "€950.00" in t, t); check("the button says what it does", await T(g, "#qa-go") == "Add it again"); await keys(g, "1"); check("another amount, no warning", "already" not in await T(g, "#qa-left") and await T(g, "#qa-go") == "Save"); await J(g, "closeSheet()")
        await J(g, "openTxSheet(null)"); await g.fill("#t-amt", "940"); await g.fill("#t-payee", "rent"); check("full page: nearly the same, same name", "already in" in await T(g, "#t-left") and await T(g, ".sheet [data-act=saveTx]") == "Add it again", await T(g, "#t-left")); await J(g, "closeSheet()"); await J(g, "openTxSheet(allTx().find(t => t.sched))"); check("no warning about itself", "already" not in await T(g, "#t-left")); await J(g, "closeSheet()")
        await g.tap("[data-act=scNewOpen]"); t = await T(g); check("why it's there", "Phoenix added this today, because you scheduled it: every month." in t and "€0.00" in t, t); await g.tap("[data-act=scOut]"); check("taken out", await J(g, "allTx().filter(t => t.sched).length") == 0 and "Rent taken out" in await T(g, ".toast")); await J(g, "scRunDue()"); check("and it stays out", await J(g, "allTx().filter(t => t.sched).length") == 0); await g.tap(".toast.do button"); check("undo", await J(g, "allTx().filter(t => t.sched).length") == 1); check("and it doesn't ask again", await g.locator(".sc-n").count() == 0)
        await J(g, "(() => { const t = allTx().find(t => t.sched); delete t.told; render(); })()"); await g.tap("[data-act=scSeen]"); check("OK puts the card away", await g.locator(".sc-n").count() == 0 and await J(g, "allTx().find(t => t.sched).told") == 1)
        await J(g, "openTxSheet(allTx().find(t => t.sched))"); await g.fill("#t-memo", "x"); await g.tap("[data-act=saveTx]"); check("a change later doesn't bring it back", await g.locator(".sc-n").count() == 0)
        # already there from the bank
        await J(g, "(() => { S.meta.scheduled.push({ id: 'n1', name: 'Netflix', amount: -1299, cat: 'shop', account: 'a1', freq: 'month', start: '2027-01-14', auto: true }); putTx({ id: 'b1', ts: 1, date: '2027-01-13', account: 'a1', amount: -1399, payee: 'NETFLIX', cat: 'shop' }); scRunDue(); })()"); check("the same name at nearly the same price isn't added twice", await J(g, "allTx().filter(t => t.sched === 'n1').length") == 0)
        # ask first
        await J(g, "openScheduleSheet()"); await g.fill("#sc-name", "Piano"); await g.fill("#sc-amt", "60"); await g.select_option("#sc-cat", "coach"); await g.fill("#sc-start", "2027-01-14"); check("three ways", await J(g, "document.querySelector('#sc-auto').options.length") == 3 and await g.input_value("#sc-auto") == "1"); await g.select_option("#sc-auto", "ask"); await g.tap("[data-act=scSave]")
        await J(g, "scRunDue()"); t = await T(g, ".sc-n"); check("asks: not added by itself", await J(g, "allTx().some(t => t.payee === 'Piano')") is False); check("asks on the overview", "1 waiting for your OK" in t and "Add it? Due yesterday" in t.replace("\n", " "), t)
        await g.tap("[data-act=scAskOpen]"); check("asks: and says what it does to the category", "€25.91 too much" in await T(g, "#sk-left"), await T(g, "#sk-left")); await g.fill("#sk-amt", "30"); check("another amount", "€4.09 after this" in await T(g, "#sk-left")); await g.tap("[data-act=scYes]"); check("added with that amount, on its day", await J(g, "(t => [t.amount, t.date])(allTx().find(t => t.payee === 'Piano'))") == [-3000, "2027-01-14"]); check("and the card is gone", await g.locator(".sc-n").count() == 0)
        await J(g, "(() => { S.meta.scheduled.push({ id: 'k1', name: 'Club', amount: -2000, cat: 'gym', account: 'a1', freq: 'month', start: '2027-01-15', auto: false, ask: true }, { id: 'k2', name: 'Salary', amount: 210000, cat: 'rta', account: 'a1', freq: 'month', start: '2027-01-15', auto: false, ask: true }); render(); })()"); check("money in asks differently", "Did it come in?" in await T(g, ".sc-n")); await g.tap('[data-act=scAskOpen][data-id="k1"]'); await g.tap("[data-act=scSkip]"); check("not this time", "Club" not in await T(g, ".sc-n") and not await J(g, "allTx().some(t => t.payee === 'Club')"))
        await g.tap('[data-act=scAskOpen][data-id="k2"]'); await g.tap("[data-act=scYes]"); check("income goes to what's left to plan", await J(g, "allTx().find(t => t.payee === 'Salary').cat") == "rta")
        # an old calendar-only one, switched on today, leaves the past alone
        await J(g, "(() => { S.meta.scheduled = [{ id: 'o1', name: 'Gym', amount: -4500, cat: 'gym', account: 'a1', freq: 'month', start: '2026-09-05', auto: false }]; save('meta'); openScheduleSheet('o1'); })()"); check("an old one is as it was", await g.input_value("#sc-auto") == "0"); await g.select_option("#sc-auto", "1"); await g.tap("[data-act=scSave]"); n0 = await J(g, "allTx().length"); await J(g, "scRunDue()"); check("switched on later: nothing from before is added", await J(g, "allTx().length") == n0); await end(g, "scheduled")
        g = await new(); await J(g, "(() => { S.meta.scheduled = [{ id: 'r1', name: 'Rent', amount: -95000, cat: 'rent', account: 'a1', freq: 'month', start: '2027-01-15', auto: true }]; scRunDue(); BACKEND = 'supabase'; S.plan = { plan_id: 'x', name: 'x', role: 'viewer', members: 2 }; render(); })()"); check("someone who can only look isn't asked", await g.locator(".sc-n").count() == 0); await end(g, "viewer")

        # ---------- the bar shows what's left ----------
        g = await new(); await J(g, "go('budget')"); await g.wait_for_selector(".crow")
        R = {r[0]: r[1:] for r in await J(g, "[...document.querySelectorAll('.crow')].map(r => [r.dataset.cid, r.querySelector('.bar i') ? r.querySelector('.bar i').style.width : null, r.querySelector('.bar i') ? r.querySelector('.bar i').style.background : '', (r.querySelector('.meta') || {}).textContent || ''])")}
        check("partly spent", R["food"] == ["60%", "var(--green)", "Spent €80 of €200"], R["food"]); check("all spent: empty, not full", R["inv1"][0] == "0%" and R["inv1"][2] == "All €50 spent", R["inv1"]); check("untouched: full", R["gym"] == ["100%", "var(--green)", "Nothing spent yet"], R["gym"]); check("money left from before, no target", R["coach"][0] == "100%", R["coach"]); check("a goal has its own colour", R["hol"][0] == "30%" and R["hol"][1:] == ["var(--accent)", "€300 of €1,000 saved"], R["hol"]); check("over: red", R["shop"][1:] == ["var(--red)", "€15.00 over"], R["shop"]); check("nothing there: no bar", R["none"][0] is None, R["none"]); check("the card's own line isn't green", "green" not in R["ccp"][1], R["ccp"])
        await end(g, "bar")
        for lang in ("en", "it", "pt"):
            g = await new(lang); await J(g, "go('budget')"); await g.wait_for_selector(".crow"); r = await J(g, "[...document.querySelectorAll('.crow .meta')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)"); check(f"{lang}: the line under the bar isn't cut off", not r, r); await end(g, lang + " bar")
        await b.close()
    print("\n".join("FAIL " + x for x in F)); print(f"{len(P)} passed, {len(F)} failed"); sys.exit(bool(F))
VARIANTS = (1, 2, 3)
asyncio.run(main())
