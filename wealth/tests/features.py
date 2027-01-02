# Feature checks for v2.3 on sample data (no account needed). Usage: python3 features.py
import asyncio, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri()
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/pw-feat"); OUT.mkdir(exist_ok=True)
fails, passes = [], []
def check(name, ok, detail=""):
    (passes if ok else fails).append(name + ("" if ok else f" — {detail}"))
async def page(b, w=390, when="2026-12-29T10:00:00+01:00"):                # always the same day: near the end of a month there is the most to say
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
        check("quick add shows usual combos", await pg.locator(".qa-combo").count() > 0)
        for k in ["1", "2", ",", "5"]: await pg.click(f'[data-act="qaKey"][data-v="{k}"]')
        amt = await pg.text_content("#qa-amt"); check("quick add amount reads €12.50", "12.50" in amt, amt)
        await pg.screenshot(path=str(OUT / "quickadd.png"))
        await pg.locator("[data-act=qaCat]").first.click(); await pg.click('[data-act="qaSave"]'); await pg.wait_for_timeout(300)
        check("quick add saves a transaction", await pg.evaluate("allTx().length") == n0 + 1)
        # 3 payee memory
        cid = await pg.evaluate("learnedCat('Esselunga')"); name = await pg.evaluate(f"cat('{cid}')?.name") if cid else None
        check("payee memory: Esselunga → Groceries", name == "Groceries", str(name))
        await pg.click("#fab"); await pg.fill("#qa-payee", "Esselunga"); await pg.dispatch_event("#qa-payee", "input"); await pg.wait_for_timeout(150)
        check("quick add picks the learned category", await pg.locator("[data-act=qaCat].on").count() == 1)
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
        gaps = await pg.evaluate("""(() => { const els = [...document.querySelectorAll('#app .ov-now, #app .ov-c>*, #app .r9, #app .mr-l')].filter(e => e.offsetParent); const r = els.map(e => e.getBoundingClientRect());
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
        left1 = await pg.evaluate("safeToSpend().left"); await pg.evaluate("S.meta.settings.payday = 27; invalidate()"); left2 = await pg.evaluate("safeToSpend().left")
        import datetime, calendar
        d = datetime.date(2026, 12, 29); last = calendar.monthrange(d.year, d.month)[1]
        check("pay on the 27th is for the next month: this month's money still lasts to its end", left1 == left2 == last - d.day + 1, f"{left1}, {left2}")
        await pg.evaluate("S.meta.settings.payday = 1; invalidate()")
        # 6 goal dates
        txt = await pg.evaluate("etaText(cats().find(c => c.name === 'Vacation'))"); check("goal date shown for Vacation", "at this pace" in txt, txt)
        # 11 hide
        await pg.click("#hdBtn"); await pg.wait_for_timeout(200); body = await pg.text_content("#app")
        import re as _re; seen = _re.findall(r"€\s?\d[\d.,]*", body); check("hide amounts masks numbers, rounded ones too", "••••" in body and not seen, seen)
        await pg.screenshot(path=str(OUT / "hidden.png")); await pg.click("#hdBtn")
        # 13 icons
        await pg.evaluate("S.meta.settings.icons = 'line'; go('budget')"); await pg.wait_for_timeout(200); check("line icons render", await pg.locator(".ic-line svg").count() > 3)
        await pg.evaluate("go('budget')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=str(OUT / "icons-line.png"))
        # ---------- v2.6 ----------
        await pg.evaluate("closeSheet(); bootDemo(); go('overview')"); await pg.wait_for_timeout(300)
        # splits: every total still adds up
        r = await pg.evaluate("""() => { const E0 = JSON.stringify(engine().bal), B0 = budgetFor(curMonth()), food = cats().find(c => c.name === 'Groceries').id, shop = cats().find(c => c.name === 'Shopping').id, card = acct(accts().find(a => a.type === 'credit').id), cc = ccCatFor(card.id).id;
          const before = [B0.rows[food].activity, B0.rows[shop].activity, B0.rows[cc].activity, B0.rta];
          putTx({ id: 'sp1', ts: 1, date: today(), account: card.id, amount: -10000, payee: 'Test', cat: null, parts: [{ cat: food, amount: -7000 }, { cat: shop, amount: -3000 }] });
          const B = budgetFor(curMonth()); const a = [B.rows[food].activity - before[0], B.rows[shop].activity - before[1], B.rows[cc].activity - before[2], B.rta - before[3], engine().bal[card.id] - JSON.parse(E0)[card.id], uncategorized().some(t => t.id === 'sp1')];
          removeTx('sp1'); return [a, JSON.stringify(engine().bal) === E0]; }""")
        check("a split purchase lands in each category, the card and the balance", r == [[-7000, -3000, 10000, 0, -10000, False], True], str(r))
        await pg.evaluate("openTxSheet(null)"); await pg.fill("#t-amt", "50"); await pg.fill("#t-payee", "Coop"); await pg.click('[data-act="splitStart"]')
        await pg.select_option('[data-tsp="cat"][data-i="0"]', label="Groceries"); await pg.fill('[data-tsp="amt"][data-i="0"]', "30"); await pg.select_option('[data-tsp="cat"][data-i="1"]', label="Gifts")
        await pg.click('[data-act="saveTx"]'); await pg.wait_for_timeout(150); check("a split that doesn't add up isn't saved", await pg.locator("#t-amt").count() == 1)
        await pg.click('[data-act="splitFill"]'); await pg.click('[data-act="saveTx"]'); await pg.wait_for_timeout(200)
        r = await pg.evaluate("(() => { const t = allTx().filter(isSplit).sort((a, b) => b.ts - a.ts)[0]; return [t.amount, t.parts.map(p => p.amount), t.cat] })()"); check("split form saves both lines", r == [-5000, [-3000, -2000], None], str(r))
        # editing keeps who added it
        r = await pg.evaluate("(() => { const t = allTx().find(x => x.by === 'luca' && !x.xfer && x.cat && !x.start && !isSplit(x)); openTxSheet(t); saveTx(t.id); const n = findTx(t.id).t; return [n.by, n.paidBy || null, n.amount === t.amount] })()"); check("editing keeps the author", r == ["luca", None, True], str(r))
        # refunds and duplicates
        r = await pg.evaluate("tidyList().map(x => [x.k, x.t.payee])"); check("refund and duplicate are spotted", ["refund", "Decathlon"] in r and ["dup", "Trattoria Milanese"] in r and len(r) == 2, str(r))
        await pg.evaluate("V26.tdOpen()"); inc0 = await pg.evaluate("budgetFor(curMonth()).income"); await pg.click('[data-act="tdRefund"]'); await pg.wait_for_timeout(200)
        check("a refund goes back to its category and stops being income", await pg.evaluate("budgetFor(curMonth()).income") == inc0 - 4990 and await pg.evaluate("cat(allTx().find(t => t.payee === 'Decathlon' && t.amount > 0).cat).name") == "Shopping")
        n0 = await pg.evaluate("allTx().length"); await pg.click('[data-act="tdDel"]'); await pg.wait_for_timeout(200); check("the duplicate can be deleted", await pg.evaluate("allTx().length") == n0 - 1 and await pg.evaluate("tidyList().length") == 0)
        # 90 days
        r = await pg.evaluate("(() => { const R = radar90(); return [R.days.length, R.days[0].bal === R.start + R.days[0].ev.reduce((s, e) => s + e.amount, 0), R.sal.amount, R.sal.day, R.days.filter(d => d.ev.some(e => e.pay)).length, R.days.every((d, i) => !i || d.bal === R.days[i-1].bal + d.ev.reduce((s, e) => s + e.amount, 0) - d.use), !!R.below] })()")
        check("90 days: starts from today's balance, finds the salary, adds up day by day", r[0] == 91 and r[1] and r[2] == 285000 and r[3] == 1 and r[4] == 3 and r[5] and not r[6], str(r))
        r = await pg.evaluate("(() => { S.meta.scheduled = [{ id: 'big', name: 'Roof', amount: -radar90().days.find(d => d.d === addDays(today(), 5)).bal - 100000, cat: cats()[1].id, account: accts()[0].id, freq: 'once', start: addDays(today(), 5), auto: false }]; invalidate(); render(); const R = radar90(); return [R.below && R.below.d === addDays(today(), 5), document.querySelector('.r9').innerText.includes('You may drop below'), document.querySelector('.r9').innerText.includes('from Savings'), todoList()[0].a] })()")
        check("90 days warns, says when, and where the money could come from", r == [True, True, True, "r9Open"], str(r))
        await pg.screenshot(path=str(OUT / "radar-warning.png"), full_page=True)
        await pg.evaluate("S.meta.scheduled = []; invalidate(); render()")
        await pg.locator(".r9-svg").first.focus(); await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowRight"); check("the 90-day line can be read with the arrow keys", (await pg.evaluate("dateLabel(addDays(today(),2))")) in (await pg.locator(".r9-read").first.inner_text()))
        # payday plan never assigns more than there is, and approving matches what was shown
        r = await pg.evaluate("""(() => { putTx({ id: 'pay', ts: 1, date: today(), account: accts()[0].id, amount: 285000, payee: 'Acme', cat: 'rta' }); render(); const t = todoList()[0]; V26.ppOpen(); PP.m = addMonths(curMonth(), 1); ppPaint(); const P = ppPlan(PP.m), used = P.out.reduce((s, b) => s + b.give, 0), r0 = budgetFor(curMonth()).rta;
          document.querySelector('[data-act="ppGo"]').click(); return [t.a, used <= P.total, r0 - budgetFor(curMonth()).rta === used, P.out.map(b => b.k).join(), todoList().some(x => x.t.includes('landed'))] })()""")
        check("payday plan: bills first, never more than there is, asks once", r == ["ppOpen", True, True, "bills,every,goals,extra", False], str(r))
        # goals
        r = await pg.evaluate("""(() => { const g = goalPlan(250000, 0, addMonths(curMonth(), 4), 0), room = goalRoom(); return [g.n, g.per, goalJudge(room * 2, room * 10, 'x').k, goalJudge(100, 1000, 'x').k] })()"""); check("goals: months and amount, and an honest no", r == [5, 50000, "no", "ok"], str(r))
        await pg.evaluate("V26.goNew()"); await pg.fill("#go-n", "Japan"); await pg.fill("#go-a", "2500"); await pg.wait_for_timeout(100); check("goal sheet gives a verdict", "a month for" in await pg.inner_text("#go-o")); await pg.click('[data-act="goSave"]'); await pg.wait_for_timeout(200)
        await pg.wait_for_selector(".go"); check("a new goal opens the goals page", "Japan" in await pg.inner_text(".go") and await pg.evaluate("cats().find(c => c.name === 'Japan').target.type") == "bydate")
        # essentials
        r = await pg.evaluate("(() => { const a = lifestyle(); const g = cats().find(c => c.name === 'Gym'); const e0 = isEss(g); g.ess = true; invalidate(); const b = lifestyle(); return [e0, b.ess > a.ess, Math.round(a.ess + a.opt) === Math.round(b.ess + b.opt), b.mEss < a.mEss, a.mEss > a.mAll] })()"); check("essential tag changes the months covered, not the total", r == [False, True, True, True, True], str(r))
        # renewals and life events
        r = await pg.evaluate("(() => { S.meta.renewals = [{ id: 'r', name: 'Gym', date: addDays(today(), 20), every: 12, notice: 14 }]; const a = rnDue().length; V26.rnSeen('r'); return [a, rnDue().length] })()"); check("renewal warns before the notice period, once", r == [1, 0], str(r))
        await pg.evaluate("S.meta.whatif = []; V26.leOpen('', 'car')"); await pg.click('[data-act="leSave"]'); await pg.wait_for_timeout(300); check("a life event adds its what-ifs", await pg.evaluate("wiList().map(e => e.type).join()") == "oneoff,spend,spend"); await pg.evaluate("S.meta.whatif = []")
        # who spent what
        r = await pg.evaluate("(() => { const m = [curMonth()], t = x => { S.who = x; return spendTx().filter(q => mk(q.date) === m[0] && (!x || whoPaid(q) === x)).reduce((s, q) => s - q.amount, 0) }; const r = [t(null), t('me'), t('luca')]; S.who = null; return r })()"); check("you + partner = household", r[0] == r[1] + r[2], str(r))
        # the story
        await pg.evaluate("go('overview'); openStory('weekly')"); await pg.wait_for_timeout(300); n = await pg.locator(".st-p i").count(); check("the letter opens as a story", 4 <= n <= 6, str(n))
        for _ in range(n - 1): await pg.click(".st-next")
        t9 = await pg.inner_text(".st-c"); check("it ends with what to do", any(x in t9 for x in ("What to do.", "One thing to do", "Nothing to do"))); await pg.keyboard.press("Escape"); check("Escape closes it", await pg.locator(".st").count() == 0)
        for k in ["monthly", "quarterly"]: await pg.evaluate(f"openStory('{k}')"); await pg.wait_for_timeout(100); await pg.keyboard.press("Escape")
        await pg.evaluate("location.hash = 'story-weekly'"); await pg.reload(); await pg.wait_for_timeout(700); check("a tapped notice opens the story", await pg.locator(".st").count() == 1); await pg.keyboard.press("Escape")
        # 8-9 shared plan: feed and split
        await pg.evaluate("closeSheet(); go('overview')"); await pg.wait_for_timeout(300)
        await pg.evaluate("""() => { session = { uid: 'u1', email: 'g@x' }; S.members = [{user_id:'u1',name:'Gabriel',role:'owner'},{user_id:'u2',name:'Ana',role:'editor'}];
          S.plan = { plan_id: 'p', name: 'Household', role: 'owner', members: 2 };
          const l = allTx().filter(t => !t.xfer); l.forEach((t, i) => { t.by = i % 2 ? 'u2' : 'u1'; t.ts = i; });
          S.meta.split = { on: true, since: '2000-01-01', settle: [] }; invalidate(); render(); }""")
        body = await pg.text_content("#app")
        check("the Overview says what others added", "added by Ana" in body or "added by others" in body, body[-900:]); check("shared costs show a balance", "Shared costs" in body)
        await pg.click('.mr:has-text("Latest transactions")'); await pg.wait_for_timeout(200); body = await pg.text_content("#app"); check("the latest page shows the other member", "Ana added" in body and "Latest transactions" in body); check("and Overview stays lit in the menu", (await pg.inner_text("#pxlinks a.on")).strip() == "Overview"); await pg.click('[data-act="tab"][data-v="overview"]'); await pg.wait_for_timeout(200)
        await pg.evaluate("(()=>{const l=allTx().filter(t=>!t.xfer);l.forEach(t=>t.by='u1');invalidate();render()})()"); check("someone who paid more is owed", "You're owed" in await pg.inner_text(".mr-l")); await pg.click('.mr:has-text("Shared costs")'); t = await pg.inner_text(".sheet"); check("and sees who owes", "You are owed" in t and "Ana owes" in t, t); await pg.evaluate("closeSheet()")
        await pg.evaluate("(()=>{const l=allTx().filter(t=>!t.xfer);l.forEach(t=>t.by='u2');invalidate();S.todoAll=true;render()})()"); check("someone who owes gets a button to settle", await pg.locator('.nx-i:has-text("You owe Ana") [data-act="settleUp"]').count() == 1); await pg.click('.nx-i:has-text("You owe Ana") [data-act="settleUp"]'); await pg.wait_for_timeout(150); check("settling clears it", "all square" in await pg.inner_text(".mr-l")); await pg.evaluate("S.todoAll=false;render()")
        await pg.screenshot(path=str(OUT / "shared.png"), full_page=True)
        bal = await pg.evaluate("Object.values(splitBalances()).reduce((a,b)=>a+b,0)"); check("split balances sum to zero", abs(bal) < 1, str(bal))
        for e in errs: fails.append("console: " + e)
        await ctx.close()
        # 7 sweep (30 Dec) and 14 month close (2 Jan)
        ctx, pg, errs = await page(b, when="2026-12-30T10:00:00+01:00")
        await pg.evaluate("setAssigned(curMonth(), cats().find(c => c.name === 'Groceries').id, 70000); render()"); await pg.wait_for_timeout(200)
        await pg.evaluate("S.todoAll=true;render()"); sw = pg.locator('[data-act="sweepOpen"]'); check("month-end sweep appears on 30 Dec", await sw.count() == 1)
        await pg.screenshot(path=str(OUT / "sweep.png"))
        if await sw.count():
            await sw.click(); await pg.wait_for_timeout(200); await pg.click('[data-act="sweepGo"]'); await pg.wait_for_timeout(200)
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
        check("the lock screen says Phoenix and Beta", (await pg.locator("#lk .mark").inner_text()).split() == ["Phoenix", "Beta"])
        check("its photo is big enough for a phone", await pg.evaluate("(async () => { const i = document.querySelector('#lk img'); await i.decode(); return i.naturalWidth >= 1290 && i.naturalHeight >= 2300; })()"))
        await cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": 59}}); await pg.wait_for_timeout(100)      # iOS blurs the Home Screen app down to about 97 points
        check("logo and title sit below the iPhone's blur", await pg.evaluate("document.querySelector('#lk .mark').getBoundingClientRect().top >= 105 && document.querySelector('#lk h2').getBoundingClientRect().top > document.querySelector('#lk .mark').getBoundingClientRect().bottom + 20"))
        await cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": 0}})
        check("the photo still runs up behind the clock", await pg.locator('meta[name="apple-mobile-web-app-status-bar-style"][content="black-translucent"]').count() == 1)
        await pg.screenshot(path=str(OUT / "locked.png"))
        await pg.click('[data-act="unlock"]'); await pg.wait_for_timeout(500)
        check("the app answers taps while the lock screen fades", await pg.evaluate("!document.elementFromPoint(195, 400).closest('#lk') && getComputedStyle(document.querySelector('#app')).visibility === 'visible'")); await pg.wait_for_timeout(1000)
        check("unlock opens the app", await pg.locator("#lk").count() == 0)
        for e in errs: fails.append("console: " + e)
        await ctx.close()
        # v2.17: a shorter Overview, the open report in view, our own words, link previews
        ctx, pg, errs = await page(b, when="2027-01-12T09:00:00+01:00"); await pg.set_viewport_size({"width": 393, "height": 852}); await pg.evaluate("PY.list=[]; go('overview'); render()"); await pg.wait_for_timeout(300)
        h = await pg.evaluate("document.querySelector('.pxfoot').getBoundingClientRect().bottom + scrollY - (document.querySelector('.banner')?.offsetHeight||0)"); check("the Overview is about two phone screens", h < 852 * 2.2, str(h))
        check("what to do now starts on the first screen", await pg.evaluate("document.querySelector('.nx').getBoundingClientRect().top < 500"))
        for w in (393, 320):
            await pg.set_viewport_size({"width": w, "height": 852})
            for k in ("spending", "cal", "subs", "letters", "iv", "nw", "fc"):
                await pg.evaluate(f"S.report='{k}'; go('reports')"); await pg.wait_for_timeout(650); q = await pg.evaluate("(()=>{const b=document.querySelector('.rp-t').getBoundingClientRect(),o=document.querySelector('.rp-t [aria-pressed=true]').getBoundingClientRect();return [o.left-b.left,b.right-o.right]})()"); check(f"{k} is in view in the strip at {w}", min(q) >= -1, str(q))
        await pg.click('.rp-t [data-v="nw"]'); await pg.wait_for_timeout(700); check("tapping a tab keeps it in view", await pg.evaluate("(()=>{const o=document.querySelector('.rp-t [data-v=nw]').getBoundingClientRect();return o.left>=0&&o.right<=innerWidth})()"))
        seen = ""
        for v in ("overview", "budget", "accounts", "goals", "latest"): await pg.evaluate(f"go('{v}')"); await pg.wait_for_timeout(200); seen += await pg.inner_text("#app")
        for a in ("ppOpen", "autoOpen", "newTx"): await pg.evaluate(f"(()=>{{go('budget');const b=document.createElement('button');b.dataset.act='{a}';document.body.append(b);b.click();b.remove()}})()"); await pg.wait_for_timeout(300); seen += await pg.inner_text(".sheet") if await pg.locator(".sheet").count() else ""; await pg.evaluate("closeSheet()")
        import re as _re; bad = _re.findall(r"(?i)[^\n]*(?:ready to assign|\bassign(?:ed|s)?\b|has a job|a job,|funded)[^\n]*", seen); check("no borrowed words on the main screens", not bad, str(bad[:4]))
        await pg.evaluate("(()=>{const a=accts().find(x=>x.type==='checking');putTx({id:'zz',date:today(),account:a.id,amount:12345678,payee:'Test',cat:'rta',cleared:true});go('overview');render()})()")
        for w in (393, 375, 320): await pg.set_viewport_size({"width": w, "height": 852}); await pg.wait_for_timeout(120); check(f"six-figure amounts fit at {w}", await pg.evaluate("[...document.querySelectorAll('.ov-m')].filter(e=>e.offsetParent).every(e=>{const r=document.createRange();r.selectNodeContents(e.querySelector('.ov-b'));return r.getBoundingClientRect().right<=e.getBoundingClientRect().right-4})&&document.documentElement.scrollWidth<=innerWidth"))
        head = (ROOT / "web/index.html").read_text().split("<style>")[0]; trip = (ROOT / "web/t.html").read_text()
        for n, x, img in (("main link", head, "share.jpg"), ("trip invitation", trip, "share-trip.jpg")): check(f"the {n} has a preview", all(k in x for k in ("og:title", "og:description", "og:image", img)) and 20000 < (ROOT / "web/landing" / img).stat().st_size < 300000)
        await pg.goto((ROOT / "web/t.html").as_uri() + "#t=" + "a" * 32, wait_until="commit"); await pg.wait_for_timeout(900); check("a trip invitation goes straight on to the app with its key", pg.url.endswith("/web/#t=" + "a" * 32), pg.url)
        # v2.18: settings in groups, saved as they change
        for e in errs: fails.append("console: " + e)
        await ctx.close(); ctx, pg, errs = await page(b, when="2027-01-12T09:00:00+01:00"); await pg.set_viewport_size({"width": 393, "height": 852}); await pg.click(".pxprof"); await pg.wait_for_timeout(200)
        t = await pg.inner_text(".sheet"); check("settings opens as a short list", all(x in t for x in ("Budgets and people", "Your budget", "Letters and notifications", "Look", "Privacy and lock", "Your data")) and await pg.evaluate("(()=>{const e=document.querySelector('.sheet');return e.scrollHeight<=e.clientHeight+1})()"), t)
        for k, h in (("people", "Budgets and people"), ("budget", "Your budget"), ("letters", "Letters and notifications"), ("look", "Look"), ("privacy", "Privacy and lock"), ("data", "Your data")):
            await pg.click(f'.pf-g[data-v="{k}"]'); check(f"{h} opens, fits and goes back", await pg.inner_text(".sheet h2") == h and await pg.evaluate("(()=>{const e=document.querySelector('.sheet');return e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth})()")); await pg.click('[data-act="setPg"][data-v=""]'); 
        check("back on the list", await pg.inner_text(".sheet h2") == "Settings")
        await pg.click('.pf-g[data-v="budget"]'); await pg.select_option('[data-set="currency"]', "GBP"); await pg.select_option('[data-set="icons"]', "line"); check("currency and icons are saved at once", await pg.evaluate("[S.meta.settings.currency,S.meta.settings.icons,dirty.has('meta')||BACKEND==='demo'].join()") == "GBP,line,true" and "£" in await pg.inner_text("#app")); await pg.click('[data-act="setPg"][data-v=""]'); check("and the list says so", "British pound, paid" in await pg.inner_text(".sheet"), await pg.inner_text(".sheet"))
        await pg.click('.pf-g[data-v="look"]'); await pg.select_option('[data-set="theme"]', "dark"); await pg.select_option('[data-set="text"]', "large"); await pg.select_option('[data-set="motion"]', "reduce"); check("the look changes at once and stays on this device", await pg.evaluate("storedTheme()+DISP.text+DISP.motion+JSON.parse(localStorage.getItem('phoenix.wealth.display')).text") == "darklargereducelarge" and await pg.locator(".sheet.pf").count() == 1); await pg.select_option('[data-set="theme"]', ""); check("and matches the device again", await pg.evaluate("!storedTheme()")); await pg.select_option('[data-set="text"]', ""); await pg.select_option('[data-set="motion"]', "")
        await pg.click('[data-act="setPg"][data-v=""]'); await pg.click('.pf-g[data-v="letters"]'); L0 = await pg.evaluate("letterPrefs().quarterly"); await pg.click('[data-act="ltrToggle"][data-v="quarterly"]'); check("a letter is switched where you are", await pg.evaluate("letterPrefs().quarterly") != L0 and await pg.get_attribute('[data-act="ltrToggle"][data-v="quarterly"]', "aria-checked") == str(not L0).lower() and await pg.inner_text(".sheet h2") == "Letters and notifications"); await pg.click('[data-act="pushQuiet"]'); check("and what a notification says", await pg.evaluate("letterPrefs().quiet") is True)
        await pg.click('[data-act="setPg"][data-v=""]'); await pg.click('.pf-g[data-v="privacy"]'); await pg.click('.sheet [data-act="hide"]'); check("hiding amounts works from here", await pg.evaluate("hideOn()") and await pg.get_attribute('.sheet [data-act="hide"]', "aria-checked") == "true"); await pg.click('.sheet [data-act="hide"]')
        await pg.click('[data-act="setPg"][data-v=""]'); await pg.click('.pf-g[data-v="people"]'); sp = await pg.evaluate("!!S.meta.split?.on"); await pg.click('[data-act="splitToggle"]'); check("shared costs can be switched", await pg.evaluate("!!S.meta.split?.on") != sp); await pg.click('[data-act="splitToggle"]')
        await pg.click('[data-act="setPg"][data-v=""]'); await pg.click('.pf-g[data-v="data"]'); check("deleting is folded away", not await pg.is_visible("#s-del")); await pg.click(".pf-d summary"); await pg.fill("#s-del", "delete"); await pg.click('[data-act="wipe"]'); check("and still asks for the word", await pg.evaluate("!!S.meta")); await pg.evaluate("closeSheet()")
        await pg.click(".pxprof"); check("settings starts at the list next time", await pg.inner_text(".sheet h2") == "Settings"); small = await pg.evaluate("[...document.querySelectorAll('.sheet button')].filter(e=>e.getBoundingClientRect().height<36).length"); check("everything is easy to tap", small == 0, str(small)); await pg.evaluate("closeSheet()")
        for e in errs: fails.append("console: " + e)
        # v2.24: add to a category or take some away, without working out the new total
        await ctx.close(); ctx, pg, errs = await page(b, w=1200, when="2027-01-12T09:00:00+01:00"); await pg.evaluate("go('budget')"); await pg.wait_for_timeout(200)
        for txt, cur, want in (("200", 5000, 20000), ("+50", 5000, 10000), ("-20", 5000, 3000), ("−20,50", 5000, 2950), ("50.00+12.5", 5000, 6250), ("200-30+5", 5000, 17500), ("=-20", 5000, -2000), ("-25", -2000, -2500), ("+25", -2000, 500), ("-20", 0, -2000), ("1.250,75", 5000, 125075), ("+1,250.75", 0, 125075), ("", 5000, 0), ("+", 5000, 5000), ("50.00", 5000, 5000)):
            v = await pg.evaluate("([t, c]) => typedSum(t, c).v", [txt, cur]); check(f"typing {txt!r} over {cur / 100:.2f} gives {want / 100:.2f}", v == want, str(v))
        gid = await pg.evaluate("cats().find(c => c.name === 'Gifts').id"); eid = await pg.evaluate("cats().find(c => c.name === 'Eating out').id"); now = "[S.assign[S.month]?.[%r] || 0, S.assign[S.month]?.[%r] || 0, budgetFor(S.month).rta]" % (gid, eid)
        a0 = await pg.evaluate(now); f = pg.locator(f'[data-assign="{gid}"]'); await f.fill("+30"); await f.press("Enter"); await pg.wait_for_timeout(150); a1 = await pg.evaluate(now)
        check("+30 typed on the page adds 30 and takes it from what's left to plan", a1 == [a0[0] + 3000, a0[1], a0[2] - 3000], f"{a0} {a1}"); check("and says what it did", "→" in await pg.inner_text(".toast"))
        await pg.evaluate(f"V26.asOpen('{gid}')"); await pg.keyboard.type("-12,50"); await pg.select_option("#as-o", eid); await pg.focus("#as-in"); check("on a computer the sheet takes the same signs", await pg.inner_text("#as-go") == "Take away €12.50"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(150); a2 = await pg.evaluate(now)
        check("taking 12.50 for another category moves exactly that", a2 == [a1[0] - 1250, a1[1] + 1250, a1[2]], f"{a1} {a2}")
        check("both sides are in the list of moves", await pg.evaluate("(([g, e]) => { const l = S.moves.slice(-2); return l.some(x => x.c === g && x.d === -1250 && x.o === e) && l.some(x => x.c === e && x.d === 1250 && x.o === g) })", [gid, eid]))
        for e in errs: fails.append("console: " + e)
        await ctx.close(); ctx = await b.new_context(viewport={"width": 390, "height": 763}, has_touch=True, is_mobile=True, timezone_id="Europe/Rome", locale="en-GB"); pg = await ctx.new_page(); await pg.clock.set_fixed_time("2026-12-29T10:00:00+01:00"); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(BASE + "?demo#budget"); await pg.wait_for_timeout(700); b0 = await pg.evaluate(now); fit = "(() => { const e = document.querySelector('.sheet'); return e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1 })()"
        async def keys(t):
            for k in t: await pg.tap(f'[data-act="asKey"][data-v="{k}"]')
        tap = lambda: pg.tap(f'.crow[data-cid="{gid}"] .assign-in'); go = lambda: pg.inner_text("#as-go")
        await tap(); check("on a phone the amount opens one pad with + and −, no tabs", await pg.locator('.as .seg').count() == 0 and await pg.locator('.as [data-v="+"], .as [data-v="-"]').count() == 2 and await pg.evaluate("(() => { const b = v => [...document.querySelectorAll('.as .qa-key')].find(k => k.dataset.v === v).getBoundingClientRect(); return b('+').height === b('5').height && b('+').width < b('5').width })()") and await pg.is_disabled("#as-go") and "Set aside now" in await pg.inner_text(".as-x")); check("it fits the screen", await pg.evaluate(fit))
        await keys("+40,5"); check("plus: the sum and the result are there before saving", await pg.inner_text("#as-x") == "€50.00 + €40.50" and await pg.inner_text("#as-amt") == "€90.50" and await go() == "Add €40.50" and "Comes from" in await pg.inner_text(".as-o"), await pg.inner_text(".as")); check("still fits", await pg.evaluate(fit)); await pg.tap("#as-go"); await pg.wait_for_timeout(150); b1 = await pg.evaluate(now); check("adding on a phone", b1 == [b0[0] + 4050, b0[1], b0[2] - 4050], f"{b0} {b1}")
        await tap(); await keys("-10"); check("minus asks where it goes", await go() == "Take away €10.00" and "Goes to" in await pg.inner_text(".as-o")); await pg.tap("#as-go"); await pg.wait_for_timeout(150); b2 = await pg.evaluate(now); check("taking away on a phone", b2 == [b1[0] - 1000, b1[1], b1[2] + 1000], f"{b1} {b2}")
        await tap(); await keys("+20-5"); check("several in a row are added up", await go() == "Add €15.00", await go()); await keys("⌫⌫"); check("deleting works back through the signs", await go() == "Add €20.00"); await keys("+-"); check("a second sign replaces the first", (await pg.inner_text("#as-x")).endswith("−"), await pg.inner_text("#as-x"))
        await keys("⌫⌫⌫⌫"); await keys("0"); check("a number alone is the new total", await pg.inner_text("#as-x") == "New total" and await go() == "Set to €0.00", await go()); await pg.tap("#as-go"); await pg.wait_for_timeout(150); b3 = await pg.evaluate(now); check("a new total of 0 empties it", b3 == [0, b2[1], b2[2] + b2[0]], f"{b2} {b3}")
        await pg.evaluate(f"setAssigned(S.month, '{gid}', -3000); render()"); await tap(); await keys("-20"); check("below zero, minus still takes away", await pg.inner_text("#as-amt") == "-€50.00", await pg.inner_text("#as-amt")); await pg.evaluate(f"closeSheet(); setAssigned(S.month, '{gid}', 0); render()")
        await tap(); await keys("+99999"); check("more than there is to plan gets a warning, not a refusal", "left to plan" in await pg.inner_text(".as-w") and await pg.is_enabled("#as-go")); await pg.select_option("#as-o", index=1); check("so does more than another category has", "more than" in await pg.inner_text(".as-w"))
        await pg.evaluate(f"closeSheet(); openMoveSheet('{gid}')"); check("Move money opens the same pad, ready to take away", (await pg.inner_text("#as-x")).endswith("−") and "Goes to" in await pg.inner_text(".as-o"))
        await pg.evaluate("closeSheet(); S.plan = { role: 'viewer' }; BACKEND = 'supabase'"); await pg.evaluate(f"V26.asOpen('{gid}')"); check("someone who can only view can't open it", await pg.locator(".as").count() == 0)
        for e in errs: fails.append("console: " + e)
        await ctx.close(); await b.close()
    print(f"{len(passes)} passed, {len(fails)} failed"); [print("  FAIL", f) for f in fails]
asyncio.run(main())
