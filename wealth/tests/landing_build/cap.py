import asyncio,json,re
from playwright.async_api import async_playwright
SETUP='''()=>{ S.meta.settings.icons="line"; S.meta.split={on:true,since:"2027-01-01",settle:[]};
 const trip=S.meta.cats.find(c=>c.name==="Vacation"); trip.name="Two weeks by the sea"; trip.target={type:"bydate",amount:250000,due:"2027-07"};
 S.meta.settings.floor=50000; window.__fix&&__fix(); invalidate(); render(); }'''
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    async def page(w,h,dsf):
      c=await b.new_context(viewport={"width":w,"height":h},device_scale_factor=dsf,locale="en-GB",timezone_id="Europe/Rome",color_scheme="light",service_workers="block")
      pg=await c.new_page(); await pg.clock.install(time="2027-01-12T08:10:00+01:00")
      await pg.route("**/*google*",lambda r:r.abort())
      await pg.goto("http://localhost:8765/index.html?demo&embed#overview"); await pg.clock.run_for(900); await pg.evaluate(SETUP); await pg.clock.run_for(1500); return pg
    pg=await page(390,844,3)
    await pg.evaluate("()=>[...document.querySelectorAll('#pxnav *')].filter(e=>e.children.length===0&&e.textContent.trim()==='Preview').forEach(e=>e.style.visibility='hidden')"); await pg.evaluate("()=>{ PY.list=[]; tidyList().forEach(x=>{x.t.dupOk=x.t.refundOk=1}); invalidate(); render(); const k=document.querySelector('#bdBtn'); k.hidden=true; k.closest('nav,header')?.classList.remove('bd-on'); document.documentElement.classList.remove('bd-on'); document.body.classList.remove('bd-on'); }"); await pg.clock.run_for(900); await pg.screenshot(path="/home/claude/lp2/out/overview.png")
    await pg.screenshot(path="/home/claude/lp2/out/full.png",full_page=True)
    F=await pg.evaluate('''()=>({r9:r9Card(),life:lifeCard(),feed:feedCard(),goals:goalsCard(),todo:todoCard()})''')
    await pg.evaluate('''()=>{ stageAct(["ppOpen"]) }'''); await pg.clock.run_for(1500)
    F["pay"]=await pg.evaluate('''()=>document.querySelector(".sheet").innerHTML'''); await pg.screenshot(path="/home/claude/lp2/out/pay.png")
    await pg.evaluate('''()=>{ stageAct(null); goalSheet(S.meta.cats.find(c=>c.name==="Two weeks by the sea").id) }'''); await pg.clock.run_for(1500)
    F["goal"]=await pg.evaluate('''()=>document.querySelector(".sheet").innerHTML'''); await pg.screenshot(path="/home/claude/lp2/out/goal.png")
    await pg.evaluate('''()=>{ closeSheet(); location.hash="budget" }'''); await pg.clock.run_for(1500); await pg.screenshot(path="/home/claude/lp2/out/budget.png")
    json.dump(F,open("/home/claude/lp2/out/frag.json","w"),indent=1,ensure_ascii=False)
    await b.close()
asyncio.run(main())
