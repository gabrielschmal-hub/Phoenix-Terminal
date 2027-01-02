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
const pyWhen = at => { const d = new Date(at), day = isoDay(d); return { day, txt: `${day === today() ? "oggi" : day === addDays(today(), -1) ? "ieri" : dShort(day)} alle ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}` }; };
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
    need: a.foreign ? `Pagati ${p.amount}. Scrivilo in ${S.meta?.settings?.currency || "EUR"}` : !a.cents ? "L’importo non è arrivato" : dup ? "Sembra uno che hai già aggiunto" : !acc ? "Quale conto?" : !c && !track ? "Da mettere in una categoria" : "" };
}
function pyCardHtml(){
  if (!PY.list.length || !pyHere() || !canEdit() || !accts().length) return "";
  const l = PY.list.map(pyInfo), ok = l.filter(x => x.ready).length, show = l.slice(0, PY.all ? 300 : l.length === 3 ? 3 : 2);
  return `<section class="panel py" aria-label="Acquisti da Apple Pay"><div class="py-h"><span class="grow1"><h2 class="ov-h">Da Apple Pay</h2><span class="muted small">${l.length} ${l.length === 1 ? `acquisto` : `acquisti`} in attesa</span></span>${ok ? `<button class="btn primary" data-act="pyAddAll">${ok === l.length ? ok === 1 ? "Aggiungi" : `Aggiungi tutti e ${ok}` : `Aggiungi ${ok}`}</button>` : ""}</div>
    ${show.map(x => `<button class="py-r" data-act="pyEdit" data-id="${esc(x.p.id)}">${x.cat ? emo(cat(x.cat)) : `<span class="py-q" aria-hidden="true">?</span>`}<span class="grow1"><b>${esc(x.name || "Negozio sconosciuto")}</b><span>${x.need ? `<em>${esc(x.need)}</em>, ` : x.cat ? esc(cat(x.cat).name) + ", " : ""}${esc(x.when)}</span></span><b class="py-a">${x.cents ? money(x.cents) : x.foreign ? esc(x.p.amount) : "–"}</b></button>`).join("")}
    ${l.length > 3 ? `<button class="btn ghost sm" data-act="pyMore">${PY.all ? "Mostra meno" : `altre ${l.length - 2}`}</button>` : ""}</section>`;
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
V26.pyAddAll = () => { const l = PY.list.map(pyInfo).filter(x => x.ready), seen = new Set(), go2 = l.filter(x => { const k = x.p.amount + x.p.shop + x.p.at; return seen.has(k) ? false : seen.add(k); }); if (!go2.length) return; go2.forEach(x => pyPut(x)); pyClear(go2.map(x => x.p.id)); render(); toast(`${go2.length === 1 ? `${go2.length} acquisto aggiunto` : `${go2.length} acquisti aggiunti`}, ${money(go2.reduce((s, x) => s + x.cents, 0))}`); };
V26.pyEdit = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return; const x = pyInfo(p), cur = S.meta?.settings?.currency || "EUR";
  openSheet(`<h2>${esc(x.name || "Un acquisto")}</h2><p class="muted small" style="margin-top:-6px">${esc(x.when[0].toUpperCase() + x.when.slice(1))}${p.card ? `, pagato con ${esc(p.card)}` : ""}</p>
    ${x.dup ? `<div class="banner"><span>Hai già ${money(-x.dup.amount)}${x.dup.payee ? ` da ${esc(x.dup.payee)}` : ""} ${ART("il", esc(dShort(x.dup.date)))}. Se è questo acquisto, saltalo.</span></div>` : ""}${x.foreign ? `<div class="banner"><span>Hai pagato ${esc(p.amount)}. L’app della banca mostra a quanto corrisponde in ${esc(cur)}.</span></div>` : ""}
    <div class="f2"><label class="f">Importo in ${esc(cur)}<input id="py-amt" inputmode="decimal" value="${x.cents ? plain(x.cents) : ""}" placeholder="0,00"></label><label class="f">Negozio<input id="py-shop" value="${esc(x.name)}" autocomplete="off"></label></div>
    <label class="f" id="py-cat-w">Categoria<select id="py-cat">${catOptions(x.cat || "", false, x.day)}</select></label><div class="qa-left t-left" id="py-left" aria-live="polite"></div>
    <div class="f2"><label class="f">Conto<select id="py-acc">${x.acc ? "" : `<option value="">Di quale conto è questa carta?</option>`}${accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${a.id === x.acc ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label><label class="f">Data<input id="py-day" type="date" value="${x.day}"></label></div>
    <p class="muted small">La prossima volta questo negozio e questa carta sono già compilati.</p>
    <div class="actions"><button class="btn" data-act="pySkip" data-id="${esc(id)}">Salta</button><button class="btn primary" data-act="pySave" data-id="${esc(id)}">Aggiungi</button></div>`, el => {
    const a = el.querySelector("#py-acc"), f = () => { const no = el.querySelector("#py-cat-w").hidden = !!(a.value && !acct(a.value).onBudget), c = el.querySelector("#py-cat").value; el.querySelector("#py-left").innerHTML = no || !c ? "" : leftLine(c, Math.abs(parseAmount(el.querySelector("#py-amt").value)), el.querySelector("#py-day").value); }; for (const i of ["#py-acc", "#py-cat", "#py-amt", "#py-day"]) el.querySelector(i).addEventListener("input", f); f(); });
};
V26.pySave = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return closeSheet(); const x = pyInfo(p), cents = Math.abs(parseAmount($("#py-amt").value)), acc = $("#py-acc").value, c = $("#py-cat").value, name = $("#py-shop").value.trim();
  if (!cents) return toast("Scrivi l’importo"); if (!acc) return toast("Scegli il conto"); if (acct(acc).onBudget && !c) return toast("Scegli una categoria");
  const m = S.meta, k = normPayee(p.shop), ck = pyCard(p.card); let ch = false;
  if (ck && m.payCards?.[ck] !== acc){ m.payCards = { ...m.payCards, [ck]: acc }; ch = true; }
  if (k && c && acct(acc).onBudget && m.payCats?.[k] !== c){ const e = Object.entries({ ...m.payCats, [k]: c }); m.payCats = Object.fromEntries(e.slice(-400)); ch = true; } if (ch) save("meta");
  pyPut(x, { cents, acc, cat: c, name, day: $("#py-day").value || x.day }); pyClear([id]); closeSheet(); render(); toast(`${name || "Acquisto"} aggiunto, ${money(cents)}`);
};
V26.pySkip = id => { pyClear([id]); closeSheet(); render(); toast("Saltato"); };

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
  if (!canRpc()) return; if (PY.list.length && !pyHere()){ const p = S.plans.find(x => x.plan_id === PY.plan); out.push({ i: "📲", t: `${PY.list.length} ${PY.list.length === 1 ? `acquisto in attesa` : `acquisti in attesa`} in “${p.name}”`, s: "Arrivano da Apple Pay", b: "Apri", a: "switchPlan", id: p.plan_id }); }
  let seen = 1; try { seen = localStorage.getItem(PY_SEEN); } catch (_) {} if (!PY.on && PY.at && !seen && canEdit() && /iPhone/.test(navigator.userAgent)) out.push({ i: "📲", t: "Lascia che Apple Pay scriva i tuoi acquisti", s: "Paghi con l’iPhone, poi li aggiungi qui con un tocco", b: "Configura", a: "pyOpen" });
}

