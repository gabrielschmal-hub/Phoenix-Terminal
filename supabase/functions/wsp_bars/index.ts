// WSP test: today's 5-minute bars so far for the stocks the hourly check asks for (28 Dec 2026).
//
// trading/wsp_ft.py (check) calls the database function px_wsp_pull(id, tickers). That stores the request in wsp_state ("pull") and calls
// this function, which reads the bars from Yahoo and stores them under "bars" with the same id. The body of the call is ignored and a
// request is answered once, so calling this from outside can do nothing but repeat a finished one. Prices only; nothing here can trade.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SB = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

async function bars(sym: string, host: string) {
  const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=5m&range=1d&includePrePost=false`, { headers: UA });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const x = (await r.json())?.chart?.result?.[0], q = x?.indicators?.quote?.[0], off = Number(x?.meta?.gmtoffset) || 0, px = x?.meta?.regularMarketPrice;
  if (!x?.timestamp?.length || !q || !(px > 0)) throw new Error("no bars");
  const last = x.timestamp[x.timestamp.length - 1], day = new Date((last + off) * 1000).toISOString().slice(0, 10);
  const o = { day, px: r4(px), at: x.meta.regularMarketTime ?? null, m: [] as number[], o: [] as number[], h: [] as number[], l: [] as number[], v: [] as number[] };
  x.timestamp.forEach((t: number, i: number) => {
    const m = Math.floor((((t + off) % 86400) + 86400) % 86400 / 60);
    if (typeof q.close?.[i] !== "number" || m < 570 || m >= 960) return;
    o.m.push(m - m % 5); o.v.push(q.volume?.[i] ?? 0);
    for (const [k, f] of [["o", "open"], ["h", "high"], ["l", "low"]] as const) o[k].push(r4(q[f]?.[i] ?? q.close[i]));
  });
  return o;
}

Deno.serve(async () => {
  const { data } = await SB.from("wsp_state").select("k,v").in("k", ["pull", "bars"]);
  const ask = data?.find((x) => x.k === "pull")?.v, had = data?.find((x) => x.k === "bars")?.v;
  if (!ask?.id || ask.id === had?.id) return json({ skip: "nothing asked" });
  const todo = [...new Set((ask.tickers ?? []).map((t: unknown) => String(t).toUpperCase()).filter((t: string) => /^[A-Z^][A-Z0-9.\-]{0,9}$/.test(t)))].slice(0, 80) as string[];
  const got: Record<string, unknown> = {}, bad: Record<string, string> = {};
  for (const host of ["query1", "query2"]) {                      // whatever the first address refuses is asked once more at the second
    const left = todo.filter((t) => !got[t]); let i = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (i < left.length) { const t = left[i++]; try { got[t] = await bars(t, host); delete bad[t]; } catch (e) { bad[t] = (e as Error).message; } } }));
  }
  const { error } = await SB.from("wsp_state").upsert({ k: "bars", v: { id: ask.id, at: new Date().toISOString(), bars: got, bad }, updated_at: new Date().toISOString() });
  return json({ asked: todo.length, got: Object.keys(got).length, bad, error: error?.message ?? null }, error ? 500 : 200);
});
