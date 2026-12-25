# The two pictures shown when a Phoenix link is shared: web/landing/share.jpg (main link) and share-trip.jpg (trip invitations).
import re, asyncio
from PIL import Image
from playwright.async_api import async_playwright
W="/home/claude/phoenix-terminal/wealth/web/"; s=open(W+"index.html").read(); svg=re.search(r'class="pxbrand".*?<svg[^>]*>(.*?)</svg>',s,re.S).group(1); print(Image.open(W+"landing/hike.webp").size)
import os; os.makedirs("/tmp/share",exist_ok=True); base='<!doctype html><meta charset=utf-8><style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;position:relative;font-family:"Inter Display",Inter;color:#fff}\nimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.t{position:absolute;left:64px;top:54px;right:64px}.b{display:flex;align-items:center;gap:14px;font:600 34px/1 "Inter Display"}.b svg{width:50px;height:auto;fill:currentColor}h1{font:600 92px/1 "Inter Display";letter-spacing:-.045em;margin-top:34px;max-width:900px}p{font:500 34px/1.3 Inter;margin-top:20px}</style>\n'
def pg(n,img,h,p,css): open(f"/tmp/share/{n}.html","w").write(base+f'<style>{css}</style><img src="file://{W}landing/{img}"><div class="t"><div class="b"><svg viewBox="0 0 89 69">{svg}</svg>Phoenix</div><h1>{h}</h1><p>{p}</p></div>')
pg("home","hike.webp","Know you’re fine until payday.","","body{color:#1D1D1F;background:#a3bff4}img{height:auto;top:auto;bottom:-52px;-webkit-mask:linear-gradient(#0000,#000 90px)}h1{font-size:80px;max-width:none;white-space:nowrap;margin-top:26px}.t{top:44px}")
pg("trip","rome.webp","You’re<br>invited<br>to a trip.","Add what you paid.<br>No account needed.",".t{left:806px;right:0;top:62px}h1{font-size:88px}p{font-size:31px;margin-top:24px}img{object-position:50% 40%}.t:before{content:'';position:fixed;inset:0 0 0 640px;background:linear-gradient(90deg,#0b3a5200,#0b3a5299 35%);z-index:-1}.t{z-index:1}")
async def m():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"]); g=await b.new_page(viewport={"width":1200,"height":630})
        for n,o in (("home","share"),("trip","share-trip")): await g.goto(f"file:///tmp/share/{n}.html"); await g.wait_for_timeout(500); await g.screenshot(path=W+f"landing/{o}.jpg",type="jpeg",quality=86)
        await b.close()
asyncio.run(m())
