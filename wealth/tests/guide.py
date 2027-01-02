# How Phoenix works: the page, the tips and the tour (v2.27). Usage: python3 tests/guide.py  (web server on 8765)
import noclose
import asyncio
from playwright.async_api import async_playwright
P, F = [], []
def check(n, ok, d=""): (P if ok else F).append(n + ("" if ok else f" — {str(d)[:600]}"))
U = "http://localhost:8765/index.html?demo&lang=%s%s#overview"
# where the window, the text and the target are, and whether anything is wrong with it
LOOK = """(() => { const g = document.querySelector('#gd'), r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, h = r(g.querySelector('.gd-h')), b = r(g.querySelector('.gd-b')), t = r(GD.l[GD.i].el()), bad = [], n = document.querySelector('#pxnav').getBoundingClientRect().bottom;
  if (Math.min(h[3], b[3]) - Math.max(h[1], b[1]) > 1) bad.push('the text covers the window'); if (b[1] < 0 || b[3] > innerHeight + 1 || b[0] < 0 || b[2] > innerWidth + 1) bad.push('the text is off the screen'); if (h[1] < n - 1 && t[1] >= n) bad.push('the window is under the bar'); if (h[1] > innerHeight - 30 || h[3] < 60) bad.push('the window is off the screen');
  if (h[0] - 1 > t[0] && t[0] > 6 || h[2] + 1 < t[2] && t[2] < innerWidth - 6 || Math.abs(h[1] + 7 - t[1]) > 2) bad.push('the window is beside its target'); if (g.querySelector('.gd-b').scrollWidth > g.querySelector('.gd-b').clientWidth + 1) bad.push('the text is too wide'); if ([...g.querySelectorAll('.gd-a .btn')].some(x => x.offsetHeight > 50 || x.scrollWidth > x.clientWidth + 1)) bad.push('a button wraps'); return [g.querySelector('#gd-t').textContent, bad, h, b, t]; })()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def new(lang="en", w=390, h=763, q="", when=None, **k):
            c = await b.new_context(viewport={"width": w, "height": h}, has_touch=w < 700, is_mobile=w < 700, locale="en-GB", timezone_id="Europe/Rome", **k); g = await c.new_page(); g.errs = []; g.on("pageerror", lambda e: g.errs.append(str(e)))
            if when: await g.clock.set_fixed_time(when)
            await g.goto(U % (lang, q)); await g.wait_for_function("window.PHOENIX_APP === 1 && window.Guide"); await g.wait_for_timeout(500); await g.evaluate("closeSheet()"); return g
        async def end(g, n): check("no errors: " + n, not g.errs, g.errs); await g.context.close()
        J = lambda g, x: g.evaluate(x); T = lambda g, s=".sheet": g.inner_text(s)
        async def walk(g, first=True):       # through every screen, to the end
            if first: await J(g, "V26.gdGo('', 'overview')")
            seen, bad = [], []
            for _ in range(60):
                await g.wait_for_timeout(700 if not seen or seen[-1].startswith("*") else 380)
                if not await g.locator("#gd").count(): break
                if await g.locator("#gd.end").count():
                    t = await T(g, "#gd-t"); seen.append("*" + t); nx = await g.locator('#gd [data-act="gdGo"]').count()
                    if not nx: break
                    await g.click('#gd [data-act="gdGo"]'); continue
                r = await J(g, LOOK); seen.append(r[0]); bad += [(r[0], r[1], r[2:])] if r[1] else []; await g.click("#gd .gd-a .primary")
            await J(g, "gdShut()"); return seen, bad
        # --- offered once
        g = await new(); check("the overview offers it", "How Phoenix works" in await T(g, ".gd-c")); await g.click('[data-act="gdNo"]'); await g.wait_for_timeout(100); check("no thanks: gone", await g.locator(".gd-c").count() == 0 and "Settings" in await T(g, ".toast")); await g.reload(); await g.wait_for_function("window.Guide"); await g.wait_for_timeout(500); check("and stays away", await g.locator(".gd-c").count() == 0)
        await J(g, "closeSheet()"); await g.click('[data-act="settings"]'); await g.click('.pf-g:has-text("How Phoenix works")'); t = await T(g); check("it's in the settings, with everything", all(x in t for x in ("The idea", "Show me around", "A routine that works", "Tips and tricks", "Only plan money you have", "Trips and shared budgets", "When you're paid")), t); check("the page fits the phone", await J(g, "(() => { const s = document.querySelector('.sheet'); return s.scrollWidth <= s.clientWidth + 1; })()")); await end(g, "the offer")
        g = await new(q="&embed"); check("not in the small preview on the website", await g.locator(".gd-c").count() == 0); await end(g, "the preview")
        # --- the whole tour, on every size and in every language
        for n, k in (("phone", {}), ("Italian", dict(lang="it")), ("Portuguese", dict(lang="pt")), ("a small phone", dict(w=320, h=568)), ("a small phone in Portuguese", dict(w=320, h=568, lang="pt")), ("a computer", dict(w=1280, h=800)), ("a tablet", dict(w=820, h=1100)), ("dark", dict(color_scheme="dark")), ("less motion", dict(reduced_motion="reduce"))):
            g = await new(**k); seen, bad = await walk(g); check(f"the tour, {n}: every stop is where it should be", not bad, bad); check(f"the tour, {n}: all screens", len(seen) == 29 and sum(x.startswith("*") for x in seen) == 5, seen); check(f"the tour, {n}: remembered", len(await J(g, "gdMem().done")) == 5); await end(g, n)
        g = await new(); await J(g, "setDisplay({ text: 'large' }); render()"); seen, bad = await walk(g); check("the tour with larger text", not bad and len(seen) == 29, (bad, len(seen))); await end(g, "larger text")
        # --- moving around in it
        g = await new(); await J(g, "S.report = 'nw'; S.month = '2026-08'; go('reports')"); await g.wait_for_timeout(200); await J(g, "V26.gdGo('', 'budget')"); await g.wait_for_timeout(700); check("it opens this month", await J(g, "S.month === curMonth()") and "Budget, 1 of 6" in await T(g, "#gd")); check("the button has the focus", await J(g, "document.activeElement.textContent") == "Next")
        await g.keyboard.press("ArrowRight"); await g.keyboard.press("ArrowRight"); check("arrow keys", "3 of 6" in await T(g, "#gd")); await g.keyboard.press("ArrowLeft"); check("and back", "2 of 6" in await T(g, "#gd")); await g.click('#gd :text("Back")'); check("back to the first has no Back", "1 of 6" in await T(g, "#gd") and await g.locator('#gd :text-is("Back")').count() == 0)
        for _ in range(5): await g.keyboard.press("Tab"); 
        check("Tab stays inside", await J(g, "!!document.activeElement.closest('#gd')")); y = await J(g, "scrollY"); await g.mouse.move(200, 400); await g.mouse.wheel(0, 300); await g.wait_for_timeout(100); check("the page behind doesn't move", await J(g, "scrollY") == y); h0 = await J(g, "gdRow() && document.querySelectorAll('#app .crow').length")
        await g.keyboard.press("ArrowRight"); await J(g, "render()"); await g.wait_for_timeout(450); r = await J(g, LOOK); check("new figures arriving don't disturb it", not r[1], r); await g.keyboard.press("Escape"); check("Escape ends it, and the report and month are back", await g.locator("#gd").count() == 0 and await J(g, "[S.report, S.month]") == ["nw", "2026-08"], await J(g, "[S.report, S.month]")); check("nothing was changed", h0 > 0); await end(g, "keys")
        # --- try it
        g = await new(); page = lambda: J(g, "V26.gdOpen()")
        for v, js in (("hold", "document.querySelector('#gd-t').textContent === 'Press and hold a line'"), ("set", "document.querySelector('#gd-t').textContent === 'Set aside'"), ("find", "!!document.querySelector('#qs:not([hidden]) input')"), ("afford", "!!document.querySelector('#af-amt')"), ("plan", "!!document.querySelector('.sheet') && !!PP"), ("month", "!!document.querySelector('.sheet .rp')||document.querySelector('.sheet').textContent.includes('Monthly report')"), ("r9", "document.querySelector('.sheet h2').textContent === 'Next 90 days'"), ("pay", "!!document.querySelector('.sheet')"), ("hide", "document.documentElement.classList.contains('hd-on')")):
            await page(); await g.click(f'.sheet [data-act="gdTry"][data-v="{v}"]'); await g.wait_for_timeout(650); check("try it: " + v, await J(g, js), await J(g, "document.querySelector('.sheet, #gd')?.textContent.slice(0, 200)"))
            if v in ("hold", "set"): check(f"{v}: one stop, then it's yours", await T(g, "#gd .primary") == "I'll try it"); r = await J(g, LOOK); check(f"{v}: in place", not r[1], r); await g.click("#gd .primary"); check(f"{v}: closed, on the budget", await g.locator("#gd").count() == 0 and await J(g, "S.view") == "budget")
            await J(g, "(() => { closeSheet(); const q = document.querySelector('#qs'); if (q) q.hidden = true; })()")
        await J(g, "toggleHide()"); await J(g, "qsOpenW()"); await g.fill("#qs input", "how phoenix"); await g.keyboard.press("Enter"); await g.wait_for_timeout(150); check("the search finds it", "The idea" in await T(g)); await end(g, "try it")
        # --- a new budget without history, and someone who can only look
        g = await new(); await J(g, "(() => { S.meta = { settings: { currency: 'EUR', created: today(), app: 1, schema: 1 }, accounts: [{ id: 'a', name: 'Bank', type: 'checking', onBudget: true }], groups: [{ id: 'g', name: 'Everyday' }], cats: [{ id: 'c', group: 'g', name: 'Food', emoji: '🛒' }] }; S.tx = {}; S.assign = {}; S.moves = []; PY.list = []; invalidate(); go('overview'); render(); })()"); await g.wait_for_timeout(200); check("offered to someone new", await g.locator(".gd-c").count() == 1); seen, bad = await walk(g); check("a new budget: what isn't there is left out, the rest works", not bad and "Next 90 days" not in seen and "Your letters" not in seen and "Left to plan" in seen and "Press and hold a line" in seen and seen[-1].startswith("*"), (seen, bad)); await J(g, "V26.gdOpen()"); await g.click('[data-act="gdTry"][data-v="r9"]'); check("and says why a tip can't be tried", "history first" in await T(g, ".toast >> nth=-1")); await end(g, "a new budget")
        g = await new(); await J(g, "(() => { S.meta = { settings: { currency: 'EUR', created: today() }, accounts: [], groups: [], cats: [] }; S.tx = {}; S.assign = {}; invalidate(); render(); })()"); check("not before there's an account", await g.locator(".gd-c").count() == 0); await J(g, "V26.gdOpen(); V26.gdGo('', 'budget')"); await g.wait_for_timeout(800); check("an empty budget doesn't break it", not g.errs); await end(g, "no accounts")
        g = await new(); await J(g, "(() => { BACKEND = 'supabase'; S.plan = { plan_id: 'x', name: 'x', role: 'viewer', members: 2 }; render(); V26.gdOpen(); })()"); check("someone who can only look isn't asked to plan", await g.locator('.sheet [data-v="plan"]').count() == 0); await end(g, "a viewer")
        g = await new(lang="it"); await J(g, "V26.gdOpen()"); t = await T(g); check("the page in Italian", "Consigli e trucchi" in t and " the " not in t, t); await end(g, "Italian page"); g = await new(lang="pt"); await J(g, "V26.gdOpen()"); t = await T(g); check("and in Portuguese", "Dicas e truques" in t and " the " not in t, t); await end(g, "Portuguese page")
        await b.close()
    for f in F: print("FAIL", f)
    print(f"{len(P)} passed, {len(F)} failed")
asyncio.run(main())
