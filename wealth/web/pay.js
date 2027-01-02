/* Phoenix: purchases that arrive from Apple Pay (py-) and checking an account against the bank (bk-).
   Loaded after the main script in index.html and uses its functions. Database: sql/009_pay.sql.
   An automation on the person's iPhone posts shop, amount and card to pw_pay. They wait in a list until the person adds them.
   A purchase becomes transaction "ap-" + its id, so adding it on two devices still gives one transaction. */
const PY = { on: false, plan: null, last: null, list: [], at: 0, key: null, poll: 0, all: false }, PY_SEEN = "phoenix.wealth.paySeen", PY_KEY = "phoenix.wealth.payKey";
/* While someone sets this up they switch between two apps, and iOS may reload this one. The key stays on the device until they finish, an hour at most. */
const pyKeep = k => { try { k ? localStorage.setItem(PY_KEY, JSON.stringify({ k, u: session?.uid, t: Date.now() })) : localStorage.removeItem(PY_KEY); } catch (_) {} };
const pyKept = () => { try { const o = JSON.parse(localStorage.getItem(PY_KEY)); if (o && o.u === session?.uid && Date.now() - o.t < 36e5) return o.k; if (o) localStorage.removeItem(PY_KEY); } catch (_) {} return null; };
/* The ready-made shortcut, shared from an iPhone as an iCloud link. It asks for the key when it's added (import question on its Text action), and on iOS 27
   it brings its automation along, switched off. Nobody but the person can switch it on. Empty: everyone gets the steps to build it by hand. */
