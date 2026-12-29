/* Phoenix: how it works (gd-). A page with the idea, a routine and tips, and a short tour of each screen on the person's own figures.
   Loaded after the main script in index.html and uses its functions. What was seen stays on this device; nothing is sent.
   A stop points at something that's on the screen (sel). A stop whose target isn't there, for example because there's no history yet, is left out. */
const GD = { sec: "", i: 0, l: [], el: null, back: null, mo: null }, GD_K = "phoenix.wealth.guide";
const gdMem = () => { try { return JSON.parse(localStorage.getItem(GD_K)) || {}; } catch (_) { return {}; } }, gdKeep = o => { try { localStorage.setItem(GD_K, JSON.stringify({ ...gdMem(), ...o })); } catch (_) {} };
const gdRow = () => { const l = [...document.querySelectorAll(".crow[data-cid]")].filter(r => { const c = cat(r.dataset.cid); return c && !c.ccAccount && !c.owed && r.offsetParent; }), B = budgetFor(S.month).rows; return l.find(r => B[r.dataset.cid].assigned > 0 && B[r.dataset.cid].available > 0) || l[0] || null; }, gdIn = (r, q) => r ? r.querySelector(q) : null;
const GD_S = {
  overview: { n: "Panoramica", s: "A che punto sei e cosa fare adesso", l: [
    { el: () => document.querySelector(".ov-now .ov-m"), t: "Quanto hai", s: "I soldi dei conti che segui, sommati. La riga sotto dice quanto devono durare." },
    { el: () => document.querySelectorAll(".ov-now .ov-m")[1], t: "Da pianificare", s: "Soldi ancora senza categoria. Portalo a zero: così ogni euro ha uno scopo e nulla si spende due volte.", tip: "“Pianifica” suggerisce come distribuirli: prima le bollette, poi il quotidiano, poi gli obiettivi." },
    { el: () => document.querySelector(".ov-c .nx"), t: "Cosa fare adesso", s: "Le poche cose che hanno bisogno di te, la più urgente per prima. Se hai solo un minuto, fai queste." },
    { el: () => document.querySelector(".ov-c .ltr-card"), t: "Le tue lettere", s: "Uno sguardo a settimana, mese e trimestre appena finiti, con i passi per quello che viene.", tip: "Segna le una tantum nella lettera mensile. Ogni stima migliora." },
    { el: () => document.querySelector(".r9 .r9-svg"), f: "drag", t: "Prossimi 90 giorni", s: "Dove va il tuo saldo, con le entrate, le bollette e quello che spendi di solito.", tip: "Scorri il dito sulla linea per leggere ogni giorno. “Dettagli” mostra da cosa è composta." },
    { el: () => document.querySelector("#fab:not([hidden])"), f: "tap", t: "Aggiungi quello che spendi", s: "Importo, negozio, salvato. Phoenix ricorda a quale categoria appartiene un negozio." }] },
  budget: { n: "Budget", s: "Dai uno scopo ai tuoi soldi", l: [
    { el: () => document.querySelector(".rtabar"), t: "Inizia da qui", s: "Quanto puoi ancora pianificare questo mese. Se è sotto zero, hai pianificato più di quanto hai: abbassa qualche importo." },
    { id: "set", el: () => gdIn(gdRow(), ".assign-in"), f: "tap", t: "Da parte", s: "Quanto riceve questa categoria per il mese. Toccalo per cambiarlo.", tip: "+50 aggiunge e −20 toglie. Non devi mai calcolare il nuovo totale." },
    { el: () => gdIn(gdRow(), ".chip"), t: "Restano", s: "Quanto puoi ancora spendere. Guarda qui prima di comprare qualcosa, non il saldo in banca.", tip: "Quello che avanza a fine mese resta nella categoria." },
    { id: "hold", el: gdRow, f: "hold", t: "Tieni premuta una riga", s: "Sposta soldi in un’altra categoria, cambia quanto serve o guarda cosa hai comprato, senza aprirla." },
    { el: () => document.querySelector('[data-act="autoOpen"]'), f: "tap", t: "Compila tutto il mese", s: "Ripeti il mese scorso, usa quanto spendi davvero o completa quello che manca." },
    { el: () => document.querySelector(".monthsw"), t: "Pianifica anche il mese dopo", s: "Ti pagano a fine mese? Vai avanti di un mese e distribuisci i soldi lì." }] },
  accounts: { n: "Conti", s: "Confrontali con la banca", l: [
    { el: () => document.querySelector('#app .list .li[data-act="openAcct"]')?.closest(".list"), t: "Due tipi di conti", s: "I soldi di un conto del budget sono quelli che pianifichi. Un conto monitorato, come gli investimenti, conta solo nel patrimonio." },
    { el: () => document.querySelector('#app [data-act="import"]'), f: "tap", t: "Porta il tuo storico", s: "Importa un file dalla banca o da YNAB. Dopo tre mesi interi le stime diventano buone." },
    { el: () => document.querySelector('#app .li[data-act="openAcct"]'), f: "tap", t: "Apri un conto", s: "Dentro trovi ogni acquisto, con una ricerca.", tip: "“Controlla con la banca” confronta il saldo con quello della banca e ti aiuta a trovare la differenza. Basta una volta al mese." }] },
  reports: { n: "Report", s: "Guarda dove sono andati e prova le decisioni", l: [
    { el: () => document.querySelector(".rp-t"), f: "drag", t: "Sette report", s: "Scorri la striscia di lato per vederli tutti." },
    { go: "spending", el: () => document.querySelector("#app .panel"), t: "Dove sono andati", s: "Tocca una categoria per vedere ogni acquisto.", tip: "Escludi quelle grosse come l’affitto, e il resto si confronta meglio." },
    { go: "cal", el: () => document.querySelector("#app .panel"), t: "Giorno per giorno", s: "Più il giorno è scuro, più hai speso. Toccane uno per vedere cosa." },
    { go: "subs", el: () => document.querySelector("#app .panel, #app .list"), t: "Abbonamenti", s: "Phoenix trova da solo ciò che si ripete e ti avvisa quando un prezzo sale." },
    { go: "fc", el: () => document.querySelector("#app .wi-presets") || document.querySelector("#app .panel"), t: "Prova prima una decisione", s: "Un affitto più alto, un’auto nuova, meno cibo da asporto: guarda cosa succede al saldo prima di decidere." }] },
  trips: { n: "Viaggi e budget condivisi", s: "Dividi le spese o pianifica in compagnia", l: [
    { el: () => document.querySelector("#app .bd-l"), t: "I tuoi budget", s: "Uno per te, uno per la famiglia. Toccane uno per aprirlo. Ognuno ha i suoi numeri." },
    { el: () => document.querySelector("#app .bd-l .li"), f: "swipe", t: "Scorri una riga verso sinistra", s: "Attiva le novità, manda un promemoria agli altri o eliminala." },
    { el: () => document.querySelectorAll("#app .bd-h")[1]?.nextElementSibling, t: "Viaggi e gruppi", s: "Ognuno aggiunge quello che ha pagato, e Phoenix calcola chi deve a chi. Agli amici non serve un account." },
    { el: () => document.querySelector('#app [data-act="tpMake"]'), f: "tap", t: "Creane uno", s: "Dagli un nome, manda il link e i tuoi amici sono dentro.", tip: "Va bene anche per una casa in comune, non solo per i viaggi." }] }
};
const GD_O = Object.keys(GD_S);

