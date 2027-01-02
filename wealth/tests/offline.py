# Phoenix without a connection: real service worker, real store in the browser, pretend servers that can go silent. python3 tests/offline.py [part] [folder for pictures]
# The random hour: python3 tests/offline.py soak "" 1,2,3       With the real database code: add pg at the end (see tests/fresh.sh)
import noclose
import asyncio, json, sys, copy, shutil, tempfile, pathlib, subprocess, re, random, time, hashlib
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; PART = sys.argv[1] if len(sys.argv) > 1 else ""; SHOTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); print("  ok  " if ok else "  FAIL", n, "" if ok else x, flush=True)
HEAD = [(h["key"], h["value"].replace("script-src ", "script-src 'unsafe-eval' ")) for r in json.loads((ROOT / "vercel.json").read_text())["headers"] if r["source"] == "/(.*)" for h in r["headers"]]
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".css": "text/css"}
class Files:                                                                   # the website. up: answers · silent: takes the call and says nothing · down: hangs up · err: 503
    def __init__(s): s.dir = pathlib.Path(tempfile.mkdtemp()) / "web"; shutil.copytree(ROOT / "web", s.dir, ignore=shutil.ignore_patterns("film", "*.mp4")); s.mode = "up"; s.no = set(); s.log = []; s.wait = 0
    async def start(s): s.srv = await asyncio.start_server(s.one, "127.0.0.1", 0); s.port = s.srv.sockets[0].getsockname()[1]; s.url = f"http://localhost:{s.port}/"
    async def one(s, r, w):
        try:
            while True:
                q = (await r.readuntil(b"\r\n\r\n")).decode("latin1"); path = q.split(" ")[1].split("?")[0]; s.log.append(q.split(" ")[1])
                if s.mode == "silent": await asyncio.sleep(3600)
                if s.mode in ("down", "silent") or path in s.no: break
                if s.wait: await asyncio.sleep(s.wait)
                f = s.dir / (path.strip("/") or "index.html"); f = f if f.is_file() else f.with_suffix(".html"); ok = f.is_file() and s.mode != "err"; b = f.read_bytes() if ok else b"no"
                w.write((f"HTTP/1.1 {200 if ok else 503 if s.mode == 'err' else 404} x\r\nContent-Type: {TYPES.get(f.suffix, 'text/plain')}\r\nContent-Length: {len(b)}\r\nCache-Control: public, max-age=0, must-revalidate\r\n" + "".join(f"{k}: {v}\r\n" for k, v in HEAD) + "\r\n").encode() + b); await w.drain()
        except (asyncio.IncompleteReadError, ConnectionError, OSError): pass
        finally: w.close()
META = {"v": 1, "settings": {"currency": "EUR", "created": "2026-01-01"}, "accounts": [{"id": "a1", "name": "Current", "type": "checking", "onBudget": True}], "groups": [{"id": "g1", "name": "Daily"}], "cats": [{"id": "c1", "group": "g1", "name": "Food"}, {"id": "c2", "group": "g1", "name": "Books"}]}
def tx(i, amt, payee, day="2026-12-20"): return {"id": i, "ts": 1, "date": day, "amount": amt, "payee": payee, "cat": "rta" if amt > 0 else "c1", "account": "a1", "cleared": False}
def plan(name, *t, **k): return {"name": name, "roles": k, "docs": {"meta": [copy.deepcopy(META), 3], "assign": [{"months": {"2026-12": {"c1": 5000}}}, 1], "moves": [{"list": []}, 1], "tx-2026-12": [jsonb({"list": list(t) or [tx("t0", 100000, "Salary", "2026-12-01"), tx("t1", -1200, "Bakery")]}), 5]}}
def jsonb(x): return {k: jsonb(x[k]) for k in sorted(x, key=lambda k: (len(k), k))} if isinstance(x, dict) else [jsonb(y) for y in x] if isinstance(x, list) else x   # the database gives fields back in its own order
class Srv:                                                                     # the database, with its real rules for versions. mode: up · down · silent · lost (does it, but the answer never arrives) · err
    def __init__(s, **plans): s.plans = plans or {"p1": plan("Home", u1="owner")}; s.calls = []; s.mode = "up"; s.wait = 0; s.gate = "ok"; s.refresh = 200; s.held = []; s.n = 0; s.refuse = {}
    def my(s, u): return [{"plan_id": k, "name": v["name"], "currency": "EUR", "role": v["roles"][u], "members": len(v["roles"])} for k, v in s.plans.items() if u in v["roles"]]
    def who(s, r): return (r.headers.get("authorization") or "").replace("Bearer t-", "").split(".")[0]
    async def handle(s, r, _=None, line=None):
        u = r.request.url; b = json.loads(r.request.post_data or "{}"); fn = u.split("/")[-1].split("?")[0]; m = line.mode if line else s.mode
        async def abort(x):
            try: await r.abort(x)
            except Exception: pass                                             # the page was closed
        if m == "down": return await abort("internetdisconnected")
        if m == "silent": s.held.append(r); return
        if m == "err": return await abort("failed") if r.request.frame.is_detached() else await r.fulfill(status=503, body="down")
        s.calls.append(fn); st, out = s.do(u, fn, b, s.who(r.request))
        if s.wait: await asyncio.sleep(s.wait)
        if m == "lost": return await abort("connectionreset")
        try: await r.fulfill(status=st, body="" if out is None and st == 204 else json.dumps(out), content_type="application/json")
        except Exception: pass
    async def release(s):                                                      # the connection comes back for calls that were left hanging
        s.mode = "up"; h, s.held = s.held, []
        for r in h: await s.handle(r)
    def token(s, u): s.n += 1; return {"access_token": f"t-{u}.{s.n}", "refresh_token": f"r-{u}.{s.n}", "expires_in": 3600, "user": {"id": u, "email": u + "@x.it"}}
    def do(s, url, fn, b, u):
        if "/auth/v1/" in url:
            if "refresh_token" in url: return (200, s.token(b["refresh_token"][2:].split(".")[0])) if s.refresh == 200 else (s.refresh, {"msg": "Invalid Refresh Token"})
            return (200, s.token(b["email"].split("@")[0])) if "token" in url else (204, None)
        if fn == "pw_gate": return 200, s.gate
        if fn == "pw_my_plans": return 200, s.my(u)
        if fn == "pw_me": return 200, {"name": {"u1": "Gabriel", "u2": "Ana"}.get(u, u), "admin": True, "waiting": 0}
        if fn == "pw_members": return 200, [{"user_id": k, "name": {"u1": "Gabriel", "u2": "Ana"}.get(k, k), "role": v} for k, v in s.plans[b["p_plan"]]["roles"].items()]
        if fn == "pw_create_plan": s.plans["new-" + u] = {"name": b["p_name"], "roles": {u: "owner"}, "docs": {}}; return 200, "new-" + u
        pl = s.plans.get(b.get("p_plan")); role = pl and pl["roles"].get(u); d = pl and pl["docs"]
        if fn == "pw_load": return (200, [{"doc_id": k, "body": v[0], "rev": v[1]} for k, v in d.items()]) if role else (200, [])
        if fn == "pw_sync": return 200, {"plans": s.my(u), "docs": None} if not role or s.gate != "ok" else {"plans": s.my(u), "n": len(d), "members": s.do(url, "pw_members", b, u)[1] if len(pl["roles"]) > 1 else [], "docs": [{"doc_id": k, "body": v[0], "rev": v[1]} for k, v in d.items() if b["p_have"].get(k) != v[1]]}
        if fn == "pw_save":
            if role not in ("owner", "editor"): return 403, {"code": "42501", "message": "not allowed"}
            if b["p_doc"] in s.refuse: return s.refuse[b["p_doc"]]
            cur = d.get(b["p_doc"])
            if cur and cur[1] != b["p_rev"]: return 200, {"ok": False, "rev": cur[1], "body": copy.deepcopy(cur[0])}
            d[b["p_doc"]] = [jsonb(b["p_body"]), cur[1] + 1 if cur else 1]; return 200, {"ok": True, "rev": d[b["p_doc"]][1]}
        if fn == "pw_trips": return 200, []
        if fn == "pw_pays": return 200, {"on": False, "plan": None, "last": None, "list": []}
        return 200, None
    def put(s, p, doc, f): c = s.plans[p]["docs"].setdefault(doc, [{"list": []}, 0]); f(c[0]); c[1] += 1       # someone else's change
    def names(s, p="p1"): return sorted(t["payee"] for k, v in s.plans[p]["docs"].items() if k.startswith("tx-") for t in v[0]["list"])
