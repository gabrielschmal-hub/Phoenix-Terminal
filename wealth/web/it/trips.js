/* Phoenix: "Your budgets" and trips (tp-, bd-). Loaded after the main script in index.html and uses its functions.
   A trip is kept apart from every budget. Two ways in: your account, or the trip's private link (#t=…), which gives a guest
   a key for that one trip, kept on their device. The database checks every call again (sql/006_trips.sql). */
"use strict";
const TP = { list: null, t: null, id: null, link: null, peek: null, err: "", up: "", X: null };
const TP_KEYS = "phoenix.wealth.trips", TP_RTA = "phoenix.wealth.rta", TP_PEND = "phoenix.wealth.tripLink", TP_ME = "phoenix.wealth.tripMe", TP_ASK = "phoenix.wealth.tripAsked", TP_OWN = "phoenix.wealth.ownAsked";
const TP_PHOTOS = [["sea", "Mare"], ["rock", "Montagna"], ["city", "Città"], ["market", "Mercato"], ["dunes", "Deserto"], ["", "Senza foto"]];
const tpStore = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (_) { return d; } };
const tpKeep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
const tpGuest = () => S.mode === "guest", tpKey = id => tpGuest() ? (tpStore(TP_KEYS, {})[id] || {}).key || "" : null;
/* A guest on the way to an account: which trip and which name in it. Kept for this tab only. */
/* the trip somebody is taking along into an account; after asking for one, it waits on this device until their personal link is opened */
const tpPend = () => { try { const o = JSON.parse(sessionStorage.getItem(TP_ME)); return o || (S.invite || S.askedIn ? tpStore(TP_ASK, null) : null); } catch (_) { return null; } }, tpPendSet = o => { try { o ? sessionStorage.setItem(TP_ME, JSON.stringify(o)) : sessionStorage.removeItem(TP_ME); } catch (_) {} };
const tpHash = () => { const h = location.hash.slice(1).toLowerCase(); return { link: (h.match(/^t=([0-9a-f]{32})$/) || [])[1] || null, id: (h.match(/^trip\/([0-9a-z-]{4,40})$/) || [])[1] || null }; };

document.head.insertAdjacentHTML("beforeend", `<style>
.tp-img{width:46px;height:46px;border-radius:12px;object-fit:cover;flex:none;background:var(--card2)} .tp-av{width:46px;height:46px;border-radius:12px;background:var(--accentT);color:var(--accent);display:grid;place-items:center;font-weight:700;font-size:17px;flex:none} .tp-av.sm{width:34px;height:34px;border-radius:50%;font-size:13px}
.bd-l .li{padding:14px 18px;min-height:72px;color:var(--ink)} .bd-l .t{font-size:16px} .bd-l .s{font-size:13.5px} .tp-r{text-align:right;flex:none;font-weight:600;font-variant-numeric:tabular-nums;font-size:16px} .tp-r small{display:block;font-weight:400;font-size:13px;color:var(--muted)} .tp-r.up{color:var(--green)} .tp-r.dn{color:var(--red)}
.bd-h{font-size:17px;font-weight:700;margin:28px 4px 10px} .bd-h:first-of-type{margin-top:0} .bd-new{display:flex;gap:10px;flex-wrap:wrap;margin-top:22px} .bd-new .btn{min-height:46px;padding:0 22px;font-size:15px}
.tp-back{display:inline-flex;align-items:center;min-height:44px;border:0;background:none;color:var(--accent);font-weight:600;font-size:15px;padding:0 10px 0 0;margin:8px 0 0}
.tp-top{position:relative;height:clamp(170px,26vw,280px);margin-top:4px;border-radius:22px;overflow:hidden} .tp-top img{width:100%;height:100%;object-fit:cover;display:block}
.tp-hd{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin:20px 0 18px} .tp-hd>div{flex:1;min-width:230px} .tp-hd h1{font-size:34px;font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:0;overflow-wrap:anywhere} .tp-hd p{margin:6px 0 0;color:var(--muted);font-size:15px} .tp-hd .row{gap:8px}
.tp-g{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px 24px;align-items:start} .tp-g>*{min-width:0} .tp-g h2{font-size:17px;font-weight:700;margin:0 4px 10px} .tp-g section+section{margin-top:24px}
.tp-me{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px;box-shadow:var(--shadow)} .tp-me b.tp-big{display:block;font-size:28px;letter-spacing:-.02em;font-weight:700;font-variant-numeric:tabular-nums;margin:2px 0 0} .tp-me p{margin:0;color:var(--muted);font-size:14.5px} .tp-me .row{gap:8px;margin-top:14px;flex-wrap:wrap} .tp-me .btn{min-height:42px}
.tp-e .li{color:var(--ink);cursor:pointer;min-height:62px} .tp-e .s{font-size:13px} .tp-e .t{white-space:normal} .tp-day{font-size:13px;color:var(--muted);font-weight:600;padding:12px 18px 2px}
.tp-sp{margin:0 0 6px} .tp-sp .tp-p{display:flex;align-items:center;gap:12px;min-height:50px;border-bottom:1px solid var(--hair);font-size:15px} .tp-sp .tp-p>span:first-of-type{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis} .tp-sp input[type=checkbox]{width:22px;height:22px;accent-color:var(--accent);flex:none;margin:0} .tp-sp .tp-n{font-variant-numeric:tabular-nums;color:var(--muted)} .tp-sp .off{opacity:.5} .tp-sp input.fld{width:112px;text-align:right;font-size:16px}
.tp-st{display:inline-flex;align-items:center;gap:4px} .tp-st button{width:40px;height:40px;border-radius:50%;border:1px solid var(--line2);background:var(--card);font-size:19px;line-height:1;color:var(--ink)} .tp-st b{min-width:22px;text-align:center}
.tp-sum{font-size:14px;color:var(--muted);min-height:22px;margin:8px 0 0} .tp-sum.bad{color:var(--red);font-weight:600}
.tp-ph{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 16px} .tp-ph button{position:relative;height:76px;border-radius:14px;border:2px solid transparent;overflow:hidden;padding:0;background:var(--card2);color:var(--ink);font-weight:600;font-size:13.5px} .tp-ph img{width:100%;height:100%;object-fit:cover;display:block} .tp-ph button[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 2px var(--accentT)}
.tp-top.own img.lo{filter:blur(10px);transform:scale(1.06)} .tp-top .tp-cam{position:absolute;right:12px;bottom:12px;min-height:44px;border:0;border-radius:22px;padding:0 16px;font-weight:600;font-size:14.5px;background:rgba(255,255,255,.94);color:#1d1d1f;box-shadow:0 1px 6px rgba(0,0,0,.18)}
.tp-up{position:relative;width:100%;min-height:52px;display:flex;align-items:center;justify-content:center;gap:10px;margin:0 0 10px;font-size:15.5px;cursor:pointer} .tp-up input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:0} .tp-up:focus-within{outline:2px solid var(--accent);outline-offset:2px} .tp-up svg{width:22px;height:22px;flex:none}
.tp-crop{position:relative;aspect-ratio:2;border-radius:16px;overflow:hidden;background:var(--card2);touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none} .tp-crop:active{cursor:grabbing} .tp-crop:focus-visible{outline:2px solid var(--accent);outline-offset:2px} .tp-crop canvas{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;display:block} .tp-crop.is{touch-action:auto;cursor:default} .tp-crop.is img{width:100%;height:100%;object-fit:cover;display:block}
.tp-zm{display:flex;align-items:center;gap:12px;margin:12px 2px 4px;font-size:14.5px} .tp-zm input{flex:1;min-width:0;height:44px;accent-color:var(--accent)} .tp-cr{display:flex;gap:8px;margin:6px 0 16px;flex-wrap:wrap} .tp-cr .btn{width:auto;flex:1 1 40%;min-height:46px;margin:0;white-space:nowrap;font-size:15px;padding:0 12px} .tp-cr .btn.primary{flex-basis:100%}
.tp-w{display:grid;gap:10px;margin:18px 0} .tp-w .btn{min-height:52px;font-size:16.5px;justify-content:flex-start;text-align:left;padding:0 18px} .tp-join{max-width:520px;margin:0 auto;padding:22px 0 40px} .tp-join h1{font-size:34px;letter-spacing:-.025em;line-height:1.1;margin:20px 0 8px;font-weight:700}
.tp-fin{padding:0 18px 0 0!important} .tp-fin a{flex:1;min-width:0;display:flex;align-items:center;gap:inherit;padding:14px 0 14px 18px;color:inherit;text-decoration:none} .tp-fin .btn{flex:none;min-height:40px} .tp-done{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:15px} .tp-done span{flex:1;min-width:min(100%,300px)} .tp-done .btn,.tp-fin .btn,#gsUp{min-height:40px;display:inline-flex;align-items:center;justify-content:center} .tp-un{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 18px;border-radius:26px} .tp-un button{border:0;background:none;color:inherit;font:inherit;text-decoration:underline;text-underline-offset:3px;min-height:42px;padding:0 12px} .tp-own .row{gap:8px;margin-top:14px;flex-wrap:wrap} .tp-own .btn{min-height:44px}
html.tp-guest .navright>:not(.fl),html.tp-guest #pxlinks{display:none!important} html.tp-guest .navright{margin-left:0} html.tp-guest .pxbrand{pointer-events:none}
.sg4 button{padding-inline:6px} .bl-cam{min-height:64px;justify-content:flex-start;padding:0 18px;margin-bottom:16px;text-align:left;border-radius:18px;background:var(--accentT);border-color:transparent;color:var(--accent)} .bl-cam svg{width:28px;height:28px} .bl-cam small{display:block;font-weight:400;font-size:13px;color:var(--ink);opacity:.72} .bl-h{margin-bottom:2px!important;font-size:22px!important;overflow-wrap:anywhere} .bl-sub{margin:0 0 14px;color:var(--muted);font-size:14.5px} .bl-note{margin:0 0 14px;font-size:14px}
.bl-i{position:relative;padding:12px 0;border-top:1px solid var(--hair)} .bl-i:first-child{border-top:0} .bl-i .grow1,.bl-rest .grow1{flex:1;min-width:0} .bl-i .t{display:block;font-size:16px;line-height:1.25;font-weight:600;overflow-wrap:anywhere} .bl-i .s{display:block;font-size:13px;color:var(--muted);margin-top:2px} .bl-i .tp-r{font-size:15.5px} .bl-n,.bl-me{display:flex;align-items:center;gap:12px;width:100%;border:0;background:none;color:var(--ink);text-align:left;padding:0;min-height:32px;font:inherit} .bl-me{min-height:48px} .bl-c{width:28px;height:28px;border-radius:50%;border:2px solid var(--line2);flex:none;display:grid;place-items:center;transition:background .16s,border-color .16s} .bl-i.on .bl-c{background:var(--accent);border-color:var(--accent)} .bl-i.on .bl-c::after{content:"";width:11px;height:6px;border-left:2.4px solid var(--onAccent);border-bottom:2.4px solid var(--onAccent);transform:translateY(-1.5px) rotate(-45deg)} .bl-q{margin:4px 0 2px 40px}
.bl-p{display:flex;flex-wrap:wrap;gap:8px;margin-top:9px} .bl-a,.bl-all{position:relative;height:42px;border:1px solid var(--line2);background:var(--card);color:var(--muted);font-weight:600;font-size:14.5px;border-radius:21px} .bl-a{width:42px;padding:0} .bl-all{padding:0 14px;font-size:13.5px} .bl-a.on,.bl-all[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--onAccent)} .bl-a i{position:absolute;right:-5px;top:-5px;min-width:19px;height:19px;border-radius:10px;background:var(--ink);color:var(--bg);font-style:normal;font-size:12px;display:grid;place-items:center;border:2px solid var(--card)}
.bl-t{display:flex;gap:4px;overflow-x:auto;margin:0 -22px 4px;padding:2px 18px 12px;scrollbar-width:none;border-bottom:1px solid var(--hair)} .bl-t::-webkit-scrollbar{display:none} .bl-t div{flex:1 0 auto;min-width:74px;max-width:110px;text-align:center;font-size:13px;color:var(--muted)} .bl-t b{display:block;color:var(--ink);font-size:14.5px;font-variant-numeric:tabular-nums} .bl-t span.tp-av{margin:0 auto 5px} .bl-t span.nm{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bl-ed .f{margin-bottom:10px} .bl-add{width:100%;min-height:46px;margin:10px 0 4px} .bl-rest{display:flex;align-items:center;gap:12px;padding:14px 0 4px;border-top:1px solid var(--hair);font-size:15px} .bl-rest small{display:block;color:var(--muted);font-size:13px} .bl-rest b{font-variant-numeric:tabular-nums} .bl-w{margin:20px 0 4px!important} .bl-foot{position:sticky;bottom:calc(-22px - env(safe-area-inset-bottom,0px));margin:16px -22px calc(-22px - env(safe-area-inset-bottom,0px));padding:12px 22px calc(16px + env(safe-area-inset-bottom,0px));background:var(--card);border-top:1px solid var(--line);display:flex;align-items:center;gap:8px;z-index:2} .bl-foot span{flex:1;min-width:0;color:var(--muted);font-size:13px;line-height:1.2} .bl-foot b{display:block;color:var(--ink);font-size:21px;letter-spacing:-.02em;font-variant-numeric:tabular-nums} .bl-foot .btn{min-height:46px} .bl-ask .btn{min-width:92px}
.bl-scan{position:relative;border-radius:16px;overflow:hidden;background:var(--card2);max-height:52vh;display:grid;place-items:center} .bl-scan img{display:block;max-width:100%;max-height:52vh} .bl-scan i{position:absolute;left:0;right:0;top:0;height:34%;background:linear-gradient(180deg,transparent,rgba(242,140,40,.34) 92%,#FFB45C);animation:bls 1.7s cubic-bezier(.5,0,.5,1) infinite alternate} @keyframes bls{from{transform:translateY(-100%)}to{transform:translateY(294%)}} @media (prefers-reduced-motion:reduce){.bl-scan i{animation:none;top:33%}}
.sw{position:relative;overflow:hidden;touch-action:pan-y;-webkit-touch-callout:none} .sw>.li{background:var(--card);z-index:1;touch-action:pan-y;transition:transform .32s cubic-bezier(.2,.9,.25,1);user-select:none;-webkit-user-select:none} .sw>.li:active{transform:none} .sw+.sw::before,.sw+.li::before,.li+.sw::before{content:"";position:absolute;top:0;left:18px;right:18px;height:1px;background:var(--hair);z-index:2}
.sw-a{position:absolute;inset:0 0 0 auto;display:flex;visibility:hidden} .sw.open .sw-a,.sw.mv .sw-a,.sw.hint .sw-a{visibility:visible} .sw-a button{width:84px;border:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#fff;font-size:12.5px;font-weight:600;padding:0 4px;border-radius:0} .sw-a button span{max-width:100%;text-align:center;line-height:1.15} .sw-a svg{width:23px;height:23px;flex:none} .sw-a .b{background:#2563DC} .sw-a .o{background:#B4590B} .sw-a .r{background:#C93329} .sw-a button:focus-visible{outline:3px solid #fff;outline-offset:-5px}
.sw-m{position:absolute;z-index:2;right:6px;top:50%;transform:translateY(-50%);width:36px;height:44px;border:0;border-radius:10px;background:none;color:var(--muted);display:none;align-items:center;justify-content:center;gap:3px} .sw-m i{width:4px;height:4px;border-radius:50%;background:currentColor} .sw-m:hover{background:var(--card2)} .sw.open .sw-m{display:none!important} @media (hover:hover) and (pointer:fine){.sw-m{display:flex} .sw>.li{padding-right:48px!important}} @media (hover:none),(pointer:coarse){.sw-m{display:block;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
.sw-on{display:inline-flex;vertical-align:-2px;margin-left:6px;color:var(--accent)} .sw-on svg{width:15px;height:15px} #sw-t{font:inherit;font-size:16px;resize:none} .btn.danger.go{background:var(--red);border-color:var(--red);color:#fff;justify-content:center;font-weight:600} .tp-w .btn.go,.tp-w .btn.go+.btn{justify-content:center;text-align:center} #bl-t{position:sticky;top:-22px;z-index:2;background:var(--card);margin-inline:-1px;padding:6px 1px 0} .sw-q{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px} .sw-q .btn{min-height:40px} .sw.hint>.li{animation:swh 1.25s cubic-bezier(.3,.8,.3,1)} @keyframes swh{0%,100%{transform:none}38%,55%{transform:translateX(-96px)}} @media (prefers-reduced-motion:reduce){.sw.hint>.li{animation:none}}
.tp-set .li{padding:10px 4px} .tp-set .list{border:0;box-shadow:none;background:none} .tp-set .btn.sm{min-height:36px}
@media (max-width:860px){ .tp-g{grid-template-columns:minmax(0,1fr)} .tp-side{display:contents} .tp-g section+section{margin-top:0} .tp-g .tp-me{order:-1} .tp-hd h1{font-size:30px} .tp-top{height:190px;margin-inline:-6px} }
</style>`);

