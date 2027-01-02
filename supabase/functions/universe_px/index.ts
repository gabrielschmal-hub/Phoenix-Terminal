// Universe prices from Yahoo, on Supabase (no GitHub Actions minutes) — 17 Dec 2026.
//
// Replaces the GitHub "Phoenix Fast Lane (Yahoo, 15 min)" run, which took ~10 minutes of Actions time per run
// and would have used ~5,700 minutes a month on a private repo. Two tiers, both from universe_meta:
//   tier "top"  ~1,150 names (1,000 largest US stocks + 150 largest US ETFs + index/sector ETFs): every 2 minutes
//               (22 Dec 2026, was 5; on test before going to 1 minute)
//   tier "all"  everything else (~5,700 names: smaller US, Europe): every 15 minutes
// pg_cron calls this function with the vault JWT (see px_call_fn). Body: {"tier":"top"} or {"tier":"all"}
// ({"slice":i,"of":n} splits a tier if it ever needs to). Yahoo's spark endpoint takes 20 symbols per request, so a
// tier of 1,000 names is ~50 requests and runs in seconds (17 Dec test: 998/1,000 in 1 s).
//
// Writes prices_universe only (one row per ticker, overwritten: the table does not grow). The terminal's quotes view
// reads prices_live first and prices_universe second, so every stock page gets these prices. No intraday ticks.
// Gates, cheapest first: freeze switch, then hours on weekdays: top 09:25-16:10 ET; all 03:00-16:10 ET so European
// listings refresh through their own session (body {"force":true} skips only the hours gate).
// AUTOMATIC SLOW-DOWN (22 Dec 2026): when Yahoo refuses requests (HTTP 401/403/429/999, or a fifth of the groups fail) the
// run is logged as blocked, no one-by-one retries are sent, and for the next hour the top tier runs every 5 minutes at most.
// Every run writes a row to px_price_runs (coverage, seconds, failures, median age of the quotes).
// A failed symbol keeps its previous price; a heartbeat (lane yahoo_top / yahoo_all) says how many were written.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } });
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const BUDGET_MS = 115_000;       // stop fetching here and write what we have (worker limit is 150 s)
const SPARK_N = 20;              // symbols per spark request
const POOL = 6;                  // requests in flight
const MAX_CHART = 150;           // one-by-one retries per run, so a bad spark run cannot turn into a thousand calls
const IDX: Record<string, string> = { "^GSPC": "SPX", "^DJI": "DOW", "BTC-USD": "BTC", "EURUSD=X": "EURUSD" };   // the euro rate: 25 Dec 2026, from the retired GitHub lane
const OLD_MS = 5 * 864e5;        // an answer this old is checked against the chart endpoint (a long weekend is 4-5 days)
const REFUSED = /HTTP (401|403|429|999)\b/;

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

function etClock() {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  const min = (parseInt(g("hour"), 10) % 24) * 60 + parseInt(g("minute"), 10);
  return { dow, min, stamp: `${g("weekday")} ${g("hour")}:${g("minute")} ET` };
}

type Q = { last: number; prev: number | null; idle: boolean; qd: string | null; ts: string | null; cur: string | null };

// One Yahoo one-day result (spark or chart shape) -> last price, previous session's close, quote date.
// 23 Dec 2026: the previous close is Yahoo's own one (chartPreviousClose, which for a one-day window is the close of the
// session before). Until then it was the last older bar in a five-day window: on 23 Dec Yahoo had no bar at all for the
// 22nd, so every stock's day move was measured from the 21st (NVDA -1.9% on a +2.8% day).
// "idle" = no trade in the window (before the open, a day off, a stock nobody traded): Yahoo then gives the last price
// itself as the previous close, which would read as 0%, so the previous close already stored is kept.
function parse(meta: any, ts: number[] | undefined): Q | null {
  const px = meta?.regularMarketPrice;
  if (typeof px !== "number" || !(px > 0)) return null;
  const off = Number(meta?.gmtoffset) || 0, t = meta?.regularMarketTime;
  const prev = meta?.previousClose ?? meta?.chartPreviousClose ?? null, idle = !ts?.length;
  return { last: px, prev: !idle && typeof prev === "number" && prev > 0 ? prev : null, idle, cur: meta?.currency ?? null,
           qd: t ? new Date((t + off) * 1000).toISOString().slice(0, 10) : null, ts: t ? new Date(t * 1000).toISOString() : null };
}

