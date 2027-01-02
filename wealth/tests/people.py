# Signed-in and signed-out flows against a pretend server (no real account, no real data). Run from wealth/web with
# python3 -m http.server 8765 going; usage: python3 ../tests/people.py outdir
import noclose
import asyncio, sys, json, pathlib
from playwright.async_api import async_playwright
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/people"); OUT.mkdir(exist_ok=True); P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); None if ok else print("  FAIL", n, x)
class Srv:
    def __init__(s, admin=True): s.calls = []; s.docs = {}; s.admin = admin; s.req = [{"email": "dan@x.it", "name": "Dan <b>", "note": "Friend from work", "at": "2026-12-21T10:00:00Z", "via": None}]; s.plan = "My plan"; s.fail = {}
    async def handle(s, r):
        u = r.request.url; body = json.loads(r.request.post_data or "{}"); fn = u.split("/")[-1].split("?")[0]; s.calls.append((fn, body))
        if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": "u1", "email": body.get("email", "g@x.it")}})
        if fn in s.fail: return await r.fulfill(status=400, json={"message": s.fail[fn]})
        out = None
        if fn == "pw_am_i_allowed": out = True
        elif fn == "pw_my_plans": out = [{"plan_id": "p1", "name": s.plan, "currency": "EUR", "role": "owner", "members": 1}]
        elif fn == "pw_load": out = [{"doc_id": k, "body": v[0], "rev": v[1]} for k, v in s.docs.items()]
        elif fn == "pw_save": rev = s.docs.get(body["p_doc"], (0, 0))[1] + 1; s.docs[body["p_doc"]] = (body["p_body"], rev); out = {"ok": True, "rev": rev}
        elif fn == "pw_me": out = {"name": None, "admin": s.admin, "waiting": len(s.req)}
        elif fn == "pw_rename_plan": s.plan = body["p_name"]
        elif fn == "pw_admin_people": out = {"requests": s.req, "people": [{"email": "g@x.it", "name": "Gabriel", "joined": True, "seen": "2026-12-22T09:00:00Z", "admin": True}, {"email": "eva@x.it", "name": None, "joined": False, "seen": None, "admin": False}]}
        elif fn == "pw_admin_set": s.req = [q for q in s.req if q["email"] != body["p_email"]]
        elif fn == "pw_plan_people": out = {"members": [{"user_id": "u1", "name": "Gabriel", "role": "owner", "email": "g@x.it"}, {"user_id": "u2", "name": "Ana", "role": "editor", "email": "ana@x.it"}], "invites": [{"email": "leo@x.it", "role": "viewer", "allowed": False}]}
        elif fn == "pw_share": out = "waiting"
        await r.fulfill(json=out)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def open_(srv, hash_="", w=390):
            c = await b.new_context(viewport={"width": w, "height": 844}, locale="en-GB", timezone_id="Europe/Rome"); await c.route("**/*.supabase.co/**", srv.handle); g = await c.new_page(); g.errs = []
            g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("dialog", lambda d: asyncio.ensure_future(d.accept())); await g.goto("http://localhost:8765/index.html" + hash_); await g.wait_for_timeout(900); return c, g
        # signed out
        s = Srv(); c, g = await open_(s, "#signin"); await g.wait_for_selector("#lp"); check("signed-out visitors get the form with the product page under it", await g.locator("#lp .lp-h1").count() == 1 and await g.is_visible("#au-email")); await g.wait_for_timeout(500)
        check("someone new reads Sign in, not Welcome back", await g.inner_text(".welcome h1") == "Sign in"); check("nothing was asked of the server", s.calls == [], s.calls); await g.screenshot(path=str(OUT / "signin.png"))
        check("only signing in on the first screen", not await g.locator('[data-act="authUp"]').count()); await g.evaluate("V26.authUp('', '1')"); check("and can switch to creating an account", "Create your account" in await g.inner_text(".welcome h1")); check("the dune is behind the form, and closer for a new account", await g.evaluate("document.querySelector('#aubg').classList.contains('up') && document.querySelectorAll('#aubg').length === 1")); check("no errors", not g.errs, g.errs); await c.close()
        # an invitation link → account → first run → first plan
        s = Srv(admin=False); s.req = []; c, g = await open_(s, "#join=0123456789abcdef0123"); check("an invitation opens 'Create your account'", "Create your account" in await g.inner_text(".welcome h1")); await g.screenshot(path=str(OUT / "join.png"))
        await g.fill("#au-email", "eva@x.it"); await g.fill("#au-pw", "three long words"); await g.check("#au-ok"); await g.click('[data-act="auth"][data-v="signup"]'); await g.wait_for_timeout(700); check("then the first-run steps", "Who is this for" in await g.inner_text(".welcome h1"), await g.inner_text("#app")); await g.wait_for_timeout(1300); check("the dune is gone and the app is back to normal", await g.evaluate("!document.querySelector('#aubg') && !document.documentElement.classList.contains('au-on') && getComputedStyle(document.querySelector('#pxnav')).display !== 'none'"))
        await g.fill("#ob-n", "Eva"); await g.click('[data-act="obNext"]'); await g.click('[data-act="obKind"][data-v="steady"]'); await g.select_option("#pd-1", "27"); await g.fill("#ob-i", "2.000"); await g.fill("#ob-b", "1.850,50"); await g.click('[data-act="obNums"]'); await g.click('[data-act="obAsk"]'); await g.click('[data-act="obOn"]:has-text("Personal care")'); await g.click('[data-act="obOff"][aria-label="Take out Phone"]'); await g.click('[data-act="obDone"]'); await g.wait_for_timeout(3200)
        m = s.docs["meta"][0]; tx = [v[0]["list"] for k, v in s.docs.items() if k.startswith("tx-")][0]; names = [x["name"] for x in m["cats"]]
        check("first plan is saved: payday, categories, account, balance", m["settings"]["payday"] == 27 and "Personal care" in names and "Phone" not in names and m["accounts"][0]["name"] == "Current account" and tx[0]["amount"] == 185050, (names, tx)); check("the plan is named after the person", s.plan == "Eva's plan", s.plan); check("non-admins have no admin row", await g.evaluate("closeSheet(); openSettings(); document.querySelectorAll('[data-act=adOpen]').length") == 0)
        await g.screenshot(path=str(OUT / "first.png")); check("no errors in first run", not g.errs, g.errs); await c.close()
        # admin, people, account
        s = Srv(); d = json.loads(await (await b.new_page()).evaluate("'null'")); c, g = await open_(s, "#signin"); await g.fill("#au-email", "g@x.it"); await g.fill("#au-pw", "x" * 9); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_timeout(500)
        await g.evaluate("(() => { const d = sampleData(); S.meta = d.meta; S.assign = d.assign; S.tx = d.tx; S.moves = []; invalidate(); go('overview'); render(); })()"); await g.wait_for_timeout(200)
        check("the admin is told someone is waiting", "asking to join" in await g.inner_text(".nx")); await g.click('.nx [data-act="adOpen"]'); await g.wait_for_timeout(300); check("names are shown as text, not markup", "Dan <b>" in await g.inner_text(".sheet")); await g.screenshot(path=str(OUT / "admin.png"))
        await g.evaluate("navigator.share = undefined; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window._c = t } } })"); await g.click('[data-act="adSet"][data-v="approve"]'); await g.wait_for_timeout(400); check("letting someone in calls the server and copies an invitation", ("pw_admin_set", {"p_email": "dan@x.it", "p_action": "approve"}) in s.calls and "#join" in (await g.evaluate("window._c") or ""))
        await g.evaluate("V26.plOpen()"); await g.wait_for_timeout(300); check("plan people: member, invitation waiting", "Ana" in await g.inner_text(".sheet") and "Waiting for Gabriel" in await g.inner_text(".sheet")); await g.screenshot(path=str(OUT / "people.png"))
        await g.fill("#sh-email", "zoe@x.it"); await g.click('[data-act="sharePlan"]'); await g.wait_for_timeout(200); check("sharing with someone new says they wait", "let zoe@x.it in" in await g.inner_text(".toast"))
        await g.select_option('[data-plr="u2"]', "remove"); await g.wait_for_timeout(300); check("removing a member", ("pw_member_set", {"p_plan": "p1", "p_user": "u2", "p_role": "remove"}) in s.calls)
        s.fail["pw_delete_account"] = "You own a plan other people use. Make someone else the owner first, or remove them."; await g.evaluate("V26.meOpen(); document.querySelector('.me-d').open = true"); await g.fill("#me-x", "wrong@x.it"); await g.click('[data-act="meDelete"]'); check("deleting needs the right e-mail", not any(x[0] == "pw_delete_account" for x in s.calls))
        await g.fill("#me-x", "g@x.it"); await g.click('[data-act="meDelete"]'); await g.wait_for_timeout(300); check("a refusal is shown and nothing is lost", "You own a plan" in await g.inner_text(".toast") and await g.evaluate("!!S.meta")); await g.screenshot(path=str(OUT / "account.png"))
        s.fail = {}; await g.click('[data-act="meDelete"]'); await g.wait_for_timeout(500); check("deleting signs out and clears this device", await g.evaluate("!localStorage.getItem('phoenix.wealth.auth') && !S.meta") and "deleted" in await g.inner_text("#app"))
        check("no errors as admin", not g.errs, g.errs); await c.close(); await b.close()
    print(f"{len(P)} passed, {len(F)} failed")
asyncio.run(main())
