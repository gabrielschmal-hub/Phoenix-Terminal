"""The stock chart: earnings dates matched to quarters, and the view staying put on a price refresh."""
import json, pathlib, re, shutil, subprocess
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHART = (ROOT / "web/chart.js").read_text()
PAGE = (ROOT / "web/index.html").read_text()
FN = (ROOT / "supabase/functions/tk_extra/index.ts").read_text()
NODE = shutil.which("node")


def node(code):
    if not NODE:
        pytest.skip("node is not installed")
    r = subprocess.run([NODE, "--input-type=module", "-e", code], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout)


def pick(filings):
    """pickReports from the edge function, with its type notes removed."""
    i = FN.index("export function pickReports"); src = FN[i:FN.index("\n}\n", i) + 2]
    src = re.sub(r"^export function pickReports\(f: \{.*?\}\) \{", "function pickReports(f) {", src)
    src = src.replace("const k8: { d: string; at: string }[] = [], per: { end: string; filed: string }[] = [];", "const k8=[], per=[];").replace("const out: { d: string; at: string; end: string }[] = [];", "const out=[];")
    f = {k: [x[n] for x in filings] for n, k in enumerate(("form", "items", "filingDate", "reportDate", "acceptanceDateTime"))}
    return node("const plus=(d,n)=>new Date(Date.parse(d)+n*864e5).toISOString().slice(0,10);" + src + f"console.log(JSON.stringify(pickReports({json.dumps(f)})))")


def test_earnings_date_is_the_results_filing_of_that_quarter():
    # newest first, as the SEC lists them; the 2 July and 2 October filings are Tesla-style delivery numbers
    out = pick([("8-K", "2.02,9.01", "2026-10-21", "2026-10-21", "2026-10-21T20:05:00.000Z"),
                ("8-K", "2.02,9.01", "2026-10-02", "2026-10-02", "2026-10-02T13:05:00.000Z"),
                ("10-Q", "", "2026-07-23", "2026-06-30", "2026-07-23T21:00:00.000Z"),
                ("8-K", "2.02,9.01", "2026-07-22", "2026-07-22", "2026-07-22T20:06:00.000Z"),
                ("8-K", "2.02", "2026-07-02", "2026-07-02", "2026-07-02T13:00:00.000Z"),
                ("8-K", "5.02", "2026-06-10", "2026-06-10", "2026-06-10T13:00:00.000Z")])
    assert [x["d"] for x in out][0] == "2026-07-22" and out[0]["end"] == "2026-06-30"
    assert not any(x["d"] == "2026-07-02" for x in out)


def test_no_filings_gives_no_dates():
    assert pick([("4", "", "2026-10-21", "", "2026-10-21T20:05:00.000Z")]) == []


def test_a_call_before_sign_in_is_not_remembered():
    i = PAGE.index("kind:\"earn\""); assert 'e.code==="signed_out") delete S.ern[sym]' in PAGE[i:i + 400]


def test_chart_has_no_order_code():
    assert not re.search(r"placeorder|place_order|create_order|submitOrder", CHART, re.I)


def test_dark_mode_button_uses_a_colour_that_exists():
    rule = re.search(r"\.sinceOk\{[^}]*\}", PAGE).group(0)
    for v in re.findall(r"var\((--[\w-]+)\)", rule):
        assert re.search(re.escape(v) + r"\s*:", PAGE), v + " is never set"