/* ---------- the page: the idea, the tours, a routine, tips ---------- */
const GD_R = [
  ["💶", "Quando ti pagano", "3 minuti", "Distribuisci i nuovi soldi: prima le bollette, poi il quotidiano, poi gli obiettivi. Non lasciare nulla senza categoria.", "plan", "Pianifica"],
  ["👀", "Prima di comprare qualcosa", "5 secondi", "Guarda “Restano” nella sua categoria, non il saldo in banca. Non basta? Sposta qualcosa da un’altra, di proposito.", "", ""],
  ["📬", "Una volta a settimana", "1 minuto", "Leggi la lettera settimanale e fai quello che c’è in “Cosa fare adesso”.", "", ""],
  ["📅", "Il primo del mese", "5 minuti", "Leggi la lettera mensile, segna le una tantum e segui i passi. Poi confronta i conti con la banca.", "month", "La lettera del mese scorso"]];
const GD_T = [
  ["Tieni premuta una categoria", "Sposta soldi, cambia quanto serve o guarda gli acquisti direttamente dalla lista.", "hold"],
  ["Aggiungi e togli", "Tocca un importo e scrivi +50 o −20. Phoenix calcola il nuovo totale.", "set"],
  ["Trova tutto", "Cerca un negozio, una categoria, una nota o un importo come 12,50.", "find"],
  ["Me lo posso permettere?", "Scrivi un prezzo e guarda cosa cambia per il mese e i tuoi obiettivi.", "afford"],
  ["Uno scontrino, più categorie", "Cibo e shampoo nello stesso negozio? Apri l’acquisto e dividilo.", ""],
  ["Guarda cosa vuol dire “abituale”", "“Dettagli” nei prossimi 90 giorni mostra quanto ti costa ogni categoria, su 3, 6 o 12 mesi.", "r9"],
  ["Lascia che gli acquisti arrivino da soli", "Paghi con Apple Pay e l’acquisto ti aspetta in Phoenix. Si imposta una volta, sull’iPhone.", "pay"],
  ["Nascondi gli importi", "L’occhio in alto nasconde ogni cifra, per quando qualcuno guarda il tuo schermo.", "hide"],
  ["Niente connessione? Vai avanti", "Gli acquisti che aggiungi in metro partono appena torni online.", ""]];
