"""The chart's price store: first opening, a year of evenings, a share split (on time and reported late), dragging back, refusals."""
import pathlib, re, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
FN = (ROOT / "supabase/functions/history/index.ts").read_text()
SQL = (ROOT / "supabase/migrations/20261229000100_bars.sql").read_text()


@pytest.mark.parametrize("late", ["0", "1.95"])
def test_a_year_of_evenings(late):
    node = shutil.which("node")
    if not node or subprocess.run([node, "-e", 'process.exit(require("module").stripTypeScriptTypes?0:1)']).returncode:
        pytest.skip("this node cannot read TypeScript")
    r = subprocess.run([node, str(ROOT / "tests/history.test.mjs"), late], capture_output=True, text=True, timeout=240)
    assert r.returncode == 0 and "all good" in r.stdout, r.stdout[-1500:] + r.stderr[-800:]


def test_only_allowed_people_and_the_scheduler():
    assert 'rpc("px_is_allowed")' in FN and 'if (!svc) return out({ error: "not allowed" }, 403)' in FN
    assert "revoke all on public.bars_state from anon, authenticated" in SQL and "'bars', 'bars', false" in SQL


def test_a_stored_month_is_never_replaced_unread():
    assert "could not be read, so it was not replaced" in FN


def test_google_is_goog_and_nothing_can_trade():
    assert not re.search(r"\bGOOGL\b", SQL) and not re.search(r"order|trade_api|alpaca", re.sub(r"order by|in order|nothing here can trade", "", SQL + FN, flags=re.I), re.I)
