// A company's quarters out of the SEC's company facts (1 Jan 2027). Used by sec_data and sec_data_fin (the financials table) and tk_extra (the earnings
// screen), so the two can never disagree. What the first readers got wrong, and what this one does:
//   - a fiscal quarter can have 16 or 17 weeks (Costco, PepsiCo, Kroger, AutoZone); only 80-100 days counted, so one quarter a year was lost
//   - the SEC's own file can lack a whole report (Dow, June 2026); that quarter is the year so far minus the quarters around it
//   - a full year is taken from the annual report only: Comfort Systems repeated 2025 in a later filing with one quarter's number in it
//   - a difference uses both numbers as they stood when the later one was filed: S&P Global and Honeywell restated 2025 after a spin-off
//   - a "quarter" that holds the full year's number is a slip in the filing (L3Harris, two years running) and is worked out instead
//   - each label is read on its own before they are joined, so a year under one label never loses nine months of another
//   - a bank's fees are not its revenue (American Express, Huntington, SoFi): revenue after interest expense comes first
import { PARTNERS } from "./partners.ts";
export type Fact = { start?: string; end: string; val: number; filed: string; form: string };
type Per = { s: number; e: number; end: string; w: Fact[] };                       // one period; w = its versions, oldest filing first
// x = worked out, not reported as a quarter; at / from = the filings it was taken from when those are not the newest; old = the newest filing counts differently by now
export type Qtr = Per & { val: number; x: boolean; at?: string; from?: [string, string]; old?: boolean };
export type Quarters = Map<string, Qtr>;

const dayMemo = new Map<string, number>();
const day = (d: string) => { let n = dayMemo.get(d); if (n === undefined) { if (dayMemo.size > 20000) dayMemo.clear(); dayMemo.set(d, n = Date.parse(d) / 864e5); } return n; };
const iso = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10), isQ = (n: number) => n >= 75 && n <= 119,       // 11 to 17 weeks; FedEx's four months of 2026 on the way to a new fiscal year are no quarter
   len = (p: { s: number; e: number }) => p.e - p.s;
const asOf = (w: Fact[], filed: string) => (w.filter((f) => f.filed <= filed).pop() ?? w[0]).val, latest = (p: Per) => p.w[p.w.length - 1];
const FORM = /^(10-Q|10-K|20-F|40-F|6-K)/, YEARLY = /^(10-K|20-F|40-F)/;

