/* ================= Phoenix without a connection (Copy · Net · of-) =================
   1. A copy of the budget on this device (IndexedDB). It opens when the server can't be reached, or takes longer than two and a half seconds.
   2. Changes the server hasn't confirmed yet, each with the version it started from. They survive closing the app, and go out through the same
      three-way merge as every other change (merge3 in index.html), so nothing is doubled and nobody's work is overwritten.
   3. The line at the top that says how old the figures are and what is still waiting.
   The copy is deleted on signing out, when someone else signs in, when this device is signed out from another one, and with the budget itself.
   Records: ["h",person] who and which budgets · ["p",person,budget] when it was last level with the server · ["d",person,budget,document] as the
   server has it · ["u",person,budget,document,window] changed here and not confirmed. Each open window keeps its own "u" records, so two
   windows can't erase each other's changes. */
(() => {
"use strict";
const NAME = "phoenix-copy", ST = "k", NO = "phoenix.wealth.nocopy", WIN = newId(), OLDEST = 30 * 864e5;
let dbp = null, fine = true, busy = 0, timer = 0, stamp = Date.now(), head = false, chain = Promise.resolve();
let have = {}, haveOf = "", used = [], sending = false; const todo = new Set();

const on = () => { try { return !!window.indexedDB && localStorage.getItem(NO) !== "1"; } catch (_) { return false; } };
const live = () => BACKEND === "supabase" && !!session?.uid && !!S.plan?.plan_id && on();

/* ---------- the store ---------- */
const open = () => dbp || (dbp = new Promise((yes, no) => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onerror = () => no(r.error);
  r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbp = null; }; d.onclose = () => { dbp = null; }; yes(d); }; }));