/* ---------- money and people in a trip ---------- */
function tpMoney(c, cur){ const f = new Intl.NumberFormat(locale(), { useGrouping: "always", style: "currency", currency: cur || TP.t?.currency || "EUR" }).format((c || 0) / 100); return S.hideNow && !tpGuest() ? f.replace(/[\d.,\s\u00a0\u202f]+/g, m => /\d/.test(m) ? "••••" : m) : f; }
const tpNm = (p, t = TP.t, low) => p === t.me ? (low ? say("te") : "Tu") : (t.people.find(x => x.id === p) || {}).name || "Qualcuno";
const tpAv = (p, t = TP.t) => `<span class="tp-av sm" aria-hidden="true">${esc(((t.people.find(x => x.id === p) || {}).name || "?")[0].toUpperCase())}</span>`;
/* Positive: the others owe this person. All balances together are always zero. */
function tpBal(t){ const b = {}; t.people.forEach(p => b[p.id] = 0); for (const i of t.items){ b[i.payer] += i.amount; for (const p in i.split) b[p] -= Number(i.split[p]); } return b; }
/* Dividing an amount into whole cents: weights in, exact parts out. Leftover cents go to the largest remainders,
   and between equals the start rotates with the expense, so the same person doesn't always pay the extra cent. */
function tpDivide(amount, weights, seed = ""){
  const ids = Object.keys(weights).filter(k => weights[k] > 0), W = ids.reduce((s, k) => s + weights[k], 0), out = {}; if (!W) return out;
  let left = amount; const rot = [...seed].reduce((s, c) => s + c.charCodeAt(0), 0) % ids.length;
  const rem = ids.map((k, i) => { const x = amount * weights[k], f = Math.floor(x / W); out[k] = f; left -= f; return { k, r: x - f * W, o: (i - rot + ids.length) % ids.length }; });
  rem.sort((a, b) => b.r - a.r || a.o - b.o); for (let i = 0; i < left; i++) out[rem[i].k]++;
  return out;
}
/* Who pays whom, in as few payments as possible: people are grouped into the most sets that cancel out among themselves
   (exact up to 12 people with a balance), and each set of n settles in n-1 payments. */
function tpSettle(bal){
  const P = Object.entries(bal).filter(([, v]) => v).map(([id, v]) => ({ id, v })), n = P.length, groups = [];
  if (n > 1 && n <= 12){
    const N = 1 << n, sum = new Array(N).fill(0), best = new Int8Array(N), from = new Int8Array(N).fill(-1);
    for (let m = 1; m < N; m++){ const l = 31 - Math.clz32(m); sum[m] = sum[m ^ (1 << l)] + P[l].v; let b = -1; for (let i = 0; i < n; i++) if (m & (1 << i) && best[m ^ (1 << i)] > b){ b = best[m ^ (1 << i)]; from[m] = i; } best[m] = b + (sum[m] === 0 ? 1 : 0); }
    let m = N - 1, g = []; while (m){ if (sum[m] === 0 && g.length){ groups.push(g); g = []; } g.push(P[from[m]]); m ^= 1 << from[m]; } if (g.length) groups.push(g);
  } else if (n) groups.push(P);
  const out = [];
  for (const g of groups){ const a = g.map(x => ({ ...x })); for (;;){ a.sort((x, y) => x.v - y.v); const d = a[0], c = a[a.length - 1]; if (!d || d.v >= 0 || c.v <= 0) break; const v = Math.min(-d.v, c.v); out.push({ from: d.id, to: c.id, amount: v }); d.v += v; c.v -= v; } }
  return out.sort((x, y) => y.amount - x.amount);
}

/* ---------- the trip's photo: one of ours, or your own (sql/010) ---------- */
const tpB64 = s => "data:image/jpeg;base64," + s, tpCov = new Map();       // your own photos stay in memory for this visit only
const tpPic = t => t.small ? `<img class="tp-img" src="${esc(tpB64(t.small))}" alt="">` : t.photo ? `<img class="tp-img" src="landing/${esc(t.photo)}.webp" alt="">` : `<span class="tp-av" aria-hidden="true">${esc(t.name[0].toUpperCase())}</span>`;
const tpTop = (t, edit) => { const b = edit ? `<button class="tp-cam" data-act="tpPhotoOpen">Cambia foto</button>` : "";
  return t.cover ? `<div class="tp-top own" data-cover="${esc(t.cover)}"><img class="lo" src="${esc(tpB64(t.small))}" alt="">${b}</div>` : t.photo ? `<div class="tp-top"><img src="landing/${esc(t.photo)}.webp" alt="">${b}</div>` : ""; };
/* The small copy shows at once, a little blurred; the full one takes its place when it has arrived. */
async function tpCoverIn(t){
  const k = t && t.cover, put = im => { const o = k && document.querySelector(`.tp-top[data-cover="${k}"]>img`); if (o && o !== im) o.replaceWith(im); return !!o; }; if (!k || !document.querySelector(".tp-top[data-cover]")) return;
  if (tpCov.get(k)) return put(tpCov.get(k)); if (tpCov.has(k)) return; tpCov.set(k, null);
  try { const r = await tpCall("pw_trip_photo", { p_trip: t.id, p_key: tpKey(t.id), p_link: TP.link }); if (!r || !r.body) return tpCov.delete(k);
    const im = new Image(); im.alt = ""; im.src = tpB64(r.body); await im.decode(); if (tpCov.size > 6) tpCov.clear(); tpCov.set(r.ver, im); put(im); } catch (_) { tpCov.delete(k); }
}
/* Choosing your own: it is made smaller here, on this device, and drawn again. The frame shows exactly what the others will see. */
const TPC = { c: null, w: 0, h: 0, x: 0, y: 0, z: 1 };
const tpUpBtn = (l, cls = "") => `<label class="btn tp-up ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5a2 2 0 0 1 2-2h2.2l1.5-2.2h5.6l1.5 2.2h2.2a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.8" r="3.6"/></svg>${l}<input type="file" id="tp-file" accept="image/jpeg,image/png,image/webp" aria-label="${l}"></label>`;
function tpOwn(){
  const t = TP.setting ? TP.t : null, el = $("#tp-own"); if (!el) return; el.nextElementSibling.style.display = TPC.c ? "none" : "";
  if (TPC.c){ el.innerHTML = `<div class="tp-crop" id="tp-crop" tabindex="0" role="group" aria-label="La tua foto. Spostala con le frecce."></div><label class="tp-zm">Zoom<input type="range" id="tp-z" min="1" max="4" step="0.01" value="${TPC.z}"></label><p class="muted small" style="margin:0 2px 8px">Trascina la foto per scegliere cosa si vede.</p>
      <div class="tp-cr">${tpUpBtn("Cambia")}<button type="button" class="btn" data-act="tpPhotoBack">Una delle nostre</button>${t ? `<button type="button" class="btn primary" data-act="tpPhotoSave">Salva foto</button>` : ""}</div>`; $("#tp-crop").append(TPC.c); tpHold($("#tp-crop")); tpPut(); }
  else el.innerHTML = t && t.cover ? `<div class="tp-crop is"><img src="${esc(tpCov.get(t.cover)?.src || tpB64(t.small))}" alt="La foto che hai aggiunto"></div><div class="tp-cr" style="margin-top:10px">${tpUpBtn("Cambia")}</div>` : tpUpBtn("Usa una tua foto");
  $("#tp-file").onchange = e => { const f = e.target.files[0]; if (f) tpRead(f); };
}
async function tpRead(f){
  try {
    if (f.size > 60e6) throw 0; const im = new Image(); im.src = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); }); await im.decode().catch(() => { if (!im.complete || !im.naturalWidth) throw 0; });
    const W = im.naturalWidth, H = im.naturalHeight, k = Math.min(1, 2560 / Math.max(W, H)); if (Math.min(W, H) < 40) throw 0;
    const c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, c.width, c.height); im.src = "";
    if (!$("#tp-own")) return; Object.assign(TPC, { c, w: c.width, h: c.height, x: c.width / 2, y: c.height / 2, z: 1 }); tpOwn(); $("#tp-crop").scrollIntoView({ block: "nearest" });
  } catch (_) { const i = $("#tp-file"); if (i) i.value = ""; toast("Questo file non si può aprire come foto. Prova con un JPEG o un PNG."); }
}
/* What the frame shows of the photo: always twice as wide as high, never past an edge. */
function tpSee(){ const w = Math.min(TPC.w, 2 * TPC.h) / TPC.z, h = w / 2; TPC.x = Math.min(TPC.w - w / 2, Math.max(w / 2, TPC.x)); TPC.y = Math.min(TPC.h - h / 2, Math.max(h / 2, TPC.y)); return [TPC.x - w / 2, TPC.y - h / 2, w, h]; }
function tpPut(){ const f = $("#tp-crop"); if (!f || !TPC.c) return; const [x, y, w] = tpSee(), k = f.clientWidth / w; TPC.c.style.transform = `translate(${-x * k}px,${-y * k}px) scale(${k})`; const z = $("#tp-z"); if (z && +z.value !== TPC.z) z.value = TPC.z; }
function tpHold(f){
  const P = new Map(), far = () => { const [a, b] = [...P.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }; let d = 0, z = 1;
  f.onpointerdown = e => { f.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (P.size === 2){ d = far(); z = TPC.z; } };
  f.onpointermove = e => { const p = P.get(e.pointerId); if (!p) return; const k = tpSee()[2] / f.clientWidth / P.size; TPC.x -= (e.clientX - p.x) * k; TPC.y -= (e.clientY - p.y) * k; p.x = e.clientX; p.y = e.clientY; if (P.size === 2 && d) TPC.z = Math.min(4, Math.max(1, z * far() / d)); tpPut(); };
  f.onpointerup = f.onpointercancel = e => { P.delete(e.pointerId); d = 0; };
  f.onkeydown = e => { const s = tpSee()[2] / 20, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (!m) return; e.preventDefault(); TPC.x += m[0]; TPC.y += m[1]; tpPut(); };
  $("#tp-z").oninput = e => { TPC.z = +e.target.value; tpPut(); };
}
/* A JPEG with nothing in it but the picture: phones add notes of their own (camera, colours, sometimes the place). */
function tpBare(url){
  const s = atob(url.split(",")[1]), b = Uint8Array.from(s, c => c.charCodeAt(0)), out = [b.subarray(0, 2)]; let i = 2;
  while (i < b.length && b[i] === 255){ const m = b[i + 1]; if (m === 218){ out.push(b.subarray(i)); break; } const n = 2 + (b[i + 2] << 8 | b[i + 3]); if (!(m >= 225 && m <= 239 || m === 254)) out.push(b.subarray(i, i + n)); i += n; }
  let t = ""; for (const p of out) for (let j = 0; j < p.length; j += 8192) t += String.fromCharCode(...p.subarray(j, j + 8192)); return btoa(t);
}
function tpShot(w, max){ const c = document.createElement("canvas"); c.width = w; c.height = w / 2; const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(TPC.c, ...tpSee(), 0, 0, w, w / 2); let r; for (let q = .84; q > .3; q -= .09){ r = tpBare(c.toDataURL("image/jpeg", q)); if (r.length <= max) return r; } return w > 700 ? tpShot(960, max) : r; }
const tpPhotoUp = id => tpCall("pw_trip_photo_set", { p_trip: id, p_body: tpShot(1280, 300000), p_small: tpShot(240, 15000) });
V26.tpPhotoSave = async (id, v, e, el) => { el.disabled = true; el.textContent = "Salvo…"; try { await tpPhotoUp(TP.t.id); TPC.c = null; closeSheet(); await tpAfter("Foto salvata"); } catch (x){ el.disabled = false; el.textContent = "Salva foto"; toast(tpErr(x)); } };
V26.tpPhotoBack = () => { TPC.c = null; tpOwn(); };
V26.tpPhotoOpen = () => { TP.setting = true; TP.photo = TP.t.photo; TPC.c = null; openSheet(`<h2>Foto del viaggio</h2>${tpPhotos(TP.t.cover ? null : TP.t.photo)}<div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`, tpOwn); };

/* ---------- talking to the database ---------- */
async function tpCall(fn, args = {}){
  if (BACKEND === "demo") return tpDemo(fn, args);
  if (!tpGuest()) return rpc(fn, args);
  const r = await fetch(SUPA.url + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: SUPA.key, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const j = await r.json().catch(() => null); if (!r.ok) throw Object.assign(new Error((j && j.message) || "HTTP " + r.status), { status: r.status, code: j && j.code }); return j;
}
const tpErr = e => e.net || /fetch|network|load failed/i.test(e.message) ? "Nessuna connessione. Non è stato salvato niente; riprova." : (said(e.message) || "Qualcosa è andato storto");
async function tpList(){ if (tpGuest() || (BACKEND !== "supabase" && BACKEND !== "demo")) return; const l = await tpCall("pw_trips"); const was = JSON.stringify(TP.list); TP.list = Array.isArray(l) ? l : []; TP.listErr = false; swNews(); if (JSON.stringify(TP.list) !== was && S.view === "budgets") render(); }
async function tpLoad(id, quiet){
  try {
    const have = TP.t && TP.t.id === id ? TP.t.rev : 0, r = await tpCall("pw_trip_get", { p_trip: id, p_key: tpKey(id), p_rev: have });
    if (TP.id !== id) return; TP.err = "";
    if (r && !r.same){ TP.t = r; tpApply(r); render(); } else if (!quiet) render();
  } catch (e){
    if (TP.id !== id || quiet && e.code !== "42501") return;
    if (e.code === "42501"){ TP.t = null; if (tpGuest()){ const k = tpStore(TP_KEYS, {}); delete k[id]; tpKeep(TP_KEYS, k); TP.err = "Non hai più accesso a questo viaggio. Chiedi un nuovo link a chi te l’ha mandato."; } else TP.err = "Non fai parte di questo viaggio, o è stato eliminato."; }
    else TP.err = "Il viaggio non è raggiungibile. Controlla la connessione."; render();
  }
}
/* After any change: fetch the trip again, bring your own budget up to date, redraw. */
async function tpAfter(msg){ await tpLoad(TP.id); if (!tpGuest()) tpList().catch(() => {}); if (msg) toast(msg); }

/* ---------- which screen ---------- */
function tpTakes(){
  if (tpGuest()) return true; if (S.mode !== "cloud" && S.mode !== "local"){ if (S.mode === "auth"){ TP.list = null; TP.t = null; TP.up = ""; } return false; }
  const up = S.plan?.plan_id || "x"; if (TP.up !== up && !S.old){ TP.up = up; setTimeout(tpUp, 0); }   // not while the figures come from the copy on this device
  return S.view === "budgets" || S.view === "trip";
}
/* Runs once per sign-in and per budget: an invitation waiting, the list of trips, and trips that count in this budget. */
async function tpUp(){
  let p = tpHash().link; try { p = p || sessionStorage.getItem(TP_PEND); sessionStorage.removeItem(TP_PEND); } catch (_) {}
  const me = tpPend(); if (me && S.mode === "cloud"){ tpPendSet(null); S.askedIn = false; tpKeep(TP_ASK, null); S.authUp = undefined; S.authName = S.authAsked = undefined; await tpMoveIn(me); }
  else if (p) tpOpenLink(p); else if (S.view === "trip") tpRoute();
  setTimeout(tpOwnAsk, 1500);
  try { await tpList(); } catch (_) { TP.listErr = true; if (S.view === "budgets") render(); }
  const L = S.meta?.tripLinks || {}; for (const x of TP.list || []) if (L[x.me] && !x.closed && x.id !== TP.id) try { const t = await tpCall("pw_trip_get", { p_trip: x.id, p_key: null, p_rev: 0 }); if (t && t.items && tpApply(t)) render(); } catch (_) {}
}
/* Signed in after being a guest: the trip (and any other this device had open) now belongs to the account. */
async function tpMoveIn(me){
  const keys = tpStore(TP_KEYS, {}); let ok = false;
  for (const id of [me.trip, ...Object.keys(keys).filter(k => k !== me.trip && me.fresh)]) try {
    let link = me.link, who = me.person; if (id !== me.trip){ const t = await rpc("pw_trip_get", { p_trip: id, p_key: keys[id].key, p_rev: 0 }); link = t.link; who = t.me; }
    await rpc("pw_trip_join", { p_link: link, p_person: who, p_name: null }); delete keys[id]; if (id === me.trip) ok = true;
  } catch (_) {}
  tpKeep(TP_KEYS, keys); if (!ok) return tpOpenLink(me.link); go("budgets"); toast(`“${me.title}” ora è nel tuo account`);
}
/* Someone who only has other people's budgets hears once that they can have their own. */
function tpOwnAsk(){
  if (S.mode !== "cloud" || !S.me || !S.plan || S.plans.some(p => p.role === "owner") || tpStore(TP_OWN, 0) || document.querySelector(".sheet")) return; tpKeep(TP_OWN, 1);
  openSheet(`<h2>Vuoi anche un budget tutto tuo?</h2><p>Sei in “${esc(S.plan.name)}”, che è condiviso. Puoi averne anche uno solo per te: non lo vede nessun altro, nemmeno le persone qui.</p><p class="muted small">Puoi iniziarlo più avanti dal nome del budget in alto.</p><div class="actions"><button class="btn" data-act="cancel">Non ora</button><button class="btn primary" data-act="bdNew" data-v="own">Inizia il mio</button></div>`);
}
function tpRoute(){ const h = tpHash(); if (h.link) return tpOpenLink(h.link); if (!h.id) return; if (TP.id !== h.id){ TP.t = null; TP.err = ""; } TP.id = h.id; TP.link = TP.peek = null; tpLoad(h.id); }
async function tpOpenLink(link){
  TP.link = link; TP.peek = null; TP.t = null; TP.id = null; TP.err = ""; S.view = "trip"; render();
  try {
    const p = await tpCall("pw_trip_peek", { p_link: link }); if (TP.link !== link) return;
    if (!p){ TP.err = "Questo link non funziona più. Chiedine uno nuovo a chi te l’ha mandato."; render(); return; }
    if (p.mine || (tpGuest() && tpStore(TP_KEYS, {})[p.id])){ TP.link = null; location.replace("#trip/" + p.id); return; }
    TP.peek = p; render();
  } catch (_){ TP.err = "Il viaggio non è raggiungibile. Controlla la connessione."; render(); }
}
/* Signed out, but holding a link or a key for this trip: open it as a guest. */
function tpGuestStart(){ const h = tpHash(); if (!h.link && !(h.id && tpStore(TP_KEYS, {})[h.id])) return false; S.mode = "guest"; S.view = "trip"; render(); tpRoute(); return true; }
window.addEventListener("hashchange", () => { const h = tpHash(); if (!h.link && !h.id){ if (tpGuest()){ S.mode = "auth"; render(); } return; } if (S.mode === "auth") tpGuestStart(); else if (S.mode !== "loading") tpRoute(); });
const tpIdle = () => document.visibilityState === "visible" && !document.querySelector(".sheet") && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName));
setInterval(() => { if (S.view === "trip" && TP.id && TP.t && BACKEND === "supabase" && tpIdle()) tpLoad(TP.id, true); }, 20000);
document.addEventListener("visibilitychange", () => { if (!tpIdle() || BACKEND !== "supabase") return; if (S.view === "trip" && TP.id && TP.t) tpLoad(TP.id, true); else if (S.mode === "cloud") tpList().catch(() => {}); });

