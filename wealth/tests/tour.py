# Browser tour: every page at phone (390) and computer (1440) widths, light and dark.
# Fails on console errors and on sideways scroll. Usage: python3 tour.py [outdir]
import sys, asyncio, pathlib
from playwright.async_api import async_playwright
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else str(pathlib.Path(__file__).resolve().parent / "shots")); OUT.mkdir(exist_ok=True)
URL = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri() + "?demo"
PAGES = ["overview", "budget", "accounts", "reports"]
REPORTS = ["cal", "subs", "letters", "fc"]
async def main():
    bad = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for scheme in ["light", "dark"]:
            for w, h in [(390, 844), (1440, 900)]:
                ctx = await b.new_context(viewport={"width": w, "height": h}, color_scheme=scheme, timezone_id="Europe/Rome", locale="en-GB", device_scale_factor=2 if w < 500 else 1)
                pg = await ctx.new_page()
                errs = []
                pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
                pg.on("pageerror", lambda e: errs.append(str(e)))
                for v in PAGES:
                    await pg.goto(URL + "#" + v); await pg.wait_for_timeout(500)
                    sw = await pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                    if sw > 0: bad.append(f"{scheme} {w}px #{v}: sideways scroll {sw}px")
                    await pg.screenshot(path=str(OUT / f"{v}-{w}-{scheme}.png"), full_page=(w < 500))
                for r in REPORTS:
                    await pg.goto(URL + "#reports"); await pg.wait_for_timeout(300)
                    await pg.click(f'[data-act="report"][data-v="{r}"]'); await pg.wait_for_timeout(500)
                    sw = await pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                    if sw > 0: bad.append(f"{scheme} {w}px report {r}: sideways scroll {sw}px")
                    await pg.screenshot(path=str(OUT / f"report-{r}-{w}-{scheme}.png"), full_page=(w < 500))
                await pg.goto(URL + "#overview"); await pg.wait_for_timeout(400)
                if await pg.locator(".ltr-card").count():
                    await pg.locator(".ltr-card").first.click(); await pg.wait_for_timeout(400)
                    await pg.screenshot(path=str(OUT / f"letter-{w}-{scheme}.png"))
                    await pg.click('[data-act="stClose"]'); await pg.wait_for_timeout(200)
                else: bad.append(f"{scheme} {w}px: no letter card on overview")
                for e in errs: bad.append(f"{scheme} {w}px console: {e}")
                await ctx.close()
        await b.close()
    print("\n".join(bad) if bad else "PASS: no console errors, no sideways scroll")
asyncio.run(main())
