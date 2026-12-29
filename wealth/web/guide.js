/* Phoenix: how it works (gd-). A page with the idea, a routine and tips, and a short tour of each screen on the person's own figures.
   Loaded after the main script in index.html and uses its functions. What was seen stays on this device; nothing is sent.
   A stop points at something that's on the screen (sel). A stop whose target isn't there, for example because there's no history yet, is left out. */
const GD = { sec: "", i: 0, l: [], el: null, back: null, mo: null }, GD_K = "phoenix.wealth.guide";
const gdMem = () => { try { return JSON.parse(localStorage.getItem(GD_K)) || {}; } catch (_) { return {}; } }, gdKeep = o => { try { localStorage.setItem(GD_K, JSON.stringify({ ...gdMem(), ...o })); } catch (_) {} };
const gdRow = () => { const l = [...document.querySelectorAll(".crow[data-cid]")].filter(r => { const c = cat(r.dataset.cid); return c && !c.ccAccount && !c.owed && r.offsetParent; }), B = budgetFor(S.month).rows; return l.find(r => B[r.dataset.cid].assigned > 0 && B[r.dataset.cid].available > 0) || l[0] || null; }, gdIn = (r, q) => r ? r.querySelector(q) : null;
const GD_S = {
  overview: { n: "Overview", s: "Where you stand, and what to do now", l: [
    { el: () => document.querySelector(".ov-now .ov-m"), t: "What you have", s: "The money in the accounts you follow, added up. The line below it says how long it has to last." },
    { el: () => document.querySelectorAll(".ov-now .ov-m")[1], t: "Left to plan", s: "Money without a category yet. Bring it to zero: then all of it has a purpose, and nothing is spent twice.", tip: "“Plan it” suggests how to share it out: bills first, then everyday, then goals." },
    { el: () => document.querySelector(".ov-c .nx"), t: "What to do now", s: "The few things that need you, the most urgent first. If you only have a minute, do these." },
    { el: () => document.querySelector(".ov-c .ltr-card"), t: "Your letters", s: "A short look back every week, month and quarter, with steps for what comes next.", tip: "Mark the one-offs in the monthly letter. Every estimate gets better from it." },
    { el: () => document.querySelector(".r9 .r9-svg"), f: "drag", t: "Next 90 days", s: "Where your balance is going, with your pay, your bills and what you usually spend.", tip: "Slide a finger along the line to read any day. “Details” shows what it's made of." },
    { el: () => document.querySelector("#fab:not([hidden])"), f: "tap", t: "Add what you spend", s: "Amount, shop, saved. Phoenix remembers which category a shop belongs to." }] },
  budget: { n: "Budget", s: "Give your money a purpose", l: [
    { el: () => document.querySelector(".rtabar"), t: "Start here", s: "What you can still plan this month. If it's below zero, you planned more than you have: lower a few amounts." },
    { id: "set", el: () => gdIn(gdRow(), ".assign-in"), f: "tap", t: "Set aside", s: "What this category gets for the month. Tap it to change it.", tip: "+50 adds and −20 takes away. You never have to work out the new total." },
    { el: () => gdIn(gdRow(), ".chip"), t: "Left", s: "What you can still spend on it. Look here before you buy something, not at your bank balance.", tip: "What's left at the end of the month stays in the category." },
    { id: "hold", el: gdRow, f: "hold", t: "Press and hold a line", s: "Move money to another category, change its target or see what you bought, without opening it." },
    { el: () => document.querySelector('[data-act="autoOpen"]'), f: "tap", t: "Fill in the whole month", s: "Repeat last month, use what you really spend, or fill what's still missing." },
    { el: () => document.querySelector(".monthsw"), t: "Plan the next month too", s: "Paid at the end of the month? Go one month ahead and share out the money there." }] },
  accounts: { n: "Accounts", s: "Check it against your bank", l: [
    { el: () => document.querySelector('#app .list .li[data-act="openAcct"]')?.closest(".list"), t: "Two kinds of accounts", s: "Money in a budget account is what you plan with. A tracking account, like investments, only counts toward your net worth." },
    { el: () => document.querySelector('#app [data-act="import"]'), f: "tap", t: "Bring your history", s: "Import a file from your bank or from YNAB. After three full months, the estimates get good." },
    { el: () => document.querySelector('#app .li[data-act="openAcct"]'), f: "tap", t: "Open an account", s: "Every purchase is in there, with a search.", tip: "“Check with bank” compares the balance with your bank's and helps you find the difference. Once a month is enough." }] },
  reports: { n: "Reports", s: "See where it went, and try decisions", l: [
    { el: () => document.querySelector(".rp-t"), f: "drag", t: "Seven reports", s: "Slide the strip sideways to see them all." },
    { go: "spending", el: () => document.querySelector("#app .panel"), t: "Where it went", s: "Tap a category to see each purchase.", tip: "Leave out big ones like the rent, and the rest becomes easier to compare." },
    { go: "cal", el: () => document.querySelector("#app .panel"), t: "Day by day", s: "The darker the day, the more you spent. Tap one to see what it was." },
    { go: "subs", el: () => document.querySelector("#app .panel, #app .list"), t: "Subscriptions", s: "Phoenix finds what comes back by itself, and tells you when a price goes up." },
    { go: "fc", el: () => document.querySelector("#app .wi-presets") || document.querySelector("#app .panel"), t: "Try a decision first", s: "A higher rent, a new car, less takeout: see what it does to your balance before you decide." }] },
  trips: { n: "Trips and shared budgets", s: "Split costs, or plan together", l: [
    { el: () => document.querySelector("#app .bd-l"), t: "Your budgets", s: "One for yourself, one for your household. Tap one to open it. Each keeps its own figures." },
    { el: () => document.querySelector("#app .bd-l .li"), f: "swipe", t: "Swipe a line to the left", s: "Turn on news about it, remind the others, or delete it." },
    { el: () => document.querySelectorAll("#app .bd-h")[1]?.nextElementSibling, t: "Trips and groups", s: "Everyone adds what they paid, and Phoenix works out who owes whom. Friends don't need an account." },
    { el: () => document.querySelector('#app [data-act="tpMake"]'), f: "tap", t: "Start one", s: "Give it a name, send the link, and your friends are in.", tip: "It works for a shared flat too, not only for trips." }] }
};
const GD_O = Object.keys(GD_S);

