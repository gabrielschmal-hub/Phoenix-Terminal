import re,shutil,pathlib,hashlib,json
W=pathlib.Path('/home/claude/phoenix-terminal/wealth/web'); O=pathlib.Path('/home/claude/site/preview'); LIVE='https://phoenix-wealth-beryl.vercel.app/?demo#overview'; shutil.rmtree(O,ignore_errors=True); O.mkdir(parents=True)
PG=['what-you-get','trips','pricing','your-data','about']
def links(s):
    s=s.replace('href="/?demo#overview"',f'href="{LIVE}" target="_blank" rel="noopener"')
    for p in PG: s=s.replace(f'href="/{p}"',f'href="{p}.html"')
    return re.sub(r'href="/(#[a-z]*)?"',lambda m:f'href="index.html{m[1] or ""}"',s)
for p in PG:
    s=links((W/f'{p}.html').read_text()); d=re.search(r'name="description" content="([^"]+)"',s)[1]; (O/f'{p}.html').write_text(s.replace('</title>\n',f'</title>\n<meta name="claude:search" content="Preview of the Phoenix website. {d}">\n',1))
s=(W/'index.html').read_text(); assert s.count('<title>Phoenix</title>')==1
s=s.replace('<title>Phoenix</title>','<title>Phoenix website</title>\n<meta name="claude:search" content="Preview of the Phoenix website, a budget app in beta: a sign-in screen over an orange dune, three short films, and pages on what you get, trips with friends, pricing, your data and about. Signing in and joining are switched off here.">',1)
note='''<script>/* preview only: the form is there to look at, nothing can be typed or sent */
(()=>{const off=()=>document.querySelectorAll(".au .panel").forEach(p=>{if(p.dataset.off)return;p.dataset.off=1;p.querySelectorAll("input,button").forEach(e=>{e.disabled=true;e.style.opacity=1});p.insertAdjacentHTML("beforeend",'<p class="muted small" style="margin:10px 0 0;text-align:center">Switched off in this preview</p>')});new MutationObserver(off).observe(document.documentElement,{childList:true,subtree:true});off();
addEventListener("submit",e=>{const f=e.target;if(f.closest("#lp")){e.preventDefault();e.stopImmediatePropagation();f.querySelector(".lp-m").textContent="This is a preview, so nothing is sent."}},true)})()</script>\n</body>'''
i=s.rindex('</body>'); (O/'index.html').write_text(s[:i]+note+s[i+7:])
l=(W/'landing.js').read_text(); a='["what-you-get", "What you get"], ["trips", "Trips"], ["pricing", "Pricing"], ["your-data", "Your data"], ["about", "About"]'; assert a in l
l=l.replace(a,re.sub(r'\["([a-z-]+)"',r'["\1.html"',a)); l=re.sub(r'"(what-you-get|trips|pricing)", "See',r'"\1.html", "See',l); assert l.count('location.href = "./?demo#overview"')==1; (O/'landing.js').write_text(l.replace('location.href = "./?demo#overview"',f'window.open("{LIVE}", "_blank", "noopener")'))
for f in ['account.js','trips.js','pay.js','film.js','site.js','site.css']: shutil.copy(W/f,O/f)
(O/'film').mkdir(); [shutil.copy(f,O/'film') for f in W.glob('film/*')]
print([str(p.relative_to(O)) for p in sorted(O.rglob('*')) if p.is_file()])