function tpRender(app){
  const g = tpGuest(), fresh = S.lastView !== S.view + (TP.id || ""), y = window.scrollY; S.lastView = S.view + (TP.id || "");
  document.documentElement.classList.toggle("tp-guest", g); if (window.PhoenixLanding) PhoenixLanding.unmount(); auBg(g);
  $("#gsUp").hidden = !(g && TP.t && BACKEND !== "demo"); renderNav(!g); renderSaveState(); const fab = $("#fab"), can = S.view === "trip" && TP.t && !TP.t.closed; fab.hidden = !can; if (can){ fab.dataset.act = "tpNew"; fab.textContent = "+ Spesa"; }
  app.classList.toggle("mo-enter", fresh); if (fresh) setTimeout(() => app.classList.remove("mo-enter"), 1200);
  app.innerHTML = (S.mode === "local" ? `<div class="banner" style="margin-top:18px"><b>Dati di esempio.</b> Una famiglia inventata; le modifiche che fai qui non vengono salvate. <a href="./#signin" style="color:var(--accent);font-weight:600">Accedi</a></div>` : "") + (S.view === "budgets" ? bdView() : tpView());
  tpCoverIn(TP.link ? TP.peek : TP.t); window.scrollTo(0, fresh ? 0 : y); if (S.view === "budgets") swAfter(fresh);
}

/* ---------- your budgets ---------- */
function bdView(){
  const me = S.plan?.plan_id, ready = S.meta && S.meta.settings, seen = tpStore(TP_RTA, {});
  if (ready && me && BACKEND !== "demo"){ seen[me] = { v: budgetFor(curMonth()).rta, c: S.meta.settings.currency }; tpKeep(TP_RTA, seen); }
  const rta = p => p.plan_id === me && ready ? { v: budgetFor(curMonth()).rta, c: S.meta.settings.currency } : seen[p.plan_id];
  const who = p => { if (p.members < 2) return "Solo tu"; const o = p.plan_id === me ? (S.members || []).filter(m => m.user_id !== myUid()).map(m => m.name) : []; return o.length === 1 ? `Tu e ${esc(o[0])}` : `${p.members} persone`; };
  const plans = (S.plans || []).map(p => { const r = rta(p); return swRow("plan", p.plan_id, p.name, p.role === "owner", p.members > 1, `<button class="li" data-act="bdPlan" data-id="${esc(p.plan_id)}"${p.plan_id === me ? ' aria-current="true"' : ""}><span class="tp-av" aria-hidden="true">${esc((p.name || "?")[0].toUpperCase())}</span><span class="grow1"><span class="t">${esc(p.name)}${swBellOn(p.plan_id)}</span><span class="s">${who(p)}${p.plan_id === me ? ", aperto ora" : p.role === "viewer" ? ", solo lettura" : ""}</span></span>${r ? `<span class="tp-r">${tpMoney(r.v, r.c)}<small>da pianificare</small></span>` : ""}</button>`); }).join("");
  const owns = (S.plans || []).some(p => p.role === "owner"), mineRow = canRpc() && S.plans?.length && !owns ? `<button class="li" data-act="bdNew" data-v="own"><span class="tp-av" aria-hidden="true">+</span><span class="grow1"><span class="t">Inizia un budget tuo</span><span class="s">Lo vedrai solo tu</span></span></button>` : "";
  const done = (TP.list || []).filter(t => t.closed), fin = done.map(t => `<div class="li tp-fin"><a href="#trip/${esc(t.id)}">${tpPic(t)}<span class="grow1"><span class="t">${esc(t.name)}</span><span class="s">${t.balance ? `${t.balance > 0 ? "Devi ricevere" : "Devi dare"} ${tpMoney(Math.abs(t.balance), t.currency)}` : t.spent ? `${tpMoney(t.spent, t.currency)}, tutti in pari` : "Nessuna spesa"}</span></span></a><button class="btn sm" data-act="${t.owner ? "tpDrop" : "tpHide"}" data-id="${esc(t.id)}" aria-label="${t.owner ? "Elimina" : "Rimuovi"} ${esc(t.name)}">${t.owner ? "Elimina" : "Rimuovi"}</button></div>`).join("");
  const trips = TP.list === null ? `<div class="li muted">${TP.listErr || S.off || S.old ? "Per i viaggi serve una connessione. Tornano appena sei online." : "Carico…"}</div>` : TP.list.filter(t => !t.closed).map(t => swRow("trip", t.id, t.name, t.owner, t.people > 1, `<a class="li" href="#trip/${esc(t.id)}" draggable="false" style="text-decoration:none">${tpPic(t)}<span class="grow1"><span class="t">${esc(t.name)}${swBellOn(t.id)}</span><span class="s">${t.people} ${t.people === 1 ? "persona" : "persone"}</span></span>${t.balance ? `<span class="tp-r ${t.balance > 0 ? "up" : "dn"}">${tpMoney(Math.abs(t.balance), t.currency)}<small>${t.balance > 0 ? "devi ricevere" : "devi dare"}</small></span>` : `<span class="tp-r"><small>${t.spent ? "In pari" : "Ancora nessuna spesa"}</small></span>`}</a>`)).join("");
  return pageHead("I tuoi budget", "") + `<h2 class="bd-h">Budget</h2><div class="list bd-l">${plans}${mineRow}</div>
    <h2 class="bd-h">Viaggi e gruppi</h2>${trips ? `<div class="list bd-l">${trips}</div>` : fin ? `<div class="panel"><p style="margin:0">Nessun viaggio al momento.</p></div>` : `<div class="panel"><p style="margin:0">Parti con gli amici, o condividi casa? Ognuno aggiunge quello che ha pagato e Phoenix calcola chi deve a chi. Agli amici non serve un account.</p></div>`}${fin ? `<h2 class="bd-h">Finiti</h2><div class="list bd-l">${fin}</div>` : ""}
    <div class="bd-new"><button class="btn primary" data-act="tpMake">Nuovo viaggio o gruppo</button>${BACKEND === "supabase" || BACKEND === "demo" ? `<button class="btn" data-act="bdNew">Nuovo budget</button>${S.plan ? `<button class="btn" data-act="plOpen">Condividi “${esc(S.plan.name)}”</button>` : ""}` : ""}</div>`;
}
/* ---------- swiping a trip or a budget: news, a reminder, delete (sw-) ----------
   A row moves with the finger and rests open or shut. Nothing happens by swiping alone: every action is a button behind the row.
   With a mouse, a keyboard or VoiceOver the same buttons open with "Options". */
