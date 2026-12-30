"""The daily sector job: State Street's workbook, the closes returns are measured from, missing files and refusals, and what the page asks for."""
import pathlib, re, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
FN = (ROOT / "supabase/functions/sectors/index.ts").read_text()
SQL = (ROOT / "supabase/migrations/20261229000200_sectors.sql").read_text()
HTML = (ROOT / "web/index.html").read_text(encoding="utf-8")


def test_the_job():
    node = shutil.which("node")
    if not node or subprocess.run([node, "-e", 'process.exit(require("module").stripTypeScriptTypes?0:1)']).returncode:
        pytest.skip("this node cannot read TypeScript")
    r = subprocess.run([node, "--experimental-strip-types", str(ROOT / "tests/sectors_lab.mjs")], capture_output=True, text=True, timeout=120)
    assert r.returncode == 0 and "all good" in r.stdout, r.stdout[-2000:] + r.stderr[-800:]


def test_scheduler_only_and_nothing_can_trade():
    assert 'if (role !== "service_role") return json({ error: "not allowed" }, 403)' in FN
    assert "revoke all on public.sector_etfs from anon, authenticated" in SQL and "enable row level security" in SQL
    assert "revoke execute on function public.px_sectors_tick() from public, anon, authenticated" in SQL
    assert not re.search(r"order_ticket|orders|broker", FN, re.I)


def test_all_eleven_sectors_on_the_page_and_never_more_than_80_tickers_a_call():
    funds = set(re.search(r"const FUNDS = \[(.*?)\]", FN).group(1).replace('"', "").replace(" ", "").split(","))
    names = set(re.findall(r"(XL[A-Z]{1,2}):", re.search(r"const SXN=\{(.*?)\}", HTML).group(1)))
    assert funds == names and len(funds) == 11
    assert 'i+=80) for(const r of await PXCore.get("quotes",T.slice(i,i+80)' in HTML


def test_the_briefs_and_the_periods():
    assert HTML.count('class="sxbr"') >= 3                          # daily card, weekly card, the uploaded wire and weekly
    assert re.findall(r'\["(\w+)","([^"]+)"\]', re.search(r"SXP=\[(.*?)\]\]", HTML).group(0)) == [("d1", "Today"), ("w1", "1W"), ("m1", "1M"), ("m3", "3M"), ("m6", "6M"), ("y", "YTD"), ("y1", "12M")]
    for w in ("LEADING", "GROWING", "BASE", "DOWNHILL"):
        assert f'"{w}"' in HTML or f"{w}:" in HTML


def test_the_card_stays_simple():
    """Gabriel, 29 Dec 2026: "simplify a bit ... the risk becomes too much info"."""
    card = HTML[HTML.index("function sxChartHtml(){"):HTML.index("function etfCardHtml(){")]
    assert "[...R.slice(0,2),...R.slice(-2)]" in HTML                # two best and two weakest, until sectors are picked
    assert "S.sx.all||ends.includes(r.t)||pick.includes(r.t)" in card
    assert "sxTag(" not in card                                     # trends live in the deep dive and the briefs
    assert "T.slice(0,5)" in HTML and "data-sxten" in HTML           # five holdings, ten on request


def test_the_weekly_log_is_kept_and_the_reasons_are_the_briefs_own():
    """Gabriel, 29 Dec 2026: "make sure we keep track week after week on how the sectors are performing"."""
    assert "delete from public.sector_weeks" not in SQL and "delete from public.sector_notes" not in SQL        # never pruned
    for t in ("sector_weeks", "sector_notes"):
        assert f"alter table public.{t} enable row level security; revoke all on public.{t} from anon, authenticated" in SQL
    seed = (ROOT / "supabase/migrations/20261229000300_sector_notes_seed.sql").read_text()
    assert "on conflict do nothing" in seed and not re.search(r"\b(book|MME|managed|holding|stop)\b", "\n".join(x for x in seed.splitlines() if x.startswith("  (")), re.I)
    assert "data-sxweeks" in HTML and "function weekSheet(){" in HTML and "Reasons are sentences from your briefs." in HTML


def test_the_card_has_tabs_and_connects_what_terminal_knows():
    """Gabriel, 30 Dec 2026: "another tab in the sector part not underneath it" and "we need things more connected"."""
    card = HTML[HTML.index("function etfCardHtml(){"):HTML.index("function sxPaint(){")]
    for t in ('"all","Overview"', '"chart","Chart"', '"money","Money"', '"weeks","Weeks"'):
        assert t in card
    chain = HTML[HTML.index("function sxChain(k){"):HTML.index("function sxChain(k){") + 2600]
    for t in ('"Market"', '"Macro"', '"Trend"', '"ETF money"', '"Smart money"', '"Stocks"'):
        assert t in chain
    fits = HTML[HTML.index("function sxFits(){"):HTML.index("const sxFitTxt")]
    assert "setups" in fits and 'x.blocked==="R07"' in fits           # only what the two rule sets themselves say, no rule of our own
    assert "it isn't a buy signal" in HTML
    assert "delete from public.sector_flows" not in SQL and "alter table public.sector_flows enable row level security; revoke all on public.sector_flows from anon, authenticated" in SQL
