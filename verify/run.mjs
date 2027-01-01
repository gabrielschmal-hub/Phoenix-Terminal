// every company's complete filings through the finished reader, as the two functions will run it. Writes files only.
import fs from "node:fs"; import { buildFin } from "./fin.ts"; import { pickQuarters } from "./extra.ts"; import { joinFacts, OLD_CIK, quartersOf } from "./quarters.ts";
const L = JSON.parse(fs.readFileSync("verify/list.json")), UA = { "User-Agent": process.env.SEC_IDENTITY }, out = {}, ex = {}, eps = {}, err = {}; let cpu = 0, worst = [0, ""], n = 0, next = 0; const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (c) => { for (let a = 0; a < 4; a++) { const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(c).padStart(10, "0")}.json`, { headers: UA }).catch(() => null); if (r?.ok) return r.json(); if (r?.status === 404) return null; await nap(3000 * (a + 1)); } throw new Error("no answer"); };
const todo = Object.entries(L.cik);
async function lane() { while (todo.length) { const [t, c] = todo.shift(), w = next - Date.now(); next = Math.max(Date.now(), next) + 135; if (w > 0) await nap(w);
  try { let cf = await get(c); if (!cf) { err[t] = "404"; continue; } if (OLD_CIK[t]) cf = joinFacts(cf, await get(OLD_CIK[t]));
    const a = performance.now(); out[t] = buildFin(cf, 100, t); ex[t] = pickQuarters(cf, 7, t); const d = performance.now() - a; cpu += d; if (d > worst[0]) worst = [d, t];
    const g = cf.facts?.["us-gaap"] ?? {}, E = quartersOf(g, ["EarningsPerShareBasic", "EarningsPerShareBasicAndDiluted", "EarningsPerShareDiluted"], "USD/shares", "2024-06-01"), S = quartersOf(g, ["WeightedAverageNumberOfSharesOutstandingBasic", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfDilutedSharesOutstanding"], "shares", "2024-06-01", false);
    eps[t] = [...E.values()].filter((q) => !q.x).map((q) => [q.end, q.val, S.get(q.end)?.val ?? null]); } catch (e) { err[t] = String(e.stack).slice(0, 300); } n++; } }
await Promise.all(Array.from({ length: 6 }, lane)); for (const [k, v] of Object.entries({ fin: out, extra: ex, eps, err })) fs.writeFileSync(`verify/out/${k}.json`, JSON.stringify(v)); console.log(n, "read, per company", (cpu / n).toFixed(1), "ms, slowest", worst);
