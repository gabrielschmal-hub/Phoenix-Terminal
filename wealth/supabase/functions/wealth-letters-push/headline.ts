// Writes one person's letter notice from their plan: which category moved most, never an amount.
// Pure function, tested with node (tests/headline.mjs). Same rules as buildLetter() in web/index.html.
type Tx = { date: string; amount: number; cat?: string | null; xfer?: string | null; account: string; start?: boolean; parts?: { cat: string; amount: number }[] | null };
type Meta = { accounts?: { id: string; onBudget?: boolean }[]; cats?: { id: string; name: string; emoji?: string; ccAccount?: string }[] };
export type Notice = { title: string; body: string };

const day = (d: string, n: number) => { const [y, m, x] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, x + n)).toISOString().slice(0, 10); };
const mon = (m: string, n: number) => { const [y, x] = m.split("-").map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7); };
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export type Lang = "en" | "it" | "pt";
type K = "weekly" | "monthly" | "quarterly";
const one = (w: string, m: string, q: string): Record<K, string> => ({ weekly: w, monthly: m, quarterly: q });
/* The words. Each language says it its own way, so whole sentences are kept, not pieces. r is how many times the usual, already written the local way. */
const EN = (N: string) => ({
  ready: `Your ${N} is ready`, done: "Twenty seconds, then you're done.", empty: `Last ${N} has nothing in it yet`, add: "Add what you spent while you still remember it.", first: `Your first ${N}, in 20 seconds`, next: "From next time you'll see how it compares.",
  same: `The ${N} as a whole was a normal one`, high: `The ${N} as a whole ran well above usual`, up: `The ${N} as a whole was a bit heavier than usual`, low: `One of your lightest ${N}s`, down: `A lighter ${N} than usual overall`,
  free: (n: number) => `, with ${n} days of spending nothing`, had: (n: number) => `You had ${n} days of spending nothing`, see: "See it in 20 seconds.", where: "See where it went in 20 seconds.", tSame: `A normal ${N}. Nothing jumped.`, tUp: `A heavier ${N} than usual`, tDown: `A lighter ${N} than usual`,
  none: (c: string) => `${c}: nothing at all last ${N}`, minus: (c: string, p: number) => `${c} down ${p}% last ${N}`, times: (c: string, r: string) => `${c} was ${r}× a usual ${N}`, plus: (c: string, p: number) => `${c} up ${p}% last ${N}` });