V26.gdOpen = () => { gdKeep({ off: 1 }); if (document.querySelector(".gd-c")) render(); const done = gdMem().done || {}, own = BACKEND === "supabase" && S.plan, trip = !!window.Trips;
  const act = (v, l) => v ? `<button class="btn sm" data-act="gdTry" data-v="${v}">${l}</button>` : "";
  openSheet(`<h2>Come funziona Phoenix</h2>
    <h3 class="gd-hd">L’idea</h3><ol class="gd-idea"><li><b>Pianifica solo i soldi che hai.</b> Quelli che sono sui conti oggi, non quelli che forse arrivano.</li><li><b>Dai uno scopo a tutti.</b> Affitto, spesa, una vacanza. “Da pianificare” arriva a zero.</li><li><b>Guarda “Restano” prima di comprare.</b> Il saldo in banca non sa che l’affitto deve ancora arrivare.</li></ol>
    <h3 class="gd-hd">Fammi fare un giro</h3><p class="muted small gd-p">Sulle tue schermate, meno di un minuto l’una.</p><div class="pf-l">${GD_O.filter(k => k !== "trips" || trip).map(k => `<button class="pf-g" data-act="gdGo" data-v="${k}"><span class="grow1"><b>${GD_S[k].n}</b><span>${GD_S[k].s}</span></span>${done[k] ? `<em class="gd-ok">Visto</em>` : ""}<i aria-hidden="true">›</i></button>`).join("")}</div>
    <h3 class="gd-hd">Una routine che funziona</h3>${GD_R.map(([i, t, d, s, v, l]) => `<div class="lr-i"><span class="nx-e" aria-hidden="true">${i}</span><div class="lr-t"><b>${t}</b><em class="gd-d">${d}</em><span>${s}</span>${v === "plan" && !canEdit() ? "" : act(v, l)}</div></div>`).join("")}
    <h3 class="gd-hd">Consigli e trucchi</h3>${GD_T.filter(x => x[2] !== "pay" || own || BACKEND === "demo").map(([t, s, v]) => `<div class="gd-r"><span class="grow1"><b>${t}</b><span>${s}</span></span>${act(v, "Prova")}</div>`).join("")}
    <div class="actions"><button class="btn primary" data-act="cancel">Fatto</button></div>`); };
