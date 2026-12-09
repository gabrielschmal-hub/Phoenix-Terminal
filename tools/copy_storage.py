#!/usr/bin/env python3
"""
Copies Phoenix's private storage buckets (street, phoenix-archive) into the terminal's project, file by file.
Used once by .github/workflows/clone-phoenix-db.yaml. Phoenix is only read.

Env: OLD_SUPABASE_URL, OLD_SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
"""
import os, sys
from urllib.parse import quote
import requests

OLD, OKEY = os.environ["OLD_SUPABASE_URL"].rstrip("/"), os.environ["OLD_SUPABASE_SERVICE_ROLE_KEY"]
NEW, NKEY = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_ROLE_KEY"]
if "tinribrtctphlmfytgqo" in NEW:
    sys.exit("SUPABASE_URL is Phoenix's own project: stopping.")
H = lambda k: {"apikey": k, "Authorization": "Bearer " + k}

def buckets(url, key):
    r = requests.get(f"{url}/storage/v1/bucket", headers=H(key), timeout=30); r.raise_for_status(); return r.json()

def walk(url, key, bucket, prefix=""):
    """Every file path in a bucket (folders are listed recursively)."""
    out, offset = [], 0
    while True:
        r = requests.post(f"{url}/storage/v1/object/list/{bucket}", headers=H(key), timeout=60,
                          json={"prefix": prefix, "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}})
        r.raise_for_status(); items = r.json()
        for it in items:
            path = f"{prefix}{it['name']}"
            if it.get("id") is None:            # a folder
                out += walk(url, key, bucket, path + "/")
            else:
                out.append((path, (it.get("metadata") or {}).get("mimetype") or "application/octet-stream"))
        if len(items) < 1000: return out
        offset += 1000

old_b = {b["id"]: b for b in buckets(OLD, OKEY)}
new_b = {b["id"] for b in buckets(NEW, NKEY)}
total = 0
for bid, b in old_b.items():
    if bid not in new_b:
        r = requests.post(f"{NEW}/storage/v1/bucket", headers=H(NKEY), timeout=30,
                          json={"id": bid, "name": b.get("name", bid), "public": bool(b.get("public"))})
        r.raise_for_status(); print("created bucket", bid, "public" if b.get("public") else "private")
    files = walk(OLD, OKEY, bid); n = 0
    for path, mime in files:
        g = requests.get(f"{OLD}/storage/v1/object/{bid}/{quote(path)}", headers=H(OKEY), timeout=120)
        if g.status_code != 200:
            print("  skip", path, g.status_code); continue
        p = requests.post(f"{NEW}/storage/v1/object/{bid}/{quote(path)}", headers={**H(NKEY), "Content-Type": mime, "x-upsert": "true"},
                          data=g.content, timeout=120)
        if p.status_code >= 300:
            print("  failed", path, p.status_code, p.text[:120]); continue
        n += 1
    print(f"{bid}: {n} of {len(files)} files copied"); total += n
print("storage copy done:", total, "files")
