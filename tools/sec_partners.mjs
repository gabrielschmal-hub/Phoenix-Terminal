// Who files together with whom: the same report listed under more than one SEC number. Then: which partner has the reports that a company's own file lacks.
// Run where the SEC can be reached:  SEC_IDENTITY="Name mail@example.com" node --experimental-strip-types tools/sec_partners.mjs ciks.json out.json
// ciks.json is {"TICKER": number}; the result goes into supabase/functions/_shared/partners.ts (used partners first).
import fs from "node:fs"; import { adopt, joinFacts, OLD_CIK, profitOf } from "../supabase/functions/_shared/quarters.ts";
const L = JSON.parse(fs.readFileSync(process.argv[2])), UA = { "User-Agent": process.env.SEC_IDENTITY }, by = new Map(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
for (const q of [1, 2, 3, 4]) { const r = await fetch(`https://www.sec.gov/Archives/edgar/full-index/${new Date().getFullYear()}/QTR${q}/form.idx`, { headers: UA }); console.log("index", q, r.status); if (!r.ok) continue; const t = await r.text();
  for (const l of t.split("\n")) { if (!/^(10-[QK](T)?|20-F|40-F)\s/.test(l)) continue; const m = l.match(/\s(\d+)\s+\d{4}-\d{2}-\d{2}\s+(edgar\/\S+)\s*$/); if (!m) continue; const a = (m[2].match(/(\d{10}-\d{2}-\d{6})/) || [])[1]; if (a) by.set(a, [...(by.get(a) ?? []), Number(m[1])]); } await nap(500); }
const of = new Map(); for (const c of by.values()) if (c.length > 1) for (const x of c) { const m = of.get(x) ?? new Map(); for (const y of c) if (y !== x) m.set(y, (m.get(y) ?? 0) + 1); of.set(x, m); }
const memo = new Map(), get = async (c) => { if (memo.has(c)) return memo.get(c); for (let a = 0; a < 4; a++) { await nap(130); const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(c).padStart(10, "0")}.json`, { headers: UA }).catch(() => null); if (r?.ok) { const j = await r.json(); return j; } if (r?.status === 404) return null; await nap(3000); } return null; };
const day = (d) => Date.parse(d) / 864e5, today = Date.now() / 864e5, state = (cf) => { const e = [...profitOf(cf.facts?.["us-gaap"] ?? {}, "2024-09-01").values()].map((q) => q.e).sort((a, b) => a - b); return { last: e.length ? new Date(e.at(-1) * 864e5).toISOString().slice(0, 10) : null, gap: e.filter((x, i) => i && x - e[i - 1] > 130).length, short: !e.length || today - e.at(-1) > 128 || e.some((x, i) => i && x - e[i - 1] > 130) }; };
const out = {}; let n = 0;
for (const [t, c] of Object.entries(L)) { const p = [...(of.get(c) ?? new Map())].sort((a, b) => b[1] - a[1]).map(([x]) => x); if (!p.length) continue; n++;
  let cf = await get(c); if (!cf) continue; if (OLD_CIK[t]) cf = joinFacts(cf, await get(OLD_CIK[t])); const before = state(cf), used = []; let now = before;
  if (before.short) for (const x of p.slice(0, 14)) { const f = await get(x); const m = f && adopt(cf, f); if (m) { cf = m; used.push(x); now = state(cf); if (!now.short) break; } }
  out[t] = { p: p.slice(0, 14), n: p.length, before, now, used }; }
fs.writeFileSync(process.argv[3], JSON.stringify(out)); console.log(n, "companies file with a partner"); for (const [t, x] of Object.entries(out)) if (x.before.short) console.log(t, JSON.stringify(x.before), "->", JSON.stringify(x.now), "via", x.used.join(","));
