
// Phoenix fast lane — quotes
// Every 5 minutes: pull the active watch list from Finnhub, upsert prices_live,
// stamp a heartbeat. Hours (6 Dec 2026, 23/5 trading): the US regular session
// as before, PLUS 06:00-23:00 Italy time Mon-Fri for MME-X (arm X). Each
// intraday row now carries quote_ts, the quote's own time, so a stale overnight
// quote is recognisable as stale. The v1.5.0 engine reads regular-session rows only.
//
// Order of gates, cheapest first:
//   1. freeze switch        (system_state.mode)
//   2. market hours, DST-proof (clock read in America/New_York, not UTC math)
//   3. debounce             (heartbeat < 3 min ago -> skip; damps double-fires
//                            and quota-drain abuse)
// Body {"force": true} bypasses gates 2 and 3 for smoke tests. Never gate 1.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SB = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function etNow(): { dow: number; minutes: number; stamp: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dows = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dow = dows.indexOf(get("weekday"));
  const minutes = parseInt(get("hour"), 10) * 60 + parseInt(get("minute"), 10);
  return { dow, minutes, stamp: `${get("weekday")} ${get("hour")}:${get("minute")} ET` };
}

function romeNow(): { dow: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome",
    weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dows = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return { dow: dows.indexOf(get("weekday")),
           minutes: (parseInt(get("hour"), 10) % 24) * 60 + parseInt(get("minute"), 10) };
}

function marketOpen(): { open: boolean; stamp: string } {
  const { dow, minutes, stamp } = etNow();
  const rth = dow >= 1 && dow <= 5 && minutes >= 9 * 60 + 30 && minutes < 16 * 60;
  // MME-X window: 06:00-23:00 Europe/Rome, Monday to Friday (23/5 US trading from 6 Dec 2026)
  const r = romeNow();
  const xwin = r.dow >= 1 && r.dow <= 5 && r.minutes >= 6 * 60 && r.minutes < 23 * 60;
  return { open: rth || xwin, stamp };
}

// Second lane (17 Nov 2026): the Sector Top 5 names added to the MME map live in bucket "sector5" and are
// fetched by their own call at minute 4 of each 5 (pg_cron body {"bucket":"sector5"}), after the main lane
// (~100s from minute 0) and the screener lane (~60s from minute 2). One list of ~110 names would not fit
// Finnhub's 60 calls/min inside the free plan's 150s function window.
// That call goes to a COPY of this file deployed as "quotes_s5", never to "quotes" itself: a worker lives
// 150s from boot and serves every request to its function in that time, so a sector call at minute 4 kept
// its worker alive into minute 5 and the main lane was killed mid-run (17 Nov, 15:30 and 15:35 ET).
const LANES: Record<string, string> = { sector5: "fast_sector5" };
let LANE = "fast";