// Yahoo lets an answer be reused for 5 minutes (max-age=300), per address. On 23 Dec 2026, the first day at 1 minute, only 185 of
// 388 runs brought new prices, no more than at 2 minutes. So the top tier asks differently in each of 6 minutes: two hosts and
// three ways to cut the list into groups of 20. Same number of requests; no address comes back within 6 minutes.
function plan(syms: string[], minute: number, tier: string): { host: string; groups: string[][] } {
  const v = tier === "top" ? minute % 6 : 0, off = Math.floor(v / 2) * 7 % (syms.length || 1), s = [...syms.slice(off), ...syms.slice(0, off)], groups: string[][] = [];
  for (let k = 0; k < s.length; k += SPARK_N) groups.push(s.slice(k, k + SPARK_N));
  return { host: v % 2 ? "query2" : "query1", groups };
}

async function spark(syms: string[], host = "query1"): Promise<Record<string, Q>> {
  const r = await fetch("https://" + host + ".finance.yahoo.com/v7/finance/spark?range=1d&interval=1d&symbols=" + syms.map(encodeURIComponent).join(","), { headers: UA });
  if (!r.ok) throw new Error("spark HTTP " + r.status);
  const j = await r.json(), out: Record<string, Q> = {};
  for (const it of j?.spark?.result ?? []) {
    const x = it?.response?.[0]; if (!x) continue;
    const q = parse(x.meta, x.timestamp);
    if (q) out[it.symbol] = q;
  }
  return out;
}

// The close of the session before "qd", from Yahoo's daily bars, and whether that bar is really the session just before. Yahoo can
// miss a day in the bars (23 Dec 2026: none for the 22nd) or in its own "previous close" (24 Dec: S&P 500, Dow, Russell and VIX still
// had the 21st's), so the bars decide and the previous close only fills in when the day before has no bar. After a holiday that
// means one extra request with the same answer.
function barBefore(ts: number[], cl: (number | null)[], off: number, qd: string): { c: number | null; sure: boolean } {
  const d = new Date(qd + "T12:00:00Z"); do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() % 6 === 0);
  for (let k = (ts?.length ?? 0) - 1; k >= 0; k--) {
    const day = new Date((ts[k] + off) * 1000).toISOString().slice(0, 10), c = cl?.[k];
    if (day < qd && typeof c === "number" && c > 0) return { c, sure: day >= d.toISOString().slice(0, 10) };
  }
  return { c: null, sure: false };
}

// The indexes: last price with the previous close from the daily bars (see barBefore)
async function sparkIdx(syms: string[], host: string): Promise<Record<string, Q>> {
  const r = await fetch("https://" + host + ".finance.yahoo.com/v7/finance/spark?range=5d&interval=1d&symbols=" + syms.map(encodeURIComponent).join(","), { headers: UA });
  if (!r.ok) throw new Error("spark HTTP " + r.status);
  const out: Record<string, Q> = {}, ask: string[] = [];
  for (const it of (await r.json())?.spark?.result ?? []) {
    const x = it?.response?.[0], q = x && parse(x.meta, x.timestamp); if (!q || !q.qd) continue;
    const b = barBefore(x.timestamp ?? [], x?.indicators?.quote?.[0]?.close ?? [], Number(x.meta?.gmtoffset) || 0, q.qd);
    out[it.symbol] = { ...q, prev: b.c }; if (!b.sure) ask.push(it.symbol);
  }
  if (ask.length) try { const o = await spark(ask, host); for (const y of ask) if (o[y]?.prev) out[y].prev = o[y].prev; } catch { /* keep the bar's */ }
  return out;
}