async function once(mode, fn){ const d = await open(); return new Promise((yes, no) => { const t = d.transaction(ST, mode); let out; t.oncomplete = () => yes(out); t.onabort = t.onerror = () => no(t.error || new Error("copy")); out = fn(t.objectStore(ST)); }); }
/* Safari can drop the store while the app sleeps: open it again once. Never wait for it longer than four seconds. */
const tx = (mode, fn) => Promise.race([once(mode, fn).catch(() => { dbp = null; return once(mode, fn); }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
const q = r => new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
const all = (...a) => IDBKeyRange.bound(a, [...a, []]);
const rows = async (s, ...a) => { const [k, v] = await Promise.all([q(s.getAllKeys(all(...a))), q(s.getAll(all(...a)))]); return k.map((key, i) => ({ ...v[i], key })); };

/* ---------- writing: straight after every change, so closing the app at once loses nothing ---------- */
function mark(...ids){ if (!live()) return; ids.forEach(i => todo.add(i)); if (!timer) timer = setTimeout(now, 0); }
const now = () => chain = chain.then(write, write);
const safe = () => on() && fine && !todo.size && !busy && !timer;
function take(){                                                                       // everything that has to be written, as it is at this moment
  clearTimeout(timer); timer = 0; const ids = [...todo]; todo.clear(); if (!live() || !ids.length && !head) return null;
  const u = session.uid, p = S.plan.plan_id, w = { u, p, used: used.splice(0), clear: haveOf !== p };
  if (w.clear){ have = {}; haveOf = p; for (const id in REV) if (!ids.includes(id)) ids.push(id); }
  w.docs = ids.map(id => { const un = dirty.has(id) || inflight.has(id), is = REV[id] && have[id] !== REV[id] ? { body: clone(BASE[id]), rev: REV[id] } : null;   // as the server has it, if that's new
    return { id, is, gone: !REV[id], un: un ? { body: clone(docBody(id)), base: clone(BASE[id]), rev: REV[id] || 0, sent: clone(SENT[id]), at: Date.now(), n: ++stamp } : null }; });
  if (head){ head = false; w.h = { email: session.email, name: S.userName, me: clone(S.me), plans: clone(S.plans) }; w.at = { at: S.syncAt, members: clone(S.members || []) }; }
  return w;
}
async function write(){
  const w = take(); if (!w) return fine; busy++;
  try {
    await tx("readwrite", s => {
      if (w.clear) s.delete(all("d", w.u, w.p));
      for (const d of w.docs){ const k = [w.u, w.p, d.id]; d.un ? s.put(d.un, ["u", ...k, WIN]) : s.delete(["u", ...k, WIN]); if (d.is) s.put(d.is, ["d", ...k]); else if (d.gone) s.delete(["d", ...k]); }
      for (const x of w.used) drop(s, x);
      if (w.h){ s.put(w.h, ["h", w.u]); s.put(w.at, ["p", w.u, w.p]); }
    });
    fine = true; if (haveOf === w.p) for (const d of w.docs){ if (d.is) have[d.id] = d.is.rev; else if (d.gone) delete have[d.id]; }
  } catch (_) { fine = false; if (haveOf === w.p){ haveOf = ""; w.docs.forEach(d => todo.add(d.id)); used.push(...w.used); } }   // full, or private browsing: said in the line at the top
  finally { busy--; } paint(); return fine;
}
const drop = (s, x) => { const g = s.get(x.key); g.onsuccess = () => { if (g.result && g.result.n === x.n) s.delete(x.key); }; };   // only if nobody changed it meanwhile
function seen(){ S.syncAt = Date.now(); if (!live()) return; head = true; if (!timer) timer = setTimeout(now, 0); }
function whole(){                                                                       // the server has just sent all of this budget
  if (live()){ for (const id in REV) if (haveOf !== S.plan.plan_id || have[id] !== REV[id]) todo.add(id); if (haveOf === S.plan.plan_id) for (const id in have) if (!(id in REV)) todo.add(id); } seen();
}

/* ---------- reading ---------- */
async function read(want){
  if (BACKEND !== "supabase" || !on() || !session?.uid) return null; const u = session.uid;
  if (!want) try { want = localStorage.getItem(PLAN_KEY); } catch (_) {}
  try {
    await Promise.race([chain, new Promise(r => setTimeout(r, 1500))]);
    const c = await Promise.race([tx("readonly", async s => {
      const h = await q(s.get(["h", u])), un = await rows(s, "u", u), plan = want || un[0]?.key[2] || h?.plans?.[0]?.plan_id; if (!plan) return null;
      return { h, plan, p: await q(s.get(["p", u, plan])), docs: await rows(s, "d", u, plan), left: un.filter(x => x.key[2] === plan) };
    }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 2000))]);
    if (c) c.ok = !!(c.h && c.p && (c.docs.some(d => d.key[3] === "meta") || c.left.some(d => d.key[3] === "meta")) && Date.now() - c.p.at < OLDEST);   // older than a month: ask for a connection first
    return c;
  } catch (_) { fine = false; return null; }
}
/* Puts the copy on the screen, with what was still waiting on top. */
function show(c){
  resetSync(); S.meta = null; S.assign = {}; S.tx = {}; S.moves = []; dirty.clear();
  if (c.h){ if (!S.plans?.length) S.plans = c.h.plans || []; if (!S.me){ S.me = c.h.me; S.meOld = true; } S.userName = c.h.name || S.userName; }
  S.plan = S.plan?.plan_id === c.plan && S.plan.name ? S.plan : (S.plans || []).find(p => p.plan_id === c.plan) || { plan_id: c.plan, name: "Il tuo budget", role: "editor", members: 1 };
  S.members = c.p?.members || []; S.syncAt = c.p?.at || 0; S.old = true; have = {}; haveOf = c.plan;
  for (const d of c.docs){ const id = d.key[3]; REV[id] = have[id] = d.rev; BASE[id] = clone(d.body); setDoc(id, d.body); }
  for (const x of c.left.sort((a, b) => a.at - b.at)) adopt(x);
  invalidate();
}
function adopt(x){                                                                      // one document that was changed here and never confirmed
  const id = x.key[3], here = () => id in BASE || dirty.has(id) ? docBody(id) : undefined, sent = [...(x.sent || []), x.body]; let mine = x.body, r = REV[id] || 0;   // the last version may have gone out as the app was closed
  if (x.rev > r){ const l = here(); setDoc(id, l ? merge3(id, BASE[id], l, x.base) : x.base); BASE[id] = clone(x.base); REV[id] = x.rev; SENT[id] = sent; }   // first level with the version it started from: an empty list here would read as "all deleted"
  else if (x.rev < r) mine = merge3(id, settled(id, x.base, sent, BASE[id]), x.body, BASE[id]);
  else SENT[id] = [...(SENT[id] || []), ...sent];
  const l = here(); setDoc(id, l ? merge3(id, BASE[id], mine, l) : mine); dirty.add(id); used.push({ key: x.key, n: x.n }); mark(id);
}
/* Changes waiting in another budget of yours: added offline, then you opened this one. They go straight to the server. Ones another window left
   behind in this budget join what's on the screen. */
async function sendLeft(){
  if (sending || !live()) return; sending = true; const u = session.uid;
  try {
    for (const x of await tx("readonly", async s => (await rows(s, "u", u)).filter(x => x.key[4] !== WIN || x.key[2] !== S.plan.plan_id))){
      const p = x.key[2], mine = p === S.plan?.plan_id; if (mine){ if (!used.some(y => String(y.key) === String(x.key))){ adopt(x); invalidate(); render(); flush(); } continue; }
      const id = x.key[3], pl = S.plans.find(y => y.plan_id === p); let body = x.body, base = x.base, rev = x.rev, sent = [...(x.sent || []), x.body], ok = 0;
      if (!pl || pl.role === "viewer") toast(pl ? `Ora puoi solo vedere “${pl.name}”, quindi una modifica fatta offline non è stata salvata` : "Un budget che hai modificato offline non è più condiviso con te");
      else { for (let i = 0; !ok && i < 6; i++){ const r = await rpc("pw_save", { p_plan: p, p_doc: id, p_body: body, p_rev: rev }); if (r.ok) ok = r.rev; else { body = merge3(id, settled(id, base, sent, r.body), body, r.body); base = r.body; rev = r.rev; sent = []; } } if (!ok) continue; }
      await tx("readwrite", s => { if (ok) s.put({ body, rev: ok }, ["d", u, p, id]); drop(s, x); });
    }
  } catch (_) {} finally { sending = false; }                                            // no connection, or no space: they stay, and go with the next visit
}

/* ---------- removing ---------- */
const left = async () => { if (!live()) return 0; try { return (await tx("readonly", s => rows(s, "u", session.uid))).filter(x => x.key[2] !== S.plan.plan_id).length; } catch (_) { return 0; } };
const reset = () => { try { localStorage.removeItem("phoenix.wealth.rta"); } catch (_) {} clearTimeout(timer); timer = 0; todo.clear(); used = []; have = {}; haveOf = ""; head = false; S.old = false; };
const del = fn => { reset(); return window.indexedDB ? (chain = chain.then(() => tx("readwrite", fn)).catch(() => {})) : Promise.resolve(); };
const wipe = () => del(s => s.clear());
const wipePlan = p => session?.uid ? del(s => { for (const k of ["d", "u", "p"]) s.delete(all(k, session.uid, p)); }) : wipe();
/* The sign-in ran out: the copy goes. What the server never got stays, unseen, until the same person signs in; a month at most. */
const LEFT = "phoenix.wealth.left", flag = v => { try { v ? localStorage.setItem(LEFT, "1") : localStorage.removeItem(LEFT); } catch (_) {} };
const keepLeft = uid => del(s => { flag(0); s.getAllKeys().onsuccess = e => { for (const k of e.target.result) if (k[0] !== "u" || k[1] !== uid) s.delete(k); else flag(1); }; });
const tidy = () => { try { if (!localStorage.getItem(LEFT)) return; } catch (_) { return; } del(s => { flag(0); s.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return; if (c.key[0] !== "u" || Date.now() - c.value.at > OLDEST) c.delete(); else flag(1); c.continue(); }; }); };
const onlyMine = uid => flag(0) || window.indexedDB ? tx("readwrite", s => { s.getAllKeys().onsuccess = e => { for (const k of e.target.result) if (k[1] !== uid) s.delete(k); }; }).catch(() => {}) : null;

/* ---------- in touch with the server, or not ---------- */
let fails = 0, rt = 0, going = false;
const later = () => { clearTimeout(rt); if (fails || S.old) rt = setTimeout(reach, [1500, 1500, 5000, 10000, 20000, 40000, 60000][Math.min(fails, 6)]); };
/* one failed request can be a lift or a tunnel: the line appears at the second, or at once if the phone itself says there's no connection */
function fail(){ fails++; if (!S.off && !document.hidden && (fails > 1 || S.old || navigator.onLine === false)) S.off = Date.now(); renderSaveState(); later(); }
function good(){ if (!fails && !S.off) return; fails = 0; S.off = 0; clearTimeout(rt); renderSaveState(); if (S.old) later(); }
async function reach(){                                                                 // one attempt to be level with the server again
  if (going || BACKEND !== "supabase" || !session || !/^(cloud|unreachable)$/.test(S.mode)) return; going = true; clearTimeout(rt); const was = S.off || S.old, w = waiting();
  try {
    if (S.mode === "unreachable") await openPlan();
    else {
      const all = S.old || !S.allowChecked; if (all) await (loadNow || supaLoad()); else if (!dirty.size && !inflight.size) await supaSync();
      if (dirty.size || inflight.size){ await flush(); if (!all && !S.off && !dirty.size) await supaSync(); }                    // ours first, then what the others did
      if (was && !S.off && !S.old && !dirty.size && S.mode === "cloud"){ if (w.n) toast(`Di nuovo online. Inviato: ${w.t}.`); if (!S.mcChecked) render(); }
    }
  } catch (e){ if (e.status === 401 || !session){ if (S.mode !== "auth"){ S.mode = "auth"; S.authMsg = S.authMsg || "L’accesso è scaduto. Accedi di nuovo."; render(); } } }
  finally { going = false; renderSaveState(); if (fails || S.old) later(); }
}
addEventListener("online", () => { fails = Math.min(fails, 1); if (S.off || S.old || dirty.size || S.mode === "unreachable") reach(); });
addEventListener("offline", () => { if (BACKEND === "supabase" && S.mode === "cloud"){ fails = Math.max(fails, 1); S.off = S.off || Date.now(); renderSaveState(); later(); } });

/* ---------- the line at the top ---------- */
function waiting(){                                                                     // what hasn't reached the server yet, counted the way a person would
  const ids = new Set([...dirty, ...inflight]), was = new Map(), is = new Map(); let n = 0, buy = 0;
  for (const id of ids){ if (id === "moves" && ids.has("assign")) continue; if (!id.startsWith("tx-")){ if (J(BASE[id]) !== J(docBody(id))) n++; continue; } for (const t of BASE[id]?.list || []) was.set(t.id, J(t)); for (const t of S.tx[id.slice(3)] || []) is.set(t.id, t); }
  for (const [k, t] of is) if (was.get(k) !== J(t)){ n++; if (!was.has(k) && t.amount < 0 && !t.xfer) buy++; }
  for (const k of was.keys()) if (!is.has(k)) n++;
  return { n, t: buy === n ? `${n} ${n === 1 ? "acquisto" : "acquisti"}` : `${n} ${n === 1 ? "modifica" : "modifiche"}` };
}
function when(at){ if (!at) return "la tua ultima visita"; const d = new Date(at), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, t = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); return k === today() ? t : k === addDays(today(), -1) ? `ieri, ${t}` : `${d.toLocaleDateString(LANG === "en" ? "en-GB" : locale(), { day: "numeric", month: "long" })}, ${t}`; }
const phone = () => matchMedia("(pointer:coarse)").matches && Math.min(screen.width, screen.height) < 600 ? say("telefono") : say("dispositivo");
function paint(){
  const b = document.getElementById("offbar"); if (!b) return; const show = BACKEND === "supabase" && S.mode === "cloud" && S.meta && (S.off || S.old);
  document.documentElement.classList.toggle("of-on", !!show); b.hidden = !show; if (!show){ if (b.innerHTML) b.innerHTML = ""; return; }
  const w = waiting(), keep = !on() || !fine;
  const h = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${S.off ? '<path d="M3 3l14 14M5.2 8.3A4 4 0 0 0 6 16h8.5M8.6 5.2A5 5 0 0 1 15 9a3.5 3.5 0 0 1 2.4 5.6"/>' : '<path d="M16 10a6 6 0 1 1-1.8-4.3M16.4 2.8v3.4H13"/>'}</svg><p><b>${S.off ? "Nessuna connessione.</b> Ultimo aggiornamento:" : "Aggiorno i dati.</b> Ultimo aggiornamento:"} ${when(S.syncAt)}.${w.n ? `<br>${w.t} su questo ${phone()}${keep ? ". Lascia aperto Phoenix finché non torni online." : S.off ? ", invio appena torni online." : "."}` : S.off && canEdit() ? " Puoi comunque aggiungere acquisti." : ""}</p>`;
  if (b.innerHTML !== h) b.innerHTML = h;
}

/* ---------- the app's own files, and the switch in Settings ---------- */
const lang = async (v, l) => { try { const c = await caches.open("phoenix-files-1"); await c.put("__lang", new Response(v || LANG)); await Promise.all((l || []).map(f => c.add(f))); } catch (_) {} };
async function files(){ if (EMBED || !on() || !("serviceWorker" in navigator)) return; await lang(); navigator.serviceWorker.register("sw.js").catch(() => {}); if (isStandalone() && navigator.storage?.persist) navigator.storage.persist().catch(() => {}); }
V26.copyOn = async () => { try { localStorage.removeItem(NO); } catch (_) {} fine = true; haveOf = ""; head = true; files(); await now(); openSettings(); toast(fine ? "Ora Phoenix si apre anche senza connessione" : "Questo browser non permette a Phoenix di tenere una copia"); };
V26.copyOff = async () => { if (dirty.size) await flush(); if (dirty.size) return toast("Aspetta che partano le ultime modifiche, poi disattivalo"); try { localStorage.setItem(NO, "1"); } catch (_) {} await wipe(); openSettings(); toast("La copia su questo dispositivo è stata eliminata"); };

window.Copy = { on, mark, now, safe, seen, whole, read, show, sendLeft, wipe, wipePlan, keepLeft, onlyMine, fail, good, reach, waiting, paint, files, left, tidy, lang, isFine: () => fine };
})();
