// Phoenix Terminal: the eleven S&P 500 sectors with their holdings and returns, once a day (29 Dec 2026, Gabriel: "all the sectors etfs populated with
// data and tickers, updating every day").
//
// Why: the fund file from Phoenix has holdings for five of the eleven Select Sector SPDR funds, without weights; the other six had none.
//
//   holdings   State Street's own daily workbook for each fund (all positions with their weights)
//   prices     Yahoo, two years of daily closes for the funds, SPY and every top-ten holding (about seven requests), and a month of hours for the funds
//   trends     LEADING, GROWING, BASE or DOWNHILL per sector and, from Phoenix's weekly industry file, per industry (the rule is in calc.ts)
//
// Kept in sector_etfs, one row a day: per fund its ten biggest companies with weights and a year of closes, per ticker the last close, the 50-day average and
// the closes that 1 week, 1, 3 and 6 months, this year and 1 year are measured from. The page puts the live price against those, so every figure moves with the
// price. A fund whose workbook can't be read keeps its previous list, with that list's own date.
//
// Every week stays in sector_weeks for good: per sector the trend at the week's end, what it was the week before, the move, and the reason in the words of the
// daily and weekly briefs (why.ts). A finished week is never rewritten; only its reason can still come in for two weeks, because the weekly brief follows later.
//
// POST {}              the scheduler (px_sectors_tick, after the US close; again every 20 minutes when something was missing)
// POST {save:false}    read everything and return a summary, store nothing (checks)
// POST {why:true}      only read the newest brief for reasons (a minute after a brief comes in; no outside requests)
// POST {flows:true}    money in and out of all US sector ETFs, and how many stocks of each sector beat the S&P 500 (flows.ts), one row per session in sector_flows.
//                      {flows:true,save:false} only checks
// Service role only. Prices and public fund data; nothing here can trade.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { cells, closes, type Close, type Fund, HOL, holdings, industries, line, monday, nyDay, trend, unzip, type Week, weeks } from "./calc.ts";
import { type Brief, notes } from "./why.ts";
import { ASK, breadth, funds, upTo } from "./flows.ts";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const FUNDS = ["XLK", "XLF", "XLV", "XLY", "XLC", "XLI", "XLP", "XLE", "XLU", "XLRE", "XLB"], MARKET = "SPY";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const yS = (t: string) => t.replace(/^([A-Z]+)\.([A-Z])$/, "$1-$2");

async function grab(url: string, ms = 25_000): Promise<Response> { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) }); if (!r.ok) { await r.body?.cancel(); throw new Error("HTTP " + r.status); } return r; }
async function fund(t: string): Promise<Fund> {
  const r = await grab(`https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-${t.toLowerCase()}.xlsx`), z = await unzip(new Uint8Array(await r.arrayBuffer()));
  const sh = Object.keys(z).filter((k) => /sheet\d+\.xml$/i.test(k)).sort()[0], ss = Object.keys(z).find((k) => /sharedStrings/i.test(k)); if (!sh) throw new Error("workbook without a sheet");
  return holdings(cells(z[sh], ss ? z[ss] : ""), t);
}
/* today counts only after the close: before that Yahoo's last price of the day is live, not a close (a run at noon on 30 Dec 2026 stored half a day as if it were over) */
const over = () => { const t = new Date().toLocaleString("sv-SE", { timeZone: "America/New_York" }); return t.slice(11, 16) >= "16:15" ? "9999" : t.slice(0, 10); };
async function prices(L: string[]): Promise<Record<string, Close[]>> {
  const out: Record<string, Close[]> = {}, before = over();
  for (let i = 0; i < L.length; i += 20) { const part = L.slice(i, i + 20); let err = "";
    for (const host of ["query1", "query2"]) try { const j = await (await grab(`https://${host}.finance.yahoo.com/v8/finance/spark?symbols=${part.map(yS).join(",")}&range=2y&interval=1d`, 15_000)).json(); for (const t of part) { const x = j?.[yS(t)]; if (x) out[t] = closes(x.timestamp, x.close).filter((c) => c.d < before); } err = ""; break; } catch (e) { err = String((e as Error).message); }
    if (err) throw new Error("Yahoo " + err); if (i + 20 < L.length) await wait(250); }
  return out;
}

