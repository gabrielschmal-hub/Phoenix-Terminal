// Writes one person's letter notice from their plan: which category moved most, never an amount.
// Pure function, tested with node (tests/headline.mjs). Same rules as buildLetter() in web/index.html.
type Tx = { date: string; amount: number; cat?: string | null; xfer?: string | null; account: string; start?: boolean; parts?: { cat: string; amount: number }[] | null };
type Meta = { accounts?: { id: string; onBudget?: boolean }[]; cats?: { id: string; name: string; emoji?: string; ccAccount?: string }[] };
export type Notice = { title: string; body: string };

const day = (d: string, n: number) => { const [y, m, x] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, x + n)).toISOString().slice(0, 10); };
const mon = (m: string, n: number) => { const [y, x] = m.split("-").map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7); };
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const NAME: Record<string, string> = { weekly: "week", monthly: "month", quarterly: "quarter" };
export const quiet = (kind: string): Notice => ({ title: `Your ${NAME[kind]} is ready`, body: "Twenty seconds, then you're done." });

export function headline(kind: string, docs: Record<string, any>, today: string): Notice {
  const N = NAME[kind], meta: Meta = docs.meta || {}, on = new Set((meta.accounts || []).filter(a => a.onBudget).map(a => a.id));
  const cats = new Map((meta.cats || []).filter(c => !c.ccAccount).map(c => [c.id, c]));
  const legs: { date: string; cat: string; v: number }[] = [];
  for (const k in docs) if (k.startsWith("tx-")) for (const t of (docs[k]?.list || []) as Tx[]) {
    if (!on.has(t.account) || t.start || (t.xfer && on.has(t.xfer))) continue;
    for (const p of t.parts && t.parts.length ? t.parts : [{ cat: t.cat || "", amount: t.amount }]) if (cats.has(p.cat)) legs.push({ date: t.date, cat: p.cat, v: -p.amount });
  }
  // the period that just ended, and the ones before it
  const periods: { from: string; to: string }[] = [], back = kind === "weekly" ? 6 : 4;
  for (let i = 0; i <= back; i++) {
    if (kind === "weekly") { const dow = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7, end = day(today, -dow - 1 - 7 * i); periods.push({ from: day(end, -6), to: end }); }
    else { const n = kind === "monthly" ? 1 : 3, m0 = today.slice(0, 7), q = kind === "monthly" ? m0 : mon(m0, -((Number(m0.slice(5)) - 1) % 3)), s = mon(q, -n * (i + 1)); periods.push({ from: s + "-01", to: day(mon(s, n) + "-01", -1) }); }
  }
  const first = legs.reduce((m, l) => l.date < m ? l.date : m, "9999"), cur = periods[0], prev = periods.slice(1).filter(p => p.from >= first);
  // a week is judged on everyday categories: ones used on 2 to 3 days or more a month
  let use = new Set(cats.keys());
  if (kind === "weekly") {
    const m0 = today.slice(0, 7), from = mon(m0, -3) + "-01", days: Record<string, Set<string>> = {};
    for (const l of legs) if (l.v > 0 && l.date >= from && l.date < m0 + "-01") (days[l.cat] = days[l.cat] || new Set()).add(l.date);
    use = new Set(Object.keys(days).filter(k => days[k].size / 3 >= 2.5));
  }
  const sum = (p: { from: string; to: string }) => { const o: Record<string, number> = {}; for (const l of legs) if (use.has(l.cat) && l.date >= p.from && l.date <= p.to) o[l.cat] = (o[l.cat] || 0) + l.v; return o; };
  const now = sum(cur), olds = prev.map(sum), tot = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const total = tot(now), sorted = olds.map(tot).sort((a, b) => a - b), h = sorted.length >> 1, usual = !sorted.length ? 0 : sorted.length % 2 ? sorted[h] : (sorted[h - 1] + sorted[h]) / 2;
  if (!legs.some(l => l.date >= cur.from && l.date <= cur.to)) return { title: `Last ${N} has nothing in it yet`, body: "Add what you spent while you still remember it." };
  if (!usual) return { title: `Your first ${N}, in 20 seconds`, body: "From next time you'll see how it compares." };
  const min = kind === "weekly" ? 1000 : 4000, pct = total / usual - 1;
  // money put aside is not a story about spending
  const moves = [...use].filter(k => !/sav|invest|risparm|poupan/i.test(cats.get(k)!.name)).map(k => { const u = olds.reduce((s, o) => s + (o[k] || 0), 0) / olds.length; return { c: cats.get(k)!, n: now[k] || 0, u, d: (now[k] || 0) - u }; }).filter(x => x.u >= min / 2 && Math.abs(x.d) >= min && Math.abs(x.d / x.u) >= .2).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const overall = Math.abs(pct) <= .08 ? `The ${N} as a whole was a normal one` : pct > 0 ? (pct > .4 ? `The ${N} as a whole ran well above usual` : `The ${N} as a whole was a bit heavier than usual`) : pct < -.4 ? `One of your lightest ${N}s` : `A lighter ${N} than usual overall`;
  let extra = "";
  if (kind === "weekly") { const spentDays = new Set(legs.filter(l => l.v > 0 && l.date >= cur.from && l.date <= cur.to).map(l => l.date)).size, free = gap(cur.from, cur.to) + 1 - spentDays; if (free >= 2) extra = `, with ${free} days of spending nothing`; }
  const body = `${overall}${extra}. See it in 20 seconds.`, top = moves[0];
  if (!top) return { title: Math.abs(pct) <= .08 ? `A normal ${N}. Nothing jumped.` : pct > 0 ? `A heavier ${N} than usual` : `A lighter ${N} than usual`, body: extra ? `You had ${extra.replace(", with ", "")}. See it in 20 seconds.` : "See where it went in 20 seconds." };
  const nm = `${top.c.emoji ? top.c.emoji + " " : ""}${top.c.name}`, r = top.n / top.u, p = Math.round(Math.abs(r - 1) * 100);
  const title = r <= .05 ? `${nm}: nothing at all last ${N}` : r < 1 ? `${nm} down ${p}% last ${N}` : r >= 2.5 ? `${nm} was ${r.toFixed(1).replace(/\.0$/, "")}× a usual ${N}` : `${nm} up ${p}% last ${N}`;
  return { title, body };
}
