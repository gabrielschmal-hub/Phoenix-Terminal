// Yahoo's option answer -> Phoenix's chain rows. Pure functions, tested in tests/test_option_close.mjs.
// Same maths as phoenix.py (_yahoo_chain_fetch, _last_trade_smile, _smile_at, compute_greeks at r = 0).
export type Row = [string, "C" | "P", number, number, number, number, number, number];   // expiry, cp, K, OI, iv, gamma, bid, ask
// deno-lint-ignore no-explicit-any
export type Exp = { expirationDate: number; calls?: any[]; puts?: any[] };
type Got = { K: number; cp: "C" | "P"; oi: number; iv: number; bid: number; ask: number; last: number; fresh: boolean };

const ncdf = (x: number) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
export function price(S: number, K: number, T: number, v: number, cp: string) {
  const s = v * Math.sqrt(T), d1 = (Math.log(S / K) + 0.5 * s * s) / s, d2 = d1 - s;
  return cp === "C" ? S * ncdf(d1) - K * ncdf(d2) : K * ncdf(-d2) - S * ncdf(-d1);
}
export function gamma(S: number, K: number, T: number, v: number) {
  if (!(v > 0) || !(T > 0)) return 0;
  const s = v * Math.sqrt(T), d1 = (Math.log(S / K) + 0.5 * s * s) / s;
  return Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) / (S * s);
}
export function ivFrom(S: number, K: number, T: number, px: number, cp: string) {
  if (!(px > Math.max(cp === "C" ? S - K : K - S, 0) + 0.005) || !(T > 0)) return 0;
  let lo = 0.01, hi = 5;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (price(S, K, T, m, cp) > px) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
// the vol curve of one expiry from its last trades, for contracts without a two-sided quote
export function smile(cs: Got[], S: number, T: number): [number, number][] {
  const pts = (freshOnly: boolean) => {
    const by = new Map<number, number[]>();
    for (const c of cs) {
      if ((freshOnly && !c.fresh) || !(c.last >= 0.03)) continue;
      if (!(c.cp === "C" ? c.K >= S : c.K <= S) && Math.abs(c.K / S - 1) > 0.02) continue;
      const v = ivFrom(S, c.K, T, c.last, c.cp);
      if (v > 0.03 && v < 4) by.set(c.K, [...(by.get(c.K) || []), v]);
    }
    const p = [...by].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length] as [number, number]).sort((a, b) => a[0] - b[0]);
    return p.filter(([, v], i) => { const w = p.slice(Math.max(0, i - 3), i + 4).map((x) => x[1]).sort((a, b) => a - b), n = w.length,
      m = n % 2 ? w[(n - 1) / 2] : (w[n / 2 - 1] + w[n / 2]) / 2; return n < 4 || Math.abs(v / m - 1) <= 0.25; });
  };
  const a = pts(true);
  return a.length >= 4 ? a : pts(false);
}
export function smileAt(sm: [number, number][], K: number) {
  if (!sm.length) return 0;
  if (K <= sm[0][0]) return sm[0][1];
  if (K >= sm[sm.length - 1][0]) return sm[sm.length - 1][1];
  const i = sm.findIndex((x) => x[0] >= K), [a, x] = sm[i - 1], [b, y] = sm[i];
  return x + (y - x) * (K - a) / (b - a);
}
// the forward price the options themselves imply (put-call parity on the strikes nearest the price). Vols taken from the forward
// carry interest and dividends; vols taken from the spot were 2-3 points too high on calls and too low on puts (COST, 28 Dec).
export function forward(cs: Got[], S: number) {
  const by = new Map<number, { C?: number; P?: number }>();
  for (const c of cs) if (c.bid > 0 && c.ask >= c.bid && Math.abs(c.K / S - 1) <= 0.06) by.set(c.K, { ...(by.get(c.K) || {}), [c.cp]: (c.bid + c.ask) / 2 });
  const f = [...by].filter(([, v]) => v.C !== undefined && v.P !== undefined).sort((a, b) => Math.abs(a[0] - S) - Math.abs(b[0] - S)).slice(0, 7)
    .map(([k, v]) => k + v.C! - v.P!).sort((a, b) => a - b);
  if (f.length < 2) return S;
  const m = f.length % 2 ? f[(f.length - 1) / 2] : (f[f.length / 2 - 1] + f[f.length / 2]) / 2;
  return Math.abs(m / S - 1) <= 0.05 ? m : S;
}
const r = (x: number, k: number) => Math.round(x * k) / k;