DUMP = """async () => { const r = await new Promise(ok => { const o = indexedDB.open('phoenix-copy', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onsuccess = () => ok(o.result); }); const q = x => new Promise(ok => x.onsuccess = () => ok(x.result)); const s = r.transaction('k').objectStore('k'), k = await q(s.getAllKeys()); r.close(); return k.map(x => x.slice(0, 4).join('/')); }"""
NAMES = "allTx().map(t => t.payee).sort()"
class Dev:                                                                     # one phone: its files and store stay when the app is closed
    def __init__(s, b, files, srv, **k): s.b, s.files, s.srv, s.k = b, files, srv, k; s.errs = []
    async def on(s):
        s.c = await s.b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True, locale="en-GB", timezone_id="Europe/Rome", **s.k)
        await s.c.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await s.c.route("**/*.supabase.co/**", s.srv.handle); return s
    async def open(s, at="#overview", wait=True, init=None):
        s.g = await s.c.new_page(); s.g.set_default_timeout(15000); s.g.on("pageerror", lambda e: s.errs.append(str(e)))
        if init: await s.g.add_init_script(init)
        await s.g.goto(s.files.url + at, wait_until="commit"); 
        if wait: await s.g.wait_for_function("typeof S !== 'undefined' && S.mode !== 'loading' && !!document.querySelector('#app').innerText")
        return s.g
    async def signin(s, u="u1"):
        g = await s.open("#signin"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", u + "@x.it"); await g.fill("#au-pw", "long enough pw"); await g.click('[data-act="auth"][data-v="signin"]')
        await g.wait_for_function("S.mode === 'cloud' && S.meta && !S.old"); await g.wait_for_function("navigator.serviceWorker.controller", timeout=20000); await s.kept(); return g
    async def kept(s): await s.g.wait_for_function("caches.open('phoenix-files-1').then(c => c.keys()).then(k => k.length >= 12)", timeout=20000); await s.g.wait_for_function("Copy.safe()"); await s.g.wait_for_timeout(150)
    async def close(s): await s.g.close()
    async def cut(s): s.srv.mode = s.files.mode = "down"
    async def back(s): s.srv.mode = s.files.mode = "up"; await s.g.evaluate("dispatchEvent(new Event('online'))")
    async def add(s, name, amt=-500, day="2026-12-21", i=None): await s.g.evaluate("([n, a, d, i]) => { putTx({ id: i || newId(), ts: Date.now(), date: d, account: 'a1', amount: a, payee: n, cat: 'c1', cleared: false }); render(); }", [name, amt, day, i])
    async def names(s): return await s.g.evaluate(NAMES)
    async def bar(s): return await s.g.evaluate("document.querySelector('#offbar').hidden ? '' : document.querySelector('#offbar').innerText.replace(/\\s+/g, ' ').trim()")
    async def level(s): await s.g.wait_for_function("S.mode === 'cloud' && !S.off && !S.old && !dirty.size && !inflight.size && Copy.safe()", timeout=20000)
    async def dump(s): return await s.g.evaluate(DUMP)
    async def shot(s, n):
        if SHOTS: await s.g.wait_for_timeout(350); await s.g.screenshot(path=str(SHOTS / (n + ".png")))
EXPIRE = "try { const k = 'phoenix.wealth.auth', a = JSON.parse(localStorage.getItem(k)); if (a){ a.expires_at = 1; localStorage.setItem(k, JSON.stringify(a)); } } catch (_) {}"
PARTS = {}
def part(f): PARTS[f.__name__] = f; return f

@part
async def basics(b, files):
    r = subprocess.run([sys.executable, str(ROOT / "tests/stamp.py"), "--check"], capture_output=True, text=True); check("the scripts' fingerprints are up to date", r.returncode == 0, r.stderr)
    s = Srv(p1=plan("Home", u1="owner", u2="editor")); d = await Dev(b, files, s).on(); g = await d.signin(); k = await d.dump()
    check("after signing in, the budget is kept on the device", {"h/u1", "p/u1/p1", "d/u1/p1/meta", "d/u1/p1/tx-2026-12"} <= set(k) and not [x for x in k if x[0] == "u"], k); check("nothing is said while connected", await d.bar() == "")
    await g.wait_for_timeout(1400); figures = await g.inner_text("#app"); await d.close(); await d.cut(); t = time.time(); g = await d.open(); el = time.time() - t
    check("no connection at all: Phoenix opens with the last figures", await d.names() == ["Bakery", "Salary"] and await g.evaluate("S.mode") == "cloud", await d.names()); check("and quickly", el < 3, el)
    now = await g.inner_text("#app"); check("the same figures as before", now == figures, list(__import__("difflib").unified_diff(figures.split("\n"), now.split("\n"), lineterm="", n=0))); bar = await d.bar(); check("it says so, with the time", re.search(r"^No connection\. Your figures are from \d\d:\d\d\. You can still add purchases\.$", bar), bar); await d.shot("1-offline")
    await g.click("#fab"); await g.wait_for_selector(".qa-save"); await g.keyboard.type("4.50")
    await d.shot("2-adding"); await g.evaluate("closeSheet()"); await d.add("Kiosk", -450); await g.wait_for_timeout(400)
    bar = await d.bar(); check("a purchase added now is kept, and that's said", "1 purchase kept on this phone, sent as soon as you're back online." in bar, bar); check("the button at the top says Waiting", (await g.inner_text("#saveBtn")).strip() == "Waiting"); await d.shot("3-waiting")
    check("the server knows nothing yet", s.names() == ["Bakery", "Salary"]); await d.close(); g = await d.open(); bar = await d.bar()
    check("closed and opened again, still no connection: the purchase is there", await d.names() == ["Bakery", "Kiosk", "Salary"] and "1 purchase" in bar, (await d.names(), bar)); await d.add("Taxi", -1500)
    s.put("p1", "tx-2026-12", lambda x: x["list"].append(tx("t7", -900, "Pharmacy"))); s.put("p1", "assign", lambda x: x["months"]["2026-12"].update(c2=700))
    await d.back(); await d.level(); check("back online: both purchases arrive, next to what Ana added", s.names() == ["Bakery", "Kiosk", "Pharmacy", "Salary", "Taxi"], s.names()); check("and hers are here", await d.names() == s.names() and await g.evaluate("S.assign['2026-12'].c2") == 700, await d.names())
    check("the line is gone", await d.bar() == ""); k = await d.dump(); check("nothing is left waiting on the device", not [x for x in k if x[0] == "u"], k); t = await g.evaluate("document.querySelector('.toast')?.textContent || ''"); check("it says what was sent", "Back online. 2 purchases sent." in t, t); await d.shot("4-back")
    await d.close(); await d.cut(); g = await d.open(); check("the next time without a connection, all five are there", await d.names() == s.names(), await d.names()); check("no errors", not d.errs, d.errs); await d.c.close()


@part
async def signal(b, files):                                                    # half a signal, new versions, a server that's down
    s = Srv(); d = await Dev(b, files, s).on(); g = await d.signin(); await d.close()
    s.put("p1", "tx-2026-12", lambda x: x["list"].append(tx("t7", -900, "Pharmacy")))
    s.mode = "silent"; t = time.time(); g = await d.open(); el = time.time() - t; bar = await d.bar(); check("the server says nothing: the copy opens after 2.5 seconds", 2 < el < 4.5 and await d.names() == ["Bakery", "Salary"], el); check("and it says the latest figures are on their way", re.match(r"Getting the latest figures\. These are from \d\d:\d\d\.$", bar), bar); await d.shot("5-slow")
    await d.add("Kiosk", -450); await s.release(); await d.level(); check("then they arrive, and what I added meanwhile stays", await d.names() == ["Bakery", "Kiosk", "Pharmacy", "Salary"] == s.names(), (await d.names(), s.names())); check("the line is gone", await d.bar() == ""); await d.close()
    s.wait = 0.6; g = await d.open(); check("a slow server that does answer: no copy, no line, the real figures", await d.bar() == "" and not await g.evaluate("S.old"), await d.bar()); s.wait = 0; await d.close()
    files.mode = "silent"; t = time.time(); g = await d.open(); el = time.time() - t; check("the website says nothing: the kept app opens after 3 seconds, with the real figures", 2.5 < el < 6 and await d.names() == s.names() and await d.bar() == "", (el, await d.bar())); await d.close()
    files.mode = "err"; g = await d.open(); check("the website is down (503): the kept app opens", await d.names() == s.names()); await d.close(); files.mode = "up"
    s.mode = "err"; g = await d.open(); await g.wait_for_timeout(300); check("the server is down (503): the copy opens and says so", await d.names() == s.names() and (await d.bar()).startswith("No connection."), await d.bar()); s.mode = "up"; await d.back(); await d.level(); await d.close()
    ix = files.dir / "index.html"; was = ix.read_text(); pj = files.dir / "pay.js"; pjw = pj.read_text(); pj.write_text(pjw + "\nwindow.NEWPAY = 2;"); h = hashlib.sha256(pj.read_bytes()).hexdigest()[:8]; ix.write_text(re.sub(r"\"pay\.js\?v=\w{8}", "\"pay.js?v=" + h, was).replace("<title>", "<!--v2--><title>", 1))
    ver = "[document.documentElement.innerHTML.includes('<!--v2-->'), window.NEWPAY || 1]"
    files.no = {"/pay.js"}; g = await d.open(); check("a new version that doesn't arrive in one piece isn't shown", await g.evaluate(ver) == [False, 1] and await d.names() == s.names(), await g.evaluate(ver)); await d.close()
    files.no = set(); files.log.clear(); g = await d.open(); check("a new version is shown the first time it's there", await g.evaluate(ver) == [True, 2], await g.evaluate(ver)); check("each script is fetched once", sum(x.startswith("/pay.js") for x in files.log) == 1 and not any(x.startswith("/trips.js") for x in files.log), [x for x in files.log if ".js" in x]); await g.wait_for_timeout(500)
    k = await g.evaluate("caches.open('phoenix-files-1').then(c => c.keys()).then(k => k.map(x => x.url.replace(location.origin, '')))"); check("only one version is kept", sum(x.startswith("/pay.js") for x in k) == 1 and len(k) == 15, k); await d.close()
    await d.cut(); g = await d.open(); check("and it's the one that opens without a connection", await g.evaluate(ver) == [True, 2]); check("the rules about what the page may load still apply", await g.evaluate("fetch('https://example.com').then(() => 'open', e => e.message)") != "open"); await d.close(); s.mode = files.mode = "up"
    ix.write_text(was); pj.write_text(pjw); g = await d.open(); await d.close(); files.log.clear(); g = await d.c.new_page(); await g.goto(files.url + "about", wait_until="load"); check("the website's other pages come straight from the website", "/about" in files.log and "Phoenix" in await g.title()); await g.close(); files.mode = "down"
    g = await d.c.new_page()
    try: await g.goto(files.url + "about", timeout=4000); ok = False
    except Exception: ok = True
    check("and aren't kept", ok); await g.close(); files.mode = "up"; check("no errors", not d.errs, d.errs); await d.c.close()

@part
async def leaving(b, files):                                                   # signing out in every way: nothing may stay
    clean = "Object.keys(localStorage).filter(k => !/theme|disp|counted|closed|phoenix\\.again|payAsked|seen|ownAsked/i.test(k))"
    s = Srv(p1=plan("Home", u1="owner"), p2=plan("Ana's", tx("z1", -700, "Florist"), u2="owner")); d = await Dev(b, files, s).on(); g = await d.signin()
    await g.evaluate("go('budgets')"); await g.wait_for_timeout(200); await g.evaluate("signOut()"); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(200)
    check("signing out empties the store", await d.dump() == [], await d.dump()); ls = await g.evaluate(clean); check("and leaves no figures or sign-in in the browser", not [x for x in ls if "auth" in x or "rta" in x], ls)
    await d.close(); await d.cut(); g = await d.open(); check("without a connection there's only the sign-in page", await g.evaluate("S.mode") == "auth" and "Bakery" not in await g.content() and not await g.evaluate("S.meta")); await g.evaluate("location.hash = 'signin'"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", "u1@x.it"); await g.fill("#au-pw", "long enough pw"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_timeout(500)
    check("signing in then says there's no connection", "No connection" in await g.inner_text("#app"), (await g.inner_text("#app"))[:200]); s.mode = files.mode = "up"; await d.close()
    g = await d.signin(); await d.cut(); await d.add("Kiosk", -450); await g.evaluate("commit()"); await g.wait_for_timeout(300); await g.evaluate("dispatchEvent(new Event('offline'))"); check("the button at the top changes with the connection", (await g.inner_text("#saveBtn")).strip() == "Waiting", await g.inner_text("#saveBtn")); await g.evaluate("signOut()"); await g.wait_for_selector('[data-act="signoutAnyway"]'); t = await g.inner_text(".sheet"); check("signing out with something unsent asks first", "1 purchase not saved yet" in t and "gone" in t and await g.evaluate("S.mode") == "cloud", t); await d.shot("6-signout")
    await g.click('.sheet [data-act="cancel"]'); check("staying keeps it", "Kiosk" in await d.names()); await g.evaluate("signOut()"); await g.click('[data-act="signoutAnyway"]'); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(200); check("going removes it", await d.dump() == [], await d.dump()); s.mode = files.mode = "up"; await d.close()
    g = await d.signin(); s.gate = "out"; await d.close(); g = await d.open(); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(300); check("signed out from another device: the copy goes the moment this one is online", await d.dump() == [], await d.dump()); s.gate = "ok"; await d.close()
    # the sign-in runs out while something is unsent
    g = await d.signin(); await d.cut(); await d.add("Kiosk", -450); await g.wait_for_timeout(200); await d.close(); s.mode = files.mode = "up"; s.refresh = 400; g = await d.open("#overview", init=EXPIRE); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(300)
    k = await d.dump(); check("the sign-in ran out: the budget leaves the device, only the unsent change waits", k and all(x.startswith("u/u1/p1/tx") for x in k), k); check("and nothing of it is on the screen", "Kiosk" not in await g.content() and "Bakery" not in await g.content()); s.refresh = 200; await d.close()
    g = await d.open(); await g.wait_for_timeout(200); check("still waiting after opening the page again", len(await d.dump()) == 1, await d.dump()); await d.close()
    g = await d.signin(); await d.level(); check("signing in again sends it", s.names() == ["Bakery", "Kiosk", "Salary"], s.names()); k = await d.dump(); check("and it's no longer waiting", not [x for x in k if x[0] == "u"], k); await d.close()
    g = await d.open(); await d.cut(); await d.add("Old", -450); await g.wait_for_timeout(200); await d.close(); s.mode = files.mode = "up"; s.refresh = 400; g = await d.open(init=EXPIRE); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(300); await d.close(); s.refresh = 200
    g = await d.open(init="Date.now = (f => () => f() + 32 * 864e5)(Date.now)"); await g.wait_for_timeout(400); check("a month later it's gone too", await d.dump() == [], await d.dump()); await d.close(); g = await d.signin()
    # the same, but someone else signs in
    g = await d.open(); await d.cut(); await d.add("Secret", -450); await g.wait_for_timeout(200); await d.close(); s.mode = files.mode = "up"; s.refresh = 400; g = await d.open(init="try { const k = 'phoenix.wealth.auth', a = JSON.parse(localStorage.getItem(k)); if (a && a.uid === 'u1'){ a.expires_at = 1; localStorage.setItem(k, JSON.stringify(a)); } } catch (_) {}"); await g.wait_for_function("S.mode === 'auth'"); s.refresh = 200
    await g.evaluate("location.hash = 'signin'"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", "u2@x.it"); await g.fill("#au-pw", "long enough pw"); await g.click('[data-act="auth"][data-v="signin"]'); await d.level(); k = await d.dump(); check("someone else signs in: nothing of the first person is left", all("/u2" in x for x in k) and await d.names() == ["Florist"], (k, await d.names())); check("and nothing of theirs reached the other budget", s.names("p2") == ["Florist"]); await d.close(); await d.cut(); g = await d.open(); check("without a connection it's the second person's budget", await d.names() == ["Florist"]); s.mode = files.mode = "up"
    await d.back(); await d.level(); g2 = await d.c.new_page(); await g2.goto(files.url + "#overview"); await g2.wait_for_function("S.mode === 'cloud' && !S.old"); await g2.evaluate("signOut()"); await g.wait_for_function("S.mode === 'auth'"); await g.wait_for_timeout(400); check("signing out in one window signs out the others", not await g.evaluate("S.meta") and await d.dump() == [], await d.dump()); check("no errors", not d.errs, d.errs); await d.c.close()

@part
async def rights(b, files):                                                    # what others changed about this person's access meanwhile
    s = Srv(p1=plan("Home", u1="editor", u2="owner"), p2=plan("Mine", tx("z1", -700, "Florist"), u1="owner")); d = await Dev(b, files, s).on(); g = await d.signin(); await d.cut(); await d.add("Kiosk", -450); await g.wait_for_timeout(200); await d.close(); del s.plans["p1"]["roles"]["u1"]; s.mode = files.mode = "up"
    g = await d.open(); await d.level(); check("removed from a shared budget while offline: the other budget opens", await g.evaluate("S.plan.name") == "Mine" and await d.names() == ["Florist"], await d.names()); t = await g.evaluate("document.querySelector('.toast')?.textContent || ''"); check("and it says why the purchase wasn't saved", "“Home” isn't shared with you any more, so 1 purchase couldn't be saved" in t, t); await g.wait_for_timeout(300)
    k = await d.dump(); check("nothing of the first one stays, or ends up in the second", not [x for x in k if "/p1" in x] and s.names("p2") == ["Florist"] and s.names() == ["Bakery", "Salary"], (k, s.names("p2"))); await d.close()
    s.plans["p1"]["roles"]["u1"] = "editor"; g = await d.open(); await g.evaluate("switchPlan('p1')"); await d.level(); await d.cut(); await d.add("Kiosk", -450); await g.wait_for_timeout(200); s.plans["p1"]["roles"]["u1"] = "viewer"; await d.back(); await g.wait_for_function("!dirty.size && !inflight.size && !S.off"); await g.wait_for_timeout(500)
    check("made view-only while offline: back to what the others see", await d.names() == ["Bakery", "Salary"] == s.names(), await d.names()); await d.close(); await d.cut(); g = await d.open(); bar = await d.bar(); check("view-only and offline: it doesn't offer to add purchases", bar.startswith("No connection.") and "add" not in bar and not await g.evaluate("canEdit()"), bar); s.mode = files.mode = "up"; await d.close()
    s.plans["p1"]["roles"]["u1"] = "editor"; g = await d.open(); await d.level(); s.refuse["tx-2026-12"] = (400, {"code": "P0001", "message": "STORAGE_FULL"}); await d.add("Kiosk", -450); await g.evaluate("flush()"); await g.wait_for_timeout(200); await d.close(); g = await d.open(); check("no space left: the purchase stays on the device", "Kiosk" in await d.names(), await d.names()); s.refuse.clear(); await g.evaluate("flush()"); await d.level(); check("and is saved once there's room", "Kiosk" in s.names()); check("no errors", not d.errs, d.errs); await d.c.close()

@part
async def budgets(b, files):                                                   # two budgets, both without a connection
    s = Srv(p1=plan("Home", u1="owner", u2="editor"), p2=plan("Mine", tx("z1", -700, "Florist"), u1="owner")); d = await Dev(b, files, s).on(); g = await d.signin(); await d.cut(); await g.evaluate("dispatchEvent(new Event('offline'))"); await g.evaluate("switchPlan('p2')"); await g.wait_for_timeout(300)
    t = await g.evaluate("document.querySelector('.toast')?.textContent || ''"); check("a budget that was never opened here can't open offline, and that's said", await g.evaluate("S.plan.plan_id") == "p1" and "isn't on this device yet" in t, t); await d.back(); await d.level(); await g.evaluate("switchPlan('p2')"); await d.level(); check("online it opens", await d.names() == ["Florist"]); await g.wait_for_timeout(200)
    await d.cut(); await g.evaluate("dispatchEvent(new Event('offline'))"); await d.add("Mine-1", -100); await g.evaluate("switchPlan('p1')"); await g.wait_for_function("S.mode === 'cloud' && S.plan.plan_id === 'p1'"); check("then both open offline", await d.names() == ["Bakery", "Salary"], await d.names()); await d.add("Home-1", -200)
    await g.evaluate("switchPlan('p2')"); await g.wait_for_function("S.mode === 'cloud' && S.plan.plan_id === 'p2'"); check("what I added in the first is still there", await d.names() == ["Florist", "Mine-1"], await d.names()); await d.add("Mine-2", -300); await g.wait_for_timeout(200); await d.close()
    s.put("p1", "tx-2026-12", lambda x: x["list"].append(tx("t7", -900, "Pharmacy"))); s.mode = files.mode = "up"; g = await d.open(); await d.level(); await g.wait_for_timeout(1200); check("back online each purchase is in its own budget, once", s.names("p1") == ["Bakery", "Home-1", "Pharmacy", "Salary"] and s.names("p2") == ["Florist", "Mine-1", "Mine-2"], (s.names("p1"), s.names("p2"))); k = await d.dump(); check("nothing is left waiting", not [x for x in k if x[0] == "u"], k)
    await d.cut(); await g.evaluate("dispatchEvent(new Event('offline'))"); await d.add("Mine-3", -10); await g.evaluate("switchPlan('p1')"); await g.wait_for_function("S.mode === 'cloud' && S.plan.plan_id === 'p1'"); await g.evaluate("signOut()"); await g.wait_for_selector('[data-act="signoutAnyway"]'); check("signing out also counts what waits in the other budget", "1 change not saved yet" in await g.inner_text(".sheet"), await g.inner_text(".sheet")); check("no errors", not d.errs, d.errs); await d.c.close()

@part
async def twice(b, files):                                                     # nothing doubled, nothing lost
    s = Srv(p1=plan("Home", u1="owner", u2="editor")); d = await Dev(b, files, s).on(); g = await d.signin(); s.mode = "lost"; await d.add("Kiosk", -450); await g.evaluate("flush()"); await g.wait_for_timeout(200); check("the server saved it but the answer got lost", s.names().count("Kiosk") == 1 and await g.evaluate("dirty.size") == 1); s.mode = "up"; await d.back(); await d.level(); check("sent again, still one", s.names().count("Kiosk") == 1 and (await d.names()).count("Kiosk") == 1, s.names())
    await d.add("Oops", -100, i="oops"); await d.level(); s.put("p1", "tx-2026-12", lambda x: x["list"].append(tx("t8", -300, "Newsagent"))); await g.evaluate("removeTx('oops'); flush()"); await d.level(); check("deleting a purchase while someone else saves: it stays deleted, theirs stays", "Oops" not in s.names() and "Newsagent" in s.names() and await d.names() == s.names(), s.names())
    s.mode = "lost"; await d.add("Typo", -100, i="typo"); await d.add("Nov", -200, "2026-12-05", i="nov"); await g.evaluate("flush()"); s.mode = "down"; await g.evaluate("removeTx('typo'); const x = findTx('nov').t; putTx({ ...x, date: '2026-11-30' })"); await g.wait_for_timeout(200); await d.close(); s.mode = "up"; s.put("p1", "tx-2026-12", lambda x: x["list"].append(tx("t9", -300, "Florist"))); g = await d.open(); await d.level()
    check("saved but never confirmed, then deleted or moved to another month offline: not back, not twice", "Typo" not in s.names() and s.names().count("Nov") == 1 and "Florist" in s.names() and await d.names() == s.names(), s.names())
    # rent on the 24th, recorded by itself, on two phones at once
    m = s.plans["p1"]["docs"]["meta"]; m[0]["scheduled"] = [{"id": "rent", "name": "Rent", "amount": -90000, "cat": "c1", "account": "a1", "freq": "month", "start": "2026-12-24", "auto": True}]; m[1] += 1; await d.close()
    e = await Dev(b, files, s).on(); g2 = await e.open("#signin"); await g2.wait_for_selector("#au-email"); await g2.fill("#au-email", "u2@x.it"); await g2.fill("#au-pw", "long enough pw")
    await asyncio.gather(d.open(), g2.click('[data-act="auth"][data-v="signin"]')); await e.g.wait_for_function("S.mode === 'cloud' && S.meta"); await d.g.wait_for_timeout(1500); await e.g.wait_for_timeout(3500); await d.level(); await e.level(); check("two phones record the same rent on the same morning: it's there once", s.names().count("Rent") == 1, s.names()); await e.kept()
    m = s.plans["p1"]["docs"]["meta"]; m[0]["scheduled"].append({"id": "gym", "name": "Gym", "amount": -5000, "cat": "c1", "account": "a1", "freq": "month", "start": "2026-12-25", "auto": True}); m[1] += 1; await e.close()
    await d.g.evaluate("supaSync()"); await d.close(); await d.cut(); await d.open(); await d.g.wait_for_timeout(900); check("a payment that's due isn't recorded from the copy", "Gym" not in await d.names()); s.mode = files.mode = "up"; await d.back(); await d.level(); await d.g.wait_for_timeout(900); await d.level(); check("but once there's a connection", s.names().count("Gym") == 1 and "Gym" in await d.names(), s.names())
    # both add to the same small list in the settings
    await e.open(); await e.level(); await d.cut(); push = "n => { S.meta.whatif = [...(S.meta.whatif || []), { id: newId(), name: n }]; S.meta.radarHide = [...(S.meta.radarHide || []), n]; S.meta.settings[n] = 1; save('meta'); }"
    await d.g.evaluate(push, "mine"); s.mode = "up"; await e.g.evaluate(push, "hers"); await e.g.evaluate("flush()"); await e.level(); await d.back(); await d.level(); m = s.plans["p1"]["docs"]["meta"][0]; check("two people add to the same list in the settings: both stay", sorted(x["name"] for x in m["whatif"]) == ["hers", "mine"] and sorted(m["radarHide"]) == ["hers", "mine"] and m["settings"].get("mine") and m["settings"].get("hers"), m)
    await d.cut(); await d.g.evaluate("S.meta.whatif = S.meta.whatif.filter(x => x.name !== 'hers'); save('meta')"); await d.back(); await d.level(); check("something deleted offline is deleted", [x["name"] for x in s.plans["p1"]["docs"]["meta"][0]["whatif"]] == ["mine"])
    # two windows of one browser
    w1 = d.g; w2 = await d.c.new_page(); await w2.goto(files.url + "#overview"); await w2.wait_for_function("S.mode === 'cloud' && !S.old"); await d.cut(); add = "n => { putTx({ id: newId(), ts: 1, date: '2026-12-22', account: 'a1', amount: -100, payee: n, cat: 'c1' }); render(); }"
    await w1.evaluate(add, "window-1"); await w2.evaluate(add, "window-2"); await w1.wait_for_timeout(300); await w1.close(); s.mode = files.mode = "up"; await w2.evaluate("dispatchEvent(new Event('online'))"); await w2.wait_for_function("!dirty.size && !inflight.size && !S.off && Copy.safe()"); await w2.wait_for_timeout(300); await w2.close(); await d.open(); await d.level(); await d.g.wait_for_timeout(500); await d.level(); n = s.names(); check("two windows, one closed before it could send: both purchases arrive", n.count("window-1") == 1 and n.count("window-2") == 1, n)
    # deleted and edited offline
    await d.cut(); await d.g.evaluate("dispatchEvent(new Event('offline'))"); await d.g.evaluate("removeTx('t1'); const x = findTx('t0').t; putTx({ ...x, payee: 'Pay' }); render()"); await d.g.wait_for_timeout(200); check("counted as changes", "2 changes kept" in await d.bar(), await d.bar()); await d.close(); s.mode = files.mode = "up"; await d.open(); await d.level(); n = s.names(); check("deleting and editing offline arrive too", "Bakery" not in n and "Pay" in n and "Salary" not in n, n); check("no errors", not d.errs and not e.errs, d.errs + e.errs); await d.c.close(); await e.c.close()

@part
async def odd(b, files):                                                       # switched off, no store, very old, lock, sample data
    s = Srv(); d = await Dev(b, files, s).on(); g = await d.signin(); await g.evaluate("openSettings('privacy')"); await g.wait_for_timeout(300); t = await g.inner_text(".sheet"); check("Settings has the switch", "Open without a connection" in t and "Keeps a copy of your budget on this device until you sign out" in t, t); await d.shot("7-settings"); await g.click('[data-act="copyOff"]'); await g.wait_for_selector('[data-act="copyOn"]'); check("off: the copy is gone", await d.dump() == [], await d.dump()); await d.add("Kiosk"); await g.evaluate("flush()"); await g.wait_for_timeout(200); check("and isn't made again", await d.dump() == [] and "Kiosk" in s.names()); await d.close(); await d.cut(); g = await d.open(); check("then, offline, it says what's missing", "can't be reached yet" in await g.inner_text("#app") and "doesn't have a copy" in await g.inner_text("#app"), await g.inner_text("#app")); await d.shot("8-nocopy"); await d.back(); await g.wait_for_function("S.mode === 'cloud'"); check("and opens by itself when the connection is back", "Kiosk" in await d.names())
    await g.evaluate("openSettings('privacy')"); await g.click('[data-act="copyOn"]'); await g.wait_for_selector('[data-act="copyOff"]'); await g.wait_for_timeout(200); check("on again: the copy is back", "d/u1/p1/tx-2026-12" in await d.dump()); await d.close()
    old = "(async () => { const o = await new Promise(ok => { const r = indexedDB.open('phoenix-copy', 1); r.onsuccess = () => ok(r.result); }); const t = o.transaction('k', 'readwrite').objectStore('k'); const g = t.get(['p', 'u1', 'p1']); g.onsuccess = () => t.put({ ...g.result, at: Date.now() - 31 * 864e5 }, ['p', 'u1', 'p1']); await new Promise(r => setTimeout(r, 200)); o.close(); })()"
    g = await d.open(); await d.level(); await d.cut(); await d.add("Late", -300); await g.wait_for_timeout(200); await g.evaluate(old); await d.close(); g = await d.open(); check("a copy older than a month asks for a connection first", "more than a month" in await g.inner_text("#app") and "Late" not in await g.inner_text("#app"), await g.inner_text("#app")); await d.back(); await d.level(); check("and what was waiting still goes out", "Late" in s.names() and "Late" in await d.names(), s.names()); await d.close()
    g = await d.open(); await d.level(); await g.evaluate("localStorage.setItem('phoenix.wealth.lock', JSON.stringify({ id: 'AAAA', at: '2026-01-01' }))"); await d.close(); await d.cut(); g = await d.open(wait=False); await g.wait_for_selector("#lk"); await g.wait_for_function("S.mode === 'cloud'"); await g.wait_for_timeout(500); check("with the Face ID lock on, the lock comes first, picture and all", await g.evaluate("getComputedStyle(document.querySelector('#app')).visibility === 'hidden' && getComputedStyle(document.querySelector('#offbar')).display === 'none' && document.querySelector('#lk img').naturalWidth > 0")); await d.shot("9-lock"); s.mode = files.mode = "up"; await d.close(); await d.c.close()
    d = await Dev(b, files, s).on(); g = await d.open("?demo#overview", init="Object.defineProperty(window, 'indexedDB', { value: { open(){ window.__idb = 1; throw new Error('x'); } } })"); await g.wait_for_timeout(600); check("sample data keeps nothing and installs nothing", not await g.evaluate("window.__idb") and not await g.evaluate("navigator.serviceWorker.getRegistration().then(r => !!r)") and await d.bar() == ""); await d.close(); await d.c.close()
    d = await Dev(b, files, s).on(); g = await d.open("#signin", init="Object.defineProperty(window, 'indexedDB', { value: { open(){ const r = {}; setTimeout(() => { r.error = new Error('private'); r.onerror && r.onerror(); }, 5); return r; }, } })"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", "u1@x.it"); await g.fill("#au-pw", "long enough pw"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_function("S.mode === 'cloud' && S.meta"); check("a browser that keeps nothing: Phoenix works as before", "Salary" in await d.names()); await d.cut(); await g.evaluate("dispatchEvent(new Event('offline'))"); await d.add("Kiosk", -450); await g.wait_for_function("document.querySelector('#offbar')?.textContent.includes('Leave Phoenix open')", timeout=4000); check("and says to leave it open until it's sent", "Leave Phoenix open until you're back online." in await d.bar(), await d.bar()); await d.back(); await g.wait_for_function("!dirty.size && !inflight.size && !S.off"); check("then it goes out", "Kiosk" in s.names()); await d.close(); await d.c.close()
    d = await Dev(b, files, s).on(); g = await d.signin(); await d.add("X", -1); await g.evaluate("flush()"); await g.evaluate("openSheet('<input id=s-del value=DELETE>')"); await g.evaluate("wipe()"); await g.wait_for_function("!S.meta"); check("deleting the whole budget works", s.plans["p1"]["docs"]["meta"][0] == {} and s.names() == [], s.names()); await g.wait_for_timeout(300); k = await d.dump(); check("and its copy goes too", not [x for x in k if x.startswith("d/u1/p1/tx")], k); check("no errors", not d.errs, d.errs); await d.c.close()

@part
async def language(b, files):                                                  # the kept files are those of the language in use
    s = Srv(); d = await Dev(b, files, s).on(); g = await d.open("?lang=it#signin"); await d.close(); g = await d.signin(); K = "caches.open('phoenix-files-1').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname).filter(p => p.endsWith('.js')))"
    async def says(l): await g.wait_for_function("l => LANG === l && window.PHOENIX_APP === 1", arg=l); return await g.inner_text("#pxlinks")
    k = await g.evaluate(K); check("signed in, in Italian", "Panoramica" in await says("it")); check("the Italian scripts are kept, not the English ones", "/it/app.js" in k and "/app.js" not in k and len(k) == 6, k)
    await d.close(); await d.cut(); g = await d.open(); bar = await d.bar(); check("no connection: it opens in Italian, with the figures", "Panoramica" in await says("it") and await d.names() == ["Bakery", "Salary"], await d.names()); check("and the line at the top is Italian", bar.startswith("Nessuna connessione"), bar); await d.shot("l-it")
    await d.add("Edicola", -300); await g.wait_for_timeout(300); check("a purchase added now is kept", "1 acquisto" in await d.bar(), await d.bar()); await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "pt"); await g.wait_for_timeout(900)
    check("with something still waiting, the language can't be changed, and it says why", await g.evaluate("LANG") == "it" and "ultime modifiche" in await g.inner_text(".toast"), await g.inner_text(".toast")); await d.close(); g = await d.open(); check("opened again: still Italian, purchase still there", "Panoramica" in await says("it") and "Edicola" in await d.names())
    await d.back(); await d.level(); check("back online: the purchase arrives", "Edicola" in s.names(), s.names()); await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "pt"); check("now Portuguese", "Visão geral" in await says("pt")); await d.level(); await d.kept(); await g.wait_for_function(K.replace("filter(p => p.endsWith('.js'))", "filter(p => p.startsWith('/pt/')).length >= 5"))
    await d.close(); await d.cut(); g = await d.open(); check("and without a connection it opens in Portuguese", "Visão geral" in await says("pt") and "Edicola" in await d.names()); await d.shot("l-pt")
    await d.back(); await d.level(); await g.evaluate("openSettings('look')"); await g.select_option('[data-set="lang"]', "en"); await says("en"); await d.level(); await d.kept(); await d.close(); await d.cut(); g = await d.open(); check("and back to English", "Overview" in await says("en") and (await d.bar()).startswith("No connection")); check("no errors", not d.errs, d.errs); await d.c.close()

class Real(Srv):                                                               # the same, with the real database code: a throwaway Postgres (tests/fresh.sh, as in trips.py)
    def __init__(s, **plans):
        ns = {}; exec((ROOT / "tests/trips.py").read_text().split("async def main")[0], ns); s.pg = ns["Pg"](); s.u = {"u1": ns["A"], "u2": ns["B"]}; s.pg.q("truncate wealth.plans, wealth.trips cascade;"); s.id = {}; super().__init__(**plans)
        for u in s.u.values(): s.pg.rpc("pw_accept", {"p_version": "2099-01-01"}, u)
        for k, v in plans.items():
            own = s.u[next(u for u, r in v["roles"].items() if r == "owner")]; s.id[k] = s.pg.rpc("pw_create_plan", {"p_name": v["name"], "p_currency": "EUR"}, own)[1]
            for doc, (body, _) in v["docs"].items(): assert s.pg.rpc("pw_save", {"p_plan": s.id[k], "p_doc": doc, "p_body": body, "p_rev": 0}, own)[1]["ok"]
            for u, r in v["roles"].items():
                if r != "owner": s.pg.rpc("pw_share", {"p_plan": s.id[k], "p_email": s.u[u][1], "p_role": r}, own)
    def do(s, url, fn, b, u):
        if "/auth/v1/" in url: return super().do(url, fn, b, u)
        t = json.dumps(b)
        for k, v in s.id.items(): t = t.replace(f'"p_plan": "{k}"', f'"p_plan": "{v}"')
        st, out = s.pg.rpc(fn, json.loads(t), s.u[u]); o = json.dumps(out)
        for k, v in [*s.id.items(), *((k, v[0]) for k, v in s.u.items())]: o = o.replace(v, k)
        return st, json.loads(o)
    def read(s):
        for k, v in s.id.items(): s.plans[k]["docs"] = {d["doc_id"]: [d["body"], d["rev"]] for d in s.pg.rpc("pw_load", {"p_plan": v}, s.u["u1"])[1]}
class Line:                                                                    # one phone's own connection to the shared server
    def __init__(s, srv): s.srv, s.mode = srv, "up"
    async def handle(s, r): await s.srv.handle(r, line=s)
@part
async def soak(b, files):                                                      # two people, two budgets, an hour of bad luck: every purchase must end up there exactly once
    for seed in ([int(x) for x in sys.argv[3].split(",")] if len(sys.argv) > 3 else [1, 2, 3]):
        R = random.Random(seed); s = (Real if "pg" in sys.argv else Srv)(p1=plan("Home", u1="owner", u2="editor"), p2=plan("Mine", tx("z1", -700, "Florist"), u1="owner")); want = {"p1": {"t0": "Salary", "t1": "Bakery"}, "p2": {"z1": "Florist"}}; cells = {}; notes = set(); n = 0; hist = []
        ds = []
        for u in ("u1", "u2"):
            l = Line(s); f = Files(); await f.start(); d = await Dev(b, f, l).on(); d.u, d.l, d.at, d.mine = u, l, "p1", {}; await d.signin(u); ds.append(d)
        await ds[0].g.evaluate("switchPlan('p2')"); await ds[0].level(); await ds[0].g.evaluate("switchPlan('p1')"); await ds[0].level()
        for step in range(130):
            d = R.choice(ds); g = d.g; a = R.random(); p = d.at; own = [k for k, (q, _) in d.mine.items() if q == p]
            if a < .34:
                n += 1; i, nm = f"n{n}", f"add{n}"; day = R.choice(["2026-12-03", "2026-12-21", "2026-11-15", "2027-01-02"]); await d.add(nm, -R.randint(1, 9000), day, i); want[p][i] = nm; d.mine[i] = (p, nm); hist.append((d.u, "add", i, p))
            elif a < .44 and own: i = R.choice(own); n += 1; nm = f"edit{n}"; mv = R.random() < .4; await g.evaluate("([i, n, mv]) => { const x = findTx(i); if (!x) throw new Error('missing here: ' + i); putTx({ ...x.t, payee: n, date: mv ? '2026-10-10' : x.t.date }); render(); }", [i, nm, mv]); want[p][i] = nm; d.mine[i] = (p, nm); hist.append((d.u, "edit", i, p))
            elif a < .52 and own: i = R.choice(own); await g.evaluate("i => { if (!findTx(i)) throw new Error('missing here: ' + i); removeTx(i); render(); }", i); want[p].pop(i); d.mine.pop(i); hist.append((d.u, "delete", i, p))
            elif a < .58: v = R.randint(1, 99999); c = d.u + str(R.randint(1, 3)); await g.evaluate("([c, v]) => { (S.assign['2026-12'] = S.assign['2026-12'] || {})[c] = v; save('assign'); }", [c, v]); cells[(p, c)] = v; hist.append((d.u, "assign", c, p))
            elif a < .63: n += 1; await g.evaluate("n => { S.meta.renewals = [...(S.meta.renewals || []), { id: n, name: n, date: '2027-06-01', every: 12, notice: 30, amount: 100 }]; save('meta'); }", f"r{n}"); notes.add((p, f"r{n}"))
            elif a < .82: m = R.choice(["up", "up", "down", "down", "lost", "silent", "err"]); d.l.mode = m if m != "up" else "down"; hist.append((d.u, m)); d.files.mode = "down" if m == "down" else "up"
            if .63 <= a < .82 and m == "up": d.l.mode = "up"; h, s.held = [x for x in s.held], []; [await s.handle(x, line=d.l) for x in h if not await _closed(x)]; await g.evaluate("dispatchEvent(new Event('online'))")
            elif .82 <= a < .92: await g.wait_for_timeout(R.choice([0, 5, 60])); await d.close(); hist.append((d.u, "close and open")); await d.open(); await d.g.wait_for_timeout(R.choice([0, 100]))
            elif .92 <= a < .96 and d.u == "u1": q = "p2" if p == "p1" else "p1"; await g.evaluate("i => switchPlan(i)", q); await g.wait_for_function("S.mode !== 'loading'"); d.at = await g.evaluate("S.plan.plan_id"); hist.append((d.u, "switch", d.at))
            else: await g.wait_for_timeout(R.choice([10, 300, 1200]))
        for r in range(2):
            for d in ds: d.l.mode = d.files.mode = "up"; s.held = []; await d.g.reload(wait_until="commit"); await d.g.wait_for_function("typeof S !== 'undefined' && S.mode !== 'loading'"); await d.level(); await d.g.wait_for_timeout(700); await d.level()
        if "pg" in sys.argv: s.read()
        got = {p: {t["id"]: t["payee"] for k, v in s.plans[p]["docs"].items() if k.startswith("tx-") for t in v[0]["list"]} for p in s.plans}; cnt = {p: sum(len(v[0]["list"]) for k, v in s.plans[p]["docs"].items() if k.startswith("tx-")) for p in s.plans}
        diff = {p: {k: (want[p].get(k), got[p].get(k)) for k in {*want[p], *got[p]} if want[p].get(k) != got[p].get(k)} for p in want}; check(f"seed {seed}: {n} additions and edits by two people, {len(hist)} events: every one is there, as it was left", not diff["p1"] and not diff["p2"], (diff, hist[-60:])); check("and only once", all(cnt[p] == len(want[p]) for p in want), (cnt, {p: len(want[p]) for p in want}))
        sc = {(p, c): v for p in s.plans for c, v in s.plans[p]["docs"]["assign"][0]["months"]["2026-12"].items() if c != "c1"}; check("planned amounts too", sc == cells, (sc, cells)); check("and small lists in the settings", {(p, x["id"]) for p in s.plans for x in s.plans[p]["docs"]["meta"][0].get("renewals", [])} == notes, notes)
        nm = [await d.names() for d in ds]; at = [await d.g.evaluate("S.plan.plan_id") for d in ds]; check("both phones show what the server has", nm == [s.names(p) for p in at], (at, nm)); left = [[k for k in await d.dump() if k[0] == "u"] for d in ds]; check("nothing is left waiting, no errors", left == [[], []] and not ds[0].errs and not ds[1].errs, (left, ds[0].errs, ds[1].errs))
        for d in ds: await d.c.close(); d.files.srv.close()
async def _closed(r):
    try: return r.request.frame.page.is_closed()
    except Exception: return True

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for n, f in PARTS.items():
            if PART and PART != n: continue
            print("==", n); files = Files(); await files.start()
            try: await asyncio.wait_for(f(b, files), 1500)
            except Exception as e: check(n + " ran to the end", False, repr(e)[:600])
            files.srv.close()
        await b.close(); print(len(P), "passed,", len(F), "failed")
if __name__ == "__main__": asyncio.run(main())
