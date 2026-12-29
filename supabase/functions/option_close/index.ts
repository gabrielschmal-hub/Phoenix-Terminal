// Phoenix Terminal — option chains read at the US close (28 Dec 2026)
//
// Why: CBOE has stopped rebuilding the option files of about 95 of our ~160 names, so Phoenix reads those from Yahoo. The
// morning run does that at about 00:50 New York time, and on trading days Yahoo has by then blanked the bid and ask of nearly
// every contract (2-6% quoted at 06:00 Italy, 98% during the session and after the close). Condor v1, the options screen and
// the marks then had no prices for those names. This function reads the chains after the close, while the closing quotes are
// still there, and keeps them in option_close; phoenix.py uses them the next morning.
//
// Called by pg_cron (px_option_close_tick) every 2 minutes from 16:20 New York time until every name is in. Each call claims
// a few names (px_option_claim), so two calls never read the same one. Service role only. Read-only towards Yahoo: a few
// requests a second at most, and it stops for this call at the first refusal.
//
// POST {}                                  -> next names of the queue
// POST {symbols:["JPM"], save:false}       -> read these now and return a summary, store nothing (checks)
//
// rows are in Phoenix's own shape: [expiry, "C"|"P", strike, open interest, iv, gamma, bid, ask], open interest > 0,
// strikes within 35% of the price, expiries up to 180 days.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { chainRows, nearQuoted, type Exp } from "./rows.ts";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BUDGET = 95_000, GAP = 300, PER_CALL = 9, MAX_DTE = 180, MAX_EXP = 20;
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Refused extends Error {}

let auth: { cookie: string; crumb: string; at: number } | null = null, last = 0;
async function yAuth() {
  if (auth && Date.now() - auth.at < 30 * 60e3) return auth;
  const r = await fetch("https://fc.yahoo.com/", { headers: UA, redirect: "manual" });
  const cookie = (r.headers.get("set-cookie") || "").split(/,(?=[^ ;]+=)/).map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
  await r.body?.cancel();
  const c = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", { headers: { ...UA, Cookie: cookie } });
  const crumb = (await c.text()).trim();
  if (!c.ok || !crumb || crumb.length > 40) throw new Refused("Yahoo crumb HTTP " + c.status);
  return auth = { cookie, crumb, at: Date.now() };
}
async function yOptions(sym: string, date?: number) {
  for (let a = 0; ; a++) {
    const w = GAP - (Date.now() - last); if (w > 0) await sleep(w); last = Date.now();
    const k = await yAuth();
    const r = await fetch(`https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(sym.replace(".", "-"))}?crumb=${encodeURIComponent(k.crumb)}${date ? "&date=" + date : ""}`,
      { headers: { ...UA, Cookie: k.cookie }, signal: AbortSignal.timeout(20_000) }).catch((e) => e as Error);
    if (r instanceof Response && r.ok) {
      const x = (await r.json())?.optionChain?.result?.[0];
      if (!x) throw new Error("no option chain");
      return x;
    }
    const code = r instanceof Response ? r.status : 0;
    if (r instanceof Response) await r.body?.cancel();
    if (code === 401) auth = null;
    if (code === 429 || code === 999 || code === 403) throw new Refused("Yahoo HTTP " + code);
    if (a >= 2) throw new Error(code ? "Yahoo HTTP " + code : "Yahoo did not answer");
    await sleep(1500 * (a + 1));
  }
}

async function read(sym: string) {
  const first = await yOptions(sym);
  const spot = +(first.quote?.regularMarketPrice ?? 0), ts = +(first.quote?.regularMarketTime ?? 0);
  if (!(spot > 0) || !(ts > 0)) throw new Error("no price or no price time");
  const now = Date.now() / 1000;
  const dates: number[] = (first.expirationDates || []).filter((d: number) => d + 86400 > now && d - now < MAX_DTE * 86400).slice(0, MAX_EXP);
  const exps: Exp[] = [], lost: string[] = [];
  for (const d of dates) {
    try {
      const x = d === first.options?.[0]?.expirationDate ? first : await yOptions(sym, d);
      if (x.options?.[0]) exps.push(x.options[0]); else lost.push(new Date(d * 1000).toISOString().slice(0, 10));
    } catch (e) { if (e instanceof Refused) throw e; lost.push(new Date(d * 1000).toISOString().slice(0, 10)); }
  }
  const rows = chainRows(exps, spot, ts);
  if (!rows.length) throw new Error("empty chain");
  return { spot, ts, rows, lost, exps: exps.length, near: nearQuoted(rows, spot, ts) };
}