export function chainRows(exps: Exp[], S: number, ts: number, band = 0.35): Row[] {
  const day = new Date(ts * 1000).toISOString().slice(0, 10), out: Row[] = [];
  for (const o of exps) {
    const e = new Date(o.expirationDate * 1000).toISOString().slice(0, 10), T = Math.max((o.expirationDate + 21 * 3600 - ts) / 86400, 0.5) / 365;
    const got: Got[] = [];
    for (const [list, cp] of [[o.calls || [], "C"], [o.puts || [], "P"]] as [any[], "C" | "P"][]) for (const c of list) {
      const K = +c.strike; if (!(K > 0) || Math.abs(K / S - 1) > band) continue;
      got.push({ K, cp, oi: Math.trunc(+c.openInterest || 0), iv: +c.impliedVolatility || 0, bid: +c.bid || 0, ask: +c.ask || 0, last: +c.lastPrice || 0,
        fresh: c.lastTradeDate ? new Date(c.lastTradeDate * 1000).toISOString().slice(0, 10) >= day : false });
    }
    // one vol per strike, from the mid of the out-of-the-money side; strikes without one read the curve those mids make. Only an expiry
    // with fewer than 4 such strikes falls back to Yahoo's own vol, then to the curve of the last trades
    const F = forward(got, S), mid = new Map<number, number>();
    for (const g of got) if (g.bid > 0 && g.ask >= g.bid && (g.cp === "C" ? g.K >= F : g.K < F)) { const v = ivFrom(F, g.K, T, (g.bid + g.ask) / 2, g.cp); if (v > 0.01 && v < 4.9) mid.set(g.K, v); }
    const curve = [...mid].sort((a, b) => a[0] - b[0]) as [number, number][], sm = smile(got, S, T);
    for (const g of got) {
      if (g.oi <= 0) continue;
      const iv = mid.get(g.K) || (curve.length >= 4 ? smileAt(curve, g.K) : 0) || (g.bid > 0 && g.ask >= g.bid && g.iv >= 0.02 ? g.iv : 0) || smileAt(sm, g.K);
      out.push([e, g.cp, g.K, g.oi, r(iv, 1e4), r(gamma(S, g.K, T, iv), 1e6), r(g.bid, 100), r(g.ask, 100)]);
    }
  }
  return out;
}
// share of the contracts a trade could use that carry an asking price: monthly expiries 10 to 100 days out (every expiry when there is no
// monthly), at or out of the money, strike within 10% of the price. Overnight on trading days this is close to 0.
const monthly = (e: string) => { const d = new Date(e + "T00:00:00Z"); return d.getUTCDay() === 5 && d.getUTCDate() >= 15 && d.getUTCDate() <= 21; };
export function nearQuoted(rows: Row[], S: number, ts: number) {
  const near = rows.filter((x) => { const d = (Date.parse(x[0] + "T00:00:00Z") / 1000 - ts) / 86400, u = x[2] / S - 1; return d >= 10 && d <= 100 && Math.abs(u) <= 0.10 && (x[1] === "C" ? u >= -0.02 : u <= 0.02); });
  const mon = near.filter((x) => monthly(x[0])), m = mon.length ? mon : near;
  return m.length ? r(m.filter((x) => x[7] > 0 && x[7] >= x[6]).length / m.length, 1000) : 0;
}
