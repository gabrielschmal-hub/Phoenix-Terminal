// Phoenix Terminal — option chain without IBKR (9 Dec 2026)
// One CBOE delayed chain (15-min delayed: bid, ask, IV, open interest, greeks) for the page's
// option builder and the live GEX windows when the IBKR bridge is not running.
// Same source the engine's MME map already uses. Read-only; signed-in allowed people only.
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
type Row = [string, number, string, number | null, number | null, number | null, number, number | null, number | null, number | null];
const cache = new Map<string, { at: number; spot: number; asof: string; rows: Row[] }>();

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
  const v = { at: Date.now(), spot, asof: String(j.timestamp || d.last_trade_time || ""), rows };
  cache.set(sym, v);
  return v;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // only people on allowed_users (checked with their own sign-in, like every terminal view)
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ok } = await user.rpc("px_is_allowed");
  if (ok !== true) return out({ error: "not allowed" }, 403);

  let body: { symbol?: string; exps?: string[] } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const sym = String(body.symbol || "").toUpperCase().replace(/[^A-Z.]/g, "");
  if (!sym) return out({ error: "symbol missing" }, 400);
  try {
    const c = await fetchChain(sym);
    const expirations = [...new Set(c.rows.map((r) => r[0]))].sort();
    const res: Record<string, unknown> = { symbol: sym, spot: c.spot, asof: c.asof, expirations, source: "CBOE delayed (15 min)" };
    if (Array.isArray(body.exps) && body.exps.length) {
      const want = new Set(body.exps.slice(0, 10).map(String));
      res.rows = c.rows.filter((r) => want.has(r[0]));
    }
    return out(res);
  } catch (e) {
    return out({ error: String((e as Error).message || e) }, 502);
  }
});