const SW_I = { bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/>', off: '<path d="M6 16.500V11c0-1 .200-1.900.600-2.700M9.500 5.600A6 6 0 0 1 18 11v4M4.500 18.500h12M10 21h4M4 4l16 16"/>', tell: '<path d="M4 5.500h16v11h-9l-4.500 3.500v-3.500H4z"/><path d="M8.500 9.500h7M8.500 12.500h4"/>', bin: '<path d="M5 7h14M10 7V4.500h4V7M6.500 7l1 12.500h9l1-12.500M10 10.500v5.500M14 10.500v5.500"/>', out: '<path d="M14 4.500H6v15h8M10 12h10m-3.500-3.500L20 12l-3.500 3.500"/>', send: '<path d="M12 15V4m0 0L8 8m4-4 4 4M5 13v6.500h14V13"/>' };
const swIc = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SW_I[k]}</svg>`;
const swHas = id => (TP.fo || []).includes(id), swBellOn = id => swHas(id) ? `<span class="sw-on" role="img" aria-label="Notifiche attive">${swIc("bell")}</span>` : "";
let SWO = null, SWD = null, swAt = 0;
function swRow(kind, id, name, own, shared, row){
  if (BACKEND !== "supabase" && BACKEND !== "demo" || S.off || S.old) return row; const b = (act, cl, ic, l) => `<button type="button" class="${cl}" data-act="${act}" data-v="${kind}" data-id="${esc(id)}">${swIc(ic)}<span>${l}</span></button>`;
  const send = kind === "trip" || id === S.plan?.plan_id;
  return `<div class="sw" data-sw="${esc(id)}"><div class="sw-a" inert>${shared ? b("swBell", "b", swHas(id) ? "off" : "bell", swHas(id) ? "Silenzia" : "Avvisami") + b("swTell", "o", "tell", "Ricorda") : send ? b("swShare", "b", "send", kind === "trip" ? "Invita" : "Condividi") : ""}${b("swDel", "r", own ? "bin" : "out", own ? "Elimina" : "Esci")}</div>${row}<button type="button" class="sw-m" data-act="swMenu" data-id="${esc(id)}" aria-label="Opzioni per ${esc(name)}"><i></i><i></i><i></i></button></div>`;
}
const swEl = id => [...document.querySelectorAll(".sw")].find(r => r.dataset.sw === id);
function swSet(r, open, now){ if (!r) return; const w = r.firstElementChild.offsetWidth, li = r.children[1]; li.style.transition = now ? "none" : ""; li.style.transform = open ? `translateX(${-w}px)` : ""; r.classList.toggle("open", open); r.classList.toggle("mv", !open); if (!open) setTimeout(() => { if (SWD?.r !== r) r.classList.remove("mv"); }, 360); r.firstElementChild.inert = !open; SWO = open ? r.dataset.sw : SWO === r.dataset.sw ? null : SWO; }
const swShut = () => { if (SWO) swSet(swEl(SWO), false); SWO = null; };
function swAfter(fresh){ if (fresh) SWO = null; else if (SWO) swSet(swEl(SWO), true, true);
  const f = document.querySelector(".sw"); if (fresh && f && matchMedia("(pointer:coarse)").matches && !tpStore("phoenix.wealth.swHint", 0)){ tpKeep("phoenix.wealth.swHint", 1); setTimeout(() => f.isConnected && f.classList.add("hint"), 900); } }   // once per device: the first row shows what's behind it
document.addEventListener("pointerdown", e => { const r = e.target.closest?.(".sw"); if (SWO && SWO !== r?.dataset.sw) swShut(); SWD = null; if (!r || e.pointerType === "mouse" || !e.isPrimary || e.target.closest(".sw-a,.sw-m")) return;
  SWD = { r, li: r.children[1], w: r.firstElementChild.offsetWidth, x: e.clientX, y: e.clientY, from: r.classList.contains("open") ? -r.firstElementChild.offsetWidth : 0, at: 0, go: false, v: 0, t: e.timeStamp, last: e.clientX }; r.classList.remove("hint"); }, { passive: true });
document.addEventListener("pointermove", e => { const d = SWD; if (!d || !e.isPrimary) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (!d.go){ if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; if (Math.abs(dy) > Math.abs(dx)){ SWD = null; return; } d.go = true; d.r.classList.add("mv"); d.li.style.transition = "none"; }
  const dt = e.timeStamp - d.t; if (dt > 0) d.v = .6 * (e.clientX - d.last) / dt + .4 * d.v; d.t = e.timeStamp; d.last = e.clientX;
  let x = d.from + dx; if (x > 0) x = 0; if (x < -d.w) x = -d.w - (-d.w - x) * .25; d.at = x; d.li.style.transform = `translateX(${x}px)`; }, { passive: true });
const swEnd = e => { const d = SWD; SWD = null; if (!d || !d.go) return; swAt = e.timeStamp; if (!d.r.isConnected) return; swSet(d.r, d.v < -.35 ? true : d.v > .35 ? false : d.at < -d.w * .45); };
document.addEventListener("pointerup", swEnd); document.addEventListener("pointercancel", swEnd);
/* letting go isn't a tap, and tapping an open row only closes it */
document.addEventListener("click", e => { const r = e.target.closest?.(".sw"); if (!r || e.target.closest(".sw-a,.sw-m")) return; if (e.timeStamp - swAt < 350 || r.classList.contains("open")){ e.preventDefault(); e.stopPropagation(); if (e.timeStamp - swAt >= 350) swShut(); } }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape" && SWO){ const r = swEl(SWO); swShut(); r?.lastElementChild.focus(); } });
V26.swMenu = id => { const r = swEl(id), open = !r.classList.contains("open"); if (SWO && SWO !== id) swShut(); swSet(r, open); if (open) r.querySelector(".sw-a button").focus({ preventScroll: true }); };
async function swNews(){ if (BACKEND === "demo"){ TP.fo = TP.fo || ["demo-sardinia"]; return; } if (!canRpc()) return; const was = JSON.stringify(TP.fo || []); TP.fo = await rpc("pw_follows", {}).catch(() => TP.fo) || []; if (JSON.stringify(TP.fo) !== was && S.view === "budgets") render(); }
const swName = (kind, id) => kind === "trip" ? tpOf(id)?.name : (S.plans || []).find(p => p.plan_id === id)?.name;
V26.swBell = async (id, kind, e, el) => { const on = !swHas(id), n = swName(kind, id); el.disabled = true;
  try { if (BACKEND !== "demo"){ if (on && !pushIsOn()){ try { localStorage.setItem(PUSH_L, "0"); } catch (_) {} if (!await pushTurn()){ el.disabled = false; return; } } await rpc("pw_follow", { p_kind: kind, p_ref: id, p_on: on }); }
    TP.fo = on ? [...(TP.fo || []), id] : TP.fo.filter(x => x !== id); swShut(); render(); toast(on ? `Ti avviso delle nuove spese in “${n}”` : `Niente più notifiche da “${n}”`); } catch (x){ el.disabled = false; toast(tpErr(x)); } };
V26.swShare = async (id, kind) => { swShut(); if (BACKEND === "demo") return demoOnly(); if (kind === "plan") return V26.plOpen(); try { const t = await tpCall("pw_trip_get", { p_trip: id, p_key: null, p_rev: 0 }); tpSend(`Entra in “${t.name}” per vedere quanto abbiamo speso e aggiungere quello che hai pagato. Non serve un account:`, tpUrl(t)); } catch (x){ toast(tpErr(x)); } };
V26.swDel = async (id, kind) => { swShut(); if (kind === "plan"){ const p = S.plans.find(x => x.plan_id === id); return p.role === "owner" ? V26.plDelete(id) : V26.plLeave(id); }
  const t = (TP.list || []).find(x => x.id === id); if (t.owner) return V26.tpDrop(id);
  openSheet(`<h2>Uscire da “${esc(t.name)}”?</h2><p>Sparisce dalla tua lista. Agli altri resta.</p><div class="actions"><button class="btn" data-act="cancel">Resta</button><button class="btn danger" data-act="swLeave" data-id="${esc(id)}">Esci</button></div>`); };
V26.swLeave = async (id, v, e, el) => { const t = TP.list.find(x => x.id === id); el.disabled = true; try { await tpCall("pw_trip_person", { p_trip: id, p_key: null, p_action: "remove", p_person: t.me, p_name: null }); await tpOut(id); toast("Sei uscito dal viaggio"); } catch (x){ closeSheet(); toast(/part of an expense/.test(x.message) ? "Fai parte di una spesa, quindi non puoi ancora uscire. Quando il viaggio sarà chiuso potrai toglierlo dalla lista." : tpErr(x)); } };
/* A reminder: a notification for those who have them on, a message with the link for everyone else. */
V26.swTell = async (id, kind) => { swShut(); const n = swName(kind, id); let who, t = null;
  try { [who, t] = BACKEND === "demo" ? [tpDemoWho(id), null] : await Promise.all([rpc("pw_remind_who", { p_kind: kind, p_ref: id }), kind === "trip" ? tpCall("pw_trip_get", { p_trip: id, p_key: null, p_rev: 0 }) : null]); } catch (x){ toast(tpErr(x)); return; }
  const list = a => a.length > 3 ? `${a.slice(0, 2).join(", ")} e altri ${a.length - 2}` : a.length > 1 ? a.slice(0, -1).join(", ") + say(" e ") + a.at(-1) : a[0], can = who.filter(w => w.can).map(w => w.name), not = who.filter(w => !w.can).map(w => w.name);
  const q = kind === "trip" ? ["Aggiungi quello che hai pagato", "È ora di pareggiare i conti", "Tocca sul conto quello che hai preso"] : ["Aggiungi quello che hai speso oggi", "Guardiamo il budget questo fine settimana"];
  TP.rm = { id, kind, url: t ? tpUrl(t) : "" };
  openSheet(`<h2>Ricorda agli altri</h2><p class="muted" style="margin:-8px 0 14px">${esc(n)}</p><div class="sw-q" role="group" aria-label="Promemoria pronti">${q.map(x => `<button type="button" class="btn sm" data-act="swQuick">${x}</button>`).join("")}</div>
    <label class="f">Il tuo promemoria<textarea id="sw-t" rows="2" maxlength="160">${q[0]}</textarea></label>
    <p class="muted small">${can.length ? `Riceve una notifica: ${esc(list(can))}.` : ""}${not.length ? ` Solo con un messaggio: ${esc(list(not))}.` : ""}</p>
    <div class="actions">${not.length || !can.length ? `<button class="btn${can.length ? "" : " primary"}" data-act="swMsg">Invia come messaggio</button>` : ""}${can.length ? `<button class="btn primary" data-act="swSend">Invia notifica</button>` : ""}</div>`); };
V26.swQuick = (id, v, e, el) => { $("#sw-t").value = el.textContent; };
V26.swMsg = () => { const x = $("#sw-t").value.trim(); if (!x){ toast("Scrivi prima il promemoria"); return; } if (BACKEND === "demo") return demoOnly(); tpSend(`${swName(TP.rm.kind, TP.rm.id)}: ${x}`, TP.rm.url); };
V26.swSend = async (id, v, e, el) => { const x = $("#sw-t").value.trim(); if (!x){ toast("Scrivi prima il promemoria"); return; } if (BACKEND === "demo"){ closeSheet(); return demoOnly(); } el.disabled = true; try { const n = await rpc("pw_remind", { p_kind: TP.rm.kind, p_ref: TP.rm.id, p_text: x }); closeSheet(); toast(n ? "Promemoria inviato" : "Nessuno ha più le notifiche attive"); } catch (y){ el.disabled = false; toast(tpErr(y)); } };
V26.bdOpen = () => { closeSheet(); go("budgets"); if (!TP.t) TP.id = null; tpList().catch(() => {}); };
V26.bdPlan = id => { if (id === S.plan?.plan_id) go("overview"); else switchPlan(id); };
V26.bdNew = (id, v) => { if (!canRpc()) return demoOnly(); promptSheet(v === "own" ? "Un budget tutto tuo" : "Nuovo budget", "Nome", v === "own" ? "Il mio budget" : "", n => newPlan(n)); };

/* ---------- a trip ---------- */
function tpView(){
  const g = tpGuest(), back = g ? "" : `<button class="tp-back" data-act="bdOpen">‹ I tuoi budget</button>`;
  if (TP.err) return back + `<div class="empty" style="padding-top:14vh"><h2>${esc(TP.err)}</h2><button class="btn" data-act="tpRetry" style="margin-top:14px">Riprova</button></div>`;
  if (TP.link) return TP.peek ? tpJoinView() : `<div class="empty"><p>Apro il viaggio…</p></div>`;
  const t = TP.t; if (!t) return back + `<div class="empty"><p>Apro il viaggio…</p></div>`;
  const b = tpBal(t), mine = b[t.me] || 0, spent = t.items.filter(i => i.kind === "expense").reduce((s, i) => s + i.amount, 0), part = t.items.filter(i => i.kind === "expense").reduce((s, i) => s + Number(i.split[t.me] || 0), 0), alone = t.people.length < 2, ask = !t.closed && !alone && t.items.find(i => blMine(i, t));
  const names = [...t.people].sort((x, y) => (y.id === t.me) - (x.id === t.me)).map(p => tpNm(p.id)), who = names.length > 6 ? `${names.slice(0, 5).join(", ")} e altri ${names.length - 5}` : names.length > 1 ? names.slice(0, -1).join(", ") + say(" e ") + names.at(-1) : "Per ora solo tu";
  let day = ""; const list = t.items.map(i => { const h = i.day !== day ? `<div class="tp-day">${esc(dateLabel(i.day))}</div>` : ""; day = i.day; const ps = Object.keys(i.split).filter(p => Number(i.split[p]) > 0), my = Number(i.split[t.me] || 0);
    return h + (i.kind === "payment" ? `<button class="li" data-act="tpEdit" data-id="${esc(i.id)}"><span class="grow1"><span class="t">${i.payer === t.me ? `Hai pagato ${esc(tpNm(ps[0]))}` : ps[0] === t.me ? `${esc(tpNm(i.payer))} ti ha pagato` : `${esc(tpNm(i.payer))} ha pagato ${esc(tpNm(ps[0]))}`}</span><span class="s">Per pareggiare</span></span><span class="tp-r">${tpMoney(i.amount)}</span></button>`
      : `<button class="li" data-act="tpEdit" data-id="${esc(i.id)}"><span class="grow1"><span class="t">${esc(i.title)}</span><span class="s">${i.payer === t.me ? "Hai pagato tu" : `Ha pagato ${esc(tpNm(i.payer))}`}${blIs(i) && blLeft(i, t) ? (n => n === 1 ? `, una voce ancora di nessuno` : `, ${n} voci ancora di nessuno`)(blLeft(i, t)) : ps.length === t.people.length ? "" : ps.length === 1 ? ", per " + esc(tpNm(ps[0], t, true)) : `, per ${ps.length} persone`}</span></span><span class="tp-r">${tpMoney(i.amount)}<small>${my ? "la tua quota " + tpMoney(my) : "non per te"}</small></span></button>`); }).join("");
  const rows = [...t.people].sort((x, y) => b[y.id] - b[x.id]).map(p => `<div class="li">${tpAv(p.id)}<span class="grow1"><span class="t">${esc(tpNm(p.id))}</span></span><span class="tp-r ${b[p.id] > 0 ? "up" : b[p.id] < 0 ? "dn" : ""}">${b[p.id] ? tpMoney(Math.abs(b[p.id])) : ""}<small>${b[p.id] > 0 ? (p.id === t.me ? "devi ricevere" : "deve ricevere") : b[p.id] < 0 ? (p.id === t.me ? "devi dare" : "deve dare") : "in pari"}</small></span></div>`).join("");
  return back + tpTop(t, t.owner && !t.closed) + `
  <header class="tp-hd"><div><h1>${esc(t.name)}</h1><p>${esc(who)}</p></div><div class="row" style="flex:none;min-width:0">${t.closed ? "" : `<button class="btn${alone || !t.items.length ? " primary" : ""}" data-act="tpShare">Invita gli amici</button>`}<button class="btn" data-act="tpSettings">Modifica</button></div></header>
  ${t.closed ? `<div class="banner tp-done"><span>Questo viaggio è finito.${t.owner || g ? "" : " Chi l’ha creato può riaprirlo."}</span>${t.owner ? `<button class="btn sm" data-act="tpDo" data-v="reopen">Riapri</button><button class="btn sm danger" data-act="tpDrop" data-id="${esc(t.id)}">Elimina viaggio</button>` : g ? "" : `<button class="btn sm" data-act="tpHide" data-id="${esc(t.id)}">Togli dal mio elenco</button>`}</div>` : ""}
  ${ask ? `<div class="banner tp-done bl-ask"><span>Cosa hai preso a “${esc(ask.title)}”?</span><button class="btn sm primary" data-act="blAsk" data-id="${esc(ask.id)}">Scegli</button></div>` : ""}
  <div class="tp-g"><div><section><h2>Spese</h2>${list ? `<div class="list tp-e">${list}</div>` : `<div class="panel"><p style="margin:0">${alone ? "Invita gli amici, poi aggiungi la prima cosa pagata da qualcuno." : "Ancora niente. Aggiungi la prima cosa pagata da qualcuno."}</p></div>`}</section></div>
  <div class="tp-side"><section class="tp-me"><p>${mine > 0 ? "Devi ricevere" : mine < 0 ? "Devi dare" : t.items.length ? "Sei in pari" : "Saldo"}</p><b class="tp-big ${mine > 0 ? "up" : mine < 0 ? "down" : ""}">${tpMoney(Math.abs(mine))}</b><p style="margin-top:6px">Finora il viaggio è costato ${tpMoney(spent)}. La tua quota è ${tpMoney(part)}.</p>${Object.values(b).some(Boolean) ? `<div class="row"><button class="btn primary" data-act="tpSettleUp">Pareggia i conti</button></div>` : t.owner && !t.closed && t.items.length ? `<p style="margin-top:12px">Siete tutti in pari. Il viaggio è finito?</p><div class="row"><button class="btn" data-act="tpDo" data-v="close">Chiudi il viaggio</button></div>` : ""}</section>
  ${t.people.length > 1 ? `<section><h2>Saldi</h2><div class="list">${rows}</div></section>` : ""}${g ? "" : tpBudgetBox(t, part, mine)}
  ${g ? `<section class="panel tp-own"><h2 style="margin:0 0 6px">Un account tutto tuo</h2><p style="margin:0">Gratis, con il sì di Gabriel. Questo viaggio passa lì, puoi creare viaggi anche tu e hai un budget che vedi solo tu.</p><div class="row"><button class="btn primary" data-act="tpSignup">Chiedi un account</button><button class="btn ghost" data-act="tpSignup" data-v="in">Ce l’ho già</button></div></section>` : ""}
  ${g ? `<section class="muted small" style="padding:0 4px">Qui sei <b>${esc((t.people.find(p => p.id === t.me) || {}).name || "")}</b>. Questa pagina apre solo questo viaggio. <button class="lnk" data-act="tpNotMe">Non sono io</button></section>` : ""}</div></div>
  <footer class="pxfoot">Phoenix, ${g ? "un viaggio condiviso con te" : "lo vedono solo le persone di questo viaggio"}</footer>`;
}
V26.tpSignup = (id, v) => { const t = TP.t; if (BACKEND === "demo" || !t) return demoOnly();
  tpPendSet({ trip: t.id, link: t.link, person: t.me, key: tpKey(t.id), title: t.name, name: (t.people.find(p => p.id === t.me) || {}).name || "", fresh: v !== "in" });
  S.authUp = v !== "in"; S.authMsg = S.authNote = ""; S.authAsked = S.authName = undefined; document.documentElement.classList.remove("tp-guest"); S.mode = "auth"; location.hash = "signin"; render(); window.scrollTo(0, 0); };
V26.tpBack = () => { const t = tpPend(); tpPendSet(null); S.authUp = undefined; S.authMsg = S.authNote = ""; S.authAsked = S.authName = undefined; if (t) location.hash = "trip/" + t.trip; };
/* Asks Gabriel for an account (sql/016). */
async function tpInvite(T, email){
  const r = await fetch(SUPA.url + "/rest/v1/rpc/pw_trip_signup", { method: "POST", headers: { apikey: SUPA.key, "Content-Type": "application/json" }, body: JSON.stringify({ p_trip: T.trip, p_key: T.key, p_email: email }) }), j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j && j.code === "42501" ? "Non hai più accesso a questo viaggio. Chiedi un nuovo link a chi te l’ha mandato." : (j && j.message) || "Nessuna connessione. Riprova."); return j;
}
V26.tpRetry = () => { TP.err = ""; if (TP.link) tpOpenLink(TP.link); else { render(); tpRoute(); } };
V26.tpNotMe = () => { if (!confirm("Vuoi scegliere un altro nome su questo dispositivo?")) return; const k = tpStore(TP_KEYS, {}), l = TP.t.link; delete k[TP.id]; tpKeep(TP_KEYS, k); location.hash = "t=" + l; };

/* ---------- joining through the link ---------- */
function tpJoinView(){
  const p = TP.peek, free = p.people.filter(x => x.free), taken = p.people.filter(x => !x.free).map(x => x.name);
  return `<section class="tp-join">${tpTop(p)}<h1>${esc(p.name)}</h1><p class="muted" style="font-size:17px;margin:0">${taken.length ? `${esc(taken.length > 1 ? taken.slice(0, -1).join(", ") + say(" e ") + taken.at(-1) : taken[0])} ${taken.length > 1 ? `sono` : `è`} in questo viaggio. ` : ""}Tu chi sei?</p>
    <div class="tp-w">${free.map(x => `<button class="btn" data-act="tpJoin" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join("")}</div>
    ${p.closed ? "" : `<label class="f">${free.length ? "Non sei nell’elenco? Aggiungi il tuo nome" : "Il tuo nome"}<input id="tp-jn" maxlength="40" autocomplete="given-name"></label><button class="btn${free.length ? "" : " primary"}" data-act="tpJoin" style="min-height:46px">Entra con questo nome</button>`}
    <p class="muted small" style="margin-top:26px">${tpGuest() ? `Non serve un account. Vedrai le spese di questo viaggio e nient’altro. Puoi chiedere un tuo account da dentro il viaggio. <button class="lnk" data-act="tpSignin">Ho già un account Phoenix</button><br>Il tuo nome e quello che aggiungi restano per le persone di questo viaggio. <button class="lnk" data-act="acLegal" data-v="privacy">Informativa sulla privacy</button>` : "Entra nel tuo account. Gli altri vedono il tuo nome e le spese di questo viaggio, mai il tuo budget."}</p></section>`;
}
V26.tpSignin = () => { try { sessionStorage.setItem(TP_PEND, TP.link); } catch (_) {} TP.link = TP.peek = null; document.documentElement.classList.remove("tp-guest"); S.mode = "auth"; location.hash = "signin"; render(); };
V26.tpJoin = async (id, v, e, el) => {
  const n = id ? null : ($("#tp-jn")?.value || "").trim(); if (!id && !n){ toast("Scrivi il tuo nome"); $("#tp-jn")?.focus(); return; } el.disabled = true;
  try { const r = await tpCall("pw_trip_join", { p_link: TP.link, p_person: id || null, p_name: n }); if (r.key){ const k = tpStore(TP_KEYS, {}); k[r.trip] = { key: r.key }; tpKeep(TP_KEYS, k); if (!tpStore(TP_KEYS, {})[r.trip]) toast("Questo browser non conserva dati, quindi la prossima volta dovrai scegliere di nuovo il tuo nome"); } TP.link = TP.peek = null; location.replace("#trip/" + r.trip); }
  catch (x){ el.disabled = false; toast(tpErr(x)); }
};
const tpUrl = t => location.origin + location.pathname.replace(/index(\.html)?$/, "") + (LANG === "en" ? "" : LANG + "/") + "t#t=" + t.link   /* t.html: a preview about trips, then straight on to the app */;
async function tpSend(text, url){
  if (navigator.share && innerWidth < 1000) try { await navigator.share({ text: url ? `${text} ${url}` : text }); return; } catch (e){ if (e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url ? `${text} ${url}` : text); toast("Copiato. Incollalo ai tuoi amici."); } catch (_){ openSheet(`<h2>Invia questo</h2><p style="user-select:text;-webkit-user-select:text;overflow-wrap:anywhere">${esc(text)} ${esc(url || "")}</p><div class="actions"><button class="btn primary" data-act="cancel">Chiudi</button></div>`); }
}
V26.tpShare = () => { if (BACKEND === "demo") return demoOnly(); tpSend(`Entra in “${TP.t.name}” per vedere quanto abbiamo speso e aggiungere quello che hai pagato. Non serve un account:`, tpUrl(TP.t)); };

/* ---------- new trip, and editing one ---------- */
const tpPhotos = on => `<div id="tp-own"></div><div class="tp-ph" role="group" aria-label="Foto">${TP_PHOTOS.map(([k, l]) => `<button type="button" data-act="tpPhoto" data-v="${k}" aria-pressed="${k === on}" aria-label="${l}">${k ? `<img src="landing/${k}.webp" alt="">` : l}</button>`).join("")}</div>`;
V26.tpMake = () => { TP.photo = "sea"; TP.setting = false; TPC.c = null; openSheet(`<h2>Nuovo viaggio o gruppo</h2><label class="f">Nome<input id="tp-n" maxlength="60" autocomplete="off" placeholder="Sardegna"></label>
    <label class="f">Chi c’è, oltre a te?<input id="tp-w" autocomplete="off" placeholder="Luca, Marta, Paolo"></label><p class="muted small" style="margin:-6px 0 14px">Nomi separati da virgole. Gli amici possono anche aggiungersi da soli con il link.</p>
    <label class="f">Valuta<select id="tp-c">${["EUR","USD","GBP","CHF","BRL","CAD","AUD","JPY","SEK","NOK","DKK","PLN"].map(c => `<option ${c === (S.meta?.settings?.currency || "EUR") ? "selected" : ""}>${c}</option>`).join("")}</select></label>${tpPhotos("sea")}
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="tpCreate">Crea</button></div>`, tpOwn); };
V26.tpPhoto = (id, v, e, el) => { el.parentNode.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === el)); TP.photo = v || ""; TPC.c = null; if (TP.setting) V26.tpDo("", "photo").then(tpOwn); else tpOwn(); };
V26.tpCreate = async (id, v, e, el) => { const n = $("#tp-n").value.trim(); if (!n){ toast("Dagli un nome"); $("#tp-n").focus(); return; } el.disabled = true;
  try { const nid = await tpCall("pw_trip_new", { p_name: n, p_currency: $("#tp-c").value, p_photo: TPC.c ? "" : TP.photo || "", p_people: $("#tp-w").value.split(/[,;\n]/).map(x => x.trim()).filter(Boolean) }); let bad = ""; if (TPC.c){ el.textContent = "Salvo…"; try { await tpPhotoUp(nid); } catch (x){ bad = tpErr(x); } TPC.c = null; } closeSheet(); if (bad) toast("Il viaggio è pronto, ma non la sua foto. " + bad); TP.list = null; tpList().catch(() => {}); location.hash = "trip/" + nid; } catch (x){ el.disabled = false; toast(tpErr(x)); } };
