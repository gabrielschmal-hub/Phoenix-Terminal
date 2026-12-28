"""
WSP forward test (WSP Trading Rules v1.3): tight-box breakouts in the 60 largest US stocks. Paper only.

This file simulates trades and writes them to Terminal's own database. It has no connection to a broker and cannot
place an order anywhere.

Two parts:
  check   every hour of the US session, 10:05 to 15:05 New York time (a step of .github/workflows/mme-test.yaml). Looks at the stocks
          the evening before found in a tight box and buys the ones that are above it, on enough volume for the time of day.
  run     once after the US close (.github/workflows/wsp-test.yaml). Plays the day's bars: exits, trailing stops, the account, and
          the list of stocks for the next day's checks.

Two books ("arm"): "hourly" is v1.3, the test itself. "close" is v1.2 as it was frozen, buying at the closing price; it runs beside it
so the two can be compared. step() is the function the locked backtest's 381 recorded trades were held against (28 Dec 2026).

The market light is the SPX dealer gamma Terminal computes every morning (Gabriel, 28 Dec 2026): positive = SPX at or above that
morning's gamma flip, the same sum as the SPX card in Mission Control. Positive: full size. Negative: no new trades; open positions
keep their stops and exits.
"""
import json, math, os, sys, time, uuid
from datetime import date, datetime, timedelta, timezone

try:
    import numpy as np
    import pandas as pd
except ImportError:                    # the hourly check runs without them, so its job stays short
    np = pd = None

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
from trading import mme_ft as M                       # calendar, Supabase access and pushes are shared with the MME test

OUT = os.environ.get("PHOENIX_OUTPUTS", os.path.join(ROOT, "outputs"))
RULES = os.path.join(ROOT, "controls", "wsp_rules_v1_3.json")         # the test: checks every hour
CLOSE = os.path.join(ROOT, "controls", "wsp_rules_v1_2.json")         # the comparison: buys at the close


def load_rules(path=None):
    return json.load(open(path or RULES))


# ============================================================ indicators (every number is known at that day's close)

def atr_avg(tr, n):
    """ATR as the locked backtest works it out: the plain average of the last n true ranges (all 381 recorded stops match)."""
    return tr.rolling(n).mean()


def indicators(m, R):
    """m: DataFrames date x ticker (open, high, low, close, volume: split- and dividend-adjusted; close_raw: split-adjusted),
    spy (Series of closes), shares (Series). Returns every column step() needs."""
    o, h, l, c, v = (m[k] for k in ("open", "high", "low", "close", "volume")); raw = m.get("close_raw", c)
    U, T, B, E, S = R["universe"], R["trend"], R["box"], R["entry"], R["stop"]
    pc = c.shift(1); tr = np.maximum(h - l, np.maximum((h - pc).abs(), (l - pc).abs()))
    atr = atr_avg(tr, U["atr_n"])
    s50, s200 = c.rolling(50).mean(), c.rolling(200).mean()
    mcap = c * m["shares"].reindex(c.columns).values          # latest share count x adjusted close, as in the locked backtest
    adv = (raw * v).rolling(50).mean(); vol50 = v.rolling(50).mean()
    floors = (raw >= U["min_price"]) & (adv >= U["min_dollar_volume"]) & (mcap >= U["min_market_cap"])
    rank = mcap.where(floors).rank(axis=1, ascending=False, method="first")          # the 60 largest of those that pass the floors
    if R.get("vol_avg_excludes_today", True):
        vol50 = vol50.shift(1)
    checks = {
        "top60": rank <= U["top_n"],
        "floors": floors,
        "calm": atr / c * 100 <= U["max_atr_pct"],
        "sma50": (c > s50) & (s50 > s50.shift(T["sma50_rising_days"])),
        "sma200": (c > s200) & (s200 > s200.shift(T["sma200_rising_days"])),
        "stretch": c <= s50 + T["max_stretch_atr"] * atr}
    rng = h - l
    hi = pd.DataFrame(np.nan, index=c.index, columns=c.columns); lo = hi.copy(); n_ = hi.copy()

    def boxes(shift, broken):
        """The longest box that passes the three tests. broken: only boxes today's close is above (that is how the locked backtest
        looks for a breakout: when the longest box still holds but a shorter one inside it is broken, the shorter one counts)."""
        bh, bl, bn = hi.copy(), hi.copy(), hi.copy()
        a = atr_avg(tr, B["atr_n"]).shift(shift)            # shift 0: the box as it stands after today, i.e. tomorrow's
        for n in B["lengths"]:
            H = h.rolling(n).max().shift(shift); L = l.rolling(n).min().shift(shift)
            ok = ((H - L) <= B["max_height_atr"] * a) & (rng.rolling(n).mean().shift(shift) <= B["max_mean_range_atr"] * a) \
                & (rng.rolling(n).max().shift(shift) <= B["max_bar_atr"] * a) & bh.isna()
            if broken:
                ok = ok & (c > H)
            bh = bh.where(~ok, H); bl = bl.where(~ok, L); bn = bn.where(~ok, float(n))
        return bh, bl, bn
    bh, bl, bn = boxes(1, True); ah, al, an = boxes(1, False); nh, nl, nn = boxes(0, False)
    a0 = atr_avg(tr, B["atr_n"]); every = []                      # tomorrow's valid boxes, longest first
    for n in B["lengths"]:
        H, L = h.rolling(n).max(), l.rolling(n).min()
        every.append((n, ((H - L) <= B["max_height_atr"] * a0) & (rng.rolling(n).mean() <= B["max_mean_range_atr"] * a0) & (rng.rolling(n).max() <= B["max_bar_atr"] * a0), H, L))
    checks["box"] = ah.notna()
    checks["breakout"] = bh.notna()
    bh, bl, bn = bh.where(bh.notna(), ah), bl.where(bh.notna(), al), bn.where(bh.notna(), an)     # not broken: show the longest box
    checks["chase"] = c <= bh * (1 + E["max_above_box_pct"] / 100)
    rel = v / vol50
    checks["volume"] = (rel >= E["vol_min_x"]) & (rel <= E["vol_max_x"]) & (v > v.shift(1))
    stop = bl - S["below_box_atr"] * atr
    checks["stop_width"] = (c - stop) / c * 100 <= S["max_pct"]
    spy = m["spy"].reindex(c.index)
    rs = sum((c / c.shift(k)).div(spy / spy.shift(k), axis=0) - 1 for k in E["rs_days"]) / len(E["rs_days"])
    return {"o": o, "h": h, "l": l, "c": c, "v": v, "atr": atr, "vol50": v.rolling(50).mean(), "s50": s50, "s200": s200, "rank": rank, "mcap": mcap, "relvol": rel,
            "box_hi": bh, "box_lo": bl, "box_n": bn, "next_hi": nh, "next_lo": nl, "next_n": nn, "stop": stop, "rs": rs, "checks": checks,
            "boxes": every, "spy": spy, "spy50": spy.rolling(50).mean(), "spy200": spy.rolling(200).mean(), "shares": m["shares"]}


def spy_light(X, d):
    """The backtest's market light, kept beside the live one so the two can be compared."""
    s, a, b = X["spy"].loc[d], X["spy50"].loc[d], X["spy200"].loc[d]
    return None if not (s == s and a == a and b == b) else "GREEN" if s > b else "AMBER" if s > a else "RED"