/* ---------- the page: the idea, the tours, a routine, tips ---------- */
const GD_R = [
  ["💶", "When you're paid", "3 minutes", "Share out the new money: bills first, then everyday, then goals. Leave nothing without a category.", "plan", "Plan it"],
  ["👀", "Before you buy something", "5 seconds", "Look at “Left” in its category, not at your bank balance. Not enough? Move some from another one, on purpose.", "", ""],
  ["📬", "Once a week", "1 minute", "Read the weekly letter and do what's under “What to do now”.", "", ""],
  ["📅", "On the 1st", "5 minutes", "Read the monthly letter, mark the one-offs and take its steps. Then check your accounts against the bank.", "month", "Last month's letter"]];
const GD_T = [
  ["Press and hold a category", "Move money, change the target or see its purchases straight from the list.", "hold"],
  ["Add and take away", "Tap an amount and type +50 or −20. Phoenix works out the new total.", "set"],
  ["Find anything", "Search for a shop, a category, a note, or an amount like 12,50.", "find"],
  ["Can I afford it?", "Type a price and see what it does to your month and your goals.", "afford"],
  ["One receipt, several categories", "Food and shampoo in one shop? Open the purchase and split it.", ""],
  ["See what “usual” means", "“Details” in the next 90 days shows what each category costs you, over 3, 6 or 12 months.", "r9"],
  ["Let purchases arrive by themselves", "Pay with Apple Pay, and the purchase is waiting in Phoenix. You set it up once, on your iPhone.", "pay"],
  ["Hide your amounts", "The eye at the top hides every figure, for when someone's looking over your shoulder.", "hide"],
  ["No connection? Carry on", "Purchases you add on the metro are sent once you're online again.", ""]];
