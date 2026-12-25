"""CBOE second tries (25 Dec 2026): a few probes per run instead of three requests for every stale name, and the same
answers as before when a second try does help. Run: python -m pytest tests/test_cboe_requests.py -q"""
import copy, os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import phoenix as P

START = copy.deepcopy({k: v for k, v in P._CBOE_STATE.items() if k != "session"})


class Net:
    """files: {symbol: {host: date or HTTP code}}; a busted request can be answered differently with 'bust'."""
    def __init__(self, files): self.files, self.calls = files, []
    def get(self, url, headers=None, timeout=None):
        host, sym = url.split("/")[2], url.split("/")[-1].split(".json")[0]
        self.calls.append((sym, host, "?" in url))
        v = self.files[sym]
        v = v.get("bust", v.get(host)) if "?" in url and "bust" in v else v[host]
        class R: pass
        r = R(); r.headers = {}; r.status_code = v if isinstance(v, int) else 200
        r.json = lambda: {"timestamp": f"{v} 21:00:00", "data": {"last_trade_time": f"{v}T16:00:00", "current_price": 100.0,
                                                                "options": [{"option": sym + "270115C00100000"}]}}
        return r


def setup(monkeypatch, files):
    monkeypatch.setenv("CBOE_MIN_GAP", "0")
    monkeypatch.setattr(P, "_cboe_ref_date", lambda: "2026-12-24")
    P._CBOE_STATE.clear(); P._CBOE_STATE.update(copy.deepcopy(START)); P._CBOE_STATE["last"] = 0.0
    P._CBOE_STATE["session"] = net = Net(files)
    return net


A, B = P.CBOE_HOSTS


def test_stale_names_cost_one_request_after_the_probes(monkeypatch):
    names = [f"S{i}" for i in range(60)]
    net = setup(monkeypatch, {**{n: {A: "2026-11-23", B: "2026-11-23"} for n in names}, "OK": {A: "2026-12-24", B: "2026-11-23"}})
    for n in names:
        j, note = P._cboe_get(n)
        assert j is None and note.startswith("stale file (quoted 2026-11-23")
    assert len(net.calls) == 60 + 2 * P.CBOE_PROBES                      # it was 180
    assert P._cboe_get("OK")[1] == "ok"
    before = len(net.calls)                                              # the second step of the run asks for the same names
    assert all(P._cboe_get(n)[0] is None for n in names) and len(net.calls) == before
    assert P._cboe_get("OK")[1] == "ok" and len(net.calls) == before + 1


def test_when_a_second_try_helps_every_name_gets_one(monkeypatch):
    names = [f"S{i}" for i in range(40)]
    net = setup(monkeypatch, {n: {A: "2026-12-23", B: "2026-12-23", "bust": "2026-12-24"} for n in names})
    assert all(P._cboe_get(n)[0] is not None for n in names)
    assert P._CBOE_STATE["stale_fixed"] == 40 and len(net.calls) == 80


def test_a_file_one_session_old_is_asked_again_later_in_the_run(monkeypatch):
    net = setup(monkeypatch, {"X": {A: "2026-12-23", B: "2026-12-23"}})
    P._CBOE_STATE["second"]["stale"][0] = P.CBOE_PROBES
    assert P._cboe_get("X")[0] is None
    net.files["X"][A] = "2026-12-24"
    assert P._cboe_get("X")[1] == "ok"


def test_names_without_options_stop_asking_the_second_host(monkeypatch):
    names = [f"N{i}.PA" for i in range(30)]
    net = setup(monkeypatch, {n: {A: 403, B: 403} for n in names})
    assert all(P._cboe_get(n) == (None, "HTTP 403") for n in names)
    assert len(net.calls) == 30 + P.CBOE_PROBES
    net = setup(monkeypatch, {n: {A: 403, B: "2026-12-24"} for n in names})     # the second host has them: always asked
    assert all(P._cboe_get(n)[0] is not None for n in names) and len(net.calls) == 60


def test_a_refusal_is_not_remembered(monkeypatch):
    """A 403 can also be CBOE refusing us for a while: the next step of the run asks again."""
    net = setup(monkeypatch, {"X": {A: 403, B: 403}})
    assert P._cboe_get("X")[0] is None
    net.files["X"][A] = "2026-12-24"
    assert P._cboe_get("X")[1] == "ok"