async function chart(sym: string): Promise<Q | null> {
  const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + "?interval=1d&range=1d", { headers: UA });
  if (!r.ok) throw new Error("chart HTTP " + r.status);
  const x = (await r.json())?.chart?.result?.[0];
  return x ? parse(x.meta, x.timestamp) : null;
}

// The same endpoint read through its daily bars, for a quote that stands still: there Yahoo's "last price" can be months old while
// the bars run on (Madison Square Garden Sports, 25 Dec 2026: 384.39 of 26 Oct against bars up to 23 Dec). The last bar counts
// only when shares changed hands in the past five sessions; empty bars also continue for a stock that is gone.
async function chartBars(sym: string): Promise<Q | null> {
  const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + "?interval=1d&range=5d", { headers: UA });
  if (!r.ok) throw new Error("chart HTTP " + r.status);
  const x = (await r.json())?.chart?.result?.[0], q = x ? parse(x.meta, x.timestamp) : null; if (!q) return null;
  const ts: number[] = x.timestamp ?? [], b = x.indicators?.quote?.[0] ?? {}, cl: (number | null)[] = b.close ?? [], off = Number(x.meta?.gmtoffset) || 0;
  let k = ts.length - 1; while (k >= 0 && !(typeof cl[k] === "number" && cl[k]! > 0)) k--;
  if (k < 0 || !(b.volume ?? []).some((v: number | null) => (v ?? 0) > 0)) return q;
  const day = new Date((ts[k] + off) * 1000).toISOString().slice(0, 10); if (q.qd && q.qd >= day) return { ...q, prev: barBefore(ts, cl, off, q.qd).c };
  return { last: cl[k]!, prev: barBefore(ts, cl, off, day).c, idle: false, cur: q.cur, qd: day, ts: new Date(ts[k] * 1000).toISOString() };
}

const SECT = ["SPY", "XLK", "XLF", "XLV", "XLY", "XLC", "XLI", "XLP", "XLE", "XLU", "XLRE", "XLB"];
// One point of the sectors' line: {d: New York day, m: minutes since the open, px}, or null when SPY has no price of this session's today.
function sectorPoint(got: Record<string, Q>, now: number): { d: string; m: number; px: Record<string, number> } | null {
  const ny = (t: number) => { const s = new Date(t).toLocaleString("sv-SE", { timeZone: "America/New_York" }); return { d: s.slice(0, 10), m: +s.slice(11, 13) * 60 + +s.slice(14, 16) - 570 }; };
  const s = got.SPY; if (!s?.ts) return null; const q = ny(Date.parse(s.ts)), today = ny(now).d;
  if (q.d !== today || q.m < 0 || q.m > 390) return null;
  const px = Object.fromEntries(SECT.filter((t) => got[t]?.last > 0 && got[t].qd === today).map((t) => [t, got[t].last]));
  return Object.keys(px).length >= 8 ? { d: today, m: q.m, px } : null;
}

const newer = (a: Q, b: Q | undefined) => !b?.ts || (!!a.ts && Date.parse(a.ts) > Date.parse(b.ts));

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>, until: number) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length && Date.now() < until) { const it = items[i++]; try { await fn(it); } catch { /* counted as missing */ } }
  }));
}

