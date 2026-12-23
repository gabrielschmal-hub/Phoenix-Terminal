// Dealer levels from one option chain: gamma flip, support and resistance walls, expected move and the per-strike profile.
// A line-for-line port of Phoenix's MME method (phoenix.py: mme_flip_net, mme_walls, _stock_grid, _mme_compute_from_chains),
// so a stock outside the morning map gets the same numbers it would get on it. Pure: no network, no clock.
//   flip   the price where total dealer gamma, re-priced at that price, changes sign (0.6-1.4x sweep, 200 points, nearest to spot)
//   walls  the closest round strike within 15% holding at least 25% of that side's largest gamma
//   ok     only when the chain passes Phoenix's floors for a single stock (GEX_STOCKS: 10 strikes, 20,000 open interest, 500 puts)

export type ChainRow = [string, number, string, number | null, number | null, number | null, number, number | null, number | null, number | null];
type C = { exp: string; cp: string; K: number; oi: number; iv: number; g: number };

const day = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
export function busdays(a: string, b: string) {      // business days in [a, b), weekends only
  let n = 0; const e = day(b);
  for (let t = day(a); t < e; t += 864e5) { const w = new Date(t).getUTCDay(); if (w && w < 6) n++; }
  return n;
}
export const stockGrid = (s: number) => s < 25 ? 0.5 : s < 100 ? 1 : s < 250 ? 2.5 : s < 1000 ? 5 : 10;

export function flipNet(cs: C[], spot: number, today: string, lo = 0.6, hi = 1.4, n = 200) {
  const T: Record<string, number> = {}, pre: number[][] = [];
  for (const c of cs) {
    if (!(c.iv > 0)) continue;
    const t = T[c.exp] ??= Math.max(busdays(today, c.exp), 1) / 262, a = 1 / (c.iv * Math.sqrt(t));
    pre.push([a, a * (-Math.log(c.K) + 0.5 * c.iv * c.iv * t), (c.cp === "C" ? c.oi : -c.oi) * a]);
  }
  if (!pre.length) return { flip: null as number | null, net: 0 };
  const curve = (L: number) => { const ln = Math.log(L); let s = 0; for (const [a, c2, w] of pre) { const d = ln * a + c2; s += w * Math.exp(-0.5 * d * d); } return s * L * 0.3989422804014327; };
  const step = (hi - lo) * spot / (n - 1), X: number[] = []; let pL: number | null = null, pG = 0;
  for (let i = 0; i < n; i++) {
    const L = lo * spot + i * step, g = curve(L);
    if (pL !== null && ((pG < 0 && g > 0) || (pG > 0 && g < 0) || (g === 0 && pG !== 0))) {
      if (g === 0) X.push(L);
      else { const [Kn, gn, Kp, gp] = pG < 0 ? [pL, pG, L, g] : [L, g, pL, pG]; X.push(Kp - (Kp - Kn) * gp / (gp - gn)); }
    }
    pL = L; pG = g;
  }
  return { flip: X.length ? X.reduce((a, b) => Math.abs(b - spot) < Math.abs(a - spot) ? b : a) : null, net: curve(spot) / 1e9 };
}

export function walls(cs: C[], spot: number, grid: number, prox = 0.15) {
  const agg = new Map<number, { c: number; p: number; co: number; po: number }>();
  for (const c of cs) {
    let a = agg.get(c.K); if (!a) agg.set(c.K, a = { c: 0, p: 0, co: 0, po: 0 });
    const d = c.g * c.oi * 100 * spot * spot * 0.01;
    if (c.cp === "C") { a.c += d; a.co += c.oi; } else { a.p -= d; a.po += c.oi; }
  }
  const m = spot * 0.0025, pr = spot * prox, on = (k: number) => Math.abs(k - Math.round(k / grid) * grid) < 1e-6;
  const side = (put: boolean) => {
    const v = (k: number) => put ? -agg.get(k)!.p : agg.get(k)!.c;
    const t = [...agg.keys()].filter((k) => on(k) && v(k) > 0 && (put ? k >= spot - pr && k <= spot - m : k >= spot + m && k <= spot + pr)).sort((a, b) => v(b) - v(a));
    if (!t.length) return { top: null as number | null, tiered: [] as number[] };
    const q = t.filter((k) => v(k) >= 0.25 * v(t[0]));
    return { top: q.reduce((a, b) => Math.abs(b - spot) < Math.abs(a - spot) ? b : a), tiered: t.slice(0, 3) };
  };
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  const profile = [...agg.keys()].sort((a, b) => a - b).filter((k) => Math.abs(k / spot - 1) <= 0.10)
    .map((k) => { const a = agg.get(k)!; return { strike: k, call_gex_B: r4(a.c / 1e9), put_gex_B: r4(a.p / 1e9) }; });
  let oi = 0, po = 0; for (const a of agg.values()) { oi += a.co + a.po; po += a.po; }
  return { call: side(false), put: side(true), profile, strikes: agg.size, oi, po };
}

/** today: YYYYMMDD in New York. Rows: strikes within 35% of spot, any expiry after today up to 180 days. */
export function levels(rows: ChainRow[], spot: number, today: string) {
  const end = day(today) + 180 * 864e5, cs: C[] = [];
  for (const [exp, K, cp, , , iv, oi, , g] of rows) if (exp > today && day(exp) <= end && oi > 0 && Math.abs(K / spot - 1) <= 0.35) cs.push({ exp, cp, K, oi, iv: iv || 0, g: g || 0 });
  const w = walls(cs, spot, stockGrid(spot)), f = flipNet(cs, spot, today);
  const thin = cs.length < 20 || w.strikes < 10 || w.oi < 20000 || w.po < 500;
  let em: number | null = null;
  for (const e of [...new Set(cs.map((c) => c.exp))].sort()) if (busdays(today, e) >= 3) {
    const near = cs.filter((c) => c.exp === e && c.iv > 0);
    if (near.length) em = spot * near.reduce((a, b) => Math.abs(b.K - spot) < Math.abs(a.K - spot) ? b : a).iv * Math.sqrt(1 / 252);
    break;
  }
  const r2 = (x: number | null) => x === null ? null : Math.round(x * 100) / 100;
  return { ok: !thin, why: thin ? "too few options trade" : null, spot, flip: r2(f.flip), net_gex_B: r2(f.net), support: w.put.top, resist: w.call.top,
    support_tiered: w.put.tiered, resist_tiered: w.call.tiered, em: r2(em), contracts: cs.length, oi: w.oi, profile: thin ? [] : w.profile };
}
