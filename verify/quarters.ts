// A company's quarters out of the SEC's company facts (1 Jan 2027). Used by sec_data and sec_data_fin (the financials table) and tk_extra (the earnings
// screen), so the two can never disagree. What the first readers got wrong, and what this one does:
//   - a fiscal quarter can have 16 or 17 weeks (Costco, PepsiCo, Kroger, AutoZone); only 80-100 days counted, so one quarter a year was lost
//   - the SEC's own file can lack a whole report (Dow, June 2026); that quarter is the year so far minus the quarters around it
//   - a full year is taken from the annual report only: Comfort Systems repeated 2025 in a later filing with one quarter's number in it
//   - a difference uses both numbers as they stood when the later one was filed: S&P Global and Honeywell restated 2025 after a spin-off
//   - a "quarter" that holds the full year's number is a slip in the filing (L3Harris, two years running) and is worked out instead
//   - each label is read on its own before they are joined, so a year under one label never loses nine months of another
//   - a bank's fees are not its revenue (American Express, Huntington, SoFi): revenue after interest expense comes first
export type Fact = { start?: string; end: string; val: number; filed: string; form: string };
type Per = { s: number; e: number; end: string; w: Fact[] };                       // one period; w = its versions, oldest filing first
export type Qtr = Per & { val: number; x: boolean };                                // x = worked out, not reported as a quarter
export type Quarters = Map<string, Qtr>;

const dayMemo = new Map<string, number>();
const day = (d: string) => { let n = dayMemo.get(d); if (n === undefined) { if (dayMemo.size > 20000) dayMemo.clear(); dayMemo.set(d, n = Date.parse(d) / 864e5); } return n; };
const iso = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10), isQ = (n: number) => n >= 75 && n <= 121, len = (p: { s: number; e: number }) => p.e - p.s;
const asOf = (w: Fact[], filed: string) => (w.filter((f) => f.filed <= filed).pop() ?? w[0]).val, latest = (p: Per) => p.w[p.w.length - 1];
const FORM = /^(10-Q|10-K|20-F|40-F|6-K)/, YEARLY = /^(10-K|20-F|40-F)/;

export const factList = (g: any, name: string, unit = "USD", since = ""): Fact[] => ((g?.[name]?.units?.[unit] ?? []) as Fact[]).filter((x) => x.end >= since && typeof x.val === "number" && FORM.test(x.form || ""));
function periods(list: Fact[]): Per[] {
  const by = new Map<string, Per>();
  for (const f of list) if (f.start) { const k = f.start + "|" + f.end, p = by.get(k); if (p) p.w.push(f); else by.set(k, { s: day(f.start), e: day(f.end), end: f.end, w: [f] }); }
  for (const p of by.values()) { p.w.sort((a, b) => a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0); if (len(p) > 340) { const y = p.w.filter((f) => YEARLY.test(f.form)); if (y.length) p.w = y; } }
  return [...by.values()].sort((a, b) => len(a) - len(b));
}
const found = (Q: Quarters, e: number, tol = 10) => { for (const q of Q.values()) if (Math.abs(q.e - e) <= tol) return q; return null; };
// what the longer totals say about the quarters that are missing
function fill(Q: Quarters, P: Per[], ok: (v: number, e: number) => boolean = () => true) {
  const long = P.filter((p) => len(p) > 121 && len(p) < 400), put = (s: number, e: number, end: string, val: number, by: Fact) => { if (ok(val, e)) Q.set(end, { s, e, end, val, x: true, w: [{ ...by, val }] }); };
  for (const p of long) {
    const f = latest(p);
    if (!found(Q, p.e)) { const o = long.find((z) => z !== p && Math.abs(z.s - p.s) <= 5 && isQ(p.e - z.e)); if (o) put(o.e + 1, p.e, p.end, f.val - asOf(o.w, f.filed), f); }
    const inside = [...Q.values()].filter((q) => q.s >= p.s - 5 && q.e <= p.e + 5).sort((a, b) => a.s - b.s), hole: [number, number][] = []; let c = p.s;
    for (const q of inside) { if (q.s - c > 20) hole.push([c, q.s - 1]); c = Math.max(c, q.e + 1); }
    if (p.e - c > 20) hole.push([c, p.e]);
    if (inside.length && hole.length === 1 && isQ(hole[0][1] - hole[0][0])) { const [s, e] = hole[0]; put(s, e, Math.abs(e - p.e) <= 5 ? p.end : iso(e), f.val - inside.reduce((a, q) => a + asOf(q.w, f.filed), 0), f); }
  }
}
export function quartersOfList(list: Fact[], sum = true): Quarters {                 // sum = false for averages, such as the share count
  const P = periods(list), Q: Quarters = new Map(), slip: Qtr[] = [];
  for (const p of P) if (isQ(len(p))) {
    const q = { ...p, val: latest(p).val, x: false }, y = sum && q.val ? P.find((z) => len(z) > 200 && Math.abs(z.e - p.e) <= 5 && Math.abs(latest(z).val - q.val) <= Math.abs(q.val) * .001) : null;
    // the same slip without the year itself in the filing: more than the nine months before it, in an annual report that gives no full year
    const nine = sum && YEARLY.test(latest(p).form) && !P.some((z) => len(z) > 340 && Math.abs(z.e - p.e) <= 5) ? P.find((z) => len(z) > 240 && len(z) < 300 && Math.abs(z.e + 1 - p.s) <= 5) : null;
    if (nine && Math.abs(q.val) > Math.abs(latest(nine).val)) { q.val -= asOf(nine.w, latest(p).filed); q.x = true; q.w = [{ ...latest(p), val: q.val }]; }
    if (y) slip.push(q); else Q.set(p.end, q);
  }
  if (sum) fill(Q, P);
  for (const q of slip) if (!found(Q, q.e) && ![...Q.values()].some((z) => Math.abs(z.e - q.e) < 300 && Math.abs(z.val) > Math.abs(q.val) * .05)) Q.set(q.end, q);
  return Q;
}
export function joined(maps: Quarters[]): Quarters { const out: Quarters = new Map(); for (const m of maps) for (const [k, q] of m) if (!found(out, q.e)) out.set(k, q); return out; }   // the first label that has a quarter wins
export const quartersOf = (g: any, names: string[], unit = "USD", since = "", sum = true) => joined(names.map((n) => quartersOfList(factList(g, n, unit, since), sum)));
export const valueAt = (Q: Quarters, end: string, tol = 10) => Q.get(end) ?? found(Q, day(end), tol);

