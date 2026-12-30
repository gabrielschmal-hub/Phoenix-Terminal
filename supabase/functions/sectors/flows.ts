// Money going in and out of the sector funds (30 Dec 2026, Gabriel: "this can help us in identifying where money is going in and out").
//
// State Street publishes per fund and day the net asset value and the shares outstanding. When investors put money in, new shares are made; when they take it out, shares
// are cancelled. So money in or out of a day = change in shares x that day's value per share. A split changes the count without any money moving and is left out.
// The count is sometimes posted a day late, so single days say little; the page adds up a week or more. No network and no database in here.
import { cells, day } from "./calc.ts";

export type Nav = { d: string; nav: number; sh: number; aum: number };
export type Flow = Nav & { flow: number };

/* only the newest rows are needed out of 5,000 to 7,000, and the file may start with the newest or the oldest day */
function ends(sheet: string, keep: number): string { const at = [...sheet.matchAll(/<(?:\w+:)?row[\s>]/g)].map((m) => m.index!); return at.length <= keep * 2 + 30 ? sheet : sheet.slice(at[0], at[keep + 12]) + sheet.slice(at[at.length - keep - 12]); }
const num = (s: string) => Number(String(s ?? "").replace(/[$,\s]/g, ""));
/* "29-Dec-2026", "2026-12-29", "Dec 29 2026" or Excel's own day number */
const when = (s: string): string | null => { const n = Number(s); if (s && isFinite(n) && n > 30000 && n < 80000) return new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10); const m = /([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/.exec(s ?? ""); return m ? day(`${m[2]}-${m[1]}-${m[3]}`) : day(s ?? ""); };

export function navs(sheet: string, shared: string, keep = 420): Nav[] {
  const rows = cells(ends(sheet, keep), shared), at = rows.findIndex((r) => r.some((c) => /^date$/i.test(c)) && r.some((c) => /shares outstanding/i.test(c))); if (at < 0) throw new Error("no table of share counts");
  const head = rows[at].map((c) => c.toLowerCase()), iD = head.indexOf("date"), iN = head.findIndex((c) => c === "nav" || c.startsWith("nav")), iS = head.findIndex((c) => c.startsWith("shares outstanding")), iA = head.findIndex((c) => c.startsWith("total net assets")), M = new Map<string, Nav>();
  for (const r of rows.slice(at + 1)) { const d = when(r[iD]), nav = num(r[iN]), sh = num(r[iS]), aum = iA < 0 ? nav * sh : num(r[iA]); if (d && nav > 0 && sh > 0) M.set(d, { d, nav, sh, aum: aum > 0 ? aum : nav * sh }); }
  const L = [...M.values()].sort((a, b) => a.d < b.d ? -1 : 1).slice(-keep), z = L[L.length - 1]; if (L.length < 60) throw new Error(`only ${L.length} days`); if (Math.abs(z.nav * z.sh / z.aum - 1) > .02) throw new Error("value, shares and assets don't fit together");
  return L;
}
/* a split: the count jumps by a round factor while the value per share moves the other way */
const split = (a: Nav, b: Nav) => { const k = b.sh / a.sh, v = b.nav / a.nav; return (k > 1.4 || k < .72) && Math.abs(k * v - 1) < .12 ? [2, 3, 4, 5, 10, 1.5, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10].reduce((p, q) => Math.abs(q - 1 / v) < Math.abs(p - 1 / v) ? q : p) : 1; };
export function flows(L: Nav[]): Flow[] { return L.slice(1).map((b, i) => { const a = L[i], k = split(a, b); return { ...b, flow: Math.round((b.sh - a.sh * k) * b.nav) }; }); }