const nyDay = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

Deno.serve(async (req) => {
  let role = "";
  try { const p = (req.headers.get("Authorization") || "").replace(/^Bearer /, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); role = JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role || ""; } catch { /* no JWT */ }
  if (role !== "service_role") return json({ error: "not allowed" }, 403);
  let b: { symbols?: string[]; save?: boolean } = {};
  try { b = await req.json(); } catch { /* empty body */ }
  const t0 = Date.now();

  if (Array.isArray(b.symbols) && b.save === false) {
    const out: unknown[] = [];
    for (const s of b.symbols.slice(0, 12)) {
      try { const c = await read(s); out.push({ s, spot: c.spot, day: nyDay(c.ts), n: c.rows.length, quoted: c.rows.filter((r) => r[6] > 0 && r[7] > 0).length, near: c.near, exps: c.exps, lost: c.lost }); }
      catch (e) { out.push({ s, error: String((e as Error).message || e) }); if (e instanceof Refused) break; }
    }
    return json({ ok: true, seconds: (Date.now() - t0) / 1000, out });
  }

  const { data: claim, error } = await SB.rpc("px_option_claim", { p_n: PER_CALL });
  if (error) return json({ error: error.message }, 500);
  let good = 0, bad = 0, refused = "", unsaved = "";
  // a write the database turns down is said out loud: on 28 Dec every read succeeded and nothing was saved, and the heartbeat still said ok
  const save = async (d: string, ticker: string, v: Record<string, unknown>) => {
    const { error } = await SB.from("option_close").update(v).eq("d", d).eq("ticker", ticker);
    if (error) unsaved = ("not saved: " + error.message).slice(0, 160);
    return !error;
  };
  for (const { d, ticker } of (claim || []) as { d: string; ticker: string }[]) {
    if (refused || unsaved || Date.now() - t0 > BUDGET) { await save(d, ticker, { status: "todo", tries: 0, claimed_at: null }); continue; }
    try {
      const c = await read(ticker);
      // a price of another session is not this session's close; an expiry that would not load, or few quotes near the price,
      // is worth another try later (px_option_claim gives a name three tries)
      const day = nyDay(c.ts), why = day !== d ? `price is of ${day}` : c.lost.length ? `not loaded: ${c.lost.join(", ")}` : c.near < 0.85 ? `only ${Math.round(c.near * 100)}% quoted near the price` : "";
      const kept = await save(d, ticker, { status: why ? "partial" : "ok", note: why || null, source: "yahoo", spot: c.spot, asof: new Date(c.ts * 1000).toISOString(),
        n: c.rows.length, quoted: c.rows.filter((r) => r[6] > 0 && r[7] > 0).length, near: c.near, exps: c.exps, rows: c.rows, at: new Date().toISOString() });
      if (why || !kept) bad++; else good++;
    } catch (e) {
      const m = String((e as Error).message || e).slice(0, 200);
      if (e instanceof Refused) { refused = m; await save(d, ticker, { status: "todo", tries: 0, claimed_at: null, note: m }); }
      else { bad++; await save(d, ticker, { status: "failed", note: m, at: new Date().toISOString() }); }
    }
  }
  const { data: sum } = await SB.rpc("px_option_close_summary");
  const s = (sum || {}) as Record<string, unknown>;
  await SB.from("heartbeats").upsert({ lane: "option_close", ts: new Date().toISOString(), ok: !refused && !unsaved,
    note: `${s.d}: ${s.ok} of ${s.names} names read at the close · ${s.partial} partial · ${s.failed} failed · ${s.left} to go${refused ? " · " + refused : ""}${unsaved ? " · " + unsaved : ""}`.slice(0, 300) });
  return json({ done: !refused && !unsaved, unsaved: unsaved || undefined, claimed: (claim || []).length, good, bad, refused: refused || undefined, seconds: (Date.now() - t0) / 1000, ...s });
});
