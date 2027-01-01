// SEC data for the whole US universe — 17 Dec 2026. Runs on Supabase (no GitHub Actions minutes).
// Deployed under two names with this same code: "sec_data" (modes cik, index, f4) and "sec_data_fin" (mode fin),
// so the financials lane never shares a worker with the Form 4 lane (a worker lives 150 s from boot).
//
//   mode "cik"    SEC company_tickers.json -> sec_cik, for the US tickers in universe_meta. Daily.
//   mode "index"  SEC daily form indexes (form.YYYYMMDD.idx) from the cursor in sec_state up to today -> every Form 4
//                 or 4/A whose filer CIK is one of our issuers goes into sec_f4_queue. First run starts 180 days back
//                 (the same window as Phoenix's insider_trades.json). Twice an hour.
//   mode "f4"     takes queued filings, reads each submission's ownershipDocument, writes its non-derivative
//                 transactions to sec_insider_tx. Same parsing as phoenix.py _form4_parse. Every 3 minutes.
//   mode "fin"    for the next tickers due (never done, or checked > 7 days ago), reads SEC XBRL company facts and
//                 builds the same quarterly table as fin_bundle.json (revenue, margins, cash flow, ROE, leverage...).
//                 12 companies a call, every minute (17 Dec: 46 in one call hit the worker resource limit).
//                 23 Dec 2026: a new 10-Q, 10-K, 20-F, 40-F or 6-K seen by "index" makes that company due at once.
//   mode "yfin"   the companies the SEC file cannot keep current: foreign filers without US quarterly reports (TSMC, HSBC)
//                 and the few whose SEC facts file itself lags (Citi, Duke). Reads the same quarterly lines from Yahoo, in
//                 dollars at today's rate, and only replaces a row when Yahoo's newest quarter is later. 8 a call, every
//                 5 minutes; stops at the first refusal.
//
// SEC asks for a User-Agent with a contact and at most 10 requests a second; this paces at ~6 a second.
// Every run stamps a heartbeat (lanes sec_cik, sec_index, sec_f4, sec_fin).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { factList, finish, inTurn, lastTwelve, PROFIT, profitOf, quartersOf, readFacts, RENT_AS_PROFIT, revenueOf, valueAt, withYahoo, yearBefore, yearOn, type Fact, type Quarters } from "../_shared/quarters.ts";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UA = { "User-Agent": Deno.env.get("SEC_IDENTITY") || "Phoenix Research gabriel@example.com", "Accept-Encoding": "gzip, deflate" };
const BUDGET = 105_000, GAP = 170;            // ms of work per call; ms between SEC requests (~6/s)
const LOOKBACK_DAYS = 180, FIN_PER_CALL = 12, YF_PER_CALL = 8;
const LATE_DAYS = 135;                          // newest quarter older than this = a report is missing
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function sec(url: string): Promise<Response> {            // paced fetch, one retry on 429/503
  for (let a = 0; a < 2; a++) {
    const w = GAP - (Date.now() - last); if (w > 0) await sleep(w); last = Date.now();
    const r = await fetch(url, { headers: UA });
    if (r.status !== 429 && r.status !== 503) return r;
    await sleep(2000);
  }
  return fetch(url, { headers: UA });
}
const beat = (lane: string, ok: boolean, note: string) => SB.from("heartbeats").upsert({ lane, ts: new Date().toISOString(), ok, note: note.slice(0, 300) });
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function allRows<T>(q: (from: number, to: number) => any): Promise<T[]> {     // the API returns 1,000 rows at most
  const out: T[] = [];
  for (let k = 0; k < 50000; k += 1000) { const { data, error } = await q(k, k + 999); if (error) throw error; out.push(...(data ?? [])); if ((data?.length ?? 0) < 1000) break; }
  return out;
}