const ALL = ["Revenues", "RegulatedAndUnregulatedOperatingRevenue"], NET = ["RevenuesNetOfInterestExpense"];
const SALES = ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet"];
const SALES_FIRST = new Set(["RSG"]);                                                // Republic Services files "Revenues" before what its own trucks pay its own landfills
export function revenueOf(g: any, ticker = "", since = ""): Quarters {
  const q = (n: string[]) => quartersOf(g, n, "USD", since), net = q(NET), nii = q(["InterestIncomeExpenseNet"]), fees = q(["NoninterestIncome"]), all = q(ALL), sales = q(SALES), bank: Quarters = new Map();
  for (const [k, n] of nii) { const f = found(fees, n.e), a = found(all, n.e); if (f && !(a && a.val > 2.5 * (n.val + f.val))) bank.set(k, { ...n, val: n.val + f.val, x: n.x || f.x, w: [{ ...latest(n), val: n.val + f.val }] }); }
  for (const [k, a] of [...all]) { const s = found(sales, a.e); if (s && s.val > 2 * Math.max(a.val, 0)) all.delete(k); }                                    // a total can't be smaller than a part of it
  const out = joined([net, bank, ...(SALES_FIRST.has(ticker) ? [sales, all] : [all, sales])]);
  // the year under one label and its quarters under another: only when the answer looks like the quarters next to it
  const like = (v: number, e: number) => { const n = [...out.values()].filter((z) => Math.abs(z.e - e) < 400).map((z) => z.val).sort((a, b) => a - b), m = n[n.length >> 1]; return m > 0 && v > .3 * m && v < 3 * m; };
  for (const n of [...NET, ...ALL, ...SALES]) fill(out, periods(factList(g, n, "USD", since)), like);
  for (const [k, z] of [...out]) if (z.x && z.val < 0) out.delete(k);
  return new Map([...out].sort((a, b) => a[1].e - b[1].e));
}
// The last twelve months without needing each quarter: the last full year, plus this year so far, minus the same stretch a year earlier
export function lastTwelve(g: any, names: string[], end: string, since = ""): number | null {
  for (const n of names) {
    const P = periods(factList(g, n, "USD", since)), e = day(end), y = P.filter((p) => len(p) > 340 && len(p) < 385 && p.e <= e + 10).sort((a, b) => b.e - a.e)[0]; if (!y || e - y.e > 300) continue;
    if (Math.abs(y.e - e) <= 10) return latest(y).val;
    const now = P.find((p) => Math.abs(p.s - y.e - 1) <= 10 && Math.abs(p.e - e) <= 10), was = now && P.find((p) => Math.abs(p.s - y.s) <= 10 && Math.abs(len(p) - len(now)) <= 10);
    if (now && was) return latest(y).val + latest(now).val - asOf(was.w, latest(y).filed);
  }
  return null;
}
// Companies that moved to a new SEC number: their reports from before sit under the old one
export const OLD_CIK: Record<string, number> = { XOM: 34088, SYY: 96021, BN: 1001085, BEP: 1533232, BIP: 1406234, CDLR: 1978867, NVGS: 1581804, PBT: 319654 };
export function joinFacts(now: any, old: any) {
  if (!old?.facts) return now; const facts: any = { ...(now?.facts ?? {}) };
  for (const [tax, labels] of Object.entries(old.facts as Record<string, any>)) {
    if (tax === "dei") continue; const T: any = facts[tax] = { ...(facts[tax] ?? {}) };                              // the share count only from today's company
    for (const [n, c] of Object.entries(labels as Record<string, any>)) { const u: any = { ...(T[n]?.units ?? {}) }; for (const [k, L] of Object.entries(c.units ?? {})) u[k] = [...(u[k] ?? []), ...(L as any[])]; T[n] = { ...c, ...(T[n] ?? {}), units: u }; }
  }
  return { ...now, facts };
}

