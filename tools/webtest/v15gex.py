import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"]); errs=[]
        pg=await b.new_page(viewport={"width":1280,"height":820}); pg.on("pageerror",lambda e: errs.append(str(e)))
        await pg.add_init_script(path="/tmp/mock.js"); await pg.add_init_script(path="/tmp/mock12.js"); await pg.add_init_script("localStorage.clear();localStorage.setItem('pxt_theme','dark')")
        await pg.goto("file:///home/claude/phoenix-terminal/index.html#stock-meta"); await pg.wait_for_timeout(7000)
        print("auto:", await pg.evaluate("JSON.stringify(Object.entries(PXT.S.gex.data).map(([k,v])=>[k,v.loading,v.rows&&v.rows.length,v.label,v.err]))"))
        await pg.screenshot(path="/tmp/v15_phx.png")
        await pg.select_option("#gexSel","phx"); await pg.wait_for_timeout(3000)
        print("d7:", await pg.evaluate("JSON.stringify(Object.entries(PXT.S.gex.data).map(([k,v])=>[k,v.loading,v.rows&&v.rows.length,v.label,v.err,v.total&&v.total.toFixed(1),v.flip]))"))
        await pg.screenshot(path="/tmp/v15_d7.png")
        await pg.click("#gexMode"); await pg.wait_for_timeout(500); await pg.screenshot(path="/tmp/v15_gross.png")
        ph=await b.new_page(viewport={"width":390,"height":844}); ph.on("pageerror",lambda e: errs.append("ph:"+str(e)))
        await ph.add_init_script(path="/tmp/mock.js"); await ph.add_init_script(path="/tmp/mock12.js"); await ph.goto("file:///home/claude/phoenix-terminal/index.html#stock-meta"); await ph.wait_for_timeout(7000); await ph.screenshot(path="/tmp/v15_phone.png")
        print("errors",errs); await b.close()
asyncio.run(main())