V26.tpSettings = () => { const t = TP.t; TP.setting = t.owner; TP.photo = t.photo; TPC.c = null; const ro = t.closed;
  openSheet(`<div class="tp-set"><h2>${esc(t.name)}</h2>${t.owner ? `<label class="f">Nome<input id="tp-n" maxlength="60" value="${esc(t.name)}" autocomplete="off"></label><div class="actions" style="justify-content:flex-start;margin:0 0 16px"><button class="btn sm" data-act="tpDo" data-v="rename">Salva nome</button></div>${tpPhotos(t.cover ? null : t.photo)}` : ""}
    <h3>Persone</h3><div class="list">${t.people.map(p => `<div class="li">${tpAv(p.id)}<span class="grow1"><span class="t">${esc(p.name)}${p.id === t.me ? " (tu)" : ""}</span><span class="s">${p.account ? "Ha un account" : p.joined ? "Dentro con il link" : "Non ha aperto il link"}</span></span>${!ro && (t.owner || p.id === t.me) ? `<button class="btn sm ghost" data-act="tpWho" data-v="rename" data-id="${esc(p.id)}">Rinomina</button>${p.id !== t.me ? `<button class="btn sm ghost" data-act="tpWho" data-v="remove" data-id="${esc(p.id)}">Rimuovi</button>` : ""}` : ""}</div>`).join("")}</div>
    ${ro ? "" : `<div class="row" style="gap:8px;margin:12px 0 20px"><input id="tp-a" class="fld" maxlength="40" placeholder="Aggiungi un nome" autocomplete="off" style="flex:1;font-size:16px"><button class="btn" data-act="tpWho" data-v="add">Aggiungi</button></div>`}
    <h3>Link privato</h3><p class="muted small" style="margin:0 0 10px">Chi ha il link può aprire questo viaggio e aggiungere spese, quindi mandalo solo a chi ne fa parte.</p><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="tpShare">Invia il link</button>${t.owner ? `<button class="btn sm" data-act="tpDo" data-v="newlink">Sostituisci il link</button>` : ""}</div>
    <div class="actions" style="justify-content:flex-start;margin-top:26px">${t.owner ? `<button class="btn sm" data-act="tpDo" data-v="${t.closed ? "reopen" : "close"}">${t.closed ? "Riapri" : "Chiudi questo viaggio"}</button><button class="btn sm danger" data-act="tpDo" data-v="delete">Elimina</button>` : `<button class="btn sm danger" data-act="tpWho" data-v="remove" data-id="${esc(t.me)}">Esci da questo viaggio</button>`}</div>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div></div>`, tpOwn); };
V26.tpDo = async (id, v) => { const t = TP.t, open = b => TP.setting && document.querySelector(".tp-set") && b && V26.tpSettings();
  if (v === "newlink" && !confirm("Sostituire il link? Quello vecchio smette di funzionare, e chi non ha un account deve rientrare con quello nuovo.")) return;
  if (v === "delete") return V26.tpDrop(t.id);
  if (v === "close" && Object.values(tpBal(t)).some(Boolean) && !confirm("Non siete ancora tutti in pari. Vuoi chiuderlo lo stesso?")) return;
  const val = v === "rename" ? $("#tp-n").value.trim() : v === "photo" ? TP.photo : null; if (v === "rename" && !val){ toast("Scrivi un nome"); return; }
  try { if (v === "photo" && !val && t.cover) await tpCall("pw_trip_photo_set", { p_trip: t.id }); else await tpCall("pw_trip_set", { p_trip: t.id, p_action: v, p_value: val });
    if (v === "close" || v === "reopen") closeSheet(); await tpAfter({ rename: "Nome salvato", newlink: "Il nuovo link è pronto. Mandalo ai tuoi amici.", close: "Viaggio chiuso", reopen: "Viaggio riaperto" }[v]); open(v !== "photo"); } catch (x){ toast(tpErr(x)); } };
/* Deleting a trip: two questions, then a few seconds to undo it. */
const tpOut = async id => { closeSheet(); if (TP.id === id || S.view === "trip"){ TP.t = null; TP.id = null; go("budgets"); } TP.list = (TP.list || []).filter(t => t.id !== id); render(); await tpList().catch(() => {}); };
function tpUndo(msg, fn, arg, name){
  toast(msg); const el = document.querySelector(".toast"), b = document.createElement("button"); if (!el) return; const k = el.cloneNode(true); el.replaceWith(k); k.classList.add("tp-un"); b.textContent = "Annulla"; k.append(b); const end = setTimeout(() => k.remove(), 9000);
  b.onclick = async () => { clearTimeout(end); k.remove(); try { await tpCall(fn, arg); await tpList(); toast(`“${name}” è tornato`); } catch (x){ toast(tpErr(x)); } };
}
const tpOf = id => TP.t && TP.t.id === id ? { name: TP.t.name, n: TP.t.people.length, open: Object.values(tpBal(TP.t)).some(Boolean) } : (t => t && { name: t.name, n: t.people, open: !!t.balance })((TP.list || []).find(t => t.id === id));
V26.tpDrop = id => { const t = tpOf(id); if (!t) return;
  openSheet(`<h2>Eliminare “${esc(t.name)}”?</h2><p>${t.open ? "<b>Non siete ancora tutti in pari.</b> " : ""}${t.n > 1 ? `Sparisce per tutte le ${t.n} persone che ne fanno parte.` : "Sparisce con tutto quello che contiene."} Quello che è già in un budget resta lì.</p><div class="actions"><button class="btn" data-act="cancel">Tienilo</button><button class="btn danger" data-act="tpDrop2" data-id="${esc(id)}">Continua</button></div>`); };
V26.tpDrop2 = id => { const t = tpOf(id); if (!t) return; openSheet(`<h2>Confermi?</h2><p>“${esc(t.name)}” e tutte le sue spese verranno eliminati.</p><div class="tp-w"><button class="btn danger go" data-act="tpDropGo" data-id="${esc(id)}">Sì, elimina</button><button class="btn" data-act="cancel">No, tienilo</button></div>`); };
V26.tpDropGo = async (id, v, e, el) => { const t = tpOf(id); el.disabled = true; try { await tpCall("pw_trip_set", { p_trip: id, p_action: "delete", p_value: null }); await tpOut(id); tpUndo("Viaggio eliminato", "pw_trip_undelete", { p_trip: id }, t.name); } catch (x){ el.disabled = false; toast(tpErr(x)); } };
V26.tpHide = async id => { const t = tpOf(id); try { await tpCall("pw_trip_hide", { p_trip: id, p_hide: true }); await tpOut(id); tpUndo("Tolto dal tuo elenco", "pw_trip_hide", { p_trip: id, p_hide: false }, t.name); } catch (x){ toast(tpErr(x)); } };
V26.tpWho = async (id, v) => { const t = TP.t, p = t.people.find(x => x.id === id), run = async (n, msg) => { try { await tpCall("pw_trip_person", { p_trip: t.id, p_key: tpKey(t.id), p_action: v, p_person: id || null, p_name: n }); if (v === "remove" && id === t.me){ closeSheet(); TP.t = null; TP.id = null; if (tpGuest()){ const k = tpStore(TP_KEYS, {}); delete k[t.id]; tpKeep(TP_KEYS, k); location.hash = ""; } else { go("budgets"); tpList().catch(() => {}); } toast("Sei uscito dal viaggio"); return; } await tpAfter(msg); V26.tpSettings(); } catch (x){ toast(tpErr(x)); } };
  if (v === "add"){ const n = $("#tp-a").value.trim(); if (!n){ toast("Scrivi un nome"); return; } return run(n, `Aggiunto: ${n}`); }
  if (v === "rename") return promptSheet("Rinomina", "Nome", p.name, n => run(n, "Nome salvato"));
  if (confirm(id === t.me ? "Uscire da questo viaggio?" : `Togliere ${p.name} dal viaggio?`)) run(null, `${p.name} non è più nel viaggio`); };

