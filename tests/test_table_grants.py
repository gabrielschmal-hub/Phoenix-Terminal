"""New tables give service_role no access by themselves (28 Dec 2026: 169 option chains read, none saved). Every table created with its
rights revoked and used by an edge function needs a grant in the migrations. Run: python -m pytest tests/test_table_grants.py -q"""
import glob, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_tables_used_by_functions_are_granted():
    sql = "\n".join(open(f, encoding="utf-8").read() for f in sorted(glob.glob(os.path.join(ROOT, "supabase", "migrations", "*.sql"))))
    ts = "\n".join(open(f, encoding="utf-8").read() for f in glob.glob(os.path.join(ROOT, "supabase", "functions", "*", "*.ts")))
    used = {}
    for t, op in re.findall(r"\.from\(\"(\w+)\"\)\s*\.(select|insert|update|upsert|delete)\(", ts):
        used.setdefault(t, set()).update({"upsert": {"insert", "update"}}.get(op, {op}))
    revoked = {t for t in used if re.search(rf"revoke all on public\.{t} from anon", sql)}
    assert "option_close" in revoked
    for t in revoked:
        got = {w.strip() for g in re.findall(rf"grant ([a-z, ]+) on (?:table )?public\.{t} to service_role", sql) for w in g.split(",")}
        assert "all" in got or used[t] <= got, f"{t}: functions use {sorted(used[t])}, service_role has {sorted(got)}"