async function beat(ok: boolean, note: string) {
  await SB.from("heartbeats").upsert({
    lane: LANE, ts: new Date().toISOString(), ok, note,
  });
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

Deno.serve(async (req: Request) => {
  const out = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status, headers: { "Content-Type": "application/json" },
    });

  let force = false, bucket = "";
  try {
    const b = await req.json();
    force = b?.force === true;
    bucket = typeof b?.bucket === "string" && LANES[b.bucket] ? b.bucket : "";
  } catch { /* empty body */ }
  LANE = bucket ? LANES[bucket] : "fast";

  // gate 1 — freeze. force does NOT bypass this one.
  const { data: st } = await SB.from("system_state")
    .select("mode,reason").eq("id", 1).maybeSingle();
  if (st?.mode === "frozen") {
    return out({ skip: "frozen", reason: st.reason ?? null });
  }

  // gate 2 — market hours
  const { open, stamp } = marketOpen();
  if (!open && !force) {
    return out({ skip: "market closed", et: stamp });
  }

  // gate 3 — debounce
  if (!force) {
    const { data: hb } = await SB.from("heartbeats")
      .select("ts").eq("lane", LANE).maybeSingle();
    if (hb && Date.now() - new Date(hb.ts).getTime() < 3 * 60 * 1000) {
      return out({ skip: "debounce", last: hb.ts });
    }
  }

  const key = Deno.env.get("FINNHUB_API_KEY");
  if (!key) {
    await beat(false, "FINNHUB_API_KEY not set");
    return out({ error: "FINNHUB_API_KEY not set" }, 500);
  }

  let wq = SB.from("watch_tickers")
    .select("ticker,bucket,ysym,px_scale").eq("active", true);
  // screener and sector5 have their own staggered lanes
  wq = bucket ? wq.eq("bucket", bucket) : wq.neq("bucket", "screener").neq("bucket", "sector5");
  const { data: watch, error: werr } = await wq;
  if (werr || !watch?.length) {
    await beat(false, `watch list: ${werr?.message ?? "empty"}`);
    return out({ error: "watch list unavailable" }, 500);
  }

  const rows: Record<string, unknown>[] = [];
  const failed: string[] = [];

  // priority order: tape buckets first, so positions and macro are the
  // freshest rows even if a later batch fails or the clock runs out.
  const PRIO: Record<string, number> = {
    macro_index: 0, position: 1, macro: 2, index_proxy: 3, watch: 4,
    sector: 5, sp50: 6 };
  const sorted = [...watch]
    .sort((a, b) => (PRIO[a.bucket] ?? 9) - (PRIO[b.bucket] ?? 9));
  const yahooSyms = sorted.filter((w) => w.bucket === "macro_index");
  // European listings (CSPX.L ...) answer HTTP 403 on Finnhub's free plan; universe_px prices them from Yahoo (22 Dec 2026)
  const tickers = sorted.filter((w) => w.bucket !== "macro_index")
    .map((w) => w.ticker).filter((t) => !/\.(L|DE|MI|PA|AS|SW|BR|MC)$/.test(t));

  // ---- Yahoo branch: REAL index levels (SPX, BTC, DXY, VIX...) ----
  // Same source the daily engine trusts; unofficial endpoint, so every
  // failure lands in `failed` and shows as staleness — never silent.
  const yChart = async (sym: string, range: string) => {
    const r = await fetch(
      "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + "?interval=1d&range=" + range,
      { headers: { "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json())?.chart?.result?.[0];
  };
  for (const w of yahooSyms) {
    try {
      const x = await yChart(w.ysym, "5d"), meta = x?.meta, px = meta?.regularMarketPrice;
      // Previous close = the last daily close before today's session (not chartPreviousClose of a longer window: 17 Nov 2026)
      const off = Number(meta?.gmtoffset) || 0;
      const today = meta?.regularMarketTime ? new Date((meta.regularMarketTime + off) * 1000).toISOString().slice(0, 10) : null;
      const bar = today ? barBefore(x?.timestamp ?? [], x?.indicators?.quote?.[0]?.close ?? [], off, today) : { c: null, sure: false };
      let pc: number | null = bar.c;
      if (!bar.sure) try {
        const one = await yChart(w.ysym, "1d"), v = one?.meta?.previousClose ?? one?.meta?.chartPreviousClose;
        if (one?.timestamp?.length && typeof v === "number" && v > 0) pc = v;
      } catch { /* keep the bar's */ }
      if (typeof px !== "number") throw new Error("no price in chart meta");
      const sc = Number(w.px_scale) || 1;
      rows.push({
        ticker: w.ticker,
        last: px * sc,
        ...(pc == null ? {} : { prev_close: pc * sc }),
        source: "yahoo",
        quote_ts: meta?.regularMarketTime
          ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
      });
    } catch (e) {
      failed.push(`${w.ticker}: ${(e as Error).message}`);
    }
    await new Promise((res) => setTimeout(res, 250));
  }

  // 24 Dec 2026: the indexes are written now, not after the ~80 s of stock quotes: by then the every-minute lane
  // (universe_px) has newer ones, which this run would overwrite.
  const save = async (list: Record<string, unknown>[]) => {      // one write per set of columns: rows without prev_close keep the stored one
    let e: { message: string } | null = null;
    for (const part of [list.filter((r) => "prev_close" in r), list.filter((r) => !("prev_close" in r))])
      if (part.length) e = (await SB.from("prices_live").upsert(part)).error ?? e;
    return e;
  };
  const nIdx = rows.length, ierr = await save(rows);

  // pacing: 70 tickers vs Finnhub's 60 calls/min. Batches of 8 every 9s
  // ≈ 53/min sustained — under the limit with margin. ~80s wall for the
  // full list, inside the Edge Function window.
  for (let i = 0; i < tickers.length; i += 8) {
    const batch = tickers.slice(i, i + 8);
    const settled = await Promise.allSettled(batch.map(async (tk) => {
      // Finnhub wants dots in share classes (BRK.B); our data may carry dashes.
      const sym = tk.replace(/-/g, ".");
      const r = await fetch(
        `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${key}`,
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const q = await r.json();
      // Finnhub quote: c=last, pc=prev close, t=unix ts. c===0 means unknown symbol.
      if (!q || typeof q.c !== "number" || q.c === 0) throw new Error("empty quote");
      return {
        ticker: tk,
        last: q.c,
        prev_close: q.pc ?? null,
        source: "finnhub",
        quote_ts: q.t ? new Date(q.t * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
      };
    }));
    settled.forEach((s, j) => {
      if (s.status === "fulfilled") rows.push(s.value);
      else failed.push(`${batch[j]}: ${s.reason?.message ?? s.reason}`);
    });
    if (i + 8 < tickers.length) await new Promise((r) => setTimeout(r, 9000));
  }

  if (rows.length) {
    const uerr = (await save(rows.slice(nIdx))) ?? ierr;
    if (uerr) {
      await beat(false, `upsert: ${uerr.message}`);
      return out({ error: uerr.message, fetched: rows.length }, 500);
    }
    // intraday trail: one point per ticker per run, pruned to 7 days (3 until 15 Nov 2026).
    // This is what the tape sparklines draw, and what the MME forward test settles fills and stops from:
    // a review after a holiday Monday must still find Friday's session.
    const hist = rows.map((r) => ({
      ticker: r.ticker, ts: r.updated_at, last: r.last, quote_ts: r.quote_ts ?? null }));
    const { error: herr } = await SB.from("prices_intraday").insert(hist);
    if (herr) console.error("intraday insert:", herr.message);
    // rows older than 7 days: deleted once a night by pg_cron (phoenix-prune-intraday). Until 25 Dec 2026 every run
    // deleted them as well, which read the whole table each time and was the heaviest thing the database did.
  }

  const note = `${rows.length}/${tickers.length} ok` +
    (failed.length ? ` · failed: ${failed.slice(0, 5).join(", ")}` : "");
  await beat(failed.length === 0, note);
  return out({ ok: rows.length, failed, et: stamp, forced: force });
});
