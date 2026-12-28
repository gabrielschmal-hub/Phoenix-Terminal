// Phoenix Terminal — headlines and daily bars for any ticker (17 Dec 2026).
// POST {symbol, kind:"news"} -> headlines (below).  POST {symbol, kind:"bars"} -> {asof, chart:{daily, weekly}} in the
// shape of the engine's /charts/<TICKER>.json files (d, o, h, l, c, v arrays), from Yahoo: 1 year of daily bars and
// 5 years of weekly. The page asks for bars only when the engine's chart file is missing or more than two sessions old
// (the daily run refreshes chart files in rotation; AXP's had stopped at 9 Nov).
// POST {symbol, kind:"earn"} -> {rows:[{d, at, when, eps, est}]}: past earnings reports for the chart, newest last (28 Dec 2026). The date and minute
// come from the company's own filings at the SEC (8-K, item 2.02), earnings per share and what was expected from Finnhub (the last four reports).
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

/* Which 8-K was the earnings report? Item 2.02 also covers other results, such as Tesla's delivery numbers two days after the quarter. So each report is
   matched to its quarter: the last one filed at least a week after the quarter ended and no later than the 10-Q or 10-K for it. */
const SEC_UA = { "User-Agent": Deno.env.get("SEC_IDENTITY") || "Phoenix Research gabriel@example.com" };
const plus = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export function pickReports(f: { form: string[]; items: string[]; filingDate: string[]; reportDate: string[]; acceptanceDateTime: string[] }) {
  const k8: { d: string; at: string }[] = [], per: { end: string; filed: string }[] = [];
  f.form.forEach((form, i) => {
    if (form === "8-K" && /(^|,)2\.02(,|$)/.test(f.items[i] || "")) k8.push({ d: f.filingDate[i], at: f.acceptanceDateTime[i] });
    if ((form === "10-Q" || form === "10-K") && f.reportDate[i]) per.push({ end: f.reportDate[i], filed: f.filingDate[i] });
  });
  k8.sort((a, b) => a.at.localeCompare(b.at)); per.sort((a, b) => a.end.localeCompare(b.end)); if (!per.length) return [];
  const out: { d: string; at: string; end: string }[] = [];
  for (const p of per) { const c = k8.filter((x) => x.d >= plus(p.end, 7) && x.d <= plus(p.filed, 1)).pop(); if (c) out.push({ ...c, end: p.end }); }
  const last = per[per.length - 1], next = plus(last.end, 91), c = k8.find((x) => x.d > last.filed && x.d >= plus(next, 5)); if (c) out.push({ ...c, end: next });       // reported, but the 10-Q isn't filed yet
  return out.filter((x, i) => !i || x.at !== out[i - 1].at);
}
const hourNY = (at: string) => { const [h, m] = new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" }).split(":").map(Number), t = h * 60 + m; return t < 570 ? "bmo" : t >= 960 ? "amc" : ""; };
const earnCache = new Map<string, { at: number; v: unknown }>();
async function earn(sym: string, db: ReturnType<typeof createClient>) {
  const hit = earnCache.get(sym); if (hit && Date.now() - hit.at < 12 * 3600e3) return hit.v;
  const tk = sym.replace(".", "-"), { data } = await db.from("sec_cik").select("cik").in("ticker", [tk, sym]).limit(1), cik = data?.[0]?.cik; if (!cik) return { rows: [], note: "no SEC number for " + sym };
  const r = await fetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`, { headers: SEC_UA }); if (!r.ok) return { rows: [], error: "SEC HTTP " + r.status };
  const rows: Record<string, unknown>[] = pickReports((await r.json()).filings.recent).slice(-24).map((x) => ({ d: x.d, at: Date.parse(x.at), when: hourNY(x.at), end: x.end }));
  try { const key = Deno.env.get("FINNHUB_API_KEY"), q = key ? await fetch(`https://finnhub.io/api/v1/stock/earnings?symbol=${encodeURIComponent(sym.replace("-", "."))}&token=${key}`) : null;
    if (q?.ok) for (const e of (await q.json()) as { actual: number | null; estimate: number | null; period: string }[]) { const m = rows.map((x) => ({ x, gap: Math.abs(Date.parse(String(x.end)) - Date.parse(e.period)) / 864e5 })).sort((a, b) => a.gap - b.gap)[0]; if (m && m.gap <= 40) { m.x.eps = e.actual; m.x.est = e.estimate; } }
  } catch { /* the dates matter more than the estimate */ }
  const v = { asof: new Date().toISOString(), ticker: sym, rows, source: "SEC filings; EPS from Finnhub" }; if (rows.length) earnCache.set(sym, { at: Date.now(), v }); return v;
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
  if (body.kind === "earn") try { return out(await earn(sym, createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }))); } catch (e) { return out({ rows: [], error: String((e as Error).message) }); }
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
