// Where money moves between sectors (30 Dec 2026, Gabriel: "this can help us in identifying where money is going in and out").
//
// Two lists from TradingView's screener, one request each: every US sector ETF with its size and the money that went in or out, and the 503 stocks of the S&P 500 with
// their returns. Before this only State Street's 11 funds were read; they are about a third of the money in sector ETFs.
// Left out: leveraged and inverse funds (trading tools), foreign listings, and gold and silver miners (they follow gold, not the materials sector).
// What it can't do (checked 30 Dec against etf.com, ETFdb and ETF Action): the dollars are right, all 33 directions (11 sectors, 1M, 3M, this year) match ETF Action's, and XLF's month is
// the sum of the four weeks etf.com published. But one fund can carry a sector (XLF was all of Financials' outflow, the other 30 funds took money in), and big funds swap billions in and out
// around a rebalance for tax reasons (SOXX: +$2.3B and then -$5.0B within two weeks of December). So: no one-week money, and a sector only counts when it holds without its biggest fund.
// No network and no database in here, so tests/sectors_lab.mjs runs it as it is.
export const FOCUS: Record<string, string> = { "Information technology": "XLK", "Health care": "XLV", "Real estate": "XLRE", "Energy": "XLE", "Financials": "XLF", "Industrials": "XLI", "Materials": "XLB", "Utilities": "XLU", "Consumer discretionary": "XLY", "Communication services": "XLC", "Consumer staples": "XLP" };
const FC = ["name", "aum", "fund_flows.1M", "fund_flows.3M", "fund_flows.YTD", "fund_flows.1Y", "nav", "focus.tr", "niche.tr", "leverage.tr"], SC = ["name", "Perf.1M", "Perf.3M", "close", "SMA50"];
export const ASK = {
  funds: { filter: [{ left: "typespecs", operation: "has", right: ["etf"] }, { left: "category.tr", operation: "equal", right: "Sector" }, { left: "leverage.tr", operation: "equal", right: "Non-leveraged" }], options: { lang: "en" }, symbols: { query: { types: ["fund"] } }, columns: FC, sort: { sortBy: "aum", sortOrder: "desc" }, range: [0, 1500] },
  stocks: { symbols: { symbolset: ["SYML:SP;SPX"] }, options: { lang: "en" }, columns: SC, range: [0, 600] },
  spy: { symbols: { tickers: ["AMEX:SPY"] }, columns: SC },
};
type Scan = { data?: { s: string; d: unknown[] }[] };
const rows = (j: Scan, C: string[]) => (j?.data ?? []).map((x) => ({ s: x.s, ...Object.fromEntries(C.map((c, i) => [c, x.d[i]])) } as Record<string, unknown> & { s: string }));
const n = (v: unknown) => typeof v === "number" && isFinite(v) ? v : 0;

/* o: per period the one fund that carries most of the sector's total, as [fund, its flow, its size]. Without it the page can tell "the sector" from "one fund" */
export type Per = "m1" | "m3" | "y" | "y1"; const PER: [Per, string][] = [["m1", "fund_flows.1M"], ["m3", "fund_flows.3M"], ["y", "fund_flows.YTD"], ["y1", "fund_flows.1Y"]];
export type Money = { n: number; a: number; m1: number; m3: number; y: number; y1: number; o: Record<Per, [string, number, number] | null> };
export function funds(j: Scan): { f: Record<string, Money>; nav: Record<string, number> } {
  const f: Record<string, Money> = {}, nav: Record<string, number> = {}, G: Record<string, ReturnType<typeof rows>> = {};
  for (const r of rows(j, FC)) { const k = FOCUS[String(r["focus.tr"])]; if (!k || r["leverage.tr"] !== "Non-leveraged" || /^OTC/i.test(r.s) || /^(gold|silver|precious)/i.test(String(r["niche.tr"] ?? "")) || !(n(r.aum) > 0)) continue; (G[k] ??= []).push(r); if (String(r.name) === k && n(r.nav) > 0) nav[k] = n(r.nav); }
  for (const k in G) { const A = G[k], z = f[k] = { n: A.length, a: Math.round(A.reduce((s, r) => s + n(r.aum), 0)), m1: 0, m3: 0, y: 0, y1: 0, o: { m1: null, m3: null, y: null, y1: null } } as Money;
    for (const [q, c] of PER) { const t = A.reduce((s, r) => s + n(r[c]), 0), b = [...A].sort((x, y) => (n(y[c]) - n(x[c])) * Math.sign(t))[0]; z[q] = Math.round(t); if (t) z.o[q] = [String(b.name), Math.round(n(b[c])), Math.round(n(b.aum))]; } }
  const thin = Object.values(FOCUS).filter((k) => !f[k] || f[k].n < 4 || f[k].a < 5e9); if (thin.length) throw new Error("too few funds for " + thin.join(" ")); if (!Object.values(f).some((z) => z.m1)) throw new Error("no flows in the list");
  return { f, nav };
}
/* the list has no date: a fund's value per share is its close of that day, so the day whose closes fit State Street's 11 funds is the day the money is counted up to */
export function upTo(nav: Record<string, number>, cl: Record<string, number[]>, dates: string[]): string | null {
  let best: [number, string] | null = null; for (let q = 1; q <= Math.min(10, dates.length); q++) { const E = Object.keys(nav).map((k) => cl[k]?.length >= q ? Math.abs(cl[k][cl[k].length - q] / nav[k] - 1) : NaN).filter((v) => isFinite(v)).sort((a, b) => a - b); if (E.length < 8) continue; const m = E[E.length >> 1]; if (!best || m < best[0]) best = [m, dates[dates.length - q]]; }
  return best && best[0] < .0015 ? best[1] : null;
}

export type Breadth = { n: number; m1: number; m3: number; s50: number; top: [string, number][]; low: [string, number][] };
/* how many of a sector's companies beat the S&P 500: one or two giants can carry a fund, they can't carry this */
export function breadth(j: Scan, spy: Scan, place: Record<string, string>): { b: Record<string, Breadth>; m: Record<string, number> } {
  const S = rows(spy, SC)[0], L = rows(j, SC).filter((r) => r.name !== "GOOGL"), b: Record<string, Breadth> = {}, G: Record<string, typeof L> = {}; if (!S || L.length < 480 || L.length > 520) throw new Error(`${L.length} stocks in the S&P 500 list`);
  let out = 0; for (const r of L) { const k = place[String(r.name)]; if (!k) { out++; continue; } (G[k] ??= []).push(r); } if (out > 25) throw new Error(`${out} stocks without a sector`);
  for (const k in G) { const A = G[k], ahead = (c: string) => A.filter((r) => n(r[c]) > n(S[c])).length, o = [...A].sort((p, q) => n(q["Perf.1M"]) - n(p["Perf.1M"])).map((r) => [String(r.name), +n(r["Perf.1M"]).toFixed(1)] as [string, number]); b[k] = { n: A.length, m1: ahead("Perf.1M"), m3: ahead("Perf.3M"), s50: A.filter((r) => n(r.close) > n(r.SMA50)).length, top: o.slice(0, 3), low: o.slice(-2).reverse() }; }
  return { b, m: { m1: n(S["Perf.1M"]), m3: n(S["Perf.3M"]) } };
}
