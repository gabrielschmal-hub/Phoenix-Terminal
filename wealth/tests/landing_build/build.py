import json,re
F=json.load(open('/home/claude/lp2/out/frag.json')); W='/home/claude/phoenix-terminal/wealth/web/'
def clean(h):
    h=re.sub(r'\s(data-[a-z0-9]+|tabindex|aria-live|aria-pressed(?!="))="[^"]*"','',h); h=re.sub(r'\s(id)="(?!r9[ab])[^"]*"','',h)
    h=re.sub(r'<g class="r9-cur".*?</g>','',h,flags=re.S); h=h.replace(' — salary','')
    h=re.sub(r'(\d+\.\d)\d{3,}',r'\1',h); return re.sub(r'\s*\n\s*','',h)
goal=re.search(r'<button class="go-c".*?</button>',F['goals'],re.S).group(0)
feed=re.search(r'<div class="list">.*',F['feed'],re.S).group(0)
r9=re.sub(r'<button class="btn ghost sm".*?</button>','',F['r9'])
pay=re.sub(r'<div class="seg".*?</div>','',F['pay'],flags=re.S)
U={'pay':pay,'r9':r9,'goal':goal,'feed':feed,'life':F['life']}
U={k:clean(v).replace('<h2','<h3').replace('</h2>','</h3>') for k,v in U.items()}
s=open('/home/claude/lp2/landing.src.js').read().replace('/*FRAGMENTS*/',json.dumps(U,ensure_ascii=False,indent=0))
s=re.sub(r"(?<=[A-Za-z])'(?=(?:re|s|t|ll|ve|d)\b)",'’',s)
open(W+'landing.js','w').write(s); print(len(s))
