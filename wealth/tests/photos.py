# Your own photo on a trip, end to end: the real app against a real throwaway Postgres (never the live database).
# Same needs as tests/trips.py, plus Pillow and one large photo. python3 tests/photos.py [folder for screenshots]
import asyncio, base64, io, pathlib, sys
from PIL import Image, ImageCms
src = (pathlib.Path(__file__).parent / "trips.py").read_text(); exec(src[:src.index("async def main")])
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
META = {"settings": {"currency": "EUR"}, "accounts": [{"id": "a1", "name": "Current", "type": "checking", "onBudget": True}], "groups": [], "cats": []}
def phone(path, w=3024, h=4032):   # as an iPhone saves an upright photo: lying on its side, with a note to turn it, and the place in it
    im = Image.open(path).convert("RGB"); k = max(w / im.width, h / im.height); im = im.resize((round(im.width * k), round(im.height * k))); x = (im.width - w) // 2; im = im.crop((x, 0, x + w, h))
    ex = Image.Exif(); ex[0x0112] = 6; ex[0x010F] = "Apple"; ex[0x0110] = "iPhone SECRETCAM"; g = ex.get_ifd(0x8825); g[1] = "N"; g[2] = (39.0, 13.0, 25.0); g[3] = "E"; g[4] = (9.0, 7.0, 3.0)
    b = io.BytesIO(); im.transpose(Image.Transpose.ROTATE_90).save(b, "JPEG", quality=92, exif=ex); return b.getvalue(), im
