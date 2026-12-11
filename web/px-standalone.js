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
  function gate() {
    const d = document.createElement("div"); d.id = "pxsGate";
    d.innerHTML = `<style>#pxsGate{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#F5F4F0;color:#1D1D1F;font:15px -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;padding:20px}
      #pxsGate .b{width:min(380px,100%);padding:32px 28px 24px;border-radius:24px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.05),0 12px 40px rgba(0,0,0,.08);animation:pxsIn .5s cubic-bezier(.22,.8,.24,1) both}
      @keyframes pxsIn{from{opacity:0;transform:translateY(12px) scale(.98)}}
      #pxsGate .kick{font:500 12.5px inherit;font-family:inherit;color:#6E6E73;margin:0 0 6px}
      #pxsGate h1{font:700 30px -apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif;letter-spacing:-.02em;margin:0 0 6px}
      #pxsGate h1 span{color:#0A66E4}
      #pxsGate p{color:#6E6E73;margin:0 0 20px;font-size:14px;line-height:1.5}
      #pxsGate input{width:100%;box-sizing:border-box;margin:0 0 10px;padding:13px 14px;border-radius:12px;border:1px solid transparent;background:#F2F2F4;color:#1D1D1F;font-size:17px;outline:none;transition:border-color .2s,background .2s}
      #pxsGate input:focus{background:#fff;border-color:#0A66E4;box-shadow:0 0 0 4px rgba(10,102,228,.12)}
      #pxsGate button{width:100%;padding:13px;border-radius:999px;border:0;background:#0A66E4;color:#fff;font-weight:600;font-size:16px;margin:6px 0 8px;cursor:pointer;transition:transform .12s,background .2s}
      #pxsGate button:active{transform:scale(.97)}
      #pxsGate button.alt{background:#F2F2F4;color:#1D1D1F;font-weight:500;margin-top:0}
      #pxsGate .err{color:#D63B32;font-size:13px;min-height:18px;margin-top:4px}
      #pxsGate .foot{display:flex;align-items:center;gap:6px;justify-content:center;color:#8E8E93;font-size:12.5px;margin-top:14px}
      #pxsGate .foot i{width:6px;height:6px;border-radius:50%;background:#1F8F4E}
      @media(prefers-color-scheme:dark){#pxsGate{background:#000;color:#F5F5F7}#pxsGate .b{background:#1C1C1E;box-shadow:none}#pxsGate input,#pxsGate button.alt{background:#2C2C2E;color:#F5F5F7}#pxsGate input:focus{background:#1C1C1E}#pxsGate button{background:#3B8BFF}#pxsGate h1 span{color:#3B8BFF}}</style>
      <div class="b"><div class="kick">Members\u2019 terminal</div><h1>Phoenix<span>.</span></h1><p>Sign in with the e-mail Phoenix knows you by. Read-only: no order can be sent from here.</p>
      <input id="pxsE" type="email" autocomplete="username" placeholder="E-mail" value="${esc((sess && sess.email) || "")}">
      <input id="pxsP" type="password" autocomplete="current-password" placeholder="Password">
      <button id="pxsGo">Sign in</button><button class="alt" id="pxsCode">E-mail me a sign-in code instead</button>
      <div id="pxsCodeRow" style="display:none"><input id="pxsC" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code"><button id="pxsVer">Sign in with the code</button></div>
      <div class="err" id="pxsErr"></div><div class="foot"><i></i>Read-only \u00b7 private to Phoenix members</div></div>`;
    document.body.appendChild(d);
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
