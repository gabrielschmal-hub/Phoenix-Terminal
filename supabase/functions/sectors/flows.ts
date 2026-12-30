// Where money moves between sectors (30 Dec 2026, Gabriel: "this can help us in identifying where money is going in and out").
//
// Two lists from TradingView's screener, one request each: every US sector ETF with its size and the money that went in or out, and the 503 stocks of the S&P 500 with
// their returns. Before this only State Street's 11 funds were read; in the same week its technology fund took money in while all technology ETFs together lost some.
// Left out: leveraged and inverse funds (trading tools), foreign listings, and gold and silver miners (they follow gold, not the materials sector).
// No network and no database in here, so tests/sectors_lab.mjs runs it as it is.
export const FOCUS: Record<string, string> = { "Information technology": "XLK", "Health care": "XLV", "Real estate": "XLRE", "Energy": "XLE", "Financials": "XLF", "Industrials": "XLI", "Materials": "XLB", "Utilities": "XLU", "Consumer discretionary": "XLY", "Communication services": "XLC", "Consumer staples": "XLP" };
const FC = ["name", "aum", "fund_flows.1M", "fund_flows.3M", "fund_flows.YTD", "fund_flows.1Y", "shares_outstanding", "nav", "focus.tr", "niche.tr", "leverage.tr"], SC = ["name", "Perf.W", "Perf.1M", "Perf.3M", "close", "SMA50"];
export const ASK = {
  funds: { filter: [{ left: "typespecs", operation: "has", right: ["etf"] }, { left: "category.tr", operation: "equal", right: "Sector" }, { left: "leverage.tr", operation: "equal", right: "Non-leveraged" }], options: { lang: "en" }, symbols: { query: { types: ["fund"] } }, columns: FC, sort: { sortBy: "aum", sortOrder: "desc" }, range: [0, 700] },
  stocks: { symbols: { symbolset: ["SYML:SP;SPX"] }, options: { lang: "en" }, columns: SC, range: [0, 600] },
  spy: { symbols: { tickers: ["AMEX:SPY"] }, columns: SC },
};
type Scan = { data?: { s: string; d: unknown[] }[] };
const rows = (j: Scan, C: string[]) => (j?.data ?? []).map((x) => ({ s: x.s, ...Object.fromEntries(C.map((c, i) => [c, x.d[i]])) } as Record<string, unknown> & { s: string }));
const n = (v: unknown) => typeof v === "number" && isFinite(v) ? v : 0;

export type Money = { n: number; a: number; m1: number; m3: number; y: number; y1: number; w1: number | null };
export type Shares = Record<string, [string, number, number]>;          // fund: sector, shares, value per share
export function funds(j: Scan): { f: Record<string, Money>; sh: Shares } {
  const f: Record<string, Money> = {}, sh: Shares = {};
  for (const r of rows(j, FC)) { const k = FOCUS[String(r["focus.tr"])]; if (!k || r["leverage.tr"] !== "Non-leveraged" || /^OTC/i.test(r.s) || /^(gold|silver|precious)/i.test(String(r["niche.tr"] ?? "")) || !(n(r.aum) > 0)) continue;
    const z = f[k] ??= { n: 0, a: 0, m1: 0, m3: 0, y: 0, y1: 0, w1: null }; z.n++; z.a += n(r.aum); z.m1 += n(r["fund_flows.1M"]); z.m3 += n(r["fund_flows.3M"]); z.y += n(r["fund_flows.YTD"]); z.y1 += n(r["fund_flows.1Y"]);
    if (n(r.shares_outstanding) > 0 && n(r.nav) > 0) sh[String(r.name)] = [k, n(r.shares_outstanding), n(r.nav)]; }
  const thin = Object.values(FOCUS).filter((k) => !f[k] || f[k].n < 4 || f[k].a < 5e9); if (thin.length) throw new Error("too few funds for " + thin.join(" ")); if (!Object.values(f).some((z) => z.m1)) throw new Error("no flows in the list");
  for (const z of Object.values(f)) for (const k of ["a", "m1", "m3", "y", "y1"] as const) z[k] = Math.round(z[k]); return { f, sh };
}
/* a week isn't in the list: it comes from our own share counts of a week ago. A split changes the count without money moving */
export function week(f: Record<string, Money>, now: Shares, then: Shares): void {
  const s: Record<string, number> = {}, c: Record<string, number> = {}; for (const t in now) { const a = then[t], b = now[t]; if (!a) continue; const k = b[1] / a[1]; if ((k > 1.4 || k < .72) && Math.abs(k * b[2] / a[2] - 1) < .15) continue; s[b[0]] = (s[b[0]] ?? 0) + (b[1] - a[1]) * b[2]; c[b[0]] = (c[b[0]] ?? 0) + b[1] * b[2]; }
  for (const k in f) f[k].w1 = c[k] > f[k].a * .7 ? Math.round(s[k]) : null;
}

export type Breadth = { n: number; w1: number; m1: number; m3: number; s50: number; top: [string, number][]; low: [string, number][] };
/* how many of a sector's companies beat the S&P 500: one or two giants can carry a fund, they can't carry this */
export function breadth(j: Scan, spy: Scan, place: Record<string, string>): { b: Record<string, Breadth>; m: Record<string, number> } {
  const S = rows(spy, SC)[0], L = rows(j, SC).filter((r) => r.name !== "GOOGL"), b: Record<string, Breadth> = {}, G: Record<string, typeof L> = {}; if (!S || L.length < 480 || L.length > 520) throw new Error(`${L.length} stocks in the S&P 500 list`);
  let out = 0; for (const r of L) { const k = place[String(r.name)]; if (!k) { out++; continue; } (G[k] ??= []).push(r); } if (out > 25) throw new Error(`${out} stocks without a sector`);
  for (const k in G) { const A = G[k], ahead = (c: string) => A.filter((r) => n(r[c]) > n(S[c])).length, o = [...A].sort((p, q) => n(q["Perf.1M"]) - n(p["Perf.1M"])).map((r) => [String(r.name), +n(r["Perf.1M"]).toFixed(1)] as [string, number]); b[k] = { n: A.length, w1: ahead("Perf.W"), m1: ahead("Perf.1M"), m3: ahead("Perf.3M"), s50: A.filter((r) => n(r.close) > n(r.SMA50)).length, top: o.slice(0, 3), low: o.slice(-2).reverse() }; }
  return { b, m: { w1: n(S["Perf.W"]), m1: n(S["Perf.1M"]), m3: n(S["Perf.3M"]) } };
}