/* ---------- adding what someone paid ---------- */
function tpSheet(i, keep){
  const t = TP.t, all = {}; t.people.forEach(p => all[p.id] = true); const L = tpLink(t), x = TP.X = keep || (i ? { id: i.id, rev: i.rev, kind: i.kind, mode: i.mode, on: Object.fromEntries(t.people.map(p => [p.id, i.split[p.id] != null])), parts: Object.fromEntries(t.people.map(p => [p.id, i.split[p.id] ? plain(Number(i.split[p.id])) : ""])), sh: Object.fromEntries(t.people.map(p => [p.id, Number(i.weights?.[p.id] ?? 0)])) }
    : { id: newId() + newId().slice(0, 4), rev: 0, kind: "expense", mode: "equal", on: all, parts: {}, sh: Object.fromEntries(t.people.map(p => [p.id, 1])) });
  const f = x.f = x.f || { title: i?.title || "", day: i?.day || today(), amt: i?.amount || 0, payer: i?.payer || t.me, auto: !i }; x.bill = x.bill || [];
  const pay = x.kind === "payment", ppl = sel => t.people.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? "selected" : ""}>${esc(tpNm(p.id))}</option>`).join(""), to = pay ? Object.keys(i.split)[0] : "", ro = t.closed;
  const old = L && x.rev ? findTx(tpTxId(x.id, t.me))?.t : null, onb = accts().filter(a => a.onBudget && !a.closed);
  openSheet(`<h2>${pay ? "Pagamento" : x.rev ? "Spesa" : "Nuova spesa"}</h2><fieldset ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0;min-width:0">
    ${pay || ro || x.rev || x.bill.length ? "" : blBtn()}
    ${pay ? "" : `<label class="f">Per cosa?<input id="tx-t" maxlength="80" autocomplete="off" placeholder="Cena al porto" value="${esc(f.title)}"></label>`}
    <div class="f2"><label class="f">Importo, ${esc(t.currency)}<input id="tx-a" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${f.amt ? plain(f.amt) : ""}"></label><label class="f">Data<input id="tx-d" type="date" value="${esc(f.day)}"></label></div>
    <div class="${pay ? "f2" : ""}"><label class="f">${pay ? "Da" : "Chi ha pagato?"}<select id="tx-p">${ppl(f.payer)}</select></label>${pay ? `<label class="f">A<select id="tx-to">${ppl(to)}</select></label>` : ""}</div>
    ${L && onb.length ? `<label class="f" id="tx-acw">Pagato da (lo vedi solo tu)<select id="tx-ac">${onb.map(a => `<option value="${a.id}" ${a.id === (f.acc || old?.account || L.acc) ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>` : ""}
    ${pay ? "" : `<div class="seg sg4" role="group" aria-label="Come dividere">${[["equal", "Parti uguali"], ["items", "Per voce"], ["amount", "Per importo"], ["shares", "Per quote"]].map(([k, l]) => `<button type="button" data-act="tpMode" data-v="${k}" aria-pressed="${x.mode === k}">${l}</button>`).join("")}</div><div class="tp-sp" id="tx-l"></div><p class="tp-sum" id="tx-s" role="status"></p>`}</fieldset>
    <div class="actions">${x.rev && !ro ? `<button class="btn danger" data-act="tpDel" style="margin-right:auto">Elimina</button>` : ""}<button class="btn" data-act="cancel">${ro ? "Chiudi" : "Annulla"}</button>${ro ? "" : `<button class="btn primary" data-act="tpSave">Salva</button>`}</div>`, s => {
      if (!pay) tpPaint(true); const acw = () => { const w = $("#tx-acw"); if (w) w.hidden = $("#tx-p").value !== t.me && $("#tx-to")?.value !== t.me; }; acw();
      s.addEventListener("input", e => { if (e.target.id === "tx-a" && !pay) tpPaint(); const k = e.target.dataset.part; if (k){ x.parts[k] = e.target.value; tpPaint(); } });
      s.addEventListener("change", e => { if (e.target.id === "bl-f" && e.target.files[0]) return blRead(e.target.files[0]); const k = e.target.dataset.on; if (k){ x.on[k] = e.target.checked; tpPaint(true); } acw(); });
    });
}
/* what the form says so far, before another sheet takes its place */
function blHold(){ const x = TP.X, a = $("#tx-a"); if (!a) return; const amt = Math.max(0, parseAmount(a.value)); x.f = { title: $("#tx-t").value.trim(), day: $("#tx-d").value || today(), amt, payer: $("#tx-p").value, auto: !amt || amt === blAdd(x.bill), acc: $("#tx-acw")?.hidden ? null : $("#tx-ac")?.value || null }; }
/* The parts as they stand, and what is wrong with them, if anything. */
function tpParts(){
  const x = TP.X, a = parseAmount($("#tx-a").value), t = TP.t;
  if (x.mode === "items"){ x.f.amt = Math.max(0, a); x.f.auto = !(a > 0) || a === blAdd(x.bill); const r = blSum(x, t); return { a: r.total, o: r.o, bad: r.bad, items: true }; }
  if (x.mode === "amount"){ const o = {}; let s = 0; for (const p of t.people){ const v = parseAmount(x.parts[p.id]); if (v < 0) return { a, o, bad: "Una quota non può essere negativa" }; if (v){ o[p.id] = v; s += v; } } return { a, o, bad: s === a ? "" : s < a ? `Restano ${tpMoney(a - s)} da dividere` : `${tpMoney(s - a)} di troppo` }; }
  const w = Object.fromEntries(t.people.map(p => [p.id, x.mode === "shares" ? x.sh[p.id] || 0 : x.on[p.id] ? 1 : 0])), n = Object.values(w).filter(Boolean).length, o = a > 0 ? tpDivide(a, w, x.id) : {};
  for (const k in o) if (!o[k]) delete o[k]; return { a, o, w, bad: n ? "" : "Scegli almeno una persona" };
}
function tpPaint(full){
  const x = TP.X, L = $("#tx-l"); if (!L) return; const r = tpParts(), n = Object.keys(r.o).length;
  if (full) L.innerHTML = x.mode === "items" ? `<button type="button" class="btn bl-add" data-act="blGo">Chi ha preso cosa</button>` + TP.t.people.map(p => `<div class="tp-p${x.on[p.id] ? "" : " off"}"><span>${esc(tpNm(p.id))}</span><span class="tp-n" data-n="${esc(p.id)}"></span></div>`).join("") : TP.t.people.map(p => x.mode === "equal" ? `<label class="tp-p${x.on[p.id] ? "" : " off"}"><input type="checkbox" data-on="${esc(p.id)}" ${x.on[p.id] ? "checked" : ""}><span>${esc(tpNm(p.id))}</span><span class="tp-n" data-n="${esc(p.id)}"></span></label>`
    : x.mode === "amount" ? `<label class="tp-p"><span>${esc(tpNm(p.id))}</span><input class="fld" inputmode="decimal" autocomplete="off" placeholder="0,00" data-part="${esc(p.id)}" value="${esc(x.parts[p.id] || "")}"></label>`
    : `<div class="tp-p${x.sh[p.id] ? "" : " off"}"><span>${esc(tpNm(p.id))}</span><span class="tp-n" data-n="${esc(p.id)}"></span><span class="tp-st"><button type="button" data-act="tpShareN" data-id="${esc(p.id)}" data-v="-1" aria-label="Meno quote per ${esc(tpNm(p.id, t, true))}">−</button><b>${x.sh[p.id] || 0}</b><button type="button" data-act="tpShareN" data-id="${esc(p.id)}" data-v="1" aria-label="Più quote per ${esc(tpNm(p.id, t, true))}">+</button></span></div>`).join("");
  L.querySelectorAll("[data-n]").forEach(s => s.textContent = r.o[s.dataset.n] ? tpMoney(r.o[s.dataset.n]) : "");
  const s = $("#tx-s"), vs = Object.values(r.o), odd = n && x.mode === "equal" && Math.max(...vs) !== Math.min(...vs); s.textContent = r.bad || (r.a > 0 && odd ? "I centesimi che avanzano toccano ogni volta a una persona diversa." : ""); s.classList.toggle("bad", !!r.bad && r.a > 0);
}
V26.tpNew = () => { if (TP.t) tpSheet(null); };
V26.tpEdit = id => { const i = TP.t.items.find(x => x.id === id); if (!i) return; if (!blIs(i)) return tpSheet(i); TP.X = blState(i, TP.t); blSheet(i.by === TP.t.me ? "all" : "me"); };
V26.blGo = () => { blHold(); blSheet("all"); if (!TP.X.bill.length) V26.blAdd(); };
V26.tpMode = (id, v, e, el) => { const x = TP.X; if (v === x.mode) return; if (v === "items" && !x.bill.length){ blHold(); x.mode = "items"; x.on = Object.fromEntries(TP.t.people.map(p => [p.id, true])); return blSheet("all"); } if (v === "amount"){ const o = tpParts().o; for (const p of TP.t.people) x.parts[p.id] = o[p.id] ? plain(o[p.id]) : ""; } if (v === "shares") for (const p of TP.t.people) if (x.mode === "equal" || x.mode === "items") x.sh[p.id] = x.on[p.id] ? 1 : 0; x.mode = v; el.parentNode.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === el)); tpPaint(true); };
V26.tpShareN = (id, v) => { TP.X.sh[id] = Math.min(99, Math.max(0, (TP.X.sh[id] || 0) + Number(v))); tpPaint(true); };
V26.tpSave = async (id, v, e, el) => {
  const x = TP.X, t = TP.t, pay = x.kind === "payment", a = parseAmount($("#tx-a").value), title = pay ? "Pagamento" : $("#tx-t").value.trim(), day = $("#tx-d").value, payer = $("#tx-p").value; let split, w = null;
  if (!title){ toast("Scrivi per cos’era"); $("#tx-t").focus(); return; } if (a <= 0 && x.mode !== "items"){ toast("Scrivi l’importo"); $("#tx-a").focus(); return; } if (!day){ toast("Scegli la data"); return; }
  if (x.mode === "items" && !pay){ blHold(); return blSave(el); }
  if (pay){ const to = $("#tx-to").value; if (to === payer){ toast("Scegli due persone diverse"); return; } split = { [to]: a }; } else { const r = tpParts(); if (r.bad){ toast(r.bad); return; } split = r.o; if (x.mode === "shares") w = r.w; }
  el.disabled = true; TP.acc = $("#tx-ac")?.value || null; TP.accFor = x.id;
  try { const r = await tpCall("pw_trip_item", { p_trip: t.id, p_key: tpKey(t.id), p_item: { id: x.id, kind: x.kind, title, day, amount: a, payer, split, mode: pay ? "equal" : x.mode, weights: w }, p_rev: x.rev });
    closeSheet(); await tpAfter(r.ok ? "Salvato" : r.item ? "Qualcuno l’ha modificata mentre era aperta. Ecco l’ultima versione." : "Qualcuno l’ha eliminata mentre era aperta."); }
  catch (y){ el.disabled = false; toast(tpErr(y)); }
};
V26.tpDel = async () => { const x = TP.X; if (!confirm("Eliminarla per tutti nel viaggio?")) return; try { await tpCall("pw_trip_item_del", { p_trip: TP.t.id, p_key: tpKey(TP.t.id), p_id: x.id }); closeSheet(); await tpAfter("Eliminata"); } catch (y){ toast(tpErr(y)); } };

/* ---------- a bill: who had what (bl-) ----------
   A bill is an expense whose items are known. They're kept in the expense's weights, short on purpose:
     { v: 1, who: [person…], on: [positions of those who were there], l: [[name, cents for the line, how many, { position: portions }]…] }
   and the expense itself is saved as a split by amount, so every sum, an older copy of the app and the database treat it like any other.
   A portion nobody has claimed is split between everyone who was there, until someone claims it. What the bill says beyond its items
   (service, tax, a tip, a discount) follows what each person had. */
const blIs = i => !!i && i.kind === "expense" && Array.isArray(i.weights?.l), BL_ASKED = "phoenix.wealth.billAsked";
const blInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || 0));
function blOpen(w, t){                                                                       // written by other people's devices too: nothing in it is taken as it comes
  const ids = (Array.isArray(w.who) ? w.who : []).map(String), here = new Set(t.people.map(p => p.id)), seen = {};
  const l = w.l.slice(0, 80).filter(Array.isArray).map(x => { const n = String(x[0] ?? "").slice(0, 60), a = blInt(x[1], 0, 1e10), q = blInt(x[2], 1, 99), p = {}; for (const [k, v] of Object.entries(x[3] || {})) if (here.has(ids[k]) && v > 0) p[ids[k]] = blInt(v, 1, 99); const s = n + "|" + a + "|" + q; seen[s] = (seen[s] || 0) + 1; return { n, a, q, w: p, k: s + "|" + seen[s] }; });
  return { l, on: Object.fromEntries((Array.isArray(w.on) ? w.on : []).map(k => ids[k]).filter(id => here.has(id)).map(id => [id, true])) };
}
function blPack(x, t){ const who = t.people.map(p => p.id).filter(id => x.on[id] || x.bill.some(l => l.w[id])); return { v: 1, who, on: who.map((id, k) => x.on[id] ? k : -1).filter(k => k >= 0), l: x.bill.map(l => [l.n, l.a, l.q, Object.fromEntries(who.map((id, k) => [k, l.w[id] || 0]).filter(e => e[1]))]) }; }
const blTaken = l => Object.values(l.w).reduce((s, v) => s + v, 0), blFree = l => l.a > 0 ? Math.max(0, l.q - blTaken(l)) : 0;
/* Everyone's part of one line, to the cent. */
function blLine(l, ids, seed){ const w = {}, m = ids.length || 1, free = blFree(l); for (const id in l.w) w[id] = l.w[id] * m; if (free) for (const id of ids) w[id] = (w[id] || 0) + free; return tpDivide(l.a, w, seed); }
function blSum(x, t){
  const ids = t.people.map(p => p.id).filter(id => x.on[id]), o = {}; let sum = 0, open = 0;
  x.bill.forEach((l, n) => { if (l.a <= 0) return; sum += l.a; if (blFree(l)) open++; const d = blLine(l, ids, x.id + n); for (const id in d) o[id] = (o[id] || 0) + d[id]; });
  const total = x.f.auto ? sum : x.f.amt, rest = sum ? total - sum : 0; if (rest && total > 0){ const d = tpDivide(Math.abs(rest), o, x.id); for (const id in d) o[id] += rest > 0 ? d[id] : -d[id]; }
  for (const id in o) if (!o[id]) delete o[id];
  return { o, sum, total, rest, open, bad: !sum ? "Aggiungi almeno una voce con il prezzo" : total <= 0 ? "Scrivi l’importo" : !ids.length ? "Scegli almeno una persona" : "" };
}
/* An expense as it's being edited. x.f is what the form says, x.base what was there when it was opened. */
const blAdd = l => l.reduce((s, x) => s + x.a, 0);                                       // a total that equals its items follows them when they change
function blState(i, t){ const b = blOpen(i.weights, t); return { id: i.id, rev: i.rev, kind: "expense", mode: "items", on: b.on, parts: {}, sh: Object.fromEntries(t.people.map(p => [p.id, 1])), bill: b.l, f: { title: i.title, day: i.day, amt: i.amount, payer: i.payer, auto: i.amount === blAdd(b.l) }, base: { bill: b.l.map(l => ({ ...l, w: { ...l.w } })), on: { ...b.on }, f: { title: i.title, day: i.day, amt: i.amount, payer: i.payer } } }; }
/* Friends tap at the same time. When somebody else saved first, their taps and mine are put together; only if both changed the items
   themselves is there nothing sensible to do. */
function blMerge(x, i, t){
  if (!blIs(i)) return false; const th = blOpen(i.weights, t), keys = l => l.map(a => a.k).join("\n"), base = x.base, B = new Map(base.bill.map(l => [l.k, l]));
  const mine = x.bill.length !== base.bill.length || x.bill.some(l => { const b = B.get(l.k); return !b || b.n !== l.n || b.a !== l.a || b.q !== l.q; }), theirs = keys(th.l) !== keys(base.bill); if (mine && theirs) return false;
  const T = new Map(th.l.map(l => [l.k, l])), M = new Map(x.bill.map(l => [l.k, l])), pick = (b, m, h) => (b || 0) !== (m || 0) ? m || 0 : h || 0;
  x.bill = (mine ? x.bill : th.l).map(l => { const b = B.get(l.k), m = M.get(l.k), h = T.get(l.k); if (!b || !m || !h) return l; const w = {}; for (const p of t.people){ const v = pick(b.w[p.id], m.w[p.id], h.w[p.id]); if (v) w[p.id] = v; } return { ...l, w }; });
  for (const p of t.people) x.on[p.id] = !!((!!base.on[p.id]) !== (!!x.on[p.id]) ? x.on[p.id] : th.on[p.id]);
  for (const k of ["title", "day", "payer", "amt"]) if (x.f[k] === base.f[k]) x.f[k] = k === "amt" ? i.amount : i[k];
  x.rev = i.rev; const f = blState(i, t); x.base = f.base; x.f.auto = x.f.auto && f.f.auto; return true;
}