/* ---- the table of quarters a stock page shows ---- */
export type Row = Record<string, any> & { q: string; revenue_B: number | null };
const r1 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 10) / 10;
const monthEnd = (n: number) => { const d = new Date((n - 15) * 864e5); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / 864e5); };
export const MAX_STEP = 130;                                                          // two quarters further apart than this have one missing between them
export const holesIn = (R: Row[]) => R.flatMap((x, i) => { const g = i ? day(x.q) - day(R[i - 1].q) : 0; return g > MAX_STEP ? Array.from({ length: Math.round(g / 91) - 1 }, (_, k) => monthEnd(day(R[i - 1].q) + g * (k + 1) / Math.round(g / 91))) : []; });
// growth against the quarter before only when it is the quarter before, and a year's profit only from four quarters in a row
export function finish(f: any): any {
  const R: Row[] = f.quarters;
  R.forEach((x, i) => {
    const p = R[i - 1], y = R.find((z) => Math.abs(day(x.q) - day(z.q) - 365) <= 20), up = (a: number | null, b?: number | null) => a != null && b ? r1((a / b - 1) * 100) : null;
    if (p) x.rev_qoq = day(x.q) - day(p.q) <= MAX_STEP ? up(x.revenue_B, p.revenue_B) : null; else x.rev_qoq ??= null;
    x.rev_yoy ??= y ? up(x.revenue_B, y.revenue_B) : null;
  });
  const four = R.slice(-4), row = four.length === 4 && !holesIn(four).length && four.every((x) => x.net_income_B != null), ttm = row ? four.reduce((s, x) => s + x.net_income_B, 0) : f.ttm_year ?? null;
  f.ttm_ni_B = ttm == null ? null : Math.round(ttm * 1000) / 1000; if (f.mcap_B != null) f.pe = ttm && ttm > 0 ? r1(f.mcap_B / ttm) : null;
  const h = holesIn(R); if (h.length) f.holes = h; else delete f.holes; return f;
}
// Yahoo's quarters go in beside the SEC's, where the SEC has none; only when the two agree on the quarters both have
export function withYahoo(f: any, Y: Row[], checked = false): any | null {
  const R: Row[] = f?.quarters ?? [], near = (q: string) => R.find((x) => Math.abs(day(x.q) - day(q)) <= 25);
  const both = Y.map((y) => [y.revenue_B, near(y.q)?.revenue_B]).filter(([a, b]) => a && b).map(([a, b]) => Math.abs(a! / b! - 1)).sort((a, b) => a - b);
  if (!R.length || (!checked && (!both.length || both[both.length >> 1] > .1))) return null;
  const add = Y.filter((y) => y.revenue_B != null && y.q > R[0].q && !near(y.q)); if (!add.length) return null;
  return finish({ ...f, quarters: [...R, ...add.map((y) => ({ ...y, rev_qoq: null, rev_yoy: null, src: "Yahoo" }))].sort((a, b) => a.q < b.q ? -1 : 1).slice(-8) });
}
