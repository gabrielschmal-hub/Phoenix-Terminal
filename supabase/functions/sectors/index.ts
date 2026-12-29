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
// POST {}              the scheduler (px_sectors_tick, after the US close; again every 20 minutes when something was missing)
// POST {save:false}    read everything and return a summary, store nothing (checks)
// Service role only. Prices and public fund data; nothing here can trade.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { cells, closes, type Close, type Fund, HOL, holdings, industries, line, nyDay, trend, unzip } from "./calc.ts";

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
async function prices(L: string[]): Promise<Record<string, Close[]>> {
  const out: Record<string, Close[]> = {};
  for (let i = 0; i < L.length; i += 20) { const part = L.slice(i, i + 20); let err = "";
    for (const host of ["query1", "query2"]) try { const j = await (await grab(`https://${host}.finance.yahoo.com/v8/finance/spark?symbols=${part.map(yS).join(",")}&range=2y&interval=1d`, 15_000)).json(); for (const t of part) { const x = j?.[yS(t)]; if (x) out[t] = closes(x.timestamp, x.close); } err = ""; break; } catch (e) { err = String((e as Error).message); }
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
  const row = (t: string) => { const M = new Map((P[t] ?? []).map((x) => [x.d, x.c])); let c = 0; const L = all.map((d) => { c = M.get(d) ?? c; return c; }), f = L.find((x) => x > 0) ?? 0; return L.map((x) => +(x || f).toFixed(2)); }, mkt = row(MARKET), tr: Record<string, unknown> = {};
  for (const t of FUNDS) { const L = row(t); if (funds[t]) funds[t].cl = L.slice(-256); tr[t] = trend(L, mkt, all); }
  // the hourly line and the industries are extras: without them everything else still goes in
  let h = null, ind = null; try { h = await hours(all.slice(-7)); } catch (e) { console.log("hours", String(e)); }
  try { const { data } = await SB.from("snapshots").select("payload").eq("name", "industry.json").order("created_at", { ascending: false }).limit(1).maybeSingle(), n = mkt.length, g = (b: number) => (mkt[n - 1] / mkt[n - 1 - b] - 1) * 100; if (data?.payload?.industries) ind = { asof: String(data.payload.asof).slice(0, 10), rows: industries(data.payload.industries, g(20), g(60)) }; } catch (e) { console.log("industries", String(e)); }
  return { session, dates, spy: mkt.slice(-256), funds, px, tr, h, ind, bad, none };
}

Deno.serve(async (req) => {
  const auth = req.headers.get("Authorization") || ""; let role = ""; try { const p = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* not a JWT */ }
  if (role !== "service_role") return json({ error: "not allowed" }, 403);
  let body: { save?: boolean; d?: string } = {}; try { body = await req.json(); } catch { /* empty */ } const t0 = Date.now();
  const beat = (ok: boolean, note: string) => SB.from("heartbeats").upsert({ lane: "sectors", ts: new Date().toISOString(), ok, note: note.slice(0, 400) });
  try {
    const p = await build(), nF = Object.keys(p.funds).length, nBad = Object.keys(p.bad).length, asof = Object.values(p.funds).map((f) => f.asof).filter(Boolean).sort() as string[];
    const note = `${p.session}: ${FUNDS.length - nBad} of ${FUNDS.length} holdings files read (${asof[0] ?? "?"} to ${asof[asof.length - 1] ?? "?"}), ${Object.keys(p.px).length} tickers priced${p.none.length ? ", none for " + p.none.join(" ") : ""}${nBad ? "; " + Object.entries(p.bad).map(([k, v]) => k + ": " + v).join("; ") : ""}`;
    if (body.save === false) return json({ note, ms: Date.now() - t0, funds: Object.fromEntries(Object.entries(p.funds).map(([k, f]) => [k, { asof: f.asof, n: f.n, sum: f.sum, top: f.top.map((x) => `${x.t} ${x.n} ${x.w}`) }])), tr: p.tr, hours: p.h?.t.length ?? 0, ind: p.ind ? { asof: p.ind.asof, n: p.ind.rows.length, top: p.ind.rows.slice(0, 6), low: p.ind.rows.slice(-6) } : null, kb: Math.round(JSON.stringify(p).length / 1024) });
    const ok = nF === FUNDS.length && !nBad && (!body.d || p.session >= body.d), { error } = await SB.from("sector_etfs").upsert({ d: p.session, payload: p, ok, updated_at: new Date().toISOString() }); if (error) throw new Error("store: " + error.message);
    if (body.d && HOL.has(body.d) && !nBad) await SB.from("sector_etfs").update({ ok: true, updated_at: new Date().toISOString() }).eq("d", body.d);          // a day off: nothing new to wait for
    await beat(nF === FUNDS.length, note); return json({ ok, note, ms: Date.now() - t0 });
  } catch (e) { const m = String((e as Error).message); await beat(false, m); return json({ error: m }, 502); }
});