// ---------------------------------------------------------------- cik
async function modeCik() {
  const r = await sec("https://www.sec.gov/files/company_tickers.json");
  if (!r.ok) throw new Error("company_tickers HTTP " + r.status);
  const j = await r.json();
  const us = new Set((await allRows<{ ticker: string }>((a, b) => SB.from("universe_meta").select("ticker").not("ticker", "like", "%.%").range(a, b))).map((x) => x.ticker));
  const rows: any[] = [];
  for (const v of Object.values(j) as any[]) {
    const t = String(v.ticker || "").toUpperCase().replace(/\./g, "-");
    if (us.has(t)) rows.push({ ticker: t, cik: Number(v.cik_str), name: v.title, updated_at: new Date().toISOString() });
  }
  const seen = new Set<string>(); const uniq = rows.filter((x) => !seen.has(x.ticker) && seen.add(x.ticker));
  for (let k = 0; k < uniq.length; k += 500) { const { error } = await SB.from("sec_cik").upsert(uniq.slice(k, k + 500)); if (error) throw error; }
  return `${uniq.length} US tickers mapped to a CIK (of ${us.size})`;
}

// ---------------------------------------------------------------- index
async function modeIndex(t0: number) {
  const cikMap = new Map<number, string>();
  for (const x of await allRows<{ ticker: string; cik: number }>((a, b) => SB.from("sec_cik").select("ticker,cik").range(a, b))) {
    if (!cikMap.has(Number(x.cik))) cikMap.set(Number(x.cik), x.ticker);
  }
  if (!cikMap.size) throw new Error("sec_cik is empty: run mode cik first");
  const { data: st } = await SB.from("sec_state").select("v").eq("k", "index_cursor").maybeSingle();
  let d = st?.v ? new Date(st.v + "T12:00:00Z") : new Date(Date.now() - LOOKBACK_DAYS * 864e5);
  const today = new Date(); let days = 0, queued = 0, missing = 0, newReports = 0;
  while (d <= today && Date.now() - t0 < BUDGET) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) + 1, ds = ymd(d).replace(/-/g, "");
      const r = await sec(`https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${q}/form.${ds}.idx`);
      if (r.status === 404 || r.status === 403) {
        missing++; await r.body?.cancel();
        if (ymd(d) >= ymd(new Date(Date.now() - 864e5))) break;   // today's or yesterday's index not out yet: try again later
      } else if (!r.ok) { throw new Error(`index ${ds} HTTP ${r.status}`); }
      else {
        const txt = await r.text(), rows: any[] = [], seen = new Set<string>(), reports = new Set<string>();
        for (const line of txt.split("\n")) {
          if (/^(10-[QK]|20-F|40-F|6-K)(\/A)?\s/.test(line)) {
            const c = line.match(/\s(\d+)\s+(?:\d{8}|\d{4}-\d{2}-\d{2})\s+edgar\/\S+\s*$/), tk = c && cikMap.get(Number(c[1]));
            if (tk) reports.add(tk);
            continue;
          }
          if (!/^4(\/A)?\s/.test(line)) continue;
          const m = line.match(/^(4(?:\/A)?)\s+.+?\s+(\d+)\s+(\d{8}|\d{4}-\d{2}-\d{2})\s+(edgar\/\S+)\s*$/);
          if (!m) continue;
          const tk = cikMap.get(Number(m[2])); if (!tk) continue;
          const acc = (m[4].match(/(\d{10}-\d{2}-\d{6})/) || [])[1]; if (!acc || seen.has(acc)) continue; seen.add(acc);
          const fd = m[3].length === 8 ? `${m[3].slice(0, 4)}-${m[3].slice(4, 6)}-${m[3].slice(6)}` : m[3];
          rows.push({ accession: acc, cik: Number(m[2]), ticker: tk, filed: fd, form: m[1], path: m[4] });
        }
        for (let k = 0; k < rows.length; k += 500) {
          const { error } = await SB.from("sec_f4_queue").upsert(rows.slice(k, k + 500), { onConflict: "accession", ignoreDuplicates: true });
          if (error) throw error;
        }
        queued += rows.length;
        const rep = [...reports];
        for (let k = 0; k < rep.length; k += 200) {
          const { error } = await SB.from("sec_fin").update({ checked_at: "2000-01-01T00:00:00Z", y_checked_at: null }).in("ticker", rep.slice(k, k + 200));
          if (error) throw error;
        }
        newReports += rep.length;
      }
      days++;
    }
    await SB.from("sec_state").upsert({ k: "index_cursor", v: ymd(d), updated_at: new Date().toISOString() });
    d = new Date(d.getTime() + 864e5);
  }
  return `${days} index days read (${missing} not published), ${queued} Form 4s queued, ${newReports} new company reports, cursor ${ymd(new Date(d.getTime() - 864e5))}`;
}

