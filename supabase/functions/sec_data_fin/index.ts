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
//
// SEC asks for a User-Agent with a contact and at most 10 requests a second; this paces at ~6 a second.
// Every run stamps a heartbeat (lanes sec_cik, sec_index, sec_f4, sec_fin).

import { createClient } from "jsr:@supabase/supabase-js@2";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UA = { "User-Agent": Deno.env.get("SEC_IDENTITY") || "Phoenix Research gabriel@example.com", "Accept-Encoding": "gzip, deflate" };
const BUDGET = 105_000, GAP = 170;            // ms of work per call; ms between SEC requests (~6/s)
const LOOKBACK_DAYS = 180, FIN_PER_CALL = 12;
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
  const today = new Date(); let days = 0, queued = 0, missing = 0;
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
        const txt = await r.text(), rows: any[] = [], seen = new Set<string>();
        for (const line of txt.split("\n")) {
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
      }
      days++;
    }
    await SB.from("sec_state").upsert({ k: "index_cursor", v: ymd(d), updated_at: new Date().toISOString() });
    d = new Date(d.getTime() + 864e5);
  }
  return `${days} index days read (${missing} not published), ${queued} Form 4s queued, cursor ${ymd(new Date(d.getTime() - 864e5))}`;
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
type Fact = { start?: string; end: string; val: number; filed: string; form: string };
const DUR = { rev: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "RevenuesNetOfInterestExpense"],
  gp: ["GrossProfit"], cogs: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"], op: ["OperatingIncomeLoss"],
  ni: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  ocf: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet", "Depreciation"] };
const INST = { eq: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  ltd: ["LongTermDebt", "LongTermDebtNoncurrent"], std: ["LongTermDebtCurrent", "DebtCurrent", "ShortTermBorrowings"],
  ca: ["AssetsCurrent"], cl: ["LiabilitiesCurrent"] };
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;
const okForm = (f: string) => /^(10-Q|10-K|20-F|40-F|6-K)/.test(f || "");

// Companies change labels over the years (Revenues -> RevenueFromContractWithCustomer...), so every listed label is
// read and merged: for each period the earliest label in the list that has it wins, latest filing first.
function factsOf(g: any, names: string[], unit = "USD"): Fact[] {
  const out = new Map<string, Fact & { p: number }>();
  names.forEach((n, p) => {
    for (const x of (g?.[n]?.units?.[unit] ?? []) as any[]) {
      if (!okForm(x.form) || typeof x.val !== "number") continue;
      const k = (x.start ?? "") + "|" + x.end, o = out.get(k);
      if (!o || p < o.p || (p === o.p && x.filed > o.filed)) out.set(k, { ...x, p });
    }
  });
  return [...out.values()];
}
function quarterly(facts: Fact[]): Map<string, number> {          // end date -> value for that ~3-month period
  const best = new Map<string, Fact>();                            // latest filing wins for each (start, end)
  for (const f of facts) { if (!f.start) continue; const k = f.start + "|" + f.end, o = best.get(k); if (!o || f.filed > o.filed) best.set(k, f); }
  const F = [...best.values()], Q = new Map<string, number>();
  for (const f of F) { const d = days(f.start!, f.end); if (d >= 80 && d <= 100) Q.set(f.end, f.val); }
  const byStart = new Map<string, Fact[]>(); for (const f of F) { const a = byStart.get(f.start!) ?? []; a.push(f); byStart.set(f.start!, a); }
  for (const arr of byStart.values()) {                            // year-to-date chains: 6M - 3M, 9M - 6M, 12M - 9M
    arr.sort((a, b) => a.end.localeCompare(b.end));
    for (let i = 1; i < arr.length; i++) { const gap = days(arr[i - 1].end, arr[i].end); if (gap >= 80 && gap <= 100 && !Q.has(arr[i].end)) Q.set(arr[i].end, arr[i].val - arr[i - 1].val); }
  }
  return Q;
}
function instant(facts: Fact[]): Map<string, number> {
  const best = new Map<string, Fact>(); for (const f of facts) { const o = best.get(f.end); if (!o || f.filed > o.filed) best.set(f.end, f); }
  return new Map([...best].map(([k, v]) => [k, v.val]));
}
const near = (m: Map<string, number>, end: string, tol = 10) => { if (m.has(end)) return m.get(end)!; for (const [k, v] of m) if (Math.abs(days(k, end)) <= tol) return v; return null; };
const r1 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 10) / 10;
const r2 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 100) / 100;
const r3 = (x: number | null) => x == null || !isFinite(x) ? null : Math.round(x * 1000) / 1000;
const pct = (a: number | null, b: number | null) => a == null || b == null || !b ? null : r1(a / b * 100);

