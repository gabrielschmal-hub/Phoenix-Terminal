# Feature checks for v2.3 on sample data (no account needed). Usage: python3 features.py
import asyncio, pathlib, sys
from playwright.async_api import async_playwright
BASE = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri()
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/pw-feat"); OUT.mkdir(exist_ok=True)
fails, passes = [], []
def check(name, ok, detail=""):
    (passes if ok else fails).append(name + ("" if ok else f" — {detail}"))
async def page(b, w=390, when=None):
    ctx = await b.new_context(viewport={"width": w, "height": 844}, timezone_id="Europe/Rome", locale="en-GB", device_scale_factor=2)
    pg = await ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    if when: await pg.clock.set_fixed_time(when)
    await pg.goto(BASE + "?demo#overview"); await pg.wait_for_timeout(500)
    return ctx, pg, errs
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        # 1 quick add
        ctx, pg, errs = await page(b)
        n0 = await pg.evaluate("allTx().length")
        await pg.click("#fab"); await pg.wait_for_timeout(300)
        for k in ["1", "2", ",", "5"]: await pg.click(f'[data-act="qaKey"][data-v="{k}"]')
        amt = await pg.text_content("#qa-amt"); check("quick add amount reads €12.50", "12.50" in amt, amt)
        check("quick add shows usual combos", await pg.locator(".qa-combo").count() > 0)
        await pg.screenshot(path=str(OUT / "quickadd.png"))
        await pg.locator(".qa-chip[data-act=qaCat]").first.click(); await pg.click('[data-act="qaSave"]'); await pg.wait_for_timeout(300)
        check("quick add saves a transaction", await pg.evaluate("allTx().length") == n0 + 1)
        # 3 payee memory
        cid = await pg.evaluate("learnedCat('Esselunga')"); name = await pg.evaluate(f"cat('{cid}')?.name") if cid else None
        check("payee memory: Esselunga → Groceries", name == "Groceries", str(name))
        await pg.click("#fab"); await pg.fill("#qa-payee", "Esselunga"); await pg.dispatch_event("#qa-payee", "input"); await pg.wait_for_timeout(150)
        check("quick add picks the learned category", await pg.locator(".qa-chip.on").count() == 1)
        await pg.evaluate("closeSheet()")
        # 2 import matching: a bank row that matches a manual entry is skipped and lends its payee
        r = await pg.evaluate("""() => { const t = allTx().find(x => x.payee === 'Landlord'); const acc = acct(t.account).name;
          IMP = { accId: t.account }; ingestText('Date,Payee,Amount\\n' + addDays(t.date, 1) + ',Bonifico Affitto,' + (t.amount/100) + '\\n' + addDays(today(), -1) + ',Esselunga,-23.40', 'bank.csv');
          return document.querySelector('.sheet')?.innerText || '' }""")
        check("import recognises the matching rent payment", "already" in r.lower(), r[:200])
        # 4 afford
        await pg.evaluate("closeSheet(); S.report = 'fc'; go('reports')"); await pg.wait_for_timeout(400)
        check("safe to spend sits on Forecast, not Overview", await pg.locator(".wk-card").count() == 1)
        await pg.locator('[data-act="afford"]').first.click(); await pg.fill("#af-amt", "400"); await pg.dispatch_event("#af-amt", "input"); await pg.wait_for_timeout(150)
        out = await pg.text_content("#af-out"); check("afford check answers", "short" in out or "Safe to spend" in out, out[:120])
        await pg.screenshot(path=str(OUT / "afford.png")); await pg.evaluate("closeSheet()")
        # what-if: lose the job from next month
        await pg.evaluate("closeSheet(); S.report = 'fc'; go('reports')"); await pg.wait_for_timeout(300)
        await pg.click('[data-act="wiPreset"][data-v="job"]'); await pg.wait_for_timeout(200)
        await pg.click('[data-act="wiSave"]'); await pg.wait_for_timeout(300)
        txt = await pg.text_content("#app")
        check("what-if 'I lose my job' shows when money runs out", "run out in" in txt and "Your scenario" in txt, txt[txt.find("What if"):txt.find("What if")+80])
        await pg.screenshot(path=str(OUT / "whatif.png"), full_page=True)
        await pg.click('[data-act="wiPreset"][data-v="cut"]'); await pg.wait_for_timeout(200); await pg.click('[data-act="wiSave"]'); await pg.wait_for_timeout(200)
        check("what-ifs stack", await pg.evaluate("wiList().length") == 2)
        rows = await pg.evaluate("(() => { const b = wiBase(); const a = wiProject(b, []), c = wiProject(b, wiList()); return [a[11].bal, c[11].bal, c[0].inc, b.inc] })()")
        check("job loss: no income from next month, balance lower than as now", rows[2] == 0 and rows[1] < rows[0], str(rows))
        await pg.evaluate("S.meta.whatif = []; render()")
        # one-off only touches its month
        await pg.evaluate("S.meta.whatif = [{id:'x', type:'oneoff', from: addMonths(curMonth(), 2), amount: -100000}]")
        d = await pg.evaluate("(() => { const b = wiBase(); const a = wiProject(b, []), c = wiProject(b, wiList()); return [a[0].bal - c[0].bal, a[1].bal - c[1].bal, a[5].bal - c[5].bal] })()")
        check("one-off of €1,000 lands in its month only", d == [0, 100000, 100000], str(d))
        await pg.evaluate("S.meta.whatif = []; render()")
        # spacing on Overview: every block at least 16px apart
        await pg.evaluate("go('overview')"); await pg.wait_for_timeout(300)
        gaps = await pg.evaluate("""(() => { const els = [...document.querySelectorAll('#app .ltr-card, #app .hero, #app .grid.g4, #app .fccard')]; const r = els.map(e => e.getBoundingClientRect());
          const g = []; for (let i = 1; i < r.length; i++) g.push(Math.round(r[i].top - r[i-1].bottom)); return g; })()""")
        check("overview blocks are 16px apart", all(x >= 15 for x in gaps), str(gaps))
        # v2.5 spending filter + tap-through
        await pg.evaluate("closeSheet(); S.report = 'spending'; S.period = '3'; go('reports')"); await pg.wait_for_timeout(300)
        t0 = await pg.evaluate("spendingByCat(S.spMonths).reduce((s,x)=>s+x.v,0)")
        rent = await pg.evaluate("cats().find(c=>c.name==='Rent').id")
        await pg.select_option('[data-sx="add"]', rent); await pg.wait_for_timeout(300)
        txt = await pg.text_content("#app")
        check("spending can exclude Rent", "excluding Rent" in txt)
        await pg.screenshot(path=str(OUT / "spending-excl.png"), full_page=True)
        await pg.locator('.sx-row').first.click(); await pg.wait_for_timeout(300)
        check("tapping a category lists its purchases", await pg.locator(".sheet .li").count() > 3)
        await pg.screenshot(path=str(OUT / "spending-cat.png"))
        await pg.evaluate("closeSheet(); setSpExcl(new Set()); render()")
        # search
        await pg.keyboard.press("Control+k"); await pg.wait_for_timeout(200)
        check("Ctrl+K opens search", await pg.locator("#qs:not([hidden])").count() == 1)
        await pg.fill("#qs-in", "Esselunga"); await pg.wait_for_timeout(200)
        n = await pg.locator(".qs-i").count(); check("search finds Esselunga purchases", n >= 3, str(n))
        await pg.screenshot(path=str(OUT / "search.png"))
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        check("Enter opens the transaction", await pg.locator("#t-amt").count() == 1)
        await pg.evaluate("closeSheet()")
        await pg.click("#qsBtn"); await pg.wait_for_timeout(150); await pg.fill("#qs-in", "55"); await pg.wait_for_timeout(150)
        check("search by amount", await pg.locator(".qs-i").count() >= 1); await pg.keyboard.press("Escape")
        # scheduled payments
        await pg.evaluate("S.report = 'subs'; go('reports')"); await pg.wait_for_timeout(300)
        await pg.click('[data-act="scAdd"]'); await pg.wait_for_timeout(200)
        await pg.fill("#sc-name", "Car insurance"); await pg.fill("#sc-amt", "48,50")
        await pg.fill("#sc-start", await pg.evaluate("addDays(today(), 3)"))
        ins = await pg.evaluate("cats().find(c=>c.name==='Transport').id"); await pg.select_option("#sc-cat", ins)
        await pg.click('[data-act="scSave"]'); await pg.wait_for_timeout(300)
        check("scheduled payment saved", await pg.evaluate("scList().length") == 1)
        check("scheduled payment shows in next 7 days", await pg.evaluate("expectedBetween(today(), addDays(today(), 6)).some(x => x.name === 'Car insurance')"))
        await pg.screenshot(path=str(OUT / "subs-scheduled.png"), full_page=True)
        n0 = await pg.evaluate("allTx().length")
        await pg.evaluate("S.meta.scheduled.push({id:'due', name:'Gym club', amount:-3000, cat: cats().find(c=>c.name==='Gym').id, account: accts()[0].id, freq:'month', start: addDays(today(), -1), auto:true}); scRunDue()")
        check("a due scheduled payment is recorded once", await pg.evaluate("allTx().length") == n0 + 1)
        await pg.evaluate("scRunDue()"); check("and not twice", await pg.evaluate("allTx().length") == n0 + 1)
        key = await pg.evaluate("radar()[0].key"); await pg.evaluate(f"S.meta.radarHide = ['{key}']; render()")
        check("hiding a detected charge removes it", await pg.evaluate(f"!expectedAll(today(), '2099-01-01').some(x => x.key === '{key}')"))
        await pg.evaluate("S.meta.scheduled = []; S.meta.radarHide = []; render()")
        # calendar day → schedule
        await pg.evaluate("S.report = 'cal'; go('reports')"); await pg.wait_for_timeout(300)
        await pg.locator(".cal-future").first.click(); await pg.wait_for_timeout(200)
        check("a future day offers to schedule a payment", await pg.locator('.sheet [data-act="scAdd"]').count() == 1)
        await pg.evaluate("closeSheet()")
        # letters as reports
        await pg.evaluate("openLetter('weekly')"); await pg.wait_for_timeout(300)
        secs = await pg.locator(".rp-sec h3").all_text_contents(); check("weekly report has sections", len(secs) >= 4, str(secs))
        await pg.screenshot(path=str(OUT / "report-weekly.png"), full_page=True)
        await pg.evaluate("closeSheet(); openLetter('monthly')"); await pg.wait_for_timeout(300)
        secs = await pg.locator(".rp-sec h3").all_text_contents(); check("monthly report has sections", len(secs) >= 4, str(secs))
        await pg.screenshot(path=str(OUT / "report-monthly.png"))
        await pg.evaluate("closeSheet(); openLetter('quarterly')"); await pg.wait_for_timeout(200)
        check("quarterly report renders", await pg.locator(".rp-tiles").count() == 1); await pg.evaluate("closeSheet(); go('overview')")
        # top bar fits on a phone
        r = await pg.evaluate("(() => { const p = document.querySelector('.pxprof').getBoundingClientRect(); return p.right <= innerWidth - 4 })()")
        check("phone top bar fits (profile not clipped)", r)
        # 5 payday
        left1 = await pg.evaluate("safeToSpend().left"); await pg.evaluate("S.meta.settings.payday = 27"); left2 = await pg.evaluate("safeToSpend().left")
        check("payday 27 stretches the days (12 → 7 on 20 Dec)", left1 == 12 and left2 == 7, f"{left1}, {left2}")
        await pg.evaluate("S.meta.settings.payday = 1")
        # 6 goal dates
        txt = await pg.evaluate("etaText(cats().find(c => c.name === 'Vacation'))"); check("goal date shown for Vacation", "at this pace" in txt, txt)
        # 11 hide
        await pg.click("#hdBtn"); await pg.wait_for_timeout(200); body = await pg.text_content("#app")
        check("hide amounts masks numbers", "••••" in body and "€2,850" not in body)
        await pg.screenshot(path=str(OUT / "hidden.png")); await pg.click("#hdBtn")
        # 13 icons
        await pg.evaluate("S.meta.settings.icons = 'line'; render()"); check("line icons render", await pg.locator(".ic-line svg").count() > 3)
        await pg.evaluate("go('budget')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=str(OUT / "icons-line.png"))
        # 8-9 shared plan: feed and split
        await pg.evaluate("closeSheet(); go('overview')"); await pg.wait_for_timeout(300)
        await pg.evaluate("""() => { session = { uid: 'u1', email: 'g@x' }; S.members = [{user_id:'u1',name:'Gabriel',role:'owner'},{user_id:'u2',name:'Ana',role:'editor'}];
          S.plan = { plan_id: 'p', name: 'Household', role: 'owner', members: 2 };
          const l = allTx().filter(t => !t.xfer); l.forEach((t, i) => { t.by = i % 2 ? 'u2' : 'u1'; t.ts = i; });
          S.meta.split = { on: true, since: '2000-01-01', settle: [] }; invalidate(); render(); }""")
        body = await pg.text_content("#app")
        check("activity feed shows the other member", "Ana added" in body)
        check("split card shows a balance", "Shared costs" in body)
        await pg.screenshot(path=str(OUT / "shared.png"), full_page=True)
        bal = await pg.evaluate("Object.values(splitBalances()).reduce((a,b)=>a+b,0)"); check("split balances sum to zero", abs(bal) < 1, str(bal))
        for e in errs: fails.append("console: " + e)
        await ctx.close()
        # 7 sweep (30 Dec) and 14 month close (2 Jan)
        ctx, pg, errs = await page(b, when="2026-12-30T10:00:00+01:00")
        check("month-end sweep appears on 30 Dec", await pg.locator(".sw-card").count() == 1)
        await pg.screenshot(path=str(OUT / "sweep.png"))
        if await pg.locator(".sw-card").count():
            await pg.click('[data-act="sweepGo"]'); await pg.wait_for_timeout(200)
            left = await pg.evaluate("everydayCats().reduce((s,c)=>s+Math.max(0,budgetFor(curMonth()).rows[c.id].available),0)"); check("sweep empties everyday categories", left == 0, str(left))
        for e in errs: fails.append("console: " + e)
        await ctx.close()
        ctx, pg, errs = await page(b, when="2027-01-02T10:00:00+01:00")
        await pg.wait_for_timeout(1500)
        check("month close appears on 2 Jan", await pg.locator(".mc").count() == 1)
        await pg.screenshot(path=str(OUT / "monthclose.png"))
        for e in errs: fails.append("console: " + e)
        await ctx.close()
        # 10 Face ID lock with a virtual authenticator
        ctx = await b.new_context(viewport={"width": 390, "height": 844}); pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = await ctx.new_cdp_session(pg); await cdp.send("WebAuthn.enable")
        await cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {"protocol": "ctap2", "transport": "internal", "hasResidentKey": True, "hasUserVerification": True, "isUserVerified": True, "automaticPresenceSimulation": True}})
        await pg.goto("http://localhost:8765/index.html?demo#overview"); await pg.wait_for_timeout(500)
        ok = await pg.evaluate("lockEnable()"); check("Face ID lock turns on", ok is True)
        await pg.reload(); await pg.wait_for_timeout(500)
        check("app opens locked", await pg.locator("#lk").count() == 1)
        await pg.screenshot(path=str(OUT / "locked.png"))
        await pg.click('[data-act="unlock"]'); await pg.wait_for_timeout(800)
        check("unlock opens the app", await pg.locator("#lk").count() == 0)
        for e in errs: fails.append("console: " + e)
        await ctx.close(); await b.close()
    print(f"{len(passes)} passed, {len(fails)} failed"); [print("  FAIL", f) for f in fails]
asyncio.run(main())