/* ---------- setting it up ---------- */
const pyUrl = () => `${SUPA.url}/rest/v1/rpc/pw_pay?apikey=${SUPA.key}`;
V26.pyOpen = async () => { try { localStorage.setItem(PY_SEEN, "1"); } catch (_) {} if (canRpc()) await pyLoad(true); PY.key = PY.on ? PY.key || pyKept() : null; pySheet(); };
function pySheet(){
  const other = PY.on && !pyHere() ? S.plans.find(p => p.plan_id === PY.plan) : null, steps = PY.key;
  const cp = (l, v) => `<button class="btn sm" data-act="pyCopy" data-v="${v}">${l}</button>`;
  const hand = `<p class="muted" style="margin-top:-4px">Si fa una volta sola, nell’app Comandi Rapidi del tuo iPhone. Torna qui per copiare ogni pezzo.</p>
    <ol class="py-s"><li>Apri Comandi Rapidi e tocca <b>+</b> per un nuovo comando. Se ti chiede di descriverlo, tocca <b>Modifica</b>.</li>
      <li>Tocca <b>Automazione</b> sopra l’elenco delle azioni. Tra le app scegli <b>Wallet</b>, l’attivazione per quando tocchi con una carta. Vale per qualsiasi carta; puoi anche sceglierne solo alcune.</li>
      <li>Cerca <b>Ottieni contenuti dell’URL</b> e toccala. Incolla lì questo indirizzo.<span class="py-c">${cp("Copia indirizzo", "url")}</span></li>
      <li>Apri quell’azione con la freccina. Imposta il metodo su <b>POST</b> e il corpo della richiesta su <b>JSON</b>.</li>
      <li>Aggiungi quattro campi di tipo <b>Testo</b>. A sinistra scrivi il nome. Per gli ultimi tre tocca a destra e scegli la variabile <b>Transazione</b>. Poi tocca la parola blu e scegli la parte.
        <dl><div><dt>key</dt><dd>incolla la tua chiave ${cp("Copia chiave", "key")}</dd></div><div><dt>amount</dt><dd><span>Transazione, <b>Importo</b></span></dd></div><div><dt>shop</dt><dd><span>Transazione, <b>Esercente</b></span></dd></div><div><dt>card</dt><dd><span>Transazione, <b>Carta o pass</b></span></dd></div></dl></li>
      <li>Tocca la freccia accanto a Wallet in alto. <b>Automazione</b> attiva, conferma prima di eseguire disattivata.</li>
      <li>Tocca <b>ⓘ</b>, poi <b>Privacy</b>, e attiva l’opzione che permette di eseguirlo anche quando l’iPhone è bloccato.</li>
      <li>Tocca <b>▶</b> una volta per controllare il collegamento. Non devi comprare niente. Se l’iPhone chiede un permesso, tocca <b>Consenti sempre</b>.</li>
      <li>Torna qui. Quando leggi <b>Il tuo iPhone è collegato</b>, hai finito: paga in un negozio con l’iPhone e l’acquisto arriva da solo.</li></ol>
    <details class="bk-fix py-o"><summary>iOS 26 o precedente?</summary><p>Fai questo al posto dei passaggi 1 e 2:</p><ol class="py-s"><li>In Comandi Rapidi tocca <b>Automazione</b> in basso, poi <b>+</b>. Scegli <b>Transazione</b> o <b>Wallet</b>.</li><li>Spunta le tue carte, scegli <b>Esegui immediatamente</b>, tocca <b>Avanti</b>.</li><li>Crea un nuovo comando rapido, o una nuova automazione vuota.</li></ol><p>Continua con i passaggi da 3 a 5 e il passaggio 8, poi tocca <b>Fine</b>. La parola blu può chiamarsi input del comando invece di Transazione.</p></details>`, easy = !!PAY_LINK && !PY.hand;
  openSheet(`<h2>Acquisti da Apple Pay</h2>${steps ? `${easy ? `<ol class="py-s py-e"><li><b>Aggiungi il comando rapido</b><p>La chiave è già copiata. Incollala quando Comandi Rapidi la chiede.</p><a class="btn primary" href="${esc(PAY_LINK)}" target="_blank" rel="noopener" data-act="pyGet">Aggiungi il comando rapido</a></li>
      <li><b>Attivalo</b><p>Apri il comando rapido e attiva la sua automazione. Questo passaggio Apple lo lascia a te.</p><a class="btn" href="shortcuts://open-shortcut?name=${encodeURIComponent(PAY_NAME)}">Aprilo in Comandi Rapidi</a></li>
      <li><b>Paga qualcosa</b><p>Con Apple Pay, in un negozio.</p></li></ol>
    <details class="bk-fix py-o"><summary>Nel comando rapido non c’è l’automazione?</summary><p>Gli iPhone con iOS 26 o precedente non la portano con sé. Aggiungila una volta:</p><ol class="py-s"><li>In Comandi Rapidi tocca <b>Automazione</b>, poi <b>+</b>. Scegli <b>Transazione</b> o <b>Wallet</b>.</li><li>Spunta le tue carte, scegli <b>Esegui immediatamente</b>, tocca <b>Avanti</b>.</li><li>Scegli il comando rapido <b>${PAY_NAME}</b>.</li></ol><p class="muted small">Non funziona ancora? <button type="button" class="lnk" data-act="pyHand">Crealo a mano</button>, o <button type="button" class="lnk" data-act="pyCopy" data-v="key">copia di nuovo la chiave</button>.</p></details>` : hand}
    <div class="banner py-w" id="py-wait" role="status"></div>
    <p class="muted small">Tieni la chiave per te. Può solo aggiungere acquisti al tuo elenco. Non può leggere il tuo budget. Si vede solo ora; puoi crearne una nuova quando vuoi.</p><div class="actions"><button class="btn primary" data-act="pyShut">Fatto</button></div>`
  : PY.on ? `<div class="banner${PY.last || PY.test ? " gold" : ""}" id="py-on" role="status"><span>${PY.last ? `<b>È attivo.</b> L’ultimo acquisto è arrivato ${esc(pyWhen(PY.last).txt)}.${PY.test > PY.last ? ` Ultimo controllo: ${esc(pyWhen(PY.test).txt)}.` : ""}` : PY.test ? `<b>Il tuo iPhone è collegato.</b> Controllato ${esc(pyWhen(PY.test).txt)}. Non è ancora arrivato nessun acquisto.` : "<b>Non ancora collegato.</b> Dal tuo iPhone non è arrivato niente da quando hai iniziato."}</span></div>
    ${other ? `<div class="pv-row"><span>Gli acquisti vanno in <b>${esc(other.name)}</b></span><button class="btn sm" data-act="pyPlan">Mandali qui</button></div>` : ""}
    ${PY.last || PY.test ? "" : `<p>I passaggi hanno una nuova chiave. Se hai già creato il comando rapido, incolla lì quella nuova.</p>`}
    <h3>Controlla che funzioni</h3><p style="margin:0 0 18px">Apri il comando rapido in Comandi Rapidi e tocca <b>▶</b>. Non devi comprare niente. Questa pagina ti dice poi quando l’iPhone è stato controllato l’ultima volta.</p>
    ${PY.last || PY.test ? `<h3>Se manca un acquisto</h3><ul class="py-u"><li>Controlla che i dati cellulare siano attivi per Wallet: Impostazioni, App, Wallet.</li><li>A volte l’iPhone perde un pagamento, e quelli online possono non arrivare. Aggiungili a mano.</li><li>Ogni tanto confronta il saldo con la banca. Così trovi quello che manca.</li></ul>` : ""}
    <div class="actions"><button class="btn danger" data-act="pyOff">Disattiva</button>${PY.last || PY.test ? `<button class="btn" data-act="pyKey">Nuova chiave</button><button class="btn primary" data-act="cancel">Chiudi</button>` : `<button class="btn" data-act="cancel">Chiudi</button><button class="btn primary" data-act="pyKey">Mostra i passaggi</button>`}</div>`
  : `<p>Paghi con l’iPhone e l’acquisto aspetta qui, con la categoria che scegli di solito. Un tocco e lo aggiungi.</p><p>La tua banca non è collegata. Il telefono invia il negozio, l’importo e il nome della carta, nient’altro. Spariscono dalla lista d’attesa quando li aggiungi, o dopo 60 giorni.</p><p class="muted small">Si configura una volta nell’app Comandi Rapidi, in circa ${PAY_LINK ? "un minuto" : "cinque minuti"}. Serve un iPhone con iOS 17 o successivo.</p>
    <div class="actions"><button class="btn" data-act="cancel">Non ora</button><button class="btn primary" data-act="pyKey">Configuralo</button></div>`}`);
  if (steps) pyPaint(); if (steps || PY.on){ clearInterval(PY.poll); PY.poll = setInterval(() => { if (!$("#py-wait,#py-on")){ clearInterval(PY.poll); return; } if (document.visibilityState === "visible") pyLoad(true); }, 5000); }
}
function pyPaint(){ const el = $("#py-wait"); if (!el) return; const p = PY.last ? PY.list[0] : null; el.classList.toggle("gold", !!(PY.last || PY.test)); el.innerHTML = PY.last ? `<span><b>Funziona.</b> ${p ? `Appena arrivato: ${esc(pyName(p.shop) || "Un acquisto")}${p.amount ? `, ${esc(p.amount)}` : ""}.` : "Il tuo primo acquisto è arrivato."}</span>` : PY.test ? `<span><b>Il tuo iPhone è collegato.</b> Ora paga qualcosa in un negozio. Puoi chiudere: l’acquisto comparirà nella panoramica.</span>` : `<span>Aspetto il tuo iPhone. Tocca <b>▶</b> nel comando rapido per controllare il collegamento.</span>`; }
V26.pyKey = async () => {
  if (!canRpc()) return demoOnly(); if (PY.on && !PY.key && (PY.last || PY.test) && !confirm("Creare una nuova chiave? Quella sul telefono smette di funzionare finché non incolli la nuova.")) return;
  try { PY.key = await rpc("pw_pay_key", { p_plan: S.plan.plan_id }); pyKeep(PY.key); PY.on = true; PY.plan = S.plan.plan_id; PY.last = PY.test = null; pySheet(); } catch (e){ toast(rpcMsg(e)); }
};
V26.pyCopy = async (id, v, e, el) => { const t = v === "key" ? PY.key : pyUrl(), was = el.textContent; try { await navigator.clipboard.writeText(t); el.textContent = "Copiato"; setTimeout(() => { el.textContent = was; }, 1800); } catch (_) { const i = document.createElement("input"); i.value = t; i.readOnly = true; i.className = "py-i"; el.replaceWith(i); i.focus(); i.select(); toast("Copiala da qui"); } };
V26.pyGet = () => { try { navigator.clipboard.writeText(PY.key).catch(() => {}); } catch (_) {} };          // the link itself opens Shortcuts
V26.pyHand = () => { PY.hand = true; pySheet(); };
V26.pyShut = () => { clearInterval(PY.poll); PY.key = null; PY.hand = false; pyKeep(); closeSheet(); render(); };
V26.pyPlan = async () => { try { await rpc("pw_pay_plan", { p_plan: S.plan.plan_id }); await pyLoad(true); pySheet(); } catch (e){ toast(rpcMsg(e)); } };
V26.pyOff = async () => { if (!canRpc()) return demoOnly(); if (!confirm(`Disattivare?${PY.list.length ? ` ${PY.list.length === 1 ? `Si perde anche ${PY.list.length} acquisto in attesa` : `Si perdono anche ${PY.list.length} acquisti in attesa`}.` : ""}`)) return; try { await rpc("pw_pay_off", {}); pyKeep(); Object.assign(PY, { on: false, plan: null, last: null, test: null, list: [], key: null }); closeSheet(); render(); toast("Disattivato. Puoi eliminare l’automazione in Comandi Rapidi."); } catch (e){ toast(rpcMsg(e)); } };