Deno.serve(async (req) => {
  const t0 = Date.now();
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const tier = body?.tier === "all" ? "all" : "top";
  const of = Math.max(1, Math.min(20, parseInt(body?.of ?? "1", 10) || 1));
  const slice = Math.max(0, Math.min(of - 1, parseInt(body?.slice ?? "0", 10) || 0));
  const lane = tier === "top" ? "yahoo_top" : "yahoo_all";
  const beat = (ok: boolean, note: string) => SB.from("heartbeats").upsert({ lane, ts: new Date().toISOString(), ok, note: note.slice(0, 300) });

  const { data: st } = await SB.from("system_state").select("mode").eq("id", 1).maybeSingle();
  if (st?.mode === "frozen") return json({ skip: "frozen" });
  const c = etClock();
  // top tier: US session 09:25-16:10 ET. all tier (Europe too): 03:00-16:10 ET, i.e. from the European open.
  const open = c.dow >= 1 && c.dow <= 5 && c.min >= (tier === "all" ? 3 * 60 : 9 * 60 + 25) && c.min <= 16 * 60 + 10;
  if (!open && body?.force !== true) return json({ skip: "market closed", et: c.stamp });

  if (tier === "top" && body?.force !== true) {
    const { data: runs } = await SB.from("px_price_runs").select("ts,blocked").eq("tier", "top")
      .gte("ts", new Date(Date.now() - 3600e3).toISOString()).order("ts", { ascending: false }).limit(60);
    if (runs?.some((r: any) => r.blocked) && Date.now() - Date.parse(runs[0].ts) < 285_000)
      return json({ skip: "slowed to 5 minutes: Yahoo refused requests in the last hour", et: c.stamp });
  }

  const meta: { ticker: string; currency: string }[] = []; let error: any = null;
  for (let k = 0; k < 20000; k += 1000) {                      // the API returns at most 1,000 rows per read
    const r = await SB.from("universe_meta").select("ticker,currency").eq("tier", tier).order("ticker").range(k, k + 999);
    if (r.error) { error = r.error; break; } meta.push(...(r.data ?? [])); if ((r.data?.length ?? 0) < 1000) break;
  }
  if (error || !meta.length) { await beat(false, "universe_meta: " + (error?.message ?? "empty")); return json({ error: "no universe" }, 500); }
  const mine = meta.filter((_, k) => k % of === slice);
  const ccy: Record<string, string> = Object.fromEntries(mine.map((m) => [m.ticker, m.currency || "USD"]));
  const syms = mine.map((m) => m.ticker);

  // 1) spark in groups of 20; 2) whatever spark missed, one chart call each
  const got: Record<string, Q> = {}, until = t0 + BUDGET_MS;
  const { host, groups } = plan(syms, Math.floor(t0 / 60000), tier);
  let sparkErr = "", failed = 0, refused = false;
  await pool(groups, POOL, async (g) => { try { Object.assign(got, await spark(g, host)); } catch (e) { sparkErr = (e as Error).message; failed++; if (REFUSED.test(sparkErr)) refused = true; throw e; } }, until);
  const blocked = refused || failed >= Math.max(2, groups.length * 0.2);
  // 25 Dec 2026: spark can stop at an old day for a stock that still trades, and px_retire_dead then took it for a dead one. So an
  // old answer is checked against the daily bars (chartBars), after the missing ones, and the newer of the two is kept. What is
  // still old after that is written only if the price already stored is not newer.
  const isOld = (s: string) => !!got[s]?.ts && t0 - Date.parse(got[s].ts!) > OLD_MS, gone = syms.filter((s) => !got[s]), old = syms.filter(isOld);
  const miss = blocked ? [] : [...gone, ...old].slice(0, MAX_CHART), stale = new Set(old);
  await pool(miss, POOL + 2, async (s) => { const q = await (stale.has(s) ? chartBars(s) : chart(s)); if (q && newer(q, got[s])) got[s] = q; }, until);
  const left = old.filter(isOld);
  for (let k = 0; k < left.length; k += 200) {
    const part = left.slice(k, k + 200), { data: kept, error: e } = await SB.from("prices_universe").select("ticker,quote_date").in("ticker", part);
    const at = Object.fromEntries((kept ?? []).map((r: any) => [r.ticker, r.quote_date ?? ""]));
    for (const s of part) if (e || (at[s] ?? "") > (got[s].qd ?? "")) delete got[s];
  }
  const ages = Object.values(got).filter((q) => q.ts).map((q) => (Date.now() - Date.parse(q.ts!)) / 1000).sort((a, b) => a - b);
  const medianAge = ages.length ? Math.round(ages[Math.floor(ages.length / 2)]) : null;

  const now = new Date().toISOString();
  const rows = Object.entries(got).map(([t, q]) => {
    // Pence vs pounds: Yahoo's own currency field decides (GBp/GBX = pence). Some London lines quote in GBP or USD,
    // so the universe file's currency is only the fallback.
    const cur = q.cur || ccy[t], pence = cur === "GBp" || cur === "GBX", k = pence ? 0.01 : 1;
    return { ticker: t, last: +(q.last * k).toFixed(4), ...(q.idle ? {} : { prev_close: q.prev ? +(q.prev * k).toFixed(4) : null }),
             currency: pence ? "GBP" : cur, source: "yahoo_" + tier, quote_date: q.qd, quote_ts: q.ts, updated_at: now };
  });
  let written = 0, werr = "";
  for (const part of [rows.filter((r) => "prev_close" in r), rows.filter((r) => !("prev_close" in r))])   // one write per set of columns
    for (let k = 0; k < part.length; k += 500) {
      const { error: e } = await SB.from("prices_universe").upsert(part.slice(k, k + 500), { onConflict: "ticker" });
      if (e) werr = e.message; else written += Math.min(500, part.length - k);
    }
  // 2 Jan 2027: the sectors' line of the day, a point a minute (view sector_day). The minute is the exchange's own time of SPY's price, so a holiday
  // (Yahoo then repeats the last session) or a slow answer never writes a point where nothing traded.
  if (tier === "top") try {
    const p = sectorPoint(got, t0);
    if (p) { const { error: e } = await SB.from("sector_minutes").upsert(p); if (e) werr = werr || "sector line: " + e.message; }
  } catch (e) { sparkErr = sparkErr || "sector line: " + (e as Error).message; }
  // 24 Dec 2026: the S&P 500, the Dow and Bitcoin on Mission Control, every minute with the top tier. They had only the 5-minute
  // lane (quotes), which still covers them outside US hours. An older answer never replaces a newer price.
  if (tier === "top" && !blocked) try {
    const p = plan(Object.keys(IDX), Math.floor(t0 / 60000), tier), q = await sparkIdx(p.groups[0], p.host);
    const { data: old } = await SB.from("prices_live").select("ticker,quote_ts").in("ticker", Object.values(IDX));
    const at = Object.fromEntries((old ?? []).map((r: any) => [r.ticker, Date.parse(r.quote_ts) || 0]));
    const idx = Object.entries(q).filter(([y, x]) => IDX[y] && !x.idle && x.prev && x.ts && Date.parse(x.ts) > (at[IDX[y]] ?? 0))
      .map(([y, x]) => ({ ticker: IDX[y], last: x.last, prev_close: x.prev, source: "yahoo", quote_ts: x.ts, updated_at: new Date().toISOString() }));
    if (idx.length) { const { error: e } = await SB.from("prices_live").upsert(idx); if (e) werr = werr || "indexes: " + e.message; }
  } catch (e) { sparkErr = sparkErr || "indexes: " + (e as Error).message; }
  const cov = syms.length ? written / syms.length : 0;
  const note = `${tier}${of > 1 ? ` ${slice + 1}/${of}` : ""}: ${written}/${syms.length} (${(cov * 100).toFixed(0)}%) in ${((Date.now() - t0) / 1000).toFixed(0)}s · ${c.stamp}${sparkErr ? " · spark: " + sparkErr : ""}${werr ? " · write: " + werr : ""}`;
  await beat(cov >= 0.8 && !werr, note + (blocked ? " · Yahoo refusing: slowed to 5 min" : ""));
  await SB.from("px_price_runs").insert({ tier, symbols: syms.length, written, seconds: +((Date.now() - t0) / 1000).toFixed(1),
    requests: groups.length + miss.length, failed, blocked, median_age_s: medianAge, note: note.slice(0, 300) });
  return json({ ok: !werr, tier, slice, of, symbols: syms.length, written, spark_failed: !!sparkErr, blocked, median_age_s: medianAge, seconds: (Date.now() - t0) / 1000 });
});