// ---------------------------------------------------------------- f4 (port of phoenix.py _form4_parse)
function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}>\\s*(?:<value>)?\\s*([^<]*?)\\s*(?:</value>)?\\s*</${name}>`, "s"));
  return m ? (m[1] || "").trim() : "";
}
const unesc = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'").replace(/&quot;/g, '"');
function form4Parse(xml: string) {
  const remarks = tag(xml, "remarks"), mrem = remarks.match(/Officer title:\s*([^.;\n]+)/i), remarkTitle = mrem ? mrem[1].trim() : "";
  const plan = ["1", "true"].includes(tag(xml, "aff10b5One"));
  const owners: [string, string][] = [];
  for (const ob of xml.match(/<reportingOwner>[\s\S]*?<\/reportingOwner>/g) ?? []) {
    const rel: string[] = [];
    if (["1", "true"].includes(tag(ob, "isDirector"))) rel.push("Director");
    if (["1", "true"].includes(tag(ob, "isOfficer"))) { let t = tag(ob, "officerTitle") || "Officer"; if (t.toLowerCase().startsWith("see remark") && remarkTitle) t = remarkTitle; rel.push(t); }
    if (["1", "true"].includes(tag(ob, "isTenPercentOwner"))) rel.push("10% owner");
    owners.push([unesc(tag(ob, "rptOwnerName")), rel.join(", ")]);
  }
  const name = owners.map((o) => o[0]).filter(Boolean).join("; ") || "unknown", role = owners.map((o) => o[1]).filter(Boolean).join("; ");
  const rows: any[] = [];
  for (const tb of xml.match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/g) ?? []) {
    const code = tag(tb, "transactionCode").toUpperCase(), sh = parseFloat(tag(tb, "transactionShares")) || null;
    const px = parseFloat(tag(tb, "transactionPricePerShare")) || null, after = parseFloat(tag(tb, "sharesOwnedFollowingTransaction"));
    rows.push({ name, role, date: tag(tb, "transactionDate").slice(0, 10) || null, code, acq_disp: tag(tb, "transactionAcquiredDisposedCode").toUpperCase(),
      side: ({ P: "buy", S: "sell" } as any)[code] ?? null, shares: sh, price: px, value: sh && px ? +(sh * px).toFixed(2) : null,
      held_after: isFinite(after) ? after : null, plan_10b5_1: plan });
  }
  return rows;
}
async function modeF4(t0: number) {
  const { data: q, error } = await SB.from("sec_f4_queue").select("accession,cik,ticker,filed,form,path,tries").eq("status", "new").order("filed", { ascending: false }).limit(600);
  if (error) throw error;
  const byCik = new Map<number, string>();
  for (const x of await allRows<{ ticker: string; cik: number }>((a, b) => SB.from("sec_cik").select("ticker,cik").order("ticker").range(a, b))) if (!byCik.has(Number(x.cik))) byCik.set(Number(x.cik), x.ticker);
  let done = 0, rowsN = 0, fail = 0;
  for (const f of q ?? []) {
    if (Date.now() - t0 > BUDGET) break;
    try {
      const r = await sec("https://www.sec.gov/Archives/" + f.path);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const txt = await r.text(), m = txt.match(/<ownershipDocument>[\s\S]*?<\/ownershipDocument>/);
      const accN = f.accession.replace(/-/g, ""), url = `https://www.sec.gov/Archives/edgar/data/${f.cik}/${accN}/`;
      const tx = m ? form4Parse(m[0]) : [];
      // The index lists a Form 4 under its issuer AND its reporting owners, so the ticker comes from the issuer
      // named inside the filing; a filing whose issuer isn't one of ours is skipped.
      const icik = m ? Number(tag(m[0], "issuerCik")) : 0, tk = byCik.get(icik) ?? (icik ? null : f.ticker);
      const rows = !tk ? [] : tx.map((x, n) => ({ accession: f.accession, n, ticker: tk, filed: f.filed, amended: f.form === "4/A", url, ...x }));
      if (rows.length) { const { error: e } = await SB.from("sec_insider_tx").upsert(rows, { onConflict: "accession,n" }); if (e) throw e; }
      await SB.from("sec_f4_queue").update({ status: "done", updated_at: new Date().toISOString() }).eq("accession", f.accession);
      done++; rowsN += rows.length;
    } catch (e) {
      fail++;
      await SB.from("sec_f4_queue").update({ status: f.tries >= 2 ? "failed" : "new", tries: f.tries + 1, err: String((e as Error).message).slice(0, 200), updated_at: new Date().toISOString() }).eq("accession", f.accession);
    }
  }
  const { count } = await SB.from("sec_f4_queue").select("*", { count: "exact", head: true }).eq("status", "new");
  return `${done} filings read, ${rowsN} transactions written, ${fail} failed, ${count ?? "?"} still queued`;
}