/* ---------- the bill on the screen ---------- */
const blIni = p => { const n = p.name || "?", same = TP.t.people.filter(q => q.name[0]?.toUpperCase() === n[0].toUpperCase()).length > 1; return n.slice(0, same ? 2 : 1).replace(/^./, c => c.toUpperCase()); };
const blWho = () => TP.t.people.filter(p => TP.X.on[p.id]).sort((a, b) => (b.id === TP.t.me) - (a.id === TP.t.me));
const blNames = a => a.length > 2 ? `${a[0]} e altri ${a.length - 1}` : a.join(say(" e "));
function blSheet(tab){
  const t = TP.t, x = TP.X, ro = t.closed; x.tab = tab || x.tab || "all"; if (!x.on[t.me]) x.tab = "all"; x.ed = x.ed ?? null;
  openSheet(`<h2 class="bl-h">${esc(x.f.title || say("Il conto"))}</h2><p class="bl-sub"><span id="bl-top"></span> ${ro ? "" : `<button type="button" class="lnk" data-act="blBack">Modifica</button>`}</p>
    ${x.note ? `<p class="banner bl-note">${esc(x.note)}</p>` : ""}
    <div class="seg" role="group" aria-label="Vista">${[["me", "Cosa ho preso io"], ["all", "Chi ha preso cosa"]].map(([k, l]) => `<button type="button" data-act="blTab" data-v="${k}" aria-pressed="${x.tab === k}">${l}</button>`).join("")}</div>
    <div id="bl-t"></div><fieldset ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0;min-width:0"><div id="bl-l"></div></fieldset><div id="bl-e"></div>
    <div class="bl-foot"><span id="bl-my" role="status"></span>${ro ? `<button class="btn" data-act="cancel">Chiudi</button>` : `<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="blSave">Salva</button>`}</div>`, s => {
      blPaint(); s.addEventListener("input", e => { const k = e.target.dataset.bl, l = x.bill[x.ed]; if (!k || !l) return; if (k === "n") l.n = e.target.value.slice(0, 60); if (k === "a") l.a = Math.max(0, parseAmount(e.target.value)); if (k === "q") l.q = blInt(e.target.value, 1, 99); blPaint(true); });
      s.addEventListener("change", e => { if (e.target.id === "bl-f" && e.target.files[0]) return blRead(e.target.files[0]); const p = e.target.dataset.bon; if (!p) return; x.on[p] = e.target.checked; if (!e.target.checked) for (const l of x.bill) delete l.w[p]; blPaint(); });
    });
}
function blPaint(light){
  const t = TP.t, x = TP.X, L = $("#bl-l"); if (!L) return; const r = blSum(x, t), me = t.me, ids = blWho().map(p => p.id);
  const part = (l, n) => blLine(l, ids, x.id + n)[me] || 0;
  if (!light) L.innerHTML = x.tab === "me" ? x.bill.map((l, n) => { const m = l.w[me] || 0, o = Object.keys(l.w).filter(p => p !== me).map(p => tpNm(p)); return `<div class="bl-i${m ? " on" : ""}"><button type="button" class="bl-me" data-act="blMe" data-v="${n}" aria-pressed="${!!m}"><span class="bl-c" aria-hidden="true"></span><span class="grow1"><span class="t">${l.q > 1 ? `${l.q} × ` : ""}${esc(l.n || say("Voce"))}</span><span class="s">${m && o.length ? `Diviso con ${esc(blNames(o))}` : m ? "Tuo" : o.length ? esc(blNames(o)) : "Ancora di nessuno"}</span></span><span class="tp-r">${tpMoney(m ? part(l, n) : l.a)}${m && part(l, n) !== l.a ? `<small>su ${tpMoney(l.a)}</small>` : ""}</span></button>${m && l.q > 1 && !ids.every(p => l.w[p] === 1) ? `<span class="tp-st bl-q"><button type="button" data-act="blStep" data-id="${n}" data-v="-1" aria-label="Uno in meno">−</button><b>${m}</b><button type="button" data-act="blStep" data-id="${n}" data-v="1" aria-label="Uno in più">+</button></span>` : ""}</div>`; }).join("")
    : x.bill.map((l, n) => x.ed === n ? `<div class="bl-i bl-ed"><label class="f">Voce<input data-bl="n" maxlength="60" autocomplete="off" placeholder="Pizza" value="${esc(l.n)}"></label><div class="f2"><label class="f">Prezzo totale<input data-bl="a" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${l.a ? plain(l.a) : ""}"></label><label class="f">Quanti<input data-bl="q" inputmode="numeric" autocomplete="off" value="${l.q}"></label></div><div class="row" style="gap:8px;justify-content:flex-end"><button type="button" class="btn sm danger" data-act="blCut" data-v="${n}" style="margin-right:auto">Rimuovi</button><button type="button" class="btn sm" data-act="blEd" data-v="">Fatto</button></div></div>`
      : `<div class="bl-i"><button type="button" class="bl-n" data-act="blEd" data-v="${n}" aria-label="Modifica ${esc(l.n || say("Voce"))}"><span class="grow1"><span class="t">${l.q > 1 ? `${l.q} × ` : ""}${esc(l.n || say("Voce"))}</span></span><span class="tp-r">${tpMoney(l.a)}</span></button><div class="bl-p" role="group" aria-label="Chi l’ha preso">${blWho().map(p => { const w = l.w[p.id] || 0; return `<button type="button" class="bl-a${w ? " on" : ""}" data-act="blTap" data-id="${esc(p.id)}" data-v="${n}" aria-pressed="${!!w}" aria-label="${esc(tpNm(p.id))}">${esc(blIni(p))}${w > 1 ? `<i>${w}</i>` : ""}</button>`; }).join("")}${ids.length > 1 ? `<button type="button" class="bl-all" data-act="blAll" data-v="${n}" aria-pressed="${ids.every(p => l.w[p])}">Tutti</button>` : ""}</div></div>`).join("") + (x.bill.length || t.closed ? "" : blBtn()) + `<button type="button" class="btn bl-add" data-act="blAdd">Aggiungi una voce</button>`;
  const E = $("#bl-e"), far = r.sum && Math.abs(r.rest) > r.sum * .3;
  E.innerHTML = (r.rest ? `<div class="bl-rest"><span class="grow1">${r.rest > 0 ? "Servizio, tasse o mancia" : "Sconto"}<small>in proporzione a quello che ha preso ciascuno</small></span><b>${r.rest < 0 ? "−" : ""}${tpMoney(Math.abs(r.rest))}</b></div>` : "")
    + (far ? `<p class="tp-sum bad">Le voci fanno ${tpMoney(r.sum)} e il conto dice ${tpMoney(r.total)}. Controlla che non manchi niente.</p>` : "")
    + (r.open && r.sum ? `<p class="tp-sum">${r.open === 1 ? "Una voce è ancora di nessuno. Finché qualcuno non la prende, si divide tra tutti i presenti." : `${r.open} voci sono ancora di nessuno. Finché qualcuno non le prende, si dividono tra tutti i presenti.`}</p>` : "")
    + (x.tab === "all" && x.bill.length ? `<h3 class="bl-w">Chi c’era</h3><fieldset ${t.closed ? "disabled" : ""} class="tp-sp" style="border:0;padding:0;margin:0;min-width:0">${[...t.people].sort((a, b) => (b.id === me) - (a.id === me)).map(p => `<label class="tp-p${x.on[p.id] ? "" : " off"}"><input type="checkbox" data-bon="${esc(p.id)}" ${x.on[p.id] ? "checked" : ""}><span>${esc(tpNm(p.id))}</span></label>`).join("")}</fieldset>` : "")
    + (x.rev && r.open && t.people.length > 1 && !t.closed ? `<button type="button" class="btn bl-add" data-act="blTell">Chiedi agli altri di toccare le loro</button>` : "");
  $("#bl-t").innerHTML = x.tab === "all" && x.bill.length ? `<div class="bl-t">${blWho().map(p => `<div><span class="tp-av sm" aria-hidden="true">${esc(blIni(p))}</span><span class="nm">${esc(tpNm(p.id))}</span><b>${tpMoney(r.o[p.id] || 0)}</b></div>`).join("")}</div>` : "";
  $("#bl-top").textContent = `${dateLabel(x.f.day)}. ${x.f.payer === me ? `Hai pagato ${tpMoney(r.total)}.` : `Ha pagato ${tpNm(x.f.payer)}: ${tpMoney(r.total)}.`}`;
  $("#bl-my").innerHTML = x.on[me] ? `La tua parte<b>${tpMoney(r.o[me] || 0)}</b>` : "";
}
const blEdDone = () => { const x = TP.X, l = x.bill[x.ed]; if (l && !l.n.trim() && !l.a) x.bill.splice(x.ed, 1); x.ed = null; };
V26.blTab = (id, v, e, el) => { blEdDone(); TP.X.tab = v; el.parentNode.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === el)); blPaint(); };
V26.blMe = (id, v) => { const l = TP.X.bill[v], me = TP.t.me; if (l.w[me]) delete l.w[me]; else l.w[me] = 1; blPaint(); };
V26.blStep = (n, v) => { const l = TP.X.bill[n], me = TP.t.me, w = Math.min(l.q, (l.w[me] || 0) + Number(v)); if (w > 0) l.w[me] = w; else delete l.w[me]; blPaint(); };
/* one tap: had it. When there were several, tapping again counts up, and after the last one it's off again */
V26.blTap = (id, v) => { const l = TP.X.bill[v], w = (l.w[id] || 0) + 1; if (w > l.q) delete l.w[id]; else l.w[id] = w; blPaint(); };
V26.blAll = (id, v) => { const l = TP.X.bill[v], ids = blWho().map(p => p.id); if (ids.every(p => l.w[p])) l.w = {}; else for (const p of ids) l.w[p] = l.w[p] || 1; blPaint(); };
V26.blEd = (id, v) => { blEdDone(); if (v !== "") TP.X.ed = Number(v); blPaint(); $("[data-bl=n]")?.focus(); };
V26.blCut = (id, v) => { TP.X.bill.splice(Number(v), 1); TP.X.ed = null; blPaint(); };
V26.blAdd = () => { blEdDone(); TP.X.bill.push({ n: "", a: 0, q: 1, w: {}, k: "new-" + newId() }); TP.X.ed = TP.X.bill.length - 1; blPaint(); $("[data-bl=n]")?.focus(); };
V26.blBack = () => { const x = TP.X; blEdDone(); if (x.f.auto) x.f.amt = blAdd(x.bill); tpSheet(null, x); };
V26.blAsk = id => { const i = TP.t.items.find(x => x.id === id); if (i){ TP.X = blState(i, TP.t); blSheet("me"); } };
V26.blTell = () => { if (BACKEND === "demo") return demoOnly(); tpSend(`Cosa hai preso a “${TP.X.f.title}”? Apri e toccalo:`, tpUrl(TP.t)); };
/* A bill that still has something open, that I was there for, and where I haven't taken anything of my own yet. */
const blMine = (i, t) => { if (!blIs(i)) return false; const b = blOpen(i.weights, t); return b.on[t.me] && b.l.some(blFree) && !b.l.some(l => l.w[t.me] && Object.keys(b.on).some(p => !l.w[p])) && !tpStore(BL_ASKED, []).includes(i.id); };
const blLeft = (i, t) => blOpen(i.weights, t).l.filter(blFree).length;
async function blSave(el){
  const t = TP.t, x = TP.X, fresh = !x.rev; blEdDone(); x.f.title = (x.f.title || say("Il conto")).slice(0, 80);
  if (el) el.disabled = true; TP.acc = x.f.acc || null; TP.accFor = x.id;
  try { for (let k = 0; ; k++){
      const r = blSum(x, t); if (r.bad){ if (el) el.disabled = false; toast(r.bad); blPaint(); return; }
      const a = await tpCall("pw_trip_item", { p_trip: t.id, p_key: tpKey(t.id), p_item: { id: x.id, kind: "expense", title: x.f.title.trim(), day: x.f.day, amount: r.total, payer: x.f.payer, split: r.o, mode: "amount", weights: blPack(x, t) }, p_rev: x.rev });
      if (a.ok){ tpKeep(BL_ASKED, [...tpStore(BL_ASKED, []).filter(i => i !== x.id), x.id].slice(-60)); closeSheet(); await tpAfter("Salvato"); if (fresh && r.open && t.people.length > 1) blNext(x, r.open); return; }
      if (!a.item){ closeSheet(); await tpAfter("Qualcuno l’ha eliminata mentre era aperta."); return; }
      if (k > 4 || !blMerge(x, a.item, t)){ closeSheet(); await tpAfter("Qualcuno l’ha modificata mentre era aperta. Ecco l’ultima versione."); return; } } }
  catch (y){ if (el) el.disabled = false; toast(tpErr(y)); }
}
V26.blSave = (id, v, e, el) => blSave(el);
const blNext = (x, n) => openSheet(`<h2>Salvato. Chi ha preso il resto?</h2><p>${n === 1 ? "Una voce è ancora di nessuno." : `${n} voci sono ancora di nessuno.`} Manda il link agli amici: toccano quello che hanno preso e la parte di ognuno si calcola da sola.</p><div class="actions"><button class="btn" data-act="cancel">Più tardi</button><button class="btn primary" data-act="blTell">Invia il link</button></div>`);

/* ---------- reading a bill from a photo ----------
   The photo is made smaller here, sent to /api/receipt, read there and forgotten. Nothing is stored, here or there, but the list of items. */
const blBtn = () => BACKEND === "demo" ? `<button type="button" class="btn tp-up bl-cam" data-act="blDemo">${blCam}<span>Foto del conto<small>Provala con un conto inventato</small></span></button>` : `<label class="btn tp-up bl-cam">${blCam}<span>Foto del conto<small>Poi tocchi chi ha preso cosa</small></span><input type="file" id="bl-f" accept="image/jpeg,image/png,image/webp" aria-label="Foto del conto"></label>`;
const blCam = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M6 3.500h12v17l-2-1.400-2 1.400-2-1.400-2 1.400-2-1.400-2 1.400z"/><path d="M9 8h6M9 11.500h6M9 15h3.500"/></svg>`;
V26.blDemo = () => blRead(null);
async function blShrink(f){
  if (f.size > 60e6) throw 0; const im = new Image(); im.src = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); }); await im.decode().catch(() => { if (!im.complete || !im.naturalWidth) throw 0; });
  const W = im.naturalWidth, H = im.naturalHeight; if (Math.min(W, H) < 120) throw 0;
  for (let max = 2200, q = .82; ; max *= .8, q = .72){ const k = Math.min(1, max / Math.max(W, H)), c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, c.width, c.height); const b = tpBare(c.toDataURL("image/jpeg", q)); if (b.length < 2400000 || max < 900) return b; }
}
async function blRead(f){
  const t = TP.t, x = TP.X, ac = new AbortController(); blHold(); let photo; const back = () => x.mode === "items" ? blSheet("all") : tpSheet(null, x);
  try { photo = f ? await blShrink(f) : blSample(); } catch (_){ back(); toast("Questo file non si può aprire come foto. Prova con un JPEG o un PNG."); return; }
  openSheet(`<h2>Leggo il conto…</h2><div class="bl-scan"><img src="${tpB64(photo)}" alt=""><i></i></div><p class="muted small">${BACKEND === "demo" ? "Questo è un conto inventato." : "Di solito pochi secondi. La foto non viene conservata."}</p><div class="actions"><button class="btn" id="bl-stop">Annulla</button></div>`, () => { $("#bl-stop").onclick = () => ac.abort(); });
  const timer = setTimeout(() => ac.abort("late"), 55000), ended = () => TP.t?.id !== t.id || TP.X !== x || !$(".bl-scan");
  try {
    let r; if (BACKEND === "demo"){ await new Promise((ok, no) => { setTimeout(ok, 1900); ac.signal.onabort = () => no(new DOMException("", "AbortError")); }); r = blDemoBill(); }
    else { const h = { "Content-Type": "application/json" }; if (!tpGuest()) h.Authorization = "Bearer " + await freshToken();
      const q = await fetch("/api/receipt", { method: "POST", headers: h, signal: ac.signal, body: JSON.stringify({ trip: t.id, key: tpKey(t.id), photo, lang: LANG }) }); r = await q.json().catch(() => null); if (!q.ok || !r) throw Object.assign(new Error(r?.message || ""), { said: r?.message, code: r?.error }); }
    if (ended()) return; blFill(x, r, t); blSheet("all");
  } catch (e){ if (TP.X !== x || !$(".bl-scan")) return; back(); if (e.name === "AbortError" && ac.signal.reason !== "late") return;
    toast(e.said ? said(e.said) : e.code === "unreadable" ? "Non si legge nessuna voce. Prova con una foto più nitida, con tutto il conto dentro." : e.code === "off" ? "La lettura delle foto non è disponibile al momento. Puoi aggiungere le voci a mano." : navigator.onLine === false ? "Nessuna connessione. Puoi aggiungere le voci a mano." : "Non è stato possibile leggere il conto. Riprova, o aggiungi le voci a mano."); }
  finally { clearTimeout(timer); }
}
/* What was read goes into the form. A cover charge is everyone's; the rest waits to be tapped. */
function blFill(x, r, t){
  const all = Object.fromEntries(t.people.filter(p => x.on[p.id]).map(p => [p.id, 1])); x.mode = "items"; x.ed = null; x.tab = "all"; x.note = "";
  x.bill = (r.lines || []).slice(0, 60).map(l => ({ n: String(l.n || "").slice(0, 60), a: blInt(l.a, 0, 1e9), q: blInt(l.q, 1, 99), w: l.k === "cover" ? { ...all } : {}, k: "new-" + newId() }));
  const sum = x.bill.reduce((s, l) => s + l.a, 0); if (!x.f.title && r.title) x.f.title = String(r.title).slice(0, 80); x.f.amt = r.total > 0 ? blInt(r.total, 1, 1e10) : sum; x.f.auto = !(r.total > 0) || r.total === sum;
  if (/^\d{4}-\d\d-\d\d$/.test(r.day || "") && r.day <= today() && r.day > addDays(today(), -370)) x.f.day = r.day;
  if (r.currency && r.currency !== t.currency) x.note = `Il conto è in ${r.currency} e il viaggio è in ${t.currency}. Metti gli importi che ti hanno addebitato.`;
}
/* the sample bill for people trying Phoenix without an account */
const blDemoBill = () => ({ title: "Trattoria del Faro", total: 11220, day: today(), currency: "", lines: [{ n: "Coperto", a: 1000, q: 4, k: "cover" }, { n: "Spaghetti alle vongole", a: 1800, q: 1 }, { n: "Branzino alla griglia", a: 2200, q: 1 }, { n: "Fritto misto", a: 1600, q: 1 }, { n: "Caprese", a: 1000, q: 1 }, { n: "Vino della casa", a: 1400, q: 1 }, { n: "Spritz", a: 1200, q: 2 }] });
function blSample(){
  const c = document.createElement("canvas"), g = c.getContext("2d"), b = blDemoBill(), f = v => (v / 100).toLocaleString(locale(), { minimumFractionDigits: 2 }); c.width = 520; c.height = 700; g.fillStyle = "#c9b79c"; g.fillRect(0, 0, 520, 700); g.translate(260, 350); g.rotate(-.025); g.translate(-195, -315); g.shadowColor = "rgba(60,30,0,.4)"; g.shadowBlur = 24; g.shadowOffsetY = 10; g.fillStyle = "#fdfcf8"; g.fillRect(0, 0, 390, 630); g.shadowColor = "transparent"; g.fillStyle = "#26221c"; g.textAlign = "center"; g.font = "700 25px Georgia,serif"; g.fillText(b.title, 195, 62); g.font = "16px monospace"; g.fillText(dateLabel(b.day), 195, 92);
  let y = 145; const row = (l, r, big) => { g.font = (big ? "700 21px" : "17px") + " monospace"; g.textAlign = "left"; g.fillText(l, 28, y); g.textAlign = "right"; g.fillText(r, 362, y); y += 40; }; for (const l of b.lines) row((l.q > 1 ? l.q + "x " : "") + l.n, f(l.a)); row(say("Servizio") + " 10%", f(b.total - b.lines.reduce((s, l) => s + l.a, 0))); y += 12; g.fillRect(28, y - 38, 334, 1.5); row(say("Totale"), f(b.total), 1); return tpBare(c.toDataURL("image/jpeg", .85));
}