def gamma_light(spx, flip):
    """Positive gamma = SPX at or above the morning's gamma flip (index.html idxGamma: pos = px >= flip)."""
    if not spx or not flip:
        return None
    return "POSITIVE" if float(spx) >= float(flip) else "NEGATIVE"


# ============================================================ one session

ORDER = ["floors", "top60", "calm", "sma50", "sma200", "stretch", "box", "breakout", "chase", "volume", "stop_width"]


def floor_step(x, s):
    return math.floor(x / s + 1e-9) * s


def commission(q, side, R):
    c = R["costs"]
    return c[side] + max(0.0, q - 200) * c["per_share_above_200"]


def close_trade(t, px, d, reason, R, gap=False):
    xp = round(px * (1 - R["costs"]["slip_gap" if gap else "slip"]), 4); q = float(t["qty"])
    pnl = q * (xp - float(t["fill"])) - commission(q, "buy", R) - commission(q, "sell", R) - R["costs"].get("extra", 0) * q * (xp + float(t["fill"]))
    risk = q * (float(t["fill"]) - float(t["entry"]["stop0"]))
    t.update(status="closed", d_close=d.isoformat(), exit_px=xp, exit_reason=reason, pnl=round(pnl, 2), r=round(pnl / risk, 3) if risk > 0 else None)
    return t


def account(trades, X, i, R):
    """Cash and equity at the close of row i."""
    return balance(trades, lambda t: last_close(X, t["ticker"], i), R)


def balance(trades, price, R):
    """Cash and equity from the trades alone: start + realised + open positions at price(t)."""
    cash = float(R["account"]["start_usd"]); eq = cash
    for t in trades:
        q, f = float(t["qty"]), float(t["fill"])
        if t["status"] == "closed":
            cash += float(t["pnl"]); eq += float(t["pnl"])
        elif t["status"] == "open":
            cash -= q * f + commission(q, "buy", R)
            eq += q * (price(t) - f) - commission(q, "buy", R)
    return cash, eq


def last_close(X, tk, i):
    s = X["c"][tk].values[:i + 1]; ok = np.flatnonzero(np.isfinite(s))
    return float(s[ok[-1]]) if len(ok) else float("nan")


def step(d, X, trades, R, light, ctx, enter=True):
    """Play session d (a date in X's index). trades: list of dicts (mutated; new ones appended). light: full, half or none
    as R['light'] maps the colour. ctx: earn(tk, d) -> next report date on or after d+1 (or None), exempt(tk), sessions_to(d, e),
    sector(tk), sector_up(tk, d), aplus_spy(d), low_after(t). enter: buy at this close (v1.2); the hourly book bought during the day.
    Returns the day's log."""
    ts = pd.Timestamp(d); i = X["c"].index.get_loc(ts); log = {"exits": [], "entries": [], "raised": [], "skipped": []}
    o, h, l, c, atr = (X[k] for k in ("o", "h", "l", "c", "atr"))
    # 1. open positions: earnings exit at the open, then a gap through the stop, then the stop
    for t in [t for t in trades if t["status"] == "open" and t["d_open"] < d.isoformat()]:
        tk = t["ticker"]; op, lo = float(o.at[ts, tk]), float(l.at[ts, tk]); st = float(t["stop"])
        if not np.isfinite(op):
            continue
        trail = "trail" if st > float(t["entry"]["stop0"]) + 1e-9 else "stop"
        if t["entry"].get("sell_open") and t["entry"]["sell_open"] <= d.isoformat():
            close_trade(t, op, d, "earnings", R)
        elif op <= st:
            close_trade(t, op, d, trail + " (gap)", R, gap=True)
        elif lo <= st:
            close_trade(t, st, d, trail, R)
        if t["status"] == "closed":
            log["exits"].append({"ticker": tk, "px": t["exit_px"], "reason": t["exit_reason"], "r": t["r"], "pnl": t["pnl"]})
    for t in [t for t in trades if t["status"] == "open" and t["d_open"] == d.isoformat() and t["entry"].get("at", "close") != "close"]:     # bought at an hourly check today
        lo = ctx["low_after"](t) if float(l.at[ts, t["ticker"]]) <= float(t["stop"]) else None
        if lo is not None and lo <= float(t["stop"]):
            close_trade(t, float(t["stop"]), d, "stop", R); log["exits"].append({"ticker": t["ticker"], "px": t["exit_px"], "reason": "stop", "r": t["r"], "pnl": t["pnl"]})
    # 2. the trail and the earnings date, for what is still open (known at this close, used from tomorrow)
    for t in [t for t in trades if t["status"] == "open"]:
        after_close(t, d, ts, X, R, ctx, log, entry_day=t["d_open"] == d.isoformat())
    # 3. the funnel and the entries at this close
    cand, near = [], []
    ck = {k: X["checks"][k].loc[ts] for k in ORDER}
    for tk in X["c"].columns:
        if tk in ctx["never"] or not bool(ck["top60"].get(tk, False)):
            continue
        first = next((k for k in ORDER if not bool(ck[k][tk])), None)
        row = {"ticker": tk, "close": rnd(c.at[ts, tk]), "rank": int(X["rank"].at[ts, tk]), "blocked": first, "atr_pct": rnd(atr.at[ts, tk] / c.at[ts, tk] * 100, 2),
               "box_hi": rnd(X["box_hi"].at[ts, tk]), "box_lo": rnd(X["box_lo"].at[ts, tk]), "box_n": rnd(X["box_n"].at[ts, tk], 0), "relvol": rnd(X["relvol"].at[ts, tk], 2),
               "stop": rnd(X["stop"].at[ts, tk]), "rs": rnd(X["rs"].at[ts, tk] * 100, 1), "next_hi": rnd(X["next_hi"].at[ts, tk]), "next_lo": rnd(X["next_lo"].at[ts, tk]), "next_n": rnd(X["next_n"].at[ts, tk], 0), "vol50": rnd(X["vol50"].at[ts, tk], 0),
               "trend_ok": all(bool(ck[k][tk]) for k in ("floors", "calm", "sma50", "sma200", "stretch"))}
        near.append(row)
        if first is None:
            cand.append(row)
    cand.sort(key=lambda r: -(r["rs"] if r["rs"] is not None else -999))
    size = {"full": 1.0, "half": 0.5}.get(R["light"]["size"].get(light or "", "none"), 0.0)
    cash, eq = account(trades, X, i, R)
    for r in cand if enter else []:
        tk = r["ticker"]; px = float(c.at[ts, tk]); aplus = bool(X["relvol"].at[ts, tk] >= R["risk"]["aplus_vol_x"] and ctx["aplus_spy"](d) and ctx["sector_up"](tk, d))
        t, why = buy(d, tk, px, float(X["stop"].at[ts, tk]), aplus, trades, cash, eq, size, light, R, ctx)
        if why:
            r["blocked"] = why; log["skipped"].append({"ticker": tk, "why": why}); continue
        t["entry"].update(close=rnd(c.at[ts, tk]), box_hi=r["box_hi"], box_lo=r["box_lo"], box_n=r["box_n"], relvol=r["relvol"], atr=rnd(atr.at[ts, tk], 4), rs=r["rs"], spy_light=spy_light(X, ts), hc=rnd(c.at[ts, tk], 4), at="close")
        cash -= t["qty"] * t["fill"] + commission(t["qty"], "buy", R); trades.append(t); r["blocked"] = None; r["bought"] = True
        after_close(t, d, ts, X, R, ctx, log, entry_day=True)
        log["entries"].append({"ticker": tk, "px": t["fill"], "stop": t["stop"], "qty": t["qty"], "risk_usd": t["entry"]["risk_usd"], "aplus": aplus, "at": "close"})
    cash, eq = account(trades, X, i, R)
    return {"d": d.isoformat(), "light": light, "log": log, "funnel": near, "equity": round(eq, 2), "cash": round(cash, 2), "open": sum(1 for t in trades if t["status"] == "open")}