// ---------------------------------------------------------------- fin (SEC XBRL company facts -> fin_bundle shape)
// The quarters themselves are read in _shared/quarters.ts; here they become the table of a stock page.
const DUR = { gp: ["GrossProfit"], cogs: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"], op: ["OperatingIncomeLoss"],
  ocf: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet", "Depreciation"] };
const INST = { eq: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  ltd: ["LongTermDebt", "LongTermDebtNoncurrent"], std: ["LongTermDebtCurrent", "DebtCurrent", "ShortTermBorrowings"],
  ca: ["AssetsCurrent"], cl: ["LiabilitiesCurrent"] };
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;
function instant(g: any, names: string[], since: string): Map<string, number> {          // balance sheet: the first label that has the day, its latest filing
  const best = new Map<string, Fact & { p: number }>();
  names.forEach((n, p) => { for (const f of factList(g, n, "USD", since)) { const o = best.get(f.end); if (!o || p < o.p || (p === o.p && f.filed > o.filed)) best.set(f.end, { ...f, p }); } });
  return new Map([...best].map(([k, v]) => [k, v.val]));
}
const near = (m: Map<string, number>, end: string, tol = 10) => { if (m.has(end)) return m.get(end)!; for (const [k, v] of m) if (Math.abs(days(k, end)) <= tol) return v; return null; };
const r1 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 10) / 10;
const r2 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 100) / 100;
const r3 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 1000) / 1000;
const pct = (a: number | null, b: number | null) => a == null || b == null || !b ? null : r1(a / b * 100);

