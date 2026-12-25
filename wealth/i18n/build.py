"""Makes the app in Italian and Brazilian Portuguese.   python3 i18n/build.py [--check]
The English files in web/ are the only source. words.json has one entry per text: "it", "pt", and "near" where one English word needs another
translation next to certain code. {0} is a value, {0?one|many} chooses by the condition of value 0, {il:0} joins an Italian article to it.
keep.json lists what stays as it is. Run it after every change to a script; it says which texts are new and which are no longer used, and then
stamps index.html."""
import json, pathlib, re, subprocess, sys, tempfile
H = pathlib.Path(__file__).parent; W = H.parent / "web"; LB = H.parent / "tests/landing_build"; check = "--check" in sys.argv; bad = 0
words = json.loads((H / "words.json").read_text()); keep = json.loads((H / "keep.json").read_text())
curl = lambda s: re.sub(r"(?<=[A-Za-zÀ-ÿ])'", "’", s)                                   # l’app, un po’
for lang in ("it", "pt"):
    d = {k: None for k in keep}
    for w in words: d[w["en"]] = {"t": curl(w[lang]), "near": [[n[0], curl(n[1 if lang == "it" else 2])] for n in w["near"]]} if w.get("near") else curl(w[lang])
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t); (t / "d.json").write_text(json.dumps(d))
        r = subprocess.run(["node", "--expose-internals", str(H / "tool.js"), "make", str(W), str(t / "d.json"), str(t / "out")], capture_output=True, text=True)
        if r.stderr: sys.exit(r.stderr)
        if r.stdout: bad = 1; print(f"--- {lang} ---\n{r.stdout}")
        for f in (t / "out").iterdir():
            s = f.read_text().replace('placeholder="0.00"', 'placeholder="0,00"').replace('placeholder="2,500"', 'placeholder="2.500"')
            if f.name == "landing.js": s = s.replace("landing/app.webp", f"landing/app-{lang}.webp").replace("{}/*FRAGMENTS*/", (LB / f"fragments.{lang}.json").read_text())
            o = W / lang / f.name
            if not o.exists() or o.read_text() != s:
                if check: bad = 1; print(f"{lang}/{f.name} is out of date")
                else: o.parent.mkdir(exist_ok=True); o.write_text(s)
# the website pages (site/build.py writes the English ones) and the page a trip link opens
import tempfile as _t
from PIL import Image
for lang in ("it", "pt"):
    with _t.TemporaryDirectory() as t:
        t = pathlib.Path(t); (t / "d.json").write_text(json.dumps({w["en"]: curl(w[lang]) for w in json.loads((H / "pages.json").read_text())}))
        r = subprocess.run(["node", "--expose-internals", str(H / "tool.js"), "makepages", str(W), str(t / "d.json"), str(t / "out")], capture_output=True, text=True)
        if r.stderr: sys.exit(r.stderr)
        if r.stdout: bad = 1; print(f"--- pages, {lang} ---\n{r.stdout}")
        for f in (t / "out").iterdir():
            s = f.read_text().replace('<html lang="en"', '<html lang="%s"' % ("pt-BR" if lang == "pt" else lang)).replace('location.replace("./"', 'location.replace("/"')
            s = re.sub(r'href="/(what-you-get|trips|pricing|your-data|about)"(?! lang)', rf'href="/{lang}/\1"', s); s = re.sub(r'href="/(#[\w=-]*)?"', lambda m: f'href="/?lang={lang}{m[1] or ""}"', s).replace("/?demo#", f"/?demo&lang={lang}#")
            s = re.sub(r'(src|srcset|href)="(landing/|favicon|apple-touch|site\.css)', r'\1="/\2', s); s = re.sub(r'/landing/((?:ui|trip)-[\w]+)\.webp', rf'/landing/\1-{lang}.webp', s)
            s = re.sub(r'src="(/landing/(?:ui|trip)-[\w-]+\.webp)" width="\d+" height="\d+"', lambda m: 'src="%s" width="%d" height="%d"' % (m[1], *Image.open(str(W) + m[1]).size), s)
            s = re.sub(r'(property="og:url" content="https://[^/"]+)/', rf'\1/{lang}/', s)
            if lang == "pt": s = s.replace("€0.00", "R$ 0,00").replace("<span>0.00</span>", "<span>0,00</span>")
            else: s = s.replace("€0.00", "0,00 €").replace("<span>0.00</span>", "<span>0,00</span>")
            o = W / lang / f.name
            if not o.exists() or o.read_text() != s:
                if check: bad = 1; print(f"{lang}/{f.name} is out of date")
                else: o.write_text(s)
subprocess.run([sys.executable, str(H.parent / "tests/stamp.py")] + (["--check"] if check else []), check=not check)
sys.exit(bad)