async def main():
    pg = Pg(); pg.q("truncate wealth.plans, wealth.trips cascade;"); raw, up = phone(sys.argv[2] if len(sys.argv) > 2 else pathlib.Path(__file__).parent.parent / "web/landing/rock.webp"); check("the test photo carries a place", b"Exif\0\0" in raw and b"SECRETCAM" in raw); print("     test photo", len(raw) // 1024, "KB")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); lock = asyncio.Lock()
        async def person(who, w=390, h=844, start="signin", q="", **kw):
            c = await b.new_context(viewport={"width": w, "height": h}, locale="en-GB", timezone_id="Europe/Rome", service_workers="block", **kw); g = await c.new_page(); g.errs, g.calls, g.sent, g.off, g.fail = [], [], [], False, None
            g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("console", lambda m: g.errs.append(m.text) if "Content Security" in m.text else None)
            async def h_(r):
                u = r.request.url; fn = u.split("/")[-1].split("?")[0]
                if g.off or fn == g.fail: return await r.abort()
                if "/auth/v1/" in u: return await r.fulfill(json={"access_token": "t", "refresh_token": "r", "expires_in": 3600, "user": {"id": who[0], "email": who[1]}})
                signed = "authorization" in r.request.headers; g.calls.append(fn); body = json.loads(r.request.post_data or "{}")
                if fn == "pw_trip_photo_set": g.sent.append(body)
                async with lock: st, out = pg.rpc(fn, body, who if signed else None)
                await r.fulfill(status=st, body=json.dumps(out), content_type="application/json")
            await g.route(lambda u: "localhost" not in u and "supabase.co" not in u, lambda r: r.abort()); await g.route("**/*.supabase.co/**", h_)
            await g.goto("http://localhost:8765/index.html" + q + "#" + start, wait_until="commit"); return c, g
        async def signin(g, who):
            await g.wait_for_selector("#au-email"); await g.fill("#au-email", who[1]); await g.fill("#au-pw", "long enough"); await g.click('[data-act="auth"][data-v="signin"]'); await g.wait_for_function("S.mode==='cloud'")
        async def shot(g, n):
            if OUT: OUT.mkdir(parents=True, exist_ok=True); await g.mouse.move(2, 2); await g.wait_for_timeout(500); await g.screenshot(path=OUT / (n + ".png"))
        async def pick(g, data=raw, name="IMG_0042.JPG", mime="image/jpeg"): await g.set_input_files("#tp-file", {"name": name, "mimeType": mime, "buffer": data})
        full = lambda g: g.wait_for_function("(()=>{const i=document.querySelector('.tp-top.own>img');return i&&!i.classList.contains('lo')&&i.naturalWidth>600})()")
        shown = "(()=>{const i=document.querySelector('.tp-top>img'),c=document.createElement('canvas');c.width=20;c.height=10;const g=c.getContext('2d');g.drawImage(i,0,0,20,10);return [...g.getImageData(0,0,20,10).data].filter((_,k)=>k%4<3)})()"
        for u in (A, B): pg.rpc("pw_accept", {"p_version": "2099-01-01"}, u)
        pid = pg.rpc("pw_create_plan", {"p_name": "Bea home", "p_currency": "EUR"}, A)[1]; pg.rpc("pw_save", {"p_plan": pid, "p_doc": "meta", "p_body": META, "p_rev": 0}, A)
        ca, a = await person(A, device_scale_factor=2, has_touch=True, is_mobile=True); await signin(a, A); await a.wait_for_selector("#bdBtn:not([hidden])"); await a.evaluate("V26.bdOpen()")
        # a new trip with your own photo
        await a.click("[data-act=tpMake]"); await a.fill("#tp-n", "Sardinia"); await a.fill("#tp-w", "Paolo, Marta"); await shot(a, "1 new trip"); await pick(a); await a.wait_for_selector("#tp-crop canvas"); await a.wait_for_timeout(200)
        check("what was typed is still there", await a.input_value("#tp-n") == "Sardinia" and await a.input_value("#tp-w") == "Paolo, Marta"); check("our photos step aside", not await a.is_visible(".tp-ph")); check("and Create is on the screen", (await a.locator("[data-act=tpCreate]").bounding_box())["y"] < 800, await a.locator("[data-act=tpCreate]").bounding_box())
        S0 = await a.evaluate("tpSee()"); check("upright, whole width, in the middle", await a.evaluate("[TPC.w,TPC.h]") == [1920, 2560] and S0 == [0, 800, 1920, 960], S0)
        await a.locator("#tp-crop").scroll_into_view_if_needed(); await shot(a, "2 photo chosen")
        bx = await a.locator("#tp-crop").bounding_box(); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2; await a.mouse.move(cx, cy); await a.mouse.down(); await a.mouse.move(cx, cy + 60, steps=6); await a.mouse.up(); S1 = await a.evaluate("tpSee()")
        check("dragging down shows what's higher, by exactly that much", S1[0] == 0 and abs(S1[1] - (800 - 60 * 1920 / bx["width"])) < 6, S1); await a.mouse.move(cx, cy); await a.mouse.down(); await a.mouse.move(cx + 300, cy + 900, steps=8); await a.mouse.up(); check("never past the edge", (await a.evaluate("tpSee()"))[:2] == [0, 0])
        await a.evaluate("(()=>{const z=$('#tp-z');z.value=2;z.dispatchEvent(new Event('input'))})()"); s = await a.evaluate("tpSee()"); check("zoom", s[2:] == [960, 480], s); await a.focus("#tp-crop"); await a.keyboard.press("ArrowDown"); await a.keyboard.press("ArrowRight"); s2 = await a.evaluate("tpSee()"); check("arrow keys move it", s2[0] > s[0] and s2[1] > s[1], s2)
        # two fingers
        await a.evaluate("""()=>{const f=$('#tp-crop'),r=f.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,ev=(t,i,dx)=>f.dispatchEvent(new PointerEvent(t,{pointerId:i,clientX:x+dx,clientY:y,bubbles:true})),sp=f.setPointerCapture;f.setPointerCapture=()=>{};TPC.z=1;ev('pointerdown',11,-40);ev('pointerdown',12,40);ev('pointermove',11,-80);ev('pointermove',12,80);ev('pointerup',11,-80);ev('pointerup',12,80);f.setPointerCapture=sp}"""); check("two fingers apart zoom in", await a.evaluate("TPC.z") == 2 and await a.input_value("#tp-z") == "2", await a.evaluate("TPC.z"))
        await a.evaluate("TPC.z=1.3;TPC.x=960;TPC.y=1500;tpPut()"); see = await a.evaluate("tpSee()"); await a.locator("#tp-crop").scroll_into_view_if_needed(); await shot(a, "3 moved and zoomed"); await a.click("[data-act=tpCreate]"); await a.wait_for_selector(".tp-hd h1"); await full(a); await shot(a, "4 the trip")
        check("sent once, small", len(a.sent) == 1 and len(a.sent[0]["p_body"]) <= 300000 and len(a.sent[0]["p_small"]) <= 15000, [len(x["p_body"]) for x in a.sent]); J = base64.b64decode(a.sent[0]["p_body"]); T = base64.b64decode(a.sent[0]["p_small"]); im = Image.open(io.BytesIO(J)); th = Image.open(io.BytesIO(T)); print("     sent", len(J) // 1024, "KB and", len(T) // 1024, "KB")
        check("no place, camera or time in it", not any(k in J + T for k in (b"Exif", b"SECRETCAM", b"Apple", b"http://ns.adobe")) and not im.getexif() and im.size == (1280, 640) and th.size == (240, 120), (im.size, th.size))
        k = 3024 / 1920; want = up.crop([round(see[0] * k), round(see[1] * k), round((see[0] + see[2]) * k), round((see[1] + see[3]) * k)]).resize((64, 32)); got = im.convert("RGB").resize((64, 32)); d = max(abs(x - y) for x, y in zip(want.tobytes(), got.tobytes())); check("exactly the part that was in the frame, right way up", d < 26, d)
        d = max(abs(x - y) for x, y in zip(want.resize((20, 10)).tobytes(), await a.evaluate(shown))); check("and that is what the trip shows", d < 30, d)
        link = pg.q("select link from wealth.trips;"); tid = pg.q("select id from wealth.trips;"); await a.evaluate("V26.bdOpen()"); await a.wait_for_selector('.bd-l img.tp-img[src^="data:"]'); check("the small one is in the list", await a.eval_on_selector('.bd-l img.tp-img', "i=>i.complete&&i.naturalWidth") == 240); await shot(a, "5 list")
        n = a.calls.count("pw_trip_photo"); await a.click('.bd-l a[href^="#trip/"]'); await full(a); check("opening it again doesn't fetch it again", a.calls.count("pw_trip_photo") == n)
        # a friend with the link
        cp, g = await person(None, start="t=" + link, device_scale_factor=2); await g.wait_for_selector(".tp-join h1"); await full(g); await shot(g, "6 join"); check("the friend's invitation shows it", True); await g.click('[data-act=tpJoin]:has-text("Paolo")'); await g.wait_for_selector(".tp-hd h1"); await full(g); check("so does the trip, without a button to change it", not await g.locator("[data-act=tpPhotoOpen]").count())
        await g.click("[data-act=tpSettings]"); check("nor under Edit", not await g.locator("#tp-file").count()); await g.evaluate("closeSheet()"); await g.reload(); await full(g); check("and after coming back", True)
        # changing it
        await a.click("[data-act=tpPhotoOpen]"); await a.wait_for_selector(".tp-crop.is img"); await shot(a, "7 change photo"); await pick(a, b"%PDF-1.4 not a photo", "a.pdf", "application/pdf"); await a.wait_for_selector(".toast"); check("a file that is no photo is refused in plain words", "can't be opened as a photo" in await a.inner_text(".toast") and not await a.locator("#tp-crop").count())
        png = io.BytesIO(); Image.new("RGBA", (500, 200), (0, 128, 0, 255)).save(png, "PNG"); await pick(a, png.getvalue(), "b.png", "image/png"); await a.wait_for_selector("#tp-crop"); s = await a.evaluate("tpSee()"); check("a wide PNG fits too", s == [50, 0, 400, 200], s)
        a.off = True; await a.click("[data-act=tpPhotoSave]"); await a.wait_for_timeout(300); check("no connection: says so and keeps the photo ready", "No connection" in await a.inner_text(".toast") and await a.is_enabled("[data-act=tpPhotoSave]") and await a.locator("#tp-crop").count() == 1); a.off = False
        await a.click("[data-act=tpPhotoSave]"); await a.wait_for_selector(".sheet", state="detached"); await a.wait_for_function("(()=>{const i=document.querySelector('.tp-top.own>img');return i&&!i.classList.contains('lo')})()"); px = await a.evaluate(shown); check("the new one is there", px[1] > 110 and px[0] < 20, px[:3])
        await g.evaluate("tpLoad(TP.id,true)"); await g.wait_for_function("(()=>{const i=document.querySelector('.tp-top.own>img');return i&&!i.classList.contains('lo')})()"); px = await g.evaluate(shown); check("and reaches the friend", px[1] > 110 and px[0] < 20, px[:3]); check("one photo kept, not two", pg.q("select count(*) from wealth.trip_photos;") == "1")
        # ours again, and none
        await a.click("[data-act=tpPhotoOpen]"); await a.click('.tp-ph [data-v=rock]'); await a.wait_for_function("document.querySelector('.tp-top img')?.src.includes('rock.webp')"); check("one of ours takes its place and the own one is erased", pg.q("select count(*) from wealth.trip_photos;") == "0" and "Use your own photo" in await a.inner_text("#tp-own")); await pick(a); await a.wait_for_selector("#tp-crop"); await a.click("[data-act=tpPhotoBack]"); check("changing your mind while choosing", await a.is_visible(".tp-ph") and not await a.locator("#tp-crop").count() and pg.q("select photo from wealth.trips;") == "rock")
        await pick(a); await a.click("[data-act=tpPhotoSave]"); await a.wait_for_selector(".sheet", state="detached"); await full(a); await a.click("[data-act=tpSettings]"); await a.wait_for_selector(".tp-set .tp-crop.is"); await a.click('.tp-ph [data-v=""]'); await a.wait_for_function("!document.querySelector('.tp-top')"); check("no photo at all", pg.q("select count(*)||photo from wealth.trip_photos right join wealth.trips on true group by photo;") in ("1", "0") and pg.q("select count(*) from wealth.trip_photos;") == "0"); await a.evaluate("closeSheet()")
        # the photo fails after the trip was made
        await a.evaluate("V26.bdOpen()"); await a.click("[data-act=tpMake]"); await a.fill("#tp-n", "Lisbon"); await pick(a); await a.wait_for_selector("#tp-crop"); a.fail = "pw_trip_photo_set"; await a.click("[data-act=tpCreate]"); await a.wait_for_function("document.querySelector('.tp-hd h1')?.textContent==='Lisbon'"); check("the trip is made and he hears that its photo wasn't saved", "but not its photo" in await a.inner_text(".toast"), await a.inner_text(".toast")); a.fail = None
        await a.evaluate("V26.bdOpen()"); await a.click("[data-act=tpMake]"); check("a new trip starts without the last photo", not await a.locator("#tp-crop").count() and await a.locator('.tp-ph [aria-pressed=true]').get_attribute("data-v") == "sea"); await a.evaluate("closeSheet()")
        # sample household, wide screen
        cd, s = await person(None, w=1280, h=860, start="budgets", q="?demo"); await s.wait_for_timeout(800)
        if not await s.locator("[data-act=tpMake]").count(): await s.evaluate("V26.bdOpen && V26.bdOpen()")
        await s.wait_for_selector("[data-act=tpMake]"); await s.click('.bd-l a[href="#trip/demo-sardinia"]'); await s.wait_for_selector(".tp-hd h1"); await s.click("[data-act=tpPhotoOpen]"); await pick(s); await s.wait_for_selector("#tp-crop canvas"); await shot(s, "8 computer choose"); await s.click("[data-act=tpPhotoSave]"); await s.wait_for_selector(".sheet", state="detached"); await full(s); await shot(s, "9 computer trip"); check("works in the sample household, on this device only", not s.sent and not s.calls, s.calls)
        # hidden notes of every kind are taken out
        r = await a.evaluate("""()=>{const c=document.createElement('canvas');c.width=64;c.height=32;const g=c.getContext('2d');g.fillStyle='#c63';g.fillRect(0,0,64,32);const b=atob(c.toDataURL('image/jpeg',.8).split(',')[1]);const seg=(m,t)=>String.fromCharCode(255,m,(t.length+2)>>8,(t.length+2)&255)+t;const x=tpBare('data:image/jpeg;base64,'+btoa(b.slice(0,2)+seg(225,'Exif\\0\\0MM*PLACE')+seg(225,'http://ns.adobe.com/xap/1.0/')+seg(237,'Photoshop')+seg(226,'ICC_PROFILE')+seg(254,'note')+b.slice(2)));const o=atob(x);return [o===atob(tpBare('data:image/jpeg;base64,'+btoa(b))),/Exif|ns\\.adobe|Photoshop|ICC_|note/.test(o),x]}"""); Image.open(io.BytesIO(base64.b64decode(r[2]))).load(); check("camera notes an iPhone would add are cut out, the picture stays", r[0] and not r[1])
        for w in ((a, "Bea"), (g, "the friend"), (s, "the sample household")): check("no errors for " + w[1], not w[0].errs, w[0].errs)
        await b.close(); print(len(P), "passed,", len(F), "failed")
asyncio.run(main())
