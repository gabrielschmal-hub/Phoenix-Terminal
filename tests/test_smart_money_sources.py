"""Funds are matched by security number, count shares only, and the House files survive New Year (1 Jan 2027)."""
import json, sys, types, pathlib, datetime
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import phoenix as P  # noqa: E402


def line(name, cusip, shares, value, kind="SH", put=""):
    return (f"<ns1:infoTable><ns1:nameOfIssuer>{name}</ns1:nameOfIssuer><ns1:titleOfClass>COM</ns1:titleOfClass><ns1:cusip>{cusip}</ns1:cusip><ns1:value>{value}</ns1:value>"
            f"<ns1:shrsOrPrnAmt><ns1:sshPrnamt>{shares}</ns1:sshPrnamt><ns1:sshPrnamtType>{kind}</ns1:sshPrnamtType></ns1:shrsOrPrnAmt>{'<ns1:putCall>'+put+'</ns1:putCall>' if put else ''}</ns1:infoTable>")


def table(*lines):
    return '<ns1:informationTable xmlns:ns1="http://www.sec.gov/edgar/document/thirteenf/informationtable">' + "".join(lines) + "</ns1:informationTable>"


BAC, CSCO, GOOGA, GOOGC, ACN = "060505104", "17275R102", "02079K305", "02079K107", "G1151C101"


def test_only_shares_count_as_a_holding():
    r = P._13f_rows(table(line("BANK AMERICA CORP", BAC, 100, 5000), line("BANK AMERICA CORP", BAC, 50, 2500), line("BANK AMERICA CORP", BAC, 900, 45000, put="Put"),
                          line("CISCO SYS INC", CSCO, 1000000, 990000, kind="PRN")))
    assert r == {BAC: {"shares": 150, "value": 7500, "name": "BANK AMERICA CORP"}}


def test_an_amendment_belongs_to_its_quarter():
    a, b = {BAC: {"shares": 10, "value": 1, "name": "A"}}, {CSCO: {"shares": 5, "value": 2, "name": "B"}}
    assert set(P._13f_quarter([("", a), ("NEW HOLDINGS", b)])) == {BAC, CSCO}
    assert set(P._13f_quarter([("", a), ("RESTATEMENT", b)])) == {CSCO}


class Web:
    """The SEC and OpenFIGI, pretend."""
    def __init__(self, filings, names, broken=()):
        self.f, self.names, self.broken, self.asked = filings, names, broken, []

    def answer(self, body, code=200):
        t = body if isinstance(body, str) else json.dumps(body)
        r = types.SimpleNamespace(status_code=code, text=t, content=t.encode(), headers={}, json=lambda: json.loads(t))
        r.raise_for_status = lambda: None if code < 400 else (_ for _ in ()).throw(RuntimeError(f"HTTP {code}"))
        return r

    def get(self, url, **k):
        if "submissions" in url:
            return self.answer({"name": "FUND", "filings": {"recent": {"form": [x[0] for x in self.f], "accessionNumber": [x[1] for x in self.f], "reportDate": [x[2] for x in self.f]}}})
        acc = url.split("/")[-2]
        if acc in self.broken:
            raise RuntimeError("no answer")
        if url.endswith("index.json"):
            return self.answer({"directory": {"item": [{"name": "primary_doc.xml"}, {"name": "table.xml"}]}})
        x = next(x for x in self.f if x[1] == acc)
        return self.answer(x[3] if url.endswith("table.xml") else f"<edgarSubmission><ns1:amendmentType>{x[4]}</ns1:amendmentType></edgarSubmission>" if x[4] else "<edgarSubmission/>")

    def post(self, url, json=None, **k):
        self.asked.append([x["idValue"] for x in json])
        assert all(x["idType"] == ("ID_CINS" if x["idValue"][0].isalpha() else "ID_CUSIP") for x in json)
        return self.answer([{"data": [{"ticker": self.names[x["idValue"]], "marketSector": "Equity"}]} if x["idValue"] in self.names else {"warning": "No identifier found."} for x in json])


@pytest.fixture
def run(monkeypatch, tmp_path):
    def go(web, **env):
        monkeypatch.setattr(P, "OUTPUTS_DIR", str(tmp_path)); monkeypatch.setitem(sys.modules, "requests", web); monkeypatch.setattr("time.sleep", lambda s: None)
        monkeypatch.setitem(P.SMART_MONEY, "managers", {"Fund": "1"}); monkeypatch.setattr(P, "_sec_name_ticker_map", lambda: {"oldnamecorp": "OLD"})
        monkeypatch.setattr(P, "load_universe_from_csv", lambda: {t: {"ticker": t} for t in ("BAC", "CSCO", "GOOG", "GOOGL", "ACN", "OLD", "T1", "T2")})
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        P.run_institutional_13f(identity="test"); return json.loads((tmp_path / "institutional_holdings.json").read_text())
    return go