function buildFin(cf: any, price: number | null, ticker = "") {
  const g = cf?.facts?.["us-gaap"] ?? cf?.facts?.["ifrs-full"] ?? {}, since = ymd(new Date(Date.now() - 4.5 * 366 * 864e5));
  const unsure: string[] = [], rev0 = revenueOf(g, ticker, since, unsure), D: Record<string, Quarters> = { rev: rev0, ni: profitOf(g, since, rev0) }, I: Record<string, Map<string, number>> = {};
  for (const [k, n] of Object.entries(DUR)) D[k] = quartersOf(g, n, "USD", since, true, { like: rev0 });      // the other lines from the same filings as the revenue
  for (const [k, n] of Object.entries(INST)) I[k] = instant(g, n, since);
  const ends = inTurn(D.rev).slice(-12), at = (k: string, q: string) => valueAt(D[k], q)?.val ?? null,
    wk = (q: string) => { const z = D.rev.get(q)!; return Math.round((z.e - z.s + 1) / 7); };                  // Costco: 12, 12, 12 and 16 weeks
  const all = ends.map((q) => {
    const rev = at("rev", q), cogs = at("cogs", q), gpv = at("gp", q) ?? (rev != null && cogs != null ? rev - cogs : null);
    const op = RENT_AS_PROFIT.has(ticker) ? null : at("op", q), ni = at("ni", q), ocf = at("ocf", q), capex = at("capex", q), da = at("da", q);
    const eq = near(I.eq, q, 15), debt = (near(I.ltd, q, 15) ?? 0) + (near(I.std, q, 15) ?? 0), ca = near(I.ca, q, 15), cl = near(I.cl, q, 15);
    const fcf = ocf != null ? ocf - (capex ?? 0) : null, ebitda = op != null && da != null ? op + da : null;
    return { q, revenue_B: r3(rev != null ? rev / 1e9 : null), rev_qoq: null, rev_yoy: null,
      gross_margin: pct(gpv, rev), op_margin: pct(op, rev), net_margin: pct(ni, rev), net_income_B: r3(ni != null ? ni / 1e9 : null),
      ocf_B: r3(ocf != null ? ocf / 1e9 : null), fcf_B: r3(fcf != null ? fcf / 1e9 : null), fcf_margin: pct(fcf, rev),
      ebitda_B: r3(ebitda != null ? ebitda / 1e9 : null), ebitda_margin: pct(ebitda, rev),
      roe: eq && eq > 0 && ni != null ? r1(ni / eq * 100) : null, debt_equity: eq && eq > 0 && debt ? r2(debt / eq) : null, current_ratio: ca && cl ? r2(ca / cl) : null, ...(Math.abs(wk(q) - 13) > 1 || ends.some((e) => Math.abs(wk(e) - 13) > 1) ? { weeks: wk(q) } : {}) };
  });
  // growth on a year earlier from the numbers before rounding, and on the same way of counting. step: from this quarter on the company counts differently (it sold or spun off a part)
  (all as any[]).forEach((x, i) => { const v = D.rev.get(x.q)!, p = i ? D.rev.get(ends[i - 1])! : null; x.rev_yoy = r1(yearOn(v, D.rev)); if (yearBefore(v, D.rev)?.step) x.step = true; if (p && v.s - p.e > 20 && v.s - p.e < 70) x.moved = true;      // FedEx, Ferguson: a few odd months between an old fiscal year and a new one
    if (p && p.val && v.e - p.e <= 130 && !x.step) x.rev_qoq = r1((v.val / p.val - 1) * 100); });
  const quarters = all.slice(-8), last = quarters.at(-1)?.q;
  // foreign filers (20-F, 40-F) count ordinary shares, not the ADRs the price is for: no market value from those
  const sh = factList(cf?.facts?.dei ?? {}, "EntityCommonStockSharesOutstanding", "shares").filter((x) => /^10-/.test(x.form)).sort((a, b) => a.end.localeCompare(b.end)).pop()?.val ?? null;
  const mcap = sh && price ? sh * price : null, year = last ? lastTwelve(g, PROFIT, last, since) : null;
  return finish({ name: cf?.entityName ?? null, mcap_B: mcap ? r2(mcap / 1e9) : null, pe: null, shares_B: sh ? r3(sh / 1e9) : null, ttm_ni_B: null, ttm_year: year == null ? null : r3(year / 1e9),
    sector: null, industry: null, source: "SEC XBRL company facts", quarters, ...(unsure.some((u) => u > (quarters[0]?.q ?? "9")) ? { unsure: [...new Set(unsure)].filter((u) => u > quarters[0].q).sort() } : {}) });
}

// ---------------------------------------------------------------- yfin (Yahoo quarterly lines -> the same shape)
const YF: Record<string, string> = { rev: "TotalRevenue", gp: "GrossProfit", op: "OperatingIncome", ni: "NetIncomeCommonStockholders", ocf: "OperatingCashFlow",
  capex: "CapitalExpenditure", ebitda: "EBITDA", eq: "StockholdersEquity", debt: "TotalDebt", ca: "CurrentAssets", cl: "CurrentLiabilities", oprev: "OperatingRevenue", cor: "CostOfRevenue", nebitda: "NormalizedEBITDA" };