def buy(d, tk, px, stop, aplus, trades, cash, eq, size, light, R, ctx):
    """One buy at px: every limit of the rules, the size, and the trade. Returns (trade, None) or (None, why not)."""
    A = R["account"]; held = [t for t in trades if t["status"] == "open"]; e = ctx["earn"](tk, d); base = floor_step(eq, A["step_usd"])
    if not size: return None, "SPX gamma negative" if light == "NEGATIVE" else "no light"
    if any(t["ticker"] == tk for t in held): return None, "already held"
    if len(held) >= A["max_positions"]: return None, "8 positions open"
    if sum(1 for t in held if t["entry"].get("sector") == ctx["sector"](tk)) >= A["max_per_sector"]: return None, "2 in this sector already"
    if e is None and R["earnings"].get("unknown_blocks", False): return None, "earnings date unknown"
    if e is not None and (e - d).days <= R["earnings"]["no_entry_days"]: return None, f"earnings on {e.isoformat()}"
    fill = round(px * (1 + R["costs"]["slip"]), 4); st = round(stop, 4); pct = (R["risk"]["aplus_pct"] if aplus else R["risk"]["pct"]) * size; budget = base * pct / 100
    open_risk = sum(max(0.0, float(t["fill"]) - float(t["stop"])) * float(t["qty"]) for t in held)
    want = min(budget / (fill - st), A["max_position_pct"] / 100 * eq / fill)          # planned size: the risk, at most 25% of the account
    q = round(floor_step(min(want, (cash - 2) / fill), A["qty_step"]), 1)
    if open_risk + want * (fill - st) > A["max_open_risk_pct"] / 100 * eq + 1e-6: return None, "open risk would pass 5%"       # the locked backtest skips the trade, it does not shrink it
    if q < A["qty_step"] or q < A["min_share_of_plan"] * want: return None, "not enough cash left"                              # cash for less than half the planned size: no trade
    return {"ticker": tk, "d_open": d.isoformat(), "status": "open", "fill": fill, "qty": q, "stop": st, "stop_hist": [], "marks": [], "d_close": None, "exit_px": None, "exit_reason": None, "pnl": None, "r": None,
            "entry": {"stop0": st, "aplus": aplus, "risk_pct": pct, "risk_usd": round(q * (fill - st), 2), "acct": base, "sector": ctx["sector"](tk), "light": light, "hh": None, "hc": None,
                      "target": round(fill + R["stop"]["trail_from_r"] * (fill - st), 4), "earnings": e.isoformat() if e else None}}, None


# ============================================================ the hourly checks (v1.3): the same rules with the price and volume so far

BARS = 78                                                            # 5-minute bars in a session
USUAL = [0.181, 0.306, 0.408, 0.488, 0.575, 0.69, 0.885]             # Yahoo, 1,013 stock-days: the part of a day's volume done by 10:30, 11:30 ... 15:30, 16:00


def usual(k):
    """The part of a normal day's volume done after k 5-minute bars, for a stock without its own profile (straight lines between USUAL)."""
    xs, ys = [0, 12, 24, 36, 48, 60, 72, 78], [0.0] + USUAL
    for x0, x1, y0, y1 in zip(xs, xs[1:], ys, ys[1:]):
        if k <= x1:
            return y0 + (y1 - y0) * (k - x0) / (x1 - x0)
    return ys[-1]


def ready(X, ts, R, ctx):
    """After the close: every stock that may break out tomorrow, with all its valid boxes, longest first."""
    out = []; ck = {k: X["checks"][k].loc[ts] for k in ("floors", "top60", "calm", "sma50", "sma200", "stretch")}
    for tk in X["c"].columns:
        if tk in ctx["never"] or not all(bool(v.get(tk, False)) for v in ck.values()):
            continue
        bx = [[n, rnd(H.at[ts, tk], 4), rnd(L.at[ts, tk], 4)] for n, ok, H, L in X["boxes"] if bool(ok.at[ts, tk])]
        if bx:
            out.append({"ticker": tk, "boxes": bx, "close": rnd(X["c"].at[ts, tk], 4), "atr": rnd(X["atr"].at[ts, tk], 4), "s50": rnd(X["s50"].at[ts, tk], 4), "vol": rnd(X["v"].at[ts, tk], 0),
                        "vol50": rnd(X["vol50"].at[ts, tk], 0), "rs": rnd(X["rs"].at[ts, tk] * 100, 1)})
    return out


def look(r, px, pace, R):
    """One stock at one hourly check. Returns (state, facts): buy, or what it is waiting for. pace: the day's volume if it goes on as so far."""
    B, E, S = [b for b in r["boxes"] if px > b[1]], R["entry"], R["stop"]
    if not B:
        return "below", {}
    n, hi, lo = B[0]; rel = pace / r["vol50"] if pace and r["vol50"] else None; st = lo - S["below_box_atr"] * r["atr"]
    f = {"box_n": n, "box_hi": hi, "box_lo": lo, "stop": st, "relvol": rnd(rel, 2), "px": px}
    if px > hi * (1 + E["max_above_box_pct"] / 100) or px > r["s50"] + R["trend"]["max_stretch_atr"] * r["atr"]:
        return "too high", f
    if (px - st) / px * 100 > S["max_pct"]:
        return "stop too far", f
    if rel is None or rel < E["vol_min_x"] or pace <= r["vol"]:
        return "volume", f
    return ("volume too high", f) if rel > E["vol_max_x"] else ("buy", f)


def hourly(d, label, quotes, prep, trades, cash, eq, R, light, ctx, spy_ok):
    """One hourly check. quotes: {ticker: (price, the day's volume at this pace)}. Returns (new trades, orders waiting for volume, passed over)."""
    size = {"full": 1.0, "half": 0.5}.get(R["light"]["size"].get(light or "", "none"), 0.0); new, wait, no = [], [], []
    for r in sorted(prep, key=lambda r: -(r["rs"] if r["rs"] is not None else -999)):
        tk = r["ticker"]; px, pace = quotes.get(tk) or (None, None)
        if not px or any(t["ticker"] == tk and (t["status"] == "open" or d.isoformat() in (t["d_open"], t.get("d_close"))) for t in trades + new):
            continue
        state, f = look(r, px, pace, R)
        if state == "below":
            continue
        ap = bool((f.get("relvol") or 0) >= R["risk"]["aplus_vol_x"] and spy_ok and ctx["sector_up"](tk, d)); t, why = buy(d, tk, px, f["stop"], ap, trades + new, cash, eq, size, light, R, ctx)
        row = {"ticker": tk, "px": rnd(px), "box_hi": rnd(f["box_hi"]), "max": rnd(f["box_hi"] * (1 + R["entry"]["max_above_box_pct"] / 100)), "relvol": f["relvol"]}
        if why or state not in ("buy", "volume"):
            no.append(dict(row, why=why or state)); continue
        if state == "volume":
            wait.append(row); continue
        t["entry"].update(close=rnd(px), box_hi=rnd(f["box_hi"]), box_lo=rnd(f["box_lo"]), box_n=f["box_n"], relvol=f["relvol"], atr=r["atr"], rs=r["rs"], at=label, hc=rnd(px, 4))
        cash -= t["qty"] * t["fill"] + commission(t["qty"], "buy", R); new.append(t)
    return new, wait, no