NAMES = {BAC: "BAC", CSCO: "CSCO", GOOGA: "GOOGL", GOOGC: "GOOG", ACN: "ACN", "111111111": "T1", "222222222": "T2"}
BASE = [line("BANK AMERICA CORP", BAC, 100, 9000), line("CISCO SYS INC", CSCO, 10, 800), line("ALPHABET INC", GOOGA, 5, 700), line("ALPHABET INC", GOOGC, 7, 900), line("ACCENTURE PLC", ACN, 3, 300),
        line("T ONE", "111111111", 1, 20), line("OLD NAME CORP", "333333333", 2, 10)]


def test_funds_reach_names_the_sec_shortens(run):
    q2 = table(*BASE); q3 = table(line("BANK AMERICA CORP", BAC, 150, 13500), *BASE[1:])
    add = table(line("T TWO", "222222222", 4, 50))
    web = Web([("13F-HR/A", "a4", "2026-09-30", add, "NEW HOLDINGS"), ("13F-HR", "a3", "2026-09-30", q3, ""), ("13F-HR", "a2", "2026-06-30", q2, "")], NAMES)
    j = run(web); t = j["tickers"]
    assert t["BAC"][0]["action"] == "ADD" and t["BAC"][0]["shares_delta"] == 50
    assert t["CSCO"][0]["action"] == "HOLD" and t["ACN"] and t["OLD"] and "GOOG" not in t and t["GOOGL"][0]["shares"] == 12
    assert t["T2"][0]["action"] == "NEW" and t["T2"][0]["quarter"] == "2026-09-30"                    # from the amendment, in its own quarter
    assert j["managers"]["Fund"]["quarters"] == ["2026-09-30", "2026-06-30"] and j["unnamed"] is False
    web.asked.clear(); run(web); assert web.asked == []                                                # every number is asked once


def test_a_filing_the_sec_did_not_send_waits_for_the_next_run(run):
    f = [("13F-HR", "a3", "2026-09-30", table(*BASE), ""), ("13F-HR", "a2", "2026-06-30", table(*BASE), ""), ("13F-HR", "a1", "2026-03-31", table(*BASE[:-1]), "")]
    with pytest.raises(FileNotFoundError):
        run(Web(f, NAMES, broken=("a2",)))                                                             # September is never compared with March
    j = run(Web(f, NAMES)); assert sorted(x[1] for x in j["_done"]) == ["2026-06-30", "2026-09-30"]


def test_numbers_that_did_not_fit_are_asked_later_and_the_archive_rebuilt(run):
    many = [line(f"N{n}", f"9{n:08d}", 1, n) for n in range(15)]; names = {**NAMES, **{f"9{n:08d}": "T1" for n in range(15)}}
    f = [("13F-HR", "a3", "2026-09-30", table(*BASE, *many), ""), ("13F-HR", "a2", "2026-06-30", table(*BASE, *many), "")]
    web = Web(f, names); j = run(web, CUSIP_MAX_REQUESTS="1"); assert j["unnamed"] is True and web.asked[0][0] == BAC
    j = run(Web(f, names), CUSIP_MAX_REQUESTS="9"); assert j["unnamed"] is False and j["tickers"]["T1"][0]["shares"] == 16


def test_house_reads_last_year_in_january(monkeypatch):
    seen = []; monkeypatch.setattr(P, "run_house_ptr", lambda y, new_year=False: seen.append((y, new_year)) or 2)
    assert P.run_house_ptrs(datetime.datetime(2027, 1, 1)) == 4 and seen == [(2026, False), (2027, True)]
    seen.clear(); P.run_house_ptrs(datetime.datetime(2027, 3, 1)); assert seen == [(2027, False)]


def test_a_new_years_file_that_is_not_there_yet_is_no_failure(monkeypatch):
    beats = []; monkeypatch.setattr(P, "sb_heartbeat", lambda *a, **k: beats.append(a)); monkeypatch.setattr("time.sleep", lambda s: None)
    monkeypatch.setitem(sys.modules, "requests", types.SimpleNamespace(get=lambda *a, **k: types.SimpleNamespace(status_code=404, text="", headers={}, content=b"")))
    assert P.run_house_ptr(2027, new_year=True) == 0 and beats == []
    P.run_house_ptr(2027); assert beats and beats[0][1] is False
