// Build step for the website (Vercel): publishes read-only data files next to the page.
//   web/macro/macro_series.json   Phoenix's daily macro series (copied)
//   web/macro/earnings.json       next earnings date and hour per ticker, from earnings_state.json
//   web/news/<TICKER>.json        Phoenix's recent headlines per ticker, from news.json
//   web/macro/fred.json           Fed funds target, unemployment, payrolls, 10Y yield, S&P 500, Dow, Nasdaq 100, WTI, HY spread from FRED's public CSV (no key)
// Every step is optional: a missing input or a failed download never breaks the build.
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, ".."), OUT = path.join(ROOT, "web"), SRC = path.join(ROOT, "outputs");
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(SRC, f), "utf8")); } catch (e) { console.log("skip", f, e.message); return null; } };
const write = (rel, obj) => { const p = path.join(OUT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj)); };
const okTk = t => /^[A-Z0-9.\-]{1,12}$/.test(t);

function macro() { const m = read("macro_series.json"); if (m) write("macro/macro_series.json", m); }

function earnings() {
  const e = read("earnings_state.json"); if (!e) return;
  const nd = {}, nh = {};
  for (const [t, d] of Object.entries(e.next_dates || {})) if (okTk(t) && /^\d{4}-\d{2}-\d{2}$/.test(d)) { nd[t] = d; if (e.next_hour && e.next_hour[t]) nh[t] = e.next_hour[t]; }
  write("macro/earnings.json", { asof: e.calendar_asof || null, next_dates: nd, next_hour: nh });
}

function news() {
  const n = read("news.json"); if (!n) return; let k = 0;
  const clean = a => (a || []).filter(x => x && x.h && /^https:\/\//.test(x.url || "")).slice(0, 12).map(x => ({ h: x.h, src: x.src || "", url: x.url, t: x.t || "", tags: x.tags || [] }));
  for (const [t, items] of Object.entries(n.names || {})) { if (!okTk(t)) continue; write(`news/${t}.json`, { asof: n.asof, ticker: t, items: clean(items) }); k++; }
  write("news/_market.json", { asof: n.asof, items: clean(n.market) });
  console.log("news files", k);
}

// FRED's public graph CSV: no API key. Header is "observation_date,ID" (older: "DATE,ID"); missing values are "." or empty.
function parseFred(csv) { const rows = []; for (const line of String(csv).trim().split(/\r?\n/).slice(1)) { const [d, v] = line.split(","); const x = parseFloat(v); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && isFinite(x)) rows.push([d, x]); } return rows; }
async function fred() {
  const ids = ["DFEDTARU", "DFEDTARL", "UNRATE", "PAYEMS", "DGS10", "SP500", "DJIA", "NASDAQ100", "DCOILWTICO", "BAMLH0A0HYM2"], start = new Date(Date.now() - 800 * 864e5).toISOString().slice(0, 10), out = {};
  for (const id of ids) {
    try {
      const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = parseFred(await r.text()); if (rows.length) out[id] = rows;
    } catch (e) { console.log("fred", id, e.message); }
  }
  if (Object.keys(out).length) write("macro/fred.json", { asof: new Date().toISOString(), source: "FRED, Federal Reserve Bank of St. Louis", series: out });
}

module.exports = { parseFred };
// v48: version.txt = hash of the page's own code (not the commit), so an open tab can offer "Reload" when the code changes
function version() { const h = require("crypto").createHash("sha1"); for (const f of ["index.html", "px-core.js", "chart.js", "bars.js", "earn.js", "px-standalone.js"]) { try { h.update(require("fs").readFileSync(require("path").join(__dirname, "..", "web", f))); } catch (e) {} }
  require("fs").writeFileSync(require("path").join(__dirname, "..", "web", "version.txt"), h.digest("hex").slice(0, 12) + "\n"); console.log("version.txt written"); }
if (require.main === module) (async () => { for (const f of [macro, earnings, news, version]) { try { f(); } catch (e) { console.log(f.name, e.message); } } try { await fred(); } catch (e) { console.log("fred", e.message); } })();