async function hours(days: string[]) {
  const out: Record<string, number[]> = {}, j = await (await grab(`https://query1.finance.yahoo.com/v8/finance/spark?symbols=${[MARKET, ...FUNDS].join(",")}&range=1mo&interval=1h`, 15_000)).json(), S = j?.[MARKET], keep = new Set(days);
  const t = ((S?.timestamp ?? []) as number[]).filter((x, i) => S.close[i] > 0 && keep.has(nyDay(x * 1000)));
  for (const f of [MARKET, ...FUNDS]) { const M = new Map(((j?.[f]?.timestamp ?? []) as number[]).map((x, i) => [x, j[f].close[i]])); let c = 0; const L = t.map((x) => { c = M.get(x) || c; return c; }), a = L.find((x) => x > 0) ?? 0; out[f] = L.map((x) => +(x || a).toFixed(2)); }
  return { t, ...out };
}

async function build() {
  const { data: prev } = await SB.from("sector_etfs").select("payload").not("payload", "is", null).order("d", { ascending: false }).limit(1).maybeSingle(), old = (prev?.payload?.funds ?? {}) as Record<string, Fund>;
  const funds: Record<string, Fund & { cl?: number[]; kept?: boolean }> = {}, bad: Record<string, string> = {}; let i = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (i < FUNDS.length) { const t = FUNDS[i++]; try { funds[t] = await fund(t); } catch (e) { bad[t] = String((e as Error).message).slice(0, 120); if (old[t]?.top?.length) funds[t] = { ...old[t], kept: true }; } } }));
  const names = [...new Set([MARKET, ...FUNDS, ...Object.values(funds).flatMap((f) => f.top.map((x) => x.t))])], P = await prices(names), spy = P[MARKET]; if (!spy?.length) throw new Error("no prices for " + MARKET);
  const session = spy[spy.length - 1].d, all = spy.map((x) => x.d), dates = all.slice(-256), px: Record<string, unknown> = {}, none: string[] = [];
  for (const t of names) { const l = P[t]?.length ? line(P[t], session) : null; if (l) px[t] = l; else none.push(t); }
  const row = (t: string) => { const M = new Map((P[t] ?? []).map((x) => [x.d, x.c])); let c = 0; const L = all.map((d) => { c = M.get(d) ?? c; return c; }), f = L.find((x) => x > 0) ?? 0; return L.map((x) => +(x || f).toFixed(2)); }, mkt = row(MARKET), tr: Record<string, unknown> = {}, wk: Record<string, Week[]> = {};
  for (const t of FUNDS) { const L = row(t); if (funds[t]) funds[t].cl = L.slice(-256); tr[t] = trend(L, mkt, all); wk[t] = weeks(L, mkt, all, (funds[t]?.top ?? []).filter((x) => P[x.t]?.length).map((x) => ({ t: x.t, w: x.w, c: row(x.t) }))); }
  wk[MARKET] = weeks(mkt, mkt, all, []);
  // the hourly line and the industries are extras: without them everything else still goes in
  let h = null, ind = null; try { h = await hours(all.slice(-7)); } catch (e) { console.log("hours", String(e)); }
  try { const { data } = await SB.from("snapshots").select("payload").eq("name", "industry.json").order("created_at", { ascending: false }).limit(1).maybeSingle(), n = mkt.length, g = (b: number) => (mkt[n - 1] / mkt[n - 1 - b] - 1) * 100; if (data?.payload?.industries) ind = { asof: String(data.payload.asof).slice(0, 10), rows: industries(data.payload.industries, g(20), g(60)) }; } catch (e) { console.log("industries", String(e)); }
  return { p: { session, dates, spy: mkt.slice(-256), funds, px, tr, h, ind, bad, none }, wk };
}