const WORDS: Record<Lang, Record<K, ReturnType<typeof EN>>> = {
  en: { weekly: EN("week"), monthly: EN("month"), quarterly: EN("quarter") },
  it: Object.fromEntries((["weekly", "monthly", "quarterly"] as K[]).map(k => { const last = one("la settimana scorsa", "il mese scorso", "lo scorso trimestre")[k], usual = one("una settimana normale", "un mese normale", "un trimestre normale")[k], f = k === "weekly", Un = f ? "Una settimana" : k === "monthly" ? "Un mese" : "Un trimestre"; return [k, {
    ready: one("La tua settimana è pronta", "Il tuo mese è pronto", "Il tuo trimestre è pronto")[k], done: "Venti secondi e hai finito.", empty: one("La settimana scorsa è ancora vuota", "Il mese scorso è ancora vuoto", "Lo scorso trimestre è ancora vuoto")[k], add: "Aggiungi quello che hai speso finché te lo ricordi.", first: one("La tua prima settimana, in 20 secondi", "Il tuo primo mese, in 20 secondi", "Il tuo primo trimestre, in 20 secondi")[k], next: "Dalla prossima volta vedrai il confronto.",
    same: `Nel complesso ${usual}`, high: "Nel complesso ben sopra il solito", up: "Nel complesso un po’ sopra il solito", low: one("Una delle tue settimane più leggere", "Uno dei tuoi mesi più leggeri", "Uno dei tuoi trimestri più leggeri")[k], down: "Nel complesso sotto il solito",
    free: (n: number) => `, con ${n} giorni senza spese`, had: (n: number) => `Hai avuto ${n} giorni senza spese`, see: "Guarda in 20 secondi.", where: "Guarda dove sono andati i soldi, in 20 secondi.", tSame: `${Un} normale. Nessun salto.`, tUp: `${Un} più pesante del solito`, tDown: `${Un} più ${f ? "leggera" : "leggero"} del solito`,
    none: (c: string) => `${c}: niente di niente ${last}`, minus: (c: string, p: number) => `${c}: −${p}% ${last}`, times: (c: string, r: string) => `${c}: ${r} volte ${usual}`, plus: (c: string, p: number) => `${c}: +${p}% ${last}` }]; })) as Record<K, ReturnType<typeof EN>>,
  pt: Object.fromEntries((["weekly", "monthly", "quarterly"] as K[]).map(k => { const last = one("na semana passada", "no mês passado", "no trimestre passado")[k], usual = one("uma semana normal", "um mês normal", "um trimestre normal")[k], Um = one("Uma semana", "Um mês", "Um trimestre")[k]; return [k, {
    ready: one("Sua semana está pronta", "Seu mês está pronto", "Seu trimestre está pronto")[k], done: "Vinte segundos e pronto.", empty: one("A semana passada ainda está vazia", "O mês passado ainda está vazio", "O trimestre passado ainda está vazio")[k], add: "Adicione o que gastou enquanto ainda lembra.", first: one("Sua primeira semana, em 20 segundos", "Seu primeiro mês, em 20 segundos", "Seu primeiro trimestre, em 20 segundos")[k], next: "Da próxima vez você verá a comparação.",
    same: `No geral, ${usual}`, high: "No geral, bem acima do normal", up: "No geral, um pouco acima do normal", low: one("Uma das suas semanas mais leves", "Um dos seus meses mais leves", "Um dos seus trimestres mais leves")[k], down: "No geral, abaixo do normal",
    free: (n: number) => `, com ${n} dias sem gastar nada`, had: (n: number) => `Você teve ${n} dias sem gastar nada`, see: "Veja em 20 segundos.", where: "Veja para onde foi o dinheiro, em 20 segundos.", tSame: `${Um} normal. Nada fora do comum.`, tUp: `${Um} mais ${k === "weekly" ? "pesada" : "pesado"} que o normal`, tDown: `${Um} mais leve que o normal`,
    none: (c: string) => `${c}: nada mesmo ${last}`, minus: (c: string, p: number) => `${c}: −${p}% ${last}`, times: (c: string, r: string) => `${c}: ${r} vezes ${usual}`, plus: (c: string, p: number) => `${c}: +${p}% ${last}` }]; })) as Record<K, ReturnType<typeof EN>>,
};
export const langOf = (l: unknown): Lang => l === "it" || l === "pt" ? l : "en";
export const quiet = (kind: string, lang: Lang = "en"): Notice => { const w = WORDS[lang][kind as K]; return { title: w.ready, body: w.done }; };

export function headline(kind: string, docs: Record<string, any>, today: string, lang: Lang = "en"): Notice {
  const w = WORDS[lang][kind as K], meta: Meta = docs.meta || {}, on = new Set((meta.accounts || []).filter(a => a.onBudget).map(a => a.id));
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
  if (!legs.some(l => l.date >= cur.from && l.date <= cur.to)) return { title: w.empty, body: w.add };
  if (!usual) return { title: w.first, body: w.next };
  const min = kind === "weekly" ? 1000 : 4000, pct = total / usual - 1;
  // money put aside is not a story about spending
  const moves = [...use].filter(k => !/sav|invest|risparm|poupan/i.test(cats.get(k)!.name)).map(k => { const u = olds.reduce((s, o) => s + (o[k] || 0), 0) / olds.length; return { c: cats.get(k)!, n: now[k] || 0, u, d: (now[k] || 0) - u }; }).filter(x => x.u >= min / 2 && Math.abs(x.d) >= min && Math.abs(x.d / x.u) >= .2).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const overall = Math.abs(pct) <= .08 ? w.same : pct > 0 ? (pct > .4 ? w.high : w.up) : pct < -.4 ? w.low : w.down;
  let free = 0;
  if (kind === "weekly") { const spentDays = new Set(legs.filter(l => l.v > 0 && l.date >= cur.from && l.date <= cur.to).map(l => l.date)).size; free = gap(cur.from, cur.to) + 1 - spentDays; }
  const top = moves[0];
  if (!top) return { title: Math.abs(pct) <= .08 ? w.tSame : pct > 0 ? w.tUp : w.tDown, body: free >= 2 ? `${w.had(free)}. ${w.see}` : w.where };
  const nm = `${top.c.emoji ? top.c.emoji + " " : ""}${top.c.name}`, r = top.n / top.u, p = Math.round(Math.abs(r - 1) * 100), x = r.toFixed(1).replace(/\.0$/, "");
  return { title: r <= .05 ? w.none(nm) : r < 1 ? w.minus(nm, p) : r >= 2.5 ? w.times(nm, lang === "en" ? x : x.replace(".", ",")) : w.plus(nm, p), body: `${overall}${free >= 2 ? w.free(free) : ""}. ${w.see}` };
}