/* ================= checking an account against the bank ================= */
const bkAmt = (t, a) => t.account === a ? t.amount : t.xfer === a ? -t.amount : 0, bkOwe = a => a.type === "credit" || a.type === "loan";
const bkLine = a => { const c = a.chk; if (!c) return "Non ancora confrontato con la banca"; const n = daysBetween(c.d, today()); return `Uguale alla banca ${n < 1 ? "oggi" : n === 1 ? "ieri" : `${ART("il", dShort(c.d))}`}`; };
let BK = null;
V26.bkOpen = id => { const a = acct(id); if (!a) return; const pad = asTouch(); BK = { id, digits: "", neg: false };
  openSheet(`<h2>Controlla ${esc(a.name)}</h2><p>Apri ${a.type === "cash" ? "il portafoglio e conta quello che c’è" : bkOwe(a) ? "l’app della banca e scrivi quanto devi in questo momento" : "l’app della banca e scrivi il saldo che mostra ora"}.</p>
    ${pad ? `<input type="hidden" id="bk-v"><div class="bk-a"><span class="muted small">${bkOwe(a) ? "Quanto devi" : a.type === "cash" ? "Quanto hai" : "Saldo in banca"}</span><button class="qa-amt" id="bk-amt" data-act="bkAgain" aria-live="polite">${money(0)}</button></div><div id="bk-pad">${!bkOwe(a) && a.type !== "cash" ? `<button class="btn ghost sm bk-neg" data-act="bkNeg" aria-pressed="false">È sotto zero</button>` : ""}${padHtml("bkKey")}</div>`
    : `<label class="f">${bkOwe(a) ? "Quanto devi" : a.type === "cash" ? "Quanto hai" : "Saldo in banca"}<input id="bk-v" inputmode="decimal" placeholder="0,00" autocomplete="off"></label>`}<div id="bk-out" aria-live="polite"></div>
    <div class="actions" id="bk-act"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="bkGo">Confronta</button></div>`, el => { const i = el.querySelector("#bk-v"); if (!pad) i.focus(); i.addEventListener("keydown", e => { if (e.key === "Enter") V26.bkGo(); }); i.addEventListener("input", () => { if (BK.d !== undefined){ BK.d = undefined; $("#bk-out").innerHTML = ""; $("#bk-act").innerHTML = `<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="bkGo">Confronta</button>`; } }); });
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
const bkRow = (t, a, s) => `<button class="li" data-act="bkTx" data-id="${esc(t.id)}"><span class="grow1"><span class="t">${esc(t.xfer ? "Giroconto" : t.payee || catLabel(t))}</span><span class="s">${esc(dateLabel(t.date))}${s ? ". " + s : ""}</span></span><b>${money(bkAmt(t, a))}</b></button>`;
V26.bkGo = () => {
  const a = acct(BK?.id), raw = $("#bk-v").value.trim(); if (!a) return; if (!/\d/.test(raw)) return toast("Scrivi il saldo che mostra la banca"); const bank = bkOwe(a) ? -Math.abs(parseAmount(raw)) : parseAmount(raw), r = bkResult(a, bank); Object.assign(BK, r, { bank });
  const out = $("#bk-out"), act = $("#bk-act"), ed = canEdit(), M = money(Math.abs(r.d)); if ($("#bk-pad")) $("#bk-pad").hidden = true;
  if (r.k !== "off"){
    if (ed){ a.chk = { d: today(), v: bank }; save("meta"); const wait = new Set((r.pend || []).map(t => t.id)); for (const t of allTx().filter(t => (t.account === a.id || t.xfer === a.id) && !t.cleared && !wait.has(t.id) && t.date <= today())){ t.cleared = true; save("tx-" + mk(t.date)); } invalidate(); }
    out.innerHTML = `<div class="banner gold"><span><b>${r.k === "same" ? "Corrisponde." : "Corrisponde, quando questi saranno contabilizzati."}</b> ${r.k === "same" ? "Tutto quello che c’è in questo conto è nel tuo budget." : `La banca non ha ancora contato ${r.pend.length === 1 ? "questo" : `questi ${r.pend.length}`}.`}</span></div>${r.pend ? `<div class="list">${r.pend.map(t => bkRow(t, a.id)).join("")}</div>` : ""}`;
    act.innerHTML = `<button class="btn primary" data-act="bkEnd">Fatto</button>`; return;
  }
  out.innerHTML = `<div class="banner"><span><b>${bkOwe(a) ? `Devi ${M} ${r.d < 0 ? `in più` : `in meno`} di quanto dice Phoenix.` : `La banca ha ${M} ${r.d < 0 ? `in meno` : `in più`}.`}</b> Phoenix dice ${money(bkOwe(a) ? Math.abs(r.ours) : r.ours)}.</span></div>
    ${r.wait ? `<p>Nella panoramica ${r.wait === 1 ? `aspetta ancora ${r.wait} acquisto` : `aspettano ancora ${r.wait} acquisti`} da Apple Pay. ${r.wait === 1 ? `Aggiungilo` : `Aggiungili`} prima, poi confronta di nuovo.</p>` : ""}
    ${r.twice.length ? `<h3>Potrebbe essere questo</h3><div class="list">${r.twice.map(t => bkRow(t, a.id, "Presente due volte, o assente in banca")).join("")}</div>` : r.sign.length ? `<h3>Potrebbe essere questo</h3><div class="list">${r.sign.map(t => bkRow(t, a.id, "Entrata invece di uscita, o il contrario")).join("")}</div>` : r.wait ? "" : `<p>${r.d < 0 ? "Probabilmente manca un acquisto. Guarda nell’elenco della banca se ce n’è uno di questo importo, o alcuni che sommati lo danno." : "Forse sono entrati soldi che qui non ci sono ancora, o un acquisto c’è due volte."}</p>`}
    ${ed ? `<details class="bk-fix"><summary>Non lo trovi? Correggi la differenza</summary><p class="muted small">${r.d < 0 ? `Toglie` : `Aggiunge`} ${M} ${r.d < 0 ? `da` : `a`} questo conto con una sola riga chiamata “Correzione del saldo”.</p>${a.onBudget ? `<label class="f">Categoria<select id="bk-cat">${catOptions("rta", true).replace("Da pianificare (entrate)", "Da pianificare")}</select></label>` : ""}<button class="btn" data-act="bkFix">Aggiungi la correzione</button></details>` : ""}`;
  act.innerHTML = `<button class="btn" data-act="cancel">Più tardi</button>${ed ? `<button class="btn primary" data-act="bkAdd">${r.d < 0 ? "Aggiungi l’acquisto che manca" : "Aggiungi i soldi entrati"}</button>` : ""}`;
};
V26.bkTx = id => { const f = findTx(id); if (f) openTxSheet(f.t); };
V26.bkEnd = () => { closeSheet(); render(); };
V26.bkAdd = () => { const a = acct(BK.id), c = Math.abs(BK.d), out = BK.d < 0; S.account = S.view === "accounts" ? a.id : S.account; openTxSheet(null); const f = $("#t-amt"); if (!f) return; if (!out) document.querySelector('[data-act="txKind"][data-v="in"]')?.click(); const acc = $("#t-acc"); if (acc) acc.value = a.id; $("#t-amt").value = plain(c); $("#t-amt").dispatchEvent(new Event("input", { bubbles: true })); };
V26.bkFix = () => { const a = acct(BK.id), c = a.onBudget ? $("#bk-cat").value : null; if (a.onBudget && !c) return toast("Scegli una categoria"); putTx({ id: newId(), ts: Date.now(), date: today(), account: a.id, amount: BK.d, payee: "Correzione del saldo", cat: c, cleared: true }); a.chk = { d: today(), v: BK.bank }; save("meta"); closeSheet(); render(); toast(`${a.name} ora corrisponde alla banca`); };
/* One gentle reminder: the account you use most, when it hasn't been compared for two weeks. */
function bkTodo(out){
  if (!canEdit() || BACKEND === "demo") return; const since = addDays(today(), -30), n = {}; for (const t of allTx()) if (t.date >= since && !t.start) n[t.account] = (n[t.account] || 0) + 1;
  const a = accts().filter(x => !x.closed && x.onBudget && x.type !== "cash" && n[x.id] >= 5 && (!x.chk || daysBetween(x.chk.d, today()) >= 14)).sort((x, y) => n[y.id] - n[x.id])[0]; if (a) out.push({ i: "🏦", t: `${a.name} corrisponde alla tua banca?`, s: a.chk ? `Ultimo controllo: ${dShort(a.chk.d)}` : "Confronta il saldo per trovare quello che manca", b: "Controlla", a: "bkOpen", id: a.id });
}
document.head.insertAdjacentHTML("beforeend", `<style>
.py{margin:16px 0 0} .py-h{display:flex;align-items:center;gap:12px;margin-bottom:6px} .py-h .ov-h{margin:0} .py-h .grow1{flex:1;min-width:0} .py-h .btn{flex:none;min-height:42px}
.py-r{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:10px 0;border:0;border-top:1px solid var(--hair);background:none;color:inherit;font:inherit;text-align:left} .py-r .grow1{flex:1;min-width:0} .py-r b{font-size:15px;font-weight:600} .py-r .grow1 b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .py-r .grow1 span{display:block;font-size:13px;color:var(--inkLight);line-height:1.4;margin-top:1px} .py-r em{font-style:normal;font-weight:600;color:var(--amber)} .py-a{font-variant-numeric:tabular-nums;white-space:nowrap}
.py-q{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;background:var(--hair);color:var(--inkLight);font-weight:600}
.py-s{margin:0 0 14px;padding-left:22px;display:grid;gap:13px;line-height:1.45} .py-s li::marker{font-weight:600} .py-s dl{margin:8px 0 0} .py-s dl div{display:flex;align-items:center;gap:12px;min-height:44px;border-top:1px solid var(--hair);padding:4px 0} .py-s dt{flex:none;width:66px;font-weight:600} .py-s dd{margin:0;flex:1;display:flex;align-items:center;gap:8px;flex-wrap:wrap} .py-s dd .btn{margin-left:auto} .py-e>li>b{display:block} .py-e p{margin:2px 0 9px;color:var(--inkLight)} .py-e>li:last-child p{margin-bottom:0} .py-e .btn{display:inline-flex;align-items:center;min-height:44px;text-decoration:none} .py-o ol{margin-top:8px} .py-c{display:block;margin-top:8px} .py-s .btn{min-height:40px} .py-i{width:100%;font-size:16px} .py-u{margin:0 0 6px;padding-left:20px;display:grid;gap:7px;line-height:1.45}
.bk-l{display:flex;align-items:center;gap:12px;margin-bottom:16px;padding:14px 16px} .bk-l .btn{flex:none;min-height:42px} #bk-out .list{margin:0 0 14px} #bk-out h3{margin:4px 0 8px} .bk-fix summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600;color:var(--accent)} .bk-fix .btn{min-height:42px;padding-block:0} .bk-fix .f select{width:100%;min-width:0;box-sizing:border-box}
</style>`);
window.Pay = { card: () => { if (BACKEND === "demo") pyDemo(); return pyCardHtml(); }, load: pyLoad, on: () => PY.on, todo: out => { pyTodo(out); bkTodo(out); }, line: a => `<div class="card bk-l"><span class="grow1"><b>${esc(bkLine(a))}</b></span><button class="btn" data-act="bkOpen" data-id="${esc(a.id)}">${a.type === "cash" ? "Contala" : "Controlla con la banca"}</button></div>` };
