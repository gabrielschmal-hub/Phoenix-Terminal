// Writes the notification for one device when someone adds an expense, or sends a reminder. Pure function, tested with node (tests/news.mjs).
// Someone who chose discreet notifications hears that there's something new, not what or how much. A reminder always shows its text: that's all it is.
import type { Lang, Notice } from "./headline.ts";
export type News = { on?: string; name: string; who: string; payer?: string; to?: string; same?: boolean; item?: string; what?: string; amount?: number; currency?: string; n?: number; bill?: boolean; text?: string; ref: string };

const LOC: Record<Lang, string> = { en: "en-GB", it: "it-IT", pt: "pt-BR" };
const money = (c: number, cur: string, l: Lang) => { try { return new Intl.NumberFormat(LOC[l], { style: "currency", currency: cur, useGrouping: true }).format(c / 100); } catch (_) { return (c / 100).toFixed(2); } };
const W = {
  en: { quiet: "There's something new. Open to see it.", added: (w: string, t: string, a: string) => `${w} added “${t}”, ${a}.`, paid: (w: string, p: string, t: string, a: string) => `${w} added “${t}”, ${a}, paid by ${p}.`, part: (a: string) => ` Your part is ${a}.`, none: " It's not for you.", bill: " Open it and tap what you had.",
    settle: (p: string, t: string, a: string) => `${p} paid ${t} ${a}.`, bought: (w: string, t: string, a: string) => t ? `${w} added ${t}, ${a}.` : `${w} added a purchase of ${a}.`, many: (w: string, n: number) => `${w} added ${n} purchases.` },
  it: { quiet: "C’è una novità. Apri per vederla.", added: (w: string, t: string, a: string) => `${w} ha aggiunto “${t}”, ${a}.`, paid: (w: string, p: string, t: string, a: string) => `${w} ha aggiunto “${t}”, ${a}, pagato da ${p}.`, part: (a: string) => ` La tua parte è ${a}.`, none: " Non riguarda te.", bill: " Apri e tocca quello che hai preso.",
    settle: (p: string, t: string, a: string) => `${p} ha pagato ${a} a ${t}.`, bought: (w: string, t: string, a: string) => t ? `${w} ha aggiunto ${t}, ${a}.` : `${w} ha aggiunto una spesa di ${a}.`, many: (w: string, n: number) => `${w} ha aggiunto ${n} spese.` },
  pt: { quiet: "Há uma novidade. Abra para ver.", added: (w: string, t: string, a: string) => `${w} adicionou “${t}”, ${a}.`, paid: (w: string, p: string, t: string, a: string) => `${w} adicionou “${t}”, ${a}, pago por ${p}.`, part: (a: string) => ` Sua parte é ${a}.`, none: " Não é para você.", bill: " Abra e toque no que você consumiu.",
    settle: (p: string, t: string, a: string) => `${p} pagou ${a} para ${t}.`, bought: (w: string, t: string, a: string) => t ? `${w} adicionou ${t}, ${a}.` : `${w} adicionou uma compra de ${a}.`, many: (w: string, n: number) => `${w} adicionou ${n} compras.` },
};
export function news(kind: string, x: News, d: { quiet: boolean; lang: Lang; part?: number | null }): Notice & { view: string; tag: string } {
  const w = W[d.lang], view = (x.on || kind) === "trip" ? "trip/" + x.ref : "budgets", tag = kind + "-" + x.ref + "-" + Date.now(), a = money(x.amount || 0, x.currency || "EUR", d.lang);
  if (kind === "remind") return { title: `${x.who}, ${x.name}`, body: x.text || "", view, tag };
  if (d.quiet) return { title: x.name, body: w.quiet, view, tag };
  if (kind === "plan") return { title: x.name, body: (x.n || 1) > 1 ? w.many(x.who, x.n!) : w.bought(x.who, x.what || "", a), view, tag };
  if (x.item === "payment") return { title: x.name, body: w.settle(x.payer || x.who, x.to || "", a), view, tag };
  return { title: x.name, body: (x.same === false ? w.paid(x.who, x.payer || "", x.what || "", a) : w.added(x.who, x.what || "", a)) + (x.bill ? w.bill : d.part ? w.part(money(d.part, x.currency || "EUR", d.lang)) : w.none), view, tag };
}
