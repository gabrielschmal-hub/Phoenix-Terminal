// Phoenix Terminal: price history for the chart, kept and added to every day (29 Dec 2026, Gabriel: "at least 2 years and every day that goes
// forward just adds the day").
//
// Four series are kept per stock; the other time frames are built from them in the browser (web/bars.js):
//   1d  from 2015, one file            -> 1D, 1W, 1M          Yahoo gives all of it at any time
//   1h  one file                       -> 1h, 4h              Yahoo gives the last 730 days; what is stored never leaves
//   5m  one file a month               -> 5m, 15m, 30m        Yahoo gives the last 60 days
//   1m  one file a month               -> 1m                  Yahoo gives the last 30 days
// Files: private storage bucket "bars", <series>/<TICKER>/<YYYY-MM or all>.gz. Which files exist, the share splits and the last session stored: bars_state.
//
// POST {symbol, base}                  the newest months and the live bars since. A stock seen for the first time is read from Yahoo on the spot and kept.
// POST {symbol, base, months:[...]}    older months, as the chart is dragged back
// POST {mode:"tick", n}                scheduler only: adds the last session to the next stocks that are due (px_bars_tick, every 2 minutes)
//
// Prices only. Signed-in allowed people; nothing here can trade.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const DAY = 864e5, MIN = 6e4;
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Split = { d: string; r: number };                 // r = new shares for one old
export type Pack = { b: string; m: string; adj: string; sp?: string[]; s: number; t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[] };
const SER: Record<string, { step: number; back: number; span: number; show: number }> = {        // step and span in days/minutes as Yahoo serves them; show = months sent first
  "1m": { step: 1, back: 29, span: 7, show: 1 }, "5m": { step: 5, back: 59, span: 59, show: 3 }, "1h": { step: 60, back: 729, span: 729, show: 0 }, "1d": { step: 1440, back: 0, span: 0, show: 0 } };
const FIRST = Date.UTC(2015, 0, 1);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/* ---- a month of bars as small whole numbers: each close as the step from the one before, open, high and low as distances from it ---- */
export function enc(b: string, m: string, adj: string, bars: Bar[], sp: string[] = []): Pack {
  const s = bars.length && Math.min(...bars.map((x) => x.l)) < 10 ? 10000 : 100, p: Pack = { b, m, adj, sp, s, t: [], o: [], h: [], l: [], c: [], v: [] }; let pt = 0, pc = 0;
  for (const x of bars) { const t = Math.round(x.t / MIN), [o, h, l, c] = [x.o, x.h, x.l, x.c].map((q) => Math.round(q * s)); p.t.push(t - pt); p.c.push(c - pc); p.o.push(o - pc); p.h.push(h - Math.max(o, c)); p.l.push(Math.min(o, c) - l); p.v.push(Math.round((x.v || 0) / 100)); pt = t; pc = c; }
  return p;
}
export function dec(p: Pack): Bar[] { let t = 0, pc = 0; return p.t.map((d, i) => { t += d; const o = pc + p.o[i], c = pc + p.c[i], h = Math.max(o, c) + p.h[i], l = Math.min(o, c) - p.l[i]; pc = c; return { t: t * MIN, o: o / p.s, h: h / p.s, l: l / p.s, c: c / p.s, v: p.v[i] * 100 }; }); }
/* A share split after the file was written: older prices are brought to today's shares, as Yahoo does with what it sends now. The file says which splits
   it has in it (sp). One it doesn't name counts only if it is newer than the file, give or take the days Yahoo may need to report it. */
export function split(p: Pack, splits: Split[]): Bar[] { const from = iso(Date.parse(p.adj) - 5 * DAY), S = splits.filter((x) => x.r > 0 && x.d > from && !(p.sp ?? []).includes(x.d)), B = tidy(dec(p), p.b); if (S.length) for (const b of B) for (const x of S) if (iso(b.t) < x.d) { b.o /= x.r; b.h /= x.r; b.l /= x.r; b.c /= x.r; b.v *= x.r; } return B; }
export const known = (...L: Split[][]): Split[] => [...new Map(L.flat().map((x) => [x.d, x])).values()].sort((a, b) => a.d.localeCompare(b.d));
/* Yahoo closes a session with an extra bar at the bell, without volume (on half days with a few later prints in it). It opens at the official close,
   which belongs to the bar before it. */