let PAY_LINK = ""; const PAY_NAME = "Phoenix";
const pyHere = () => BACKEND === "demo" || !PY.plan || PY.plan === S.plan?.plan_id || !S.plans.some(p => p.plan_id === PY.plan);
const pyCard = c => (c || "").toLowerCase().replace(/\s+/g, " ").trim();
const pyWhen = at => { const d = new Date(at), day = isoDay(d); return { day, txt: `${day === today() ? "today" : day === addDays(today(), -1) ? "yesterday" : dShort(day)} at ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}` }; };
const isoDay = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
/* "€12.50", "12,50 EUR", "£9.00": the amount, and whether it's in another currency than this budget's. */
function pyAmount(s){
  const mine = S.meta?.settings?.currency || "EUR", SY = { "€": "EUR", "£": "GBP", "zł": "PLN", "R$": "BRL" }, code = (String(s).match(/\b[A-Z]{3}\b/) || [])[0];
  let cur = code || Object.keys(SY).filter(k => String(s).includes(k)).map(k => SY[k])[0] || null;
  if (!cur && /\$/.test(s)) cur = /A\$/.test(s) ? "AUD" : /CA?\$/.test(s) ? "CAD" : ["USD", "CAD", "AUD"].includes(mine) ? mine : "USD"; if (!cur && /¥/.test(s)) cur = "JPY"; if (!cur && /\bkr\b/i.test(s)) cur = ["SEK", "NOK", "DKK"].includes(mine) ? mine : "kr";
  const c = Math.abs(parseAmount(s)); return { cents: cur && cur !== mine ? 0 : c, foreign: !!(cur && cur !== mine && c) };
}
/* Shops arrive in capitals with branch numbers. Use the name you already use, otherwise tidy it. */
function pyName(s){
  const k = normPayee(s), m = payeeMemory(), hit = m[k] || Object.entries(m).filter(([n]) => n.length > 3 && k.startsWith(n + " ")).sort((a, b) => b[0].length - a[0].length).map(x => x[1])[0]; if (hit) return hit.name;
  const old = k && allTx().find(t => t.payee && normPayee(t.payee) === k && !/\d/.test(t.payee)); if (old) return old.payee;
  const t = (s || "").replace(/\s+/g, " ").trim().replace(/(\s+(#?0\d*|#?\d{3,}))+$/, ""); return t && t === t.toUpperCase() && t.length > 4 ? t.toLowerCase().replace(/(^|[\s.'’-])([a-zà-ÿ])/g, (x, a, b) => a + b.toUpperCase()) : t;
}
function pyInfo(p){
  const a = pyAmount(p.amount), name = pyName(p.shop), own = S.meta?.payCats?.[normPayee(p.shop)], open = accts().filter(x => !x.closed), w = pyWhen(p.at);
  const c0 = own && cat(own) ? own : learnedCat(name), c = c0 && c0 !== "rta" && cat(c0) ? c0 : null, ck = pyCard(p.card), kn = S.meta?.payCards?.[ck];
  const cards = open.filter(x => ["checking", "credit"].includes(x.type)), byName = ck && open.find(x => ck.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(ck));
  const acc = kn && acct(kn) && !acct(kn).closed ? kn : byName ? byName.id : cards.length === 1 ? cards[0].id : null, track = acc && !acct(acc).onBudget;
  const dup = a.cents ? allTx().find(t => !String(t.id).startsWith("ap-") && t.amount === -a.cents && !t.xfer && (!acc || t.account === acc) && Math.abs(daysBetween(t.date, w.day)) <= 2) : null;
  return { p, name, cents: a.cents, foreign: a.foreign, cat: track ? null : c, acc, dup, day: w.day, when: w.txt, ready: !!(a.cents && acc && (c || track) && !dup && name),
    need: a.foreign ? `Paid ${p.amount}. Type it in ${S.meta?.settings?.currency || "EUR"}` : !a.cents ? "The amount didn't arrive" : dup ? "Looks like one you added" : !acc ? "Which account?" : !c && !track ? "Needs a category" : "" };
}
function pyCardHtml(){
  if (!PY.list.length || !pyHere() || !canEdit() || !accts().length) return "";
  const l = PY.list.map(pyInfo), ok = l.filter(x => x.ready).length, show = l.slice(0, PY.all ? 300 : l.length === 3 ? 3 : 2);
  return `<section class="panel py" aria-label="Purchases from Apple Pay"><div class="py-h"><span class="grow1"><h2 class="ov-h">From Apple Pay</h2><span class="muted small">${l.length} ${l.length === 1 ? "purchase" : "purchases"} waiting</span></span>${ok ? `<button class="btn primary" data-act="pyAddAll">${ok === l.length ? ok === 1 ? "Add it" : `Add all ${ok}` : `Add ${ok}`}</button>` : ""}</div>
    ${show.map(x => `<button class="py-r" data-act="pyEdit" data-id="${esc(x.p.id)}">${x.cat ? emo(cat(x.cat)) : `<span class="py-q" aria-hidden="true">?</span>`}<span class="grow1"><b>${esc(x.name || "Unknown shop")}</b><span>${x.need ? `<em>${esc(x.need)}</em>, ` : x.cat ? esc(cat(x.cat).name) + ", " : ""}${esc(x.when)}</span></span><b class="py-a">${x.cents ? money(x.cents) : x.foreign ? esc(x.p.amount) : "–"}</b></button>`).join("")}
    ${l.length > 3 ? `<button class="btn ghost sm" data-act="pyMore">${PY.all ? "Show less" : `${l.length - 2} more`}</button>` : ""}</section>`;
}
V26.pyMore = () => { PY.all = !PY.all; render(); };
function pyPut(x, o = {}){
  const acc = o.acc || x.acc, on = acct(acc)?.onBudget;
  putTx({ id: "ap-" + x.p.id, ts: Date.parse(x.p.at) || Date.now(), date: o.day || x.day, account: acc, amount: -(o.cents || x.cents), payee: o.name ?? x.name, cat: on ? o.cat || x.cat : null, cleared: false });
}
/* The waiting list is only cleared once the budget is safely saved. If the app closes first, the next visit does it. */
function pyClear(ids){ PY.list = PY.list.filter(p => !ids.includes(p.id)); if (BACKEND === "demo") return; (PY.out = PY.out || new Set()); ids.forEach(i => PY.out.add(i)); pyFlush(); }
function pyFlush(n = 0){
  clearTimeout(PY.t); if (!PY.out?.size || !canRpc()) return; if (dirty.size || inflight.size){ if (n < 40) PY.t = setTimeout(() => pyFlush(n + 1), 1500); return; }
  const ids = [...PY.out]; rpc("pw_pay_done", { p_ids: ids }).then(() => ids.forEach(i => PY.out.delete(i))).catch(() => { if (n < 5) PY.t = setTimeout(() => pyFlush(n + 1), 8000); });
}
V26.pyAddAll = () => { const l = PY.list.map(pyInfo).filter(x => x.ready), seen = new Set(), go2 = l.filter(x => { const k = x.p.amount + x.p.shop + x.p.at; return seen.has(k) ? false : seen.add(k); }); if (!go2.length) return; go2.forEach(x => pyPut(x)); pyClear(go2.map(x => x.p.id)); render(); toast(`${go2.length} ${go2.length === 1 ? "purchase" : "purchases"} added, ${money(go2.reduce((s, x) => s + x.cents, 0))}`); };
V26.pyEdit = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return; const x = pyInfo(p), cur = S.meta?.settings?.currency || "EUR";
  openSheet(`<h2>${esc(x.name || "A purchase")}</h2><p class="muted small" style="margin-top:-6px">${esc(x.when[0].toUpperCase() + x.when.slice(1))}${p.card ? `, paid with ${esc(p.card)}` : ""}</p>
    ${x.dup ? `<div class="banner"><span>You already have ${money(-x.dup.amount)}${x.dup.payee ? ` at ${esc(x.dup.payee)}` : ""} on ${esc(dShort(x.dup.date))}. If that's this purchase, skip this one.</span></div>` : ""}${x.foreign ? `<div class="banner"><span>You paid ${esc(p.amount)}. Your bank app shows what that was in ${esc(cur)}.</span></div>` : ""}
    <div class="f2"><label class="f">Amount in ${esc(cur)}<input id="py-amt" inputmode="decimal" value="${x.cents ? plain(x.cents) : ""}" placeholder="0.00"></label><label class="f">Shop<input id="py-shop" value="${esc(x.name)}" autocomplete="off"></label></div>
    <label class="f" id="py-cat-w">Category<select id="py-cat">${catOptions(x.cat || "", false, x.day)}</select></label><div class="qa-left t-left" id="py-left" aria-live="polite"></div>
    <div class="f2"><label class="f">Account<select id="py-acc">${x.acc ? "" : `<option value="">Which account is this card?</option>`}${accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${a.id === x.acc ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label><label class="f">Date<input id="py-day" type="date" value="${x.day}"></label></div>
    <p class="muted small">Next time this shop and this card are filled in for you.</p>
    <div class="actions"><button class="btn" data-act="pySkip" data-id="${esc(id)}">Skip it</button><button class="btn primary" data-act="pySave" data-id="${esc(id)}">Add</button></div>`, el => {
    const a = el.querySelector("#py-acc"), f = () => { const no = el.querySelector("#py-cat-w").hidden = !!(a.value && !acct(a.value).onBudget), c = el.querySelector("#py-cat").value; el.querySelector("#py-left").innerHTML = no || !c ? "" : leftLine(c, Math.abs(parseAmount(el.querySelector("#py-amt").value)), el.querySelector("#py-day").value); }; for (const i of ["#py-acc", "#py-cat", "#py-amt", "#py-day"]) el.querySelector(i).addEventListener("input", f); f(); });
};
V26.pySave = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return closeSheet(); const x = pyInfo(p), cents = Math.abs(parseAmount($("#py-amt").value)), acc = $("#py-acc").value, c = $("#py-cat").value, name = $("#py-shop").value.trim();
  if (!cents) return toast("Type the amount"); if (!acc) return toast("Choose the account"); if (acct(acc).onBudget && !c) return toast("Choose a category");
  const m = S.meta, k = normPayee(p.shop), ck = pyCard(p.card); let ch = false;
  if (ck && m.payCards?.[ck] !== acc){ m.payCards = { ...m.payCards, [ck]: acc }; ch = true; }
  if (k && c && acct(acc).onBudget && m.payCats?.[k] !== c){ const e = Object.entries({ ...m.payCats, [k]: c }); m.payCats = Object.fromEntries(e.slice(-400)); ch = true; } if (ch) save("meta");
  pyPut(x, { cents, acc, cat: c, name, day: $("#py-day").value || x.day }); pyClear([id]); closeSheet(); render(); toast(`${name || "Purchase"} added, ${money(cents)}`);
};
V26.pySkip = id => { pyClear([id]); closeSheet(); render(); toast("Skipped"); };

/* ---------- fetching ---------- */
async function pyLoad(force){
  if (!canRpc() || (!force && Date.now() - PY.at < 50000)) return; PY.at = Date.now(); let r; try { r = await rpc("pw_pays", {}); } catch (_) { return; } if (!r) return;
  const was = J([PY.on, PY.plan, PY.list, PY.last, PY.test]), here = PY.plan === S.plan?.plan_id; Object.assign(PY, { on: r.on, plan: r.plan, last: r.last, test: r.test, list: (r.list || []).filter(p => !PY.out?.has(p.id)) });
  if (PY.last) pyKeep(); else pyKept();                    // it works, or the hour is over
  const got = PY.list.filter(p => findTx("ap-" + p.id)).map(p => p.id); if (got.length) pyClear(got);
  if (J([PY.on, PY.plan, PY.list, PY.last, PY.test]) === was) return; if ($("#py-on")) return pySheet();
  if ($("#py-wait")) return pyPaint(); if (!document.querySelector(".sheet") && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) && S.view === "overview") render();
}
function pyDemo(){ if (PY.demo) return; PY.demo = 1; const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); if (d > new Date()) d.setDate(d.getDate() - 1); return d.toISOString(); }; PY.on = true; PY.last = at(12, 40);
  PY.list = [{ id: "d1", amount: CUR0 === "BRL" ? "R$ 23,80" : "€23.80", shop: "ESSELUNGA MILANO 214", card: "Visa", at: at(12, 40) }, { id: "d2", amount: CUR0 === "BRL" ? "R$ 6,20" : "€6.20", shop: "BAR LUCE", card: "Visa", at: at(8, 15) }]; }
/* On the overview: the list itself, and a nudge when it's not set up or waits in another budget. */
function pyTodo(out){
  if (!canRpc()) return; if (PY.list.length && !pyHere()){ const p = S.plans.find(x => x.plan_id === PY.plan); out.push({ i: "📲", t: `${PY.list.length} ${PY.list.length === 1 ? "purchase waits" : "purchases wait"} in “${p.name}”`, s: "They came from Apple Pay", b: "Open", a: "switchPlan", id: p.plan_id }); }
  let seen = 1; try { seen = localStorage.getItem(PY_SEEN); } catch (_) {} if (!PY.on && PY.at && !seen && canEdit() && /iPhone/.test(navigator.userAgent)) out.push({ i: "📲", t: "Let Apple Pay fill in your purchases", s: "Pay with your iPhone, then add it here with one tap", b: "Set up", a: "pyOpen" });
}

/* ---------- setting it up ---------- */
const pyUrl = () => `${SUPA.url}/rest/v1/rpc/pw_pay?apikey=${SUPA.key}`;
V26.pyOpen = async () => { try { localStorage.setItem(PY_SEEN, "1"); } catch (_) {} if (canRpc()) await pyLoad(true); PY.key = PY.on ? PY.key || pyKept() : null; pySheet(); };
function pySheet(){
  const other = PY.on && !pyHere() ? S.plans.find(p => p.plan_id === PY.plan) : null, steps = PY.key;
  const cp = (l, v) => `<button class="btn sm" data-act="pyCopy" data-v="${v}">${l}</button>`;
  const hand = `<p class="muted" style="margin-top:-4px">Do this once, in the Shortcuts app on your iPhone. Come back here to copy each piece.</p>
    <ol class="py-s"><li>Open Shortcuts and tap <b>+</b> for a new shortcut. If it asks you to describe it, tap <b>Edit</b>.</li>
      <li>Tap <b>Automation</b> above the list of actions. Under Apps, choose <b>Wallet</b>, “When I tap a Wallet Card or Pass”. It works for any card; tap <b>Any Card</b> to choose some.</li>
      <li>Search for <b>Get Contents of URL</b> and tap it. Paste this address into it.<span class="py-c">${cp("Copy address", "url")}</span></li>
      <li>Open that action with its small arrow. Set Method to <b>POST</b> and Request Body to <b>JSON</b>.</li>
      <li>Add four <b>Text</b> fields. Type the name on the left. For the last three, tap the right side, <b>Select Variable</b>, <b>Transaction</b>. Then tap the blue word and pick the part.
        <dl><div><dt>key</dt><dd>paste your key ${cp("Copy key", "key")}</dd></div><div><dt>amount</dt><dd><span>Transaction, <b>Amount</b></span></dd></div><div><dt>shop</dt><dd><span>Transaction, <b>Merchant</b></span></dd></div><div><dt>card</dt><dd><span>Transaction, <b>Card or Pass</b></span></dd></div></dl></li>
      <li>Tap the arrow beside Wallet at the top. <b>Automation</b> on, <b>Confirm Before Run</b> off.</li>
      <li>Tap <b>ⓘ</b>, then <b>Privacy</b>, and turn on <b>Allow Running When Locked</b>.</li>
      <li>Tap <b>▶</b> once to check the connection. You don't have to buy anything. If the iPhone asks for permission, tap <b>Always Allow</b>.</li>
      <li>Come back here. When it says <b>Your iPhone is connected</b>, you're done: pay in a shop with your iPhone and the purchase shows up by itself.</li></ol>
    <details class="bk-fix py-o"><summary>iOS 26 or older?</summary><p>Do this in place of steps 1 and 2:</p><ol class="py-s"><li>In Shortcuts, tap <b>Automation</b> at the bottom, then <b>+</b>. Choose <b>Wallet</b> or <b>Transaction</b>.</li><li>Tick your cards, choose <b>Run Immediately</b>, tap <b>Next</b>.</li><li>Tap <b>Create New Shortcut</b> or <b>New Blank Automation</b>.</li></ol><p>Go on with steps 3 to 5 and step 8, then tap <b>Done</b>. The blue word may say <b>Shortcut Input</b> instead of Transaction.</p></details>`, easy = !!PAY_LINK && !PY.hand;
  openSheet(`<h2>Purchases from Apple Pay</h2>${steps ? `${easy ? `<ol class="py-s py-e"><li><b>Add the shortcut</b><p>Your key is copied for you. Paste it when Shortcuts asks for it.</p><a class="btn primary" href="${esc(PAY_LINK)}" target="_blank" rel="noopener" data-act="pyGet">Add the shortcut</a></li>
      <li><b>Switch it on</b><p>Open the shortcut and turn its automation on. Apple leaves this one to you.</p><a class="btn" href="shortcuts://open-shortcut?name=${encodeURIComponent(PAY_NAME)}">Open it in Shortcuts</a></li>
      <li><b>Pay for something</b><p>With Apple Pay, in a shop.</p></li></ol>
    <details class="bk-fix py-o"><summary>No automation in the shortcut?</summary><p>iPhones with iOS 26 or older don't bring it along. Add it once:</p><ol class="py-s"><li>In Shortcuts, tap <b>Automation</b>, then <b>+</b>. Choose <b>Transaction</b> or <b>Wallet</b>.</li><li>Tick your cards, choose <b>Run Immediately</b>, tap <b>Next</b>.</li><li>Choose the shortcut <b>${PAY_NAME}</b>.</li></ol><p class="muted small">Still stuck? <button type="button" class="lnk" data-act="pyHand">Build it by hand</button>, or <button type="button" class="lnk" data-act="pyCopy" data-v="key">copy the key</button> again.</p></details>` : hand}
    <div class="banner py-w" id="py-wait" role="status"></div>
    <p class="muted small">Keep the key to yourself. It can only add purchases to your list. It can't read your budget. It's shown only now; you can make a new one at any time.</p><div class="actions"><button class="btn primary" data-act="pyShut">Done</button></div>`
  : PY.on ? `<div class="banner${PY.last || PY.test ? " gold" : ""}" id="py-on" role="status"><span>${PY.last ? `<b>It's on.</b> The last purchase arrived ${esc(pyWhen(PY.last).txt)}.${PY.test > PY.last ? ` Last checked ${esc(pyWhen(PY.test).txt)}.` : ""}` : PY.test ? `<b>Your iPhone is connected.</b> Checked ${esc(pyWhen(PY.test).txt)}. No purchase has arrived yet.` : "<b>Not connected yet.</b> Nothing has come from your iPhone since you started setting this up."}</span></div>
    ${other ? `<div class="pv-row"><span>Purchases go to <b>${esc(other.name)}</b></span><button class="btn sm" data-act="pyPlan">Send them here instead</button></div>` : ""}
    ${PY.last || PY.test ? "" : `<p>The steps come with a new key. If you've already made the shortcut, paste the new key into it.</p>`}
    <h3>Check that it works</h3><p style="margin:0 0 18px">Open the shortcut in Shortcuts and tap <b>▶</b>. You don't have to buy anything. This page then says when your iPhone was last checked.</p>
    ${PY.last || PY.test ? `<h3>If a purchase is missing</h3><ul class="py-u"><li>Check that mobile data is on for Wallet: Settings, Apps, Wallet.</li><li>The iPhone sometimes misses a payment, and online payments may not come through. Add those by hand.</li><li>Check your balance against the bank now and then. It finds what's missing.</li></ul>` : ""}
    <div class="actions"><button class="btn danger" data-act="pyOff">Turn off</button>${PY.last || PY.test ? `<button class="btn" data-act="pyKey">New key</button><button class="btn primary" data-act="cancel">Close</button>` : `<button class="btn" data-act="cancel">Close</button><button class="btn primary" data-act="pyKey">See the steps</button>`}</div>`
  : `<p>Pay with your iPhone and the purchase waits here, with the category you usually pick. One tap adds it.</p><p>Your bank isn't connected. Your phone sends the shop, the amount and the name of the card, nothing else. They're deleted from the waiting list when you add them, or after 60 days.</p><p class="muted small">You set it up once in the Shortcuts app, in about ${PAY_LINK ? "a minute" : "five minutes"}. It needs an iPhone with iOS 17 or later.</p>
    <div class="actions"><button class="btn" data-act="cancel">Not now</button><button class="btn primary" data-act="pyKey">Set it up</button></div>`}`);
  if (steps) pyPaint(); if (steps || PY.on){ clearInterval(PY.poll); PY.poll = setInterval(() => { if (!$("#py-wait,#py-on")){ clearInterval(PY.poll); return; } if (document.visibilityState === "visible") pyLoad(true); }, 5000); }
}
function pyPaint(){ const el = $("#py-wait"); if (!el) return; const p = PY.last ? PY.list[0] : null; el.classList.toggle("gold", !!(PY.last || PY.test)); el.innerHTML = PY.last ? `<span><b>It works.</b> ${p ? `Just arrived: ${esc(pyName(p.shop) || "A purchase")}${p.amount ? `, ${esc(p.amount)}` : ""}.` : "Your first purchase arrived."}</span>` : PY.test ? `<span><b>Your iPhone is connected.</b> Now pay for something in a shop. You can close this; the purchase will be on the overview.</span>` : `<span>Waiting for your iPhone. Tap <b>▶</b> in the shortcut to check the connection.</span>`; }
V26.pyKey = async () => {
  if (!canRpc()) return demoOnly(); if (PY.on && !PY.key && (PY.last || PY.test) && !confirm("Make a new key? The one on your phone stops working until you paste the new one.")) return;
  try { PY.key = await rpc("pw_pay_key", { p_plan: S.plan.plan_id }); pyKeep(PY.key); PY.on = true; PY.plan = S.plan.plan_id; PY.last = PY.test = null; pySheet(); } catch (e){ toast(rpcMsg(e)); }
};
V26.pyCopy = async (id, v, e, el) => { const t = v === "key" ? PY.key : pyUrl(), was = el.textContent; try { await navigator.clipboard.writeText(t); el.textContent = "Copied"; setTimeout(() => { el.textContent = was; }, 1800); } catch (_) { const i = document.createElement("input"); i.value = t; i.readOnly = true; i.className = "py-i"; el.replaceWith(i); i.focus(); i.select(); toast("Copy it from here"); } };
V26.pyGet = () => { try { navigator.clipboard.writeText(PY.key).catch(() => {}); } catch (_) {} };          // the link itself opens Shortcuts
V26.pyHand = () => { PY.hand = true; pySheet(); };
V26.pyShut = () => { clearInterval(PY.poll); PY.key = null; PY.hand = false; pyKeep(); closeSheet(); render(); };
V26.pyPlan = async () => { try { await rpc("pw_pay_plan", { p_plan: S.plan.plan_id }); await pyLoad(true); pySheet(); } catch (e){ toast(rpcMsg(e)); } };
V26.pyOff = async () => { if (!canRpc()) return demoOnly(); if (!confirm(`Turn this off?${PY.list.length ? ` ${PY.list.length} waiting ${PY.list.length === 1 ? "purchase goes" : "purchases go"} too.` : ""}`)) return; try { await rpc("pw_pay_off", {}); pyKeep(); Object.assign(PY, { on: false, plan: null, last: null, test: null, list: [], key: null }); closeSheet(); render(); toast("Off. You can delete the automation in Shortcuts."); } catch (e){ toast(rpcMsg(e)); } };

/* ================= checking an account against the bank ================= */
const bkAmt = (t, a) => t.account === a ? t.amount : t.xfer === a ? -t.amount : 0, bkOwe = a => a.type === "credit" || a.type === "loan";
const bkLine = a => { const c = a.chk; if (!c) return "Not checked with your bank yet"; const n = daysBetween(c.d, today()); return `Matched your bank ${n < 1 ? "today" : n === 1 ? "yesterday" : `on ${dShort(c.d)}`}`; };
let BK = null;
V26.bkOpen = id => { const a = acct(id); if (!a) return; const pad = asTouch(); BK = { id, digits: "", neg: false };
  openSheet(`<h2>Check ${esc(a.name)}</h2><p>Open your ${a.type === "cash" ? "wallet and count what's in it" : bkOwe(a) ? "bank app and type what you owe on it now" : "bank app and type the balance it shows now"}.</p>
    ${pad ? `<input type="hidden" id="bk-v"><div class="bk-a"><span class="muted small">${bkOwe(a) ? "What you owe" : a.type === "cash" ? "What you have" : "Balance at the bank"}</span><button class="qa-amt" id="bk-amt" data-act="bkAgain" aria-live="polite">${money(0)}</button></div><div id="bk-pad">${!bkOwe(a) && a.type !== "cash" ? `<button class="btn ghost sm bk-neg" data-act="bkNeg" aria-pressed="false">It's below zero</button>` : ""}${padHtml("bkKey")}</div>`
    : `<label class="f">${bkOwe(a) ? "What you owe" : a.type === "cash" ? "What you have" : "Balance at the bank"}<input id="bk-v" inputmode="decimal" placeholder="0.00" autocomplete="off"></label>`}<div id="bk-out" aria-live="polite"></div>
    <div class="actions" id="bk-act"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="bkGo">Compare</button></div>`, el => { const i = el.querySelector("#bk-v"); if (!pad) i.focus(); i.addEventListener("keydown", e => { if (e.key === "Enter") V26.bkGo(); }); i.addEventListener("input", () => { if (BK.d !== undefined){ BK.d = undefined; $("#bk-out").innerHTML = ""; $("#bk-act").innerHTML = `<button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="bkGo">Compare</button>`; } }); });
};
const bkType = () => { const c = padCents(BK.digits) * (BK.neg ? -1 : 1), i = $("#bk-v"); $("#bk-amt").textContent = money(c); i.value = BK.digits ? plain(c) : ""; i.dispatchEvent(new Event("input", { bubbles: true })); };
V26.bkKey = (id, v) => { BK.digits = padKey(BK.digits, v); bkType(); };
V26.bkNeg = (id, v, e, el) => { BK.neg = !BK.neg; el.setAttribute("aria-pressed", BK.neg); bkType(); };
V26.bkAgain = () => { $("#bk-pad").hidden = false; if (BK.d !== undefined) bkType(); };                    // a tap on the amount brings the keys back
/* Which of the not yet cleared ones explain the difference, if any: up to 12 of them, every combination. */
function bkPending(list, need){ const l = list.slice(0, 12); for (let m = 1; m < 1 << l.length; m++){ let s = 0; for (let i = 0; i < l.length; i++) if (m >> i & 1) s += l[i].v; if (s === need) return l.filter((_, i) => m >> i & 1).map(x => x.t); } return null; }
function bkResult(a, bank){
  const E = engine(), ours = E.bal[a.id] || 0, d = bank - ours, mine = allTx().filter(t => (t.account === a.id || t.xfer === a.id)), open = mine.filter(t => !t.cleared).sort((x, y) => y.date.localeCompare(x.date)).map(t => ({ t, v: bkAmt(t, a.id) }));
  if (!d) return { k: "same", ours, d }; const pend = bkPending(open, -d); if (pend) return { k: "pending", ours, d, pend };
  const since = addDays(today(), -90), near = mine.filter(t => t.date >= since && !t.start), v = t => bkAmt(t, a.id);
  const twice = near.filter(t => v(t) === -d).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 3), sign = near.filter(t => v(t) * 2 === -d).slice(0, 2);
  return { k: "off", ours, d, twice, sign, wait: PY.list.length && pyHere() ? PY.list.map(pyInfo).filter(x => !x.acc || x.acc === a.id).length : 0 };
}
const bkRow = (t, a, s) => `<button class="li" data-act="bkTx" data-id="${esc(t.id)}"><span class="grow1"><span class="t">${esc(t.xfer ? "Transfer" : t.payee || catLabel(t))}</span><span class="s">${esc(dateLabel(t.date))}${s ? ". " + s : ""}</span></span><b>${money(bkAmt(t, a))}</b></button>`;
V26.bkGo = () => {
  const a = acct(BK?.id), raw = $("#bk-v").value.trim(); if (!a) return; if (!/\d/.test(raw)) return toast("Type the balance your bank shows"); const bank = bkOwe(a) ? -Math.abs(parseAmount(raw)) : parseAmount(raw), r = bkResult(a, bank); Object.assign(BK, r, { bank });
  const out = $("#bk-out"), act = $("#bk-act"), ed = canEdit(), M = money(Math.abs(r.d)); if ($("#bk-pad")) $("#bk-pad").hidden = true;
  if (r.k !== "off"){
    if (ed){ a.chk = { d: today(), v: bank }; save("meta"); const wait = new Set((r.pend || []).map(t => t.id)); for (const t of allTx().filter(t => (t.account === a.id || t.xfer === a.id) && !t.cleared && !wait.has(t.id) && t.date <= today())){ t.cleared = true; save("tx-" + mk(t.date)); } invalidate(); }
    out.innerHTML = `<div class="banner gold"><span><b>${r.k === "same" ? "It matches." : "It matches, once these are booked."}</b> ${r.k === "same" ? "Everything in this account is in your budget." : `Your bank hasn't taken ${r.pend.length === 1 ? "this one" : `these ${r.pend.length}`} into account yet.`}</span></div>${r.pend ? `<div class="list">${r.pend.map(t => bkRow(t, a.id)).join("")}</div>` : ""}`;
    act.innerHTML = `<button class="btn primary" data-act="bkEnd">Done</button>`; return;
  }
  out.innerHTML = `<div class="banner"><span><b>${bkOwe(a) ? `You owe ${M} ${r.d < 0 ? "more" : "less"} than Phoenix says.` : `Your bank has ${M} ${r.d < 0 ? "less" : "more"}.`}</b> Phoenix says ${money(bkOwe(a) ? Math.abs(r.ours) : r.ours)}.</span></div>
    ${r.wait ? `<p>${r.wait} ${r.wait === 1 ? "purchase" : "purchases"} from Apple Pay still ${r.wait === 1 ? "waits" : "wait"} on the overview. Add ${r.wait === 1 ? "it" : "them"} first, then compare again.</p>` : ""}
    ${r.twice.length ? `<h3>It could be this</h3><div class="list">${r.twice.map(t => bkRow(t, a.id, "In twice, or not at the bank")).join("")}</div>` : r.sign.length ? `<h3>It could be this</h3><div class="list">${r.sign.map(t => bkRow(t, a.id, "Money in instead of out, or the other way round")).join("")}</div>` : r.wait ? "" : `<p>${r.d < 0 ? "A purchase is probably missing. Look at your bank's list for one of this amount, or a few that add up to it." : "Money may have come in that isn't here yet, or a purchase is in here twice."}</p>`}
    ${ed ? `<details class="bk-fix"><summary>Can't find it? Correct the difference</summary><p class="muted small">${r.d < 0 ? "Takes" : "Adds"} ${M} ${r.d < 0 ? "off" : "to"} this account in one line called “Balance correction”.</p>${a.onBudget ? `<label class="f">Category<select id="bk-cat">${catOptions("rta", true).replace("Ready to assign (income)", "Ready to assign")}</select></label>` : ""}<button class="btn" data-act="bkFix">Add the correction</button></details>` : ""}`;
  act.innerHTML = `<button class="btn" data-act="cancel">Later</button>${ed ? `<button class="btn primary" data-act="bkAdd">${r.d < 0 ? "Add the missing purchase" : "Add money that came in"}</button>` : ""}`;
};
V26.bkTx = id => { const f = findTx(id); if (f) openTxSheet(f.t); };
V26.bkEnd = () => { closeSheet(); render(); };
V26.bkAdd = () => { const a = acct(BK.id), c = Math.abs(BK.d), out = BK.d < 0; S.account = S.view === "accounts" ? a.id : S.account; openTxSheet(null); const f = $("#t-amt"); if (!f) return; if (!out) document.querySelector('[data-act="txKind"][data-v="in"]')?.click(); const acc = $("#t-acc"); if (acc) acc.value = a.id; $("#t-amt").value = plain(c); $("#t-amt").dispatchEvent(new Event("input", { bubbles: true })); };
V26.bkFix = () => { const a = acct(BK.id), c = a.onBudget ? $("#bk-cat").value : null; if (a.onBudget && !c) return toast("Choose a category"); putTx({ id: newId(), ts: Date.now(), date: today(), account: a.id, amount: BK.d, payee: "Balance correction", cat: c, cleared: true }); a.chk = { d: today(), v: BK.bank }; save("meta"); closeSheet(); render(); toast(`${a.name} matches your bank now`); };
/* One gentle reminder: the account you use most, when it hasn't been compared for two weeks. */
function bkTodo(out){
  if (!canEdit() || BACKEND === "demo") return; const since = addDays(today(), -30), n = {}; for (const t of allTx()) if (t.date >= since && !t.start) n[t.account] = (n[t.account] || 0) + 1;
  const a = accts().filter(x => !x.closed && x.onBudget && x.type !== "cash" && n[x.id] >= 5 && (!x.chk || daysBetween(x.chk.d, today()) >= 14)).sort((x, y) => n[y.id] - n[x.id])[0]; if (a) out.push({ i: "🏦", t: `Does ${a.name} match your bank?`, s: a.chk ? `Last checked ${dShort(a.chk.d)}` : "Compare the balance to catch anything missing", b: "Check", a: "bkOpen", id: a.id });
}
document.head.insertAdjacentHTML("beforeend", `<style>
.py{margin:16px 0 0} .py-h{display:flex;align-items:center;gap:12px;margin-bottom:6px} .py-h .ov-h{margin:0} .py-h .grow1{flex:1;min-width:0} .py-h .btn{flex:none;min-height:42px}
.py-r{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:10px 0;border:0;border-top:1px solid var(--hair);background:none;color:inherit;font:inherit;text-align:left} .py-r .grow1{flex:1;min-width:0} .py-r b{font-size:15px;font-weight:600} .py-r .grow1 b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .py-r .grow1 span{display:block;font-size:13px;color:var(--inkLight);line-height:1.4;margin-top:1px} .py-r em{font-style:normal;font-weight:600;color:var(--amber)} .py-a{font-variant-numeric:tabular-nums;white-space:nowrap}
.py-q{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;background:var(--hair);color:var(--inkLight);font-weight:600}
.py-s{margin:0 0 14px;padding-left:22px;display:grid;gap:13px;line-height:1.45} .py-s li::marker{font-weight:600} .py-s dl{margin:8px 0 0} .py-s dl div{display:flex;align-items:center;gap:12px;min-height:44px;border-top:1px solid var(--hair);padding:4px 0} .py-s dt{flex:none;width:66px;font-weight:600} .py-s dd{margin:0;flex:1;display:flex;align-items:center;gap:8px;flex-wrap:wrap} .py-s dd .btn{margin-left:auto} .py-e>li>b{display:block} .py-e p{margin:2px 0 9px;color:var(--inkLight)} .py-e>li:last-child p{margin-bottom:0} .py-e .btn{display:inline-flex;align-items:center;min-height:44px;text-decoration:none} .py-o ol{margin-top:8px} .py-c{display:block;margin-top:8px} .py-s .btn{min-height:40px} .py-i{width:100%;font-size:16px} .py-u{margin:0 0 6px;padding-left:20px;display:grid;gap:7px;line-height:1.45}
.bk-l{display:flex;align-items:center;gap:12px;margin-bottom:16px;padding:14px 16px} .bk-l .btn{flex:none;min-height:42px} #bk-out .list{margin:0 0 14px} #bk-out h3{margin:4px 0 8px} .bk-fix summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600;color:var(--accent)} .bk-fix .btn{min-height:42px;padding-block:0} .bk-fix .f select{width:100%;min-width:0;box-sizing:border-box}
</style>`);
window.Pay = { card: () => { if (BACKEND === "demo") pyDemo(); return pyCardHtml(); }, load: pyLoad, on: () => PY.on, todo: out => { pyTodo(out); bkTodo(out); }, line: a => `<div class="card bk-l"><span class="grow1"><b>${esc(bkLine(a))}</b></span><button class="btn" data-act="bkOpen" data-id="${esc(a.id)}">${a.type === "cash" ? "Count it" : "Check with bank"}</button></div>` };
