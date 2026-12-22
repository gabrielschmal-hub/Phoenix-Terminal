# The regular check while the app is open. Pretend server; http.server 8765 running in web/. python3 tests/sync.py [docs.json]
import asyncio, json, sys, copy
from playwright.async_api import async_playwright
P, F = [], []
def check(n, ok, x=""): (P if ok else F).append(n); print("  ok  " if ok else "  FAIL", n, "" if ok else x)
META = {"settings": {"currency": "EUR"}, "accounts": [{"id": "a1", "name": "Current", "type": "checking", "onBudget": True}], "groups": [{"id": "g1", "name": "Daily"}], "cats": [{"id": "c1", "group": "g1", "name": "Food"}], "payees": {}}
def tx(i, amt, payee): return {"id": i, "date": "2026-12-20", "amount": amt, "payee": payee, "cat": "c1", "account": "a1"}
class Srv:
    def __init__(s, new=True, docs=None):
        s.new = new; s.calls = []; s.bytes = 0; s.gate = None
        s.plans = {"p1": {"name": "Home", "docs": docs or {"meta": [META, 3], "assign": [{"months": {}}, 1], "moves": [{"list": []}, 1], "tx-2026-12": [{"list": [tx("t1", -1200, "Bakery")]}, 5]}}}
    def my(s): return [{"plan_id": k, "name": v["name"], "currency": "EUR", "role": v.get("role", "owner"), "members": 1} for k, v in s.plans.items()]
    async def handle(s, r):
        u = r.request.url; b = json.loads(r.request.post_data or "{}"); fn = u.split("/")[-1].split("?")[0]; s.calls.append(fn)
        if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": "u1", "email": "g@x.it"}})
        d = s.plans.get(b.get("p_plan"), {}).get("docs"); out, st = None, 200
        if fn == "pw_am_i_allowed": out = True
        elif fn == "pw_my_plans": out = s.my()
        elif fn == "pw_me": out = {"name": "Gabriel", "admin": False, "waiting": 0}
        elif fn == "pw_load": out = [{"doc_id": k, "body": v[0], "rev": v[1]} for k, v in d.items()]
        elif fn == "pw_sync" and not s.new: out, st = {"code": "PGRST202", "message": "Could not find the function"}, 404
        elif fn == "pw_sync": h = b["p_have"]; out = {"plans": s.my(), "docs": None} if d is None else {"plans": s.my(), "n": len(d), "members": [], "docs": [{"doc_id": k, "body": v[0], "rev": v[1]} for k, v in d.items() if h.get(k) != v[1]]}
        elif fn == "pw_save":
            cur = d.get(b["p_doc"], [None, 0])
            if cur[1] != b["p_rev"]: out = {"ok": False, "rev": cur[1], "body": cur[0]}
            else: d[b["p_doc"]] = [b["p_body"], cur[1] + 1]; out = {"ok": True, "rev": cur[1] + 1}
        body = json.dumps(out); out = None
        if s.gate and fn == "pw_sync": await s.gate.wait()
        s.bytes += len(body) + len(r.request.post_data or ""); await r.fulfill(status=st, body=body, content_type="application/json")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        async def signed(srv):
            c = await b.new_context(viewport={"width": 390, "height": 844}, locale="en-GB", timezone_id="Europe/Rome", service_workers="block"); g = await c.new_page(); g.errs = []; g.on("pageerror", lambda e: g.errs.append(str(e)))
            await g.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await g.route("**/*.supabase.co/**", srv.handle)
            await g.goto("http://localhost:8765/index.html#signin", wait_until="commit"); await g.wait_for_selector("#au-email"); await g.fill("#au-email", "g@x.it"); await g.fill("#au-pw", "long enough"); await g.click('[data-act="auth"][data-v="signin"]')
            await g.wait_for_function("S.mode==='cloud'&&S.meta"); await g.wait_for_timeout(300); srv.calls.clear(); srv.bytes = 0; return c, g
        payees = "allTx().map(t=>t.payee).sort().join()"
        s = Srv(); c, g = await signed(s)
        await g.evaluate("window.__r=0; const _r=render; render=function(){window.__r++; return _r()}; supaSync()"); await g.wait_for_timeout(200)
        check("nothing new: one small request and no redraw", s.calls == ["pw_sync"] and await g.evaluate("__r") == 0 and s.bytes < 700, (s.calls, s.bytes))
        s.plans["p1"]["docs"]["tx-2026-12"] = [{"list": [tx("t1", -1200, "Bakery"), tx("t2", -900, "Pharmacy")]}, 6]; s.plans["p1"]["docs"]["tx-2027-01"] = [{"list": [dict(tx("t3", -500, "Kiosk"), date="2027-01-02")]}, 1]; s.calls.clear()
        await g.evaluate("supaSync()"); check("someone else's purchases arrive, a new month too", await g.evaluate(payees) == "Bakery,Kiosk,Pharmacy" and s.calls == ["pw_sync"], (await g.evaluate(payees), s.calls))
        s.plans["p1"]["name"] = "Our home"; await g.evaluate("supaSync()"); check("a renamed plan shows its new name", "Our home" in await g.inner_text(".pxfoot"))
        s.gate = asyncio.Event(); s.plans["p1"]["docs"]["tx-2026-12"][1] = 7
        late = asyncio.ensure_future(g.evaluate("supaSync()")); await g.wait_for_timeout(150); await g.evaluate("S.tx['2026-12'].push({id:'t9',date:'2026-12-21',amount:-100,payee:'Mine',cat:'c1',account:'a1'}); save('tx-2026-12'); flush()"); await g.wait_for_timeout(500); s.gate.set(); await late; s.gate = None; await g.wait_for_timeout(300)
        check("an answer that arrives late doesn't undo my purchase", "Mine" in await g.evaluate(payees), await g.evaluate(payees)); check("and it is on the server", any(t["payee"] == "Mine" for t in s.plans["p1"]["docs"]["tx-2026-12"][0]["list"]))
        s.calls.clear(); await g.evaluate("supaSync()"); check("then everything is level again", s.calls == ["pw_sync"], s.calls)
        del s.plans["p1"]["docs"]["tx-2027-01"]; await g.evaluate("supaSync()"); check("a month removed on the server goes here too", "Kiosk" not in await g.evaluate(payees))
        s.plans["p2"] = {"name": "Mine only", "docs": {"meta": [dict(copy.deepcopy(META), cats=[]), 1], "tx-2026-12": [{"list": [tx("z1", -700, "Florist")]}, 1]}}; del s.plans["p1"]; await g.evaluate("supaSync()"); await g.wait_for_timeout(300)
        check("removed from a plan: its data leaves, the other plan opens", await g.evaluate(payees) == "Florist" and await g.evaluate("S.plan.name") == "Mine only", await g.evaluate(payees)); check("no errors", not g.errs, g.errs); await c.close()
        s = Srv(new=False); c, g = await signed(s); s.plans["p1"]["docs"]["tx-2026-12"] = [{"list": [tx("t2", -900, "Pharmacy")]}, 6]; await g.evaluate("supaSync()"); check("if the server doesn't know the new check, the old way still works", await g.evaluate(payees) == "Pharmacy" and "pw_load" in s.calls, s.calls); await c.close()
        if len(sys.argv) > 1:
            raw = json.load(open(sys.argv[1])); raw = raw if isinstance(raw, dict) else {x.get("doc_id") or x.get("id"): x.get("body") or x.get("data") for x in raw}; s = Srv(docs={k: [v, 1] for k, v in raw.items()}); c, g = await signed(s)
            await g.evaluate("supaLoad()"); a = s.bytes; s.bytes = 0; await g.evaluate("supaSync()"); print(f"  full plan {a:,} bytes, check with nothing new {s.bytes:,} bytes, {len(raw)} documents"); await c.close()
        await b.close(); print(len(P), "passed,", len(F), "failed")
asyncio.run(main())