export const factList = (g: any, name: string, unit = "USD", since = ""): Fact[] => ((g?.[name]?.units?.[unit] ?? []) as Fact[]).filter((x) => x.end >= since && typeof x.val === "number" && FORM.test(x.form || ""));
function periods(list: Fact[]): Per[] {
  const by = new Map<string, Per>();
  for (const f of list) if (f.start) { const k = f.start + "|" + f.end, p = by.get(k); if (p) p.w.push(f); else by.set(k, { s: day(f.start), e: day(f.end), end: f.end, w: [f] }); }
  // American Superconductor, November 2026: the same six months stand there a second time as nine. One of the two dates is a slip, so neither is used
  const twice = new Map<string, string>(), both = new Set<string>(); for (const p of by.values()) if (len(p) > 121) for (const f of p.w) { const k = f.filed + "|" + f.end + "|" + f.val, o = twice.get(k); if (f.val && o !== undefined && o !== f.start) both.add(k); twice.set(k, f.start!); }
  if (both.size) for (const [k, p] of [...by]) if (len(p) > 121) { p.w = p.w.filter((f) => !both.has(f.filed + "|" + f.end + "|" + f.val)); if (!p.w.length) by.delete(k); }
  // H&R Block, November 2026: last autumn's loss stands in the filing a second time, under the dates of the spring before. A later version of a quarter
  // that is another quarter's number in the same filing is that slip, and the version before it stays
  const told = new Map<string, Map<number, number>>(); for (const p of by.values()) if (isQ(len(p))) for (const f of p.w) { const m = told.get(f.filed) ?? new Map(); m.set(f.val, (m.get(f.val) ?? 0) + 1); told.set(f.filed, m); }
  for (const p of by.values()) if (isQ(len(p)) && p.w.length > 1) { const first = p.w.reduce((a, f) => f.filed < a.filed ? f : a), w = p.w.filter((f) => f.val === first.val || !f.val || (told.get(f.filed)!.get(f.val) ?? 0) < 2); p.w = w; }
  for (const p of by.values()) { p.w.sort((a, b) => a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0); if (len(p) > 340) { const y = p.w.filter((f) => YEARLY.test(f.form)); if (y.length) p.w = y; } }
  return [...by.values()].sort((a, b) => len(a) - len(b));
}
const found = (Q: Quarters, e: number, tol = 10) => { for (const q of Q.values()) if (Math.abs(q.e - e) <= tol) return q; return null; };
const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
// A company that sells a division restates, but not every number at once: Honeywell's autumn of 2025 exists without the part it spun off, the quarters around it
// don't; Bank of America's year 2025 counts one way, its first nine months then still another. So when the filings disagree, the version that fits the quarters next to it is used.
const fit = (Q: Quarters, e: number, c: { v: number; at: [string, string] }[]) => {
  const n = [...Q.values()].filter((z) => Math.abs(z.e - e) < 400 && Math.abs(z.e - e) > 10).map((z) => z.val); if (c.length < 2 || n.length < 3) return c[0];
  const m = middle(n), off = (v: number) => Math.abs(v - m), best = c.reduce((a, b) => off(b.v) < off(a.v) * .999 ? b : a); return off(c[0].v) > .05 * Math.abs(m) && off(best.v) < .5 * off(c[0].v) ? best : c[0];
};
type How = { ok?: (v: number, e: number) => boolean; like?: Quarters; fit?: boolean; unsure?: string[] };      // like = take the same filings as these quarters did
// By how much does this filing count differently from the first one? Seen in the number itself, or in the same stretch a year earlier that stands beside it. null = nobody can tell
const shift = (P: Per[], p: Per, filed: string): number | null => {
  const z = P.find((q) => Math.abs(p.e - q.e - 365) <= 20 && Math.abs(len(p) - len(q)) <= 10); let r: number | null = null;
  for (const q of [p, z]) { const i = q ? q.w.findIndex((f) => f.filed === filed) : -1; if (i < 1 || !q!.w[0].val) continue; r = q!.w[i].val / q!.w[0].val; if (Math.abs(r - 1) > .01) return r; }
  return r;
};
// what the longer totals say about the quarters that are missing
function fill(Q: Quarters, P: Per[], how: How = {}) {
  const long = P.filter((p) => len(p) > 121 && len(p) < 400);
  const put = (s: number, e: number, end: string, p: Per, rest: (filed: string) => number, o?: Per) => {
    const b = how.like && found(how.like, e)?.from; let at: [string, string] = b ?? [latest(p).filed, latest(p).filed], v = asOf(p.w, at[0]) - rest(at[1]);
    // a year and its nine months must count the same way. When the annual report starts counting differently and the nine months before it don't yet, the nine months
    // come from the next year's filing, or the year from the report before; and when neither exists the quarter stays empty
    if (!b && o && len(p) > 340) { let good = false; for (const f of [...p.w].reverse()) {
      const g = o.w.filter((z) => z.filed <= f.filed).pop() ?? null, y = shift(P, p, f.filed), apart = (z: Fact) => { const d = y == null ? 0 : Math.abs(y - (shift(P, o, z.filed) ?? 1)); return d > .15 * Math.abs(y! - 1) && d * Math.abs(z.val) > .03 * Math.abs(f.val - z.val); };      // not the same step, and more than 3% of the quarter
      // nine months first seen after the year's first report (a new listing, Lionsgate) belong to the newer way of counting
      const off = g ? apart(g) && o.w[0].filed <= p.w[0].filed : true, later = g ? o.w.find((z) => z.filed > f.filed && !apart(z)) : Math.abs(f.val / latest(p).val - 1) > .01 ? undefined : o.w[0]; if (off && !later) continue;
      at = [f.filed, off ? later!.filed : f.filed]; v = f.val - rest(at[1]); good = true; break; }
      if (!good) { (how.unsure ??= []).push(end); return; } }
    if (how.ok && !how.ok(v, e)) return; const old = Math.abs(asOf(p.w, at[0]) / latest(p).val - 1) > .03;
    Q.set(end, { s, e, end, val: v, x: true, w: [{ ...latest(p), filed: at[0], val: v }], ...(at[0] !== latest(p).filed || at[1] !== at[0] ? { from: at } : {}), ...(old ? { old } : {}) });
  };
  for (const p of long) {
    if (!found(Q, p.e)) { const o = long.find((z) => z !== p && Math.abs(z.s - p.s) <= 5 && isQ(p.e - z.e)); if (o) put(o.e + 1, p.e, p.end, p, (r) => asOf(o.w, r), o); }
    const inside = [...Q.values()].filter((q) => q.s >= p.s - 5 && q.e <= p.e + 5).sort((a, b) => a.s - b.s), hole: [number, number][] = []; let c = p.s;
    for (const q of inside) { if (q.s - c > 20) hole.push([c, q.s - 1]); c = Math.max(c, q.e + 1); }
    if (p.e - c > 20) hole.push([c, p.e]);
    if (inside.length && hole.length === 1 && isQ(hole[0][1] - hole[0][0]) && !how.unsure?.includes(p.end)) { const [s, e] = hole[0]; put(s, e, Math.abs(e - p.e) <= 5 ? p.end : iso(e), p, (r) => inside.reduce((a, q) => a + asOf(q.w, r), 0)); }
  }
}
export function quartersOfList(list: Fact[], sum = true, how: How = {}): Quarters {                 // sum = false for averages, such as the share count
  const P = periods(list), Q: Quarters = new Map(), slip: Qtr[] = [];
  for (const p of P) if (isQ(len(p))) {
    const at = how.like && found(how.like, p.e)?.at, q: Qtr = { ...p, val: at ? asOf(p.w, at) : latest(p).val, x: false }, y = sum && q.val ? P.find((z) => len(z) > 200 && Math.abs(z.e - p.e) <= 5 && Math.abs(latest(z).val - q.val) <= Math.abs(q.val) * .001) : null;
    // the same slip without the year itself in the filing: more than the nine months before it, in an annual report that gives no full year
    const nine = sum && YEARLY.test(latest(p).form) && !P.some((z) => len(z) > 340 && Math.abs(z.e - p.e) <= 5) ? P.find((z) => len(z) > 240 && len(z) < 300 && Math.abs(z.e + 1 - p.s) <= 5) : null;
    if (nine && Math.abs(q.val) > Math.abs(latest(nine).val)) { q.val -= asOf(nine.w, latest(p).filed); q.x = true; q.w = [{ ...latest(p), val: q.val }]; }
    // a loss filed without its minus (U-Haul, December 2025): the year so far, in the same filing, says the opposite
    const f = latest(p), now = sum && q.val && !q.x ? P.find((z) => len(z) > 121 && len(z) < 300 && Math.abs(z.e - p.e) <= 5 && z.w.includes(z.w.find((v) => v.filed === f.filed)!)) : null, was = now && P.find((z) => Math.abs(z.s - now.s) <= 5 && Math.abs(z.e + 1 - p.s) <= 5);
    if (now && was) { const d = asOf(now.w, f.filed) - asOf(was.w, f.filed); if (Math.abs(q.val + d) <= Math.abs(q.val) * .01) { q.val = d; q.x = true; q.w = [{ ...f, val: d }]; } }
    if (y) slip.push(q); else Q.set(p.end, q);
  }
  if (how.fit) for (const q of [...Q.values()]) if (!q.x && q.w.length > 1) { const c = [...q.w].reverse().map((f) => ({ v: f.val, at: [f.filed, ""] as [string, string] })), z = fit(Q, q.e, c); if (z !== c[0] && Math.abs(z.v / c[0].v - 1) > .03) { q.val = z.v; q.at = z.at[0]; q.old = true; } }
  if (sum) fill(Q, P, how);
  for (const q of slip) if (!found(Q, q.e) && ![...Q.values()].some((z) => Math.abs(z.e - q.e) < 300 && Math.abs(z.val) > Math.abs(q.val) * .05)) Q.set(q.end, q);
  return Q;
}
export function joined(maps: Quarters[]): Quarters { const out: Quarters = new Map(); for (const m of maps) for (const [k, q] of m) if (!found(out, q.e)) out.set(k, q); return out; }   // the first label that has a quarter wins
export const quartersOf = (g: any, names: string[], unit = "USD", since = "", sum = true, how: How = {}) => joined(names.map((n) => quartersOfList(factList(g, n, unit, since), sum, how)));
export const valueAt = (Q: Quarters, end: string, tol = 10) => Q.get(end) ?? found(Q, day(end), tol);

