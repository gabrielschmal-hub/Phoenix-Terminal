#!/usr/bin/env python3
"""
WSP DATA EXPORT (17 Dec 2026)

Copies the WSP backtest data from Supabase storage (phoenix-archive/wsp/data/, Parquet with zstd) into gzip CSV
files, a format any Python can open without extra libraries, in a folder that the workflow pushes to the
`wsp-data` branch. Nothing on main changes; the branch carries a vercel.json that turns its deployments off.

  bars_<n>.csv.gz      ticker,date,open,high,low,close,close_raw,volume   (one file per Parquet part)
  shares.csv.gz        ticker,date,shares
  earnings.csv.gz      ticker,date
  manifest.json        the pull's own manifest, plus the CSV parts and their sizes
"""
import argparse, io, json, os

import pandas as pd


def read(name):
    import requests
    url = os.environ["SUPABASE_URL"].rstrip("/"); key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    r = requests.get(f"{url}/storage/v1/object/phoenix-archive/wsp/data/{name}", timeout=300,
                     headers={"apikey": key, "Authorization": f"Bearer {key}"})
    r.raise_for_status()
    return r.content


def export(out, reader=read, start=None):
    os.makedirs(out, exist_ok=True)
    man = json.loads(reader("manifest.json"))
    man["csv_parts"] = []
    for p in man["parts"]:
        df = pd.read_parquet(io.BytesIO(reader(p["file"])))
        if start:
            df = df[pd.to_datetime(df["date"]) >= pd.Timestamp(start)]
        fn = p["file"].replace(".parquet", ".csv.gz")
        df.to_csv(os.path.join(out, fn), index=False, float_format="%.4f", compression="gzip")
        man["csv_parts"].append({"file": fn, "rows": int(len(df)), "mb": round(os.path.getsize(os.path.join(out, fn)) / 1e6, 1)})
        print(f"[wsp-export] {fn}: {len(df)} rows, {man['csv_parts'][-1]['mb']} MB", flush=True)
    for name in ("shares", "earnings"):
        df = pd.read_parquet(io.BytesIO(reader(f"{name}.parquet")))
        df.to_csv(os.path.join(out, f"{name}.csv.gz"), index=False, compression="gzip")
    man["csv_from"] = start
    with open(os.path.join(out, "manifest.json"), "w") as f:
        json.dump(man, f, indent=1, default=str)
    with open(os.path.join(out, "vercel.json"), "w") as f:
        json.dump({"git": {"deploymentEnabled": False}}, f)
    return man


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="_work/wsp_csv")
    ap.add_argument("--start", default=None, help="keep bars from this date on (YYYY-MM-DD); default all")
    a = ap.parse_args()
    export(a.out, start=a.start)
