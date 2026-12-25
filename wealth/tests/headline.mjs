// node tests/headline.mjs  · checks the letter notices, with invented plans
import { headline, quiet } from "../supabase/functions/wealth-letters-push/headline.ts";
const meta = { accounts: [{ id: "a", onBudget: true }, { id: "s", onBudget: true }], cats: [{ id: "g", name: "Groceries", emoji: "🛒" }, { id: "e", name: "Eating out", emoji: "🍽️" }, { id: "r", name: "Rent" }] };
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), today = "2026-12-21";
function plan(last){ const l = []; for (let i = 8; i < 100; i++){ const d = day(today, -i); if (i % 2) l.push({ date: d, account: "a", amount: -2500, cat: "g" }); if (i % 3 === 0) l.push({ date: d, account: "a", amount: -3000, cat: "e" }); if (d.endsWith("-02")) l.push({ date: d, account: "a", amount: -95000, cat: "r" }); }
  l.push(...last); const docs = { meta }; for (const t of l){ const k = "tx-" + t.date.slice(0, 7); (docs[k] = docs[k] || { list: [] }).list.push(t); } return docs; }
const W = (n, cat, amount, x) => ({ date: day(today, -n), account: "a", cat, amount, ...x });
let bad = 0; const T = (l, ok, got) => { if (!ok) bad++; console.log(ok ? "pass" : "FAIL", l, "|", got.title, "|", got.body); };
let r = headline("weekly", plan([W(1, "g", -9000), W(3, "e", -2500)]), today); T("eating out down", /Eating out down \d+%/.test(r.title), r);
r = headline("weekly", plan([W(1, "g", -9000), W(3, "e", -26000)]), today); T("eating out up a lot", /×/.test(r.title), r);
r = headline("weekly", plan([W(1, "g", -9000), W(2, "e", -7000), W(4, "r", -95000)]), today); T("rent never counts in a week", !/Rent/.test(r.title), r);
r = headline("weekly", plan([W(1, null, -11500, { parts: [{ cat: "g", amount: -9000 }, { cat: "e", amount: -2500 }] })]), today); T("split purchases count", /Eating out down/.test(r.title), r);
r = headline("weekly", plan([W(1, null, -50000, { xfer: "s" })]), today); T("transfers don't count", /nothing in it/.test(r.title), r);
r = headline("weekly", { meta }, today); T("empty plan", /nothing in it/.test(r.title), r);
r = headline("weekly", {}, today); T("no plan at all", !!r.title, r);
r = headline("monthly", plan([]), "2026-12-01"); T("monthly", !!r.title, r);
r = headline("quarterly", plan([]), "2027-01-01"); T("quarterly", !!r.title, r);
for (const k of ["weekly", "monthly", "quarterly"]) for (const x of [quiet(k), headline(k, plan([W(1, "e", -26000)]), today)]) if (/[€$£]|\d{3,}/.test(x.title + x.body)){ bad++; console.log("FAIL amount in notice", x); }
// the same plans in Italian and Portuguese: same figures, no English left
const num = s => (s.match(/\d+([.,]\d+)?/g) || []).join(" ").replace(/,/g, "."), sets = [[W(1, "g", -9000), W(3, "e", -2500)], [W(1, "g", -9000), W(3, "e", -26000)], [W(1, "g", -9000), W(2, "e", -7000)], [W(1, "g", -30000)], [W(1, "r", -100)], []];
for (const k of ["weekly", "monthly", "quarterly"]) for (const l of sets) for (const L of ["it", "pt"]){ const e = headline(k, plan(l), k === "weekly" ? today : "2027-01-01"), x = headline(k, plan(l), k === "weekly" ? today : "2027-01-01", L), t = x.title + " " + x.body;
  T(`${L} ${k}`, num(x.title) === num(e.title) && num(x.body) === num(e.body) && !/\b(the|your|last|week|month|quarter|usual|see|with|days|nothing)\b/i.test(t), x); }
for (const L of ["it", "pt"]) for (const k of ["weekly", "monthly", "quarterly"]) T(`${L} ${k} plain`, !!quiet(k, L).title && quiet(k, L).title !== quiet(k).title, quiet(k, L));
console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
