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
  /* 23 Dec 2026 · signed-out page: the market as terrain. Each full-screen landscape has a giant number standing inside it, partly hidden behind the scenery;
     it counts to its value and rises as you scroll. Pictures are free to use (credits: web/landing/CREDITS.txt and the page's footer). Every level and
     amount here is invented: never put real Phoenix levels or holdings on this page. Sign-in lives in a sheet; its ids (pxsE, pxsP, …) are used below. */
  const PXMARK = `<svg viewBox="170 170 684 684" aria-hidden="true"><path d="M201 421.4L363 365.2V565.2L201 621.4Z" fill="#e78977" stroke="#e78977" stroke-width="22" stroke-linejoin="round"></path><path d="M431 351.1L593 294.9V801L431 801Z" fill="#e56160" stroke="#e56160" stroke-width="22" stroke-linejoin="round"></path><path d="M661 280.8L823 224.6V424.6L661 480.8Z" fill="#c8395a" stroke="#c8395a" stroke-width="22" stroke-linejoin="round"></path></svg>`;
  const LAND_CSS = `#pxsGate :where(main,section,header,div,img,span,label,details,summary){margin:0;padding:0;border:0;max-width:none;min-height:0;background:none;box-shadow:none;border-radius:0;float:none} #pxsGate :where(main,section){display:block;width:auto} #pxsGate main{margin:0!important;padding:0!important;max-width:none!important} #pxsGate :where(h1,h2,p,button,input,label,summary,span){letter-spacing:inherit;text-transform:none;color:inherit;text-shadow:none}

@font-face{font-family:PxCaslon;src:url(landing/caslon-condensed-bold.woff) format("woff");font-weight:700;font-display:swap}
#pxsGate{--g:clamp(20px,5vw,72px);--se:PxCaslon,Georgia,serif;color:#111;font:18px/1.42 "Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;position:fixed;inset:0;z-index:9999;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;background:#fff;color-scheme:light;text-align:left;letter-spacing:normal} #pxsGate *{box-sizing:border-box;min-width:0} #pxsGate :where(h1,h2,p){margin:0;padding:0} #pxsGate button{font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent} #pxsGate :focus-visible{outline:3px solid #1557C8;outline-offset:3px}
#pxsGate .pl-btn{border:0;border-radius:999px;min-height:46px;padding:0 22px;font-weight:700;font-size:16px;background:#111;color:#fff} #pxsGate .pl-btn:disabled{opacity:.45}
#pxsGate .pl-nav{position:absolute;z-index:6;top:0;left:0;right:0;display:flex;align-items:center;padding:calc(12px + env(safe-area-inset-top,0px)) var(--g) 0;color:#101426} #pxsGate .pl-logo{display:flex;align-items:center;gap:9px;font-size:18px;font-weight:700;letter-spacing:-.02em;margin-right:auto} #pxsGate .pl-logo svg{width:34px;height:34px;border-radius:8px;background:#fff1e8}
#pxsGate .pl-hr{position:relative;overflow:hidden;min-height:100vh;min-height:max(100svh,600px);background:var(--bg);color:var(--ink)}
#pxsGate .pl-tx{position:relative;z-index:5;padding:clamp(40px,7.5vh,84px) var(--g) 0} #pxsGate #pl-dune .pl-tx{padding-top:calc(clamp(80px,12vh,130px) + env(safe-area-inset-top,0px))}
#pxsGate h1,#pxsGate h2{font-family:var(--se);font-weight:700;font-size:clamp(44px,12.6vw,62px);line-height:.94;letter-spacing:-.022em;text-wrap:balance} #pxsGate .pl-tx p{margin-top:13px;max-width:25em;text-wrap:pretty} #pxsGate .pl-tx .pl-btn{margin-top:20px;min-height:54px;padding:0 30px;font-size:18px;background:#fff;color:#111}
#pxsGate .pl-land{position:absolute;left:0;right:0;bottom:var(--dy,0px);height:max(var(--h),calc(100vw/var(--ar)))} #pxsGate .pl-land img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;object-position:var(--fx) 100%;display:block} #pxsGate .pl-land .pl-fg{transform-origin:50% 100%;will-change:transform} #pxsGate .pl-land .pl-sk{-webkit-mask:linear-gradient(transparent,#000 var(--mk,30%));mask:linear-gradient(transparent,#000 var(--mk,30%))}
#pxsGate .pl-num{position:absolute;left:0;right:0;bottom:var(--b);height:.79em;display:flex;justify-content:center;font:700 var(--n)/.79em var(--se);color:var(--nc);white-space:nowrap;will-change:transform} #pxsGate .pl-num span{width:.4925em;text-align:center;flex:none} #pxsGate .pl-num .pl-c{width:.215em} #pxsGate .pl-num .pl-m{width:.83em}
#pxsGate #pl-rome .pl-num{justify-content:flex-end;right:4vw} #pxsGate #pl-wren .pl-num{justify-content:flex-end;right:10vw} #pxsGate #pl-rome .pl-land .pl-sk{-webkit-mask:none;mask:none}
#pxsGate #pl-dune{background:linear-gradient(#8DA5E2,#B4C9F7 58%,#C9D3EE)} #pxsGate #pl-wren{background:url(landing/wren-sky.webp) 0 0/100% 100%} #pxsGate #pl-wave .pl-fg{animation:sea 5.5s ease-in-out infinite alternate} @keyframes sea{from{translate:-1.2% .8%;rotate:-.5deg}to{translate:1.2% 1.6%;rotate:.5deg}}
#pxsGate .pl-bird{position:absolute;left:50%;bottom:var(--b);width:min(74vw,520px);margin-left:calc(min(74vw,520px)/-2);will-change:transform} #pxsGate .pl-bird svg{display:block;width:100%;height:auto;fill:#F07C1C}
#pxsGate .pl-sig{position:absolute;left:50%;top:27%;width:0;height:0} #pxsGate .pl-sig i{position:absolute;width:104vw;height:104vw;left:-52vw;top:-52vw;border-radius:50%;border:2px solid #F08A24;opacity:0;animation:sig 5.4s linear infinite} #pxsGate .pl-sig i+i{animation-delay:1.8s} #pxsGate .pl-sig i+i+i{animation-delay:3.6s} @keyframes sig{0%{transform:scale(.2);opacity:0}15%{opacity:.6}100%{transform:scale(1);opacity:0}}
#pxsGate #pl-dune{--ar:1.5;--h:62svh;--fx:19%;--n:43vw;--b:42%;--bg:#8FA9E6;--ink:#101426;--nc:#fff}
#pxsGate #pl-alps{--ar:1.5;--h:62svh;--fx:50%;--n:60vw;--b:55%;--bg:#A9B1B6;--ink:#111;--nc:#C4221A}
#pxsGate #pl-rome{--ar:1.778;--h:100%;--fx:76%;--n:46vw;--b:33%;--bg:#0D4A63;--ink:#fff;--nc:#fff}
#pxsGate #pl-lake{--ar:1.778;--h:62svh;--fx:40%;--n:43vw;--b:65%;--bg:#5F97D8;--ink:#0B1220;--nc:#0C2350}
#pxsGate #pl-wave{--ar:1.778;--h:58svh;--fx:100%;--n:43vw;--b:76%;--bg:#A3C5C8;--ink:#0B1840;--nc:#C8261C}
#pxsGate #pl-dish{--ar:1.775;--h:56svh;--fx:50%;--n:34vw;--b:79%;--bg:#303030;--ink:#fff;--nc:#F08A24}
#pxsGate #pl-wren{--ar:1.778;--h:62svh;--fx:35%;--n:76vw;--b:41%;--bg:#DCE2EC;--ink:#111;--nc:#111}
#pxsGate #pl-mesa{--ar:1.51;--h:62svh;--fx:22%;--n:0vw;--b:42%;--bg:#0A4A6C;--ink:#fff;--nc:#EE7A1C}
#pxsGate #pl-alps .pl-sk{height:70%} #pxsGate #pl-lake .pl-sk{height:66%} #pxsGate #pl-wave .pl-sk{height:40%;--mk:60%} #pxsGate #pl-mesa .pl-sk{height:50%;--mk:44%} #pxsGate #pl-dish .pl-sk{--mk:16%}
#pxsGate .pl-ask{background:#fff;padding:clamp(64px,11vh,120px) var(--g) clamp(50px,8vh,90px)} #pxsGate .pl-in{max-width:980px;margin:0 auto} #pxsGate .pl-ask h2{font-size:clamp(34px,4.6vw,60px);letter-spacing:-.04em;line-height:1.05;margin-bottom:26px} #pxsGate details{border-top:1px solid #d4d4d4} #pxsGate .pl-ask summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:1fr 24px;gap:16px;align-items:center;padding:17px 0;font-weight:700;font-size:clamp(18px,1.7vw,22px);letter-spacing:-.012em} #pxsGate summary::-webkit-details-marker{display:none} #pxsGate .pl-ask summary::after{content:"+";font-size:28px;font-weight:400;line-height:1;text-align:center;transition:transform .25s} #pxsGate details[open] summary::after{transform:rotate(45deg)} #pxsGate details p{padding:0 40px 22px 0;max-width:42em;color:#444}
#pxsGate footer{background:#fff;padding:0 var(--g) calc(36px + env(safe-area-inset-bottom,0px));font-size:14px;color:#5e5e5e} #pxsGate footer details{border:0;margin-top:6px} #pxsGate footer summary{cursor:pointer;padding:10px 0;list-style:revert} #pxsGate footer details p{padding:0;max-width:64em;color:inherit}
#pxsGate .pl-sh{position:fixed;inset:0;z-index:40;display:none;place-items:end center;background:rgba(0,0,0,.5)} #pxsGate .pl-sh.pl-open{display:grid} #pxsGate .pl-sb{position:relative;width:min(440px,100%);background:#fff;border-radius:20px 20px 0 0;padding:32px 26px calc(26px + env(safe-area-inset-bottom,0px));animation:lpU .35s cubic-bezier(.2,.9,.3,1) both} @keyframes lpU{from{transform:translateY(40px)}} #pxsGate .pl-sb>svg{width:56px;height:56px;margin-left:-3px;display:block;margin-bottom:12px} #pxsGate .pl-sb h2{font-size:30px;letter-spacing:-.03em} #pxsGate .pl-sb p{color:#5e5e5e;margin:6px 0 18px} #pxsGate .pl-sb label{display:grid;gap:6px;font-size:15px;color:#5e5e5e;margin-bottom:12px} #pxsGate .pl-sb input{font:17px/1.2 "Helvetica Neue",Helvetica,Arial,sans-serif;padding:14px;border-radius:10px;border:1px solid #c8c8c8;width:100%;background:#f1f1f1} #pxsGate .pl-sb .pl-btn{width:100%;margin-top:6px} #pxsGate .pl-x{position:absolute;right:10px;top:10px;width:44px;height:44px;border:0;background:none;font-size:24px!important;color:#5e5e5e}
#pxsGate .pl-ask h2,#pxsGate .pl-sb h2{letter-spacing:-.02em;line-height:1} #pxsGate .pl-sb h2{font-size:42px}
@media(min-width:640px){#pxsGate .pl-sh{place-items:center;padding:20px} #pxsGate .pl-sb{border-radius:20px} #pxsGate h1,#pxsGate .pl-tx h2{font-size:clamp(60px,6.8vw,116px)} #pxsGate{font-size:20px}}
@media(min-width:900px) and (min-aspect-ratio:1/1){#pxsGate h1,#pxsGate .pl-tx h2{font-size:clamp(56px,5.9vw,104px)} #pxsGate .pl-tx{max-width:calc(var(--g) + 44vw);padding-top:clamp(36px,6.5vh,72px)} #pxsGate .pl-tx p{max-width:21em} #pxsGate #pl-dune .pl-tx{padding-top:clamp(84px,12vh,130px)}
#pxsGate #pl-dune{--n:19vw;--b:32%} #pxsGate #pl-dune .pl-num{justify-content:flex-end;right:3.5vw}
#pxsGate #pl-alps{--n:25vw;--b:55%;--dy:-20vh} #pxsGate #pl-alps .pl-num{justify-content:flex-end;right:9vw}
#pxsGate #pl-rome{--n:21vw;--b:26%;--fx:60%} #pxsGate #pl-rome .pl-num{right:5vw} #pxsGate #pl-rome .pl-tx{margin-left:57vw;max-width:42vw}
#pxsGate #pl-lake{--n:20vw;--b:55%;--dy:-15vh} #pxsGate #pl-lake .pl-num,#pxsGate #pl-wave .pl-num{justify-content:flex-end;right:7vw}
#pxsGate #pl-wave{--n:20vw;--b:74%;--dy:-16vh} #pxsGate #pl-wave .pl-tx{max-width:none}
#pxsGate #pl-dish{--n:18vw;--b:76%;--dy:-24vh} #pxsGate #pl-dish .pl-tx{max-width:none} #pxsGate #pl-dish .pl-sig i{width:80vw;height:80vw;left:-40vw;top:-40vw}
#pxsGate #pl-wren{--n:40vw;--b:42%} #pxsGate #pl-wren .pl-num{right:35vw} #pxsGate #pl-wren .pl-tx{margin-left:62vw;max-width:37vw}
#pxsGate #pl-mesa{--b:43%;--dy:-10vh} #pxsGate .pl-bird{left:52%;width:32vw;margin-left:-16vw}}
@media(prefers-reduced-motion:reduce){#pxsGate *{transition:none!important;animation:none!important}}
#pxsGate .pl-sb .pl-alt{background:#ececec;color:#111} #pxsGate .pl-sb input{color:#111} #pxsGate .pl-sb #pxsCodeRow{margin-top:16px} #pxsGate .pl-err{color:#B3201A;font-size:15px;min-height:22px;margin-top:10px} #pxsGate .pl-sb{max-height:100%;overflow-y:auto}
html.pxs-out,html.pxs-out body{background:#8DA5E2} html.pxs-out .app{visibility:hidden}
.pxs-edge{position:fixed;left:0;right:0;height:12px;z-index:10000} #pxsEdgeT{top:-7px} #pxsEdgeB{bottom:-7px} @media(min-width:900px) and (min-aspect-ratio:1/1){.pxs-edge{display:none}}
`;
  /* The colour at 13 heights of every landscape, top to bottom. iPhones (Safari 26 and later) ignore theme-color and copy the bars' colour from
     the element that touches the screen's top and bottom edge, so two thin strips carry these while you scroll. */
  const EDGE = {"pl-dune": "8da5e2 93aae5 98afe8 9eb5eb a3baee a9bff1 afc4f4 b4c9f7 b8c8f0 ed8042 f2762f a93910 b43a0d",
    "pl-alps": "a9b1b6 a9b1b6 a9b1b6 a9b1b6 a9b1b6 a3aeb3 babcbe b6b5b3 746b62 4c413a a8a39f 89807a 211814",
    "pl-rome": "3e97b6 4098b8 4497b3 4495b1 4b97b1 599bb4 98b6c3 98b6c1 8cb0bc 97abb2 7197a6 c0c2c0 8a8b88",
    "pl-lake": "5f97d8 5f97d8 5f97d8 5f97d8 5f97d8 6498d7 80a9dc 90add6 5c657e 323e59 272928 2f3c48 616f79",
    "pl-wave": "a3c5c8 a3c5c8 a3c5c8 a3c5c8 a3c5c8 a3c5c8 a8c7c4 6e96b3 161b48 335681 417299 1f568e 498cb4",
    "pl-dish": "303030 303030 303030 303030 303030 303030 393939 a5a5a5 b9b9b9 adadad 080808 0a0a0a 0f0f0f",
    "pl-wren": "d7dee5 d9dfe5 dae0e5 d9dee5 d7dee4 d5dce3 d2d9e1 c9d0d7 c0bbb4 c5b7ab 87776a 7b6e63 887c72",
    "pl-mesa": "0a4a6c 0a4a6c 0a4a6c 0a4a6c 0a4a6c 095074 4d8dae 9bb4c4 c78b6d 594d45 634d44 c57a5c ae7359"};
  function gate() {
    const d = document.createElement("div"); d.id = "pxsGate";
    d.innerHTML = `<style>${LAND_CSS}</style><main><section class="pl-hr" id="pl-dune"><header class="pl-nav"><span class="pl-logo">${PXMARK.replace("170 170 684 684","64 64 896 896")}<span>Terminal</span></span><button class="pl-btn" type="button" data-signin>Sign in</button></header><div class="pl-tx"><h1>The market has terrain. Here’s the map.</h1><p>Phoenix surveys 6,800 stocks every night, so you know the ground before you move.</p></div><div class="pl-land"><div class="pl-num" data-t="6800" data-a="5120" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/dune.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-alps"><div class="pl-tx"><h2>Here’s where it gets steep.</h2><p>Resistance. Apple has been turned back around 345 before.</p></div><div class="pl-land"><img class="pl-sk" src="landing/alps-sky.webp" alt="" decoding="async"><div class="pl-num" data-t="345" data-a="301" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/alps.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-rome"><div class="pl-tx"><h2>Here’s what holds.</h2><p>Support. Buyers have stepped into Apple around 330 before.</p></div><div class="pl-land"><img class="pl-sk" src="landing/rome-sky.webp" alt="" decoding="async" loading=lazy><div class="pl-num" data-t="330" data-a="359" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/rome.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-lake"><div class="pl-tx"><h2>Calm water.</h2><p>The S&amp;P 500, one point above the gamma flip. Moves tend to stay small.</p></div><div class="pl-land"><img class="pl-sk" src="landing/lake-sky.webp" alt="" decoding="async" loading=lazy><div class="pl-num" data-t="7481" data-a="7620" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/lake.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-wave"><div class="pl-tx"><h2>Two points lower, rough water.</h2><p>Below the flip, every move tends to get bigger.</p></div><div class="pl-land"><img class="pl-sk" src="landing/wave-sky.webp" alt="" decoding="async" loading=lazy><div class="pl-num" data-t="7479" data-a="7620" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/wave.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-dish"><div class="pl-tx"><h2>Hear the big money.</h2><p>When politicians and funds file a purchase, Phoenix picks up the signal.</p></div><div class="pl-land"><img class="pl-sk" src="landing/dish-sky.webp" alt="" decoding="async" loading=lazy><div class="pl-sig"><i></i><i></i><i></i></div><div class="pl-num" data-t="980" data-a="110" data-u="$M" aria-hidden="true"></div><img class="pl-fg" src="landing/dish.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-wren"><div class="pl-tx"><h2>One message. Only if it matters.</h2><p>If a stop is hit, you hear about it. Otherwise Phoenix stays quiet.</p></div><div class="pl-land"><div class="pl-num" data-t="1" data-a="9" data-u="" aria-hidden="true"></div><img class="pl-fg" src="landing/wren.webp" alt="" decoding="async"></div></section><section class="pl-hr" id="pl-mesa"><div class="pl-tx"><h2>Take the map with you.</h2><button class="pl-btn" type="button" data-signin>Sign in</button></div><div class="pl-land"><img class="pl-sk" src="landing/mesa-sky.webp" alt="" decoding="async" loading=lazy><div class="pl-bird">${PXMARK}</div><img class="pl-fg" src="landing/mesa.webp" alt="" decoding="async"></div></section>
<section class="pl-ask" id="pl-ask"><div class="pl-in"><h2>Questions</h2><details><summary>Can it place trades?</summary><p>No. It’s read-only: it can’t place, change or cancel an order at your broker.</p></details><details><summary>How fresh are the prices?</summary><p>The biggest US stocks refresh every minute while New York is open, the rest every 15 minutes. Option prices are about 15 minutes behind. The brief and the levels are written once, before the day starts.</p></details><details><summary>What is the gamma flip?</summary><p>The price where option dealers change sides. Above it they tend to slow the market down, below it they tend to speed it up.</p></details><details><summary>Where do the ideas come from?</summary><p>From written rules, tried on paper first. Every entry, stop and result of the forward tests is in the app, losses included.</p></details><details><summary>Who can use it?</summary><p>It’s invite-only. Your lists, notes and alerts are visible only to you.</p></details><details><summary>Is there an app?</summary><p>Open it on your phone and add it to the Home Screen. It opens full screen and can send notifications.</p></details><details><summary>Is this investment advice?</summary><p>No. It’s research, and a clear way to see it. The decision is yours, and so is the risk.</p></details></div></section></main>
<footer><div class="pl-in"><p>Terminal, made in Milan. The levels, the index value and the $980 million purchase are examples made up for this page. Not investment advice.</p><details><summary>Pictures</summary><p>Every picture is cut out so the number can stand behind the landscape. Sand dune, Colosseum, Lake Sherburne, Japanese wave print and canyon wren: Budgie Backgrounds, public domain (CC0). Dolomites: Benjamin Voros. Radio telescope: Galen Crout. Monument Valley: Jasper van der Meij, edited by Cassidy James. All three from Unsplash.</p></details></div></footer>
<div class="pl-sh" id="pxsSheet" role="dialog" aria-modal="true" aria-labelledby="pxsT"><div class="pl-sb"><button class="pl-x" type="button" id="pxsX" aria-label="Close">&times;</button>${PXMARK}<h2 id="pxsT">Sign in</h2><p>Use the e-mail Phoenix knows you by.</p>
<label>E-mail<input id="pxsE" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc((sess && sess.email) || "")}"></label><label>Password<input id="pxsP" type="password" autocomplete="current-password"></label>
<button class="pl-btn" type="button" id="pxsGo">Sign in</button><button class="pl-btn pl-alt" type="button" id="pxsCode">E-mail me a sign-in code instead</button>
<div id="pxsCodeRow" style="display:none"><label>6-digit code<input id="pxsC" inputmode="numeric" autocomplete="one-time-code"></label><button class="pl-btn" type="button" id="pxsVer">Sign in with the code</button></div>
<div class="pl-err" id="pxsErr" role="alert"></div></div></div>`;
    document.body.appendChild(d);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, cl = v => Math.min(1, Math.max(0, v)), ease = t => 1 - Math.pow(1 - t, 3);
    // the browser bars take the sky's colour while this page is up
    const tc = document.createElement("meta"); tc.name = "theme-color"; tc.content = "#8DA5E2"; document.head.prepend(tc);
    const root = document.documentElement, strip = id => { const e = document.createElement("div"); e.id = id; e.className = "pxs-edge"; e.setAttribute("aria-hidden", "true"); document.body.appendChild(e); return e; };
    root.classList.add("pxs-out"); const eT = strip("pxsEdgeT"), eB = strip("pxsEdgeB"); let edgeAt = 0, edgeTimer = 0, edgeWas = "";
    const rgb = h => [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)), hex = c => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
    const RAMP = {}; for (const k in EDGE) RAMP[k] = EDGE[k].split(" ").map(rgb);
    const colourAt = y => { for (const s of d.querySelectorAll(".pl-hr")) { const r = s.getBoundingClientRect(); if (y < r.top || y >= r.bottom) continue;
      const a = RAMP[s.id], f = (y - r.top) / r.height * (a.length - 1), i = Math.min(a.length - 2, Math.floor(f)), k = Math.min(1, f - i); return a[i].map((v, j) => v + (a[i + 1][j] - v) * k); } return [255, 255, 255]; };
    const edges = () => { edgeTimer = 0; edgeAt = performance.now(); if (!d.isConnected) return; const open = !!d.querySelector(".pl-sh.pl-open"), dim = c => open ? c.map(v => v * .5) : c;
      const t = hex(dim(colourAt(1))), b = open && innerWidth < 640 ? "#ffffff" : hex(dim(colourAt(innerHeight - 1))); if (t + b === edgeWas) return; edgeWas = t + b;
      eT.style.backgroundColor = t; eB.style.backgroundColor = b; root.style.backgroundColor = document.body.style.backgroundColor = d.style.backgroundColor = t;
      tc.content = t; requestAnimationFrame(() => { tc.content = t + "fe"; requestAnimationFrame(() => { if (tc.content === t + "fe") tc.content = t; }); }); };   // Safari looks again when this changes
    const edgeSoon = () => { if (!edgeTimer) edgeTimer = setTimeout(edges, Math.max(0, 120 - (performance.now() - edgeAt))); };
    const scenes = [...d.querySelectorAll(".pl-hr")].map(s => { const e = s.querySelector(".pl-num") || s.querySelector(".pl-bird"), t = e.dataset.t; let c = [];
      if (t) { const u = e.dataset.u || "", f = (u[0] || "") + (+t).toLocaleString("en-US") + (u[1] || ""); e.innerHTML = [...f].map(x => `<span class="${x === "," ? "pl-c" : x === "M" ? "pl-m" : ""}">${x}</span>`).join(""); c = [...e.children].filter(x => /\d/.test(x.textContent)); }
      return { s, e, c, t: +t, a: +e.dataset.a, fg: s.querySelector(".pl-fg"), side: s.id === "pl-rome", sea: s.id === "pl-wave", last: -1 }; });
    const put = (o, v) => { v = Math.round(v); if (v === o.last) return; o.last = v; const x = String(v).padStart(o.c.length, "0"); o.c.forEach((c, i) => { if (c.textContent !== x[i]) c.textContent = x[i]; }); };
    const t0 = performance.now(); let req = 0;
    const frame = now => { req = 0; if (!d.isConnected) return; const H = innerHeight; let more = false;
      scenes.forEach((o, i) => { const r = o.s.getBoundingClientRect(); if (r.bottom < -50 || r.top > H + 50) return; let p;
        if (calm) p = 1; else if (!i) { p = cl((now - t0 - 200) / 1900); if (p < 1) more = true; } else p = cl((H - r.top) / Math.min(H * .88, r.height * .88));
        const k = ease(cl((p - .15) / .85)), out = calm ? 0 : cl(-r.top / r.height);
        if (o.c.length) put(o, o.a + (o.t - o.a) * ease(cl((p - .1) / .84)));
        o.e.style.transform = o.side ? `translate3d(${(-(1 - k) * 105).toFixed(2)}%,0,0)` : `translate3d(0,${((1 - k) * 112 + out * 30).toFixed(2)}%,0)`;
        o.fg.style.transform = `scale(${(o.sea ? 1.07 : 1 + .07 * (1 - k) + .05 * out).toFixed(4)})`; });
      if (more) ask(); };
    const ask = () => { if (!req) req = requestAnimationFrame(frame); };
    d.addEventListener("scroll", ask, { passive: true }); addEventListener("resize", ask); frame(t0); ask();
    d.addEventListener("scroll", edgeSoon, { passive: true }); addEventListener("resize", edgeSoon); edges();
    const $ = id => document.getElementById(id), err = m => { const e = $("pxsErr"); e.textContent = m || ""; e.style.color = /^Code sent/.test(m || "") ? "#087A3E" : ""; }, sheet = $("pxsSheet"); let back = null;
    const openSheet = e => { back = e.currentTarget; sheet.classList.add("pl-open"); d.style.overflowY = "hidden"; edges(); setTimeout(() => d.isConnected && $($("pxsE").value ? "pxsP" : "pxsE").focus(), 60); };
    const closeSheet = () => { sheet.classList.remove("pl-open"); d.style.overflowY = ""; edges(); if (back) back.focus({ preventScroll: true }); };
    d.querySelectorAll("[data-signin]").forEach(b => { b.onclick = openSheet; });
    $("pxsX").onclick = closeSheet; sheet.addEventListener("click", e => { if (e.target === sheet) closeSheet(); });
    d.addEventListener("keydown", e => { if (!sheet.classList.contains("pl-open")) return; if (e.key === "Escape") return closeSheet();
      if (e.key === "Tab") { const f = [...sheet.querySelectorAll("button,input")].filter(x => x.offsetParent), n = f.length - 1; if (e.shiftKey ? document.activeElement === f[0] : document.activeElement === f[n]) { e.preventDefault(); f[e.shiftKey ? n : 0].focus(); } } });
    const done = s => { if (!s) return err("No session in the reply."); removeEventListener("resize", ask); removeEventListener("resize", edgeSoon); clearTimeout(edgeTimer); [tc, eT, eB, d].forEach(x => x.remove());
      root.classList.remove("pxs-out"); root.style.backgroundColor = document.body.style.backgroundColor = ""; signedIn(s); };
    $("pxsGo").onclick = () => { err(""); auth("token?grant_type=password", { email: $("pxsE").value.trim(), password: $("pxsP").value }).then(store).then(done).catch(e => err(e.message)); };
    $("pxsP").onkeydown = e => { if (e.key === "Enter") $("pxsGo").click(); };
    $("pxsCode").onclick = () => { err(""); const em = $("pxsE").value.trim(); if (!em) return err("Type your e-mail first.");
      auth("otp?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { email: em, create_user: true })
        .then(() => { $("pxsCodeRow").style.display = "block"; err("Code sent. Check your e-mail."); }).catch(e => err(e.message)); };
    $("pxsC").onkeydown = e => { if (e.key === "Enter") $("pxsVer").click(); };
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
    navigator.serviceWorker.addEventListener("message", e => { if (!(e.data && e.data.px === "open" && e.data.url)) return;
      // the app is already open: go to the page without loading everything again
      try { const u = new URL(e.data.url, location.origin), p = u.searchParams.get("pane"); window.PX_TAPPED = Date.now();
        location.hash = p === "mmetest" ? "#tests" : p === "options" ? "#options" : u.hash || "#mission"; } catch (x) { location.href = e.data.url; } });
  }
  async function pushOn() {
    if (!("Notification" in window) || !swReg) throw new Error("This browser can't receive notifications here. On iPhone or iPad, add the terminal to the Home Screen and open it from the icon.");
    if (!C.vapidPublic) throw new Error("No notification key in config.js");
    const p = await Notification.requestPermission(); if (p !== "granted") throw new Error("Notifications not allowed (" + p + ")");
    const sub = (await swReg.pushManager.getSubscription()) || await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(C.vapidPublic) });
    await rpc("px_push_subscribe", { p_sub: sub.toJSON(), p_label: (navigator.platform || "device") + " · terminal" });
    try { await rpc("px_push_test", { p_endpoint: sub.endpoint }); } catch (e) {}
    return "Notifications on. A test is on its way."; }
  // this device's real state: "on", "off", "denied" (blocked in the browser) or "no" (this browser can't)
  async function pushState() { if (!("Notification" in window) || !("PushManager" in window) || !swReg) return "no"; if (Notification.permission === "denied") return "denied";
    const sub = await swReg.pushManager.getSubscription(); return sub && Notification.permission === "granted" ? "on" : "off"; }
  async function pushOff() { const sub = swReg && await swReg.pushManager.getSubscription(); if (sub) { await rpc("px_push_unsubscribe", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); } return "Notifications are off on this device."; }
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
    email: () => (sess && sess.email) || "", pushOn, pushOff, pushState, signOut, rpc, signStreet };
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
