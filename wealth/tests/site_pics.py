# The app pictures on the website pages, from the sample household: python3 tests/site_pics.py en|it|pt photo.jpg [names…]  (server on 8765 in web/)
# Writes web/landing/ui-*.webp and trip-*.webp, with -it or -pt in the name for the other languages.
import sys, pathlib, io
from PIL import Image
from playwright.sync_api import sync_playwright
L, PHOTO, only = sys.argv[1], sys.argv[2], sys.argv[3:]; OUT = pathlib.Path(__file__).resolve().parent.parent / "web/landing"; X = "" if L == "en" else "-" + L
def keep(n, png):
    if only and n not in only: return
    Image.open(io.BytesIO(png)).convert("RGBA").save(OUT / f"{n}{X}.webp", quality=88, method=6); print(n, Image.open(OUT / f"{n}{X}.webp").size)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def page(w, h, at, more=""):
        c = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, locale="en-GB", timezone_id="Europe/Rome", color_scheme="light", service_workers="block"); g = c.new_page(); g.on("pageerror", lambda e: print("ERR", e)); g.clock.install(time="2027-01-12T08:10:00+01:00")
        g.route(lambda u: "localhost" not in u, lambda r, _=None: r.abort()); g.goto(f"http://localhost:8765/?demo{more}&lang={L}#{at}"); g.clock.run_for(2500); g.evaluate("PY.list = []; render()"); g.clock.run_for(600); return g
    def el(g, js, n):                                                                       # one element on its own, corners see-through
        h = g.evaluate_handle(js).as_element(); h.scroll_into_view_if_needed(); g.clock.run_for(400); h.evaluate("""e => { const st = document.createElement('style'); st.textContent = 'html,body{background:none!important} html::before,html::after,body::before,body::after{display:none!important} #pxnav,#fab,.pxlinks{visibility:hidden!important}'; document.head.append(st);
          for (let p = e.parentElement; p && p !== document.body; p = p.parentElement){ p.style.background = 'none'; p.style.boxShadow = 'none'; p.style.border = '0'; p.style.backdropFilter = 'none'; } e.style.boxShadow = 'none'; if (e.closest('#layer')) document.querySelector('#app').style.visibility = 'hidden'; e.__st = st; }"""); keep(n, h.screenshot(omit_background=True)); h.evaluate("e => { e.__st.remove(); document.querySelector('#app').style.visibility = ''; }")
    # one month
    g = page(390, 1400, "overview", "&embed"); g.evaluate("stageAct(['ppOpen'])"); g.clock.run_for(1200); g.evaluate("[...document.querySelectorAll('[data-act=ppMonth]')].at(-1).click()"); g.clock.run_for(900); g.evaluate("(() => { const s = document.querySelector('.sheet'); s.style.maxHeight = 'none'; s.style.borderRadius = '24px'; s.querySelector('.grab')?.remove(); })()"); el(g, "document.querySelector('.sheet')", "ui-plan")
    g = page(422, 1400, "reports"); g.click('[data-act="report"][data-v="cal"]'); g.clock.run_for(900); el(g, "document.querySelector('.cal-h').closest('.panel')", "ui-days")
    g.click('[data-act="report"][data-v="subs"]'); g.clock.run_for(900)
    g.evaluate("""() => { const l = [...document.querySelectorAll('#app .list')]; window.C1 = document.querySelector('.list [data-act=rnEdit][data-id]').closest('.list'); window.C2 = document.querySelector('[data-act=radarHide]')?.closest('.list') || l.at(-1); }""")
    el(g, "window.C1", "ui-contract")
    films = {"en": "Films", "it": "Film", "pt": "Filmes"}[L]
    g.evaluate("""f => { const R = [...window.C2.children]; const want = ['Fastweb', 'Vivo Fibra', 'Netflix', 'Iliad', 'Claro']; for (const r of R) if (!want.some(w => r.textContent.includes(w))) r.remove();
      const w = document.createTreeWalker(window.C2, 4); while (w.nextNode()){ const n = w.currentNode; n.textContent = n.textContent.replace('Netflix', f); } const N = """ + {"en": "{ Fastweb: 'Internet', Iliad: 'Phone' }", "it": "{ Fastweb: 'Internet', Iliad: 'Telefono' }", "pt": "{ 'Vivo Fibra': 'Internet', Claro: 'Celular' }"}[L] + """;
      for (const e of window.C2.querySelectorAll('.t')) for (const k in N) for (const n of e.childNodes) if (n.nodeType === 3) n.textContent = n.textContent.replace(k, N[k]); }""", films); el(g, "window.C2", "ui-subs")
    g = page(422, 1400, "goals"); g.evaluate("(() => { const G = document.querySelector('.go-g'); window.G = G; [...G.children].slice(2).forEach(e => e.remove()); G.style.gridTemplateColumns = '1fr'; })()"); el(g, "window.G", "ui-goals")
    g = page(360, 779, "overview"); g.evaluate("openStory('weekly')"); g.clock.run_for(1500); g.wait_for_timeout(1500); keep("ui-letter", g.screenshot())
    # trips
    g = page(360, 779, "budgets"); g.evaluate("V26.tpMake()"); g.clock.run_for(900); g.fill("#tp-n", {"pt": "Florianópolis", "it": "Sardegna"}.get(L, "Sardinia")); g.fill("#tp-w", {"pt": "Lucas, Marta, Paulo"}.get(L, "Luca, Marta, Paolo")); g.set_input_files('input[type=file]', PHOTO); g.wait_for_timeout(1200); g.clock.run_for(1500); g.evaluate("document.activeElement?.blur(); document.querySelector('.sheet').scrollTop = 0"); g.clock.run_for(500); g.wait_for_timeout(600); keep("trip-1", g.screenshot())
    g = page(360, 779, "trip/demo-sardinia"); g.clock.run_for(900); g.evaluate("tpPhotoOpen ? 0 : 0") if False else None
    g.click('[data-act="tpPhotoOpen"]'); g.clock.run_for(700); g.set_input_files('input[type=file]', PHOTO); g.wait_for_timeout(1200); g.clock.run_for(1000); g.click('[data-act="tpPhotoSave"]'); g.wait_for_timeout(600); g.clock.run_for(3500); g.evaluate("document.querySelectorAll('.toast').forEach(e => e.remove())")
    g.evaluate("scrollTo(0, document.querySelector('.tp-me').getBoundingClientRect().top + scrollY - 66)"); g.clock.run_for(500); g.evaluate("document.querySelector('#fab').style.display = 'none'"); g.wait_for_timeout(600); keep("trip-3", g.screenshot())
    g.evaluate("scrollTo(0, 0)"); g.click('[data-act="tpSettleUp"]'); g.clock.run_for(1200); g.wait_for_timeout(900); keep("trip-4", g.screenshot())
    # the page a friend sees: the real one, with a pretend answer from the server
    t = g.evaluate("({ id: TP.t.id, name: TP.t.name, currency: TP.t.currency, photo: 'sea', cover: null, closed: false, link: TP.t.link, people: TP.t.people.map(x => ({ id: x.id, name: x.name, free: /Mart|Paol|Paul/.test(x.name) })) })"); src = g.evaluate("[...document.querySelectorAll('.tp-top img')].at(-1).src")
    c = b.new_context(viewport={"width": 360, "height": 779}, device_scale_factor=2, locale="en-GB", color_scheme="light", service_workers="block"); f = c.new_page(); f.route(lambda u: "localhost" not in u, lambda r, _=None: r.fulfill(json=t) if "pw_trip_peek" in r.request.url else r.abort()); f.goto(f"http://localhost:8765/?lang={L}#t=" + "0" * 32); f.wait_for_selector(".tp-join"); f.evaluate("s => { const i = document.querySelector('.tp-top img'); i.src = s; }", src); f.wait_for_timeout(900); keep("trip-2", f.screenshot())
    b.close()