/* ---- money in and out, and the stocks behind it ---- */
async function money(d: string | null) {
  const ask = async (b: unknown) => { const r = await fetch("https://scanner.tradingview.com/america/scan", { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" }, body: JSON.stringify(b), signal: AbortSignal.timeout(12_000) }); if (!r.ok) throw new Error("list: HTTP " + r.status); return r.json(); };
  const { data: e } = await SB.from("sector_etfs").select("payload").not("payload", "is", null).order("d", { ascending: false }).limit(1).maybeSingle(), place: Record<string, string> = {}; for (const [k, f] of Object.entries((e?.payload?.funds ?? {}) as Record<string, Fund>)) for (const t of (f.all ?? "").split(" ").filter(Boolean)) place[t] = k;
  const [F, S, M] = await Promise.all([ask(ASK.funds), ask(ASK.stocks), ask(ASK.spy)]), { f, nav } = funds(F), { b, m } = breadth(S, M, place), day = d ?? e?.payload?.session as string;
  const P = e?.payload as { dates?: string[]; funds?: Record<string, { cl?: number[] }> } | undefined, to = upTo(nav, Object.fromEntries(Object.entries(P?.funds ?? {}).map(([k, x]) => [k, x.cl ?? []])), P?.dates ?? []);
  return { day, p: { f, b, m, to }, note: `${day}, money up to ${to ?? "an unknown day"}: ${Object.values(f).reduce((a, x) => a + x.n, 0)} sector ETFs, ${Object.values(b).reduce((a, x) => a + x.n, 0)} stocks placed` };
}

/* ---- the weekly log ---- */
type Row = { w: string; sector: string; d: string; label: string; was: string | null; ret: number; mkt: number; mv: [string, number][]; why: string | null; why_d: string | null; why_kind: string | null; done: boolean; later: boolean };
const all = async <T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => { const { data, error } = await q; if (error) throw new Error("log: " + error.message); return (data ?? []) as T[]; };
async function log(wk: Record<string, Week[]>, session: string) {
  const now = monday(session), had = new Map((await all<Row>(SB.from("sector_weeks").select("w,sector,label,done").order("w", { ascending: false }).limit(900))).map((r) => [r.w + r.sector, r])), out: Record<string, unknown>[] = [];
  for (const [sector, L] of Object.entries(wk)) { let was: string | null = null; for (const x of L) { const o = had.get(x.w + sector); if (!o?.done) out.push({ ...x, sector, was, done: x.w < now, ...(o ? {} : { later: x.w < now }), updated_at: new Date().toISOString() }); was = o?.done ? o.label : x.label; } }
  // rows that exist and rows that don't are sent apart, so that `later` (worked out afterwards, not on the day) is only written once
  for (const part of [out.filter((r) => "later" in r), out.filter((r) => !("later" in r))]) if (part.length) { const { error } = await SB.from("sector_weeks").upsert(part); if (error) throw new Error("log: " + error.message); }
  return out.length;
}
async function why() {
  const { data } = await SB.from("snapshots").select("payload").eq("name", "wire.json").order("created_at", { ascending: false }).limit(1).maybeSingle(), A = (data?.payload?.accounts ?? {}) as Record<string, Brief & { weekly?: Brief }>, a = A.gabriel ?? Object.values(A)[0], N: Record<string, unknown>[] = [];
  for (const [kind, b] of [["daily", a], ["weekly", a?.weekly]] as ["daily" | "weekly", Brief | undefined][]) if (b?.date && /^\d{4}-\d\d-\d\d$/.test(b.date)) for (const n of notes(b, kind)) N.push({ w: monday(b.date), d: b.date, kind, ...n });
  if (N.length) { const { error } = await SB.from("sector_notes").upsert(N); if (error) throw new Error("reasons: " + error.message); }
  const found = await all<{ w: string; sector: string; dir: number; d: string; kind: string; txt: string; score: number }>(SB.from("sector_notes").select("w,sector,dir,d,kind,txt,score").order("score", { ascending: false }).order("d", { ascending: false }).limit(900)), old = monday(new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)); let n = 0;
  if (!found.length) return 0;
  for (const r of await all<Row>(SB.from("sector_weeks").select("w,sector,ret,why").in("w", [...new Set(found.map((x) => x.w))]))) { if (r.why && r.w < old) continue; const x = r.sector !== MARKET && Math.abs(r.ret) < .3 ? undefined : found.find((q) => q.w === r.w && q.sector === r.sector && (r.sector === MARKET || q.dir === Math.sign(r.ret))); if ((x?.txt ?? null) === r.why) continue;
    const { error } = await SB.from("sector_weeks").update({ why: x?.txt ?? null, why_d: x?.d ?? null, why_kind: x?.kind ?? null }).eq("w", r.w).eq("sector", r.sector); if (error) throw new Error("reasons: " + error.message); n++; }
  return n;
}

Deno.serve(async (req) => {
  const auth = req.headers.get("Authorization") || ""; let role = ""; try { const p = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* not a JWT */ }
  if (role !== "service_role") return json({ error: "not allowed" }, 403);
  let body: { save?: boolean; why?: boolean; flows?: boolean; d?: string } = {}; try { body = await req.json(); } catch { /* empty */ } const t0 = Date.now();
  const beat = (ok: boolean, note: string) => SB.from("heartbeats").upsert({ lane: "sectors", ts: new Date().toISOString(), ok, note: note.slice(0, 400) });
  if (body.flows) { let r, err = ""; try { r = await money(body.d ?? null); if (body.save !== false) { const { error } = await SB.from("sector_flows").upsert({ d: r.day, payload: r.p, updated_at: new Date().toISOString() }); if (error) throw new Error("store: " + error.message); } } catch (e) { err = String((e as Error).message); }
    if (body.save !== false) await SB.from("heartbeats").upsert({ lane: "sector_flows", ts: new Date().toISOString(), ok: !err, note: err || r!.note }); return json(err ? { error: err } : { ok: true, note: r!.note, ms: Date.now() - t0, f: r!.p.f, b: r!.p.b, m: r!.p.m }, err ? 502 : 200); }
  if (body.why) { let n = 0, err = ""; try { n = await why(); } catch (e) { err = String((e as Error).message); } await SB.from("heartbeats").upsert({ lane: "sector_why", ts: new Date().toISOString(), ok: !err, note: err || `${n} reasons changed` }); return json(err ? { error: err } : { ok: true, reasons: n }, err ? 502 : 200); }
  try {
    const { p, wk } = await build(), nF = Object.keys(p.funds).length, nBad = Object.keys(p.bad).length, asof = Object.values(p.funds).map((f) => f.asof).filter(Boolean).sort() as string[];
    const note = `${p.session}: ${FUNDS.length - nBad} of ${FUNDS.length} holdings files read (${asof[0] ?? "?"} to ${asof[asof.length - 1] ?? "?"}), ${Object.keys(p.px).length} tickers priced${p.none.length ? ", none for " + p.none.join(" ") : ""}${nBad ? "; " + Object.entries(p.bad).map(([k, v]) => k + ": " + v).join("; ") : ""}`;
    if (body.save === false) return json({ note, ms: Date.now() - t0, funds: Object.fromEntries(Object.entries(p.funds).map(([k, f]) => [k, { asof: f.asof, n: f.n, sum: f.sum, top: f.top.map((x) => `${x.t} ${x.n} ${x.w}`) }])), tr: p.tr, hours: p.h?.t.length ?? 0, ind: p.ind ? { asof: p.ind.asof, n: p.ind.rows.length, top: p.ind.rows.slice(0, 6), low: p.ind.rows.slice(-6) } : null, kb: Math.round(JSON.stringify(p).length / 1024), weeks: Object.fromEntries(Object.entries(wk).map(([k, L]) => [k, L.slice(-4).map((x) => `${x.w} ${x.label} ${x.ret}`)])) });
    const ok = nF === FUNDS.length && !nBad && (!body.d || p.session >= body.d), { error } = await SB.from("sector_etfs").upsert({ d: p.session, payload: p, ok, updated_at: new Date().toISOString() }); if (error) throw new Error("store: " + error.message);
    if (body.d && HOL.has(body.d) && !nBad) await SB.from("sector_etfs").update({ ok: true, updated_at: new Date().toISOString() }).eq("d", body.d);          // a day off: nothing new to wait for
    let logged = ""; try { logged = `; ${await log(wk, p.session)} lines in the weekly log, ${await why()} reasons`; } catch (e) { logged = "; " + String((e as Error).message); }          // the log may fail without taking the day's data with it
    await beat(nF === FUNDS.length && !/log:|reasons:/.test(logged), note + logged); return json({ ok, note, ms: Date.now() - t0 });
  } catch (e) { const m = String((e as Error).message); await beat(false, m); return json({ error: m }, 502); }
});