export function tidy(b: Bar[], base: string): Bar[] { if (base === "1d") return b; const step = SER[base].step * MIN, o: Bar[] = [];
  b.forEach((x, i) => { const p = o[o.length - 1], n = b[i + 1]; if (p && !x.v && x.t - p.t === step && (!n || n.t - x.t > 6 * 60 * MIN) && p.v > 0) { p.c = x.o; p.h = Math.max(p.h, x.o); p.l = Math.min(p.l, x.o); } else o.push({ ...x }); }); return o; }
export function merge(a: Bar[], b: Bar[]): Bar[] { if (!b.length) return a; const m = new Map(a.map((x) => [x.t, x])); for (const x of b) m.set(x.t, x); return [...m.values()].sort((x, y) => x.t - y.t); }
export const months = (bars: Bar[]) => { const M = new Map<string, Bar[]>(); for (const x of bars) { const k = iso(x.t).slice(0, 7); (M.get(k) ?? M.set(k, []).get(k)!).push(x); } return M; };

/* ---- Yahoo ---- */
const YS: Record<string, string> = { SPX: "^GSPC", NDX: "^NDX", DJI: "^DJI", RUT: "^RUT", VIX: "^VIX", BTC: "BTC-USD", ETH: "ETH-USD" };
export const ySym = (s: string) => YS[s] ?? s.replace(/^([A-Z]+)\.([AB])$/, "$1-$2");
export function parse(j: any, base: string): { bars: Bar[]; splits: Split[] } {
  const x = j?.chart?.result?.[0], q = x?.indicators?.quote?.[0] ?? {}, off = Number(x?.meta?.gmtoffset) || 0, k = x?.meta?.currency === "GBp" ? 0.01 : 1, step = SER[base].step * MIN, bars: Bar[] = [];
  (x?.timestamp ?? []).forEach((s: number, i: number) => {
    const c = q.close?.[i]; if (typeof c !== "number" || !(c > 0)) return; const v = (f: string) => (typeof q[f]?.[i] === "number" && q[f][i] > 0 ? q[f][i] : c) * k;
    // a daily bar carries its date (21:00 UTC, as everywhere in the terminal); others the start of their bar, and Yahoo's last one, stamped with the last trade, is put back on it
    const t = base === "1d" ? Date.parse(iso((s + off) * 1000) + "T21:00:00Z") : base === "1h" ? Math.floor((s * 1000 - 30 * MIN) / step) * step + 30 * MIN : Math.floor(s * 1000 / step) * step;
    const b = { t: base === "1h" && x?.meta?.instrumentType === "CRYPTOCURRENCY" ? Math.floor(s * 1000 / step) * step : t, o: v("open"), h: v("high"), l: v("low"), c: c * k, v: q.volume?.[i] || 0 }; b.h = Math.max(b.h, b.o, b.c); b.l = Math.min(b.l, b.o, b.c);
    const p = bars[bars.length - 1]; if (p && p.t === b.t) { p.h = Math.max(p.h, b.h); p.l = Math.min(p.l, b.l); p.c = b.c; p.v = Math.max(p.v, b.v); } else bars.push(b);
  });
  const crypto = x?.meta?.instrumentType === "CRYPTOCURRENCY";
  const splits = Object.values(x?.events?.splits ?? {}).map((e: any) => ({ d: iso((e.date + off) * 1000), r: e.numerator / e.denominator })).filter((e) => e.r > 0 && isFinite(e.r)).sort((a, b) => a.d.localeCompare(b.d));
  return { bars: crypto ? bars : tidy(bars, base), splits };
}
async function yahoo(sym: string, base: string, from: number, to = Date.now()): Promise<{ bars: Bar[]; splits: Split[] }> {
  let err = ""; for (const host of ["query1", "query2"]) {
    const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym(sym))}?period1=${Math.floor(from / 1000)}&period2=${Math.ceil(to / 1000) + 60}&interval=${base}&includePrePost=false&events=split`, { headers: UA });
    if (r.ok) return parse(await r.json(), base); err = "Yahoo HTTP " + r.status; await r.body?.cancel(); if (r.status === 404) break;
  } throw new Error(err);
}
/* Yahoo cuts long minute requests into a week at a time, and sometimes refuses two months of 5 minutes in one go */
async function since(sym: string, base: string, from: number) {
  const now = Date.now(), S = SER[base]; if (base === "1d") return yahoo(sym, base, from); from = Math.max(from, now - S.back * DAY);
  if (now - from <= S.span * DAY) try { return await yahoo(sym, base, from, now); } catch (e) { if (S.span <= 7 || !/HTTP 4(00|22)/.test(String(e))) throw e; }
  const parts: Promise<{ bars: Bar[]; splits: Split[] }>[] = []; for (let a = from; a < now; a += 7 * DAY) parts.push(yahoo(sym, base, a, Math.min(now, a + 7 * DAY)).catch((e) => { if (/HTTP 4(00|22)/.test(String(e))) return { bars: [], splits: [] }; throw e; }));
  const L = await Promise.all(parts); return { bars: L.map((x) => x.bars).reduce(merge, [] as Bar[]), splits: known(...L.map((x) => x.splits)) };
}

/* ---- the store ---- */
const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
type State = { ticker: string; have: Record<string, string[]>; splits: Split[]; done_for: string | null };
const file = (base: string, sym: string, m: string) => `${base}/${sym.replace(/[^A-Z0-9.\-]/g, "_")}/${m}.gz`;
const gz = (s: string) => new Response(new Blob([s]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
async function read(base: string, sym: string, m: string): Promise<Pack | null> { const { data } = await SB.storage.from("bars").download(file(base, sym, m)); if (!data) return null; try { return JSON.parse(await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).text()); } catch { return null; } }
async function write(p: Pack, sym: string) { const { error } = await SB.storage.from("bars").upload(file(p.b, sym, p.m), await gz(JSON.stringify(p)), { upsert: true, contentType: "application/gzip" }); if (error) throw new Error("store: " + error.message); }
/* adds bars to the files they belong to; a bar that is still being formed is left for the next time */
async function put(st: State, base: string, bars: Bar[], splits: Split[] = []) {
  st.splits = known(st.splits, splits); const sp = st.splits.map((x) => x.d);
  const now = Date.now(), step = SER[base].step * MIN, fin = bars.filter((x) => base === "1d" ? true : x.t + step <= now); if (!fin.length) return;
  const M = base === "1d" || base === "1h" ? new Map([["all", fin]]) : months(fin), have = new Set(st.have[base] ?? []), adj = iso(now);
  for (const [m, add] of M) { const old = base !== "1d" && have.has(m) ? await read(base, st.ticker, m) : null; if (have.has(m) && !old && base !== "1d") throw new Error(`store: ${base} ${m} could not be read, so it was not replaced`); await write(enc(base, m, adj, merge(old ? split(old, st.splits) : [], add), sp), st.ticker); have.add(m); }
  st.have[base] = [...have].sort();
}
async function state(sym: string): Promise<State> { const { data } = await SB.from("bars_state").select("ticker,have,splits,done_for").eq("ticker", sym).maybeSingle(); return (data as State) ?? { ticker: sym, have: {}, splits: [], done_for: null }; }
const save = async (st: State, x: Record<string, unknown> = {}) => { const { error } = await SB.from("bars_state").upsert({ ticker: st.ticker, have: st.have, splits: st.splits, updated_at: new Date().toISOString(), ...x }); if (error) throw new Error(error.message); };
/* the last bar already stored, so only what came after it is asked for */
async function last(st: State, base: string) { const h = st.have[base]; if (!h?.length) return 0; const p = await read(base, st.ticker, h[h.length - 1]); return p?.t.length ? p.t.reduce((a, b) => a + b, 0) * MIN : 0; }

/* one stock brought up to date: daily first, because it says whether there was a split */
async function update(sym: string, session: string) {
  const st = await state(sym), d = await yahoo(sym, "1d", FIRST); if (!d.bars.length) throw new Error("Yahoo has no prices for " + sym); await put(st, "1d", d.bars, d.splits);
  for (const base of ["1h", "5m", "1m"]) { const l = await last(st, base), S = SER[base], x = await since(sym, base, l || Date.now() - S.back * DAY); await put(st, base, x.bars.filter((b) => b.t > l), x.splits); }
  await save(st, { done_for: session, fails: 0, err: null });
}

const live = new Map<string, { at: number; v: unknown }>();
async function show(sym: string, base: string, want: string[] | null) {
  const st = await state(sym), H = st.have[base] ?? [], S = SER[base];
  if (want) { const L = (await Promise.all(want.filter((m) => H.includes(m)).slice(0, 6).map((m) => read(base, sym, m)))).filter(Boolean) as Pack[]; return { symbol: sym, base, have: H, packs: L.map((p) => enc(p.b, p.m, p.adj, split(p, st.splits))) }; }
  const key = sym + base, hit = live.get(key); if (hit && Date.now() - hit.at < 40e3) return hit.v;
  let packs: Pack[] = [], have = H, tail: Bar[] = [];
  if (!H.length) {                                             // first time this stock is opened: from Yahoo at once, stored behind the scenes
    const x = await since(sym, base, base === "1d" ? FIRST : Date.now() - S.back * DAY); if (!x.bars.length) return { symbol: sym, base, have: [], packs: [], error: "no prices" };
    const M = S.show ? months(x.bars) : new Map([["all", x.bars]]); have = [...M.keys()].sort(); packs = [...M].map(([m, b]) => enc(base, m, iso(Date.now()), b));
    const later = (async () => { try { await put(st, base, x.bars, x.splits); const now = await state(sym); await save({ ...now, have: { ...now.have, [base]: st.have[base] }, splits: known(now.splits, st.splits) }, { keep: true, seen_at: new Date().toISOString() }); } catch (e) { console.log("store", sym, base, String(e)); } })();
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(later) ?? await later;
  } else {
    const L = (await Promise.all((S.show ? H.slice(-S.show) : H).map((m) => read(base, sym, m)))).filter(Boolean) as Pack[], p = L[L.length - 1], l = p?.t.length ? p.t.reduce((a, b) => a + b, 0) * MIN : 0; let sp = st.splits;
    // the bars since the last one stored. A split on the way in is applied to the stored ones at once
    try { const x = await since(sym, base, base === "1d" ? Date.now() - 6 * DAY : Math.max(l, Date.now() - S.back * DAY)); tail = base === "1d" ? x.bars : x.bars.filter((b) => b.t > l); sp = known(sp, x.splits); } catch (e) { console.log("live", sym, base, String(e)); }
    packs = L.map((q) => enc(q.b, q.m, q.adj, split(q, sp)));
    SB.from("bars_state").update({ keep: true, seen_at: new Date().toISOString() }).eq("ticker", sym).then(() => {});
  }
  const v = { symbol: sym, base, have, packs, tail: tail.length ? enc(base, "tail", iso(Date.now()), tail) : null }; if (live.size > 80) live.clear(); live.set(key, { at: Date.now(), v }); return v;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const auth = req.headers.get("Authorization") || "";
  // the scheduler comes with the service role; everyone else must be on allowed_users (verify_jwt is on, so the signature is already checked)
  let role = ""; try { const p = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* not a JWT */ }
  const svc = role === "service_role";
  if (!svc) { const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } }); const { data } = await user.rpc("px_is_allowed"); if (data !== true) return out({ error: "not allowed" }, 403); }
  let body: { symbol?: string; base?: string; months?: string[]; mode?: string; n?: number } = {}; try { body = await req.json(); } catch { /* empty */ }
  if (body.mode === "tick") {
    if (!svc) return out({ error: "not allowed" }, 403); const t0 = Date.now(), { data, error } = await SB.rpc("px_bars_pick", { p_n: Math.min(12, body.n || 6) }); if (error) return out({ error: error.message }, 500);
    const L = (data ?? []) as { ticker: string; session: string }[], bad: Record<string, string> = {}; let i = 0, stop = false;
    await Promise.all(Array.from({ length: 2 }, async () => { while (i < L.length && !stop && Date.now() - t0 < 100e3) { const x = L[i++]; try { await update(x.ticker, x.session); } catch (e) { const m = String((e as Error).message).slice(0, 160); bad[x.ticker] = m; if (/HTTP 429/.test(m)) stop = true; await SB.rpc("px_bars_fail", { p_ticker: x.ticker, p_err: m }); } } }));
    const { count } = await SB.from("bars_state").select("ticker", { count: "exact", head: true }).eq("keep", true), ok = L.length - Object.keys(bad).length;
    if (L.length) await SB.from("heartbeats").upsert({ lane: "bars", ts: new Date().toISOString(), ok: ok > 0, note: `${ok} of ${L.length} stocks added, ${count ?? "?"} kept` + (Object.keys(bad).length ? "; " + Object.entries(bad).map(([k, v]) => k + " " + v).join("; ").slice(0, 200) : "") });
    return out({ asked: L.length, ok, bad, ms: Date.now() - t0 });
  }
  const sym = String(body.symbol || "").toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 12), base = String(body.base || ""); if (!sym || !SER[base]) return out({ error: "symbol or series missing" }, 400);
  const want = Array.isArray(body.months) ? body.months.filter((m) => /^\d{4}-\d\d$/.test(m)) : null;
  try { return out(await show(sym, base, want)); } catch (e) { return out({ symbol: sym, base, have: [], packs: [], error: String((e as Error).message) }, 200); }
});
