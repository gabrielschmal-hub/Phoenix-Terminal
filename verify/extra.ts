// Phoenix Terminal — headlines and daily bars for any ticker (17 Dec 2026).
// POST {symbol, kind:"news"} -> headlines (below).  POST {symbol, kind:"bars"} -> {asof, chart:{daily, weekly}} in the
// shape of the engine's /charts/<TICKER>.json files (d, o, h, l, c, v arrays), from Yahoo: 1 year of daily bars and
// 5 years of weekly. The page asks for bars only when the engine's chart file is missing or more than two sessions old
// (the daily run refreshes chart files in rotation; AXP's had stopped at 9 Nov).
// POST {symbol, kind:"facts"} -> {quarters:[{end, rev, gp, op, ni, eps, epsx, ocf, fcf}]}: the company's own quarterly figures from its SEC filings, in dollars,
// up to seven years, for the earnings screen (29 Dec 2026).  POST {symbol, kind:"report", acc} -> {url, html}: the press release filed with that report.
// POST {symbol, kind:"earn"} -> {rows:[{d, at, when, end, acc, eps, est, revE}], next}: past earnings reports for the chart, newest last (28 Dec 2026). The date and minute
// come from the company's own filings at the SEC (8-K, item 2.02), earnings per share and what was expected from Finnhub (the last four reports).
// Phoenix's news.json only covers the names its engine follows, so a stock page for anything else (AXP, DELL, ALAB...)
// had no headlines. This asks Finnhub's company-news endpoint (same key as the 5-minute quote lane) for the last
// 3 days and returns them in the shape of the web/news/<TICKER>.json files: {asof, ticker, items:[{h, src, url, t, tags}]}.
// Read-only; signed-in allowed people only (same check as the chain function). Answers are cached 15 minutes per ticker.

const createClient: any = () => ({}); const Deno: any = { env: { get: () => "x" } };
import { joinFacts, joined, OLD_CIK, profitOf, quartersOf, revenueOf, valueAt, yearBefore, type Quarters } from "./quarters.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const cache = new Map<string, { at: number; v: unknown }>();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const barCache = new Map<string, { at: number; v: unknown }>();
async function series(sym: string, range: string, interval: string) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}`, { headers: UA });
  if (!r.ok) throw new Error("Yahoo HTTP " + r.status);
  const x = (await r.json())?.chart?.result?.[0]; if (!x) throw new Error("Yahoo: no data");
  const off = Number(x.meta?.gmtoffset) || 0, q = x.indicators?.quote?.[0] ?? {}, k = x.meta?.currency === "GBp" ? 0.01 : 1;
  const o: Record<string, unknown[]> = { d: [], o: [], h: [], l: [], c: [], v: [] };
  (x.timestamp ?? []).forEach((t: number, i: number) => {
    if (typeof q.close?.[i] !== "number") return;
    o.d.push(new Date((t + off) * 1000).toISOString().slice(0, 10));
    for (const f of ["open", "high", "low", "close"]) o[f[0]].push(typeof q[f]?.[i] === "number" ? +(q[f][i] * k).toFixed(4) : +(q.close[i] * k).toFixed(4));
    o.v.push(q.volume?.[i] ?? 0);
  });
  return o;
}
async function bars(sym: string) {
  const hit = barCache.get(sym); if (hit && Date.now() - hit.at < 30 * 60e3) return hit.v;
  try {
    const [daily, weekly] = await Promise.all([series(sym, "1y", "1d"), series(sym, "5y", "1wk")]);
    const v = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC", ticker: sym, source: "Yahoo daily", chart: { daily, weekly } };
    barCache.set(sym, { at: Date.now(), v }); return v;
  } catch (e) { return { error: String((e as Error).message) }; }
}

/* Which 8-K was the earnings report? Item 2.02 also covers other results, such as Tesla's delivery numbers two days after the quarter. So each report is
   matched to its quarter: the last one filed at least a week after the quarter ended and no later than the 10-Q or 10-K for it. */
const SEC_UA = { "User-Agent": Deno.env.get("SEC_IDENTITY") || "Phoenix Research gabriel@example.com" };
const plus = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export function pickReports(f: { form: string[]; items: string[]; filingDate: string[]; reportDate: string[]; acceptanceDateTime: string[]; accessionNumber?: string[] }) {
  const k8: { d: string; at: string; acc: string }[] = [], per: { end: string; filed: string }[] = [];
  f.form.forEach((form, i) => {
    if (form === "8-K" && /(^|,)2\.02(,|$)/.test(f.items[i] || "")) k8.push({ d: f.filingDate[i], at: f.acceptanceDateTime[i], acc: f.accessionNumber?.[i] || "" });
    if ((form === "10-Q" || form === "10-K") && f.reportDate[i]) per.push({ end: f.reportDate[i], filed: f.filingDate[i] });
  });
  k8.sort((a, b) => a.at.localeCompare(b.at)); per.sort((a, b) => a.end.localeCompare(b.end)); if (!per.length) return [];
  const out: { d: string; at: string; acc: string; end: string }[] = [];
  for (const p of per) { const c = k8.filter((x) => x.d >= plus(p.end, 7) && x.d <= plus(p.filed, 1)).pop(); if (c) out.push({ ...c, end: p.end }); }
  const last = per[per.length - 1], next = plus(last.end, 91), c = k8.find((x) => x.d > last.filed && x.d >= plus(next, 5)); if (c) out.push({ ...c, end: next });       // reported, but the 10-Q isn't filed yet
  return out.filter((x, i) => !i || x.at !== out[i - 1].at);
}
const hourNY = (at: string) => { const [h, m] = new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" }).split(":").map(Number), t = h * 60 + m; return t < 570 ? "bmo" : t >= 960 ? "amc" : ""; };
type Row = Record<string, unknown>;
const PER: Record<string, number> = { "BRK.B": 1500, "BRK-B": 1500 };      // Berkshire reports per A share; a B share is 1/1500 of one
const HOUR = 3600e3, memo = new Map<string, { at: number; v: unknown }>();
async function keep(key: string, hours: number, make: () => Promise<{ v: unknown; good: boolean }>) {
  const hit = memo.get(key); if (hit && Date.now() - hit.at < hours * HOUR) return hit.v;
  const { v, good } = await make(); if (good) { if (memo.size > 60) memo.clear(); memo.set(key, { at: Date.now(), v }); } return v;
}
async function cikOf(sym: string, db: ReturnType<typeof createClient>): Promise<number | null> { const { data } = await db.from("sec_cik").select("cik").in("ticker", [sym.replace(".", "-"), sym]).limit(1); return Number(data?.[0]?.cik) || null; }
const finnhub = async (path: string) => { const key = Deno.env.get("FINNHUB_API_KEY"); if (!key) return null; try { const r = await fetch(`https://finnhub.io/api/v1/${path}&token=${key}`); return r.ok ? await r.json() : null; } catch { return null; } };