// the number comes as raw: 1.2e10, raw: "1.2e10" or raw: {source: "1.2e10", parsedValue: 1.2e10}
function yNum(rv: any): number | null {
  const a = rv?.raw ?? rv, b = a && typeof a === "object" ? a.parsedValue ?? a.source ?? a.raw : a, n = b == null || b === "" ? NaN : Number(b);
  return isFinite(n) ? n : null;
}
function buildYahoo(j: any, name: string | null, fx: number) {
  const M: Record<string, Map<string, number>> = {};
  for (const k of Object.keys(YF)) M[k] = new Map();
  for (const x of j?.timeseries?.result ?? []) {
    const ty = x?.meta?.type?.[0] ?? "", k = Object.keys(YF).find((z) => ty === "quarterly" + YF[z]); if (!k) continue;
    for (const v of x[ty] ?? []) { const n = yNum(v?.reportedValue); if (v?.asOfDate && n != null && !/^(12M|TTM|6M)$/.test(v.periodType ?? "")) M[k].set(v.asOfDate, n); }
  }
  // Yahoo often leaves TotalRevenue and EBITDA empty (23 Dec 2026). Gross profit plus its cost is the total by definition;
  // operating revenue comes last: it can be before sales taxes (Ambev: a third too high)
  for (const [q, v] of M.gp) if (!M.rev.has(q) && M.cor.has(q)) M.rev.set(q, v + Math.abs(M.cor.get(q)!));
  for (const [q, v] of M.oprev) if (!M.rev.has(q)) M.rev.set(q, v);
  for (const [q, v] of M.nebitda) if (!M.ebitda.has(q)) M.ebitda.set(q, v);
  const ends = [...M.rev.keys()].sort(), B = (x: number | null | undefined) => x == null ? null : r3(x * fx / 1e9);
  const quarters: any[] = ends.map((q) => {
    const g = (k: string) => M[k].get(q) ?? null, rev = g("rev"), ocf = g("ocf"), cap = g("capex"), fcf = ocf != null ? ocf + (cap ?? 0) : null, eq = g("eq"), debt = g("debt"), ni = g("ni");   // Yahoo's capital spending is negative
    const prev = ends.filter((e) => e < q && days(e, q) <= 130).pop(), yago = ends.find((e) => Math.abs(days(e, q) - 365) <= 20);
    return { q, revenue_B: B(rev), rev_qoq: prev && M.rev.get(prev) ? r1((rev! / M.rev.get(prev)! - 1) * 100) : null, rev_yoy: yago && M.rev.get(yago) ? r1((rev! / M.rev.get(yago)! - 1) * 100) : null,
      gross_margin: pct(g("gp"), rev), op_margin: pct(g("op"), rev), net_margin: pct(ni, rev), net_income_B: B(ni), ocf_B: B(ocf), fcf_B: B(fcf), fcf_margin: pct(fcf, rev),
      ebitda_B: B(g("ebitda")), ebitda_margin: pct(g("ebitda"), rev), roe: eq && eq > 0 && ni != null ? r1(ni / eq * 100) : null, debt_equity: eq && eq > 0 && debt ? r2(debt / eq) : null,
      current_ratio: g("ca") && g("cl") ? r2(g("ca")! / g("cl")!) : null };
  }).slice(-8);
  return { name, mcap_B: null, pe: null, sector: null, industry: null, source: "Yahoo Finance", quarters };
}
const YUA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
async function yget(u: string) { const r = await fetch(u, { headers: YUA }); if (!r.ok) { await r.body?.cancel(); throw new Error("Yahoo HTTP " + r.status); } return await r.json(); }
// 23 Dec 2026: without Yahoo's cookie and crumb the answer can be "ok" but empty, so an empty answer is asked again with them
let ck: { cookie: string; crumb: string; at: number } | null = null;
async function crumb() {
  if (ck && Date.now() - ck.at < 30 * 60e3) return ck;
  const r = await fetch("https://fc.yahoo.com/", { headers: YUA }); await r.body?.cancel();
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  const c = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", { headers: { ...YUA, Cookie: cookie } }), t = (await c.text()).trim();
  if (!c.ok || !t || t.length > 40) throw new Error("Yahoo HTTP " + (c.ok ? "no crumb" : c.status));
  return ck = { cookie, crumb: t, at: Date.now() };
}
const hasRows = (j: any) => (j?.timeseries?.result ?? []).some((x: any) => Object.keys(x ?? {}).some((k) => k.startsWith("quarterly") && (x[k] ?? []).some((v: any) => v?.reportedValue)));
async function yseries(u: string) {
  const j = await yget(u); if (hasRows(j)) return j;
  const k = await crumb(), r = await fetch(u + "&crumb=" + encodeURIComponent(k.crumb), { headers: { ...YUA, Cookie: k.cookie } });
  if (!r.ok) { await r.body?.cancel(); throw new Error("Yahoo HTTP " + r.status); }
  return await r.json();
}
const fxOf = new Map<string, number>([["USD", 1]]);
async function fxUsd(cur: string) {
  if (!fxOf.has(cur)) {
    const m = (await yget(`https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=1d&symbols=${encodeURIComponent(cur + "USD=X")}`))?.spark?.result?.[0]?.response?.[0]?.meta?.regularMarketPrice;
    if (!(m > 0)) throw new Error("no rate for " + cur); fxOf.set(cur, m);
  }
  return fxOf.get(cur)!;
}
async function modeYfin(t0: number) {
  const late = ymd(new Date(Date.now() - LATE_DAYS * 864e5)), week = new Date(Date.now() - 7 * 864e5).toISOString();
  const top = new Set((await allRows<{ ticker: string }>((a, b) => SB.from("universe_meta").select("ticker").eq("tier", "top").order("ticker").range(a, b))).map((x) => x.ticker));
  const due = (await allRows<{ ticker: string; last_q: string | null; y_checked_at: string | null; holes: string[] | null }>((a, b) => SB.from("sec_fin").select("ticker,last_q,y_checked_at,holes:f->holes").order("ticker").range(a, b)))
    .filter((x) => (!x.last_q || x.last_q < late || x.holes) && (!x.y_checked_at || Date.parse(x.y_checked_at) < Date.parse(week)))
    .sort((a, b) => Number(top.has(b.ticker)) - Number(top.has(a.ticker)) || a.ticker.localeCompare(b.ticker));
  let done = 0, better = 0, fail = 0, stop = "", empty = "";
  for (const x of due.slice(0, YF_PER_CALL)) {
    if (Date.now() - t0 > BUDGET) break;
    try {
      const now = new Date(), p2 = Math.floor(now.getTime() / 1000), types = Object.values(YF).map((v) => "quarterly" + v).join(",");
      const j = await yseries(`https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(x.ticker)}?symbol=${encodeURIComponent(x.ticker)}&type=${types}&period1=${p2 - 3 * 366 * 86400}&period2=${p2}`);
      const cur = (j?.timeseries?.result ?? []).flatMap((r: any) => Object.keys(r ?? {}).filter((k) => k.startsWith("quarterly")).flatMap((k) => r[k] ?? [])).find((v: any) => v?.currencyCode)?.currencyCode ?? "USD";
      const { data: nm } = await SB.from("sec_cik").select("name").eq("ticker", x.ticker).maybeSingle();
      const f: any = buildYahoo(j, nm?.name ?? null, await fxUsd(cur)), lq = f.quarters.at(-1)?.q ?? null;
      if (cur !== "USD") f.currency = cur;
      if (!lq && !empty) empty = x.ticker + " " + (j?.timeseries?.result ?? []).map((z: any) => z?.meta?.type?.[0] + ":" + (z?.[z?.meta?.type?.[0]]?.length ?? "-")).join(",").replaceAll("quarterly", "").slice(0, 300);
      const upd: any = { y_checked_at: now.toISOString() };
      // 1 Jan 2027: Yahoo's quarters go in beside the SEC's. Before, a later Yahoo row replaced the whole SEC row, with its own holes (Duke, AEP: June 2026)
      const { data: row } = await SB.from("sec_fin").select("f").eq("ticker", x.ticker).maybeSingle(), sec = row?.f && row.f.source !== "Yahoo Finance" ? row.f : null;
      const both = sec && cur === "USD" && lq ? withYahoo(sec, f.quarters) : null, put = both ?? (lq && (!x.last_q || days(x.last_q, lq) > 20) ? finish(f) : null);
      if (put) { Object.assign(upd, { f: put, nq: put.quarters.length, last_q: put.quarters.at(-1).q, updated_at: now.toISOString() }); better++; }
      const { error } = await SB.from("sec_fin").update(upd).eq("ticker", x.ticker); if (error) throw error;
      done++;
    } catch (e) {
      const m = String((e as Error).message || e); fail++;
      if (/HTTP (401|403|429|999)/.test(m)) { stop = m; break; }
      await SB.from("sec_fin").update({ y_checked_at: new Date().toISOString() }).eq("ticker", x.ticker);
    }
    await sleep(900);
  }
  if (stop && !done) throw new Error(`${stop}: Yahoo refused, tried again at the next run`);
  return `${done} read, ${better} brought up to date, ${fail} failed, ${Math.max(0, due.length - done)} still to check${stop ? " · stopped: " + stop : ""}${empty ? " · empty: " + empty : ""}`;
}
async function modeFin(t0: number) {
  const ck = await allRows<{ ticker: string; cik: number }>((a, b) => SB.from("sec_cik").select("ticker,cik").range(a, b));
  const top = new Set((await allRows<{ ticker: string }>((a, b) => SB.from("universe_meta").select("ticker").eq("tier", "top").range(a, b))).map((x) => x.ticker));
  const fin = new Map((await allRows<{ ticker: string; checked_at: string }>((a, b) => SB.from("sec_fin").select("ticker,checked_at").range(a, b))).map((x) => [x.ticker, x.checked_at]));
  const weekAgo = Date.now() - 7 * 864e5, FIX_AT = Date.parse("2027-01-01T15:24:00Z");   // rows built before the last reader fix (long quarters, missing reports, banks) are redone
  const due = ck.filter((x) => !fin.get(x.ticker) || Date.parse(fin.get(x.ticker)!) < weekAgo || Date.parse(fin.get(x.ticker)!) < FIX_AT)
    .sort((a, b) => (Number(!!fin.get(a.ticker)) - Number(!!fin.get(b.ticker))) || (Number(top.has(b.ticker)) - Number(top.has(a.ticker))) || a.ticker.localeCompare(b.ticker));
  let done = 0, withQ = 0, fail = 0;
  for (const x of due.slice(0, FIN_PER_CALL)) {          // company-facts files are several MB: a few per call stays inside the worker's limits
    if (Date.now() - t0 > BUDGET - 8000) break;
    try {
      const now = new Date().toISOString();
      const cf = await readFacts(async (cik) => { const r = await sec(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`); if (r.ok) return await r.json(); await r.body?.cancel(); if (r.status === 404) return null; throw new Error("HTTP " + r.status); }, x.cik, x.ticker);
      if (!cf) { await SB.from("sec_fin").upsert({ ticker: x.ticker, cik: x.cik, checked_at: now }); done++; continue; }
      const { data: p } = await SB.from("prices_universe").select("last").eq("ticker", x.ticker).maybeSingle();
      const { data: old } = await SB.from("sec_fin").select("last_q,f").eq("ticker", x.ticker).maybeSingle(), yah = old?.f?.source === "Yahoo Finance";
      let f: any = buildFin(cf, p?.last ? Number(p.last) : null, x.ticker);
      const extra = old?.f?.currency ? [] : (old?.f?.quarters ?? []).filter((q: any) => yah || q.src === "Yahoo"); if (extra.length) f = withYahoo(f, extra, !yah) ?? f;      // what Yahoo had already filled in stays
      const nq = f.quarters.filter((q: any) => q.revenue_B != null).length, lq = f.quarters.at(-1)?.q ?? null;
      const keep = yah && (!lq || (old!.last_q && days(lq, old!.last_q) > 20));   // Yahoo's row has a later quarter and could not be joined
      const { error } = await SB.from("sec_fin").upsert(keep ? { ticker: x.ticker, cik: x.cik, checked_at: now } : { ticker: x.ticker, cik: x.cik, f: nq ? f : null, nq, last_q: lq, checked_at: now, updated_at: now, ...(f.holes && !old?.f?.holes ? { y_checked_at: null } : {}) });
      if (error) throw error;
      done++; if (nq) withQ++;
    } catch (e) { fail++; if (fail > 5) break; }
  }
  const { count: gaps } = await SB.from("sec_fin").select("ticker", { count: "exact", head: true }).not("f->holes", "is", null);
  return `${done} companies read (${withQ} with quarterly data), ${fail} failed, ${Math.max(0, due.length - done)} still due, ${gaps ?? "?"} with a quarter missing`;
}

Deno.serve(async (req) => {
  const t0 = Date.now(); let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const mode = String(body?.mode || "");
  const run = ({ cik: modeCik, index: modeIndex, f4: modeF4, fin: modeFin, yfin: modeYfin } as Record<string, (t: number) => Promise<string>>)[mode];
  if (!run) return json({ error: "mode must be cik, index, f4, fin or yfin" }, 400);
  const lane = "sec_" + mode;
  try { const note = await run(t0); await beat(lane, true, note + ` · ${((Date.now() - t0) / 1000).toFixed(0)}s`); return json({ ok: true, mode, note }); }
  catch (e) { const msg = String((e as Error)?.message ?? e); await beat(lane, false, msg); return json({ ok: false, mode, error: msg }, 500); }
});
