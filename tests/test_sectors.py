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


def test_the_card_has_tabs_and_shows_where_money_moves():
    """Gabriel, 30 Dec 2026: "another tab in the sector part", then "lets leave the MME and WSP out of this section" and "improve any weaknesses"."""
    card = HTML[HTML.index("function etfCardHtml(){"):HTML.index("function sxPaint(){")]
    for t in ('"all","Overview"', '"chart","Chart"', '"money","Money"', '"weeks","Weeks"'):
        assert t in card
    part = HTML[HTML.index("/* ---- where money moves"):HTML.index("function sxChartHtml(){")]
    code = part[part.index("const sxUsd="):]
    for no in ("MME", "WSP", "wsp", "funnel", "idxGamma"):          # no trading rules in the sector part
        assert no not in code, no
    shift = part[part.index("function sxShift("):part.index("const sxUpd")]
    assert 'P>0&&M>0&&(sh==null||sh>=.5)?"in"' in shift and 'P<0&&M<0&&(sh==null||sh<=.5)?"out"' in shift      # only when price, money and stocks agree
    assert "It shows what happened, not what comes next." in part
    # "this can mislead us if its not correct" (30 Dec): one fund isn't a sector, no one-week money, and the page says up to which day the money is counted
    cash = code[code.index("function sxCash("):code.index("function sxShift(")]
    assert "rest=o&&f.a>o[2]?f[per]-o[1]:null" in cash and "M:big&&!alone?Math.sign(pc):0" in cash and "const SXT={m1:[1,.5],m3:[2,1]}" in code and 'const SXFP=[["m1","1M"' in code and 'return ["m1","m3"].filter(' in code
    # one date for all three: the price is the last close, like the stocks and the money (checked twice on 30 Dec: live prices moved sectors between groups during the day)
    assert 'const a=sxEnd(k,per), m=sxEnd("SPY",per)' in code and "sxOf(" not in code[code.index("function sxShift("):code.index("const sxPers=")] and "range: [0, 1500]" in (ROOT / "supabase/functions/sectors/flows.ts").read_text()
    assert ", up to ${sxDay(d)}" in part and "Stocks people buy directly aren't counted." in part
    chain = code[code.index("function sxChain("):]          # "show me without those two parts": no map, three rows on a sector's page
    assert "sxMap" not in HTML and [r for r in ("Price", "ETF money", "Why", "Stocks", "Big buyers") if f'["{r}"' in chain] == ["Price", "ETF money", "Why"]
    assert "delete from public.sector_flows" not in SQL and "alter table public.sector_flows enable row level security; revoke all on public.sector_flows from anon, authenticated" in SQL


def test_a_day_counts_only_after_its_close():
    """30 Dec 2026: a run at noon stored half a day as if it were over, and the evening run would have been skipped."""
    assert ".filter((c) => c.d < before)" in FN and '>= "16:15" ? "9999"' in FN
    assert "if not (extract(isodow from et) < 6 and et::time between time '09:25' and time '16:25') and exists" in SQL
