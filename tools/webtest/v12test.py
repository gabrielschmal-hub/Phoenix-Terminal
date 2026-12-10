import asyncio,sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"]); errs=[]
        pg=await b.new_page(viewport={"width":1180,"height":820}); pg.on("pageerror",lambda e: errs.append(str(e))); pg.on("console",lambda m: errs.append("c:"+m.text) if m.type=="error" else None)
        await pg.add_init_script(path="/tmp/mock.js"); await pg.add_init_script(path="/tmp/mock12.js"); await pg.add_init_script("localStorage.clear();localStorage.setItem('pxt_theme','light')")
        await pg.goto("file:///home/claude/phoenix-terminal/index.html#stock-meta"); await pg.wait_for_timeout(5000)
        await pg.evaluate("(()=>{const S=PXT.S; return setAna(true)})()"); await pg.wait_for_timeout(800)
        await pg.screenshot(path="/tmp/v12_chart.png")
        await pg.click(".optchip >> nth=0"); await pg.wait_for_timeout(3500)
        await pg.screenshot(path="/tmp/v12_lad.png",full_page=True)
        legs1=await pg.evaluate("(()=>{const S=PXT.S; return JSON.stringify(S.legs.map(l=>l.type+l.K+':'+l.qty))+' '+S.expDate})()")
        await pg.click("[data-lad=qup]"); await pg.wait_for_timeout(200)
        await pg.click("[data-lad=enext]"); await pg.wait_for_timeout(3000)
        legs2=await pg.evaluate("(()=>{const S=PXT.S; return JSON.stringify(S.legs.map(l=>l.type+l.K+':'+l.qty))+' '+S.expDate+' note:'+S.chainNote})()")
        await pg.click("[data-lad=eprev]"); await pg.wait_for_timeout(3000)
        legs3=await pg.evaluate("(()=>{const S=PXT.S; return JSON.stringify(S.legs.map(l=>l.type+l.K+':'+l.qty))+' '+S.expDate})()")
        print("legs",legs1,"|",legs2,"|",legs3)
        # pan by drag on plot background
        bb=await pg.locator("#ladPlot").bounding_box(); y=bb["y"]+bb["height"]/2
        await pg.mouse.move(bb["x"]+60,y); await pg.mouse.down(); await pg.mouse.move(bb["x"]+360,y,steps=10); await pg.mouse.up(); await pg.wait_for_timeout(400)
        print("off",await pg.evaluate("(()=>{const S=PXT.S; return S.lad.off})()"))
        await pg.screenshot(path="/tmp/v12_lad2.png",full_page=True)
        await pg.click("[data-lad=adv]"); await pg.wait_for_timeout(300); await pg.screenshot(path="/tmp/v12_lad3.png",full_page=True)
        # MME follows symbol
        await pg.click("#tabSeg [data-t=mme]"); await pg.wait_for_timeout(1500)
        await pg.click("#wl button[data-s=NVDA]"); await pg.wait_for_timeout(2500)
        print("mme head",await pg.evaluate("(()=>{const S=PXT.S; return (document.getElementById('mmeTab').querySelector('.gh .tk')||document.getElementById('mmeTab').querySelector('.panel b')||{}).textContent})()"), "sym",await pg.evaluate("(()=>{const S=PXT.S; return S.sym})()"))
        await pg.screenshot(path="/tmp/v12_mme.png")
        await pg.click("#tabSeg [data-t=research]"); await pg.wait_for_timeout(800)
        await pg.click("#wl button[data-s=AAPL]"); await pg.wait_for_timeout(1500)
        print("research one-btn",await pg.evaluate("(()=>{const S=PXT.S; return (document.getElementById('rsTab').querySelector('[data-rs=one]')||{}).textContent})()"))
        await pg.click("#tabSeg [data-t=markets]"); await pg.wait_for_timeout(4000)
        await pg.screenshot(path="/tmp/v12_mc.png",full_page=True)
        await pg.click("#tabSeg [data-t=portfolio]"); await pg.wait_for_timeout(2500)
        await pg.screenshot(path="/tmp/v12_pf.png")
        ph=await b.new_page(viewport={"width":390,"height":844}); ph.on("pageerror",lambda e: errs.append("phone:"+str(e)))
        await ph.add_init_script(path="/tmp/mock.js"); await ph.add_init_script(path="/tmp/mock12.js"); await ph.goto("file:///home/claude/phoenix-terminal/index.html#mission"); await ph.wait_for_timeout(5000)
        await ph.screenshot(path="/tmp/v12_phone_mc.png",full_page=True)
        await ph.goto("file:///home/claude/phoenix-terminal/index.html#stock-meta"); await ph.wait_for_timeout(4000)
        await ph.click(".optchip >> nth=0"); await ph.wait_for_timeout(3500); await ph.screenshot(path="/tmp/v12_phone_lad.png",full_page=True)
        print("errors",errs); await b.close()
asyncio.run(main())