/* ---------- settling up ---------- */
V26.tpSettleUp = () => { const t = TP.t, l = tpSettle(tpBal(t)); if (!l.length){ closeSheet(); toast("Siete tutti in pari"); return; } TP.S = l;
  const mine = l.filter(p => p.to === t.me);
  openSheet(`<h2>Pareggia i conti</h2><p class="muted" style="margin:-6px 0 14px">${l.length === 1 ? "Un pagamento" : `${l.length} pagamenti`} e siete tutti in pari. Pagatevi come fate di solito, poi segnalo qui.</p>
    <div class="list">${l.map((p, i) => `<div class="li">${tpAv(p.from)}<span class="grow1"><span class="t">${p.from === t.me ? `Devi pagare ${esc(tpNm(p.to))}` : p.to === t.me ? `${esc(tpNm(p.from))} paga te` : `${esc(tpNm(p.from))} paga ${esc(tpNm(p.to))}`}</span><span class="s">${tpMoney(p.amount)}</span></span>${t.closed ? "" : `<button class="btn sm" data-act="tpPaid" data-v="${i}">Pagato</button>`}</div>`).join("")}</div>
    <div class="actions"><button class="btn ghost" data-act="tpRemind" style="margin-right:auto">${mine.length === l.length ? "Mandagli un promemoria" : "Manda questo elenco"}</button><button class="btn" data-act="cancel">Chiudi</button></div>`); };
V26.tpPaid = async (id, v, e, el) => { const p = TP.S[Number(v)], t = TP.t; el.disabled = true; TP.accFor = null;
  try { await tpCall("pw_trip_item", { p_trip: t.id, p_key: tpKey(t.id), p_item: { id: newId() + newId().slice(0, 4), kind: "payment", title: "Pagamento", day: today(), amount: p.amount, payer: p.from, split: { [p.to]: p.amount }, mode: "equal", weights: null }, p_rev: 0 }); await tpAfter("Pagamento registrato"); V26.tpSettleUp(); } catch (x){ el.disabled = false; toast(tpErr(x)); } };
V26.tpRemind = () => { const t = TP.t, nm = p => (t.people.find(x => x.id === p) || {}).name; if (BACKEND === "demo") return demoOnly(); const fmt = c => new Intl.NumberFormat(locale(), { useGrouping: "always", style: "currency", currency: t.currency }).format(c / 100); tpSend(`${t.name}, per essere in pari: ${TP.S.map(p => `${nm(p.from)} paga ${fmt(p.amount)} ${ART("a", nm(p.to))}`).join("; ")}.`, tpUrl(t)); };

/* ---------- your part in your own budget ----------
   For every expense you are in, one transaction: what left your account, divided into your part (your category) and what the
   others owe you ("Owed by friends"). When a friend paid, the account doesn't move: your part goes to your category and the
   same amount is set aside. Once everyone has settled, "Owed by friends" is back at zero and your category holds exactly your part. */
const tpLink = t => (S.meta?.tripLinks || {})[t.me] || null, tpTxId = (item, me) => "tp_" + item + "_" + me.slice(0, 8);
function tpApply(t){
  const L = S.meta && tpLink(t); if (!L || !canEdit() || !accts().length || t.currency !== (S.meta.settings.currency || "EUR") || !cat(L.cat)) return 0;
  let oc = cats().find(c => c.owed); if (!oc){ oc = { id: newId(), group: cat(L.cat).group, name: "Crediti dagli amici", emoji: "🤝", owed: true }; S.meta.cats.push(oc); save("meta"); }
  const acc = acct(L.acc)?.onBudget ? L.acc : accts().find(a => a.onBudget)?.id; if (!acc) return 0;
  const nm = p => (t.people.find(x => x.id === p) || {}).name || "Qualcuno", have = new Map(allTx().filter(x => x.trip === t.id && x.tripP === t.me).map(x => [x.id, x])); let n = 0;
  for (const i of t.items){
    const paid = i.payer === t.me ? i.amount : 0, my = Number(i.split[t.me] || 0); if (!paid && !my) continue;
    const id = tpTxId(i.id, t.me), x = have.get(id); have.delete(id); let amount, parts;
    if (i.kind === "payment"){ amount = my - paid; parts = [{ cat: oc.id, amount }]; } else { amount = -paid; parts = [{ cat: L.cat, amount: -my }, { cat: oc.id, amount: my - paid }].filter(p => p.amount); }
    const to = Object.keys(i.split)[0], w = { date: i.day, amount, payee: i.kind === "payment" ? nm(paid ? to : i.payer) : i.title, memo: i.kind === "payment" ? `${t.name}, per pareggiare` : paid ? t.name : `${t.name}, ${nm(i.payer)} ha pagato ${tpMoney(i.amount, t.currency).replace(/•+/, plain(i.amount))}`, cat: parts.length > 1 ? null : parts[0].cat, parts: parts.length > 1 ? parts : null, account: TP.accFor === i.id && TP.acc && acct(TP.acc) ? TP.acc : x?.account && acct(x.account) ? x.account : acc };
    const sig = o => JSON.stringify([o.date, o.amount, o.payee, o.memo, o.cat || null, (o.parts || []).map(p => [p.cat, p.amount]), o.account]);
    if (x && sig(x) === sig(w)) continue; putTx({ ts: Date.now(), cleared: false, ...(x || {}), ...w, id, trip: t.id, tripP: t.me, tripI: i.id }); n++;
  }
  for (const id of have.keys()){ removeTx(id); n++; }
  if (n) invalidate(); TP.accFor = null; return n;
}
function tpBudgetBox(t, part, mine){
  if (!S.meta || !accts().length || !S.plan) return ""; const L = tpLink(t), cur = S.meta.settings.currency || "EUR", h = `<section><h2>In “${esc(S.plan.name)}”</h2><div class="panel">`;
  if (!canEdit()) return ""; if (t.currency !== cur) return h + `<p style="margin:0" class="muted">Questo viaggio è in ${esc(t.currency)} e il tuo budget è in ${esc(cur)}, quindi la tua quota non può contare lì.</p></div></section>`;
  if (L && cat(L.cat)) return h + `<p style="margin:0">La tua quota, <b>${tpMoney(part)}</b>, conta in ${esc(cat(L.cat).name)}. ${mine > 0 ? `I <b>${tpMoney(mine)}</b> che ti devono gli amici non contano come spesa.` : mine < 0 ? `<b>${tpMoney(-mine)}</b> sono da parte per pagare gli amici.` : "Nessuno deve niente a nessuno."}</p><div class="row" style="gap:8px;margin-top:12px"><button class="btn sm" data-act="tpCount">Modifica</button><button class="btn sm ghost" data-act="tpUncount">Smetti di contarla</button></div></div></section>`;
  return h + `<p style="margin:0 0 12px">Conta la tua quota di questo viaggio nel tuo budget. Se paghi per tutti, è spesa solo la tua parte; il resto resta separato finché gli amici non ti rimborsano.</p><button class="btn" data-act="tpCount">Conta la mia quota</button></div></section>`;
}
V26.tpCount = () => { const t = TP.t, L = tpLink(t), cs = cats().filter(c => !c.ccAccount && !c.owed && !c.hidden), g = L?.cat || cs.find(c => /vacation|holiday|travel|trip|viag|vacan|férias/i.test(c.name))?.id || "";
  openSheet(`<h2>Conta la mia quota</h2><label class="f">La tua quota va in<select id="tp-cc">${groups().map(gr => { const l = cs.filter(c => c.group === gr.id); return l.length ? `<optgroup label="${esc(gr.name)}">${l.map(c => `<option value="${c.id}" ${c.id === g ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select></label>
    <label class="f">Di solito paghi da<select id="tp-ca">${accts().filter(a => a.onBudget && !a.closed).map(a => `<option value="${a.id}" ${a.id === L?.acc ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
    <p class="muted small">Tutto quello che ti riguarda viene aggiunto ora a questo budget e tenuto aggiornato. Se hai già scritto o importato qualcosa che hai pagato, comparirà sotto “Da controllare”, così puoi togliere la copia.</p>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="tpCountGo">Contala</button></div>`); };
V26.tpCountGo = () => { const t = TP.t; S.meta.tripLinks = { ...(S.meta.tripLinks || {}), [t.me]: { trip: t.id, cat: $("#tp-cc").value, acc: $("#tp-ca").value } }; save("meta"); closeSheet(); tpApply(t); render(); toast("Ora la tua quota conta nel tuo budget"); };
V26.tpUncount = () => openSheet(`<h2>Smettere di contare questo viaggio?</h2><p>Le nuove spese non entreranno nel tuo budget. E quelle che ci sono già?</p><div class="tp-w"><button class="btn" data-act="tpUncountGo" data-v="remove">Toglile dal mio budget</button><button class="btn" data-act="tpUncountGo" data-v="keep">Tienile come transazioni normali</button></div><div class="actions"><button class="btn" data-act="cancel">Annulla</button></div>`);
V26.tpUncountGo = (id, v) => { const t = TP.t, L = { ...S.meta.tripLinks }; delete L[t.me]; S.meta.tripLinks = L; save("meta");
  for (const x of allTx().filter(x => x.trip === t.id && x.tripP === t.me)) if (v === "remove") removeTx(x.id); else { const y = { ...x }; delete y.trip; delete y.tripP; delete y.tripI; putTx(y); }
  if (!allTx().some(x => legs(x).some(p => cat(p.cat)?.owed))){ S.meta.cats = cats().filter(c => !c.owed); save("meta"); } invalidate(); closeSheet(); render(); toast("Fatto, non conta più"); };
/* Tapping one of these in the budget opens the trip, where it can be changed. */
function tpFromTx(x){ if (!(TP.list || []).some(t => t.id === x.trip)) return false; closeSheet(); location.hash = "trip/" + x.trip; return true; }

/* ---------- sample trips (?demo): the same answers as the database, kept in memory ---------- */
let TPD = null;
function tpDemoData(){
  const P = (id, name, account, joined = true) => ({ id, name, account, joined }), d = n => addDays(today(), -n), eq = (a, ids, s) => tpDivide(a, Object.fromEntries(ids.map(k => [k, 1])), s), E = (id, title, day, amount, payer, ids) => ({ id, kind: "expense", title, day, amount, payer, split: eq(amount, ids, id), mode: "equal", weights: null, by: payer, rev: 1 });
  const A = "p-anna", L = "p-luca", M = "p-marta", O = "p-paolo", all = [A, L, M, O];
  return [{ id: "demo-sardinia", name: "Sardegna", currency: CUR0, photo: "sea", rev: 5, closed: false, link: "0".repeat(32), me: A, owner: true, people: [P(A, "Anna", true), P(L, "Luca", true), P(M, "Marta", false), P(O, "Paolo", false)], items: [{ ...E("dinner-port", "Cena al porto", d(3), 9600, M, all), mode: "amount", weights: { v: 1, who: all, on: [0, 1, 2, 3], l: [["Coperto", 1000, 4, { 0: 1, 1: 1, 2: 1, 3: 1 }], ["Spaghetti alle vongole", 1800, 1, {}], ["Branzino alla griglia", 2200, 1, {}], ["Fritto misto", 1600, 1, {}], ["Caprese", 1000, 1, {}], ["Vino della casa", 1400, 1, {}], ["Acqua", 400, 2, {}], ["Caffè", 200, 1, {}]] } }, E("ferry-one", "Traghetto", d(4), 18000, L, [A, L, M]), E("car-hire", "Auto a noleggio", d(4), 21200, L, all), E("villa-dep", "Villa", d(12), 64000, A, all)] },
    { id: "demo-marrakech", name: "Marrakech", currency: CUR0, photo: "market", rev: 2, closed: false, link: "1".repeat(32), me: A, owner: false, people: [P(M, "Marta", true), P(A, "Anna", true), P("p-nina", "Nina", false)], items: [E("riad-dep", "Caparra del riad", d(9), 17460, M, [M, A, "p-nina"])] },
    { id: "demo-dolomites", name: "Weekend sulle Dolomiti", currency: CUR0, photo: "rock", rev: 4, closed: true, link: "2".repeat(32), me: A, owner: true, people: [P(A, "Anna", true), P(L, "Luca", true)], items: [{ id: "settle-one", kind: "payment", title: "Pagamento", day: d(80), amount: 9000, payer: L, split: { [A]: 9000 }, mode: "equal", weights: null, rev: 1 }, E("rifugio-1", "Rifugio", d(84), 18000, A, [A, L])] }];
}
const tpDemoWho = id => { TPD = TPD || tpDemoData(); const t = TPD.find(x => x.id === id); return t ? t.people.filter(p => p.id !== t.me).map(p => ({ name: p.name, can: p.account })) : (S.members || []).filter(m => m.user_id !== myUid()).map(m => ({ name: m.name, can: true })); };
async function tpDemo(fn, a){
  TPD = TPD || tpDemoData(); const c = x => JSON.parse(JSON.stringify(x)), t = TPD.find(x => x.id === a.p_trip), bump = () => { t.rev++; t.items.sort((x, y) => y.day.localeCompare(x.day)); };
  if (fn === "pw_trip_undelete"){ TPD = [tpDemo.last, ...TPD]; return; }
  if (fn === "pw_trips") return TPD.filter(x => !(x.hidden && x.closed)).map(x => ({ id: x.id, name: x.name, currency: x.currency, photo: x.photo, cover: x.cover, small: x.small, rev: x.rev, closed: x.closed, owner: x.owner, me: x.me, people: x.people.length, spent: x.items.filter(i => i.kind === "expense").reduce((s, i) => s + i.amount, 0), balance: tpBal(x)[x.me] }));
  if (fn === "pw_trip_new"){ const me = "p-" + newId(), x = { id: "demo-" + newId(), name: a.p_name, currency: a.p_currency, photo: a.p_photo, rev: 1, closed: false, link: "3".repeat(32), me, owner: true, people: [{ id: me, name: S.userName, account: true, joined: true }, ...a.p_people.map(n => ({ id: "p-" + newId(), name: n, account: false, joined: false }))], items: [] }; TPD.unshift(x); return x.id; }
  if (!t) throw Object.assign(new Error("nessun accesso a questo viaggio"), { code: "42501" });
  if (fn === "pw_trip_get") return t.rev === a.p_rev ? { same: true, rev: t.rev } : c(t);
  if (fn === "pw_trip_item"){ const o = t.items.find(i => i.id === a.p_item.id); if (o && o.rev !== a.p_rev) return { ok: false, item: c(o) }; const n = { ...c(a.p_item), by: t.me, rev: (a.p_rev || 0) + 1 }; t.items = t.items.filter(i => i !== o).concat(n); bump(); return { ok: true, item: c(n) }; }
  if (fn === "pw_trip_item_del"){ t.items = t.items.filter(i => i.id !== a.p_id); bump(); return; }
  if (fn === "pw_trip_person"){ if (a.p_action === "add") t.people.push({ id: "p-" + newId(), name: a.p_name, account: false, joined: false }); else if (a.p_action === "rename") t.people.find(p => p.id === a.p_person).name = a.p_name; else { if (t.items.some(i => i.payer === a.p_person || i.split[a.p_person])) throw new Error("Fa parte di una spesa. Prima toglila da lì."); t.people = t.people.filter(p => p.id !== a.p_person); } bump(); return; }
  if (fn === "pw_trip_set"){ if (a.p_action === "rename") t.name = a.p_value; if (a.p_action === "photo"){ t.photo = a.p_value; t.cover = t.small = t.body = undefined; } if (a.p_action === "close") t.closed = true; if (a.p_action === "reopen") t.closed = false; if (a.p_action === "delete"){ tpDemo.last = t; TPD = TPD.filter(x => x !== t); } bump(); }
  if (fn === "pw_trip_photo") return t.cover ? { ver: t.cover, body: t.body } : null;
  if (fn === "pw_trip_photo_set"){ t.photo = ""; t.body = a.p_body; t.small = a.p_small; t.cover = a.p_body ? newId() : undefined; bump(); }
  if (fn === "pw_trip_hide") t.hidden = a.p_hide;
}

window.Trips = { takes: tpTakes, render: tpRender, guest: tpGuestStart, fromTx: tpFromTx, pending: tpPend, invite: tpInvite, keep: o => tpKeep(TP_ASK, o) };
