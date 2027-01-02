# The app in Italian and Brazilian Portuguese against the English one, with sample data and with a pretend server.
# python3 tests/lang.py  (http.server 8765 running in web/)
import noclose
import asyncio, json, pathlib, subprocess, sys
from playwright.async_api import async_playwright
P, F = [], []; ROOT = pathlib.Path(__file__).resolve().parent.parent; U = "http://localhost:8765/"
def check(n, ok, x=""): (P if ok else F).append(n); None if ok else print("  FAIL", n, str(x)[:400], flush=True)
FIG = """() => { const m = curMonth(), B = budgetFor(m), s = safeToSpend(), L = lifestyle(), R = radar90(), W = buildLetter("weekly"), M = buildLetter("monthly", 1);
  return { rta: B.rta, set: B.assignedT, act: B.activityT, left: B.availableT, rows: Object.values(B.rows).map(r => [r.assigned, r.activity, r.available]), over: B.overspent.length, per: s.perDay, pool: s.pool, ess: L.ess, opt: L.opt, low: [R.low.d, R.low.bal], pace: R.pace,
    week: [W.spent, W.usual, W.pct], month: [M.spent, M.usual, M.pct], net: accts().reduce((a, x) => a + (engine().bal[x.id] || 0), 0), tx: allTx().map(t => [t.date, t.amount]).sort().join("|"), tidy: tidyList().length, goals: goalRows().map(g => [g.per, g.left]) }; }"""