V26.gdOpen = () => { gdKeep({ off: 1 }); if (document.querySelector(".gd-c")) render(); const done = gdMem().done || {}, own = BACKEND === "supabase" && S.plan, trip = !!window.Trips;
  const act = (v, l) => v ? `<button class="btn sm" data-act="gdTry" data-v="${v}">${l}</button>` : "";
  openSheet(`<h2>How Phoenix works</h2>
    <h3 class="gd-hd">The idea</h3><ol class="gd-idea"><li><b>Only plan money you have.</b> What's in your accounts today, not what may come.</li><li><b>Give all of it a purpose.</b> Rent, food, a holiday. “Left to plan” goes to zero.</li><li><b>Look at “Left” before you buy.</b> Your bank balance doesn't know that the rent is still coming.</li></ol>
    <h3 class="gd-hd">Show me around</h3><p class="muted small gd-p">On your own screens, less than a minute each.</p><div class="pf-l">${GD_O.filter(k => k !== "trips" || trip).map(k => `<button class="pf-g" data-act="gdGo" data-v="${k}"><span class="grow1"><b>${GD_S[k].n}</b><span>${GD_S[k].s}</span></span>${done[k] ? `<em class="gd-ok">Seen</em>` : ""}<i aria-hidden="true">›</i></button>`).join("")}</div>
    <h3 class="gd-hd">A routine that works</h3>${GD_R.map(([i, t, d, s, v, l]) => `<div class="lr-i"><span class="nx-e" aria-hidden="true">${i}</span><div class="lr-t"><b>${t}</b><em class="gd-d">${d}</em><span>${s}</span>${v === "plan" && !canEdit() ? "" : act(v, l)}</div></div>`).join("")}
    <h3 class="gd-hd">Tips and tricks</h3>${GD_T.filter(x => x[2] !== "pay" || own || BACKEND === "demo").map(([t, s, v]) => `<div class="gd-r"><span class="grow1"><b>${t}</b><span>${s}</span></span>${act(v, "Try it")}</div>`).join("")}
    <div class="actions"><button class="btn primary" data-act="cancel">Done</button></div>`); };
V26.gdTry = (id, v) => {
  if (v === "hold" || v === "set") return gdStart("budget", v); closeSheet();
  if (v === "find") return qsOpenW(); if (v === "afford") return openAfford(); if (v === "pay") return V26.pyOpen(); if (v === "hide"){ toggleHide(); return; }
  if (v === "plan") return budgetFor(curMonth()).rta > 0 ? V26.ppOpen() : (toast("Everything is planned already"), go("budget"));
  if (v === "month") return openLetter("monthly"); if (v === "r9") return radar90().known ? V26.r9Open() : toast("This needs a full month of history first"); };
/* offered once, at the top of the overview, until it's taken or turned down */
const gdCard = () => EMBED || gdMem().off || !accts().length ? "" : `<section class="gd-c" aria-label="How Phoenix works"><span class="grow1"><b>How Phoenix works</b><span>A short tour, with tips</span></span><button class="btn primary sm" data-act="gdGo" data-v="overview">Show me</button><button class="iconbtn" data-act="gdNo" aria-label="No thanks">×</button></section>`;
V26.gdNo = () => { gdKeep({ off: 1 }); render(); toast("You'll find it in Settings, under “How Phoenix works”"); };

