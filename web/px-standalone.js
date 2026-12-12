/* Phoenix Terminal — standalone mode (the Vercel site).
   Inside claude.ai the terminal reaches Phoenix and IBKR through connectors. On its own site it needs:
     - a sign-in (Supabase Auth, the same allowed_users list Phoenix uses)
     - Phoenix's data through terminal_view() in the database (read-only, signed-in people only)
     - IBKR through the Phoenix Bridge: the terminal writes a request, the bridge next to IBKR's Gateway answers
     - saved model portfolios in terminal_kv (each person sees only their own)
   It does this by giving the page the same window.claude.use("mcp" | "db" | "user") the terminal already uses.
   Orders: nothing here sends an order. */
(function () {
  "use strict";
  const C = window.PX_CONFIG; if (!C || !C.supaUrl || !C.supaKey) return;   // not the Vercel site: do nothing
  const URL0 = C.supaUrl.replace(/\/$/, ""), KEY = C.supaKey, SKEY = "pxt_session";
  const IB_SERVER = "Interactive Brokers (IBKR)";
  const READ_TOOLS = ["search_contracts","get_price_snapshot","get_option_parameters","get_option_data","get_price_history",
                      "get_account_positions","get_account_orders","get_account_trades","get_account_summary"];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

  /* ---------------- session ---------------- */
  let sess = null; try { sess = JSON.parse(localStorage.getItem(SKEY) || "null"); } catch (e) {}
  const save = s => { sess = s; try { s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY); } catch (e) {} };
  const store = j => { if (!j || !j.access_token) return null;
    const s = { access_token: j.access_token, refresh_token: j.refresh_token || (sess && sess.refresh_token) || null,
      expires_at: j.expires_at || (Math.floor(Date.now() / 1000) + (+j.expires_in || 3600)), email: ((j.user && j.user.email) || (sess && sess.email) || "").toLowerCase() };
    save(s); return s; };
  async function auth(path, body) {
    const r = await fetch(URL0 + "/auth/v1/" + path, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t || "{}"); } catch (e) {}
    if (!r.ok) throw new Error(j.msg || j.error_description || j.message || ("HTTP " + r.status)); return j; }
  let refreshing = null;
  async function token() {
    if (!sess) return null;
    if (sess.expires_at - 60 > Date.now() / 1000) return sess.access_token;
    if (!sess.refresh_token) { save(null); return null; }
    if (!refreshing) refreshing = auth("token?grant_type=refresh_token", { refresh_token: sess.refresh_token })
      .then(store).catch(e => { if (/invalid|revoked|not found|expired/i.test(e.message)) save(null); return null; })
      .finally(() => { refreshing = null; });
    const s = await refreshing; return s && s.access_token; }
  async function rpc(fn, args) {
    const t = await token(); if (!t) throw { code: "signed_out", message: "Signed out: sign in again" };
    const r = await fetch(URL0 + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok) throw { code: r.status === 401 || r.status === 403 ? "denied" : "tool_error", message: (j && (j.message || j.hint)) || ("HTTP " + r.status) };
    return j; }
  async function fn(name, body) {
    const t = await token(); if (!t) throw { code: "signed_out", message: "Signed out: sign in again" };
    const r = await fetch(URL0 + "/functions/v1/" + name, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok) throw { code: "tool_error", message: (j && j.error) || ("HTTP " + r.status) };
    return j; }
  async function rest(path, opt) {
    const t = await token(); const r = await fetch(URL0 + "/rest/v1/" + path, Object.assign({}, opt, { headers: Object.assign({ apikey: KEY, Authorization: "Bearer " + (t || KEY), "Content-Type": "application/json" }, (opt && opt.headers) || {}) }));
    if (!r.ok) throw { code: "tool_error", message: "HTTP " + r.status }; const txt = await r.text(); return txt ? JSON.parse(txt) : null; }

  /* ---------------- sign-in screen ---------------- */
  let signedIn; const ready = new Promise(res => { signedIn = res; });
  /* v35 · signed-out page: cinematic photography + the product, SaaS style. Sign-in lives in a sheet.
     PHOTOS ARE PLACEHOLDERS (Gabriel's Pinterest references): replace web/landing/*.jpg with licensed images before going public. */
  function pxWhen(d) { d = d || new Date(); const h = d.getHours() + d.getMinutes() / 60, m = d.getMonth();
    const sr = [7.9, 7.3, 6.5, 6.6, 5.9, 5.6, 5.8, 6.3, 7, 7.6, 7.3, 7.8][m], ss = [17.1, 17.8, 18.5, 20.1, 20.7, 21.2, 21.1, 20.4, 19.4, 18.4, 16.9, 16.7][m];
    return h < sr - 0.8 || h >= ss + 1.6 ? "night" : h < sr + 0.9 ? "dawn" : h < ss - 1.1 ? "day" : h < ss + 0.3 ? "golden" : "dusk"; }
  // A product mock-up of the terminal's chart, drawn from invented data: candles, moving averages, dealer levels and a GEX panel.
  /* v36 · sneak peek: a mock terminal window (Mission Control, Stocks, Options) drawn from invented data, animated when it comes into view */
  function pxMockChart() {
    let s = 11; const r = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const N = 96, bars = []; let p = 182;
    for (let i = 0; i < N; i++) { const drift = i < 30 ? 0.18 : i < 52 ? -0.25 : i < 80 ? 0.42 : 0.05; const o = p, c = o + drift + (r() - 0.5) * 3.2, h = Math.max(o, c) + r() * 1.6, l = Math.min(o, c) - r() * 1.6; bars.push({ o, c, h, l, v: 0.3 + r() * 0.7 }); p = c; }
    const W = 1120, H = 520, X0 = 14, X1 = 806, Y0 = 92, Y1 = 446, lo = Math.min(...bars.map(b => b.l)) - 4, hi = Math.max(...bars.map(b => b.h)) + 6;
    const y = v => Y1 - (v - lo) / (hi - lo) * (Y1 - Y0), bw = (X1 - X0) / N;
    const ma = n => bars.map((b, i) => i < n - 1 ? null : bars.slice(i - n + 1, i + 1).reduce((a, x) => a + x.c, 0) / n);
    const line = (arr, col, w) => `<path class="pk-ma" pathLength="1" d="${arr.map((v, i) => v == null ? "" : `${arr[i - 1] == null ? "M" : "L"}${(X0 + bw * (i + .5)).toFixed(1)},${y(v).toFixed(1)}`).join("")}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
    const last = bars[N - 1].c, R = Math.round(last + 7), S = Math.round(last - 3), F = Math.round(last - 13);
    let g = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,'SF Pro Text',Inter,system-ui,sans-serif"><rect width="${W}" height="${H}" fill="#1C1C1E"/>`;
    const pill = (x, w, t, on) => `<rect x="${x}" y="10" width="${w}" height="26" rx="13" fill="${on ? "#3A3A3C" : "#2C2C2E"}"/><text x="${x + w / 2}" y="27.5" font-size="12" fill="#F5F5F7" text-anchor="middle">${t}</text>`;
    g += pill(14, 36, "5m") + pill(54, 40, "15m") + pill(98, 32, "1h") + pill(134, 34, "1D", 1) + pill(172, 36, "1W") + pill(216, 66, "Draw ▾") + pill(288, 88, "Indicators ▾") + pill(382, 84, "GEX · auto");
    g += `<text x="20" y="64" font-size="12" fill="#30D158">SAMPLE  1D   O ${bars[N - 1].o.toFixed(2)}  H ${bars[N - 1].h.toFixed(2)}  L ${bars[N - 1].l.toFixed(2)}  C ${last.toFixed(2)}  +0.84%</text>`;
    for (let k = 0; k < 5; k++) { const v = lo + (hi - lo) * k / 4, yy = y(v); g += `<line x1="${X0}" x2="${X1}" y1="${yy}" y2="${yy}" stroke="#2C2C2E"/><text x="${X1 + 64}" y="${yy + 4}" font-size="11" fill="#8E8E93" text-anchor="end">${v.toFixed(2)}</text>`; }
    bars.forEach((b, i) => { const x = X0 + bw * (i + .5), up = b.c >= b.o, col = up ? "#30D158" : "#FF453A";
      g += `<g class="pk-cd" style="--i:${i}"><line x1="${x}" x2="${x}" y1="${y(b.h)}" y2="${y(b.l)}" stroke="${col}" stroke-width="1"/><rect x="${x - bw * .32}" y="${y(Math.max(b.o, b.c))}" width="${bw * .64}" height="${Math.max(1, Math.abs(y(b.o) - y(b.c)))}" fill="${col}"/></g>`;
      g += `<rect class="pk-vo" style="--i:${i}" x="${x - bw * .32}" y="${Y1 + 44 - b.v * 30}" width="${bw * .64}" height="${b.v * 30}" fill="${col}" opacity=".35"/>`; });
    g += line(ma(20), "#64A6FF", 1.4) + line(ma(50), "#0A84FF", 1.8);
    const lvl = (v, col, dash, lab) => `<g class="pk-lv"><line x1="${X0}" x2="${X1}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-width="1.6"${dash ? ' stroke-dasharray="7 5"' : ""}/><text x="${X0 + 6}" y="${y(v) - 6}" font-size="12" fill="${col}">${lab} ${v.toFixed(2)}</text><rect x="${X1 + 4}" y="${y(v) - 10}" width="60" height="20" rx="3" fill="${col}"/><text x="${X1 + 34}" y="${y(v) + 4.5}" font-size="11.5" fill="#fff" text-anchor="middle">${v.toFixed(2)}</text></g>`;
    g += lvl(R, "#FF453A", 0, "Resistance") + lvl(S, "#30D158", 0, "Support") + lvl(F, "#0A84FF", 1, "Flip");
    g += `<g class="pk-lv"><rect x="${X1 + 4}" y="${y(last) - 10}" width="60" height="20" rx="3" fill="#F5F5F7"/><text x="${X1 + 34}" y="${y(last) + 4.5}" font-size="11.5" fill="#000" text-anchor="middle">${last.toFixed(2)}</text></g>`;
    const PX = 892, mid = 1004; g += `<line x1="${PX - 8}" x2="${PX - 8}" y1="44" y2="${H - 16}" stroke="#2C2C2E"/><text x="${PX}" y="62" font-size="12" font-weight="600" fill="#F5F5F7">GEX  puts | calls</text><text x="${PX}" y="78" font-size="10.5" fill="#8E8E93">all expiries</text><line x1="${mid}" x2="${mid}" y1="90" y2="${H - 20}" stroke="#3A3A3C"/>`;
    let gi = 0; for (let v = Math.ceil(lo / 2.5) * 2.5; v < hi; v += 2.5) { const yy = y(v); if (yy < 100) continue; const wC = Math.max(4, 78 * Math.exp(-((v - R) ** 2) / 40) + 30 * r() + (v > F ? 12 : 0)), wP = Math.max(4, 70 * Math.exp(-((v - S) ** 2) / 30) + 26 * r() + (v < F ? 16 : 0));
      g += `<rect class="pk-gc" style="--i:${gi}" x="${mid}" y="${yy - 5}" width="${Math.min(110, wC)}" height="10" fill="#30D158" opacity=".8"/><rect class="pk-gp" style="--i:${gi}" x="${mid - Math.min(110, wP)}" y="${yy - 5}" width="${Math.min(110, wP)}" height="10" fill="#FF453A" opacity=".8"/>`; gi++; }
    return g + `</svg>`;
  }
  const NUM = (to, o = {}) => `<span class="pk-cnt" data-to="${to}"${o.dec ? ` data-dec="${o.dec}"` : ""}${o.pre ? ` data-pre="${o.pre}"` : ""}${o.suf ? ` data-suf="${o.suf}"` : ""}${o.from != null ? ` data-from="${o.from}"` : ""}${o.time ? ' data-time="1"' : ""}>${o.pre || ""}${o.time ? "06:00" : Number(to).toLocaleString("en-US", { minimumFractionDigits: o.dec || 0, maximumFractionDigits: o.dec || 0 })}${o.suf || ""}</span>`;
  const spark = (pts, col) => { const mx = Math.max(...pts), mn = Math.min(...pts); return `<svg viewBox="0 0 60 20" class="pk-msp"><path class="pk-dr" pathLength="1" d="${pts.map((v, i) => `${i ? "L" : "M"}${(i * 60 / (pts.length - 1)).toFixed(1)},${(18 - (v - mn) / (mx - mn || 1) * 16).toFixed(1)}`).join("")}" fill="none" stroke="${col}" stroke-width="1.6"/></svg>`; };
  function pxMockWindow() {
    const wl = [["ALPHA", 142.18, 1.24, [3, 4, 3.6, 5, 4.8, 6, 6.4, 7]], ["BOLT", 88.40, -0.62, [7, 6.5, 6.8, 6, 5.2, 5.6, 5, 4.6]], ["CRUX", 315.02, 2.31, [2, 2.6, 3.4, 3, 4.2, 5, 5.8, 6.6]], ["DUNE", 54.77, 0.18, [4, 4.2, 3.9, 4.4, 4.1, 4.6, 4.3, 4.5]], ["ECHO", 201.66, -1.08, [6, 6.2, 5.5, 5.8, 5, 4.4, 4.7, 4]], ["SAMPLE", 210.29, 0.84, [3, 3.4, 3.1, 4, 4.6, 4.2, 5.2, 5.6]]];
    const nav = [["Mission Control", 0], ["Screener"], ["Stocks", 1], ["Options", 2], ["MME"], ["Portfolio"], ["Research"]];
    const tile = (lab, v, o, ch) => `<div class="pk-mt"><span>${lab}</span><b>${NUM(v, o)}</b><em class="${ch >= 0 ? "pk-u" : "pk-d"}">${ch >= 0 ? "+" : "−"}${Math.abs(ch).toFixed(2)}%</em></div>`;
    const mission = `<div class="pk-mg1"><div class="pk-mc pk-mbr"><div class="pk-mbk">Morning brief · Friday · 06:00</div><div class="pk-mbh">Calm open: dealers are long gamma and the dial reads 58 out of 100.</div><div class="pk-mbs">Ranges tend to hold on days like this. Two names sit at their support walls; nothing else needs you before the open.</div><div class="pk-mbc"><span class="pk-u">S&amp;P 500 +0.42%</span><span class="pk-u">Nasdaq 100 +0.61%</span><span class="pk-d">VIX −3.1%</span></div></div>
      <div class="pk-mc pk-mdial"><div class="pk-mlab">Market dial</div><svg viewBox="0 0 200 118"><defs><linearGradient id="pxdg" x1="0" x2="1"><stop offset="0" stop-color="#FF453A"/><stop offset=".5" stop-color="#FFD60A"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><path d="M20 104 A80 80 0 0 1 180 104" fill="none" stroke="#2C2C2E" stroke-width="14" stroke-linecap="round"/><path class="pk-arc" pathLength="1" d="M20 104 A80 80 0 0 1 180 104" fill="none" stroke="url(#pxdg)" stroke-width="14" stroke-linecap="round"/><g class="pk-ndl" style="transform:rotate(14deg)"><line x1="100" y1="104" x2="100" y2="38" stroke="#F5F5F7" stroke-width="3" stroke-linecap="round"/><circle cx="100" cy="104" r="7" fill="#F5F5F7"/></g></svg><div class="pk-mdv">${NUM(58)}<small>/100</small></div><div class="pk-mds">Calm · dealers long gamma</div></div></div>
      <div class="pk-mg2">${tile("S&amp;P 500", 6812.40, { dec: 2 }, 0.42)}${tile("Nasdaq 100", 24630.15, { dec: 2 }, 0.61)}${tile("VIX", 14.20, { dec: 2 }, -3.1)}${tile("US 10Y", 4.18, { dec: 2, suf: "%" }, -0.4)}</div>
      <div class="pk-mg3"><div class="pk-mc"><div class="pk-mlab">Today</div><div class="pk-mli"><i class="pk-o"></i>SAMPLE at its support wall</div><div class="pk-mli"><i class="pk-o"></i>CRUX broke out above 310</div><div class="pk-mli"><i></i>ECHO iron condor: 9 days left</div></div>
      <div class="pk-mc"><div class="pk-mlab">Coming up</div><div class="pk-mli"><b>14:30</b>US CPI</div><div class="pk-mli"><b>20:00</b>Fed minutes</div><div class="pk-mli"><b>Tue</b>ALPHA earnings</div></div>
      <div class="pk-mc"><div class="pk-mlab">Your portfolio today</div><div class="pk-mpv">${NUM(184.2, { dec: 2, pre: "+€" })}</div>${spark([2, 3, 2.6, 3.4, 3.1, 4.2, 4, 5.1, 4.8, 5.9], "#30D158").replace('class="pk-msp"', 'class="pk-msp pk-big"')}</div></div>`;
    const stocks = `<div class="pk-msh"><div><b>SAMPLE</b><span>Sample Industries</span></div><div class="pk-msq">${NUM(210.29, { dec: 2 })}<em class="pk-u">+0.84%</em></div><div class="pk-msb">Positive gamma · 6.7% above flip</div></div><div class="pk-mch">${pxMockChart()}</div>`;
    const options = `<div class="pk-mog"><div class="pk-mc"><div class="pk-mlab">Phoenix pick · iron condor</div><div class="pk-moh">SAMPLE 195 / 200 · 225 / 230<span>Expires 16 Jan · 36 days</span></div>
      <div class="pk-mos"><div><span>Win odds</span><b>${NUM(71, { suf: "%" })}</b></div><div><span>Credit</span><b>${NUM(1.42, { dec: 2, pre: "$" })}</b></div><div><span>Max loss</span><b>${NUM(3.58, { dec: 2, pre: "$" })}</b></div><div><span>Expected value</span><b class="pk-u">${NUM(0.18, { dec: 2, pre: "+$" })}</b></div></div>
      <div class="pk-mox">Exit at 50% of the credit, or 21 days before expiry.</div></div>
      <div class="pk-mc pk-mpay"><div class="pk-mlab">Payoff at expiry</div><svg viewBox="0 0 420 220"><line x1="10" y1="120" x2="410" y2="120" stroke="#3A3A3C"/><path class="pk-pz" pathLength="1" d="M10 200 L90 200 L150 60 L270 60 L330 200 L410 200" fill="none" stroke="#0A84FF" stroke-width="3" stroke-linejoin="round"/><path class="pk-pf" d="M124 120 L150 60 L270 60 L296 120 Z" fill="rgba(48,209,88,.16)"/><line x1="124" y1="20" x2="124" y2="214" stroke="#636366" stroke-dasharray="4 4"/><line x1="296" y1="20" x2="296" y2="214" stroke="#636366" stroke-dasharray="4 4"/><line class="pk-pnow" x1="208" y1="40" x2="208" y2="214" stroke="#F28C28" stroke-width="2"/><text x="214" y="36" font-size="12" fill="#F28C28">Now 210.29</text><text x="128" y="212" font-size="11" fill="#8E8E93">198.58</text><text x="300" y="212" font-size="11" fill="#8E8E93">226.42</text></svg></div></div><div class="pk-mg2" style="grid-template-columns:repeat(3,1fr)">${tile("Expected move", 4.1, { dec: 1, pre: "±", suf: "%" }, 0.3).replace(/<em[^>]*>.*?<\/em>/, '<em class="pk-u">inside the wings</em>')}${tile("IV rank", 38, {}, 0).replace(/<em[^>]*>.*?<\/em>/, '<em>moderate premium</em>')}${tile("Dealer regime", 6.7, { dec: 1, pre: "+", suf: "%" }, 1).replace(/<em[^>]*>.*?<\/em>/, '<em class="pk-u">above the flip</em>')}</div>`;
    return `<div class="pk-mtabs" role="tablist"><button type="button" role="tab" data-mv="0" class="pk-on">Mission Control<i></i></button><button type="button" role="tab" data-mv="1">Stocks<i></i></button><button type="button" role="tab" data-mv="2">Options<i></i></button></div>
    <div class="pk-mwrap" id="pxsMW"><div class="pk-mw"><div class="pk-mbar"><i></i><i></i><i></i><span>Phoenix Terminal</span></div><div class="pk-mbody">
      <aside class="pk-mside"><div class="pk-mlogo">${MARK(22)}<span>Phoenix<i>.</i></span></div>${nav.map(([l, v]) => `<div class="pk-mn${v === 0 ? " pk-on" : ""}"${v != null ? ` data-mv="${v}"` : ""}>${l}</div>`).join("")}
        <div class="pk-mwh">Watchlist</div>${wl.map(([t, px, ch, pts]) => `<div class="pk-mwl"><b>${t}</b>${spark(pts, ch >= 0 ? "#30D158" : "#FF453A")}<span>${px.toFixed(2)}</span><em class="${ch >= 0 ? "pk-u" : "pk-d"}">${ch >= 0 ? "+" : "−"}${Math.abs(ch).toFixed(2)}%</em></div>`).join("")}</aside>
      <div class="pk-mmain"><div class="pk-mview pk-on" data-v="0">${mission}</div><div class="pk-mview" data-v="1">${stocks}</div><div class="pk-mview" data-v="2">${options}</div></div></div></div></div>`;
  }
  const PEEK_CSS = `
#pxsGate .pk-mtabs{display:flex;gap:6px;justify-content:center;margin:0 0 18px}
#pxsGate .pk-mtabs button{position:relative;overflow:hidden;height:36px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:rgba(245,245,247,.7);font:500 14px -apple-system,Inter,system-ui;cursor:pointer}
#pxsGate .pk-mtabs button.pk-on{background:rgba(255,255,255,.12);color:#fff}
#pxsGate .pk-mtabs button i{position:absolute;left:0;bottom:0;height:2px;width:0;background:var(--acc)}
#pxsGate .pk-mtabs button.pk-on.pk-run i{animation:pxsProg var(--cyc,6s) linear forwards}@keyframes pxsProg{to{width:100%}}
#pxsGate .pk-mwrap{position:relative;width:100%;aspect-ratio:var(--dw,1180)/700;transform:rotateX(calc((1 - var(--s, 0)) * 20deg)) scale(calc(.93 + var(--s, 0) * .07));transform-origin:50% 100%}
#pxsGate .pk-mw{position:absolute;left:0;top:0;width:calc(var(--dw,1180) * 1px);height:700px;transform:scale(var(--k,1));transform-origin:0 0;background:#000;border-radius:18px;overflow:hidden;border:1px solid rgba(255,255,255,.14);box-shadow:0 40px 120px rgba(242,140,40,.13),0 30px 80px rgba(0,0,0,.6);font:13px/1.4 -apple-system,"SF Pro Text",Inter,system-ui,sans-serif;color:#F5F5F7;text-align:left}
#pxsGate .pk-mbar{height:36px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#161618;border-bottom:1px solid #2C2C2E}#pxsGate .pk-mbar i{width:12px;height:12px;border-radius:50%;background:#3A3A3C}#pxsGate .pk-mbar i:nth-child(1){background:#FF5F57}#pxsGate .pk-mbar i:nth-child(2){background:#FEBC2E}#pxsGate .pk-mbar i:nth-child(3){background:#28C840}#pxsGate .pk-mbar span{margin:0 auto;color:#8E8E93;font-size:12.5px;transform:translateX(-30px)}
#pxsGate .pk-mbody{display:flex;height:664px}
#pxsGate .pk-mside{width:208px;flex:none;background:#111113;border-right:1px solid #2C2C2E;padding:14px 10px;overflow:hidden}
#pxsGate .pk-mlogo{display:flex;align-items:center;gap:7px;font:700 16px -apple-system,"SF Pro Display",Inter;margin:2px 6px 14px}#pxsGate .pk-mlogo i{font-style:normal;color:var(--acc)}
#pxsGate .pk-mn{padding:7px 10px;border-radius:9px;color:#AEAEB2;font-size:13.5px;margin-bottom:1px}#pxsGate .pk-mn[data-mv]{cursor:pointer}#pxsGate .pk-mn.pk-on{background:#2C2C2E;color:#fff}
#pxsGate .pk-mwh{color:#8E8E93;font-size:12px;margin:16px 10px 6px}
#pxsGate .pk-mwl{display:grid;grid-template-columns:52px 46px 1fr;grid-template-rows:auto auto;column-gap:6px;padding:6px 10px;border-radius:8px;align-items:center}#pxsGate .pk-mwl b{font-size:12.5px}#pxsGate .pk-mwl .pk-msp{grid-row:span 2;width:46px;height:18px}#pxsGate .pk-mwl span{text-align:right;font-variant-numeric:tabular-nums;font-size:12.5px}#pxsGate .pk-mwl em{grid-column:3;text-align:right;font-style:normal;font-size:11.5px}
#pxsGate .pk-mw .pk-u{color:#30D158}#pxsGate .pk-mw .pk-d{color:#FF453A}
#pxsGate .pk-mmain{flex:1;position:relative;padding:18px;overflow:hidden}
#pxsGate .pk-mview{position:absolute;inset:18px;opacity:0;transform:translateY(10px);transition:opacity .5s,transform .5s;pointer-events:none}#pxsGate .pk-mview.pk-on{opacity:1;transform:none;pointer-events:auto}
#pxsGate .pk-mc{background:#1C1C1E;border-radius:14px;padding:16px}
#pxsGate .pk-mlab{color:#8E8E93;font-size:12px;margin-bottom:8px}
#pxsGate .pk-mg1{display:grid;grid-template-columns:1.7fr 1fr;gap:12px}
#pxsGate .pk-mw .pk-mbk{font-size:12px;color:#8E8E93;margin-bottom:6px}#pxsGate .pk-mw .pk-mbh{font:700 22px/1.22 ui-serif,"New York",Georgia,serif;margin-bottom:8px}#pxsGate .pk-mw .pk-mbs{color:#AEAEB2;font-size:13.5px;margin-bottom:12px}
#pxsGate .pk-mw .pk-mbc{display:flex;gap:6px}#pxsGate .pk-mw .pk-mbc span{font-size:12px;padding:3px 10px;border-radius:999px;background:rgba(48,209,88,.14)}#pxsGate .pk-mw .pk-mbc span.pk-d{background:rgba(255,69,58,.14)}
#pxsGate .pk-mdial{text-align:center}#pxsGate .pk-mdial svg{width:190px;display:block;margin:0 auto}#pxsGate .pk-mdv{font:700 34px -apple-system,"SF Pro Display",Inter;margin-top:-16px;font-variant-numeric:tabular-nums}#pxsGate .pk-mdv small{font-size:15px;color:#8E8E93;font-weight:500}#pxsGate .pk-mds{color:#AEAEB2;font-size:12.5px}
#pxsGate .pk-ndl{transform-box:view-box;transform-origin:100px 104px}
#pxsGate .pk-mg2{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:12px}
#pxsGate .pk-mt{background:#1C1C1E;border-radius:14px;padding:14px 16px}#pxsGate .pk-mt>span{display:block;color:#8E8E93;font-size:12px}#pxsGate .pk-mt b{display:block;font:700 24px -apple-system,"SF Pro Display",Inter;font-variant-numeric:tabular-nums;margin:2px 0}#pxsGate .pk-mt em{font-style:normal;font-size:12.5px}
#pxsGate .pk-mg3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px}
#pxsGate .pk-mli{display:flex;align-items:center;gap:9px;padding:7px 0;border-top:1px solid #2C2C2E;font-size:13px}#pxsGate .pk-mli:first-of-type{border-top:0}#pxsGate .pk-mli i{width:7px;height:7px;border-radius:50%;background:#8E8E93}#pxsGate .pk-mli i.pk-o{background:#F28C28}#pxsGate .pk-mli b{width:40px;color:#AEAEB2;font-weight:500}
#pxsGate .pk-mpv{font:700 28px -apple-system,"SF Pro Display",Inter;color:#30D158;font-variant-numeric:tabular-nums}#pxsGate .pk-msp.pk-big{width:100%;height:50px;margin-top:6px}
#pxsGate .pk-msh{display:flex;align-items:center;gap:22px;margin-bottom:12px}#pxsGate .pk-msh b{font:700 24px -apple-system,"SF Pro Display",Inter;display:block}#pxsGate .pk-msh div>span{color:#8E8E93;font-size:12.5px}#pxsGate .pk-msq{font:600 24px -apple-system,"SF Pro Display",Inter;font-variant-numeric:tabular-nums}#pxsGate .pk-msq em{font-style:normal;font-size:15px;margin-left:8px}#pxsGate .pk-msb{margin-left:auto;background:rgba(48,209,88,.14);color:#30D158;border-radius:999px;padding:6px 12px;font-size:12.5px}
#pxsGate .pk-mch{border-radius:14px;overflow:hidden}#pxsGate .pk-mch svg{display:block;width:100%;height:auto}
#pxsGate .pk-mog{display:grid;grid-template-columns:1fr 1.15fr;gap:12px}
#pxsGate .pk-moh{font:700 21px -apple-system,"SF Pro Display",Inter;margin-bottom:16px}#pxsGate .pk-moh span{display:block;font:500 13px -apple-system,Inter;color:#8E8E93;margin-top:2px}
#pxsGate .pk-mos{display:grid;grid-template-columns:1fr 1fr;gap:10px}#pxsGate .pk-mos div{background:#2C2C2E;border-radius:12px;padding:12px 14px}#pxsGate .pk-mos div>span{color:#8E8E93;font-size:12px;display:block}#pxsGate .pk-mos b{font:700 26px -apple-system,"SF Pro Display",Inter;font-variant-numeric:tabular-nums}
#pxsGate .pk-mox{color:#AEAEB2;font-size:13px;margin-top:14px}
#pxsGate .pk-mpay svg{width:100%;display:block}
/* animations: everything is drawn in its final state; .pk-play replays the entrance */
#pxsGate .pk-play .pk-cd{animation:pxsGrow .55s cubic-bezier(.2,.8,.3,1) both;animation-delay:calc(var(--i) * 11ms);transform-box:fill-box;transform-origin:50% 50%}
#pxsGate .pk-play .pk-vo{animation:pxsUp .5s ease-out both;animation-delay:calc(var(--i) * 11ms);transform-box:fill-box;transform-origin:50% 100%}
@keyframes pxsGrow{from{transform:scaleY(0);opacity:0}}@keyframes pxsUp{from{transform:scaleY(0)}}
#pxsGate .pk-play .pk-ma{stroke-dasharray:1;animation:pxsDraw 1.4s .9s ease-out both}
#pxsGate .pk-play .pk-lv{animation:pxsWipe .8s 1.5s cubic-bezier(.2,.8,.3,1) both;transform-box:fill-box;transform-origin:0 50%}@keyframes pxsWipe{from{transform:scaleX(0);opacity:0}}
#pxsGate .pk-play .pk-gc{animation:pxsWipe .6s both;animation-delay:calc(1s + var(--i) * 40ms);transform-box:fill-box;transform-origin:0 50%}
#pxsGate .pk-play .pk-gp{animation:pxsWipeR .6s both;animation-delay:calc(1s + var(--i) * 40ms);transform-box:fill-box;transform-origin:100% 50%}@keyframes pxsWipeR{from{transform:scaleX(0)}}
@keyframes pxsDraw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
#pxsGate .pk-play .pk-arc{stroke-dasharray:1;animation:pxsDraw 1.3s .2s cubic-bezier(.2,.8,.3,1) both}
#pxsGate .pk-play .pk-ndl{animation:pxsNeedle 1.6s .2s cubic-bezier(.25,1.4,.4,1) both}@keyframes pxsNeedle{from{transform:rotate(-90deg)}}
#pxsGate .pk-play .pk-dr{stroke-dasharray:1;animation:pxsDraw 1.2s .3s ease-out both}
#pxsGate .pk-play .pk-pz{stroke-dasharray:1;animation:pxsDraw 1.4s .2s ease-out both}
#pxsGate .pk-play .pk-pf{animation:pxsFadeIn .8s 1.2s both}#pxsGate .pk-play .pk-pnow{animation:pxsFadeIn .6s 1.5s both}@keyframes pxsFadeIn{from{opacity:0}}
#pxsGate .pk-play .pk-mc,#pxsGate .pk-play .pk-mt,#pxsGate .pk-play .pk-msh{animation:pxsRise .6s cubic-bezier(.2,.8,.3,1) both}
#pxsGate .pk-play .pk-mg1 .pk-mc:nth-child(2),#pxsGate .pk-play .pk-mt:nth-child(2){animation-delay:.06s}#pxsGate .pk-play .pk-mt:nth-child(3){animation-delay:.12s}#pxsGate .pk-play .pk-mt:nth-child(4){animation-delay:.18s}#pxsGate .pk-play .pk-mg3 .pk-mc{animation-delay:.22s}#pxsGate .pk-play .pk-mg3 .pk-mc:nth-child(2){animation-delay:.28s}#pxsGate .pk-play .pk-mg3 .pk-mc:nth-child(3){animation-delay:.34s}
@keyframes pxsRise{from{opacity:0;transform:translateY(12px)}}
#pxsGate .pk-narrow .pk-mside{display:none}#pxsGate .pk-narrow .pk-mbar span{transform:none}
@media(prefers-reduced-motion:reduce){#pxsGate .pk-play *{animation:none!important}#pxsGate .pk-mview{transition:none}}
`;
  /* count a number up from data-from (or 0) to its final value, formatted like the final text */
  function pxCount(root) { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.querySelectorAll(".pk-cnt").forEach(el => { const to = +el.dataset.to, dec = +(el.dataset.dec || 0), pre = el.dataset.pre || "", suf = el.dataset.suf || "", from = el.dataset.from != null ? +el.dataset.from : 0, time = el.dataset.time, t0 = performance.now(), dur = 1300 + Math.random() * 300;
      const fmt = v => time ? `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(Math.floor(v % 60)).padStart(2, "0")}` : v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
      cancelAnimationFrame(el._raf); const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3), v = from + (to - from) * e; el.textContent = pre + fmt(time ? v : v) + suf; if (k < 1) el._raf = requestAnimationFrame(step); }; el._raf = requestAnimationFrame(step); }); }
  function pxReplay(el) { el.classList.remove("pk-play"); void el.offsetWidth; el.classList.add("pk-play"); pxCount(el); }
  // Hero headline: each time of day has its own pool, and the pick moves on every second day (same for everyone on that day)
  const LINES = {
    dawn: [["Quiet market.", "Clear mind."], ["The work is done.", "Before you wake."], ["Wake up.", "Already ahead."], ["Less screen.", "More life."]],
    day: [["Set the course.", "Let it sail."], ["Trade the plan.", "Not the noise."], ["Fewer trades.", "Better ones."], ["Less screen.", "More life."]],
    golden: [["Close the laptop.", "Keep the edge."], ["The market can wait.", "The road can't."], ["Less watching.", "More living."], ["Less screen.", "More life."]],
    night: [["Sleep on it.", "Phoenix won't."], ["Rest easy.", "The levels are set."], ["Tomorrow is drawn.", "Tonight is yours."], ["Less screen.", "More life."]] };
  LINES.dusk = LINES.night;
  function pxLine(when, d) { d = d || new Date(); const pool = LINES[when] || LINES.day, day = Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
    return pool[Math.floor(day / 2) % pool.length]; }
  const PHOTO = { dawn: ["mist", "62% 55%"], day: ["sail", "50% 72%"], golden: ["car", "50% 78%"], dusk: ["moon", "50% 62%"], night: ["moon", "50% 62%"] };
  const MARK = (s = 30) => { const m = document.querySelector(".rail .brand img.mark"); return m && m.src ? `<img src="${m.src}" alt="" width="${s}" height="${s}" style="width:${s}px;height:${s}px">` : ""; };
  function gate() {
    const when = pxWhen(), HL = pxLine(when), [hp, hpos] = PHOTO[when], d = document.createElement("div"); d.id = "pxsGate";
    d.innerHTML = `<style>
#pxsGate{position:fixed;inset:0;z-index:9999;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;background:#0A0A0B;color:#F5F5F7;font:17px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;--p:0;--mut:rgba(245,245,247,.62);--line:rgba(255,255,255,.1);--acc:#F28C28}
#pxsGate *{box-sizing:border-box}
#pxsGate .wrap{max-width:1200px;margin:0 auto;padding:0 32px}
#pxsGate .dsp{font-family:-apple-system,"SF Pro Display",Inter,system-ui,sans-serif}
#pxsGate nav{position:fixed;left:0;right:0;top:0;z-index:5;transition:background-color .4s,border-color .4s;border-bottom:1px solid transparent}
#pxsGate nav.solid{background:rgba(10,10,11,.72);-webkit-backdrop-filter:saturate(1.6) blur(20px);backdrop-filter:saturate(1.6) blur(20px);border-color:var(--line)}
#pxsGate nav .wrap{display:flex;align-items:center;gap:28px;height:64px}
#pxsGate .lbrand{display:flex;align-items:center;gap:9px;font:700 19px -apple-system,"SF Pro Display",Inter,system-ui;letter-spacing:-.02em;color:#fff}
#pxsGate .lbrand i{font-style:normal;color:var(--acc)}
#pxsGate .links{display:flex;gap:26px;margin-left:12px}
#pxsGate .links a{color:rgba(255,255,255,.78);text-decoration:none;font-size:14px;cursor:pointer}#pxsGate .links a:hover{color:#fff}
#pxsGate .navbtn{margin-left:auto;height:36px;padding:0 18px;border:1px solid rgba(255,255,255,.28);border-radius:999px;background:rgba(255,255,255,.08);color:#fff;font:600 14px -apple-system,Inter,system-ui;cursor:pointer;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
#pxsGate .navbtn:hover{background:rgba(255,255,255,.16)}
#pxsGate .hero{position:relative;height:100svh;min-height:620px;overflow:hidden}
#pxsGate .ph{position:absolute;inset:-6% 0 0;background-size:cover;background-repeat:no-repeat;transform:translateY(calc(var(--p) * 90px)) scale(1.04);will-change:transform}
#pxsGate .hero .ph{animation:pxsKen 40s ease-out both}
@keyframes pxsKen{from{scale:1.1}to{scale:1}}
#pxsGate .hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.45) 0%,rgba(0,0,0,0) 22%,rgba(0,0,0,0) 45%,rgba(0,0,0,.72) 100%),linear-gradient(90deg,rgba(0,0,0,.35),rgba(0,0,0,0) 60%)}
#pxsGate .hin{position:absolute;left:0;right:0;bottom:0;z-index:2;padding-bottom:9vh;opacity:calc(1 - var(--p) * 1.6);transform:translateY(calc(var(--p) * -50px))}
#pxsGate .eyebrow{font:600 13px -apple-system,Inter,system-ui;letter-spacing:.18em;text-transform:uppercase;color:rgba(255,255,255,.8);margin:0 0 18px;display:flex;align-items:center;gap:10px}
#pxsGate .eyebrow:before{content:"";width:28px;height:1px;background:rgba(255,255,255,.7)}
#pxsGate .hero h1{font-weight:300;font-size:clamp(48px,8.4vw,124px);line-height:.95;letter-spacing:-.04em;margin:0 0 26px;text-transform:uppercase}
#pxsGate .hero h1 b{font-weight:800;display:block}
#pxsGate .hrow{display:flex;align-items:flex-end;justify-content:space-between;gap:40px;flex-wrap:wrap}
#pxsGate .hero p{max-width:30em;font-size:clamp(17px,1.5vw,20px);line-height:1.5;color:rgba(255,255,255,.86);margin:0}
#pxsGate .ctas{display:flex;gap:12px;flex-wrap:wrap}
#pxsGate .ctas button{height:52px;padding:0 28px;border-radius:999px;border:0;font:600 16px -apple-system,Inter,system-ui;cursor:pointer;transition:transform .15s,background .2s}
#pxsGate .ctas button:active{transform:scale(.97)}
#pxsGate .c1{background:#fff;color:#0A0A0B}#pxsGate .c1:hover{background:#ECECEC}
#pxsGate .c2{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.28)!important;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
#pxsGate section{position:relative}
#pxsGate .sec{padding:140px 0 40px}
#pxsGate .kk{font:600 13px -apple-system,Inter,system-ui;letter-spacing:.18em;text-transform:uppercase;color:var(--acc);margin:0 0 18px}
#pxsGate h2{font-weight:700;font-size:clamp(36px,5vw,68px);line-height:1.02;letter-spacing:-.04em;margin:0 0 22px;max-width:15em}
#pxsGate h2 span{color:rgba(245,245,247,.42)}
#pxsGate .lead{color:var(--mut);font-size:clamp(17px,1.6vw,21px);max-width:34em;margin:0}
#pxsGate .stage{margin:70px auto 0;perspective:1600px}
#pxsGate .shot{border-radius:22px;overflow:hidden;border:1px solid rgba(255,255,255,.14);box-shadow:0 40px 120px rgba(242,140,40,.12),0 30px 80px rgba(0,0,0,.6);transform:rotateX(calc((1 - var(--s, 0)) * 22deg)) scale(calc(.92 + var(--s, 0) * .08));transform-origin:50% 100%;transition:transform .1s linear;background:#1C1C1E}
#pxsGate .shot img{display:block;width:100%;height:auto}
#pxsGate .cap{display:flex;justify-content:space-between;gap:16px;color:var(--mut);font-size:13px;margin-top:16px}
#pxsGate .bento{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:16px;margin-top:64px}
#pxsGate .bc{background:#141416;border:1px solid var(--line);border-radius:26px;padding:28px;overflow:hidden;position:relative;min-height:240px;display:flex;flex-direction:column}
#pxsGate .bc.w4{grid-column:span 4}#pxsGate .bc.w2{grid-column:span 2}#pxsGate .bc.w3{grid-column:span 3}
#pxsGate .bc .big{font:700 clamp(44px,5vw,64px)/1 -apple-system,"SF Pro Display",Inter,system-ui;letter-spacing:-.04em;margin:auto 0 10px}
#pxsGate .bc .big small{font-size:.42em;font-weight:600;color:var(--mut);letter-spacing:-.01em;margin-left:6px}
#pxsGate .bc h3{font:600 20px -apple-system,"SF Pro Display",Inter,system-ui;letter-spacing:-.02em;margin:0 0 6px}
#pxsGate .bc p{color:var(--mut);font-size:15px;margin:0;max-width:30em}
#pxsGate .bc .img{margin:22px -28px -28px 28px;border-radius:16px 0 0 0;overflow:hidden;border-top:1px solid var(--line);border-left:1px solid var(--line)}
#pxsGate .bc .img img{display:block;width:100%;height:auto}
#pxsGate .bc .img{max-height:250px}
#pxsGate .shot svg{display:block;width:100%;height:auto}
#pxsGate .img.mb{background:#1C1C1E;padding:22px 24px 26px;max-height:none}
#pxsGate .mbk{font-size:12.5px;color:rgba(245,245,247,.55);margin-bottom:8px}
#pxsGate .mbh{font:700 23px/1.2 ui-serif,"New York",Georgia,serif;letter-spacing:-.01em;margin-bottom:8px;max-width:24em}
#pxsGate .mbs{font-size:14px;color:rgba(245,245,247,.62);margin-bottom:12px;max-width:34em}
#pxsGate .mbc{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}#pxsGate .mbc span{font-size:12px;padding:3px 10px;border-radius:999px;background:rgba(48,209,88,.14);color:#30D158}#pxsGate .mbc span.d{background:rgba(255,69,58,.14);color:#FF453A}
#pxsGate .mbt{font-size:12.5px;color:rgba(245,245,247,.55);border-top:1px solid rgba(255,255,255,.08);padding-top:10px;margin-bottom:4px}
#pxsGate .mbl{display:flex;align-items:center;gap:10px;font-size:14px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.06)}#pxsGate .mbl i{width:7px;height:7px;border-radius:50%;background:#8E8E93}#pxsGate .mbl i.o{background:#F28C28}

#pxsGate .bc .glow{position:absolute;right:-60px;top:-60px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(242,140,40,.28),rgba(242,140,40,0) 70%)}
#pxsGate .lv{display:flex;flex-direction:column;gap:8px;margin:auto 0 16px}
#pxsGate .lv div{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--mut)}#pxsGate .lv i{width:34px;height:2px;border-radius:2px}
#pxsGate .band{position:relative;height:110vh;min-height:640px;overflow:hidden;margin-top:120px;display:flex;align-items:flex-end;padding-bottom:16vh}
#pxsGate .band .ph{inset:-10% 0;transform:translateY(calc((var(--b, .5) - .5) * -120px))}
#pxsGate .band::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#0A0A0B 0%,rgba(10,10,11,0) 22%,rgba(10,10,11,0) 70%,#0A0A0B 100%)}
#pxsGate .band .bt{position:relative;z-index:2;width:100%;text-align:center}
#pxsGate .band h2{margin:0 auto 18px;font-weight:300;text-transform:uppercase;font-size:clamp(40px,6.6vw,96px);line-height:.98;max-width:none}
#pxsGate .band h2 b{font-weight:800}
#pxsGate .band p{color:rgba(255,255,255,.85);font-size:clamp(17px,1.6vw,21px);max-width:32em;margin:0 auto}
#pxsGate .trust{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:56px}
#pxsGate .trust div{border-top:1px solid rgba(255,255,255,.18);padding-top:22px}
#pxsGate .trust b{display:block;font:600 20px -apple-system,"SF Pro Display",Inter,system-ui;letter-spacing:-.02em;margin-bottom:8px}
#pxsGate .trust span{color:var(--mut);font-size:15px}
#pxsGate .fin{position:relative;margin:140px 0 0;height:92vh;min-height:560px;overflow:hidden;display:flex;align-items:flex-end}
#pxsGate .fin::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#0A0A0B 0%,rgba(10,10,11,0) 30%,rgba(0,0,0,.6) 100%)}
#pxsGate .fin .ph{transform:translateY(calc((var(--f, .5) - .5) * -80px))}
#pxsGate .fin .ft{position:relative;z-index:2;width:100%;padding-bottom:10vh}
#pxsGate .fin h2{font-weight:300;text-transform:uppercase;font-size:clamp(40px,6.6vw,96px);line-height:.98;margin:0 0 26px}
#pxsGate .fin h2 b{font-weight:800}
#pxsGate footer{border-top:1px solid var(--line);padding:28px 0 40px;color:rgba(245,245,247,.45);font-size:13px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
#pxsGate .rv{opacity:0;transform:translateY(36px);transition:opacity 1s cubic-bezier(.22,.8,.24,1),transform 1s cubic-bezier(.22,.8,.24,1)}#pxsGate .rv.in{opacity:1;transform:none}
#pxsGate .rv.d1{transition-delay:.08s}#pxsGate .rv.d2{transition-delay:.16s}#pxsGate .rv.d3{transition-delay:.24s}
#pxsGate .lsheet{position:fixed;inset:0;z-index:20;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.5);-webkit-backdrop-filter:blur(18px) saturate(1.3);backdrop-filter:blur(18px) saturate(1.3)}
#pxsGate .lsheet.open{display:flex;animation:pxsFade .25s ease both}@keyframes pxsFade{from{opacity:0}}
#pxsGate .lcard{position:relative;width:min(410px,100%);padding:36px 30px 24px;border-radius:28px;background:#161618;border:1px solid rgba(255,255,255,.1);box-shadow:0 40px 120px rgba(0,0,0,.6);animation:pxsIn .45s cubic-bezier(.22,.8,.24,1) both}
@keyframes pxsIn{from{opacity:0;transform:translateY(24px) scale(.97)}}
#pxsGate .lx{position:absolute;right:14px;top:14px;width:32px;height:32px;border-radius:50%;border:0;background:rgba(255,255,255,.08);color:rgba(255,255,255,.7);font-size:18px;line-height:32px;cursor:pointer;padding:0}
#pxsGate .lcard .bm{display:flex;justify-content:center;margin:0 0 12px}
#pxsGate .lcard h3{font:700 26px -apple-system,"SF Pro Display",Inter,system-ui;letter-spacing:-.02em;margin:0 0 4px;text-align:center}
#pxsGate .lcard p{color:var(--mut);margin:0 0 22px;font-size:14px;text-align:center}
#pxsGate input{width:100%;margin:0 0 10px;padding:14px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.06);color:#fff;font-size:17px;outline:none;transition:border-color .2s,background .2s}
#pxsGate input::placeholder{color:rgba(255,255,255,.4)}
#pxsGate input:focus{border-color:var(--acc);background:rgba(255,255,255,.09);box-shadow:0 0 0 4px rgba(242,140,40,.18)}
#pxsGate .lcard button:not(.lx){width:100%;padding:14px;border-radius:999px;border:0;background:#fff;color:#0A0A0B;font-weight:600;font-size:16px;margin:8px 0 8px;cursor:pointer;font-family:inherit}
#pxsGate .lcard button.alt{background:rgba(255,255,255,.08);color:#fff;font-weight:500;margin-top:0}
#pxsGate .lerr{color:#FF6B61;font-size:13px;min-height:18px;margin-top:4px;text-align:center}
#pxsGate .foot{display:flex;align-items:center;gap:6px;justify-content:center;color:rgba(255,255,255,.4);font-size:12.5px;margin-top:10px}#pxsGate .foot i{width:6px;height:6px;border-radius:50%;background:#30D158}
@media(prefers-reduced-motion:reduce){#pxsGate .hero .ph{animation:none}#pxsGate .rv{opacity:1;transform:none;transition:none}#pxsGate .shot{transform:none}#pxsGate .lcard,#pxsGate .lsheet.open{animation:none}}
@media(max-width:900px){#pxsGate .links{display:none}#pxsGate .bento{grid-template-columns:1fr 1fr}#pxsGate .bc.w4,#pxsGate .bc.w3{grid-column:span 2}#pxsGate .bc.w2{grid-column:span 1}#pxsGate .trust{grid-template-columns:1fr}#pxsGate .sec{padding-top:100px}}
@media(max-width:600px){#pxsGate .wrap{padding:0 20px}#pxsGate .bento{grid-template-columns:1fr}#pxsGate .bc.w2{grid-column:span 1}#pxsGate .bc.w4,#pxsGate .bc.w3{grid-column:span 1}#pxsGate .lsheet{align-items:flex-end;padding:0}#pxsGate .lcard{width:100%;border-radius:28px 28px 0 0;padding-bottom:calc(24px + env(safe-area-inset-bottom))}#pxsGate .ctas button{flex:1}#pxsGate .hrow{gap:26px}}
${PEEK_CSS}</style>
<nav id="pxsNav"><div class="wrap"><div class="lbrand">${MARK()}<span>Phoenix<i>.</i></span></div>
  <div class="links"><a data-go="#pxsProd">Product</a><a data-go="#pxsFeat">Features</a><a data-go="#pxsTrust">Trust</a></div>
  <button class="navbtn" type="button" data-signin>Sign in</button></div></nav>
<section class="hero"><div class="ph" style="background-image:url(landing/${hp}.jpg);background-position:${hpos}"></div>
  <div class="hin"><div class="wrap"><p class="eyebrow">Phoenix Terminal</p><h1 class="dsp">${HL[0]}<b>${HL[1]}</b></h1>
  <div class="hrow"><p>Phoenix reads the markets overnight and hands you one calm brief, clear levels and ideas you can check. Ten minutes in the morning. The rest of the day is yours.</p>
  <div class="ctas"><button class="c1" type="button" data-signin>Sign in</button><button class="c2" type="button" data-go="#pxsProd">See the terminal</button></div></div></div></div></section>
<section class="sec" id="pxsProd"><div class="wrap">
  <p class="kk rv">The terminal</p><h2 class="dsp rv d1">Everything Phoenix knows. <span>On one calm screen.</span></h2>
  <p class="lead rv d2">The levels dealers defend, the regime the market is in, the trades worth a look and the ones to leave alone. Drawn on the chart before New York opens.</p>
  <div class="stage" id="pxsStage">${pxMockWindow()}
  <div class="cap"><span>A sneak peek with invented sample data.</span><span>Mission Control · Stocks · Options</span></div></div></div></section>
<section class="sec" id="pxsFeat"><div class="wrap">
  <p class="kk rv">What you get</p><h2 class="dsp rv d1">Built for the morning. <span>Quiet the rest of the day.</span></h2>
  <div class="bento">
    <div class="bc w4 rv"><h3>A written brief, every morning</h3><p>The market dial, the regime and the few things that need you today, in plain words. Read it with your coffee.</p><div class="img mb"><div class="mbk">Morning brief · Friday · 06:00</div><div class="mbh">Calm open: dealers are long gamma and the dial reads 58 out of 100.</div><div class="mbs">Ranges tend to hold on days like this. Two names sit at their support walls; nothing else needs you before the open.</div><div class="mbc"><span class="u">S&amp;P 500 +0.42%</span><span class="u">Nasdaq 100 +0.61%</span><span class="d">VIX −3.1%</span></div><div class="mbt">Today</div><div class="mbl"><i class="o"></i>SAMPLE is at its support wall: inside the entry zone</div><div class="mbl"><i></i>CPI release at 14:30 your time</div></div></div>
    <div class="bc w2 rv d1"><div class="glow"></div><div class="big dsp">${NUM(360, { time: 1 })}<small>CET</small></div><h3>Ready before you are</h3><p>Phoenix runs overnight. The brief, levels and ideas are waiting when you wake up.</p></div>
    <div class="bc w2 rv"><div class="lv"><div><i style="background:#FF453A"></i>Resistance</div><div><i style="background:#30D158"></i>Support</div><div><i style="background:#3B8BFF"></i>Gamma flip</div></div><h3>Levels on every chart</h3><p>Where dealers are likely to defend price, drawn for you.</p></div>
    <div class="bc w2 rv d1"><div class="big dsp">${NUM(71)}<small>% odds</small></div><h3>Option ideas you can check</h3><p>Iron condors and spreads with win odds, expected value and the exit plan.</p></div>
    <div class="bc w2 rv d2"><div class="big dsp">${NUM(26)}<small>names</small></div><h3>Rules tested in the open</h3><p>Every forward-test entry, stop and result, tracked the same way every day.</p></div>
    <div class="bc w3 rv"><h3>Your portfolio, with a plan</h3><p>Allocation, drift from target and a written "what to do if" for every holding.</p><div class="big dsp" style="margin-top:28px">${NUM(2, { dec: 1, pre: "+" })}<small>pt drift</small></div></div>
    <div class="bc w3 rv d1"><div class="glow"></div><h3>Told when it matters</h3><p>Price alerts, company headlines, earnings dates and the economic releases that move markets. Silent otherwise.</p><div class="big dsp" style="margin-top:28px">${NUM(0, { from: 99 })}<small>noise</small></div></div>
  </div></div></section>
<section class="band" id="pxsBand"><div class="ph" style="background-image:url(landing/bird.jpg);background-position:50% 38%"></div>
  <div class="bt"><div class="wrap"><h2 class="dsp rv">Rise above<br><b>the noise.</b></h2><p class="rv d1">Markets shout all day. Phoenix listens for you, and only speaks when something has changed.</p></div></div></section>
<section class="sec" id="pxsTrust" style="padding-top:60px"><div class="wrap">
  <p class="kk rv">Trust</p><h2 class="dsp rv d1">Read-only, by design. <span>Every decision stays yours.</span></h2>
  <div class="trust"><div class="rv"><b>No orders from here</b><span>The terminal can't place, change or cancel a trade at your broker.</span></div><div class="rv d1"><b>Invite only</b><span>Members are invited one by one. Your lists, notes and alerts are visible only to you.</span></div><div class="rv d2"><b>Your data stays yours</b><span>Download it or clear it from Settings at any time.</span></div></div></div></section>
<section class="fin" id="pxsFin"><div class="ph" style="background-image:url(landing/van.jpg);background-position:50% 66%"></div>
  <div class="ft"><div class="wrap"><h2 class="dsp rv">Your morning<br><b>starts here.</b></h2><div class="ctas rv d1"><button class="c1" type="button" data-signin>Sign in</button></div></div></div></section>
<div class="wrap"><footer><span>Phoenix Terminal · invite only</span><span>Not investment advice. Phoenix's views are research, not recommendations.</span></footer></div>
<div class="lsheet" id="pxsSheet" role="dialog" aria-modal="true" aria-labelledby="pxsT"><div class="lcard" id="pxsCard"><button class="lx" type="button" id="pxsX" aria-label="Close">&times;</button>
  <div class="bm">${MARK(48)}</div><h3 id="pxsT">Welcome back</h3><p>Sign in with the e-mail Phoenix knows you by.</p>
  <input id="pxsE" type="email" autocomplete="username" placeholder="E-mail" value="${esc((sess && sess.email) || "")}">
  <input id="pxsP" type="password" autocomplete="current-password" placeholder="Password">
  <button id="pxsGo">Sign in</button><button class="alt" id="pxsCode">E-mail me a sign-in code instead</button>
  <div id="pxsCodeRow" style="display:none"><input id="pxsC" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code"><button id="pxsVer">Sign in with the code</button></div>
  <div class="lerr" id="pxsErr"></div><div class="foot"><i></i>Private to Phoenix members</div></div></div>`;
    document.body.appendChild(d);
    const RMq = matchMedia("(prefers-reduced-motion: reduce)").matches, sheet = d.querySelector("#pxsSheet"), nav = d.querySelector("#pxsNav");
    const openSheet = () => { sheet.classList.add("open"); setTimeout(() => d.querySelector(d.querySelector("#pxsE").value ? "#pxsP" : "#pxsE").focus(), 60); };
    const closeSheet = () => sheet.classList.remove("open");
    d.querySelectorAll("[data-signin]").forEach(b => b.onclick = openSheet);
    d.querySelector("#pxsX").onclick = closeSheet; sheet.addEventListener("click", e => { if (e.target === sheet) closeSheet(); });
    d.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
    d.querySelectorAll("[data-go]").forEach(a => a.onclick = () => { const t = d.querySelector(a.dataset.go); if (t) d.scrollTo({ top: t.offsetTop - 40, behavior: RMq ? "auto" : "smooth" }); });
    const stage = d.querySelector("#pxsStage"), band = d.querySelector("#pxsBand"), fin = d.querySelector("#pxsFin");
    const rel = el => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (innerHeight - r.top) / (innerHeight + r.height))); };
    let tick = false; const onScroll = () => { tick = false; const y = d.scrollTop, h = innerHeight; d.style.setProperty("--p", Math.min(1, y / h).toFixed(3)); nav.classList.toggle("solid", y > h * 0.6);
      if (!RMq) { const r = stage.getBoundingClientRect(); stage.style.setProperty("--s", Math.max(0, Math.min(1, (h - r.top) / (h * 0.75))).toFixed(3)); band.style.setProperty("--b", rel(band).toFixed(3)); fin.style.setProperty("--f", rel(fin).toFixed(3)); } };
    d.addEventListener("scroll", () => { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true }); onScroll();
    try { const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { root: d, threshold: .12 }); d.querySelectorAll(".rv").forEach(x => io.observe(x)); } catch (e) { d.querySelectorAll(".rv").forEach(x => x.classList.add("in")); }
    // sneak peek: fit the 1180 px window to the page, play its entrance when it scrolls into view, then cycle Mission Control → Stocks → Options
    const mw = d.querySelector("#pxsMW"), win = mw.querySelector(".pk-mw"), tabs = [...d.querySelectorAll(".pk-mtabs button")], views = [...mw.querySelectorAll(".pk-mview")], CYC = 6500;
    const fit = () => { const dw = mw.clientWidth < 700 ? 840 : 1180; mw.classList.toggle("pk-narrow", dw < 1180); mw.style.setProperty("--dw", dw); mw.style.setProperty("--k", (mw.clientWidth / dw).toFixed(4)); }; fit(); addEventListener("resize", fit);
    let cur = 0, seen = false, timer = 0, pausedTill = 0;
    const show = (i, user) => { cur = i; tabs.forEach((b, k) => { b.classList.toggle("pk-on", k === i); b.classList.remove("pk-run"); b.setAttribute("aria-selected", k === i); });
      views.forEach((v, k) => v.classList.toggle("pk-on", k === i)); mw.querySelectorAll(".pk-mn").forEach(n => n.classList.toggle("pk-on", n.dataset.mv == i)); pxReplay(views[i]);
      if (user) pausedTill = Date.now() + 20000; if (!RMq && Date.now() >= pausedTill) { void tabs[i].offsetWidth; tabs[i].classList.add("pk-run"); }
      clearTimeout(timer); if (!RMq) timer = setTimeout(() => show((cur + 1) % views.length), Date.now() < pausedTill ? pausedTill - Date.now() : CYC); };
    d.style.setProperty("--cyc", CYC + "ms");
    tabs.forEach((b, i) => b.onclick = () => show(i, true)); mw.querySelectorAll(".pk-mn[data-mv]").forEach(n => n.onclick = () => show(+n.dataset.mv, true));
    try { new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !seen) { seen = true; pxReplay(win); show(0); } }), { root: d, threshold: .3 }).observe(mw); } catch (e) {}
    try { const io2 = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { pxCount(e.target); io2.unobserve(e.target); } }), { root: d, threshold: .5 }); d.querySelectorAll(".bc").forEach(x => io2.observe(x)); } catch (e) {}
    const $ = id => document.getElementById(id), err = m => { $("pxsErr").textContent = m || ""; };
    const done = s => { if (!s) return err("No session in the reply."); d.remove(); signedIn(s); };
    $("pxsGo").onclick = () => { err(""); auth("token?grant_type=password", { email: $("pxsE").value.trim(), password: $("pxsP").value }).then(store).then(done).catch(e => err(e.message)); };
    $("pxsP").onkeydown = e => { if (e.key === "Enter") $("pxsGo").click(); };
    $("pxsCode").onclick = () => { err(""); const em = $("pxsE").value.trim(); if (!em) return err("Type your e-mail first.");
      auth("otp?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { email: em, create_user: true })
        .then(() => { $("pxsCodeRow").style.display = "block"; err("Code sent. Check your e-mail."); }).catch(e => err(e.message)); };
    $("pxsVer").onclick = () => { err(""); auth("verify", { type: "email", email: $("pxsE").value.trim(), token: $("pxsC").value.replace(/\D/g, "") }).then(store).then(done).catch(e => err(e.message)); };
  }
  // a magic link lands with #access_token=…: keep the session, restore the page's own hash
  (function fromLink() { const h = location.hash; if (!/access_token=/.test(h)) return;
    const q = new URLSearchParams(h.slice(1)); store({ access_token: q.get("access_token"), refresh_token: q.get("refresh_token"), expires_in: q.get("expires_in"), user: { email: "" } });
    history.replaceState(null, "", location.pathname + location.search + "#mission"); })();
  async function start() {
    const t = await token();
    if (t) { if (!sess.email) { try { const u = await fetch(URL0 + "/auth/v1/user", { headers: { apikey: KEY, Authorization: "Bearer " + t } }).then(r => r.json()); sess.email = (u.email || "").toLowerCase(); save(sess); } catch (e) {} } signedIn(sess); }
    else if (document.body) gate(); else document.addEventListener("DOMContentLoaded", gate);
  }
  start();

  /* ---------------- IBKR through the Phoenix Bridge ---------------- */
  async function bridgeAlive() { try { const s = await rpc("ibkr_bridge_status", {}); return !!(s && s.alive); } catch (e) { return false; } }
  async function callIb(tool, input) {
    if (!READ_TOOLS.includes(tool)) throw { code: "blocked_locally", message: "Tool " + tool + " is not on the read-only list" };
    const id = await rpc("ibkr_request", { p_tool: tool, p_input: input || {} });
    const t0 = Date.now(); let wait = 250;
    while (Date.now() - t0 < 40000) {
      await new Promise(r => setTimeout(r, wait)); wait = Math.min(1200, wait * 1.4);
      const r = await rpc("ibkr_result", { p_id: id });
      if (r && r.status === "done") return r.result;
      if (r && r.status === "error") throw { code: "tool_error", message: r.error || "IBKR error" };
    }
    throw { code: "bridge_timeout", message: "The Phoenix Bridge did not answer: is the computer next to IBKR's Gateway on?" };
  }
  const mcpShim = {
    async callTool(server, tool, input) { if (server !== IB_SERVER) throw { code: "server_not_connected", message: server + " is not available on this site" };
      return { payload: await callIb(tool, input) }; },
    watchTool(server, tool, input, handler, opts) { let stop = false, timer = null; const every = Math.max(30000, (opts && opts.refetchInterval) || 60000);
      const tick = () => { if (stop) return; this.callTool(server, tool, input).then(r => { if (!stop) handler({ type: "data", result: { payload: r.payload, cache: { storedAt: Date.now() } } }); })
        .catch(e => { if (!stop) handler({ type: "error", error: e }); }).finally(() => { if (!stop) timer = setTimeout(tick, document.hidden ? every * 3 : every); }); };
      tick(); return () => { stop = true; clearTimeout(timer); }; },
    async listTools() { return READ_TOOLS.map(name => ({ server: IB_SERVER, name })); }
  };

  /* ---------------- per-person storage, shaped like the artifact database ---------------- */
  function docRef(path) {
    const em = () => (sess && sess.email) || "";
    const snap = row => ({ exists: !!row, data: () => row ? row.data : undefined, metadata: { fromCache: false, hasPendingWrites: false } });
    const get = async () => { const r = await rest("terminal_kv?select=data&email=eq." + encodeURIComponent(em()) + "&path=eq." + encodeURIComponent(path)); return snap(r && r[0]); };
    const subs = new Set();
    return { path, get,
      async set(data) { await rest("terminal_kv?on_conflict=email,path", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ email: em(), path, data, updated_at: new Date().toISOString() }) }); subs.forEach(f => f(snap({ data }))); },
      onSnapshot(next, error) { subs.add(next); get().then(next).catch(e => error && error(e)); return () => subs.delete(next); } };
  }
  const dbShim = { doc: p => docRef(p), collection: c => ({ doc: id => docRef(c + "/" + id) }) };
  const userShim = { id: async () => ((sess && sess.email) || "me").replace(/[^a-z0-9]/gi, "_") };

  /* ---------------- what the terminal sees ---------------- */
  window.PX_STANDALONE = { supaUrl: URL0, supaKey: KEY, token };
  window.claude = { use: async name => {
    await ready;
    if (name === "mcp") return (await bridgeAlive()) ? mcpShim : null;
    if (name === "db") return dbShim;
    if (name === "user") return userShim;
    return null; } };

  /* ---------------- notifications and account (shown in More) ---------------- */
  const b64 = s => { s = (s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/"); const r = atob(s), a = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; };
  let swReg = null;
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(r => { swReg = r; }).catch(() => {}); });
    navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.px === "open" && e.data.url) location.href = e.data.url; });
  }
  async function pushOn() {
    if (!("Notification" in window) || !swReg) throw new Error("This browser can't receive notifications here. On iPhone or iPad, add the terminal to the Home Screen and open it from the icon.");
    if (!C.vapidPublic) throw new Error("No notification key in config.js");
    const p = await Notification.requestPermission(); if (p !== "granted") throw new Error("Notifications not allowed (" + p + ")");
    const sub = (await swReg.pushManager.getSubscription()) || await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(C.vapidPublic) });
    await rpc("px_push_subscribe", { p_sub: sub.toJSON(), p_label: (navigator.platform || "device") + " · terminal" });
    try { await rpc("px_push_test", { p_endpoint: sub.endpoint }); } catch (e) {}
    return "Notifications on. A test is on its way."; }
  // Street research files sit in the private "street" bucket: a 10-minute signed link, for signed-in people on the allowlist
  async function signStreet(path) {
    const t = await token(); if (!t) throw new Error("Signed out");
    const r = await fetch(URL0 + "/storage/v1/object/sign/street/" + String(path).split("/").map(encodeURIComponent).join("/"),
      { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 600 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.signedURL) throw new Error(j.message || j.error || ("HTTP " + r.status));
    return URL0 + "/storage/v1" + j.signedURL; }
  function signOut() { const t = sess && sess.access_token; save(null);
    if (t) fetch(URL0 + "/auth/v1/logout", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + t } }).catch(() => {});
    location.reload(); }
  window.PXS = { fn,
    moreHtml: () => `<div class="kick">Account</div><p style="font-size:13.5px;margin:2px 0">Signed in as ${esc((sess && sess.email) || "")}</p>
      <div class="moregrid" style="margin-top:6px"><button data-pxs="push">Notifications on this device</button><button data-pxs="out">Sign out</button></div><p id="pxsMsg" class="mut" style="font-size:12.5px;margin:6px 0 0"></p>`,
    email: () => (sess && sess.email) || "", pushOn, signOut, rpc, signStreet };
  // desktop: an Account button under the theme switch opens the same panel
  function acctButton() { const th = document.getElementById("themeSeg"); if (!th || document.getElementById("pxsAcct")) return;
    const b = document.createElement("button"); b.className = "checks-btn"; b.id = "pxsAcct"; b.textContent = "Account · notifications"; b.style.marginTop = "8px";
    b.onclick = () => { const sh = document.getElementById("sheet"), md = document.getElementById("modal"); if (!sh || !md) return;
      sh.innerHTML = `<h3 id="mTitle">Account</h3>${window.PXS.moreHtml()}<div class="row" style="margin-top:12px"><button id="mClose">Close</button></div>`; md.classList.add("show"); };
    th.insertAdjacentElement("afterend", b); }
  // v32: account lives in Settings now (gear in the side rail); the old Account button is no longer added
  void acctButton;
  document.addEventListener("click", e => { const b = e.target.closest("[data-pxs]"); if (!b) return; const m = document.getElementById("pxsMsg");
    if (b.dataset.pxs === "out") return signOut();
    if (b.dataset.pxs === "push") pushOn().then(t => { if (m) m.textContent = t; }).catch(x => { if (m) m.textContent = x.message || String(x); }); });
})();
