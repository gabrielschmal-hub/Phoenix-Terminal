// Phoenix Terminal — headlines and daily bars for any ticker (17 Dec 2026).
// POST {symbol, kind:"news"} -> headlines (below).  POST {symbol, kind:"bars"} -> {asof, chart:{daily, weekly}} in the
// shape of the engine's /charts/<TICKER>.json files (d, o, h, l, c, v arrays), from Yahoo: 1 year of daily bars and
// 5 years of weekly. The page asks for bars only when the engine's chart file is missing or more than two sessions old
// (the daily run refreshes chart files in rotation; AXP's had stopped at 9 Nov).
// Phoenix's news.json only covers the names its engine follows, so a stock page for anything else (AXP, DELL, ALAB...)
// had no headlines. This asks Finnhub's company-news endpoint (same key as the 5-minute quote lane) for the last
// 3 days and returns them in the shape of the web/news/<TICKER>.json files: {asof, ticker, items:[{h, src, url, t, tags}]}.
// Read-only; signed-in allowed people only (same check as the chain function). Answers are cached 15 minutes per ticker.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const cache = new Map<string, { at: number; v: unknown }>();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const barCache = new Map<string, { at: number; v: unknown }>();
async function series(sym: string, range: string, interval: string) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}`, { headers: UA });
  if (!r.ok) throw new Error("Yahoo HTTP " + r.status);
  const x = (await r.json())?.chart?.result?.[0]; if (!x) throw new Error("Yahoo: no data");
  const off = Number(x.meta?.gmtoffset) || 0, q = x.indicators?.quote?.[0] ?? {}, k = x.meta?.currency === "GBp" ? 0.01 : 1;
  const o: Record<string, unknown[]> = { d: [], o: [], h: [], l: [], c: [], v: [] };
  (x.timestamp ?? []).forEach((t: number, i: number) => {
    if (typeof q.close?.[i] !== "number") return;
    o.d.push(new Date((t + off) * 1000).toISOString().slice(0, 10));
    for (const f of ["open", "high", "low", "close"]) o[f[0]].push(typeof q[f]?.[i] === "number" ? +(q[f][i] * k).toFixed(4) : +(q.close[i] * k).toFixed(4));
    o.v.push(q.volume?.[i] ?? 0);
  });
  return o;
}
async function bars(sym: string) {
  const hit = barCache.get(sym); if (hit && Date.now() - hit.at < 30 * 60e3) return hit.v;
  try {
    const [daily, weekly] = await Promise.all([series(sym, "1y", "1d"), series(sym, "5y", "1wk")]);
    const v = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC", ticker: sym, source: "Yahoo daily", chart: { daily, weekly } };
    barCache.set(sym, { at: Date.now(), v }); return v;
  } catch (e) { return { error: String((e as Error).message) }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  // the terminal's own scheduler (service role) may call it too, for checks; everyone else must be on allowed_users
  // (the platform has already verified the token's signature: verify_jwt is on)
  let role = ""; try { const p = auth.replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* not a JWT */ }
  const svc = role === "service_role";
  const { data: ok } = svc ? { data: true } : await user.rpc("px_is_allowed");
  if (ok !== true) return out({ error: "not allowed" }, 403);

  let body: { symbol?: string; kind?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const sym = String(body.symbol || "").toUpperCase().replace(/[^A-Z.\-]/g, "").slice(0, 12);
  if (!sym) return out({ error: "symbol missing" }, 400);
  if (body.kind === "bars") return out(await bars(sym));
  const hit = cache.get(sym); if (hit && Date.now() - hit.at < 15 * 60e3) return out(hit.v);

  const key = Deno.env.get("FINNHUB_API_KEY"); if (!key) return out({ error: "news source not configured" }, 500);
  const to = new Date(), from = new Date(Date.now() - 3 * 864e5);
  const r = await fetch(`https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(sym.replace("-", "."))}&from=${ymd(from)}&to=${ymd(to)}&token=${key}`);
  if (!r.ok) return out({ error: "news source HTTP " + r.status }, 502);
  const a = (await r.json()) as any[];
  const seen = new Set<string>();
  const items = (Array.isArray(a) ? a : [])
    .filter((x) => x && x.headline && /^https:\/\//.test(x.url || "") && !seen.has(x.headline) && seen.add(x.headline))
    .sort((x, y) => (y.datetime || 0) - (x.datetime || 0)).slice(0, 12)
    .map((x) => ({ h: String(x.headline).slice(0, 220), src: x.source || "", url: x.url, t: x.datetime ? new Date(x.datetime * 1000).toISOString() : "", tags: [] }));
  const v = { asof: new Date().toISOString(), ticker: sym, items, source: "Finnhub company news" };
  cache.set(sym, { at: Date.now(), v });
  return out(v);
});
