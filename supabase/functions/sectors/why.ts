// Why a sector moved, in the words of Gabriel's own briefs (29 Dec 2026: "it went from downhill to growth due to the Iran war for example, that boosted energy").
//
// Nothing is written here: every daily and weekly brief is read for sentences that say in which direction a sector went and why, and the best one per direction is
// kept. A sentence only counts for a week when its direction is the direction the sector really moved. No sentence means no reason, never a guess.
// No network and no database in here, so tests/sectors_lab.mjs runs it as it is.

export type Note = { sector: string; dir: 1 | -1 | 0; txt: string; score: number };          // SPY with 0: the weekly brief's own headline, the story of the whole week
type Section = { kicker?: string; title?: string; html?: string; note?: string };
export type Brief = { date?: string; headline?: string; standfirst?: string; sections?: Section[] };

/* [the sector itself or what it lives on, its big companies]. Central banks are not banks */
const WORDS: Record<string, [RegExp, RegExp]> = {
  XLK: [/\b(chips?|chip stocks|chipmakers?|semiconductors?|tech(nology)?( stocks| shares)?|AI (stocks|leaders|trade)|software( stocks)?)\b/i, /\b(Nvidia|Micron|Broadcom|AMD|Microsoft|Apple|Oracle|Palantir)\b/],
  XLE: [/\b(oil(?! (tankers?|sites?|inventories))|crude(?! (inventories|stocks|supplies|draw|oil inventories))|WTI|Brent|energy (stocks|sector|shares|companies))\b/i, /\b(Exxon(Mobil)?|Chevron|ConocoPhillips)\b/],
  XLF: [/\b(banks?|bank stocks|lenders?|insurers?|financials|financial (stocks|sector|shares))\b/i, /\b(JPMorgan|Goldman|Morgan Stanley|Wells Fargo|Citi(group)?|Bank of America|Visa|Mastercard|Berkshire)\b/],
  XLV: [/\b(health ?care( stocks)?|drugmakers?|pharma(ceuticals?)?|biotechs?|insulin makers)\b/i, /\b(Lilly|UnitedHealth|Johnson & Johnson|Merck|Pfizer|AbbVie|Amgen)\b/],
  XLY: [/\b(consumer discretionary|retailers?|carmakers?|homebuilders?)\b/i, /\b(Tesla|Amazon|Home Depot|McDonald's|Nike|Booking)\b/],
  XLC: [/\b(communication services|telecoms?|media stocks)\b/i, /\b(Alphabet|Google|Meta|Netflix|Disney|Verizon|T-Mobile)\b/],
  XLI: [/\b(industrials|industrial (stocks|sector|shares)|airlines?|defen[cs]e (stocks|companies|shares|contractors)|railroads?)\b/i, /\b(Boeing|Caterpillar|GE Aerospace|Honeywell|Lockheed|RTX)\b/],
  XLP: [/\b(consumer staples|staples( stocks)?|grocers?)\b/i, /\b(Walmart|Costco|Procter|PepsiCo|Philip Morris)\b/],
  XLU: [/\b(utilit(y|ies)( stocks)?|power (companies|producers|stocks))\b/i, /\b(NextEra|Constellation|Duke Energy)\b/],
  XLRE: [/\b(real estate( stocks)?|REITs?|property stocks)\b/i, /\b(Prologis|American Tower|Welltower|Equinix)\b/],
  XLB: [/\b(materials( stocks)?|miners?|copper|steelmakers?|chemical (stocks|makers))\b/i, /\b(Linde|Freeport|Newmont|Nucor)\b/],
};
const UP = /\b(rose|rises?|rising|jump(ed|s)?|gain(ed|s)?|climb(ed|s)?|surg(ed|es?)|rebound(ed|s)?|rall(y|ied|ies)|recover(ed|s)?|soar(ed|s)?|advanced?|bounced?|lift(ed|s)?|boost(ed|s)?|helped|eased the pressure on|led)\b/i;
const DOWN = /\b(fell|falls?|falling|drop(ped|s)?|slid(es?)?|slip(ped|s)?|s[ai]nks?|lost|loses?|tumbl(ed|es?)|plung(ed|es?)|declin(ed|es?)|retreat(ed|s)?|hits?|hurts?|weigh(ed|s) on|gave back|gives back|sell-off|sold off|slowdown|dragged)\b/i;
const CAUSE = /\b(on|after|as|because|following|amid|due to|thanks to|when)\b/i, PUSH = /\b(lift(ed|s)?|boost(ed|s)?|hits?|hurts?|helped|push(ed|es)?|weigh(ed|s) on|dragged|outweighed|cut|eased the pressure on)\b/i;
/* his own positions, the way the brief measures things, and what is still to come are not reasons */
const OWN = /\b(book|heat|MME|managed|holding|Q[1-4]|realised|entered|exit(ed)?|stop(ped)?|briefs?|sources read|contracts?|sigma)\b|σ|\bR\b/i, SKIP = /book|position|next|ahead/i, ODD = /\b(ended|ends|ending|broke|breaks|snapped) (the|a|its|brent's|wti's)\b|\bafter (a|its) (record|strong)\b|\blast (week|month|year|Monday|Tuesday|Wednesday|Thursday|Friday)\b/i, NOTBANK = /\b(Bank of (England|Japan|Canada)|central banks?|Banking Committee|World Bank|bank-managed)\b/gi;

const unesc = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&(#39|apos|rsquo|lsquo);/g, "'").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&minus;/g, "−").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, "&");
export const lines = (h = "") => unesc(h.replace(/<(script|style|table|svg)[\s\S]*?<\/\1>/gi, "\n").replace(/<\/?(b|i|em|strong|a|u)(\s[^>]*)?>/gi, "").replace(/<[^>]+>/g, "\n")).replace(/[\u2018\u2019]/g, "'").split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 12);
export const sentences = (p: string) => p.replace(/^\d+[.)]?\s*(?=[A-Z])/, "").replace(/\b(U\.S|vs|Inc|Corp|Mr|Dr|St|No)\. /g, "$1.\u0001").split(/(?<=[.!?])\s+(?=[A-Z"“$])/).map((x) => x.replace(/\u0001/g, " ").trim()).filter(Boolean);

/* the direction a sentence gives to a word: the first move after it in the same part of the sentence, otherwise the move before it ("attacks lifted oil") */
function heading(s: string, at: number, len: number): { dir: 1 | -1; why: boolean } | null {
  const cut = /, (?:but|while|though|even|and)\b|; | — | but | while | even as |: |\. /gi; let a = 0, b = s.length; for (const m of s.matchAll(cut)) { if (m.index! + m[0].length <= at) a = m.index! + m[0].length; else if (m.index! >= at + len) { b = m.index!; break; } }
  const post = s.slice(at + len, b), pre = s.slice(a, at), u = UP.exec(post), d = DOWN.exec(post);
  if (u || d) { const up = !!u && (!d || u.index < d.index), m = (up ? u : d)!; if (m.index < 45) return { dir: up ? 1 : -1, why: CAUSE.test(post.slice(m.index + m[0].length)) || /^, (after|as|because)\b/i.test(s.slice(b)) }; }
  const last = (r: RegExp) => { let k = -1, w = ""; for (const m of pre.matchAll(new RegExp(r.source, "gi"))) { k = m.index!; w = m[0]; } return { k, end: k + w.length, w }; }, U = last(UP), D = last(DOWN), x = U.k > D.k ? U : D; if (x.k < 0 || pre.length - x.end > 24) return null;
  return { dir: U.k > D.k ? 1 : -1, why: PUSH.test(x.w) || CAUSE.test(post) };
}
/* "Core PCE came in above forecast, new tariffs were proposed, and a strike on a Saudi refinery lifted Brent": only the part about the sector is kept */
export function trim(s: string, own: RegExp): string {
  if (/\. [A-Z]/.test(s)) return s; const P = s.replace(/\.$/, "").split(/, and (?=[a-zA-Z'’ ]+ (?:\w+ed|rose|fell|hit|came|had|led|cut)\b)/), k = P.findIndex((x) => own.test(x.replace(NOTBANK, "_"))); if (P.length < 2 || k < 0) return s; let x = P[k]; if (k === P.length - 1 || !/^(the|a|an)?\s?\w/i.test(x)) x = x.trim(); return cap(x) + "."; }
const cap = (s: string) => s.replace(/^(and|but|as|while)\s+/i, "").replace(/^./, (c) => c.toUpperCase());

export function notes(b: Brief, kind: "daily" | "weekly"): Note[] {
  const C: { s: string; top: number }[] = [], add = (s: string, top: number) => { s = cap(s.trim()).replace(/[.\s]+$/, "") + "."; if (!OWN.test(s) && !ODD.test(s)) C.push({ s, top }); };
  for (const l of lines(b.headline ?? "")) for (const p of l.split(/\s+—\s+/)) add(p, 1);
  const paras = lines(b.standfirst ?? ""); for (const x of b.sections ?? []) if (!SKIP.test(x.kicker ?? "")) paras.push(...lines(x.title ?? ""), ...lines(x.html ?? ""));
  for (const p of paras) { const S = sentences(p); S.forEach((s, i) => { add(s, 0); const n = S[i + 1]; if (s.length < 60 && n && s.length + n.length < 175 && !OWN.test(n)) add(s + " " + n, 0); }); }
  const best = new Map<string, Note>();
  for (const { s, top } of C) { if (s.length < 24 || s.length > 200) continue; const t = s.replace(NOTBANK, (m) => "_".repeat(m.length));
    for (const [sector, [own, firms]] of Object.entries(WORDS)) for (const [re, v] of [[own, 3], [firms, 2]] as [RegExp, number][]) { const m = re.exec(t); if (!m) continue; const h = heading(t, m.index, m[0].length); if (!h) continue;
      const idx = (s.match(/\b(S&P|Nasdaq|Dow|Russell)\b/g) ?? []).length, nums = (s.match(/\d[\d,.]*/g) ?? []).length;
      const turn = /, then \w+( back)?\b/.exec(s.slice(m.index)); if (turn && (h.dir > 0 ? DOWN : UP).test(s.slice(m.index + turn.index))) continue;          // up and down again in one sentence says nothing about the week
      const score = v + (/^[^.]{12,60}\. [A-Z]/.test(s) && PUSH.test(s.slice(s.indexOf(". "))) ? .5 : 0) + (h.why ? 4 : 0) + (m.index < 26 ? 2 : 0) + (kind === "weekly" ? 3 : 0) + top + (/\bweek(ly)?\b/i.test(s) ? 1 : 0) - idx * 2 - Math.max(0, nums - 2) - Math.max(0, s.length - 140) / 20 - (/^(Mon|Tues|Wednes|Thurs|Fri)day:/.test(s) ? 1 : 0);
      const k = sector + h.dir, o = best.get(k); if (h.why && score >= 7 && (!o || score > o.score)) best.set(k, { sector, dir: h.dir, txt: trim(s.replace(/, then swung[^.]*/, ""), re), score: +score.toFixed(1) }); } }
  const head = lines(b.headline ?? "").join(" "); if (kind === "weekly" && head.length > 20 && head.length < 180 && !OWN.test(head)) best.set("SPY", { sector: "SPY", dir: 0, txt: head.replace(/\.$/, "") + ".", score: 99 });
  return [...best.values()];
}
