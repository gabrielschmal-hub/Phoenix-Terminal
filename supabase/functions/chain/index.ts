// Phoenix Terminal — option chain without IBKR (9 Dec 2026)
// One CBOE delayed chain (15-min delayed: bid, ask, IV, open interest, greeks) for the page's
// option builder and the live GEX windows when the IBKR bridge is not running.
// Same source the engine's MME map already uses. Read-only; signed-in allowed people only.
// 22 Dec 2026: CBOE's server stopped rebuilding option files for many symbols (ALAB frozen at 23 Nov). When CBOE's
// file is older than the previous weekday, the chain comes from Yahoo instead (bid, ask, IV, open interest; delta and
// gamma computed here with Black-Scholes at r = 0), and the answer says so in `source`.
//
// POST {symbol:"META"}                     -> {spot, asof, expirations:[YYYYMMDD...]}
// POST {symbol:"META", exps:["20261218"]}  -> {... rows:[[exp,K,"C"|"P",bid,ask,iv,oi,delta,gamma,last], ...]}
//   rows are kept to strikes within ±30% of spot.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const CBOE_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Referer": "https://www.cboe.com/",
  "Origin": "https://www.cboe.com",
};
const INDEX = new Set(["SPX", "NDX", "RUT", "VIX", "XSP", "DJX"]);
const YH = { "User-Agent": CBOE_HEADERS["User-Agent"], "Accept": "application/json, text/plain, */*" };
let yAuth: { cookie: string; crumb: string; at: number } | null = null;
async function yahooAuth() {
  if (yAuth && Date.now() - yAuth.at < 30 * 60e3) return yAuth;
  const r = await fetch("https://fc.yahoo.com/", { headers: YH, redirect: "manual" });
  const cookie = (r.headers.get("set-cookie") || "").split(/,(?=[^ ;]+=)/).map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
  await r.body?.cancel();
  const c = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", { headers: { ...YH, Cookie: cookie } });
  const crumb = (await c.text()).trim();
  if (!c.ok || !crumb || crumb.length > 40) throw new Error("Yahoo crumb HTTP " + c.status);
  yAuth = { cookie, crumb, at: Date.now() };
  return yAuth;
}
async function yahooOptions(sym: string, date?: number) {
  const a = await yahooAuth();
  const u = `https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(sym.replace(".", "-"))}?crumb=${encodeURIComponent(a.crumb)}${date ? "&date=" + date : ""}`;
  const r = await fetch(u, { headers: { ...YH, Cookie: a.cookie } });
  if (!r.ok) { if (r.status === 401) yAuth = null; throw new Error("Yahoo options HTTP " + r.status); }
  const x = (await r.json())?.optionChain?.result?.[0];
  if (!x) throw new Error("Yahoo: no chain");
  return x;
}
const ncdf = (x: number) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
function bs(S: number, K: number, T: number, iv: number, cp: string) {
  if (!(iv > 0) || !(T > 0)) return [null, null];
  const v = iv * Math.sqrt(T), d1 = (Math.log(S / K) + 0.5 * iv * iv * T) / v;
  return [cp === "C" ? ncdf(d1) : ncdf(d1) - 1, Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) / (S * v)];
}
// Outside US hours Yahoo reports bid/ask 0 and an implied vol of ~0; then the vol is solved back from the last trade
function bsPrice(S: number, K: number, T: number, iv: number, cp: string) {
  const v = iv * Math.sqrt(T), d1 = (Math.log(S / K) + 0.5 * iv * iv * T) / v, d2 = d1 - v;
  return cp === "C" ? S * ncdf(d1) - K * ncdf(d2) : K * ncdf(-d2) - S * ncdf(-d1);
}
function ivFromPrice(S: number, K: number, T: number, px: number, cp: string) {
  const intr = Math.max(cp === "C" ? S - K : K - S, 0);
  if (!(px > intr + 0.005) || !(T > 0)) return 0;
  let lo = 0.01, hi = 5;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (bsPrice(S, K, T, m, cp) > px) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
function prevWeekdayNY() {
  const n = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  for (let i = 1; i < 6; i++) { const t = new Date(n.getTime() - i * 864e5), w = t.getDay(); if (w && w < 6) return t.toISOString().slice(0, 10); }
  return "";
}
async function fetchYahoo(sym: string, why: string) {
  const first = await yahooOptions(sym);
  const spot = +(first.quote?.regularMarketPrice ?? 0);
  if (!(spot > 0)) throw new Error("Yahoo: no price");
  const now = Date.now() / 1000, dates: number[] = (first.expirationDates || []).filter((d: number) => d > now && d - now < 120 * 86400).slice(0, 8);
  const rows: Row[] = [];
  const add = (o: any) => {
    const exp = new Date((o.expirationDate) * 1000).toISOString().slice(0, 10).replace(/-/g, ""), T = Math.max((o.expirationDate - now) / 31536000, 1 / 365);
    for (const [list, cp] of [[o.calls || [], "C"], [o.puts || [], "P"]] as [any[], string][]) for (const c of list) {
      const K = +c.strike; if (!(K >= spot * 0.7 && K <= spot * 1.3)) continue;
      let iv = +c.impliedVolatility || 0;
      if (iv < 0.02 && +c.lastPrice > 0) iv = ivFromPrice(spot, K, T, +c.lastPrice, cp);      // closed market: solve from the last trade
      const [dl, gm] = bs(spot, K, T, iv, cp);
      rows.push([exp, K, cp, c.bid ?? null, c.ask ?? null, iv || null, +(c.openInterest || 0), dl, gm, c.lastPrice ?? null]);
    }
  };
  for (const d of dates) {
    try { const x = d === first.options?.[0]?.expirationDate ? first : await yahooOptions(sym, d); if (x.options?.[0]) add(x.options[0]); } catch { /* skip that expiry */ }
  }
  if (!rows.length) throw new Error("Yahoo: empty chain");
  const t = first.quote?.regularMarketTime ? new Date(first.quote.regularMarketTime * 1000).toISOString().slice(0, 19).replace("T", " ") : "";
  return { at: Date.now(), spot, asof: t, rows, source: `Yahoo (CBOE stale: ${why})` };
}

type Row = [string, number, string, number | null, number | null, number | null, number, number | null, number | null, number | null];
const cache = new Map<string, { at: number; spot: number; asof: string; rows: Row[]; source?: string }>();

async function fetchChain(sym: string) {
  const hit = cache.get(sym);
  if (hit && Date.now() - hit.at < 120_000) return hit;          // the data is 15 min delayed anyway
  const code = INDEX.has(sym) ? "_" + sym : sym;
  // 17 Dec 2026: CBOE moved its delayed quotes to cdn-api.cboe.com; the old host kept serving frozen files.
  // Ask the new host first, fall back to the old one, and keep the newer file.
  let j: any = null, lastErr = "";
  for (const host of ["cdn-api.cboe.com", "cdn.cboe.com"]) {
    try {
      const r = await fetch(`https://${host}/api/global/delayed_quotes/options/${encodeURIComponent(code)}.json`, { headers: CBOE_HEADERS });
      if (!r.ok) { lastErr = `CBOE HTTP ${r.status}`; continue; }
      const k = await r.json();
      if (!j || String(k?.timestamp || "") > String(j?.timestamp || "")) j = k;
    } catch (e) { lastErr = String((e as Error).message || e); }
  }
  const fileDay = String(j?.timestamp || j?.data?.last_trade_time || "").slice(0, 10), ref = prevWeekdayNY();
  if (!INDEX.has(sym) && (!j || (fileDay && ref && fileDay < ref))) {
    try { const y = await fetchYahoo(sym, j ? `file of ${fileDay}` : lastErr || "no file"); cache.set(sym, y); return y; }
    catch (e) { if (!j) throw e; /* keep CBOE's old file rather than nothing; asof shows its date */ }
  }
  if (!j) throw new Error(lastErr || "CBOE: no response");
  const d = j?.data || {};
  const spot = +(d.current_price ?? d.close);
  if (!isFinite(spot) || spot <= 0) throw new Error("CBOE: no price");
  const rows: Row[] = [];
  const num = (x: unknown) => (x === null || x === undefined || x === "" || !isFinite(+x!)) ? null : +x!;
  for (const o of d.options || []) {
    // e.g. META261218C00650000 / SPXW261218P05000000: root, yymmdd, C|P, strike×1000
    const m = /^([A-Z]+)(\d{6})([CP])(\d{8})$/.exec(String(o.option || ""));
    if (!m) continue;
    const K = +m[4] / 1000;
    if (K < spot * 0.7 || K > spot * 1.3) continue;
    if (INDEX.has(sym) && m[1] !== sym && m[1] !== sym + "W") continue;
    rows.push(["20" + m[2], K, m[3], num(o.bid), num(o.ask), num(o.iv), +(o.open_interest || 0), num(o.delta), num(o.gamma), num(o.last_trade_price)]);
  }
  const v = { at: Date.now(), spot, asof: String(j.timestamp || d.last_trade_time || ""), rows, source: "CBOE delayed (15 min)" };
  cache.set(sym, v);
  return v;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // only people on allowed_users (checked with their own sign-in, like every terminal view)
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  let role = ""; try { const p = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* not a JWT */ }
  const { data: ok } = role === "service_role" ? { data: true } : await user.rpc("px_is_allowed");   // service role: checks
  if (ok !== true) return out({ error: "not allowed" }, 403);

  let body: { symbol?: string; exps?: string[] } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const sym = String(body.symbol || "").toUpperCase().replace(/[^A-Z.]/g, "");
  if (!sym) return out({ error: "symbol missing" }, 400);
  try {
    const c = await fetchChain(sym);
    const expirations = [...new Set(c.rows.map((r) => r[0]))].sort();
    const res: Record<string, unknown> = { symbol: sym, spot: c.spot, asof: c.asof, expirations, source: c.source || "CBOE delayed (15 min)" };
    if (Array.isArray(body.exps) && body.exps.length) {
      const want = new Set(body.exps.slice(0, 10).map(String));
      res.rows = c.rows.filter((r) => want.has(r[0]));
    }
    return out(res);
  } catch (e) {
    return out({ error: String((e as Error).message || e) }, 502);
  }
});