const earn = (sym: string, db: ReturnType<typeof createClient>) => keep("earn " + sym, 6, async () => {
  const cik = await cikOf(sym, db), fh = encodeURIComponent(sym.replace("-", ".")), now = Date.now();
  const [sub, sur, cal] = await Promise.all([cik ? fetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`, { headers: SEC_UA }).then((r) => r.ok ? r.json() : null).catch(() => null) : null,
    finnhub(`stock/earnings?symbol=${fh}`), finnhub(`calendar/earnings?symbol=${fh}&from=${ymd(new Date(now - 400 * 864e5))}&to=${ymd(new Date(now + 120 * 864e5))}`)]);
  const rows: Row[] = sub ? pickReports(sub.filings.recent).slice(-24).map((x) => ({ d: x.d, at: Date.parse(x.at), when: hourNY(x.at), end: x.end, acc: x.acc })) : [];
  const near = (n: number, f: (x: Row) => string) => (d: string) => rows.map((x) => ({ x, gap: Math.abs(Date.parse(f(x)) - Date.parse(d)) / 864e5 })).filter((q) => q.gap <= n).sort((a, b) => a.gap - b.gap)[0]?.x;
  for (const e of (Array.isArray(sur) ? sur : []) as { actual: number | null; estimate: number | null; period: string }[]) { const m = near(40, (x) => String(x.end))(e.period); if (m) { m.eps = e.actual; m.est = e.estimate; } }
  // the calendar adds expected revenue, and the reports of companies that file abroad and send the SEC no 8-K
  let next: Row | null = null; const today = ymd(new Date(now));
  for (const e of ((cal?.earningsCalendar ?? []) as { date: string; hour: string; epsActual: number | null; epsEstimate: number | null; revenueEstimate: number | null; revenueActual: number | null }[]).filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date))) {
    const when = ["amc", "bmo"].includes(e.hour) ? e.hour : "", revE = e.revenueEstimate || null;
    if (e.epsActual == null) { if (e.date >= today && !next) next = { d: e.date, when, est: e.epsEstimate, revE }; continue; }
    const m = near(4, (x) => String(x.d))(e.date); if (m) { m.eps ??= e.epsActual; m.est ??= e.epsEstimate; m.revE = revE; } else if (!cik || !rows.some((x) => x.acc)) rows.push({ d: e.date, at: 0, when, end: "", acc: "", eps: e.epsActual, est: e.epsEstimate, revE, rev: e.revenueActual });
  }
  rows.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  // a company that reports abroad (20-F, 40-F) is expected in its own currency, and per ordinary share instead of per US share: no dollar figures from those
  if (sub?.filings?.recent?.form?.some((f: string) => /^(20|40)-F/.test(f))) for (const x of [next, ...rows]) if (x) { x.eps = x.est = x.revE = x.rev = null; }
  const per = PER[sym]; if (per) for (const x of [next, ...rows]) if (x) for (const k of ["eps", "est"]) if (typeof x[k] === "number") x[k] = Math.round((x[k] as number) / per * 100) / 100;
  return { v: { asof: new Date().toISOString(), ticker: sym, rows, next, source: "SEC filings; expectations from Finnhub" }, good: rows.length > 0 };
});

/* ---- the quarters behind the earnings screen: the same reader as the financials table, plus earnings per share and more years ---- */
const NAMES: Record<string, string[]> = { gp: ["GrossProfit"], cogs: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"], op: ["OperatingIncomeLoss"],
  ocf: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"], eps: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"], sh: ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic"] };
export function pickQuarters(cf: any, years = 7, ticker = "") {
  const g = cf?.facts?.["us-gaap"] ?? {}, from = ymd(new Date(Date.now() - (years + 1.5) * 365 * 864e5)), since = ymd(new Date(Date.now() - years * 365 * 864e5)), rev0 = revenueOf(g, ticker, from), Q: Record<string, Quarters> = { rev: rev0, ni: profitOf(g, from, rev0) };
  for (const [k, names] of Object.entries(NAMES)) Q[k] = quartersOf(g, names, k === "eps" ? "USD/shares" : k === "sh" ? "shares" : "USD", from, k !== "sh", { like: rev0 });
  const at = (k: string, e: string) => { const q = valueAt(Q[k], e); return q ? { v: q.val, x: q.x } : null; };
  const ends = [...joined([Q.rev, Q.ni]).keys()].filter((e) => e >= since).sort(), sh = ends.map((e) => at("sh", e)?.v).filter(Boolean).pop() ?? null;
  return ends.map((end) => {
    const v = (k: string) => at(k, end)?.v ?? null, rev = v("rev"), cogs = v("cogs"), ni = v("ni"), ocf = v("ocf"), cap = v("capex"), e = at("eps", end); let eps = e?.v ?? null;
    // figures from before a share split are brought to today's shares, when a later filing hasn't already done it
    if (eps && ni && sh) { const f = eps / (ni / sh), k = [2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 50].map((n) => ({ n, m: Math.abs(f / n - 1) })).sort((a, b) => a.m - b.m)[0]; if (f > 1.7 && k.m < .25) eps /= k.n; }
    const z = valueAt(Q.rev, end), b = z && yearBefore(z, Q.rev);      // the year before, counted the same way; cmp false = there is no such number
    return { end, rev, ...(b ? b.val == null ? { cmp: false } : { revY: b.val } : {}), gp: v("gp") ?? (rev != null && cogs != null ? rev - cogs : null), op: v("op"), ni, eps: eps == null ? null : Math.round(eps * 100) / 100, epsx: e?.x || undefined, ocf, fcf: ocf == null ? null : ocf - (cap ?? 0) };
  });
}
const facts = (sym: string, db: ReturnType<typeof createClient>) => keep("facts " + sym, 6, async () => {
  const cik = await cikOf(sym, db); if (!cik) return { v: { quarters: [], note: "no SEC number for " + sym }, good: false };
  const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`, { headers: SEC_UA }); if (!r.ok) return { v: { quarters: [], error: "SEC HTTP " + r.status }, good: false };
  let cf = await r.json(); const was = OLD_CIK[sym]; if (was) { const o = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(was).padStart(10, "0")}.json`, { headers: SEC_UA }); if (o.ok) cf = joinFacts(cf, await o.json()); }      // moved to a new SEC number
  const quarters = pickQuarters(cf, 7, sym), per = PER[sym]; if (per) for (const q of quarters) if (q.eps != null) q.eps = Math.round(q.eps / per * 100) / 100; return { v: { ticker: sym, quarters, source: "SEC company facts" }, good: quarters.length > 0 };
});
/* the press release is the filing's exhibit 99.1; the page builds its own plain text and tables from it */
export function pickExhibit(index: string) { const L = [...index.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => ({ type: (m[1].match(/>\s*(EX-99[.\d]*)\s*</) || [])[1], href: (m[1].match(/href="(\/Archives\/edgar\/data\/[\w/.-]+\.html?)"/i) || [])[1] })).filter((x) => x.type && x.href); return (L.find((x) => /^EX-99\.0?1$/.test(x.type!)) ?? L[0])?.href ?? null; }
const report = (sym: string, acc: string, db: ReturnType<typeof createClient>) => keep("report " + acc, 24, async () => {
  if (!/^\d{10}-\d{2}-\d{6}$/.test(acc)) return { v: { error: "which report?" }, good: false };
  const cik = await cikOf(sym, db); if (!cik) return { v: { error: "no SEC number for " + sym }, good: false };
  const url = `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}/${acc}-index.htm`, r = await fetch(url, { headers: SEC_UA }); if (!r.ok) return { v: { error: "SEC HTTP " + r.status, url }, good: false };
  const href = pickExhibit(await r.text()); if (!href) return { v: { error: "no press release in this filing", url }, good: false };
  const d = await fetch("https://www.sec.gov" + href, { headers: SEC_UA }); if (!d.ok) return { v: { error: "SEC HTTP " + d.status, url }, good: false };
  return { v: { url: "https://www.sec.gov" + href, html: (await d.text()).slice(0, 3_000_000) }, good: true };
});

