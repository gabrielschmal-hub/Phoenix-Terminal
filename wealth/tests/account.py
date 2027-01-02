# Terms, invitations, passwords, two-step login, sessions and the service page, against a pretend server (no real account, no real data).
# Run from wealth/web with python3 -m http.server 8765 going; usage: python3 ../tests/account.py outdir
import noclose
import asyncio, sys, json, pathlib, hashlib, subprocess, base64, tempfile
from playwright.async_api import async_playwright
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/account"); OUT.mkdir(exist_ok=True); P, F = [], []
HERE = pathlib.Path(__file__).resolve().parent; CODE = "0123456789abcdef0123"; LEAKED = "correcthorsebattery"
def check(n, ok, x=""): (P if ok else F).append(n); None if ok else print("  FAIL", n, x)
class Srv:
    def __init__(s, **k): s.__dict__.update(dict(admin=False, accepted=None, factors=[], aal={}, out=set(), calls=[], docs={}, n=0, key=None, runs=[], file=None, hibp=True, invite=CODE, status={}, used=130000, space=5242880, msgs=[], full=False, each=5, nopad=False), **k)
    def tok(s, aal): s.n += 1; t = f"t{s.n}"; s.aal[t] = aal; return {"access_token": t, "refresh_token": "r" + t, "expires_in": 3600, "user": {"id": "u1", "email": "g@x.it"}}
    async def handle(s, r):
        q = r.request; u = q.url; path = u.split("?")[0]; fn = path.split("/")[-1]; b = json.loads(q.post_data or "{}") if q.method != "GET" else {}; t = (q.headers.get("authorization") or "")[7:]; aal = s.aal.get(t, 1); s.calls.append((q.method, fn if "/rest/" in u else path.split("/auth/v1/")[-1], b, u))
        bad = lambda m, c=400: r.fulfill(status=c, json={"message": m, "msg": m, **({"code": "42501"} if c == 403 else {})})
        if "/auth/v1/" in u:
            a = path.split("/auth/v1/")[1]; on = [f for f in s.factors if f["status"] == "verified"]
            if a == "token": return await r.fulfill(json=s.tok(s.aal.get(b.get("refresh_token", "")[1:], 1)))
            if a == "signup": return await (r.fulfill(json=s.tok(1)) if b.get("data", {}).get("invite") == s.invite else bad("Database error saving new user", 500))
            if a == "user" and q.method == "GET": return await r.fulfill(json={"id": "u1", "email": "g@x.it", "factors": s.factors})
            if a == "user": return await (bad("AAL2 session is required", 401) if on and aal < 2 else r.fulfill(json={}))
            if a == "factors":
                if on and aal < 2: return await bad("AAL2 required")
                f = {"id": f"f{len(s.factors)}{s.n}", "factor_type": "totp", "status": "unverified"}; s.factors.append(f); return await r.fulfill(json={"id": f["id"], "type": "totp", "totp": {"qr_code": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h4v4H0zM6 0h4v4H6zM0 6h4v4H0zM5 5h2v2H5zM8 8h2v2H8z"/></svg>', "secret": "JBSWY3DPEHPK3PXP", "uri": "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP"}})
            if a.endswith("/challenge"): return await r.fulfill(json={"id": "c1"})
            if a.endswith("/verify"):
                if b.get("code") != "123456" or b.get("challenge_id") != "c1": return await bad("Invalid TOTP code entered", 422)
                next(f for f in s.factors if f["id"] == a.split("/")[1])["status"] = "verified"; return await r.fulfill(json=s.tok(2))
            if a.startswith("factors/") and q.method == "DELETE": s.factors = [f for f in s.factors if f["id"] != a.split("/")[1]]; return await r.fulfill(json={})
            return await r.fulfill(status=204, body="")
        if fn == "pw_message":
            if not t.startswith("t") and not t.startswith("s0") and "@" not in (b.get("p_email") or ""): return await bad("Enter a valid e-mail address")
            s.msgs = s.msgs + [{"id": "m1", "at": "2026-12-23T09:30:00Z", "email": b.get("p_email") or "g@x.it", "body": b["p_text"]}]; return await r.fulfill(status=204, body="")
        gate = "out" if t in s.out else "code" if aal < 2 and any(f["status"] == "verified" for f in s.factors) else "ok"
        if fn == "pw_gate": return await r.fulfill(json=gate)
        if gate != "ok": return await bad("no access to this plan", 403)
        out = None
        if fn == "pw_am_i_allowed": out = True
        elif fn == "pw_my_plans": out = [{"plan_id": "p1", "name": "My plan", "currency": "EUR", "role": "owner", "members": 1}]
        elif fn == "pw_load": out = [{"doc_id": k, "body": v, "rev": 1} for k, v in s.docs.items()]
        elif fn == "pw_sync": out = {"docs": [], "plans": [{"plan_id": "p1", "name": "My plan", "currency": "EUR", "role": "owner", "members": 1}], "n": len(s.docs)}
        elif fn == "pw_save":
            if s.full: return await bad("STORAGE_FULL")
            out = {"ok": True, "rev": 2}
        elif fn == "pw_admin_space": s.each = b["p_mb"]
        elif fn == "pw_admin_done": s.msgs = []
        elif fn == "pw_me": out = {"name": "Gabriel", "admin": s.admin, "waiting": 0, "accepted": s.accepted, "codes": sum(f["status"] == "verified" for f in s.factors), "used": s.used, "space": s.space, "messages": len(s.msgs) if s.admin else 0}
        elif fn == "pw_accept": s.accepted = b["p_version"]
        elif fn == "pw_admin_people": out = {"requests": [], "people": [{"email": "g@x.it", "name": "Gabriel", "joined": True, "seen": "2026-12-23T09:00:00Z", "admin": True, "codes": 0, "code": None, "used": 130000, "space": 5}, {"email": "eva@x.it", "name": None, "joined": False, "seen": None, "admin": False, "codes": 0, "code": CODE}, {"email": "bea@x.it", "name": "Bea", "joined": True, "seen": "2026-12-22T09:00:00Z", "admin": False, "codes": 1, "code": None, "used": 4400000, "space": 5}]}
        elif fn == "pw_backup_key_set": s.key = b
        elif fn == "pw_admin_status": out = {"db": 13_900_000, "db_max": 500 * 1048576, "people": 3, "mb_each": s.each, "messages": s.msgs, "others": 4, "active": 2, "plans": 2, "trips": 1, "key": {"print": s.key["p_print"], "at": s.status.get("key_at", "2026-12-23T08:00:00Z")} if s.key else None, "runs": s.runs, "good": s.runs[0]["stored_at"] if s.runs and s.runs[0].get("stored_at") else None, "kept": len(s.runs)}
        await r.fulfill(json=out)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def open_(srv, hash_="", w=390, signed=None, dark=False):
            c = await b.new_context(viewport={"width": w, "height": 844}, locale="en-GB", timezone_id="Europe/Rome", service_workers="block", color_scheme="dark" if dark else "light", permissions=["clipboard-read", "clipboard-write"], accept_downloads=True); pg = await c.new_page(); pg.errs = []; pg.pwn = []
            pg.on("pageerror", lambda e: pg.errs.append(str(e))); pg.on("dialog", lambda d: asyncio.ensure_future(d.accept())); await c.route("**/*.supabase.co/**", srv.handle)
            async def pwn(r):
                if srv.nopad and r.request.headers.get("add-padding"): return await r.abort()
                pg.pwn.append(r.request.url); h = hashlib.sha1(LEAKED.encode()).hexdigest().upper()
                await (r.fulfill(body=f"0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n{h[5:]}:42\r\n") if srv.hibp else r.abort())
            await c.route("https://api.pwnedpasswords.com/**", pwn)
            async def api(r):
                if "latest" in r.request.url: return await (r.fulfill(body=srv.file, content_type="application/octet-stream") if srv.file else r.fulfill(status=404, json={}))
                srv.runs = [{"at": "2026-12-23T02:10:00Z", "stored_at": "2026-12-23T02:10:05Z", "bytes": 87000, "checked": True, "note": ""}]; await r.fulfill(json={"ok": True})
            await c.route("**/api/backup*", api)
            if signed: srv.aal["s0"] = signed; await c.add_init_script("if(!localStorage.getItem('phoenix.wealth.auth')&&!sessionStorage.x){sessionStorage.x=1;localStorage.setItem('phoenix.wealth.auth',JSON.stringify({access_token:'s0',refresh_token:'rs0',expires_at:9999999999,email:'g@x.it',uid:'u1'}))}")
            await pg.goto("http://localhost:8765/" + hash_, wait_until="commit"); await pg.wait_for_timeout(1200); return pg
        async def over(pg): return await pg.evaluate("document.documentElement.scrollWidth-innerWidth")
        txt = lambda pg, q="body": pg.inner_text(q)
        # --- the two pages, from anywhere
        s = Srv(); pg = await open_(s); await pg.click('#lp footer [data-v="privacy"]'); t = await txt(pg, ".sheet"); check("privacy notice opens on the product page", "Garante" in t and "Frankfurt" in t); check("no personal name or address in it", "Gabriel" not in t and "Schmal" not in t and "@" not in t); await pg.screenshot(path=OUT / "privacy.png")
        await pg.click('.sheet [data-v="terms"]'); t = await txt(pg, ".sheet"); check("terms open from there", "Not financial advice" in t); check("nor in the terms", "Gabriel" not in t and "@" not in t); check("text isn't wider than the screen", await over(pg) <= 0)
        pg = await open_(s, "#privacy"); check("privacy has its own address", "Privacy notice" in await txt(pg, ".sheet"))
        await pg.click(".sheet [data-act=acWrite]"); await pg.fill("#aw-t", "Please delete me"); await pg.click("[data-act=acWriteGo]"); check("a visitor's message needs an e-mail", not s.msgs); await pg.fill("#aw-e", "zed@x.it"); await pg.screenshot(path=OUT / "write.png"); await pg.click("[data-act=acWriteGo]"); await pg.wait_for_timeout(400); check("a visitor can write", s.msgs and s.msgs[0]["email"] == "zed@x.it" and not await pg.query_selector(".sheet")); check("no errors writing", not pg.errs, pg.errs)
        # --- invitation and sign-up
        pg = await open_(s, "#join"); t = await txt(pg); check("sign-up without a link explains what to do", "Open the link you were sent" in t and not await pg.query_selector("#au-pw"))
        await pg.click('[data-act=authHome][data-v=ask]'); await pg.wait_for_timeout(700); check("and leads to asking", await pg.query_selector("#lp") is not None)
        pg = await open_(s, "#join=" + CODE); await pg.fill("#au-email", "evarossi@x.it"); await pg.screenshot(path=OUT / "join.png")
        async def up(pw): await pg.fill("#au-pw", pw); await pg.click('[data-v=signup]'); await pg.wait_for_timeout(700); return await txt(pg, "[role=alert]") if await pg.query_selector("[role=alert]") else ""
        check("the box must be ticked", "Tick the box" in await up("long enough pass 9")); await pg.check("#au-ok")
        check("short password refused", "10 characters" in await up("short1")); check("tick stays", await pg.is_checked("#au-ok"))
        check("leaked password refused", "data leak" in await up(LEAKED)); check("only five characters are sent", all(len(u.split("/")[-1]) == 5 for u in pg.pwn) and pg.pwn)
        check("own name refused", "easy to guess" in await up("EvaRossi2026")); check("nothing was created so far", not [c for c in s.calls if c[1] == "signup"])
        s.invite = "used"; check("a used link says so", "link Gabriel sent you" in await up("three quiet lamps")); s.invite = CODE
        await up("three quiet lamps"); c = [c for c in s.calls if c[1] == "signup"][-1]; check("account made with the invitation", c[2]["data"]["invite"] == CODE); check("acceptance recorded without asking again", s.accepted == "2026-12-26" and not await pg.query_selector("#ac-y")); check("the code leaves the address bar", "join" not in pg.url); check("no errors signing up", not pg.errs, pg.errs)
        s2 = Srv(nopad=True); pg = await open_(s2, "#join=" + CODE); await pg.fill("#au-email", "eva@x.it"); await pg.check("#au-ok"); await pg.fill("#au-pw", LEAKED); await pg.click('[data-v=signup]'); await pg.wait_for_timeout(900); check("leaked password caught without the padding header too", not [c for c in s2.calls if c[1] == "signup"] and "data leak" in await txt(pg, "[role=alert]"))
        s2 = Srv(hibp=False); pg = await open_(s2, "#join=" + CODE); await pg.fill("#au-email", "eva@x.it"); await pg.check("#au-ok"); await pg.fill("#au-pw", LEAKED); await pg.click('[data-v=signup]'); await pg.wait_for_timeout(900); check("if the leak list is down, people still get in", [c for c in s2.calls if c[1] == "signup"])
        # --- asked once
        s = Srv(); pg = await open_(s, signed=1); check("older account is asked to agree", await pg.query_selector("#ac-y") is not None); await pg.screenshot(path=OUT / "ask.png"); await pg.click("[data-act=acYes]"); check("not without the tick", s.accepted is None); await pg.check("#ac-y"); await pg.click("[data-act=acYes]"); await pg.wait_for_timeout(300); check("agreed", s.accepted == "2026-12-26"); await pg.reload(); await pg.wait_for_timeout(1000); check("never asked again", not await pg.query_selector("#ac-y"))
        s.accepted = "2026-01-01"; await pg.reload(); await pg.wait_for_timeout(1000); check("asked again when they change", "have changed" in await txt(pg, ".sheet"))
        # --- two-step login
        s = Srv(accepted="2026-12-26"); pg = await open_(s, signed=1); await pg.evaluate("V26.meOpen()"); await pg.screenshot(path=OUT / "me.png"); check("offered in the account", "Two-step login" in await txt(pg, ".sheet")); await pg.click("[data-act=acOn]"); await pg.wait_for_selector("#ac-n"); await pg.wait_for_timeout(300); await pg.screenshot(path=OUT / "two_on.png", full_page=False)
        check("square code is drawn", await pg.evaluate("document.querySelector('.ac-qr').naturalWidth>0")); check("no sideways scroll", await over(pg) <= 0)
        await pg.fill("#ac-n", "000000"); await pg.wait_for_timeout(400); check("wrong code doesn't turn it on", not any(f["status"] == "verified" for f in s.factors)); await pg.fill("#ac-n", "123 456"); await pg.wait_for_timeout(500); check("right code does", "is on" in await txt(pg, ".sheet")); check("this device stays in", await pg.evaluate("S.mode") == "cloud")
        await pg.evaluate("V26.meOpen()"); await pg.click("[data-act=acOn]"); await pg.wait_for_selector("#ac-n"); check("a second device can be added", "second device" in await txt(pg, ".sheet")); await pg.fill("#ac-n", "123456"); await pg.wait_for_timeout(500); check("two on", len([f for f in s.factors if f["status"] == "verified"]) == 2); check("no errors turning on", not pg.errs, pg.errs)
        pg = await open_(s, "#signin"); await pg.fill("#au-email", "g@x.it"); await pg.fill("#au-pw", "whatever it is"); await pg.click('[data-v=signin]'); await pg.wait_for_timeout(1000); check("password alone stops at the code", await pg.query_selector("#ac-c") is not None and await pg.evaluate("S.meta==null")); await pg.wait_for_timeout(600); await pg.screenshot(path=OUT / "code.png")
        await pg.reload(); await pg.wait_for_timeout(1000); check("reloading doesn't get around it", await pg.query_selector("#ac-c") is not None); await pg.fill("#ac-c", "999999"); await pg.wait_for_timeout(500); check("wrong code explained", "isn't right" in await txt(pg, "[role=alert]"))
        await pg.fill("#ac-c", "123456"); await pg.wait_for_timeout(1000); check("right code opens the budget", await pg.evaluate("S.mode") == "cloud"); check("no errors with the code", not pg.errs, pg.errs)
        await pg.evaluate("V26.meOpen()"); await pg.click("[data-act=acOff]"); await pg.wait_for_timeout(500); check("can be turned off", not s.factors)
        # --- signed out from another device, unsaved work kept
        s = Srv(accepted="2026-12-26"); pg = await open_(s, signed=1); await pg.evaluate("V26.meOpen()"); await pg.click("[data-act=acOut]"); await pg.wait_for_timeout(300); check("signs out the others only", any("scope=others" in c[3] for c in s.calls) and await pg.evaluate("S.mode") == "cloud")
        s.out.add("s0"); await pg.evaluate("closeSheet(); S.meta = S.meta || {accounts:[],groups:[],cats:[],settings:{}}; dirty.add('meta'); flush()"); await pg.wait_for_timeout(700); check("a signed-out device stops at once", await pg.evaluate("S.mode") == "auth" and "signed out" in (await txt(pg)).lower()); check("and keeps what wasn't saved", await pg.evaluate("dirty.has('meta')"))
        # --- space
        s = Srv(accepted="2026-12-26"); pg = await open_(s, signed=1); await pg.evaluate("V26.meOpen()"); await pg.wait_for_timeout(400); t = await txt(pg, "#me-sp"); check("space used and allowed", "0.1 MB used" in t and "5 MB" in t, t); t = await txt(pg, ".sheet"); check("nothing about other people or the database", not any(w in t for w in ("500", "people use", "Database"))); await pg.evaluate("document.querySelector('#me-sp').scrollIntoView()"); await pg.wait_for_timeout(500); await pg.screenshot(path=OUT / "space.png")
        await pg.evaluate("closeSheet()"); check("members have no service page", not await pg.evaluate("(openSettings(), !!document.querySelector('.sheet [data-act=svOpen],.sheet [data-act=adOpen]'))"))
        s.used = 4_500_000; s.docs = {"meta": {"settings": {"currency": "EUR"}, "accounts": [{"id": "a", "name": "Bank", "type": "checking", "onBudget": True}], "groups": [{"id": "g", "name": "G"}], "cats": [{"id": "c", "group": "g", "name": "Food"}]}}; await pg.reload(); await pg.wait_for_timeout(1200); check("told when nearly full", "86% of your space" in await txt(pg), (await txt(pg))[:200])
        s.full = True; s.used = 5_300_000; await pg.evaluate("dirty.add('meta'); flush()"); await pg.wait_for_timeout(500); check("full is explained", "space is full" in await txt(pg, ".sheet")); check("what isn't saved stays here", await pg.evaluate("dirty.has('meta')")); n = len([c for c in s.calls if c[1] == "pw_save"]); await pg.wait_for_timeout(3500); check("and it doesn't keep hammering", len([c for c in s.calls if c[1] == "pw_save"]) == n)
        s.full = False; await pg.evaluate("flush()"); await pg.wait_for_timeout(400); check("saved once there is room", not await pg.evaluate("dirty.size")); check("no errors about space", not pg.errs, pg.errs)
        # --- service page
        s = Srv(admin=True); pg = await open_(s, signed=1, w=1280); check("the owner isn't asked to agree", not await pg.query_selector("#ac-y")); await pg.evaluate("V26.svOpen()"); await pg.wait_for_selector("[data-act=svKey]"); t = await txt(pg, ".sheet"); check("shows how full it is", "13 MB of 500 MB" in t or "13.3 MB of 500 MB" in t, t[:80]); await pg.click("[data-act=svKey]"); await pg.wait_for_selector("#sv-k"); key = await txt(pg, "#sv-k"); await pg.screenshot(path=OUT / "key.png")
        await pg.fill("#sv-p", "PWK1-nope"); await pg.click("[data-act=svKeyOk]"); check("the key must be saved first", s.key is None); await pg.fill("#sv-p", key); await pg.click("[data-act=svKeyOk]"); await pg.wait_for_timeout(500); check("only the lock is sent", s.key and "d" not in s.key["p_pub"] and key not in json.dumps([c[2] for c in s.calls]))
        d = pathlib.Path(tempfile.mkdtemp()); data = {"v": 1, "at": "2026-12-23T02:10:00Z", "tables": {"auth.users": [{}, {}, {}], "wealth.plans": [{}, {}], "wealth.trips": [{}], "wealth.docs": [{"doc_id": "tx-2026-12", "body": {"list": [{}] * 989}}, {"doc_id": "meta", "body": {}}]}}; (d / "i.json").write_text(json.dumps({"data": data, "pub": s.key["p_pub"]}))
        (d / "m.mjs").write_text(f"import {{seal}} from {json.dumps(str(HERE.parent / 'supabase/functions/wealth-backup/seal.ts'))};import fs from 'node:fs';const i=JSON.parse(fs.readFileSync('{d}/i.json'));fs.writeFileSync('{d}/o',(await seal(JSON.stringify(i.data),i.pub,{{v:1,at:i.data.at,counts:{{}}}})).file)"); subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(d / "m.mjs")], check=True); s.file = (d / "o").read_bytes()
        await pg.click("[data-act=svNow]"); await pg.wait_for_timeout(700); t = await txt(pg, ".sheet"); check("last good copy shown", "Last good copy" in t and "85 KB" in t, t[-300:]); await pg.screenshot(path=OUT / "service.png"); await pg.click("[data-act=svTest]"); await pg.fill("#sv-t", "PWK1-" + "A" * 128); await pg.click("[data-act=svTestGo]"); await pg.wait_for_timeout(500); check("a wrong key is told apart", "Your key works" not in await txt(pg, "#sv-r"))
        await pg.fill("#sv-t", key); await pg.click("[data-act=svTestGo]"); await pg.wait_for_timeout(700); check("the real key opens the real format", "Your key works" in await txt(pg, "#sv-r") and "989 transactions" in await txt(pg, "#sv-r"), await txt(pg, "#sv-r")); await pg.screenshot(path=OUT / "works.png")
        await pg.click(".sheet [data-act=svOpen]"); await pg.wait_for_selector("[data-act=svSave]")
        async with pg.expect_download() as dl: await pg.click("[data-act=svSave]")
        check("a copy can be kept here", (await dl.value).suggested_filename == "Phoenix 2026-12-23.pwbackup"); check("no errors on the service page", not pg.errs, pg.errs)
        s.msgs = [{"id": "m1", "at": "2026-12-23T09:30:00Z", "email": "zed@x.it", "body": "Please <b>delete</b> me"}]; await pg.evaluate("V26.svOpen()"); await pg.wait_for_timeout(400); check("messages are shown as text", "Please <b>delete</b> me" in await txt(pg, ".sheet")); check("space per person and room", "5 MB for each person" in await txt(pg, ".sheet") and "room for 100 people" in await txt(pg, ".sheet")); await pg.screenshot(path=OUT / "service2.png"); await pg.click("[data-act=svDone]"); await pg.wait_for_timeout(400); check("message done", "Please" not in await txt(pg, ".sheet"))
        await pg.click("[data-act=svSpace]"); await pg.fill("#p-in", "10"); await pg.click("#p-ok"); await pg.wait_for_timeout(500); check("space per person can be changed", s.each == 10 and "room for 50 people" in await txt(pg, ".sheet"))
        s.status["key_at"] = "2026-01-01T00:00:00Z"; s.runs = [{"at": "2026-12-20T02:10:00Z", "stored_at": None, "bytes": 1, "checked": True, "note": "couldn't store it: full"}]; await pg.evaluate("V26.svOpen()"); await pg.wait_for_timeout(400); check("a missing copy is said out loud", "is missing" in await txt(pg, ".sheet") and "full" in await txt(pg, ".sheet"))
        await pg.evaluate("V26.adOpen()"); await pg.wait_for_selector("[data-act=adCodes]"); await pg.click('[data-act=adLink]'); await pg.wait_for_timeout(300); check("the invitation carries the one-time code", "#join=" + CODE in await pg.evaluate("navigator.clipboard.readText()")); t = await txt(pg, ".sheet"); check("the owner sees who uses what", "4.2 of 5 MB" in t, t); await pg.click('[data-act=adSpace]'); await pg.fill("#p-in", "20"); await pg.click("#p-ok"); await pg.wait_for_timeout(400); check("more space for one person", any(c[2].get("p_action") == "mb:20" for c in s.calls)); await pg.wait_for_selector("[data-act=adCodes]"); await pg.click("[data-act=adCodes]"); await pg.wait_for_timeout(300); check("codes can be reset for someone", any(c[2].get("p_action") == "codes_off" for c in s.calls))
        for w in (320, 390): 
            pg = await open_(Srv(admin=True, key={"p_print": "AB12CD34"}), signed=1, w=w, dark=w == 390)
            for f in ("acWrite", "svOpen", "meOpen", "acOn", "acLegal", "svKey", "adOpen"): await pg.evaluate(f"V26.{f}(null,'privacy')"); await pg.wait_for_timeout(350); x = await pg.evaluate("(()=>{const s=document.querySelector('.sheet');return [document.documentElement.scrollWidth-innerWidth,s.scrollWidth-s.clientWidth]})()"); check(f"{f} fits {w} px", max(x) <= 0, x); w == 390 and await pg.screenshot(path=OUT / f"dark_{f}.png")
            check(f"no errors at {w}", not pg.errs, pg.errs)
        await b.close()
    print(f"{len(P)} passed, {len(F)} failed"); sys.exit(1 if F else 0)
asyncio.run(main())