V26.gdTry = (id, v) => {
  if (v === "hold" || v === "set") return gdStart("budget", v); closeSheet();
  if (v === "find") return qsOpenW(); if (v === "afford") return openAfford(); if (v === "pay") return V26.pyOpen(); if (v === "hide"){ toggleHide(); return; }
  if (v === "plan") return budgetFor(curMonth()).rta > 0 ? V26.ppOpen() : (toast("È già tutto pianificato"), go("budget"));
  if (v === "month") return openLetter("monthly"); if (v === "r9") return radar90().known ? V26.r9Open() : toast("Prima serve un mese intero di storico"); };
/* offered once, at the top of the overview, until it's taken or turned down */
const gdCard = () => EMBED || gdMem().off || !accts().length ? "" : `<section class="gd-c" aria-label="Come funziona Phoenix"><span class="grow1"><b>Come funziona Phoenix</b><span>Un breve giro, con consigli</span></span><button class="btn primary sm" data-act="gdGo" data-v="overview">Mostrami</button><button class="iconbtn" data-act="gdNo" aria-label="No, grazie">×</button></section>`;
V26.gdNo = () => { gdKeep({ off: 1 }); render(); toast("Lo trovi nelle Impostazioni, in “Come funziona Phoenix”"); };

/* ---------- the tour ---------- */
V26.gdGo = (id, v) => gdStart(GD_S[v] ? v : "overview");
function gdStart(sec, only){
  gdKeep({ off: 1 }); closeSheet(); closeCtxMenu(); GD.back = GD.back || { report: S.report, month: S.month }; S.account = null; S.editCats = false;
  if (sec === "budget") S.month = curMonth(); if (sec === "reports") gdReport("spending"); if (sec === "trips") V26.bdOpen(); else go(sec);
  const want = sec === "trips" ? "budgets" : sec, t0 = Date.now(), n0 = performance.now(), wait = () => { if (S.view !== want && performance.now() - n0 < 1500) return setTimeout(wait, 40);
    render(); GD.sec = sec; GD.only = only || ""; GD.l = GD_S[sec].l.filter(s => only ? s.id === only : s.go ? s.go !== "fc" || wiBase() : s.el()); GD.i = 0; if (!GD.l.length){ gdShut(); toast("Qui non c’è ancora niente da mostrare"); return; } gdDraw(1); };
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
  o.querySelector(".gd-b").innerHTML = `<div class="gd-top"><span>${GD.only ? "Prova" : `${GD_S[GD.sec].n}, ${GD.i + 1} di ${n}`}</span><button class="iconbtn" data-act="gdShut" aria-label="Chiudi">×</button></div><h3 id="gd-t">${s.t}</h3><p>${s.s}</p>${s.tip ? `<p class="gd-tip"><b>Consiglio</b> ${s.tip}</p>` : ""}
    <div class="gd-a">${GD.i ? `<button class="btn ghost" data-act="gdStep" data-v="-1">Indietro</button>` : ""}<button class="btn primary" data-act="${GD.only ? "gdShut" : "gdStep"}" data-v="1">${GD.only ? "Ci provo" : last ? "Fatto" : "Avanti"}</button></div>`;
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
  b.innerHTML = `<h3 id="gd-t">${nx ? `${GD_S[GD.sec].n}: fatto` : "Ora sai orientarti"}</h3><p>${nx ? `Continua con ${GD_S[nx].n}, oppure inizia a usarlo. Il giro, una routine e i consigli sono sempre nelle Impostazioni, in “Come funziona Phoenix”.` : "La routine e i consigli sono sempre nelle Impostazioni, in “Come funziona Phoenix”."}</p>
    <div class="gd-a"><button class="btn ghost" data-act="gdShut">Per ora basta</button>${nx ? `<button class="btn primary" data-act="gdGo" data-v="${nx}">Continua</button>` : `<button class="btn primary" data-act="gdTips">Consigli e trucchi</button>`}</div>`;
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
