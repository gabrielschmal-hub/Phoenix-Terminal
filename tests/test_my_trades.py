"""The trades people save themselves (2 Jan 2027): px_my_trade writes only the row of the person who is signed in. Runs the migration on a
throw-away Postgres; skipped where there is none. Run: python -m pytest tests/test_my_trades.py -q"""
import glob, json, os, shutil, subprocess, tempfile
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BIN = (sorted(glob.glob("/usr/lib/postgresql/*/bin")) or [os.path.dirname(shutil.which("pg_ctl") or "")])[-1]
PRE = """create role anon; create role authenticated;
create table allowed_users (email text, profile text); insert into allowed_users values ('g@x.it','G'),('a@x.it','A'),('z@x.it','Z');
create table trade_book (id text primary key, account text, status text, ticker text, ord integer not null default 0, body jsonb not null, updated_at timestamptz not null default now(), updated_by text, deleted boolean not null default false);
alter table trade_book enable row level security;
insert into trade_book (id,account,status,ticker,ord,body) values ('tr_1','gabriel','open','GOOG',25,'{"managed":true,"entry":325.86,"account_size":2000}');
create function px_jwt_email() returns text language sql stable as $$ select nullif(current_setting('t.me', true), '') $$;
create function px_is_allowed() returns boolean language sql stable security definer as $$ select exists (select 1 from public.allowed_users a where a.email = px_jwt_email()) $$;
create function px_require_allowed() returns void language plpgsql stable security definer as $$ begin if not public.px_is_allowed() then raise exception 'sign in required' using errcode = '42501'; end if; end $$;"""


@pytest.fixture(scope="module")
def sql():
    if not BIN or not os.path.exists(os.path.join(BIN, "initdb")):
        pytest.skip("no Postgres here")
    d = tempfile.mkdtemp(prefix="pgt"); who = []
    if os.geteuid() == 0:
        shutil.chown(d, "postgres"); who = ["runuser", "-u", "postgres", "--"]
    run = lambda *a, **k: subprocess.run([*who, *a], capture_output=True, text=True, cwd=d, **k)
    assert run(f"{BIN}/initdb", "-D", f"{d}/db", "-U", "postgres", "-A", "trust").returncode == 0
    r = run(f"{BIN}/pg_ctl", "-D", f"{d}/db", "-w", "-l", f"{d}/log", "-o", f"-k {d} -c listen_addresses=''", "start"); assert r.returncode == 0, r.stderr

    def q(text, me=None, role=None):
        head = (f"set t.me = '{me}'; " if me else "") + (f"set role {role}; " if role else "")
        r = run("psql", "-h", d, "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", input=head + text)
        return r.stdout.strip() if r.returncode == 0 else "ERR " + r.stderr.strip().split("\n")[0].split("ERROR:")[-1].strip()
    mig = open(os.path.join(ROOT, "supabase/migrations/20270102000100_my_trades.sql")).read()
    assert not q(PRE).startswith("ERR"); assert not q(mig).startswith("ERR"); assert not q(mig).startswith("ERR")      # safe to run twice
    yield q
    run(f"{BIN}/pg_ctl", "-D", f"{d}/db", "-m", "immediate", "stop"); shutil.rmtree(d, ignore_errors=True)


def call(q, me, **p):
    out = q("select px_my_trade('%s'::jsonb)" % json.dumps(p).replace("'", "''"), me, "authenticated")
    return out if out.startswith("ERR") else json.loads(out)


BUY = dict(act="buy", key="mme:412", ticker="AVGO", entry="387.10", stop="376.07", qty="1.8", sig="376.07", note="MME, signal at 19:05")


def test_profile_decides_the_account(sql):
    assert sql("select px_my_account()", "g@x.it", "authenticated") == "gabriel" and sql("select px_my_account()", "a@x.it", "authenticated") == "aldemar"
    g = call(sql, "g@x.it", **BUY); a = call(sql, "a@x.it", **BUY)
    assert (g["account"], a["account"]) == ("gabriel", "aldemar") and g["id"] != a["id"]
    b = g["body"]; assert (b["entry"], b["current_stop"], b["initial_stop"], b["qty"], b["account_size"], b["status"], b["setup"]) == (387.10, 376.07, 376.07, 1.8, 2000, "open", "MME")
    # naming another account in the request changes nothing
    c = call(sql, "a@x.it", **{**BUY, "key": "wsp:7", "account": "gabriel"}); assert c["account"] == "aldemar"


def test_strangers_and_visitors_cannot_write(sql):
    assert "sign in required" in call(sql, "x@y.it", **BUY) and "no portfolio" in call(sql, "z@x.it", **BUY) and "sign in required" in call(sql, "", **BUY)
    assert "permission denied" in sql("select px_my_trade('{}')", "g@x.it", "anon")
    assert "permission denied" in sql("update trade_book set body = '{}'", "g@x.it", "authenticated")


def test_edit_sell_and_undo(sql):
    e = call(sql, "g@x.it", act="edit", key="mme:412", entry="386.95")["body"]; assert e["entry"] == 386.95 and e["current_stop"] == 376.07
    f = call(sql, "g@x.it", act="edit", key="mme:412", stop="375", fix="true")["body"]; assert (f["initial_stop"], f["current_stop"], len(f["stop_history"])) == (375, 375, 1)
    m = call(sql, "g@x.it", act="edit", key="mme:412", stop="384.5", sig="384.5")["body"]; assert (m["initial_stop"], m["current_stop"], m["signal_stop"], len(m["stop_history"])) == (375, 384.5, 384.5, 2)
    s = call(sql, "g@x.it", act="sell", key="mme:412", exit="392.4", reason="Stop"); assert s["status"] == "closed" and s["body"]["exit_price"] == 392.4 and s["body"]["exit_date"]
    assert call(sql, "g@x.it", act="sell", key="mme:412", exit="392.6")["body"]["exit_price"] == 392.6
    assert "already sold" in call(sql, "g@x.it", act="edit", key="mme:412", entry="1") and "already in your portfolio" in call(sql, "g@x.it", **BUY)
    assert call(sql, "g@x.it", act="reopen", key="mme:412")["body"]["exit_price"] is None
    assert sql("select status || ' ' || (body->>'entry') from trade_book where id = 'sig_aldemar_mme_412'") == "open 387.10"      # Aldemar's own trade did not move
    assert call(sql, "g@x.it", act="undo", key="mme:412")["deleted"] is True
    assert "not in your portfolio" in call(sql, "g@x.it", act="sell", key="mme:412", exit="5")
    assert call(sql, "g@x.it", **BUY)["deleted"] is False                                                                     # bought after all
    assert sql("select body->>'entry' from trade_book where id = 'tr_1'") == "325.86"


def test_bad_input(sql):
    bad = lambda **k: call(sql, "g@x.it", **{**BUY, "key": "s5:9", **k})
    assert "under the entry" in bad(stop="390") and "not a number" in bad(entry="38,7") and "can't be" in bad(qty="0") and "are needed" in bad(stop="") and "unknown ticker" in bad(ticker="A; drop")
    assert "unknown trade" in bad(key="tr_1") and "unknown trade" in bad(key="mme:1' or 1=1") and "unknown action" in call(sql, "g@x.it", act="send", key="mme:412")
    assert sql("select count(*) from trade_book where id like '%s5_9'") == "0"