def so_far(t, b, d, R):
    """An open position in the day so far: a copy, sold if today's prices already hit its stop. The evening run books the real exit; here
    it only frees the place, the cash and the risk for the next check."""
    t = json.loads(json.dumps(t)); st = float(t["stop"]); D = d.isoformat()
    if t["status"] != "open" or not b or not b["m"]:
        return t
    if t["d_open"] == D:
        if min((l for m, l in zip(b["m"], b["l"]) if m >= int(t["entry"].get("min") or 0)), default=st + 1) <= st:
            close_trade(t, st, d, "stop", R)
    elif t["entry"].get("sell_open") and t["entry"]["sell_open"] <= D:
        close_trade(t, b["o"][0], d, "earnings", R)
    elif b["o"][0] <= st:
        close_trade(t, b["o"][0], d, "stop (gap)", R, gap=True)
    elif min(b["l"]) <= st:
        close_trade(t, st, d, "stop", R)
    return t


def pace_of(b, now_min, shape):
    """The day's volume if it goes on as so far: volume of the finished 5-minute bars / the part normally done by then."""
    n = [v for m, v in zip(b["m"], b["v"]) if m + 5 <= now_min]; k = min(BARS, (now_min - 570) // 5)
    part = (shape[k - 1] if shape and len(shape) == BARS else usual(k)) if k > 0 else 0
    return sum(n) / part if n and part > 0 else None


def after_close(t, d, ts, X, R, ctx, log, entry_day=False):
    tk = t["ticker"]; e = t["entry"]; cl = float(X["c"].at[ts, tk])
    if np.isfinite(cl):
        e["hc"] = round(max(float(e.get("hc") or 0), cl), 4)
        if not entry_day:
            e["hh"] = round(max(float(e.get("hh") or 0), float(X["h"].at[ts, tk])), 4)
            if e["hh"] >= float(e["target"]) - 1e-9:
                new = round(e["hc"] - R["stop"]["trail_atr"] * float(X["atr"].at[ts, tk]), 4)
                if new > float(t["stop"]) + 1e-9:
                    t["stop_hist"].append({"d": d.isoformat(), "from": t["stop"], "to": new}); log["raised"].append({"ticker": tk, "from": t["stop"], "to": new}); t["stop"] = new
        t["marks"] = [x for x in t["marks"] if x["d"] != d.isoformat()] + [{"d": d.isoformat(), "close": rnd(cl, 4), "stop": t["stop"]}]
    x = ctx["earn"](tk, d); e["earnings"] = x.isoformat() if x else e.get("earnings")
    e["sell_open"] = None
    if x is not None and ctx["sessions_to"](d, x) <= 2:           # the next session is the one before the report (or the report day itself)
        e["sell_open"] = (d + timedelta(days=1)).isoformat()


def rnd(x, n=2):
    try:
        x = float(x)
        return round(x, n) if math.isfinite(x) else None
    except Exception:
        return None


# ============================================================ the live test: data

def dot(t):
    return t.replace("-", ".")                 # Terminal writes BRK.B


def ysym(t):
    return t.replace(".", "-")                 # Yahoo writes BRK-B


def _j(name):
    try:
        return json.load(open(os.path.join(OUT, name)))
    except Exception:
        return None


class Data(M.Data):
    """Prices from Yahoo after the close; everything else from Terminal's own files and database."""

    # ---- files the morning run writes
    def ledger(self):
        return ((_j("universe_ledger.json") or {}).get("rows") or {})

    def names(self, R, n=200):
        """The largest US stocks by the ledger's market cap: far more than 60, so the ranking below decides, not this list."""
        never = set(R["universe"]["never"])
        us = [(float(v.get("mc") or 0), dot(k)) for k, v in self.ledger().items() if v.get("mk") == "US" and v.get("at") == "stock"]
        return [t for _, t in sorted(us, reverse=True) if t not in never][:n]

    def sectors(self):
        return {dot(k): (v.get("sec") or "?", v.get("ind") or "?", v.get("nm") or dot(k)) for k, v in self.ledger().items()}

    def up(self):
        """Sectors and industries up over the last month (Terminal's own tables, from the morning run)."""
        s = {r["sector"]: r.get("m1") for r in (_j("sector_perf.json") or {}).get("sectors") or []}
        i = {r["industry"]: r.get("m1") for r in (_j("industry.json") or {}).get("industries") or []}
        return s, i

    def flips(self):
        """{date: {flip, net}} from the morning run's own log; the first line of a day is the morning's."""
        out = {}
        try:
            for ln in open(os.path.join(OUT, "history", "gex_spec_daily.jsonl")):
                try:
                    r = json.loads(ln); out.setdefault(r["date"], {"flip": r.get("flip"), "net_B": r.get("net_B")})
                except Exception:
                    pass
        except Exception:
            pass
        return out

    def next_dates(self):
        st = (_j("earnings_state.json") or {}).get("next_dates") or {}
        fin = (_j("financials_all.json") or {}).get("tickers") or {}
        out = {dot(k): v for k, v in st.items()}
        for k, v in fin.items():
            e = (v or {}).get("earnings") or {}
            if dot(k) not in out and e.get("next_date"):
                out[dot(k)] = e["next_date"]
        return out

    # ---- Yahoo
    def bars(self, names, start):
        import yfinance as yf
        frames, splits = [], {}
        want = [ysym(t) for t in names] + ["SPY", "^GSPC"]
        for k in range(0, len(want), 60):
            chunk, df = want[k:k + 60], None
            for a in range(4):
                try:
                    df = yf.download(chunk, start=start.isoformat(), interval="1d", auto_adjust=False, actions=True, group_by="ticker", threads=True, progress=False)
                    if df is not None and not df.empty:
                        break
                except Exception as e:
                    print("[wsp] retry", a + 1, type(e).__name__, e)
                time.sleep(20 * (a + 1))
            if df is None or df.empty:
                continue
            for t in chunk:
                try:
                    d = df[t].dropna(subset=["Close"])
                except Exception:
                    continue
                if d.empty:
                    continue
                f = (d["Adj Close"] / d["Close"]) if "Adj Close" in d else 1.0
                x = pd.DataFrame({"open": d["Open"] * f, "high": d["High"] * f, "low": d["Low"] * f, "close": d["Close"] * f, "close_raw": d["Close"], "volume": d["Volume"]})
                x.index = pd.to_datetime([i.date() for i in d.index]); frames.append((dot(t), x))
                if "Stock Splits" in d:
                    s = d["Stock Splits"]; s = s[s > 0]
                    if len(s):
                        splits[dot(t)] = {i.date().isoformat(): float(v) for i, v in s.items()}
            time.sleep(1)
        if not frames:
            return None, {}
        m = {k: pd.DataFrame({t: x[k] for t, x in frames}).sort_index() for k in ("open", "high", "low", "close", "close_raw", "volume")}
        return m, splits

    def shares_now(self, tk):
        import yfinance as yf
        s = yf.Ticker(ysym(tk)).get_shares_full(start=(date.today() - timedelta(days=400)).isoformat())
        return float(s.iloc[-1]) if s is not None and len(s) else None

    def earnings_now(self, tk, d):
        """The backtest's own source, asked only for a stock that is about to be bought or is held and has no date on file."""
        import yfinance as yf
        try:
            e = yf.Ticker(ysym(tk)).get_earnings_dates(limit=12)
            ds = sorted(x.date() for x in e.index if x.date() > d)
            return ds[0] if ds else None
        except Exception:
            return None

    def five(self, names, period):
        """5-minute bars of the regular session from Yahoo: {ticker: DataFrame, New York time}."""
        import yfinance as yf
        out = {}
        for k in range(0, len(names), 20):
            chunk = [ysym(t) for t in names[k:k + 20]]
            df = yf.download(chunk, period=period, interval="5m", auto_adjust=False, prepost=False, group_by="ticker", threads=True, progress=False)
            for t in chunk:
                try:
                    x = df[t].dropna(subset=["Close"])
                    x.index = x.index.tz_convert(M.ET) if x.index.tz is not None else x.index.tz_localize("UTC").tz_convert(M.ET)
                    if len(x):
                        out[dot(t)] = x
                except Exception:
                    continue
        return out

    def shapes(self, names, vd):
        """{ticker: 78 numbers}: the part of a full day's volume normally done after each 5-minute bar (see shape_of)."""
        try:
            f = self.five(names, "1mo") if names else {}
        except Exception as e:
            print("[wsp] no volume profiles:", type(e).__name__, e); f = {}
        return {t: s for t, s in ((t, shape_of(x["Volume"], vd[t])) for t, x in f.items() if t in vd) if s}

    def low_after(self, t):
        """The lowest price between a buy during the day and that day's close. Not known: 0, so the trade counts as stopped."""
        try:
            x = self.five([t["ticker"]], "5d")[t["ticker"]]; k = x.index.hour * 60 + x.index.minute
            x = x[(x.index.strftime("%Y-%m-%d") == t["d_open"]) & (k >= int(t["entry"]["min"]))]
            return float(x["Low"].min()) if len(x) else 0.0
        except Exception as e:
            print(f"[wsp] {t['ticker']}: prices after the buy not readable ({type(e).__name__}); counted as stopped"); return 0.0

    def live(self, names):
        """Today's 5-minute bars so far, read by Terminal's own price server (supabase/functions/wsp_bars): GitHub's addresses are often
        refused by Yahoo, that server's are not. {ticker: {day, px, m: minutes since midnight New York, o, h, l, v}}, ^GSPC included."""
        import requests
        for _ in range(2):
            key = uuid.uuid4().hex
            r = requests.post(f"{self.url}/rest/v1/rpc/px_wsp_pull", headers=self._h(), data=json.dumps({"p_id": key, "p_tickers": [ysym(t) for t in names] + ["^GSPC"]}), timeout=30)
            if r.status_code >= 300:
                raise RuntimeError(f"px_wsp_pull HTTP {r.status_code}: {r.text[:200]}")
            for _ in range(20):
                time.sleep(2); rows = self.get("wsp_state", {"select": "v", "k": "eq.bars"})
                if rows and rows[0]["v"].get("id") == key:
                    return {dot(k): v for k, v in (rows[0]["v"].get("bars") or {}).items()}
        return {}

    # ---- database
    def _post(self, table, body, conflict):
        import requests
        r = requests.post(f"{self.url}/rest/v1/{table}", headers=self._h({"Prefer": ("resolution=merge-duplicates," if conflict else "") + "return=minimal"}),
                          params={"on_conflict": conflict} if conflict else {}, data=json.dumps(body, default=str), timeout=60)
        if r.status_code >= 300:
            raise RuntimeError(f"{table} HTTP {r.status_code}: {r.text[:200]}")

    def wsp_trades(self):
        rows = self.get("wsp_trades", {"select": "*", "order": "d_open.asc,ticker.asc"})
        for r in rows:
            r["d_open"] = str(r["d_open"])[:10]; r["d_close"] = str(r["d_close"])[:10] if r.get("d_close") else None
        return rows

    def push(self, title, lines):
        """One notification: a row in push_outbox, which Terminal's push function sends to the phones that asked for it."""
        self._post("push_outbox", {"title": title, "body": "\n".join(lines)[:1800], "url": "/#tests", "source": "wsp_test"}, None)

    def save_check(self, trades, today):
        self._trades(trades); self._post("wsp_state", {"k": "today", "v": today, "updated_at": datetime.now(timezone.utc).isoformat()}, "k")

    def _trades(self, trades):
        cols = ("arm", "ticker", "d_open", "dry", "status", "fill", "qty", "stop", "stop_hist", "marks", "entry", "d_close", "exit_px", "exit_reason", "pnl", "r")
        if trades:
            self._post("wsp_trades", [dict({k: t.get(k) for k in cols}, updated_at=datetime.now(timezone.utc).isoformat()) for t in trades], "arm,ticker,d_open,dry")

    def save(self, trades, day, dry, state):
        self._trades(trades); now = datetime.now(timezone.utc).isoformat()
        self._post("wsp_days", {"d": day["d"], "dry": dry, "light": day["light"], "data": day, "updated_at": now}, "d")
        self._post("wsp_state", [{"k": k, "v": v, "updated_at": now} for k, v in state.items()], "k")

    def wsp_state(self):
        return {r["k"]: r["v"] for r in self.get("wsp_state", {"select": "k,v"})}


def shape_of(v5, vd):
    """v5: 5-minute volumes (New York time), vd: Yahoo's daily volumes. For each of the 78 bars: the volume up to its end as a part of that day's
    total, the middle one of the last 20 full sessions. Per stock, because Yahoo's 5-minute bars miss a different part of the day for each."""
    k = (v5.index.hour * 60 + v5.index.minute - 570) // 5; day = v5.index.strftime("%Y-%m-%d"); rows = []
    tot = {i.strftime("%Y-%m-%d"): float(v) for i, v in vd.dropna().items()}
    for d in sorted(set(day))[-20:]:
        on = (day == d) & (k >= 0) & (k < BARS)
        if on.sum() < BARS - 6 or not tot.get(d):
            continue                                          # a half day, today's unfinished one, or no daily volume
        a = np.zeros(BARS); a[k[on]] = np.nan_to_num(v5.values[on].astype(float)); rows.append(np.cumsum(a) / tot[d])
    return [round(float(x), 4) for x in np.median(rows, axis=0)] if len(rows) >= 8 else None


# ============================================================ the live test: one evening

def rescale(t, X, splits):
    """Yahoo's adjusted prices move back when a stock pays a dividend or splits. An open trade's levels move with them, so
    a dividend counts as return (as in the backtest) and a split changes the share count, not the result."""
    e = t["entry"]; now = X["c"][t["ticker"]].get(pd.Timestamp(t["d_open"]))
    if now is None or not np.isfinite(now) or not e.get("ref"):
        return
    k = float(now) / float(e["ref"])
    if abs(k - 1) < 1e-5:
        return
    sf = 1.0
    for d, v in (splits.get(t["ticker"]) or {}).items():
        if d > t["d_open"] and d not in (e.get("splits") or []):
            sf *= v; e.setdefault("splits", []).append(d)
    for f in ("fill", "stop"):
        t[f] = round(float(t[f]) * k, 4)
    for f in ("stop0", "target", "hh", "hc", "box_hi", "box_lo", "close"):
        if e.get(f) is not None:
            e[f] = round(float(e[f]) * k, 4)
    for r in t.get("stop_hist") or []:
        r["from"], r["to"] = round(float(r["from"]) * k, 4), round(float(r["to"]) * k, 4)
    for r in t.get("marks") or []:
        r["close"], r["stop"] = round(float(r["close"]) * k, 4), round(float(r["stop"]) * k, 4)
    t["qty"] = round(float(t["qty"]) * sf, 4); e["ref"] = round(float(now), 6)


def is_live(d, R):
    return bool(R.get("approved")) and d >= date.fromisoformat(R["start"])


def context(R, X, D, mm, extra):
    """What step() asks for beyond prices."""
    sec, (sup, iup), nd = D.sectors(), D.up(), D.next_dates()

    def earn(tk, d):
        for s in (extra["dates"].get(tk), nd.get(tk)):
            try:
                e = date.fromisoformat(str(s)[:10])
            except Exception:
                continue
            if e > d:
                return e
        if extra.get("ask") and tk in extra["ask"] and tk not in extra["asked"]:
            extra["asked"].add(tk); e = D.earnings_now(tk, d)
            if e:
                extra["dates"][tk] = e.isoformat(); return e
        return None

    def sessions_to(d, e):
        n, x = 0, d
        while x < e and n < 40:
            x += timedelta(days=1)
            if M.is_trading_day(x, mm):
                n += 1
        return n if M.is_trading_day(e, mm) else n + 1      # a report on a closed day: count the session after it

    def aplus_spy(d):
        t = pd.Timestamp(d); s = X["spy"]
        return bool(s[t] > X["spy50"][t] and s[t] > s.shift(21)[t])
    return {"never": set(R["universe"]["never"]), "earn": earn, "sessions_to": sessions_to, "sector": lambda t: sec.get(t, ("?",))[0],
            "low_after": D.low_after, "sector_up": lambda t, d: (sup.get(sec.get(t, ("?", "?"))[0]) or 0) > 0 and (iup.get(sec.get(t, ("?", "?"))[1]) or 0) > 0, "aplus_spy": aplus_spy, "names": {k: v[2] for k, v in sec.items()}}


def run(R=None, D=None, now=None, write=True, Rc=None):
    """Play every session since the last one stored, up to the latest complete one, for both books."""
    R = R or load_rules(); Rc = Rc or load_rules(CLOSE); D = D or Data(); mm = M.load_rules(s5=False); now = now or datetime.now(timezone.utc)
    et = now.astimezone(M.ET); today = et.date()
    if (et.hour, et.minute) < (16, 15):
        today -= timedelta(days=1)                         # before the close there is no new session to play
    st = D.wsp_state(); first = date.fromisoformat(R["dry_run_from"]); last = date.fromisoformat(st["last"]) if st.get("last") else first - timedelta(days=1)
    todo = [d for d in (last + timedelta(days=i) for i in range(1, (today - last).days + 1)) if M.is_trading_day(d, mm)]
    if not todo:
        return {"skipped": f"nothing new since {last}"}
    trades = D.wsp_trades(); held = {t["ticker"] for t in trades if t["status"] == "open"}
    names = D.names(R); names += sorted(held - set(names))
    m = None
    for a in range(4):                                       # Yahoo's last bar can lag the close by some minutes
        m, splits = D.bars(names, todo[-1] - timedelta(days=470))
        ok, why = complete(m, names, held, todo[-1])
        if ok:
            break
        print("[wsp] prices not complete:", why)
        if a < 3 and write:
            time.sleep(240)
    if not ok:
        raise RuntimeError(f"prices for {todo[-1]} not complete: {why}")
    shares, sh_at = share_counts(D, [t for t in m["close"].columns if t not in ("SPY", "^GSPC")], m, splits, st, today)
    cols = [t for t in m["close"].columns if t in shares and t not in ("SPY", "^GSPC")]
    spx = m["close_raw"]["^GSPC"]
    X = indicators(dict({k: m[k][cols] for k in ("open", "high", "low", "close", "close_raw", "volume")}, spy=m["close"]["SPY"], shares=pd.Series(shares)), R)
    flips = D.flips(); extra = {"dates": dict(st.get("dates") or {}), "asked": set(), "ask": None}; C = context(R, X, D, mm, extra); out = []
    for d in todo:
        ts = pd.Timestamp(d)
        if ts not in X["c"].index or not np.isfinite(X["spy"].get(ts, np.nan)):
            print(f"[wsp] {d}: SPY did not trade, a closed day the calendar does not know"); continue       # todo[-1] itself was checked by complete()
        dry = not is_live(d, R); g = flips.get(d.isoformat()) or {}
        px = float(spx.get(ts)) if ts in spx.index and np.isfinite(spx.get(ts)) else None
        light = gamma_light(px, g.get("flip"))
        ended = []
        if not dry:
            for t in trades:
                if t["dry"] and t["status"] == "open":       # the practice account ends the day the real count starts
                    t.update(status="cancelled", d_close=d.isoformat(), exit_reason="practice ended"); ended.append(t)
        rows = ready(X, ts, R, C); D_ = d.isoformat(); checks = (st.get("today") or {}).get("checks") or [] if (st.get("today") or {}).get("d") == D_ else []
        held_now = {t["ticker"] for t in trades if t["status"] == "open"}
        # earnings: ask Yahoo only for what is held, would be bought today or may be bought tomorrow, and has no date on file
        extra["ask"] = held_now | {k for k in cols if all(bool(X["checks"][q].at[ts, k]) for q in ORDER)} | {r["ticker"] for r in rows if d == todo[-1]}
        books, keep = {}, []
        for arm, rules in (("hourly", R), ("close", Rc)):
            mine = [t for t in trades if t["arm"] == arm and bool(t["dry"]) == dry and t["status"] in ("open", "closed")]; n0 = len(mine)
            for t in mine:
                if t["status"] == "open":
                    rescale(t, X, splits)
            books[arm] = step(d, X, mine, rules, light, C, enter=arm == "close")
            for t in mine[n0:]:
                t.update(arm=arm, dry=dry); t["entry"]["paid"] = t["fill"]; t["entry"]["name"] = C["names"].get(t["ticker"], t["ticker"]); trades.append(t)
            for t in mine:
                if t["d_open"] == D_ and not t["entry"].get("ref"):
                    t["entry"]["ref"] = round(float(X["c"].at[ts, t["ticker"]]), 6)
            keep += [t for t in mine if t["status"] == "open" or D_ in (t.get("d_close"), t["d_open"])]
        day = books["hourly"]; cmp = books["close"]; now_held = {t["ticker"] for t in keep if t["arm"] == "hourly" and t["status"] == "open"}
        day["log"]["entries"] = [{"ticker": t["ticker"], "px": t["entry"]["paid"], "stop": t["entry"]["stop0"], "qty": t["qty"], "at": t["entry"]["at"]} for t in keep if t["arm"] == "hourly" and t["d_open"] == D_]
        got = {e["ticker"] for e in day["log"]["entries"]}; seen = {}
        for ch in checks:
            for r in ch.get("no") or []: seen[r["ticker"]] = r["why"]
            for r in ch.get("wait") or []: seen[r["ticker"]] = "volume"
        day["log"]["skipped"] = [{"ticker": k, "why": v} for k, v in seen.items() if k not in got]
        for r in day["funnel"]:
            e = C["earn"](r["ticker"], d); r["earnings"] = e.isoformat() if e else None; r["name"] = C["names"].get(r["ticker"]); r["sector"] = C["sector"](r["ticker"]); r["bought"] = r["ticker"] in now_held or None
        day.update(dry=dry, rules=R["version"], spx=rnd(px), flip=rnd(g.get("flip")), net_B=rnd(g.get("net_B")), spy_light=spy_light(X, ts), start=R["start"],
                   spy=rnd(X["spy"][ts], 4), shares_asof=sh_at, checks=checks,
                   close={"rules": Rc["version"], "equity": cmp["equity"], "open": cmp["open"], "entries": cmp["log"]["entries"], "exits": cmp["log"]["exits"], "skipped": cmp["log"]["skipped"]})
        day["setups"] = setups(day["funnel"], {r["ticker"]: r["boxes"] for r in rows}); day["counts"] = counts(day["funnel"]); day["funnel"] = [slim(r) for r in day["funnel"]]
        state = {"last": D_, "dates": {k: v for k, v in extra["dates"].items() if v >= D_}, "shares": st.get("shares") or {}}
        if d == todo[-1]:                                    # what tomorrow's hourly checks need
            sh = D.shapes([r["ticker"] for r in rows], X["v"]); state["prep"] = {"d": D_, "spy_ok": C["aplus_spy"](d), "rows": [dict(r, shape=sh.get(r["ticker"])) for r in rows]}
        if write:
            D.save(keep + ended, day, dry, state)
        out.append(day)
    return {"sessions": [x["d"] for x in out], "days": out, "trades": trades}


def complete(m, names, held, d):
    """Is the session of d fully in? At least 97% of the names, every held one, SPY and the S&P 500, with volume."""
    if m is None:
        return False, "Yahoo sent nothing"
    ts = pd.Timestamp(d)
    if ts not in m["close"].index:
        return False, f"no bars for {d} yet"
    c, v = m["close"].loc[ts], m["volume"].loc[ts]
    miss = [t for t in names if not (np.isfinite(c.get(t, np.nan)) and float(v.get(t, 0) or 0) > 0)]
    if not all(np.isfinite(c.get(t, np.nan)) for t in ("SPY", "^GSPC")):
        return False, "SPY or the S&P 500 missing"
    if [t for t in held if t in miss]:
        return False, "held but missing: " + ", ".join(t for t in held if t in miss)
    if len(miss) > 0.03 * len(names) + 1:
        return False, f"{len(miss)} of {len(names)} names missing, e.g. " + ", ".join(miss[:5])
    return True, ""


SHARES = os.path.join(ROOT, "controls", "wsp_shares.json")


def share_counts(D, cols, m, splits, st, today, per_run=12):
    """Latest share count per name: the counts the backtest used (17 Dec 2026), refreshed from Yahoo a dozen a day, oldest
    first. A split after the count's date is applied to it. A name without one gets the ledger's market cap / price."""
    seed = json.load(open(SHARES)) if os.path.exists(SHARES) else {"asof": "2026-12-17", "shares": {}}
    known = dict(st.get("shares") or {})
    for t in cols:
        if t not in known and t in seed["shares"]:
            known[t] = [seed["shares"][t], seed["asof"]]
    led = {dot(k): v for k, v in D.ledger().items()}
    order = sorted(cols, key=lambda t: (known.get(t) or [0, ""])[1])
    for t in [t for t in order if t not in known][:40] + [t for t in order if t in known and known[t][1] < (today - timedelta(days=12)).isoformat()][:per_run]:
        try:
            n = D.shares_now(t)
        except Exception:
            n = None
        old = known.get(t)
        if n and n > 0 and not (old and not 0.5 < n / old[0] < 2 and not splits.get(t)):       # a jump without a split is a bad answer
            known[t] = [n, today.isoformat()]
    out = {}
    for t in cols:
        if t in known:
            n, at = known[t]
            for d, v in (splits.get(t) or {}).items():
                if d > at:
                    n *= v
            out[t] = n
        else:
            mc, px = float((led.get(t) or {}).get("mc") or 0), float((led.get(t) or {}).get("last") or 0)
            if mc and px:
                out[t] = mc * 1e9 / px
    st["shares"] = {t: v for t, v in known.items() if t in cols}
    return out, min((v[1] for v in known.values()), default=None)


def setups(funnel, boxes):
    """Names in a valid box whose trend passes: the next session's possible breakouts, nearest first. The buy level is the lowest top of its
    valid boxes: a shorter box inside a longer one counts when it breaks first."""
    out = []
    for r in funnel:
        bx = boxes.get(r["ticker"])
        if not bx or r.get("bought") or not r["close"]:
            continue
        n, hi, lo = min(bx, key=lambda b: b[1])
        out.append({"ticker": r["ticker"], "name": r.get("name"), "close": r["close"], "trigger": rnd(hi), "max": rnd(hi * 1.03), "low": rnd(lo), "days": int(n), "away": rnd((hi / r["close"] - 1) * 100),
                    "vol50": r.get("vol50"), "earnings": r.get("earnings"), "sector": r.get("sector")})
    return sorted(out, key=lambda r: r["away"])[:15]


def counts(funnel):
    n = {"universe": len(funnel), "trend": sum(1 for r in funnel if r["trend_ok"]), "box": sum(1 for r in funnel if r["trend_ok"] and r["next_n"]),
         "breakout": sum(1 for r in funnel if r["blocked"] not in ORDER)}
    return n


def slim(r):
    return {k: r.get(k) for k in ("ticker", "close", "rank", "blocked", "bought", "relvol", "rs", "trend_ok") if r.get(k) is not None}


# ============================================================ the live test: one hourly check

REASON = {"stop": "stop", "stop (gap)": "opened below the stop", "trail": "trailing stop", "trail (gap)": "opened below the trailing stop", "earnings": "sold before earnings"}


def check(R=None, D=None, now=None, write=True):
    """One hourly check: buy what is above its box on enough volume, list what still waits for volume, and send the notifications Gabriel
    asked for (28 Dec 2026): one at the first check of the day, then only for a buy or an order that starts waiting."""
    R = R or load_rules(); D = D or Data(); mm = M.load_rules(s5=False); et = (now or datetime.now(timezone.utc)).astimezone(M.ET); d = et.date(); mins = et.hour * 60 + et.minute
    if not M.is_trading_day(d, mm) or d < date.fromisoformat(R["dry_run_from"]) or not 600 <= mins < 955:
        return {"skipped": "outside the hourly checks (10:00 to 15:55 New York time)"}
    st = D.wsp_state(); today = st.get("today") or {}
    if today.get("d") != d.isoformat():
        today = {"d": d.isoformat(), "checks": [], "told": []}
    if any(c["at"].split(":")[0] == str(et.hour) for c in today["checks"]):
        return {"skipped": f"the {et.hour}:00 check is done"}
    prep = st.get("prep") or {}; dry = not is_live(d, R); label = f"{et.hour}:{et.minute:02d}"; prev = M.prev_trading_day(d, mm)
    book = [t for t in D.wsp_trades() if t["arm"] == "hourly" and bool(t["dry"]) == dry and t["status"] in ("open", "closed")]
    rows = prep.get("rows") or [] if prep.get("d") == prev.isoformat() else []; op = [t for t in book if t["status"] == "open"]
    bars = {k: v for k, v in D.live(sorted({r["ticker"] for r in rows} | {t["ticker"] for t in op})).items() if v.get("day") == d.isoformat() and v.get("m")}
    spx = bars.get("^GSPC")
    if spx and mins - spx["m"][-1] > 25 and today["checks"]:
        return {"skipped": "the US market has closed early"}
    if not spx or mins - spx["m"][-1] > 25:
        raise RuntimeError("today's prices did not come in, so nothing was checked")
    flip = (D.flips().get(d.isoformat()) or {}).get("flip"); light = gamma_light(spx["px"], flip)
    now_ = [so_far(t, bars.get(t["ticker"]), d, R) for t in book]; last = lambda t: (bars.get(t["ticker"]) or {}).get("px") or (t["marks"][-1]["close"] if t["marks"] else t["fill"])
    cash, eq = balance(now_, last, R); C = context(R, None, D, mm, {"dates": dict(st.get("dates") or {}), "asked": set(), "ask": None})
    quotes = {r["ticker"]: (bars[r["ticker"]]["px"], pace_of(bars[r["ticker"]], mins, r.get("shape"))) for r in rows if r["ticker"] in bars}
    new, wait, no = hourly(d, label, quotes, rows, now_, cash, eq, R, light, C, bool(prep.get("spy_ok")))
    for t in new:
        t.update(arm="hourly", dry=dry); t["entry"].update(min=mins, paid=t["fill"], name=C["names"].get(t["ticker"], t["ticker"]))
    miss = [r["ticker"] for r in rows if r["ticker"] not in bars]
    ch = {"at": label, "light": light, "spx": rnd(spx["px"]), "flip": rnd(flip), "looked": len(quotes), "missing": miss, "wait": wait, "no": no,
          "new": [{"ticker": t["ticker"], "px": t["fill"], "stop": t["stop"], "qty": t["qty"]} for t in new], "stale": not rows and prep.get("d") != prev.isoformat()}
    first = not today["checks"]; fresh = [w for w in wait if w["ticker"] not in today["told"]]
    msg = first_message(ch, rows, quotes, book, prev, eq, sum(1 for t in now_ if t["status"] == "open") + len(new), dry, R) if first else later_message(ch["new"], fresh, dry, R)
    today["checks"].append(ch); today["told"] += [w["ticker"] for w in fresh]; today["eq"] = round(eq, 2); today["dry"] = dry
    if write:
        D.save_check(new, today)
        if msg:
            D.push(*msg)
    return {"check": ch, "message": msg, "new": new}


def _tag(dry):
    return "WSP practice" if dry else "WSP test"


def _buys(new):
    return [f"Bought {t['ticker']} at {t['px']:.2f}, stop {t['stop']:.2f}." for t in new]


def _waits(wait, R):
    return [f"{w['ticker']} is waiting to be filled: {w['px']:.2f}, above its box at {w['box_hi']:.2f}, but volume is {w['relvol'] or 0:.1f}x normal and it needs {R['entry']['vol_min_x']}x." for w in wait]


def _title(new, wait):
    a = f"bought {new[0]['ticker']}" if len(new) == 1 else f"{len(new)} bought" if new else ""
    b = f"{wait[0]['ticker']} waiting to be filled" if len(wait) == 1 else f"{len(wait)} orders waiting" if wait else ""
    return ", ".join(x for x in (a, b) if x)


def first_message(ch, rows, quotes, book, prev, eq, n_open, dry, R):
    """The one message of every trading day."""
    g = {"POSITIVE": "gamma positive", "NEGATIVE": "gamma negative"}.get(ch["light"], "no gamma reading"); L = []
    if ch["light"]:
        L.append(f"SPX {ch['spx']:,.0f} is {'above' if ch['light'] == 'POSITIVE' else 'below'} the flip at {ch['flip']:,.0f}: " + ("new buys allowed." if ch["light"] == "POSITIVE" else "it buys only if SPX gets back above it."))
    else:
        L.append("This morning's gamma flip is missing, so it buys nothing new today.")
    if ch["stale"]:
        L.append("Last evening's run is missing, so there is no list of stocks to check today.")
    L += _buys(ch["new"]) + _waits(ch["wait"], R)
    if ch["light"] == "POSITIVE":
        busy = {t["ticker"] for t in book if t["status"] == "open"} | {x["ticker"] for k in ("new", "wait", "no") for x in ch[k]}
        near = sorted(((min(b[1] for b in r["boxes"]) / quotes[r["ticker"]][0] - 1, r["ticker"], min(b[1] for b in r["boxes"])) for r in rows if r["ticker"] in quotes and r["ticker"] not in busy))[:3]
        if near:
            L.append("Closest to a buy: " + ", ".join(f"{t} above {h:.2f} ({a * 100:.1f}% away)" for a, t, h in near) + ".")
    L += [f"Sold {t['ticker']} on {prev.strftime('%a')}: {REASON.get(t['exit_reason'], t['exit_reason'])}, {float(t['r']):+.1f}R." for t in book if t["status"] == "closed" and t.get("d_close") == prev.isoformat()]
    ret = (eq / float(R["account"]["start_usd"]) - 1) * 100; L.append(f"{n_open} open, account ${eq:,.0f} ({ret:+.1f}%).")
    more = _title(ch["new"], ch["wait"]); return f"{_tag(dry)} · {g}" + (f", {more}" if more else ""), L


def later_message(new, wait, dry, R):
    return (f"{_tag(dry)} · {_title(new, wait)}", _buys(new) + _waits(wait, R)) if new or wait else None


def main():
    D = Data(); hour = sys.argv[1:] == ["check"]; lane = "wsp_check" if hour else "wsp_test"
    if not D.ok():
        print("[wsp] no Supabase credentials: skipped"); return
    try:
        r = check(D=D) if hour else run(D=D)
    except Exception as e:
        D.heartbeat(lane, False, f"{type(e).__name__}: {e}"); raise
    if hour:
        c = r.get("check"); note = r.get("skipped") or f"{c['at']} {c['light'] or 'no light'}: {c['looked']} stocks, {len(c['new'])} bought, {len(c['wait'])} waiting" + (f", no price for {', '.join(c['missing'][:5])}" if c["missing"] else "")
        ok = bool(c and c["light"] and not c["stale"]) if c else True
    else:
        note = r.get("skipped") or " · ".join(f"{x['d']} {x['light'] or 'no light'}: {len(x['log']['entries'])} in, {len(x['log']['exits'])} out, {x['open']} open, ${x['equity']:,.0f}, at the close ${x['close']['equity']:,.0f}" for x in r["days"])
        ok = all(x["light"] for x in r.get("days", []))
    print("[wsp]", note)
    if not (hour and r.get("skipped")):
        D.heartbeat(lane, ok, note)


if __name__ == "__main__":
    main()