const ALL = ["Revenues", "RegulatedAndUnregulatedOperatingRevenue"], NET = ["RevenuesNetOfInterestExpense"];
const SALES = ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet"];
// for these the label "Revenues" is not the number they report: before what one part of the company pays another (Republic Services, Hasbro), before excise tax (Molson Coors), or only a part (NetApp)
const LABEL: Record<string, string> = { RSG: SALES[0], HAS: SALES[0], NTAP: SALES[0], TAP: SALES[1] };
const LEASE = ["OperatingLeaseLeaseIncome", "OperatingLeasesIncomeStatementLeaseRevenue"];
// what one label says against another for the same quarter, both out of the same filing
const against = (a: Qtr, b: Qtr) => { for (const f of [...a.w].reverse()) { const g = b.w.find((z) => z.filed === f.filed); if (g && f.val) return g.val / f.val; } return null; };
const usual = (A: Quarters, B: Quarters) => { const r = [...A.values()].sort((a, b) => b.e - a.e).map((a) => { const b = found(B, a.e); return b && against(a, b); }).filter((x) => x != null).slice(0, 8).sort((a, b) => a! - b!); return r.length ? r[r.length >> 1]! : null; };
// Plexus files everything as sales "including" tax and a sliver of it as "excluding"
function salesOf(g: any, since: string, unsure: string[]): Quarters { const [ex, inc, old] = SALES.map((n) => quartersOfList(factList(g, n, "USD", since), true, { fit: true, unsure })); return joined((usual(ex, inc) ?? 0) > 2 ? [inc, ex, old] : [ex, inc, old]); }
// unsure: gets the quarters that can't be worked out because the filings around them count differently; no other label and no other source may fill those in
export function revenueOf(g: any, ticker = "", since = "", unsure: string[] = []): Quarters {
  const q = (n: string[], u: string[]) => quartersOf(g, n, "USD", since, true, { fit: true, unsure: u }), U: string[][] = [[], [], [], [], [], []];
  const net = q(NET, U[1]), all = q(ALL, U[3]), rent = q(LEASE, U[4]), sales = salesOf(g, since, U[5]);
  // interest kept plus fees, filing by filing
  const L = (n: string) => factList(g, n, "USD", since), id = (f: Fact) => f.start + "|" + f.end + "|" + f.filed, fees = new Map(L("NoninterestIncome").map((f) => [id(f), f.val]));
  const bank = quartersOfList(L("InterestIncomeExpenseNet").filter((f) => fees.has(id(f))).map((f) => ({ ...f, val: f.val + fees.get(id(f))! })), true, { fit: true, unsure: U[2] });
  for (const [k, n] of [...bank]) { const a = found(all, n.e); if (a && a.val > 2.5 * n.val) bank.delete(k); }
  // a total is never less than half of a part of it (a little less is right: hedging losses come off Williams' total); a landlord's sales are its rents, not the contracts beside them (Camden)
  for (const [k, a] of [...all]) { const s = found(sales, a.e); if (s && (against(a, s) ?? (latest(s).filed >= latest(a).filed ? s.val / Math.max(a.val, 1) : 0)) > 2) all.delete(k); }
  for (const [k, r] of [...rent]) { const s = found(sales, r.e); if (!s || r.val < 2 * s.val) rent.delete(k); }       // without sales beside it, rent can be a side line (Blackstone Mortgage)
  const own = LABEL[ticker] ? q([LABEL[ticker]], U[0]) : new Map(), out: Quarters = new Map();
  [own, net, bank, all, rent, sales].forEach((m, i) => { for (const [k, z] of m as Quarters) if (!found(out, z.e) && !unsure.some((u) => Math.abs(day(u) - z.e) <= 10)) out.set(k, z); if ((m as Quarters).size) unsure.push(...U[i].filter((u) => !found(out, day(u)))); });
  // the year under one label and its quarters under another: only when the answer looks like the quarters next to it
  const like = (v: number, e: number) => { const n = [...out.values()].filter((z) => Math.abs(z.e - e) < 400).map((z) => z.val).sort((a, b) => a - b), m = n[n.length >> 1]; return m > 0 && v > .3 * m && v < 3 * m; };
  for (const n of [...NET, ...ALL, ...SALES]) fill(out, periods(factList(g, n, "USD", since)), { ok: (v, e) => like(v, e) && !unsure.some((u) => Math.abs(day(u) - e) <= 10), unsure: [...unsure] });
  for (const [k, z] of [...out]) if (z.x && z.val < 0) out.delete(k);
  return new Map([...out].sort((a, b) => a[1].e - b[1].e));
}
// Profit for the shareholders: without the part that belongs to partners in a subsidiary (Tenet, CF Industries)
export const PROFIT = ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"];
export function profitOf(g: any, since = "", like?: Quarters): Quarters {
  const q = (n: string) => quartersOfList(factList(g, n, "USD", since), true, { like }), all = q("ProfitLoss"), theirs = q("NetIncomeLossAttributableToNoncontrollingInterest");
  for (const [k, a] of all) { const t = found(theirs, a.e); if (t) all.set(k, { ...a, val: a.val - t.val }); }
  return joined([q(PROFIT[0]), q(PROFIT[1]), all]);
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
// growth on a year earlier: against the number in the same filing when it has one, and not at all when the two years count differently
export function yearBefore(v: Qtr, Q: Quarters): { val: number | null; step: boolean } | null {      // step = this filing counts the year-ago quarter differently from the one on file
  let o: Qtr | null = null; for (const q of Q.values()) if (Math.abs(v.e - q.e - 365) <= 20) o = q; if (!o) return null;
  const same = o.x || v.x ? null : o.w.find((f) => f.filed === (v.at ?? latest(v).filed)); if (same) return { val: same.val, step: Math.abs(same.val - o.val) > .1 * Math.abs(o.val) };
  return { val: o.old && !v.old ? null : o.val, step: false };
}
export const yearOn = (v: Qtr, Q: Quarters): number | null => { const b = yearBefore(v, Q)?.val; return b != null && b > 0 ? (v.val / b - 1) * 100 : null; };
// Companies that moved to a new SEC number: their reports from before sit under the old one
export const OLD_CIK: Record<string, number> = { XOM: 34088, SYY: 96021, BN: 1001085, BEP: 1533232, BIP: 1406234, CDLR: 1978867, NVGS: 1581804, PBT: 319654 };
// Reports filed together with a partner (NextEra with Florida Power & Light, Prologis with Prologis L.P.): since spring 2026 the SEC keeps many of them under the partner's number
// only. Those filings are taken over when they repeat what the company itself said before: the year-ago numbers in them have to be the company's own
export function adopt(main: any, partner: any) {
  const A = main?.facts?.["us-gaap"] ?? {}, B = partner?.facts?.["us-gaap"] ?? {}, have = new Set<string>(), said = new Map<string, number>();
  for (const [n, c] of Object.entries(A as Record<string, any>)) for (const f of (c.units?.USD ?? []) as any[]) { have.add(f.accn); said.set(n + "|" + f.start + "|" + f.end, f.val); }
  const seen = new Map<string, [number, number]>();
  for (const [n, c] of Object.entries(B as Record<string, any>)) for (const f of (c.units?.USD ?? []) as any[]) {
    if (have.has(f.accn) || !f.val) continue; const v = said.get(n + "|" + f.start + "|" + f.end); if (v === undefined) continue;
    const s = seen.get(f.accn) ?? [0, 0]; s[0]++; if (Math.abs(f.val - v) <= Math.abs(v) * .005) s[1]++; seen.set(f.accn, s); }
  const ours = new Set([...seen].filter(([, s]) => s[0] >= 8 && s[1] >= .8 * s[0]).map(([a]) => a)); if (!ours.size) return null;
  const facts: any = { ...main.facts };
  for (const tax of ["us-gaap", "dei"]) { const T: any = facts[tax] = { ...(facts[tax] ?? {}) };
    for (const [n, c] of Object.entries((partner.facts?.[tax] ?? {}) as Record<string, any>)) { const u: any = { ...(T[n]?.units ?? {}) }; let some = false;
      for (const [k, L] of Object.entries(c.units ?? {})) { const add = (L as any[]).filter((f) => ours.has(f.accn)); if (add.length) { u[k] = [...(u[k] ?? []), ...add]; some = true; } }
      if (some) T[n] = { ...c, ...(T[n] ?? {}), units: u }; } }
  return { ...main, facts };
}
// A company's facts from everywhere the SEC keeps them: its own number, the one it had before, and its partners' when its own stops short
export async function readFacts(get: (cik: number) => Promise<any | null>, cik: number, ticker: string, today = Date.now() / 864e5): Promise<any | null> {
  let cf = await get(cik); if (!cf) return null; const was = OLD_CIK[ticker]; if (was) cf = joinFacts(cf, await get(was));
  const short = () => { const P = profitOf(cf.facts?.["us-gaap"] ?? {}, iso(today - 800)), e = [...P.values()].map((q) => q.e).sort((a, b) => a - b); return !e.length || today - e[e.length - 1] > 128 || e.some((x, i) => i && x - e[i - 1] > 130); };
  for (const p of PARTNERS[ticker] ?? []) { if (!short()) break; const more = adopt(cf, await get(p).catch(() => null)); if (more) cf = more; }
  return cf;
}
export function joinFacts(now: any, old: any) {
  if (!old?.facts) return now; const facts: any = { ...(now?.facts ?? {}) };
  for (const [tax, labels] of Object.entries(old.facts as Record<string, any>)) {
    if (tax === "dei") continue; const T: any = facts[tax] = { ...(facts[tax] ?? {}) };                              // the share count only from today's company
    for (const [n, c] of Object.entries(labels as Record<string, any>)) { const u: any = { ...(T[n]?.units ?? {}) }; for (const [k, L] of Object.entries(c.units ?? {})) u[k] = [...(u[k] ?? []), ...(L as any[])]; T[n] = { ...c, ...(T[n] ?? {}), units: u }; }
  }
  return { ...now, facts };
}

/* ---- the table of quarters a stock page shows ---- */
// a company that moves its fiscal year tells last year again in new quarters (Ferguson, FedEx): beside the ones it reported at the time those would count months twice
export const inTurn = (Q: Quarters): string[] => { const L = [...Q.values()], late = (q: Qtr) => day(q.w[0].filed) - q.e > 200; return L.filter((q) => !(late(q) && L.some((z) => z !== q && !late(z) && Math.min(z.e, q.e) - Math.max(z.s, q.s) > 20))).map((q) => q.end).sort(); };
export type Row = Record<string, any> & { q: string; revenue_B: number | null };
const r1 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 10) / 10;
const monthEnd = (n: number) => { const d = new Date((n - 15) * 864e5); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / 864e5); };
// these landlords file rent minus running costs as "operating income", before wear and tear (72% of revenue at Regency, where 38% is right): no number is better than that one
export const RENT_AS_PROFIT = new Set(["AHR", "CUZ", "ESS", "FRT", "HIW", "IVT", "OHI", "REG", "SLG", "UDR"]);
export const MAX_STEP = 130;                                                          // two quarters further apart than this have one missing between them
export const holesIn = (R: Row[]) => R.flatMap((x, i) => { const g = i ? day(x.q) - day(R[i - 1].q) : 0; return g > MAX_STEP && !x.moved ? Array.from({ length: Math.round(g / 91) - 1 }, (_, k) => monthEnd(day(R[i - 1].q) + g * (k + 1) / Math.round(g / 91))) : []; });
// growth against the quarter before only when it is the quarter before, and a year's profit only from four quarters in a row
export function finish(f: any): any {
  const R: Row[] = f.quarters;
  R.forEach((x, i) => {
    const p = R[i - 1], y = R.find((z) => Math.abs(day(x.q) - day(z.q) - 365) <= 20), up = (a: number | null, b?: number | null) => a != null && b ? r1((a / b - 1) * 100) : null;
    if (p) x.rev_qoq = day(x.q) - day(p.q) <= MAX_STEP && !x.step ? up(x.revenue_B, p.revenue_B) : null; else x.rev_qoq ??= null;
    if (y && (x.src || y.src)) x.rev_yoy ??= up(x.revenue_B, y.revenue_B);
  });
  const four = R.slice(-4), row = four.length === 4 && !holesIn(four).length && !four.slice(1).some((x) => x.moved) && four.every((x) => x.net_income_B != null), ttm = row ? four.reduce((s, x) => s + x.net_income_B, 0) : f.ttm_year ?? null;
  f.ttm_ni_B = ttm == null ? null : Math.round(ttm * 1000) / 1000; if (f.mcap_B != null) f.pe = ttm && ttm > 0 ? r1(f.mcap_B / ttm) : null;
  const h = holesIn(R).filter((e) => !(f.unsure ?? []).some((u: string) => Math.abs(day(u) - day(e)) <= 25)); if (h.length) f.holes = h; else delete f.holes; return f;
}
// Yahoo's quarters go in beside the SEC's, where the SEC has none; only when the two agree on the quarters both have
// (not for an unsure quarter: Yahoo subtracts two numbers that count differently all the same)
export function withYahoo(f: any, Y: Row[], checked = false): any | null {
  const R: Row[] = f?.quarters ?? [], near = (q: string) => R.find((x) => Math.abs(day(x.q) - day(q)) <= 25);
  const both = Y.map((y) => [y.revenue_B, near(y.q)?.revenue_B]).filter(([a, b]) => a && b).map(([a, b]) => Math.abs(a! / b! - 1)).sort((a, b) => a - b);
  if (!R.length || (!checked && (!both.length || both[both.length >> 1] > .1))) return null;
  // where the two mean something else by a margin, Yahoo's is left out instead of standing beside the company's own
  const other = ["gross_margin", "op_margin", "net_margin", "fcf_margin", "ebitda_margin"].filter((k) => { const d = Y.flatMap((y) => { const r = near(y.q); return r && !r.src && r[k] != null && y[k] != null ? [Math.abs(r[k] - y[k])] : []; }).sort((a, b) => a - b); return d.length && d[d.length >> 1] > 3; });
  const less = (y: Row) => { const z = { ...y }; for (const k of other) { z[k] = null; if (k === "ebitda_margin") z.ebitda_B = null; if (k === "fcf_margin") z.fcf_B = null; } return z; };
  const add = Y.filter((y) => y.revenue_B != null && y.q > R[0].q && !near(y.q) && !(f.unsure ?? []).some((u: string) => Math.abs(day(u) - day(y.q)) <= 25)); if (!add.length) return null;
  return finish({ ...f, quarters: [...R, ...add.map(less).map((y) => ({ ...y, rev_qoq: null, rev_yoy: null, src: "Yahoo" }))].sort((a, b) => a.q < b.q ? -1 : 1).slice(-8) });
}
