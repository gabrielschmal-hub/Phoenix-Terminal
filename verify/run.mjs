// every company's real filings through the new reader, and Yahoo's own numbers beside it. Writes files only.
import fs from "node:fs"; import { buildFin, buildYahoo, yseries, fxUsd, YF } from "./fin.ts"; import { joinFacts, OLD_CIK, factList } from "./quarters.ts";
const L = JSON.parse(fs.readFileSync("verify/list.json")), UA = { "User-Agent": process.env.SEC_IDENTITY }, out = {}, err = {}, year = {}, t0 = Date.now(); let cpu = 0;
const nap = (ms) => new Promise((r) => setTimeout(r, ms)), get = async (c) => { for (let a = 0; a < 4; a++) { const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(c).padStart(10, "0")}.json`, { headers: UA }).catch(() => null); if (r?.ok) return r.json(); if (r?.status === 404) return null; await nap(3000 * (a + 1)); } throw new Error("no answer"); };
const todo = Object.entries(L.cik); let next = 0, n = 0;
const REV = ["RevenuesNetOfInterestExpense", "Revenues", "RegulatedAndUnregulatedOperatingRevenue", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "InterestIncomeExpenseNet", "NoninterestIncome"], NI = ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"];
async function lane() {
  while (todo.length) {
    const [t, c] = todo.shift(), wait = next - Date.now(); next = Math.max(Date.now(), next) + 135; if (wait > 0) await nap(wait);
    try {
      let cf = await get(c); if (!cf) { err[t] = "404"; continue; } if (OLD_CIK[t]) { next += 135; cf = joinFacts(cf, await get(OLD_CIK[t])); }
      const a = performance.now(); out[t] = buildFin(cf, null, t); cpu += performance.now() - a;
      const g = cf.facts?.["us-gaap"] ?? {}, y = {};                                  // the full years exactly as the annual reports give them
      for (const k of [...REV, ...NI]) for (const f of factList(g, k, "USD", "2024-06-01")) if (f.start && /^10-K/.test(f.form)) { const d = (Date.parse(f.end) - Date.parse(f.start)) / 864e5; if (d > 340 && d < 385) ((y[f.end] ??= {})[k] ??= []).push([f.filed, f.val]); }
      year[t] = y;
    } catch (e) { err[t] = String(e.message); }
    if (++n % 250 === 0) console.log(n, "read", ((Date.now() - t0) / 1000).toFixed(0) + "s", "reader", (cpu / n).toFixed(1) + " ms each");
  }
}
await Promise.all(Array.from({ length: 6 }, lane)); fs.writeFileSync("verify/out/fin.json", JSON.stringify(out)); fs.writeFileSync("verify/out/year.json", JSON.stringify(year)); console.log(Object.keys(out).length, "companies,", Object.keys(err).length, "without");
const Y = {}; let bad = 0;
for (const t of L.yahoo) {
  const p2 = Math.floor(Date.now() / 1000), types = Object.values(YF).map((v) => "quarterly" + v).join(",");
  try {
    const j = await yseries(`https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(t)}?symbol=${encodeURIComponent(t)}&type=${types}&period1=${p2 - 3 * 366 * 86400}&period2=${p2}`);
    const cur = (j?.timeseries?.result ?? []).flatMap((r) => Object.keys(r ?? {}).filter((k) => k.startsWith("quarterly")).flatMap((k) => r[k] ?? [])).find((v) => v?.currencyCode)?.currencyCode ?? "USD";
    Y[t] = { cur, q: buildYahoo(j, t, cur === "USD" ? 1 : await fxUsd(cur)).quarters }; bad = 0;
  } catch (e) { err["y:" + t] = String(e.message); if (++bad > 15) { console.log("Yahoo stopped:", e.message); break; } await nap(4000); }
  await nap(450);
}
fs.writeFileSync("verify/out/yahoo.json", JSON.stringify(Y)); fs.writeFileSync("verify/out/err.json", JSON.stringify(err)); console.log(Object.keys(Y).length, "read at Yahoo");
