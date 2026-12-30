// The parts of the sector job that only calculate: reading State Street's holdings workbook, tidying names, and the closes that returns are measured from.
// No network and no database in here, so tests/test_sectors.mjs runs it as it is.

export type Hold = { t: string; n: string; w: number };
export type Fund = { ticker: string; asof: string | null; n: number; sum: number; top: Hold[]; all: string };          // all: every company in the fund, so that any stock of the S&P 500 can be placed in its sector

/* ---- .xlsx: a zip with small xml files. Sizes are taken from the directory at the end, because the local headers may leave them out ---- */
export async function unzip(b: Uint8Array): Promise<Record<string, string>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u16 = (i: number) => v.getUint16(i, true), u32 = (i: number) => v.getUint32(i, true), td = new TextDecoder(); let e = b.length - 22;
  while (e >= 0 && u32(e) !== 0x06054b50) e--; if (e < 0) throw new Error("not a workbook");
  const out: Record<string, string> = {}; let p = u32(e + 16);
  for (let k = u16(e + 10); k > 0; k--) { if (u32(p) !== 0x02014b50) throw new Error("workbook directory damaged");
    const how = u16(p + 10), size = u32(p + 20), nl = u16(p + 28), at = u32(p + 42), name = td.decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + u16(p + 30) + u16(p + 32); if (!/(^|\/)(sharedStrings|sheet\d+)\.xml$/i.test(name)) continue;
    const from = at + 30 + u16(at + 26) + u16(at + 28), raw = b.slice(from, from + size); if (how !== 0 && how !== 8) throw new Error("workbook packed in an unknown way");
    out[name] = how === 0 ? td.decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text(); }
  return out;
}
const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, "&");
const texts = (x: string) => [...x.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => plain(m[1])).join("");
export function cells(sheet: string, shared = ""): string[][] {
  const S = [...shared.matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1])), rows: string[][] = [];
  for (const r of sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) { const row: string[] = [];
    for (const c of r[1].matchAll(/<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) { const ref = /\br="([A-Z]+)\d+"/.exec(c[1]), kind = /\bt="(\w+)"/.exec(c[1])?.[1], body = c[2] ?? ""; let i = row.length; if (ref) i = [...ref[1]].reduce((a, q) => a * 26 + q.charCodeAt(0) - 64, 0) - 1;
      const val = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1] ?? ""; while (row.length < i) row.push(""); row[i] = (kind === "s" ? S[+val] ?? "" : kind === "inlineStr" ? texts(body) : plain(val)).trim(); }
    rows.push(row); }
  return rows;
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function day(s: string): string | null { const m = /(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s](\d{4})/.exec(s) ; if (m) { const k = MON.indexOf(m[2].toLowerCase()); return k < 0 ? null : `${m[3]}-${String(k + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; } return /\d{4}-\d\d-\d\d/.exec(s)?.[0] ?? null; }

/* "AT+T INC" -> "AT&T", "PROCTER + GAMBLE CO/THE" -> "Procter & Gamble". The page shows its own company name when it has one; this is for the rest */
const SPELL: [RegExp, string][] = [["Jpmorgan", "JPMorgan"], ["Mcmoran", "McMoRan"], ["Mcdonald", "McDonald"], ["Coca Cola", "Coca-Cola"], ["T Mobile", "T-Mobile"], ["Conocophillips", "ConocoPhillips"], ["Blackrock", "BlackRock"], ["Abbvie", "AbbVie"],
  ["Pepsico", "PepsiCo"], ["Unitedhealth", "UnitedHealth"], ["Doordash", "DoorDash"], ["Nextera", "NextEra"], ["Fedex", "FedEx"], ["Servicenow", "ServiceNow"], ["Applovin", "AppLovin"], ["S&p", "S&P"], ["Exxon ?[Mm]obil", "ExxonMobil"], ["McDonald S\\b", "McDonald's"], ["Lowe S\\b", "Lowe's"], ["Take Two Interactive.*", "Take-Two Interactive"], ["Colgate Palmolive", "Colgate-Palmolive"], ["Sherwin Williams", "Sherwin-Williams"], ["Martin Marietta Materials", "Martin Marietta"], ["Amazon\\.com", "Amazon"], ["^TJX Companies", "TJX"]].map(([a, b]) => [new RegExp("\\b" + a, "g"), b]);
export function nice(n: string, t: string): string {
  let s = n.replace(/\s*\/\s*(THE|DE|MD|NEW|DEL|VA|OH)\b.*$/i, "").replace(/\+/g, "&").replace(/\b(CLASS|CL|SERIES)\s+[A-Z]\b.*$/i, "").replace(/\s{2,}[A-Z]$/, "").replace(/\b(INC|CORP|CO|LTD|PLC) [A-C]$/i, "$1").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 4; i++) s = s.replace(/[\s,]+(INC|CORP|CORPORATION|CO|COS|PLC|LTD|NV|N\.V|SA|AG|LP|REIT|COM|COMPANY|INCORPORATED|HOLDINGS?|GROUP|IN|&)\.?$/i, "").trim() || s;
  s = (s || n).split(" ").map((w) => w === t && w.length < 4 || w.length < 3 && !/^OF$/i.test(w) || /[&\d]/.test(w) || !/[AEIOUY]/i.test(w) || /^(CBRE|ADM|AES|USA|IBM|ETF)$/.test(w) ? w : /^(OF|AND|THE|FOR)$/i.test(w) ? w.toLowerCase() : w.split("-").map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join("-")).join(" ").replace(/^./, (c) => c.toUpperCase());
  for (const [a, b] of SPELL) s = s.replace(a, b); return s;
}

/* The ten biggest positions. Cash, money market and index futures are not companies and stay out; Google's two share classes count as one, GOOG */
export function holdings(rows: string[][], want: string, top = 10): Fund {
  const at = rows.findIndex((r) => r.some((c) => /^ticker$/i.test(c)) && r.some((c) => /^weight/i.test(c))); if (at < 0) throw new Error("no table of holdings");
  const head = rows[at].map((c) => c.toLowerCase()), iT = head.indexOf("ticker"), iN = head.indexOf("name"), iW = head.findIndex((c) => c.startsWith("weight")), intro = rows.slice(0, at);
  const own = intro.find((r) => /ticker/i.test(r[0] || "")), ticker = (own?.[1] || "").toUpperCase(); if (ticker !== want) throw new Error(`file is for ${ticker || "an unnamed fund"}, not ${want}`);
  const asof = intro.flat().map((c) => /as of/i.test(c) ? day(c) : null).find(Boolean) ?? null, M = new Map<string, Hold>(); let sum = 0, n = 0;
  for (const r of rows.slice(at + 1)) { const w = Number(String(r[iW] ?? "").replace(/[%,]/g, "")), name = (r[iN] || "").trim(); if (!name || r[iW] === undefined || r[iW] === "" || !isFinite(w)) { if (n) break; continue; } sum += w;
    let t = (r[iT] || "").toUpperCase().replace(/^([A-Z]{1,5})[\s/-]([A-Z])$/, "$1.$2"); if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(t) || w <= 0 || /\b(MONEY MARKET|US DOLLAR|CASH|E-?MINI|FUTURES?|FUT)\b/i.test(name)) continue; n++;
    if (t === "GOOGL") t = "GOOG"; const o = M.get(t); if (o) o.w += w; else M.set(t, { t, n: t === "GOOG" ? "Alphabet" : nice(name, t), w }); }
  const L = [...M.values()].sort((a, b) => b.w - a.w).slice(0, top).map((x) => ({ ...x, w: +x.w.toFixed(2) }));
  if (n < 12 || L.length < top || !(sum > 90 && sum < 110)) throw new Error(`holdings look wrong: ${n} companies, weights add up to ${sum.toFixed(1)}%`);
  return { ticker, asof, n, sum: +sum.toFixed(2), top: L, all: [...M.keys()].sort().join(" ") };
}

/* ---- prices ---- */
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const nyDay = (ms: number) => NY.format(new Date(ms));
export type Close = { d: string; c: number };
export function closes(ts: number[] = [], cl: (number | null)[] = []): Close[] { const M = new Map<string, number>(); ts.forEach((s, i) => { const c = cl[i]; if (typeof c === "number" && c > 0) M.set(nyDay(s * 1000), c); }); return [...M].map(([d, c]) => ({ d, c })).sort((a, b) => a.d < b.d ? -1 : 1); }
const back = (d: string, months: number) => { const [y, m, q] = d.split("-").map(Number), k = y * 12 + m - 1 - months, Y = Math.floor(k / 12), M = k % 12, end = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate(); return `${Y}-${String(M + 1).padStart(2, "0")}-${String(Math.min(q, end)).padStart(2, "0")}`; };
export const HOL = new Set(["2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
export function nextSession(d: string): string { let t = Date.parse(d + "T12:00:00Z"); for (;;) { t += 864e5; const x = new Date(t), s = x.toISOString().slice(0, 10), w = x.getUTCDay(); if (w && w < 6 && !HOL.has(s)) return s; } }
/* The closes that a price of session `ref` is compared with: 5 sessions back, the same date one, three and six months back, the last close of last year, one year back.
   A stock that is too young for one gets null there. */
export function bases(L: Close[], ref: string): (number | null)[] {
  const B = L.filter((x) => x.d < ref), upTo = (d: string) => { let r: number | null = null; for (const x of B) { if (x.d > d) break; r = x.c; } return r; };
  return [B.length >= 5 ? B[B.length - 5].c : null, upTo(back(ref, 1)), upTo(back(ref, 3)), upTo(back(ref, 6)), upTo(`${+ref.slice(0, 4) - 1}-12-31`), upTo(back(ref, 12))];
}
export const mean = (L: Close[], n: number) => L.length >= n ? +(L.slice(-n).reduce((a, x) => a + x.c, 0) / n).toFixed(4) : null;
/* what the page needs for one ticker: last close, 50-day average, and the bases for this session and the next one, so the figures are right all through tomorrow too */
export function line(L: Close[], session: string) { const U = L.filter((x) => x.d <= session); if (!U.length) return null; const r = (v: number | null) => v == null ? null : +v.toFixed(4);
  return { c: r(U[U.length - 1].c), d: U[U.length - 1].d, s50: mean(U, 50), b: bases(U, session).map(r), b1: bases(U, nextSession(session)).map(r) }; }

/* ---- trends (29 Dec 2026, Gabriel: "those which are flat are BASE, those increasing GROWING, those going down DOWNHILL and ones leading LEADING") ----
   The trend is the straight line through the last 10 weeks of closes, as a move per month.
     GROWING    rising by more than 1% a month, and the price is above its 50-day average
     LEADING    growing, and ahead of the S&P 500 over both one and three months
     DOWNHILL   falling by more than 1% a month, and the price is below its 50-day average
     BASE       everything else: flat, or turning
   A new label has to hold three sessions before it counts, which halves the back and forth (about one change a month per sector over 2025-26). It says what a
   sector has been doing, not what it will do: over those two years the leaders did no better than the market in the month after. */
export type Label = "LEADING" | "GROWING" | "BASE" | "DOWNHILL";
export function slope(a: number[], perMonth = 21): number { const n = a.length, m = (n - 1) / 2, y = a.map(Math.log), my = y.reduce((q, v) => q + v, 0) / n; let xy = 0, xx = 0; y.forEach((v, i) => { xy += (i - m) * (v - my); xx += (i - m) ** 2; }); return (Math.exp(xy / xx * perMonth) - 1) * 100; }
export function label(s: number, above: boolean, ahead: boolean): Label { return s > 1 && above ? (ahead ? "LEADING" : "GROWING") : s < -1 && !above ? "DOWNHILL" : "BASE"; }
export type State = { l: Label; since: string | null; was: Label | null; s: number };
/* the state on every session from `from` on; the first one starts the story without a date */
export function states(f: number[], mkt: number[], dates: string[], from: number): State[] {
  const out: State[] = []; let st: Label | null = null, was: Label | null = null, since: string | null = null, cand: Label | null = null, k = 0;
  for (let i = from; i < f.length; i++) { const w = f.slice(i - 49, i + 1), avg = w.reduce((a, v) => a + v, 0) / 50, ahead = (b: number) => f[i] / f[i - b] > mkt[i] / mkt[i - b], s = slope(w), g = label(s, f[i] > avg, ahead(21) && ahead(63));
    if (st === null) st = g; else if (g !== st) { k = g === cand ? k + 1 : 1; cand = g; if (k >= 3) { was = st; st = g; since = dates[i]; k = 0; cand = null; } } else { k = 0; cand = null; }
    out.push({ l: st, since, was, s: +s.toFixed(1) }); }
  return out;
}
export function trend(f: number[], mkt: number[], dates: string[]): State | null { return f.length < 70 ? null : states(f, mkt, dates, 63).pop()!; }

/* ---- week by week (29 Dec 2026, Gabriel: "make sure we keep track week after week on how the sectors are performing") ----
   One line per sector and week: the trend at the week's last close, the move of the week, the S&P 500's, and the two holdings that did most of it. */
export const monday = (d: string) => { const t = Date.parse(d + "T12:00:00Z"); return new Date(t - (new Date(t).getUTCDay() + 6) % 7 * 864e5).toISOString().slice(0, 10); };
export type Week = { w: string; d: string; label: Label; ret: number; mkt: number; mv: [string, number][] };
export function weeks(f: number[], mkt: number[], dates: string[], top: { t: string; w: number; c: number[] }[], keep = 52): Week[] {
  if (f.length < 70) return []; const S = states(f, mkt, dates, 63), last: number[] = []; for (let i = 63; i < f.length; i++) if (i === f.length - 1 || monday(dates[i + 1]) !== monday(dates[i])) last.push(i);
  const mv = (c: number[], a: number, b: number) => c[a] > 0 ? (c[b] / c[a] - 1) * 100 : 0;
  return last.slice(1).map((i, k) => { const a = last[k], ret = mv(f, a, i), H = top.map((h) => ({ t: h.t, r: mv(h.c, a, i), x: h.w * mv(h.c, a, i) / 100 })).filter((h) => h.x * ret > 0).sort((p, q) => Math.abs(q.x) - Math.abs(p.x)).slice(0, 2);
    return { w: monday(dates[i]), d: dates[i], label: S[i - 63].l, ret: +ret.toFixed(2), mkt: +mv(mkt, a, i).toFixed(2), mv: H.map((h) => [h.t, +h.r.toFixed(1)] as [string, number]) }; }).slice(-keep);
}
/* Phoenix's industries come as 60 weekly points with their one- and three-month returns: the same rule over 10 weeks */
export type Ind = [string, string, Label, number, number, number, number, number];           // name, sector, label, move per month, 1 week, 1 month, 3 months, $B
export function industries(L: Record<string, unknown>[], m1: number, m3: number): Ind[] {
  return L.filter((x) => Array.isArray(x.series) && (x.series as number[]).length >= 11 && Number(x.n) >= 3 && x.industry !== "Miscellaneous").map((x) => { const s = slope((x.series as number[]).slice(-11), 4.2), r = (k: string) => +Number(x[k] ?? 0).toFixed(1);
    return [String(x.industry), String(x.sector), label(s, !!x.above, r("m1") > m1 && r("m3") > m3), +s.toFixed(1), r("w1"), r("m1"), r("m3"), Math.round(Number(x.mcap_B) || 0)] as Ind; }).filter((x) => isFinite(x[3])).sort((a, b) => b[3] - a[3]);
}
