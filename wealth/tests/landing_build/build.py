# Puts the pieces of the app into the home page. python3 build.py outdir-en outdir-it outdir-pt  (each filled by cap.py)
import json,re,sys,pathlib
H=pathlib.Path(__file__).parent; W=H.parent.parent/'web'
def clean(h):
    h=re.sub(r'\s(data-[a-z0-9]+|tabindex|aria-live|aria-pressed(?!="))="[^"]*"','',h); h=re.sub(r'\s(id)="(?!r9[ab])[^"]*"','',h)
    h=re.sub(r'<g class="r9-cur".*?</g>','',h,flags=re.S); h=re.sub(' — (salary|stipendio|salário)','',h)
    h=re.sub(r'(\d+\.\d)\d{3,}',r'\1',h); return re.sub(r'\s*\n\s*','',h)
def frag(d):
    F=json.load(open(pathlib.Path(d)/'frag.json'))
    r9=re.sub(r'<button class="btn ghost sm".*?</button>','',F['r9']); pay=re.sub(r'<div class="seg".*?</div>','',F['pay'],flags=re.S)
    return {k:clean(v).replace('<h2','<h3').replace('</h2>','</h3>') for k,v in {'pay':pay,'r9':r9}.items()}
for d,l in zip(sys.argv[1:],['en','it','pt']):
    U=json.dumps(frag(d),ensure_ascii=False,indent=0)
    if l!='en': (H/f'fragments.{l}.json').write_text(U); continue
    s=(H/'landing.src.js').read_text().replace('/*FRAGMENTS*/',U); s=re.sub(r"(?<=[A-Za-z])'(?=(?:re|s|t|ll|ve|d)\b)",'’',s); (W/'landing.js').write_text(s); print(len(s))
