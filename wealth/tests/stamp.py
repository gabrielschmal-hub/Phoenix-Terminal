# Puts a fingerprint of each script into its address in index.html, so a device that keeps the app's files can tell one version from another.
# Run before every publish: python3 tests/stamp.py   (tests/offline.py fails if it was forgotten)
import hashlib, re, pathlib, sys
W = pathlib.Path(__file__).resolve().parent.parent / "web"; p = W / "index.html"; s = p.read_text()
def f(m): return f'<script src="{m[1]}?v={hashlib.sha256((W / m[1]).read_bytes()).hexdigest()[:8]}"></script>'
t, n = re.subn(r'<script src="([\w-]+\.js)\?v=[0-9a-f]{8}"></script>', f, s); assert n == 4, n
if "--check" in sys.argv: sys.exit(0 if s == t else "index.html has old fingerprints: run python3 tests/stamp.py")
p.write_text(t); print("ok" if s == t else "updated")