function buildFin(cf: any, price: number | null) {
  const g = cf?.facts?.["us-gaap"] ?? cf?.facts?.["ifrs-full"] ?? {};
  const D: Record<string, Map<string, number>> = {}, I: Record<string, Map<string, number>> = {};
  for (const [k, n] of Object.entries(DUR)) D[k] = quarterly(factsOf(g, n));
  for (const [k, n] of Object.entries(INST)) I[k] = instant(factsOf(g, n));
  const ends = [...D.rev.keys()].sort().slice(-12);
  const quarters = ends.map((q) => {
    const rev = D.rev.get(q) ?? null, gpv = near(D.gp, q) ?? (rev != null && near(D.cogs, q) != null ? rev - near(D.cogs, q)! : null);
    const op = near(D.op, q), ni = near(D.ni, q), ocf = near(D.ocf, q), capex = near(D.capex, q), da = near(D.da, q);
    const eq = near(I.eq, q, 15), debt = (near(I.ltd, q, 15) ?? 0) + (near(I.std, q, 15) ?? 0), ca = near(I.ca, q, 15), cl = near(I.cl, q, 15);
    const prev = ends.filter((e) => e < q).pop(), yago = ends.find((e) => Math.abs(days(e, q) - 365) <= 20);
    const fcf = ocf != null ? ocf - (capex ?? 0) : null, ebitda = op != null && da != null ? op + da : null;
    return { q, revenue_B: r3(rev != null ? rev / 1e9 : null),
      rev_qoq: prev && D.rev.get(prev) ? r1((rev! / D.rev.get(prev)! - 1) * 100) : null,
      rev_yoy: yago && D.rev.get(yago) ? r1((rev! / D.rev.get(yago)! - 1) * 100) : null,
      gross_margin: pct(gpv, rev), op_margin: pct(op, rev), net_margin: pct(ni, rev), net_income_B: r3(ni != null ? ni / 1e9 : null),
      ocf_B: r3(ocf != null ? ocf / 1e9 : null), fcf_B: r3(fcf != null ? fcf / 1e9 : null), fcf_margin: pct(fcf, rev),
      ebitda_B: r3(ebitda != null ? ebitda / 1e9 : null), ebitda_margin: pct(ebitda, rev),
      roe: eq && eq > 0 && ni != null ? r1(ni / eq * 100) : null, debt_equity: eq && eq > 0 && debt ? r2(debt / eq) : null, current_ratio: ca && cl ? r2(ca / cl) : null };
  }).slice(-8);
  const sh = factsOf(cf?.facts?.dei ?? {}, ["EntityCommonStockSharesOutstanding"], "shares").sort((a, b) => a.end.localeCompare(b.end)).pop()?.val ?? null;
  const mcap = sh && price ? sh * price : null, ttm = quarters.slice(-4).reduce((s, x) => s + (x.net_income_B ?? NaN), 0);
  return { name: cf?.entityName ?? null, mcap_B: mcap ? r2(mcap / 1e9) : null, pe: mcap && quarters.length >= 4 && ttm > 0 ? r1(mcap / 1e9 / ttm) : null,
    sector: null, industry: null, source: "SEC XBRL company facts", quarters };
}
async function modeFin(t0: number) {
  const ck = await allRows<{ ticker: string; cik: number }>((a, b) => SB.from("sec_cik").select("ticker,cik").range(a, b));
  const top = new Set((await allRows<{ ticker: string }>((a, b) => SB.from("universe_meta").select("ticker").eq("tier", "top").range(a, b))).map((x) => x.ticker));
  const fin = new Map((await allRows<{ ticker: string; checked_at: string }>((a, b) => SB.from("sec_fin").select("ticker,checked_at").range(a, b))).map((x) => [x.ticker, x.checked_at]));
  const weekAgo = Date.now() - 7 * 864e5, FIX_AT = Date.parse("2026-12-17T11:50:00Z");   // rows built before the label-merge fix are redone
  const due = ck.filter((x) => !fin.get(x.ticker) || Date.parse(fin.get(x.ticker)!) < weekAgo || Date.parse(fin.get(x.ticker)!) < FIX_AT)
    .sort((a, b) => (Number(!!fin.get(a.ticker)) - Number(!!fin.get(b.ticker))) || (Number(top.has(b.ticker)) - Number(top.has(a.ticker))) || a.ticker.localeCompare(b.ticker));
  let done = 0, withQ = 0, fail = 0;
  for (const x of due.slice(0, FIN_PER_CALL)) {          // company-facts files are several MB: a few per call stays inside the worker's limits
    if (Date.now() - t0 > BUDGET - 8000) break;
    try {
      const r = await sec(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(x.cik).padStart(10, "0")}.json`);
      const now = new Date().toISOString();
      if (r.status === 404) { await r.body?.cancel(); await SB.from("sec_fin").upsert({ ticker: x.ticker, cik: x.cik, f: null, nq: 0, checked_at: now }); done++; continue; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      const cf = await r.json();
      const { data: p } = await SB.from("prices_universe").select("last").eq("ticker", x.ticker).maybeSingle();
      const f = buildFin(cf, p?.last ? Number(p.last) : null), nq = f.quarters.filter((q) => q.revenue_B != null).length;
      const { error } = await SB.from("sec_fin").upsert({ ticker: x.ticker, cik: x.cik, f: nq ? f : null, nq, last_q: f.quarters.at(-1)?.q ?? null, checked_at: now, updated_at: now });
      if (error) throw error;
      done++; if (nq) withQ++;
    } catch (e) { fail++; if (fail > 5) break; }
  }
  return `${done} companies read (${withQ} with quarterly data), ${fail} failed, ${Math.max(0, due.length - done)} still due`;
}

Deno.serve(async (req) => {
  const t0 = Date.now(); let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const mode = String(body?.mode || "");
  const run = ({ cik: modeCik, index: modeIndex, f4: modeF4, fin: modeFin } as Record<string, (t: number) => Promise<string>>)[mode];
  if (!run) return json({ error: "mode must be cik, index, f4 or fin" }, 400);
  const lane = "sec_" + mode;
  try { const note = await run(t0); await beat(lane, true, note + ` · ${((Date.now() - t0) / 1000).toFixed(0)}s`); return json({ ok: true, mode, note }); }
  catch (e) { const msg = String((e as Error)?.message ?? e); await beat(lane, false, msg); return json({ ok: false, mode, error: msg }, 500); }
});
