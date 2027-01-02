// What someone hears on the morning a scheduled payment is due. Pure functions, tested with node (tests/due.mjs).
// The days are the ones the app works out itself (scOccurrences in app.js): same day of the month, the last day when a month is shorter.
import type { Lang, Notice } from "./headline.ts";
export type Sched = { name: string; amount: number; freq: string; start: string; end?: string | null; auto?: boolean; ask?: boolean };

const MONTHS: Record<string, number> = { month: 1, month2: 2, quarter: 3, half: 6, year: 12 };
export function isDue(s: Sched, day: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(s.start || "") || day < s.start || (s.end && day > s.end)) return false;
  if (s.freq === "once") return day === s.start;
  if (s.freq === "week") return Math.round((Date.parse(day + "T12:00:00Z") - Date.parse(s.start + "T12:00:00Z")) / 864e5) % 7 === 0;
  const [y, m, d] = day.split("-").map(Number), [y0, m0, d0] = s.start.split("-").map(Number), n = MONTHS[s.freq] || 1;
  return ((y - y0) * 12 + m - m0) % n === 0 && d === Math.min(d0, new Date(Date.UTC(y, m, 0)).getUTCDate());
}
const LOC: Record<Lang, string> = { en: "en-GB", it: "it-IT", pt: "pt-BR" };
const money = (c: number, cur: string, l: Lang) => { try { return new Intl.NumberFormat(LOC[l], { style: "currency", currency: cur, useGrouping: true }).format(c / 100); } catch (_) { return (c / 100).toFixed(2); } };
const W = {
  en: { out: "It goes out today.", in: "It comes in today.", auto: " Phoenix adds it to your budget.", ask: " Open Phoenix to add it.", many: (n: number) => `${n} payments today`, more: (n: number) => ` and ${n} more`, title: "Scheduled payments", quiet: "Something is due today. Open to see it." },
  it: { out: "Esce oggi.", in: "Arriva oggi.", auto: " Phoenix lo aggiunge al tuo budget.", ask: " Apri Phoenix per aggiungerlo.", many: (n: number) => `${n} pagamenti oggi`, more: (n: number) => ` e altri ${n}`, title: "Pagamenti programmati", quiet: "Oggi scade qualcosa. Apri per vederlo." },
  pt: { out: "Sai hoje.", in: "Entra hoje.", auto: " O Phoenix adiciona ao seu orçamento.", ask: " Abra o Phoenix para adicionar.", many: (n: number) => `${n} pagamentos hoje`, more: (n: number) => ` e mais ${n}`, title: "Pagamentos agendados", quiet: "Algo vence hoje. Abra para ver." },
};
/* null when nothing is due */
export function due(x: { list?: Sched[] | null; currency?: string; ref: string }, d: { quiet: boolean; lang: Lang }, day: string): (Notice & { view: string; tag: string }) | null {
  const l = (x.list || []).filter((s) => isDue(s, day)); if (!l.length) return null;
  const w = W[d.lang], m = (s: Sched) => money(Math.abs(Number(s.amount) || 0), x.currency || "EUR", d.lang), to = { view: "overview", tag: "due-" + x.ref };
  if (d.quiet) return { title: w.title, body: w.quiet, ...to };
  if (l.length === 1) { const s = l[0]; return { title: `${s.name}, ${m(s)}`, body: (Number(s.amount) > 0 ? w.in : w.out) + (s.auto ? w.auto : s.ask ? w.ask : ""), ...to }; }
  return { title: w.many(l.length), body: l.slice(0, 4).map((s) => `${s.name} ${m(s)}`).join(", ") + (l.length > 4 ? w.more(l.length - 4) : ""), ...to };
}