async def main():
    r = subprocess.run([sys.executable, str(ROOT / "i18n/build.py"), "--check"], capture_output=True, text=True); check("both languages are up to date and complete", r.returncode == 0, r.stdout)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def page(at="?demo", device="en-GB", stored=None, w=390, known=False, server=None, sw="block"):
            c = await b.new_context(viewport={"width": w, "height": 844}, locale=device, timezone_id="Europe/Rome", service_workers=sw, accept_downloads=True); g = await c.new_page(); g.er = []; g.on("pageerror", lambda e: g.er.append(str(e))); g.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await c.add_init_script("if(!sessionStorage.x){sessionStorage.x=1;" + (f"localStorage.setItem('phoenix.wealth.lang','{stored}');" if stored else "") + ("localStorage.setItem('phoenix.wealth.auth',JSON.stringify({access_token:'t',refresh_token:'r',expires_at:9999999999,email:'g@x.it',uid:'u1'}));" if known else "") + "}")
            async def out(r): await (server(r) if server else r.abort())
            await c.route(lambda u: "localhost" not in u, out); await g.goto(U + at); await g.wait_for_function("window.PHOENIX_APP === 1"); await g.wait_for_timeout(500); return g
        lang = lambda g: g.evaluate("[LANG, document.documentElement.lang]")
        # --- which language
        for at, dev, st, known, want, n in (("?demo", "it-IT", None, False, "it", "an Italian phone opens in Italian"), ("?demo", "pt-BR", None, False, "pt", "a Brazilian phone opens in Portuguese"), ("?demo", "fr-FR", None, False, "en", "any other phone opens in English"),
                                            ("?demo", "it-IT", None, True, "en", "someone who already used Phoenix here keeps English"), ("?demo", "it-IT", "en", False, "en", "the choice made in Settings wins over the phone"), ("?demo&lang=pt", "it-IT", "it", False, "pt", "a link with a language wins over both"), ("?demo&lang=xx", "en-GB", None, False, "en", "a made-up language is ignored")):
            g = await page(at, dev, st, known=known); l = await lang(g); check(n, l[0] == want and l[1] == ("pt-BR" if want == "pt" else want) and not g.er, (l, g.er)); await g.context.close()
        # --- the same figures
        fig = {}
        for l in ("en", "it", "pt"): g = await page(f"?demo&lang={l}"); fig[l] = await g.evaluate(FIG); check(f"{l}: opens without errors", not g.er, g.er); await g.context.close()
        for l in ("it", "pt"): d = [k for k in fig["en"] if fig["en"][k] != fig[l][k]]; check(f"{l}: every figure is the same as in English", not d, [(k, fig["en"][k], fig[l][k]) for k in d])
        for l, buy, thou, bank, word, wrong in (("it", "12,50", "1.234,56", "Data;Descrizione;Importo\n03/11/2026;Bar Sport;-4,20\n04/11/2026;Stipendio;1.850,00\n13/11/2026;Farmacia Centrale;-1.012,35", "ELIMINA", "DELETE"),
                                                ("pt", "12,50", "1.234,56", "Data;Histórico;Valor\n03/11/2026;Padaria Real;-4,20\n04/11/2026;Salário;1.850,00\n13/11/2026;Farmácia Central;-1.012,35", "EXCLUIR", "DELETE")):
            g = await page(f"?demo&lang={l}"); ev = g.evaluate
            check(f"{l}: amounts are written the local way", await ev("[plain(123456), money(123456).replace(/\\s/g, ' ')]") == ["1.234,56", "1.234,56 €" if l == "it" else "R$ 1.234,56"], await ev("[plain(123456), money(123456)]"))
            check(f"{l}: and read back the local way", await ev(f"[parseAmount('{buy}'), parseAmount('{thou}'), parseAmount('1.250'), parseAmount('12.5'), parseAmount('0,5')]") == [1250, 123456, 125000, 1250, 50], await ev(f"[parseAmount('{buy}'), parseAmount('{thou}'), parseAmount('1.250'), parseAmount('12.5'), parseAmount('0,5')]"))
            # set an amount aside
            await ev("go('budget')"); await g.wait_for_timeout(200); q = g.locator("[data-assign]").nth(2); await q.fill("1.250,75"); await q.press("Enter"); await g.wait_for_timeout(200)
            check(f"{l}: an amount typed in the budget", await ev("Object.values(S.assign[S.month]).includes(125075)"), await ev("S.assign[S.month]"))
            # a purchase
            n0 = await ev("allTx().length"); await ev("openTxSheet(null)"); await g.fill("#t-amt", "1.012,35"); await g.fill("#t-payee", "Prova"); await g.evaluate("(() => { const s = document.querySelector('#t-cat'); s.value = [...s.options].find(o => o.value && o.value !== 'rta').value; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await g.click('[data-act="saveTx"]'); await g.wait_for_timeout(200)
            check(f"{l}: a purchase typed in the local way", await ev("allTx().length") == n0 + 1 and await ev("allTx().find(t => t.payee === 'Prova')?.amount") == -101235, await ev("allTx().find(t => t.payee === 'Prova')"))
            check(f"{l}: opening it shows the same amount", await ev("(() => { openTxSheet(allTx().find(t => t.payee === 'Prova')); return document.querySelector('#t-amt').value; })()") == "1.012,35", await ev("document.querySelector('#t-amt').value")); await ev("closeSheet()")
            # a file from a local bank
            await ev("openImport()"); await g.fill("#imp-paste", bank); await g.click('#imp-go'); await g.wait_for_timeout(400); m = await ev("[IMP.map.date, IMP.map.payee, IMP.map.amount, IMP.dfmt, (IMP.ready || []).map(x => [x.date, x.amount])]")
            check(f"{l}: a bank file with local headings is understood", m[:3] == [0, 1, 2] and m[4] == [["2026-11-03", -420], ["2026-11-04", 185000], ["2026-11-13", -101235]], m); await ev("closeSheet()")
            # out and in again
            async with g.expect_download() as dl: await ev("(() => { const b = document.createElement('button'); b.dataset.act = 'exportCsv'; document.body.append(b); b.click(); b.remove(); })()")
            csv = pathlib.Path(await (await dl.value).path()).read_text(); await ev("openImport()"); await g.fill("#imp-paste", csv); await g.click('#imp-go'); await g.wait_for_timeout(500); m = await ev("({ map: IMP.map, bad: (IMP.ready || []).filter(x => !x.date || x.amount == null).length, n: (IMP.ready || []).length })")
            check(f"{l}: its own CSV can be read back", all(m["map"].get(k) is not None for k in ("date", "payee", "amount", "category", "account")) and not m["bad"], (m, csv[:200])); await ev("closeSheet()")
            # deleting asks for the word in this language
            await ev("openSettings('data')"); await g.click(".pf-d summary"); await g.fill("#s-del", wrong); await g.click('[data-act="wipe"]'); await g.wait_for_timeout(200); a = await ev("!!S.meta"); await g.fill("#s-del", word); check(f"{l}: the word to delete is {word}", a and word in await g.inner_text(".pf"), a); await ev("closeSheet()")
            # widths
            for w in (320, 390, 1440):
                await g.set_viewport_size({"width": w, "height": 844}); bad = []
                for v in ("overview", "budget", "accounts", "goals", "budgets", "trip/demo-sardinia"): await ev(f"location.hash = '{v}'"); await g.wait_for_timeout(250); x = await ev("document.documentElement.scrollWidth - innerWidth"); bad += [(v, x)] if x > 0 else []
                await ev("location.hash = 'reports'"); await g.wait_for_timeout(200)
                for v in await ev("[...document.querySelectorAll('[data-act=report]')].map(e => e.dataset.v)"): await g.evaluate("v => document.querySelector(`[data-act=report][data-v=${v}]`).click()", v); await g.wait_for_timeout(200); x = await ev("document.documentElement.scrollWidth - innerWidth"); bad += [(v, x)] if x > 0 else []
                check(f"{l}: nothing is wider than the screen at {w}", not bad, bad)
            check(f"{l}: no errors on the way", not g.er, g.er); await g.context.close()
        # --- the flag at the top right
        FLB = "[(document.querySelector('%s .fl summary') || document.querySelector('.fl')).getBoundingClientRect(), innerWidth, document.documentElement.scrollWidth].map(x => x.right ? [x.left, x.right, x.width] : x)"
        for at, bar, n in (("?demo", "#pxnav", "the app"), ("", ".lp-nav", "the home page"), ("#signin", ".lp-nav", "signing in"), ("pricing.html", ".nav", "the website")):
            for w in (320, 360, 375, 390, 820, 1280):
                site = bar == ".nav"; btn = bar + (" .fl summary" if site else " .fl"); g = await page("?lang=en", w=w); await g.goto(U + at if at != "?demo" else U + "?demo"); await g.wait_for_selector(btn); await g.wait_for_timeout(500); (l, r, s), W, sw = await g.evaluate(FLB.replace("%s", bar).replace("('.fl')", f"('{bar} .fl')"))
                await g.click(btn); await g.wait_for_timeout(250); m = await g.evaluate("b => { const f = document.querySelector(b + ' .fl'), list = document.querySelector('#flm > div') || f.lastElementChild, a = list.getBoundingClientRect(), last = [...document.querySelectorAll(b + ' button, ' + b + ' a')].filter(e => !list.contains(e) && e.offsetWidth).map(e => e.getBoundingClientRect().right); return [f.open || !!document.querySelector('#flm'), a.left, a.right, list.querySelectorAll('svg').length, Math.max(...last), [...list.children].every(e => { const q = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); })]; }", bar)
                ok = l > W * .55 and r <= W and sw <= W and m[0] and m[1] >= 0 and m[2] <= W and m[3] == 3 and m[4] <= W and m[5]; check(f"the flag on {n} at {w}: top right, menu on the screen and on top, nothing cut off", ok, (l, r, W, sw, m))
                shutq = "b => !document.querySelector(b + ' .fl').open && !document.querySelector('#flm')"
                await g.keyboard.press("Escape"); shut = await g.evaluate(shutq, bar); await g.click(btn); await g.mouse.click(8, 500); check(f"  {n} at {w}: Escape and a tap elsewhere close it", shut and await g.evaluate(shutq, bar)) if w in (390, 1280) else None; await g.context.close()
        # the open list stays put while the page behind it redraws, scrolls or changes size (an iPhone's bars come and go)
        g = await page("?demo&lang=en"); await g.click("#pxnav .fl"); await g.evaluate("render()"); await g.mouse.wheel(0, 300); await g.set_viewport_size({"width": 390, "height": 760}); await g.evaluate("go('budget')"); await g.wait_for_timeout(300); check("the open list stays while the page redraws, scrolls and changes size", await g.evaluate("!!document.querySelector('#flm')"))
        await g.keyboard.press("Escape"); await g.focus("#pxnav .fl"); await g.keyboard.press("Enter"); await g.keyboard.press("ArrowDown"); a = await g.evaluate("document.activeElement.dataset.v"); await g.keyboard.press("Escape"); check("and it works from the keyboard", a == "it" and await g.evaluate("document.activeElement.classList.contains('fl')"), a); await g.context.close()
        # Face ID: changing language doesn't put the lock back on; closing and opening does
        g = await page("?demo&lang=en"); cdp = await g.context.new_cdp_session(g); await cdp.send("WebAuthn.enable"); await cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {"protocol": "ctap2", "transport": "internal", "hasResidentKey": True, "hasUserVerification": True, "isUserVerified": True, "automaticPresenceSimulation": True}})
        await g.evaluate("lockEnable()"); await g.click("#pxnav .fl"); await g.click('#flm [data-v="it"]'); await g.wait_for_function("window.LANG === 'it' && window.PHOENIX_APP === 1"); await g.wait_for_timeout(400); a = await g.evaluate("!!document.querySelector('#lk')"); await g.reload(); await g.wait_for_timeout(400); check("with Face ID on, a new language opens straight away, and the next opening is locked again", not a and await g.evaluate("!!document.querySelector('#lk')"), a)
        await g.evaluate("setLang('en')"); await g.wait_for_function("window.LANG === 'en' && window.PHOENIX_APP === 1"); await g.wait_for_timeout(400); check("a locked Phoenix stays locked, whatever the language", await g.evaluate("!!document.querySelector('#lk')")); await g.context.close()
        g = await page("?demo&lang=en#budget"); await g.click("#pxnav .fl"); await g.click('#flm [data-v="it"]'); await g.wait_for_function("window.LANG === 'it' && window.PHOENIX_APP === 1"); await g.wait_for_timeout(300); check("the flag in the app: Italian, on the same page", g.url.endswith("#budget") and "Il tuo piano" in await g.inner_text("#app"), g.url)
        await g.goto(U + "#signin"); await g.wait_for_selector(".lp-nav .fl"); await g.wait_for_timeout(300); await g.click(".lp-nav .fl"); await g.click('#flm [data-v="pt"]'); await g.wait_for_function("window.LANG === 'pt' && window.PHOENIX_APP === 1"); await g.wait_for_selector("#au-email"); check("while signing in: Portuguese, and still signing in", g.url.endswith("#signin") and "Senha" in await g.inner_text("#app"), g.url)
        await g.goto(U + "pt/pricing.html"); await g.wait_for_timeout(300); href = await g.get_attribute(".nav .fl a[lang=en]", "href"); await g.evaluate("addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); })"); await g.click(".nav .fl summary"); await g.click(".nav .fl a[lang=en]"); check("on the website: the same page in English, remembered for the app", href == "/pricing" and await g.evaluate("localStorage.getItem('phoenix.wealth.lang')") == "en", href); check("no errors with the flag", not g.er, g.er); await g.context.close()
        # --- the language of notifications, with the database before and after sql/012_lang.sql
        g = await page("?lang=it")
        for n, bad, want, kept in (("the new database gets the language", "false", ["it"], "it"), ("the old one still gets the choices", "'p_lang' in a", ["it", None], None), ("without a connection nothing is sent twice", "net", ["it"], None)):
            r = await g.evaluate("""async bad => { const got = []; localStorage.setItem('phoenix.wealth.push', 'x'); localStorage.removeItem('phoenix.wealth.pushlang');
              rpc = async (f, a) => { got.push(a.p_lang ?? null); if (bad === 'net') throw Object.assign(new Error('x'), { net: true }); if (bad !== 'false' && 'p_lang' in a) throw Object.assign(new Error('Could not find the function'), { status: 404, code: 'PGRST202' }); };
              await pushSyncPrefs(); await new Promise(r => setTimeout(r, 60)); return [got, localStorage.getItem('phoenix.wealth.pushlang')]; }""", bad); check("notifications: " + n, r == [want, kept], r)
        await g.context.close()
        # --- switching in Settings
        g = await page("?demo", "en-GB"); await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "it"); await g.wait_for_function("window.LANG === 'it' && window.PHOENIX_APP === 1"); await g.wait_for_timeout(300); check("switching to Italian in Settings", "Panoramica" in await g.inner_text("#pxlinks") and "lang=" not in g.url, g.url)
        await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "pt"); await g.wait_for_function("window.LANG === 'pt' && window.PHOENIX_APP === 1"); await g.wait_for_timeout(300); check("and on to Portuguese", "Visão geral" in await g.inner_text("#pxlinks")); await g.reload(); await g.wait_for_timeout(500); check("the choice stays", (await lang(g))[0] == "pt" and not g.er, g.er)
        await g.context.route("**/en*", lambda r: r.abort()); await g.context.route("**/app.js*", lambda r: r.abort()); await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "en"); await g.wait_for_timeout(700); check("without a connection the language stays as it is", (await lang(g))[0] == "pt" and "conexão" in await g.inner_text(".toast"), await g.inner_text("body")); await g.context.close()
        # --- an opening line made in one language isn't a purchase in another
        g = await page("?demo&lang=it"); check("the opening line is recognised in every language", await g.evaluate("['Starting balance', 'Saldo iniziale', 'Saldo inicial'].every(x => START_BAL.test(normPayee(x)))")); check("il 7, l’8, l’11, ad aprile", await g.evaluate("[ART('il', '7 gen'), ART('il', '8 gen'), ART('dal', '11 gen'), ART('a', 'aprile 2027'), ART('a', 'marzo 2027'), ART('il', '18 gen'), ART('il', 80), ART('del', 8)]") == ["il 7 gen", "l’8 gen", "dall’11 gen", "ad aprile 2027", "a marzo 2027", "il 18 gen", "l’80", "dell’8"]); await g.context.close()
        # --- messages from the server
        async def server(r):
            fn = r.request.url.split("/")[-1].split("?")[0]
            await r.fulfill(status=400, json={"message": "Enter a valid e-mail address"}) if fn == "pw_request_access" else await r.fulfill(json=None)
        for l, w in (("it", "Inserisci un’e-mail valida"), ("pt", "Digite um e-mail válido")): g = await page(f"?lang={l}", server=server); check(f"{l}: a message from the server is translated", await g.evaluate("said('Enter a valid e-mail address')") == w, await g.evaluate("said('Enter a valid e-mail address')")); await g.context.close()
        # --- the website
        for l in ("it", "pt"):
            g = await page(f"?lang={l}"); await g.wait_for_selector("#lp"); L = await g.evaluate("[...document.querySelectorAll('#lp footer a')].map(a => a.getAttribute('href'))"); check(f"{l}: the home page leads to pages in this language", f"{l}/trips" in L and "./?lang=en" in L, L); await g.context.close()
            for s in ("what-you-get", "trips", "pricing", "your-data", "about"):
                c = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block"); g = await c.new_page(); er = []; g.on("pageerror", lambda e: er.append(str(e))); g.on("response", lambda r: er.append(r.url) if r.status >= 400 else None); await g.goto(U + f"{l}/{s}"); await g.wait_for_timeout(300)
                T = await g.evaluate("document.documentElement.scrollHeight"); [await g.evaluate(f"scrollTo(0,{y})") or await g.wait_for_timeout(40) for y in range(0, T, 700)]; h = await g.evaluate("[...document.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(h => /^\\//.test(h))")
                bad = [x for x in h if not (x.startswith(f"/{l}/") or f"lang={l}" in x or x in (f"/{s}", f"/it/{s}", f"/pt/{s}"))]; img = await g.evaluate("[...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)"); check(f"{l}/{s}: loads, stays in the language, nothing missing or too wide", not er and not bad and not img and await g.evaluate("document.documentElement.scrollWidth <= innerWidth"), (er, bad, img)); await c.close()
            c = await b.new_context(service_workers="block"); g = await c.new_page(); await g.goto(U + l + "/"); await g.wait_for_timeout(700); check(f"/{l} opens the home page in this language", f"lang={l}" in g.url and await g.evaluate("window.LANG") == l, g.url); await c.close()
            c = await b.new_context(service_workers="block"); g = await c.new_page(); await g.goto(U + l + "/t#t=" + "0" * 32); await g.wait_for_timeout(700); check(f"/{l}/t passes a trip link on to the app", g.url.split("?")[0].split("#")[0] == U and await g.evaluate("location.hash") == "#t=" + "0" * 32, g.url); await c.close()
        await b.close()
    print(f"{len(P)} passed, {len(F)} failed"); sys.exit(bool(F))
asyncio.run(main())
