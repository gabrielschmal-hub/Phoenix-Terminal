"""universe_overrides.csv: the US companies the TradingView export leaves out (PANW, SCHW, INTU ...; 25 Dec 2026)."""
import csv, os, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import phoenix


def rows(name):
    with open(ROOT / name, encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def test_file_is_clean_and_uses_phoenix_labels():
    labels = {(r["sector"], r["industry"]) for r in rows("universe.csv")}
    ov = rows("universe_overrides.csv")
    assert len(ov) >= 100 and len({r["ticker"] for r in ov}) == len(ov)
    for r in ov:
        assert re.fullmatch(r"[A-Z]{1,5}(-[A-C])?", r["ticker"]) and r["name"] and float(r["market_cap"]) > 1e9, r
        assert (r["sector"], r["industry"]) in labels, r


def load(monkeypatch, caps, gone=()):
    monkeypatch.chdir(ROOT)
    monkeypatch.setattr(phoenix, "_RETIRED", set(gone)); monkeypatch.setattr(phoenix, "_OVERRIDE_CAPS", caps)
    monkeypatch.setattr(phoenix, "_caps_file", lambda: {})          # the caps of the last run (2 Jan 2027) go over these
    return phoenix.load_universe_from_csv()


def test_missing_names_come_in_with_the_sec_cap_when_there_is_one(monkeypatch):
    u = load(monkeypatch, {"PANW": 350e9})
    assert u["PANW"]["market_cap"] == 350e9 and u["PANW"]["industry"] == "Packaged software" and u["PANW"]["market"] == "US"
    est = {r["ticker"]: float(r["market_cap"]) for r in rows("universe_overrides.csv")}
    assert u["SCHW"]["market_cap"] == est["SCHW"]


def test_the_export_wins_and_retired_names_stay_out(monkeypatch):
    base = {r["ticker"] for r in rows("universe.csv")}
    u = load(monkeypatch, {"NVDA": 1.0}, gone=["LULU"])
    assert u["NVDA"]["market_cap"] > 1e12 and "LULU" not in u and "NVDA" in base


def test_caps_survive_a_database_that_does_not_answer(monkeypatch):
    def boom(*a, **k): raise RuntimeError("down")
    monkeypatch.setattr(phoenix, "_OVERRIDE_CAPS", None); monkeypatch.setattr(phoenix, "_sb_get", boom)
    assert phoenix.override_caps() == {}


def test_a_name_without_weekly_history_gets_it_from_the_daily_pull():
    day = [(f"2026-{m:02d}-{d:02d}", 100.0 + m, 1000) for m in range(1, 13) for d in (5, 12, 19, 26)]
    assert len(phoenix._merge_daily_into_weekly({}, {"PANW": day})["PANW"]) >= 45


def test_signal_log_knows_them_too(monkeypatch):
    import signal_log
    monkeypatch.chdir(ROOT)
    u = signal_log.load_universe()
    assert u["PANW"]["industry"] == "Packaged software" and u["NVDA"]["industry"] == "Semiconductors"