/* ---------- the tour ---------- */
V26.gdGo = (id, v) => gdStart(GD_S[v] ? v : "overview");
function gdStart(sec, only){
  gdKeep({ off: 1 }); closeSheet(); closeCtxMenu(); GD.back = GD.back || { report: S.report, month: S.month }; S.account = null; S.editCats = false;
  if (sec === "budget") S.month = curMonth(); if (sec === "reports") gdReport("spending"); if (sec === "trips") V26.bdOpen(); else go(sec);
  const want = sec === "trips" ? "budgets" : sec, t0 = Date.now(), n0 = performance.now(), wait = () => { if (S.view !== want && performance.now() - n0 < 1500) return setTimeout(wait, 40);
    render(); GD.sec = sec; GD.only = only || ""; GD.l = GD_S[sec].l.filter(s => only ? s.id === only : s.go ? s.go !== "fc" || wiBase() : s.el()); GD.i = 0; if (!GD.l.length){ gdShut(); toast("There's nothing to show here yet"); return; } gdDraw(1); };
  setTimeout(wait, 60);
}
function gdReport(v){ S.report = v; if (v === "spending"){ S.period = "1"; S.repMonth = curMonth(); } }
function gdDraw(way){
  const s = GD.l[GD.i]; if (!s) return gdDone(); if (s.go && S.report !== s.go){ gdReport(s.go); render(); }
  if (!s.el()){ GD.l.splice(GD.i, 1); if (way < 0) GD.i = Math.max(0, GD.i - 1); return gdDraw(way); }                     // nothing there: leave it out
  const n = GD.l.length, last = GD.i === n - 1; let o = GD.el;
  if (!o){ o = GD.el = document.createElement("div"); o.id = "gd"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-labelledby", "gd-t"); o.innerHTML = `<div class="gd-h"><i></i></div><div class="gd-b"></div>`; document.body.append(o); $("#app").style.paddingBottom = "80vh";                                      // room below, so that the last things on a page can be brought up too
    for (const e of ["touchmove", "wheel"]) o.addEventListener(e, x => { const q = x.target.closest(".gd-b"); if (!q || q.scrollHeight <= q.clientHeight) x.preventDefault(); }, { passive: false });
    GD.mo = new MutationObserver(() => requestAnimationFrame(() => GD.el && gdPlace())); GD.mo.observe($("#app"), { childList: true }); addEventListener("resize", gdPlace); }
  o.classList.remove("end"); o.querySelector(".gd-h").dataset.f = s.f || "";
  o.querySelector(".gd-b").innerHTML = `<div class="gd-top"><span>${GD.only ? "Try it" : `${GD_S[GD.sec].n}, ${GD.i + 1} of ${n}`}</span><button class="iconbtn" data-act="gdShut" aria-label="Close">×</button></div><h3 id="gd-t">${s.t}</h3><p>${s.s}</p>${s.tip ? `<p class="gd-tip"><b>Tip</b> ${s.tip}</p>` : ""}
    <div class="gd-a">${GD.i ? `<button class="btn ghost" data-act="gdStep" data-v="-1">Back</button>` : ""}<button class="btn primary" data-act="${GD.only ? "gdShut" : "gdStep"}" data-v="1">${GD.only ? "I'll try it" : last ? "Done" : "Next"}</button></div>`;
  gdPlace(1); o.querySelector(".gd-a .primary").focus({ preventScroll: true });
}
/* The window around the target and the text beside it, both between the bar at the top and the one at the bottom. */
function gdPlace(move){
  const s = GD.l[GD.i], el = s && s.el(), o = GD.el; if (!el || !o || o.classList.contains("end")) return;
  const b = o.querySelector(".gd-b"), h = o.querySelector(".gd-h"), P = 7, G = 14, links = document.querySelector(".pxlinks"), low = links && getComputedStyle(links).position === "fixed" ? links.getBoundingClientRect().top : innerHeight, top = $("#pxnav").getBoundingClientRect().bottom + 10, end = low - 10, bh = b.offsetHeight, fixed = getComputedStyle(el).position === "fixed";
  let r = el.getBoundingClientRect(); const hh = Math.min(r.height + P * 2, Math.max(70, end - top - bh - G));
  if (move === 1 && !fixed){ scrollTo(0, scrollY + r.top - P - top - Math.max(0, (end - top - hh - G - bh) / 2)); r = el.getBoundingClientRect(); }
  const x = Math.max(6, r.left - P), w = Math.min(innerWidth - 6, r.right + P) - x, y = r.top - P, under = y + hh + G + bh <= end + 2 || y - G - bh < top - 2, by = under ? Math.min(y + hh + G, end + 2 - bh) : y - G - bh, bw = b.offsetWidth, wide = innerWidth > 700;
  h.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px;border-radius:${Math.min(20, hh / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) + P || 14)}px`;
  b.style.top = by + "px"; b.style.left = (wide ? Math.max(16, Math.min(innerWidth - bw - 16, x + w / 2 - bw / 2)) : (innerWidth - bw) / 2) + "px";
}
V26.gdStep = (id, v) => { const d = Number(v) || 1; if (d > 0 && GD.i >= GD.l.length - 1) return gdDone(); GD.i = Math.max(0, GD.i + d); gdDraw(d); };
/* the end of a screen: go on to the next one, or stop */
function gdDone(){
  const done = { ...(gdMem().done || {}), [GD.sec]: 1 }; gdKeep({ done }); const nx = GD_O.slice(GD_O.indexOf(GD.sec) + 1).concat(GD_O).find(k => !done[k] && (k !== "trips" || window.Trips)), o = GD.el; if (!o) return;
  o.classList.add("end"); const b = o.querySelector(".gd-b"); b.style.cssText = "";
  b.innerHTML = `<h3 id="gd-t">${nx ? `${GD_S[GD.sec].n}: done` : "You know your way around"}</h3><p>${nx ? `Go on with ${GD_S[nx].n}, or start using it. The tour, a routine and tips are always in Settings, under “How Phoenix works”.` : "The routine and the tips are always in Settings, under “How Phoenix works”."}</p>
    <div class="gd-a"><button class="btn ghost" data-act="gdShut">Enough for now</button>${nx ? `<button class="btn primary" data-act="gdGo" data-v="${nx}">Go on</button>` : `<button class="btn primary" data-act="gdTips">Tips and tricks</button>`}</div>`;
  b.querySelector(".primary").focus({ preventScroll: true });
}
function gdOff(){ if (!GD.el) return; $("#app").style.paddingBottom = ""; GD.el.remove(); GD.el = null; GD.mo?.disconnect(); removeEventListener("resize", gdPlace); }
function gdShut(){ gdOff(); const k = GD.back; GD.back = null; if (k){ S.report = k.report; S.month = k.month; } render(); }
V26.gdShut = gdShut;
V26.gdTips = () => { gdShut(); V26.gdOpen(); const h = [...document.querySelectorAll(".gd-hd")].at(-1); h?.scrollIntoView({ block: "start" }); };
document.addEventListener("keydown", e => { if (!GD.el) return; const end = GD.el.classList.contains("end");
  if (e.key === "Escape") gdShut(); else if (!end && !GD.only && e.key === "ArrowRight") V26.gdStep("", 1); else if (!end && !GD.only && e.key === "ArrowLeft" && GD.i) V26.gdStep("", -1);
  else if (e.key === "Tab"){ const l = [...GD.el.querySelectorAll("button")], i = l.indexOf(document.activeElement); l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus(); } else return; e.preventDefault(); e.stopImmediatePropagation(); }, true);
document.head.insertAdjacentHTML("beforeend", `<style>
#gd{position:fixed;inset:0;z-index:65;touch-action:none;animation:fade .2s ease} #gd.end{background:rgba(1,8,18,.62);display:grid;place-items:center} #gd.end .gd-h{display:none}
.gd-h{position:absolute;box-shadow:0 0 0 2px #fff,0 0 0 200vmax rgba(1,8,18,.62);transition:left .32s var(--ease),top .32s var(--ease),width .32s var(--ease),height .32s var(--ease)}
.gd-h i{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(10,102,228,.28);border:2px solid var(--accent);opacity:0} .gd-h[data-f="tap"] i{animation:gd-tap 1.7s ease-in-out infinite} .gd-h[data-f="hold"] i{animation:gd-hold 2.4s ease-in-out infinite} .gd-h[data-f="drag"] i{animation:gd-drag 3.2s ease-in-out infinite} .gd-h[data-f="swipe"] i{animation:gd-swipe 2.4s ease-in-out infinite}
@keyframes gd-tap{0%,100%{opacity:0;transform:scale(1.5)}35%{opacity:1;transform:scale(1)}50%{opacity:1;transform:scale(.8)}70%{opacity:0;transform:scale(1.7)}}
@keyframes gd-hold{0%{opacity:0;transform:scale(1.5)}20%{opacity:1;transform:scale(1)}28%,75%{opacity:1;transform:scale(.8);box-shadow:0 0 0 0 rgba(10,102,228,.5)}75%{box-shadow:0 0 0 16px rgba(10,102,228,.18)}90%,100%{opacity:0;transform:scale(1.4)}}
@keyframes gd-drag{0%{opacity:0;left:24%}12%{opacity:1;left:24%}80%{opacity:1;left:76%}92%,100%{opacity:0;left:76%}} @keyframes gd-swipe{0%{opacity:0;left:78%}15%{opacity:1;left:78%}65%{opacity:1;left:34%}80%,100%{opacity:0;left:34%}}
.gd-b{position:absolute;width:min(380px,calc(100vw - 28px));background:var(--card);color:var(--ink);border-radius:20px;padding:14px 18px 16px;box-shadow:0 18px 50px rgba(0,0,0,.35);max-height:calc(100vh - 130px);max-height:calc(100dvh - 130px);overflow:auto;overscroll-behavior:contain} #gd.end .gd-b{position:static;padding:22px}
.gd-top{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:var(--inkLight);font-variant-numeric:tabular-nums;margin:-4px -8px 0 0} .gd-b h3{margin:0 0 6px;font-size:19px;letter-spacing:-.02em} .gd-b p{margin:0;font-size:15px;line-height:1.5} .gd-b .gd-tip{margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--accentT);font-size:14px} .gd-a{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:14px} .gd-a .btn{min-height:44px;padding:0 18px;font-size:15px;white-space:nowrap}
.sheet .gd-hd{font-size:17px;margin:26px 0 8px;letter-spacing:-.02em} .gd-p{margin:-4px 0 10px} .gd-idea{margin:0;padding-left:20px;display:grid;gap:9px;line-height:1.5;font-size:15px} .gd-idea li::marker{font-weight:600;color:var(--inkLight)} .pf-g .gd-ok{font-style:normal;font-weight:400;font-size:13px;color:var(--inkLight);background:none;padding:0} .lr-t .gd-d{margin:1px 0 0;color:var(--inkLight)}
.gd-r{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid var(--hair)} .gd-hd+.gd-r{border-top:0} .gd-r .grow1{flex:1;min-width:0} .gd-r b{display:block;font-size:15px} .gd-r .grow1 span{display:block;font-size:14px;line-height:1.45;color:var(--inkLight);margin-top:2px} .gd-r .btn{flex:none;min-height:38px}
.gd-c{display:flex;align-items:center;gap:10px;margin:0 0 16px;padding:12px 10px 12px 18px;border-radius:var(--r);background:var(--card);border:1px solid var(--line)} .gd-c .grow1{flex:1;min-width:0} .gd-c b{display:block;font-size:16px} .gd-c .grow1 span{display:block;font-size:14px;line-height:1.45;color:var(--inkLight);margin-top:2px} .gd-c .btn{flex:none;min-height:40px;padding:0 16px} .gd-c .iconbtn{flex:none}
@media (prefers-reduced-motion: reduce){ #gd,.gd-h i{animation:none !important} .gd-h[data-f]:not([data-f=""]) i{opacity:1} }
</style>`);
window.Guide = { card: gdCard };
if (S.view === "overview" && S.meta?.settings && document.querySelector(".ov-now") && !document.querySelector(".gd-c")) render();                // the overview was drawn before this script arrived
