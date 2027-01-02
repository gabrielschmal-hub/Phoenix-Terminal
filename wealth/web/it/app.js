"use strict";
/* ---------------- language ----------------
   Everything here is written in English. i18n/build.py makes the Italian and Brazilian Portuguese copies (it/, pt/) from the lists in i18n/, and
   index.html loads the ones for this device. say() marks a text that doesn't look like one, such as " and ", so it isn't missed. */
const LANG = window.LANG || "en", say = s => s;
/* ---------------- utilities ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const newId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const mk = d => d.slice(0, 7);
const curMonth = () => mk(today());
function addMonths(m, n){ let [y, mo] = m.split("-").map(Number); mo += n; while (mo > 12){mo -= 12; y++;} while (mo < 1){mo += 12; y--;} return `${y}-${pad(mo)}`; }
function monthsBetween(a, b){ const out = []; let m = a; while (m <= b){ out.push(m); m = addMonths(m, 1); } return out; }
const locale = () => LANG === "it" ? "it-IT" : LANG === "pt" ? "pt-BR" : (navigator.language || "en-GB");
const CUR0 = LANG === "pt" ? "BRL" : "EUR";                // the currency suggested to someone new
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;                                // day and month names are lower-case in Italian and Portuguese
const PT_DOT = LANG === "pt" ? /\.|,| de(?= )/g : /$^/;       // "dom., 31 de jan." is too long for a list, and gives a sentence two full stops
function monthLabel(m, short){ const [y, mo] = m.split("-").map(Number); return new Date(y, mo-1, 1).toLocaleDateString(locale(), short ? {month:"short"} : {month:"long", year:"numeric"}).replace(short ? PT_DOT : "", ""); }
function dateLabel(d){ const [y, m, dd] = d.split("-").map(Number); return new Date(y, m-1, dd).toLocaleDateString(locale(), {day:"numeric", month:"short", year: y === new Date().getFullYear() ? undefined : "numeric"}).replace(PT_DOT, ""); }
function money(c){ const cur = S.meta?.settings?.currency || OB?.cur || "EUR"; const f = new Intl.NumberFormat(locale(), {style:"currency", currency:cur, useGrouping: "always"}).format((c||0)/100);
  return dots(f); }
const dots = f => S.hideNow ? f.replace(/[\d.,\s\u00a0\u202f]+/g, m => /\d/.test(m) ? "••••" : m) : f;
function plain(c){ return ((c||0)/100).toLocaleString(locale(), {minimumFractionDigits:2, maximumFractionDigits:2, useGrouping:"always"}); }
function parseAmount(s){
  s = String(s ?? "").trim().replace(/[^\d.,-]/g, "");
  if (!s || s === "-") return 0;
  const neg = s.startsWith("-"); s = s.replace(/-/g, "");
  const dec = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  let int = s, frac = "";
  if (dec > -1 && s.length - dec - 1 <= 2){ int = s.slice(0, dec); frac = s.slice(dec+1); }
  int = int.replace(/[.,]/g, "");
  const v = Math.round(parseFloat((int || "0") + "." + (frac || "0")) * 100);
  return isNaN(v) ? 0 : (neg ? -v : v);
}
function toast(msg){ document.querySelectorAll(".toast").forEach(x => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role","status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
/* a message with something to tap */
function toastDo(msg, label, go2){ toast(msg); const t = document.querySelector(".toast"); if (!t) return; const n = t.cloneNode(true), b = document.createElement("button"); n.classList.add("do"); b.type = "button"; b.textContent = label; b.addEventListener("click", () => { n.remove(); go2(); }); n.append(b); t.replaceWith(n); setTimeout(() => n.remove(), 6500); }
const PALETTE = ["--c1","--c2","--c3","--c4","--c5","--c6","--c7","--c8"];

/* ---------------- state ---------------- */
const S = {
  meta: null,           // {settings, accounts, groups, cats}
  assign: {},           // { 'YYYY-MM': { catId: cents } }
  tx: {},               // { 'YYYY-MM': [txn] }
  view: "overview", month: curMonth(), account: null, collapsed: {}, editCats: false,
  report: "spending", period: "1", mode: "loading", userName: ""
};
/* ---------------- persistence: one storage adapter, two homes ----------------
   Inside claude.ai → the artifact's private per-person store (data/users/<id>/…).
   Anywhere else (the Vercel site) → the Phoenix Supabase project, schema
   wealth, reached only through the pw_* functions, one set of documents per plan.
   With ?demo in the address → sample data held in memory, nothing saved.
   Same documents everywhere: meta, assign, moves, tx-YYYY-MM. */
const SUPA = { url: "https://jbhhgxgkypjotyaqehzu.supabase.co", key: "sb_publishable_JFQf-suKuonfKYTAyFMsrA_puiJI2Sz", authKey: "phoenix.wealth.auth" };
let BACKEND = null, DB = null, UID = null, session = null;
const dirty = new Set(), inflight = new Set(); let flushTimer = null;
/* offline.js puts the real one here: the copy on this device, and what happens without a connection */
window.Copy = Object.fromEntries("on mark now safe seen whole read show sendLeft wipe wipePlan keepLeft onlyMine fail good reach paint files waiting left tidy lang".split(" ").map(k => [k, () => k === "waiting" ? { n: 0, t: "" } : undefined]));
function col(){ return DB.collection("data/users/" + UID); }
function docBody(id){
  if (id === "meta") return { v: 1, ...S.meta };
  if (id === "assign") return { months: S.assign };
  if (id === "moves") return { list: S.moves || [] };
  if (id.startsWith("tx-")) return { list: S.tx[id.slice(3)] || [] };
}
function save(...ids){
  if (!canEdit()){ toast("Puoi vedere questo piano ma non modificarlo"); return; }
  ids.forEach(id => dirty.add(id)); Copy.mark(...ids); if (ids.includes("meta")) invalidate();      // a payment, a payday or an account changed: work everything out again
  renderSaveState();
  if (S.mode !== "cloud") return;
  clearTimeout(flushTimer); flushTimer = setTimeout(flush, 2500);
}

/* ---- Supabase (REST only, like Phoenix) ---- */
function loadSession(){ try { session = JSON.parse(localStorage.getItem(SUPA.authKey) || "null"); } catch(_) { session = null; } }
function storeSession(s){ session = s; try { s ? localStorage.setItem(SUPA.authKey, JSON.stringify(s)) : localStorage.removeItem(SUPA.authKey); } catch(_) {} }
/* Every request to the server goes through here. One that got no answer (no signal, a dropped line, a server that's down) is marked e.net:
   nothing was refused, so it can be tried again. */
async function net(url, opt, ms){
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms); let r, x, j = {};
  try { r = await fetch(url, { ...opt, signal: c.signal }); x = await r.text(); if (r.status > 500) throw 0; if (x) try { j = JSON.parse(x); } catch (_) { if (r.ok) throw 0; } }
  catch (_) { Copy.fail(); throw Object.assign(new Error("Nessuna connessione. Riprova quando torni online."), { net: true }); }
  finally { clearTimeout(t); }
  Copy.good(); return { ok: r.ok, status: r.status, j };
}
async function supaAuth(path, body, method = "POST", token){
  const h = { apikey: SUPA.key, "Content-Type": "application/json" }; if (token) h.Authorization = "Bearer " + token;
  const r = await net(SUPA.url + "/auth/v1/" + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }, 25000), j = r.j || {};
  if (!r.ok){ const e = new Error(j.msg || j.error_description || j.message || ("Errore del servizio di accesso " + r.status)); e.status = r.status; throw e; }
  return j;
}
function acceptSession(j){
  if (!j || !j.access_token) return false;
  storeSession({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now()/1000) + Number(j.expires_in || 3600), email: (j.user && j.user.email) || session?.email || "", uid: (j.user && j.user.id) || session?.uid || "" });
  return true;
}
/* The sign-in ran out. The budget leaves this device; changes that weren't sent yet wait, unseen, for the same person to sign in again. */
function signedOff(){ if (!session) return; const u = session.uid; S.prevUid = u || S.prevUid; S.authEmail = session.email || S.authEmail; storeSession(null); Copy.keepLeft(u); }
let refreshing = null;   // one refresh at a time: refresh tokens are single-use
async function freshToken(){
  if (!session) throw Object.assign(new Error("accesso scaduto"), { status: 401 });
  if (session.expires_at - 60 > Date.now()/1000) return session.access_token;
  if (!refreshing){
    const rt = session.refresh_token;
    refreshing = supaAuth("token?grant_type=refresh_token", { refresh_token: rt })
      .then(j => { acceptSession(j); })
      .catch(e => { if (e.status >= 400 && e.status < 500 && ![408, 425, 429].includes(e.status)){ signedOff(); e.status = 401; } throw e; })
      .finally(() => { refreshing = null; });
  }
  await refreshing;
  return session.access_token;
}
/* Plans: every budget belongs to a plan; a plan can have several members (owner, editor,
   viewer). The browser only calls the pw_* database functions, which check the invite
   list and the person's role on the plan themselves (see sql/001_wealth.sql). */
const PLAN_KEY = "phoenix.wealth.plan";
async function amAllowed(){
  try {
    let g = null; try { g = await rpc("pw_gate", {}); } catch (e){ if (e.status !== 404) throw e; }
    if (g === "code"){ S.needCode = true; S.mode = "auth"; render(); throw Object.assign(new Error("serve il codice"), { status: 401 }); }
    if (g === "out"){ S.prevUid = session?.uid; S.authEmail = session?.email; storeSession(null); Copy.wipe(); S.mode = "auth"; S.authMsg = "Questo dispositivo è stato disconnesso. Accedi di nuovo."; render(); throw Object.assign(new Error("accesso scaduto"), { status: 401 }); }
    S.needCode = false; if (g === "ok") return true; if (g === "no") return false;
    return (await rpc("pw_am_i_allowed", {})) === true;
  }
  catch (e) { if (e.status === 401 || e.net) throw e; return true; }   // the database still enforces it on every read and write
}
/* Only the newest load counts: opening another budget while one is still on its way makes the first one step aside. */
let loadSeq = 0, loadNow = null;
function supaLoad(){ const p = loadPlan(++loadSeq).finally(() => { if (loadNow === p) loadNow = null; }); return loadNow = p; }
function clearPlan(){ dirty.clear(); inflight.clear(); resetSync(); S.meta = null; S.assign = {}; S.tx = {}; S.moves = []; S.members = []; S.old = false; invalidate(); }
async function loadPlan(n){
  if (!S.allowChecked){ const ok = await amAllowed(); if (!ok){ const em = session?.email; storeSession(null); Copy.wipe(); S.authMsg = `${em || "Questo account"} non è ancora nella lista degli invitati di Phoenix. Chiedi a Gabriel di aggiungerti.`; throw Object.assign(new Error("non consentito"), { status: 401 }); } S.allowChecked = true; }
  let plans = await rpc("pw_my_plans", {}) || [];
  if (!plans.length){
    await rpc("pw_create_plan", { p_name: "Il mio piano", p_currency: CUR0 });
    plans = await rpc("pw_my_plans", {}) || [];
  }
  if (n !== loadSeq) return loadNow;
  const was = S.plan, shown = S.mode === "cloud"; let want = was?.plan_id; if (!want){ try { want = localStorage.getItem(PLAN_KEY); } catch(_) {} }
  S.plans = plans; S.plan = plans.find(p => p.plan_id === want) || plans[0];
  const pid = S.plan.plan_id, gone = was && was.plan_id !== pid;
  if (gone){   // the budget on the screen isn't open to this person any more: nothing of it may stay here, or end up in the next one
    const w = Copy.waiting(); clearPlan(); Copy.wipePlan(was.plan_id); if (shown){ closeSheet(); S.mode = "loading"; render(); }
    toast(`“${was.name}” non è più condiviso con te${w.n ? `; non è stato possibile salvare ${w.t}` : ""}`);
  }
  try { localStorage.setItem(PLAN_KEY, pid); } catch(_) {}
  let rows; try { [rows] = await Promise.all([rpc("pw_load", { p_plan: pid }), loadMembers(), S.me && !S.meOld ? null : loadMe()]); } catch (e){ if (gone && shown && n === loadSeq){ S.mode = "unreachable"; render(); } throw e; }
  if (n !== loadSeq) return loadNow;
  if (S.plan?.plan_id !== pid) throw Object.assign(new Error("accesso scaduto"), { status: 401 });
  S.old = false; if (gone && shown) S.mode = "cloud";
  applyDocs((rows || []).map(r => ({ id: r.doc_id, data: r.body, rev: r.rev })), true); Copy.whole();
  if (dirty.size) flush(); Copy.sendLeft(); Copy.files();
  if (window.Pay) setTimeout(() => Pay.load(true), 400); setTimeout(pushLang, 900);
}
/* Opening a budget. The server has two and a half seconds; after that, or without a connection, the copy on this device opens and the server
   catches up behind it. Returns true once the server's figures are on the screen. */
async function openPlan(c){
  if (c === undefined) c = await Copy.read();
  if (c && c.left.length && !dirty.size) Copy.show(c);                          // what wasn't sent yet comes first
  const load = supaLoad().then(() => "ok", e => e || new Error("load"));
  const r = await (c && c.ok ? Promise.race([load, new Promise(ok => setTimeout(ok, navigator.onLine === false ? 60 : 2500))]) : load);
  const out = e => e.status === 401 || !session;
  if (r === "ok"){ S.mode = "cloud"; render(); return true; }
  if (r && out(r)){ S.mode = "auth"; render(); return false; }
  if (!(c && c.ok)){ S.mode = S.meta && !S.old ? "cloud" : "unreachable"; render(); return false; }
  if (S.plan && S.plan.plan_id !== c.plan){ const e = await load; S.mode = e === "ok" ? "cloud" : out(e) ? "auth" : "unreachable"; render(); return e === "ok"; }   // the server had already opened another one
  if (!S.old) Copy.show(c); S.mode = "cloud"; render(); if (r) Copy.fail();
  return load.then(e => { if (e !== "ok" && out(e) && S.mode === "cloud"){ S.mode = "auth"; render(); } return e === "ok"; });
}
/* The regular check while the app is open: asks only for documents newer than the ones here, and redraws only if something changed. */
async function supaSync(){
  if (!S.plan || !S.meta) return supaLoad();
  if (window.Pay && Pay.on()) Pay.load();
  const pid = S.plan.plan_id; let r;
  try { r = await rpc("pw_sync", { p_plan: pid, p_have: REV }); } catch (e){ if (e.status === 404) return supaLoad(); throw e; }
  if (!S.plan || S.plan.plan_id !== pid) return;                              // switched plan meanwhile
  if (!r || !r.docs){ S.allowChecked = false; return supaLoad(); }            // no longer in this plan, or signed out from another device
  const docs = r.docs.map(d => ({ id: d.doc_id, data: d.body, rev: d.rev })), was = J([S.plans, S.members]);
  S.plans = r.plans || S.plans; S.plan = S.plans.find(p => p.plan_id === pid) || S.plan; S.members = S.plan.members > 1 ? r.members || [] : [];
  const other = J([S.plans, S.members]) !== was;
  if (docs.length){ applyDocs(docs, false); Copy.mark(...docs.map(d => d.id)); } else if (other) render();
  Copy.seen();
  if (!dirty.size && !inflight.size && Object.keys(REV).length !== r.n) return supaLoad();   // counts differ: start over from the full plan
}
async function switchPlan(id){
  if (!S.plans.some(p => p.plan_id === id) || id === S.plan?.plan_id) return;
  const c = await Copy.read(id);
  if (S.off && !(c && c.ok)){ toast("Quel budget non è ancora su questo dispositivo. Aprilo una volta con la connessione."); return; }
  if ((dirty.size || inflight.size) && !S.off) await flush();
  if (dirty.size || inflight.size){ await Copy.now(); if (!Copy.safe()){ toast("Sto ancora salvando: riprova tra un momento"); return; } }   // kept on this device: they go out from there (Copy.sendLeft)
  clearPlan();
  S.plan = S.plans.find(p => p.plan_id === id); try { localStorage.setItem(PLAN_KEY, id); } catch(_) {}
  closeSheet(); S.mode = "loading"; render(); go("overview"); const name = S.plan.name, open = openPlan(c);
  await Promise.race([open, new Promise(r => { const t = setInterval(() => { if (S.mode !== "loading"){ clearInterval(t); r(); } }, 60); })]);
  if (S.mode === "cloud") toast(`Ora vedi ${name}`);
}
async function newPlan(name){
  name = (name || "").trim(); if (!name){ toast("Dai un nome al piano"); return; }
  try { const id = await rpc("pw_create_plan", { p_name: name, p_currency: S.meta?.settings?.currency || "EUR" }); S.plans = await rpc("pw_my_plans", {}) || []; await switchPlan(id); }
  catch (e){ toast("Non riesco a creare il piano: " + said(e.message)); }
}
async function sharePlan(){
  const email = ($("#sh-email")?.value || "").trim().toLowerCase(), role = $("#sh-role")?.value || "editor";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ toast("Inserisci la sua e-mail"); return; }
  try { const st = await rpc("pw_share", { p_plan: S.plan.plan_id, p_email: email, p_role: role }); $("#sh-email").value = ""; if (st === "link") return plLink(email, true); toast(st === "waiting" ? `Invito fatto. Prima Gabriel deve far entrare ${email}.` : `${email} può aprire “${S.plan.name}” al prossimo accesso`); V26.plOpen(); }
  catch (e){ toast(/owner/.test(e.message) ? "Solo il proprietario del piano può condividerlo" : "Non riesco a condividere: " + said(e.message)); }
}
const canEdit = () => BACKEND !== "supabase" || !S.plan || S.plan.role !== "viewer";

/* ---------------- safe sync: never overwrite another device's changes ----------------
   Each stored document has a version number. A save only goes through if nobody changed the
   document since this device last saw it. If someone did, the two versions are merged item by
   item (transaction, category, account, assigned amount) against the last version both devices
   agreed on, and the merged result is saved. When both devices changed the very same item,
   this device's edit wins; nothing either device added is ever dropped. */
let REV = {}, BASE = {}, SENT = {};                      // SENT: versions that went out without an answer, so the server may or may not have them
function resetSync(){ REV = {}; BASE = {}; SENT = {}; }
/* the database gives an entry's fields back in its own order, so entries are compared with their fields sorted */
const sorted = (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, x) => { o[x] = v[x]; return o; }, {}) : v;
const J = x => x === undefined ? undefined : JSON.stringify(x, sorted);
const clone = x => x === undefined || x === null ? x : JSON.parse(JSON.stringify(x));
function pick3(b, l, r){
  const bb = J(b), ll = J(l), rr = J(r);
  if (ll === rr) return l;
  if (ll === bb) return r;                         // only the other device changed it
  if (rr === bb) return l;                         // only this device changed it
  return l !== undefined ? l : r;                  // both changed: keep this device's version, never lose an edit to a deletion
}
function keyOf(id, el){ return id === "moves" ? [el.ts, el.m, el.c, el.d, el.why, el.o].join("|") : el.id; }
function mergeList(id, b, l, r, pick = pick3){
  b = b || []; l = l || []; r = r || [];
  const K = e => keyOf(id, e);
  const B = new Map(b.map(e => [K(e), e])), L = new Map(l.map(e => [K(e), e])), R = new Map(r.map(e => [K(e), e]));
  const ord = (arr, other) => arr.filter(e => other.has(K(e))).map(K).join("\u0001");
  const localReordered = ord(l, B) !== ord(b, L);
  const primary = localReordered ? l : r, secondary = localReordered ? r : l;
  const out = [], seen = new Set();
  for (const e of [...primary, ...secondary, ...b]){ const k = K(e); if (seen.has(k)) continue; seen.add(k); const v = pick(B.get(k), L.get(k), R.get(k)); if (v !== undefined) out.push(v); }
  return out;
}
function mergeMap(b, l, r, pick = pick3){
  b = b || {}; l = l || {}; r = r || {};
  const out = {};
  for (const k of new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)])){ const v = pick(b[k], l[k], r[k]); if (v !== undefined) out[k] = v; }
  return out;
}
/* Settings hold smaller lists of their own (scheduled payments, what-ifs, renewals, hidden subscriptions, shared costs). Two people can each add
   to them before either is saved, above all without a connection, so they're merged entry by entry too. */
function mergeAny(b, l, r, pick = pick3){
  const A = Array.isArray, O = x => !!x && typeof x === "object" && !A(x);
  if (l === undefined || r === undefined || J(l) === J(r) || J(l) === J(b) || J(r) === J(b)) return pick(b, l, r);
  if (A(l) && A(r)){
    const k = e => O(e) && e.id !== undefined ? "#" + e.id : J(e), M = x => new Map((A(x) ? x : []).map(e => [k(e), e])), B = M(b), L = M(l), R = M(r), out = [];
    for (const x of new Set([...R.keys(), ...L.keys(), ...B.keys()])){ const v = pick(B.get(x), L.get(x), R.get(x)); if (v !== undefined) out.push(v); }
    return out;
  }
  if (O(l) && O(r)){ const out = {}, B = O(b) ? b : {}; for (const x of new Set([...Object.keys(r), ...Object.keys(l)])){ const v = mergeAny(B[x], l[x], r[x], pick); if (v !== undefined) out[x] = v; } return out; }
  return pick(b, l, r);
}
/* Part of what the server has can be our own: a save that arrived while its answer got lost. Those entries count as known, or deleting one of them
   afterwards would look like someone else adding it back. */
const settled = (id, base, sent, remote) => (sent || []).reduce((b, s) => merge3(id, b, s, remote, (x, s, r) => J(s) === J(r) ? r : x), base);
function merge3(id, base, local, remote, pick){
  if (!remote) return local;
  if (!local) return remote;
  base = base || {};
  if (id === "meta"){
    const out = {};
    for (const f of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])){
      if (f === "accounts" || f === "groups" || f === "cats") out[f] = mergeList(id, base[f], local[f], remote[f], pick);
      else { const v = mergeAny(base[f], local[f], remote[f], pick); if (v !== undefined) out[f] = v; }
    }
    return out;
  }
  if (id === "assign"){
    const flat = o => { const f = {}; for (const m in (o && o.months) || {}) for (const c in o.months[m]) f[m + "|" + c] = o.months[m][c]; return f; };
    const fl = mergeMap(flat(base), flat(local), flat(remote), pick), months = {};
    for (const k in fl){ const [m, c] = k.split("|"); (months[m] = months[m] || {})[c] = fl[k]; }
    return { months };
  }
  return { list: mergeList(id, base.list, local.list, remote.list, pick) };   // tx-YYYY-MM and moves
}
function setDoc(id, v){
  if (!v) return;
  if (id === "meta"){ const {v: _v, ...rest} = v; S.meta = clone(rest); }
  else if (id === "assign") S.assign = clone(v.months || {});
  else if (id === "moves") S.moves = clone(v.list || []);
  else if (id.startsWith("tx-")) S.tx[id.slice(3)] = clone(v.list || []);
}
const PATIENCE = { pw_load: 90000, pw_save: 40000, pw_sync: 25000, pw_gate: 20000, pw_my_plans: 20000 };   // milliseconds before a silent server counts as no connection
async function rpc(fn, args){
  const t = await freshToken();
  const r = await net(SUPA.url + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: SUPA.key, Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: JSON.stringify(args) }, PATIENCE[fn] || 120000), j = r.j;
  if (r.status === 401){ throw Object.assign(new Error("accesso scaduto"), { status: 401 }); }
  if (!r.ok) throw Object.assign(new Error(j?.message || ("HTTP " + r.status)), { status: r.status, code: j?.code });
  return j;
}
async function supaSave(id){
  const pid = S.plan.plan_id, here = () => S.plan?.plan_id === pid;                // opening another budget meanwhile: this one's answer no longer concerns what's on the screen
  for (let attempt = 0; attempt < 6; attempt++){
    const body = clone(docBody(id)); if (navigator.onLine !== false) SENT[id] = [...(SENT[id] || []).filter(x => J(x) !== J(body)), body].slice(-12);
    const res = await rpc("pw_save", { p_plan: pid, p_doc: id, p_body: body, p_rev: REV[id] || 0 });
    if (!here()) return;
    const sent = SENT[id]; delete SENT[id];
    if (res.ok){ REV[id] = res.rev; BASE[id] = body; return; }
    // someone else saved first: merge their version with ours, then try again on top of theirs
    const merged = merge3(id, settled(id, BASE[id], sent, res.body), docBody(id), res.body);
    REV[id] = res.rev; BASE[id] = clone(res.body);
    setDoc(id, merged); invalidate(); S.mergedFromOther = true;
  }
  throw new Error("Troppe modifiche insieme: ci riprovo.");
}

/* ---- one write path for both homes ---- */
async function writeDoc(id, body){
  if (BACKEND === "claude"){
    const ref = col().doc(id);
    if (id.startsWith("tx-") && !body.list.length) await ref.delete(); else await ref.set(body);
    BASE[id] = clone(body); return;
  }
  if (BACKEND === "supabase") return supaSave(id);
}
let flushing = null;                                  // one at a time; asking again waits for the same one
function flush(){ return flushing || (flushing = flushAll().finally(() => { flushing = null; })); }
async function flushAll(){
  let full = false, stuck = false;                    // full: no space left, keep the changes here and try again with the next one, not every second
  while (dirty.size && !full && !stuck) for (const id of [...dirty]){
    if (!dirty.has(id)) continue;
    dirty.delete(id); inflight.add(id); renderSaveState(); const pid = S.plan?.plan_id, moved = () => BACKEND === "supabase" && S.plan?.plan_id !== pid;
    try { await writeDoc(id, docBody(id)); }
    catch (e) {
      if (moved()) return;                            // kept on this device with the budget it belongs to
      dirty.add(id);
      if (e && e.net) { stuck = true; break; }        // no connection: everything stays here, and Copy.reach() tries again
      if (e && e.status === 401){
        if (session) signedOff();
        S.allowChecked = false; S.mode = "auth";
        S.authMsg = "La sessione è scaduta. Accedi di nuovo con la password: le modifiche non salvate restano su questo dispositivo e vengono salvate subito dopo.";
        render(); return;
      }
      if (e && e.code === "42501" && !(await amAllowed().catch(() => false))) return;
      if (e && e.code === "42501"){                   // view-only since the last visit: back to how the others have it
        const n = Copy.waiting(); dirty.clear(); for (const k of new Set([...Object.keys(BASE), id])) setDoc(k, BASE[k] || (k === "meta" ? null : k === "assign" ? { months: {} } : { list: [] })); Copy.mark(id, ...Object.keys(BASE)); invalidate(); render(); setTimeout(Copy.reach, 0);
        toast(`Ora puoi solo vedere questo budget${n.n ? `; non è stato possibile salvare ${n.t}` : ""}`); return;
      }
      if (e && /STORAGE_FULL/.test(e.message)) { full = true; S.space = Math.max(S.space || 0, 1); acFull(); }
      else if (e && (e.code === "quota_exceeded" || e.code === "23514")) { toast("In quel mese ci sono troppi dati da salvare. Esportali e dividili."); dirty.delete(id); }
      else if (e && (e.code === "invalid_argument" || e.code === "revoked")) { toast("Con il tuo accesso attuale non puoi salvare le modifiche."); dirty.clear(); }
      else { stuck = true; if (!flushAll.n) toast("Non riesco a salvare: ci riprovo."); }
      if (stuck || full) break;
    } finally { if (!moved()){ inflight.delete(id); Copy.mark(id); } }
  }
  clearTimeout(flushTimer); flushAll.n = stuck ? (flushAll.n || 0) + 1 : 0;
  if (dirty.size) flushTimer = setTimeout(flush, full ? 60000 : Math.min(60000, 1500 * 2 ** Math.min(flushAll.n, 6)));
  if (S.mergedFromOther){ S.mergedFromOther = false; render(); toast("Unito alle modifiche fatte altrove"); }
  renderSaveState();
}
function applyDocs(docs, definitive){
  const seen = new Set();
  docs.forEach(d => {
    seen.add(d.id);
    const v = d.data; if (!v) return;
    if (dirty.has(d.id) || inflight.has(d.id)){
      if (BACKEND === "claude" && J(v) !== J(BASE[d.id])){ setDoc(d.id, merge3(d.id, BASE[d.id], docBody(d.id), v)); BASE[d.id] = clone(v); dirty.add(d.id); }
      return;
    }
    if (d.rev != null && REV[d.id] > d.rev) return;                           // an answer sent before our last save
    if (d.rev != null) REV[d.id] = d.rev;
    BASE[d.id] = clone(v); delete SENT[d.id];
    if (d.id === "meta"){ const {v: _v, ...rest} = v; S.meta = JSON.parse(JSON.stringify(rest)); }
    else if (d.id === "assign") S.assign = JSON.parse(JSON.stringify(v.months || {}));
    else if (d.id === "moves") S.moves = JSON.parse(JSON.stringify(v.list || []));
    else if (d.id.startsWith("tx-")) S.tx[d.id.slice(3)] = JSON.parse(JSON.stringify(v.list || []));
  });
  if (definitive){
    Object.keys(S.tx).forEach(m => { const id = "tx-" + m; if (!seen.has(id) && !dirty.has(id) && !inflight.has(id)) delete S.tx[m]; });
    Object.keys(REV).forEach(id => { if (!seen.has(id) && !dirty.has(id) && !inflight.has(id)){ delete REV[id]; delete BASE[id]; } });
    if (!seen.has("meta") && !dirty.has("meta") && !inflight.has("meta")) S.meta = null;
  }
  invalidate(); const a = document.activeElement;
  if (S.mode === "cloud" && a && a.closest("#app") && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) a.addEventListener("blur", () => setTimeout(render, 0), { once: true }); else render();   // not under someone's typing
}
async function wipeAll(){
  const ids = ["meta", "assign", "moves", ...Object.keys(S.tx).map(m => "tx-" + m)];
  const rev = { ...REV }; resetSync();
  if (BACKEND === "supabase"){   // empty every document of this plan (owner only); hourly backups keep 30 days
    if (S.plan.role !== "owner") throw new Error("solo il proprietario può eliminare i dati di un piano");
    const empty = id => id === "meta" ? {} : id === "assign" ? { months: {} } : { list: [] };
    for (const id of ids){ const r = await rpc("pw_save", { p_plan: S.plan.plan_id, p_doc: id, p_body: empty(id), p_rev: rev[id] || 0 }); if (!r.ok) throw new Error("modificato altrove"); REV[id] = r.rev; BASE[id] = empty(id); }
    return Copy.wipePlan(S.plan.plan_id);
  }
  if (BACKEND === "claude") return Promise.all(ids.map(id => col().doc(id).delete()));
}

/* ================= insights: spending calendar (cal-), subscription radar (rad-), letters (ltr-) =================
   Everything here is computed on this device from the plan already loaded; nothing extra is
   stored on the server and no data leaves the plan. */

/* ---- money that counts as spending: categorised outflows on budget accounts (and categorised
   transfers to tracking accounts, e.g. investing), never transfers between budget accounts ---- */
function spendTx(){ return cached("stx", () =>
  allLegs().filter(t => {
    const a = acct(t.account); if (!a || !a.onBudget || !t.cat || t.cat === "rta" || t.cat === "start") return false;
    if (t.xfer && acct(t.xfer)?.onBudget) return false;
    const c = cat(t.cat); return !!c && !c.ccAccount && !c.owed;
  })); }
const dayKey = d => d;                                    // dates are already YYYY-MM-DD
function addDays(d, n){ const [y, m, dd] = d.split("-").map(Number); const x = new Date(Date.UTC(y, m - 1, dd + n)); return x.toISOString().slice(0, 10); }
function daysBetween(a, b){ return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000); }
function median(a){ if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
function spendBetween(from, to){ let s = 0; for (const t of spendTx()) if (t.date >= from && t.date <= to) s += -t.amount; return s; }   // refunds net in
function spendByCatBetween(from, to){ const o = {}; for (const t of spendTx()) if (t.date >= from && t.date <= to) o[t.cat] = (o[t.cat] || 0) - t.amount; return o; }
function incomeBetween(from, to){ let s = 0; for (const t of allLegs()) if (t.cat === "rta" && !t.start && t.date >= from && t.date <= to && acct(t.account)?.onBudget) s += t.amount; return s; }

/* ---- subscription radar: payees that charge on a steady rhythm at a steady price ---- */
const START_BAL = /^(starting balance|saldo iniziale|saldo inicial)$/;   // an opening line keeps the words of the language it was made in
/* Italian joins the article to a number or a vowel: il 7 but l'8, a marzo but ad aprile. The Italian list writes it {il:0}. */
const ART = (a, v) => { v = String(v); if (a === "a") return (/^a/i.test(v) ? "ad " : "a ") + v; return /^(8\d*|11|1)(?!\d)/.test(v) ? { il: "l", al: "all", dal: "dall", del: "dell", nel: "nell" }[a] + "\u2019" + v : a + " " + v; };
const normPayee = p => (p || "").toLowerCase().replace(/\d+/g, "").replace(/[^a-zà-ÿ ]+/g, " ").replace(/\s+/g, " ").trim();
function radar(){
  engine();                                             // makes sure CACHE is current
  if (S._radar && S._radar.k === CACHE) return S._radar.v;
  const since = addDays(today(), -460), groups = {};
  for (const t of spendTx()){
    if (t.amount >= 0 || t.date < since) continue;
    // No payee (common in YNAB histories)? Fall back to the memo, then to category + amount.
    let k = normPayee(t.payee) || normPayee(t.memo);
    if (START_BAL.test(k) || /reconcil/.test(k)) continue;
    if (!k) k = "~" + t.cat + "|" + Math.round(-t.amount / 100);
    (groups[k] = groups[k] || []).push(t);
  }
  const CAD = [["week", 6, 8, 7], ["month", 26, 35, 30.44], ["quarter", 84, 98, 91.3], ["year", 350, 380, 365.25]];
  const out = [], gone = new Set();
  for (const k in groups){
    const l = groups[k].sort((a, b) => a.date.localeCompare(b.date));
    if (l.length < 3 || new Set(l.map(t => mk(t.date))).size < 3 && l.length < 6) continue;
    const gaps = []; for (let i = 1; i < l.length; i++) gaps.push(daysBetween(l[i - 1].date, l[i].date));
    const g = median(gaps), cad = CAD.find(c => g >= c[1] && g <= c[2]); if (!cad) continue;
    const steady = gaps.filter(x => x >= cad[1] * .8 && x <= cad[2] * 1.2).length / gaps.length; if (steady < .7) continue;
    const amts = l.map(t => -t.amount), ma = median(amts);
    if (amts.filter(a => Math.abs(a - ma) <= ma * .2).length / amts.length < .7) continue;
    const last = l[l.length - 1], lastAmt = -last.amount, before = median(amts.slice(0, -1));
    if (daysBetween(last.date, today()) > g * 1.6){ gone.add(k); continue; }       // stopped: no longer a subscription
    const next = cad[0] === "month" ? (() => { let d = addMonths(mk(last.date), 1) + last.date.slice(7); while (d < today()) d = addMonths(mk(d), 1) + d.slice(7); return d; })() : (() => { let d = addDays(last.date, Math.round(cad[3])); while (d < today()) d = addDays(d, Math.round(cad[3])); return d; })();
    const named = last.payee || (k[0] !== "~" ? last.memo : "");
    out.push({ key: k, name: named || `${cat(last.cat)?.name || "Addebito"} · ${money(-last.amount)}`, unnamed: !named, cat: last.cat, cadence: cad[0], amount: lastAmt, yearly: Math.round(lastAmt * 365.25 / cad[3]),
      last: last.date, next, count: l.length, rise: lastAmt > before * 1.03 && lastAmt - before >= 50 ? lastAmt - before : 0 });
  }
  out.sort((a, b) => b.yearly - a.yearly);
  S._radar = { k: CACHE, v: out, gone };
  return out;
}
function expectedOn(d){ return expectedAll(d, d); }
function expectedBetween(from, to){ return expectedAll(from, to); }

/* ---- safe to spend today: what's left in everyday categories, spread over the days left ----
   "Everyday" is found from your own history: categories you spend from on 4+ days a month. */
function everydayCats(){
  const from = addMonths(curMonth(), -3) + "-01", to = addDays(curMonth() + "-01", -1), days = {};
  for (const t of spendTx()) if (t.date >= from && t.date <= to && t.amount < 0) (days[t.cat] = days[t.cat] || new Set()).add(t.date);
  const seen = cats().filter(c => !c.ccAccount && days[c.id] && days[c.id].size / 3 >= 2.5);   // used on 2–3+ days a month
  return seen.length ? seen : cats().filter(c => c.day && !c.hidden);                           // someone new: as marked in their starting budget
}
function safeToSpend(){
  const m = curMonth(), B = budgetFor(m), ev = everydayCats();
  const left = Math.max(1, daysToPayday());                    // until the next payday (1st by default)
  const pool = ev.reduce((s, c) => s + Math.max(0, B.rows[c.id]?.available || 0), 0);
  return { perDay: ev.length ? Math.floor(pool / left) : null, pool, left, cats: ev };
}
/* categories likely to run out before the month ends, at their usual daily pace */
function atRisk(){
  const m = curMonth(), B = budgetFor(m), from = addMonths(m, -3) + "-01", to = addDays(m + "-01", -1), span = daysBetween(from, to) + 1;
  const pace = spendByCatBetween(from, to), out = [], [y, mo] = m.split("-").map(Number), end = `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`;
  for (const c of everydayCats()){
    const perDay = (pace[c.id] || 0) / span, av = B.rows[c.id]?.available || 0; if (perDay <= 0) continue;
    const lasts = Math.floor(av / perDay), runOut = addDays(today(), lasts);
    if (runOut < end) out.push({ c, av, perDay, runOut });
  }
  return out.sort((a, b) => a.runOut.localeCompare(b.runOut));
}

/* ---- calendar ---- */
function calendarView(){
  const m = S.calMonth || curMonth(), [y, mo] = m.split("-").map(Number), dim = new Date(y, mo, 0).getDate();
  const first = new Date(y, mo - 1, 1).getDay(), lead = (first + 6) % 7;      // weeks start on Monday
  const per = {}; for (const t of spendTx()) if (mk(t.date) === m) per[t.date] = (per[t.date] || 0) - t.amount;
  const vals = Object.values(per).filter(v => v > 0), top = vals.length ? Math.max(...vals.slice().sort((a, b) => a - b).slice(0, Math.max(1, Math.ceil(vals.length * .9)))) : 0;
  const level = v => !v || v <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(v / top * 5)));
  const td = today(), total = vals.reduce((s, v) => s + v, 0), daysSoFar = m === curMonth() ? Number(td.slice(8)) : m < curMonth() ? dim : 0;
  let cells = ""; for (let i = 0; i < lead; i++) cells += `<span class="cal-pad"></span>`;
  for (let d = 1; d <= dim; d++){
    const ds = `${m}-${String(d).padStart(2, "0")}`, v = per[ds] || 0, exp = ds >= td ? expectedOn(ds) : [];
    cells += `<button class="cal-d cal-l${level(v)}${ds === td ? " cal-today" : ""}${ds > td ? " cal-future" : ""}" data-act="calDay" data-v="${ds}" aria-label="${esc(dateLabel(ds))}: ${v ? "spesi " + money(v) : "nessuna spesa"}${exp.length ? ", " + exp.length + " previsti" : ""}">
      <span class="cal-n">${d}</span>${v ? `<span class="cal-v">${compact(v)}</span>` : ""}${exp.length ? `<span class="cal-exp" aria-hidden="true"></span>` : ""}</button>`;
  }
  const S2 = safeToSpend(), wk = expectedBetween(td, addDays(td, 6));
  return `<div class="panel">
    <div class="row between" style="flex-wrap:wrap;gap:10px"><div class="monthsw"><button class="btn icon" data-act="calMonth" data-v="${addMonths(m, -1)}" aria-label="Mese precedente">‹</button><span class="lbl">${esc(monthLabel(m))}</span><button class="btn icon" data-act="calMonth" data-v="${addMonths(m, 1)}" aria-label="Mese successivo">›</button></div>
      <div class="cal-sum"><span><span class="clabel">Speso</span><b>${money(total)}</b></span><span><span class="clabel">Al giorno</span><b>${daysSoFar ? money(Math.round(total / daysSoFar)) : "—"}</b></span>
      ${m === curMonth() ? `<span><span class="clabel">Da spendere oggi</span><b>${S2.perDay == null ? "—" : money(S2.perDay)}</b></span>` : ""}</div></div>
    <div class="cal-grid" role="grid"><span class="cal-h">Lun</span><span class="cal-h">Mar</span><span class="cal-h">Mer</span><span class="cal-h">Gio</span><span class="cal-h">Ven</span><span class="cal-h">Sab</span><span class="cal-h">Dom</span>${cells}</div>
    <div class="legend"><span><i class="cal-l1"></i>Meno</span><span><i class="cal-l3"></i></span><span><i class="cal-l5"></i>Più speso</span><span><i class="cal-dot"></i>Previsto</span><span class="muted">Tocca un giorno per programmare un pagamento</span></div></div>
  <div class="sect"><span class="clabel">Prossimi 7 giorni</span></div>
  <div class="list">${wk.length ? wk.map(r => `<div class="li"><span class="grow1"><span class="t">${esc(r.name)}</span><span class="s">${esc(dateLabel(r.next))} · ${esc(cat(r.cat)?.name || "")} · ${r.sched ? "programmato" : "previsto"}</span></span><b class="${r.inflow ? "up" : ""}">${r.inflow ? "+" : ""}${money(r.amount)}</b></div>`).join("") : `<div class="li muted">Niente di programmato o previsto questa settimana. <button class="btn sm" data-act="scAdd" style="margin-left:6px">+ Programma un pagamento</button></div>`}</div>
  ${m === curMonth() && S2.perDay != null ? `<p class="muted small" style="margin:10px 4px">“Da spendere oggi” divide quello che resta nelle categorie quotidiane (${S2.cats.map(c => esc(c.name)).join(", ")}) per i ${S2.left} giorni che mancano alla fine del mese.</p>` : ""}`;
}
function openDaySheet(ds){
  const l = allTx().filter(t => t.date === ds).sort((a, b) => (b.ts || 0) - (a.ts || 0)), exp = ds >= today() ? expectedOn(ds) : [];
  openSheet(`<h2>${esc(dateLabel(ds))}</h2>
    ${exp.length ? `<h3>Previsto</h3><div class="list">${exp.map(r => `<div class="li"${r.sched ? ` data-act="scEdit" data-id="${r.sched}" role="button"` : ""}><span class="grow1"><span class="t">${esc(r.name)}</span><span class="s">${r.sched ? "programmato" : "trovato nel tuo storico"}</span></span><b class="${r.inflow ? "up" : ""}">${r.inflow ? "+" : ""}${money(r.amount)}</b></div>`).join("")}</div>` : ""}
    ${l.length ? `<h3 style="margin-top:12px">Transazioni</h3><div class="list">${l.map(t => txRow(t, null, true)).join("")}</div>` : (exp.length ? "" : `<p class="muted">Niente in questo giorno.</p>`)}
    <div class="actions">${ds >= today() ? `<button class="btn" data-act="scAdd" data-v="${ds}">+ Programma un pagamento in questo giorno</button>` : ""}<button class="btn" data-act="cancel">Chiudi</button></div>`);
}

/* ---- subscriptions view ---- */
function subsView(){
  const hide = new Set((S.meta && S.meta.radarHide) || []), schedNames = new Set(scList().map(s => normPayee(s.name)));
  const R = radar().filter(r => !hide.has(r.key) && !schedNames.has(normPayee(r.name))), SC = scList();
  const scYear = SC.filter(s => s.amount < 0 && s.freq !== "once").reduce((t, s) => t + Math.abs(s.amount) * (s.freq === "week" ? 52 : 12 / (SC_FREQ[s.freq][1] || 12)), 0);
  const yearly = R.reduce((s, r) => s + r.yearly, 0) + Math.round(scYear), monthly = Math.round(yearly / 12), rises = R.filter(r => r.rise);
  const CADL = { week: say("settimanale"), month: say("mensile"), quarter: "ogni 3 mesi", year: say("annuale") };
  return `<div class="panel"><span class="clabel">Spese ricorrenti trovate</span><div class="big">${money(yearly)} <span class="muted" style="font-size:15px;font-weight:600">all’anno</span></div>
    <div class="muted small" style="margin-top:4px">${SC.length} programmati da te · ${R.length} trovati nelle tue transazioni · circa ${money(monthly)} al mese</div>
    ${rises.length ? `<div class="banner" style="margin:12px 0 0;background:var(--amberBg);border-color:transparent"><b>${rises.length === 1 ? `${rises.length} aumento di prezzo` : `${rises.length} aumenti di prezzo`}:</b> ${rises.map(r => `${esc(r.name)} +${money(r.rise)}`).join(" · ")}</div>` : ""}</div>
  <div class="sect"><span class="clabel">Programmati da te</span><button class="btn sm primary" data-act="scAdd">+ Programma un pagamento</button></div>
  <div class="list">${SC.length ? SC.slice().sort((a, b) => (scOccurrences(a, today(), "9999-12-31")[0] || "9").localeCompare(scOccurrences(b, today(), "9999-12-31")[0] || "9")).map(s => { const nx = scOccurrences(s, today(), "9999-12-31")[0];
      return `<button class="li" data-act="scEdit" data-id="${s.id}"><span class="grow1"><span class="t">${esc(s.name)}${s.auto ? ` <span class="sc-auto">auto</span>` : s.ask ? ` <span class="sc-auto">chiede prima</span>` : ""}</span><span class="s">${esc(SC_FREQ[s.freq][0])} · ${nx ? "prossimo " + esc(dateLabel(nx)) : "nessun’altra data"}${s.cat && cat(s.cat) ? " · " + esc(cat(s.cat).name) : ""}</span></span><b class="${s.amount > 0 ? "up" : ""}">${s.amount > 0 ? "+" : ""}${money(Math.abs(s.amount))}</b></button>`; }).join("")
    : `<div class="li muted">Aggiungi affitto, bollette, abbonamenti o stipendio con il giorno in cui arrivano. Compaiono nel calendario e quel giorno possono essere registrati da soli.</div>`}</div>
  ${rnView()}
  <div class="sect"><span class="clabel">Trovati nelle tue transazioni</span></div>
  <div class="list">${R.length ? R.map(r => `<div class="li"><span class="grow1"><span class="t">${esc(r.name)}${r.rise ? ` <span class="rad-up">▲ ${money(r.rise)}</span>` : ""}</span>
      <span class="s">${esc(CADL[r.cadence])} · prox ${esc(dateLabel(r.next))} · ${esc(cat(r.cat)?.name || "")} · ${money(r.yearly)}/anno</span></span>
      <span class="rad-acts"><b>${money(r.amount)}</b><span class="row" style="gap:6px"><button class="btn sm" data-act="scFromRadar" data-id="${esc(r.key)}">Programma</button><button class="btn sm ghost" data-act="radarHide" data-id="${esc(r.key)}" aria-label="Non è un abbonamento">Nascondi</button></span></span></div>`).join("")
    : `<div class="li muted">Ancora niente di regolare. Qui compare chi ti addebita almeno tre volte a ritmo costante.</div>`}</div>
  <p class="muted small" style="margin:10px 4px">Trovati nelle tue transazioni: stesso beneficiario, ritmo regolare, prezzo stabile. Una spesa che si ferma per un po’ esce dall’elenco.${R.some(r => r.unnamed) ? " Alcune spese non hanno un beneficiario, quindi prendono il nome dalla categoria e dall’importo; se lo aggiungi quando le registri, avranno il nome giusto." : ""}</p>`;
}

/* ---- letters: weekly, monthly, quarterly reviews written from your numbers ---- */
const LTR_KEY = "phoenix.wealth.letters", LTR_READ = "phoenix.wealth.lettersRead";
function letterPrefs(){ try { return Object.assign({ weekly: true, monthly: true, quarterly: false }, JSON.parse(localStorage.getItem(LTR_KEY) || "{}")); } catch(_) { return { weekly: true, monthly: true, quarterly: false }; } }
function setLetterPrefs(p){ try { localStorage.setItem(LTR_KEY, JSON.stringify(p)); } catch(_) {} }
function letterRead(){ try { return JSON.parse(localStorage.getItem(LTR_READ) || "{}"); } catch(_) { return {}; } }
function markLetterRead(id){ const r = letterRead(); r[(S.plan?.plan_id || "local") + "|" + id] = 1; try { localStorage.setItem(LTR_READ, JSON.stringify(r)); } catch(_) {} }
function isLetterRead(id){ return !!letterRead()[(S.plan?.plan_id || "local") + "|" + id]; }
/* the period each letter covers: the last one that has fully ended */
function letterPeriod(kind, back = 0){
  const td = today();
  if (kind === "weekly"){ const dow = (new Date(td + "T12:00:00").getDay() + 6) % 7, end = addDays(td, -dow - 1 - 7 * back); return { id: "w" + end, from: addDays(end, -6), to: end, label: `${dateLabel(addDays(end, -6))} – ${dateLabel(end)}` }; }
  if (kind === "monthly"){ const m = addMonths(curMonth(), -1 - back), [y, mo] = m.split("-").map(Number); return { id: "m" + m, m, from: m + "-01", to: `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`, label: monthLabel(m) }; }
  const [y, mo] = curMonth().split("-").map(Number), q0 = Math.floor((mo - 1) / 3) * 3 + 1;
  const qs = addMonths(`${y}-${String(q0).padStart(2, "0")}`, -3 * (back + 1)), qe = addMonths(qs, 2), [ey, em] = qe.split("-").map(Number);
  return { id: "q" + qs, from: qs + "-01", to: `${qe}-${String(new Date(ey, em, 0).getDate()).padStart(2, "0")}`, label: `Q${Math.floor((Number(qs.slice(5)) - 1) / 3) + 1} ${qs.slice(0, 4)}`, months: [qs, addMonths(qs, 1), qe] };
}
function prevPeriods(kind, P, n){ const out = []; for (let i = 1; i <= n; i++){ const span = daysBetween(P.from, P.to) + 1;
  if (kind === "weekly") out.push({ from: addDays(P.from, -7 * i), to: addDays(P.to, -7 * i) });
  else { const k = kind === "monthly" ? 1 : 3, s = addMonths(mk(P.from), -k * i), e = addMonths(s, k - 1), [y, m] = e.split("-").map(Number); out.push({ from: s + "-01", to: `${e}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}` }); } }
  return out; }
/* a week, a month and a quarter in whole phrases: other languages change the words around them */
const PW = {
  weekly: { quiet: "Una settimana tranquilla", now: "questa settimana", This: "Questa settimana", usual: "una settimana normale", your: "La tua settimana.", normal: "Una settimana normale.", dear: "Una settimana cara.", more: "Una settimana più pesante.", less: "Una settimana più leggera.", least: "Una settimana molto leggera.", bye: "Ci vediamo la settimana prossima." },
  monthly: { quiet: "Un mese tranquillo", now: "questo mese", This: "Questo mese", usual: "un mese normale", your: "Il tuo mese.", normal: "Un mese normale.", dear: "Un mese caro.", more: "Un mese più pesante.", less: "Un mese più leggero.", least: "Un mese molto leggero.", bye: "Ci vediamo il mese prossimo." },
  quarterly: { quiet: "Un trimestre tranquillo", now: "questo trimestre", This: "Questo trimestre", usual: "un trimestre normale", your: "Il tuo trimestre.", normal: "Un trimestre normale.", dear: "Un trimestre caro.", more: "Un trimestre più pesante.", less: "Un trimestre più leggero.", least: "Un trimestre molto leggero.", bye: "Ci vediamo il trimestre prossimo." } };
function buildLetter(kind, back = 0){
  const P = letterPeriod(kind, back), income = incomeBetween(P.from, P.to);
  // A week is judged on everyday spending only: rent or a yearly bill landing in one week says nothing about how the week went.
  const ev = kind === "weekly" ? new Set(everydayCats().map(c => c.id)) : null;
  const only = o => { if (!ev) return o; const r = {}; for (const k in o) if (ev.has(k)) r[k] = o[k]; return r; };
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const firstDay = spendTx().reduce((m, t) => t.date < m ? t.date : m, "9999");
  const prevP = prevPeriods(kind, P, kind === "weekly" ? 6 : 4).filter(p => p.from >= firstDay);   // only periods you were tracking
  const byCat = only(spendByCatBetween(P.from, P.to)), spent = sum(byCat);
  const prevObjs = prevP.map(p => only(spendByCatBetween(p.from, p.to))), usual = Math.round(median(prevObjs.map(sum)));
  const prevCat = {}; prevObjs.forEach(o => { for (const k in o) prevCat[k] = (prevCat[k] || 0) + o[k] / prevObjs.length; });
  // a month or a quarter is compared without its one-offs: a new fridge says nothing about how the month went
  const lone = kind === "weekly" ? [] : oncesIn(P.from, P.to), once = lone.reduce((s, t) => s - t.amount, 0), base = spent - once, bases = kind === "weekly" ? [] : prevP.map(p => usualBy(p.from, p.to)), baseUsual = Math.round(median(bases.map(sumV)));
  const mine = kind === "weekly" ? byCat : {}; if (kind !== "weekly"){ const u = usualBy(P.from, P.to); for (const k in u) mine[k] = u[k].v; for (const k in prevCat) delete prevCat[k]; bases.forEach(o => { for (const k in o) prevCat[k] = (prevCat[k] || 0) + o[k].v / bases.length; }); }
  const moves = Object.keys(mine).map(k => ({ c: cat(k), now: mine[k], usual: prevCat[k] || 0 })).filter(x => x.c).map(x => ({ ...x, d: x.now - x.usual })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const big = once >= Math.max(5000, spent * .1) && baseUsual > 0, diff = big ? base - baseUsual : spent - usual, pct = (big ? baseUsual : usual) ? Math.round(diff / (big ? baseUsual : usual) * 100) : null;
  const W = PW[kind];
  const what = kind === "weekly" ? " per le cose di tutti i giorni" : "";
  const head = !spent && !income ? `${W.quiet}: dal tuo budget non è uscito niente.`
    : !prevObjs.length || !usual ? `Hai speso ${money(spent)}${what} ${W.now}.`
    : big ? `Hai speso ${money(spent)}, di cui ${money(once)} una tantum. ${Math.abs(pct) <= 8 ? `Senza, è stato come ${W.usual}.` : diff > 0 ? `Senza, sono comunque ${money(diff)} in più di ${W.usual}.` : `Senza, sono ${money(-diff)} in meno di ${W.usual}.`}`
    : Math.abs(pct) <= 8 ? `Hai speso ${money(spent)}${what}: in linea con ${W.usual}.`
    : diff > 0 ? `Hai speso ${money(spent)}${what}, ${money(diff)} in più rispetto a ${W.usual}.`
    : `Hai speso ${money(spent)}${what}, ${money(-diff)} in meno rispetto a ${W.usual}.`;
  const para = [];
  const top = moves.filter(x => Math.abs(x.d) >= (kind === "weekly" ? 1500 : 3000)).slice(0, 3);
  if (top.length && prevObjs.length) para.push("Cosa è cambiato: " + top.map(x => `${esc(x.c.name)} ${x.d > 0 ? `in aumento` : `in calo`} di ${money(Math.abs(x.d))} (${money(x.now)} contro ${money(Math.round(x.usual))} di solito)`).join("; ") + ".");
  if (kind === "weekly"){
    const s = safeToSpend(), r = atRisk(), up = expectedBetween(today(), addDays(today(), 6));
    if (s.perDay != null) para.push(`Fino ${!payEnds() ? "alla fine di " + esc(monthLabel(curMonth())) : "allo stipendio"} puoi spendere circa <b>${money(s.perDay)} al giorno</b> dalle categorie quotidiane e restare nel piano (${s.left === 1 ? `manca` : `mancano`} ${s.left} ${s.left === 1 ? `giorno` : `giorni`}).`);
    if (r.length) para.push("Occhio: " + r.slice(0, 3).map(x => `${esc(x.c.name)} ha ancora ${money(Math.max(0, x.av))} e al ritmo di sempre finisce verso ${ART("il", esc(dateLabel(x.runOut)))}`).join("; ") + ". Se sposti ora dei soldi da un’altra categoria eviti una settimana corta più avanti.");
    else para.push("Nessuna categoria quotidiana rischia di finire prima della fine del mese.");
    const upOut = up.filter(x => !x.inflow);
    if (upOut.length) para.push(`In arrivo nei prossimi 7 giorni: ${upOut.map(x => `${esc(x.name)} ${money(x.amount)} (${esc(dateLabel(x.next))})`).join(", ")}. In tutto ${money(upOut.reduce((s2, x) => s2 + x.amount, 0))}.`);
  } else {
    if (income || spent){ const saved = income - spent; para.push(`Entrate ${money(income)}, uscite ${money(spent)}: ${saved >= 0 ? `hai messo da parte` : `hai usato`} <b>${money(Math.abs(saved))}</b>${income ? ` (${ART("il", Math.round(Math.abs(saved) / income * 100))}% delle entrate)` : ""}.`); }
    const R = radar(), rises = R.filter(x => x.rise);
    if (R.length) para.push(`Le spese ricorrenti sono circa ${money(Math.round(R.reduce((s2, x) => s2 + x.yearly, 0) / 12))} al mese${rises.length ? `; ${rises.map(x => `${esc(x.name)} costa ${money(x.rise)} in più`).join(", ")}` : ""}.`);
    if (kind === "monthly" && P.m){ const B = budgetFor(P.m), over = B.overspent; if (over.length) para.push(`Oltre il budget a fine mese: ${over.map(c => `${esc(c.name)} ${money(-B.rows[c.id].available)}`).join(", ")}.`); }
    if (kind === "quarterly" && P.from >= firstDay){ const nw0 = netWorthAt(addMonths(mk(P.from), -1)), nw1 = netWorthAt(mk(P.to)); para.push(`Il patrimonio netto è passato da ${money(nw0)} a ${money(nw1)} (${nw1 >= nw0 ? "+" : "−"}${money(Math.abs(nw1 - nw0))}). Mese per mese hai speso ${P.months.map(m => money(spendBetween(m + "-01", m + "-31"))).join(", ")}.`); }
  }
  return { kind, id: P.id, label: P.label, head, para, spent, usual, pct, moves, income, P, once: big ? once : 0, lone, base, baseUsual, back };
}
function activeLetters(){
  if (!accts().length) return [];
  const p = letterPrefs(); return ["weekly", "monthly", "quarterly"].filter(k => p[k]).map(k => buildLetter(k)).filter(L => L.P.to >= spendTx().reduce((m, t) => t.date < m ? t.date : m, "9999"));   // nothing to say about a time before you started
}
function letterCard(){
  const unread = activeLetters().filter(L => !isLetterRead(L.id)).sort((a, b) => b.P.to.localeCompare(a.P.to) || b.P.from.localeCompare(a.P.from)).slice(0, 1); if (!unread.length) return "";   // one at a time
  const KL = { weekly: "La tua settimana", monthly: "Il tuo mese", quarterly: "Il tuo trimestre" };
  return unread.map(L => `<button class="ltr-card" data-act="stOpen" data-v="${L.kind}">
    <span class="ov-l">${KL[L.kind]}, ${esc(L.label)}</span><span class="ltr-head">${esc(L.head)}</span>${(x => x ? `<span class="ltr-step">${x.i} ${esc(x.t)}</span>` : "")(letterSteps(L.kind, L.P)[0])}<span class="ltr-more" aria-hidden="true">Guarda ›</span></button>`).join("");
}
function openLetter(kind, back = 0){
  const L = buildLetter(kind, back); LR = { kind, back };
  openSheet(letterReport(kind, back) + `<div class="actions"><button class="btn primary" data-act="letterDone" data-v="${L.id}">Ho capito</button></div>`, null, { wide: true });
}
function lettersView(){
  const p = letterPrefs(), kinds = ["weekly", "monthly", "quarterly"].filter(k => p[k]);
  if (!kinds.length) return `<div class="panel"><p style="margin:0">Le lettere sono spente. Attiva quelle settimanali, mensili o trimestrali nelle Impostazioni.</p></div>`;
  const KL = { weekly: "Settimana", monthly: "Mese", quarterly: "Trimestre" }, N = { weekly: 6, monthly: 6, quarterly: 4 };
  return kinds.map(k => `<div class="sect"><span class="clabel">${KL[k]}</span></div><div class="list">${Array.from({ length: N[k] }, (_, i) => buildLetter(k, i)).map((L, i) =>
    `<button class="li" data-act="${i ? "openLetterBack" : "stOpen"}" data-v="${k}" data-id="${i}"><span class="grow1"><span class="t">${esc(L.label)}</span><span class="s">${esc(L.head)}</span></span><span class="muted">›</span></button>`).join("")}</div>`).join("");
}

/* ================= v2.3: faster recording, planning, shared plans, privacy, look =================
   Prefixes: qa- quick add · aff- afford check · sw- sweep · fd- feed · sp- split · lk- lock ·
   hd- hide amounts · nt- notifications · ic- line icons · mc- month close. */

/* ---------- 3. payee memory: the category you usually pick for a payee ---------- */
function payeeMemory(){
  engine();
  if (S._pmem && S._pmem.k === CACHE) return S._pmem.v;
  const by = {};
  for (const t of allTx()){
    if (!t.cat || t.cat === "start" || t.xfer) continue;
    const k = normPayee(t.payee); if (!k || START_BAL.test(k)) continue;
    const o = by[k] = by[k] || { n: 0, c: {}, last: t };
    o.n++; o.c[t.cat] = (o.c[t.cat] || 0) + 1; if ((t.date || "") >= (o.last.date || "")) o.last = t;
  }
  const v = {};
  for (const k in by){ const o = by[k], [best, n] = Object.entries(o.c).sort((a, b) => b[1] - a[1])[0];
    if (n >= 2 && n / o.n >= .6 && (best === "rta" || cat(best))) v[k] = { cat: best, name: o.last.payee, n: o.n }; }
  S._pmem = { k: CACHE, v };
  return v;
}
function learnedCat(payee){ const m = payeeMemory()[normPayee(payee)]; return m ? m.cat : null; }

/* ---------- 1. quick add: number pad first, learned suggestions ---------- */
const V26 = {};                                                        // what a tap does, by name: every later block adds its own
let QA = null;
function recentCombos(){
  const since = addDays(today(), -120), cnt = {};
  for (const t of allTx()){
    if (t.date < since || t.xfer || !t.cat || t.cat === "rta" || t.cat === "start" || t.amount >= 0 || !cat(t.cat) || cat(t.cat).ccAccount) continue;
    const k = [normPayee(t.payee), t.cat, -t.amount].join("|");
    const o = cnt[k] = cnt[k] || { payee: t.payee || "", cat: t.cat, amount: -t.amount, account: t.account, n: 0 }; o.n++;
  }
  return Object.values(cnt).filter(o => o.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6);
}
function recentCats(){
  const since = addDays(today(), -90), n = {};
  for (const t of allTx()) if (t.date >= since && t.cat && cat(t.cat) && !cat(t.cat).ccAccount && t.amount < 0) n[t.cat] = (n[t.cat] || 0) + 1;
  const top = Object.entries(n).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  for (const c of cats()) if (top.length < 8 && !c.ccAccount && !c.hidden && !top.includes(c.id)) top.push(c.id);
  return top.slice(0, 8);
}
function lastAccount(){ let a = null; try { a = localStorage.getItem("phoenix.wealth.lastAcc"); } catch(_) {} return acct(a) && !acct(a).closed ? a : (accts().find(x => x.onBudget && !x.closed) || accts()[0] || {}).id; }
/* What a category still has in the month of that day. `ex` is the entry being changed: what it took is given back first. */
function leftIn(id, date, ex){
  const c = cat(id); if (!c || c.ccAccount || c.owed) return null;
  const m = mk(date || today()), rows = LEFTS[m] = LEFTS[m] || budgetFor(m).rows; let v = rows[id] ? rows[id].available : null; if (v == null) return null;
  if (ex && mk(ex.date) === m) v -= isSplit(ex) ? ex.parts.filter(p => p.cat === id).reduce((s, p) => s + p.amount, 0) : ex.cat === id ? ex.amount : 0;
  return v;
}
const leftCls = v => v < 0 ? "neg" : v === 0 ? "zero" : "pos";
/* "€200.00 left in Food, €176.00 after this" */
function leftLine(id, cents, date, ex){
  const v = leftIn(id, date, ex); if (v == null) return ""; const n = `<b>${esc(cat(id).name)}</b>`, far = mk(date || today()) !== curMonth() ? ` (${esc(monthLabel(mk(date)))})` : "";
  if (!cents) return v < 0 ? `<span class="down">${n} ha già sforato di ${money(-v)}</span>${far}` : `${money(v)} ancora in ${n}${far}`;
  return v >= cents ? `${n}${far}: ora ${money(v)}, dopo questa <b class="up">${money(v - cents)}</b>` : `<span class="down">${n}${far} ha ${money(Math.max(0, v))}. Sono <b>${money(cents - Math.max(0, v))}</b> di troppo.</span>`;
}
/* The same payment, already put in by its schedule a few days ago: so nobody adds their rent twice. */
function twinOf(amount, payee, date, ex){
  if (!amount) return null; const n = normPayee(payee || "");
  return allTx().find(t => t.sched && t.id !== ex && Math.abs(daysBetween(t.date, date)) <= 6 && (t.amount === amount || (n && normPayee(t.payee) === n && Math.abs(t.amount - amount) <= Math.abs(amount) * .25))) || null;
}
const twinHtml = t => `<div class="banner qa-tw"><span><b>${esc(t.payee)} c’è già.</b> Il tuo pagamento programmato ha aggiunto ${money(Math.abs(t.amount))} il ${esc(dShort(t.date))}.</span></div>`;
const QV = () => (window.PX_TRY && PX_TRY.qa) || 2;                    // which of the three pages
function openQuickAdd(){
  QA = { digits: "", kind: "out", payee: "", cat: null, account: lastAccount(), date: today(), paidBy: null, step: 1, rc: recentCats(), cb: recentCombos() };
  const V = QV(), open = accts().filter(a => !a.closed);
  const kind = `<div class="seg qa-kind" role="group" aria-label="Soldi in uscita o in entrata"><button data-act="qaKind" data-v="out" aria-pressed="true">Speso</button><button data-act="qaKind" data-v="in" aria-pressed="false">Ricevuto</button></div>`, more = `<button class="btn ghost sm" data-act="qaMore">Altre opzioni</button>`;
  const amt = `<div class="qa-amt" id="qa-amt" aria-live="polite">${money(0)}</div>`, pad = padHtml("qaKey"), left = `<div class="qa-left" id="qa-left" aria-live="polite"></div>`, save = `<button class="btn primary qa-save" id="qa-go" data-act="qaSave">Salva</button>`;
  const payee = `<input id="qa-payee" class="qa-payee" placeholder="Dove? (beneficiario)" aria-label="Dove? (beneficiario)" autocomplete="off" list="qa-payees"><datalist id="qa-payees">${Object.values(payeeMemory()).sort((a, b) => b.n - a.n).slice(0, 80).map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>`;
  const row = `<div class="qa-row"><select id="qa-acc" aria-label="Conto">${open.map(a => `<option value="${a.id}" ${a.id === QA.account ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
      <input id="qa-date" type="date" value="${QA.date}" aria-label="Data">${splitOn() ? `<select id="qa-paid" aria-label="Pagato da">${S.members.map(m => `<option value="${esc(m.user_id)}" ${m.user_id === myUid() ? "selected" : ""}>Pagato da ${esc(m.name)}</option>`).join("")}</select>` : ""}</div>`;
  const combos = `<div class="qa-combos" id="qa-combos"></div>`, top = `<div class="qa-top">${kind}${more}</div>`;
  openSheet(V === 1 ? `<div class="qa qa1">${top}${amt}${left}${combos}${payee}<div class="qa-cats" id="qa-cats"></div>${row}${pad}${save}</div>`
    : V === 2 ? `<div class="qa qa2">${top}${amt}${payee}<div class="qt-g" id="qa-tiles"></div><div class="qa-mid">${left}${combos}</div>${row}${pad}${save}</div>`
    : `<div class="qa qa3" data-step="1"><div class="q3-1">${top}${amt}${combos}${pad}<button class="btn primary qa-save" data-act="qaNext">Avanti: da quale categoria?</button></div>
      <div class="q3-2"><div class="qa-top"><button class="btn ghost sm" data-act="qaBack">‹ Importo</button><b class="q3-a" id="qa-amt2"></b></div>${payee}${row}${left}<div id="qa-list"></div><button class="btn primary qa-save" id="qa-go" data-act="qaSave">Salva</button></div></div>`, el => {
    el.querySelector("#qa-payee").addEventListener("input", e => { QA.payee = e.target.value; const c = learnedCat(QA.payee); if (c && !QA.catTouched){ QA.cat = c === "rta" ? null : c; if (c === "rta") QA.kind = "in"; } qaPaint(); });
    el.querySelector("#qa-acc").addEventListener("change", e => { QA.account = e.target.value; qaPaint(); });
    el.querySelector("#qa-date").addEventListener("change", e => { QA.date = e.target.value || today(); qaPaint(); });
    qaPaint();
  });
}
function qaCents(){ return padCents(QA.digits); }
const qaNeeds = () => QA.kind === "out" && !!acct(QA.account)?.onBudget;
function qaPaint(){
  const el = $("#qa-amt"); if (!el) return; const cents = qaCents(), txt = (QA.kind === "out" ? "−" : "+") + money(cents).replace("-", ""), need = qaNeeds(), rc = QA.rc;
  el.textContent = txt; el.classList.toggle("qa-in", QA.kind === "in"); const a2 = $("#qa-amt2"); if (a2){ a2.textContent = txt; a2.classList.toggle("up", QA.kind === "in"); }
  document.querySelectorAll('[data-act="qaKind"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.v === QA.kind));
  const note = QA.kind === "in" ? `<span class="qa-note">Si aggiunge ai soldi da pianificare</span>` : !need ? `<span class="qa-note">Questo conto non fa parte del tuo budget, quindi non serve una categoria</span>` : "";
  const left = id => { const v = leftIn(id, QA.date); return v == null ? "" : `<small class="${leftCls(v)}">${money(v)}</small>`; };
  const all = `<select class="qa-chip qa-all" data-qa="all" aria-label="Tutte le categorie">${catOptions(rc.includes(QA.cat) ? "" : (QA.cat || ""), false, QA.date).replace("Scegli una categoria", "Tutte le categorie…")}</select>`;
  const cs = $("#qa-cats"); if (cs) cs.innerHTML = note || rc.map(id => { const c = cat(id); return c ? `<button class="qa-chip qa-c2${QA.cat === id ? " on" : ""}" data-act="qaCat" data-v="${id}">${emo(c, true)}<span>${esc(c.name)}${left(id)}</span></button>` : ""; }).join("") + all;
  const ts = $("#qa-tiles"); if (ts){ const l = rc.slice(0, 5); if (QA.cat && !l.includes(QA.cat) && cat(QA.cat)) l[4] = QA.cat;
    ts.innerHTML = note || l.map(id => { const c = cat(id), v = leftIn(id, QA.date), r = (LEFTS[mk(QA.date)] || {})[id], had = r ? r.available - Math.min(0, r.activity) : 0; return `<button class="qt${QA.cat === id ? " on" : ""}" data-act="qaCat" data-v="${id}" aria-pressed="${QA.cat === id}"><span class="qt-n">${emo(c, true)}<b class="${leftCls(v)}">${moneyR(v)}</b></span><span class="qt-c">${esc(c.name)}</span><i class="bar" aria-hidden="true"><i style="width:${had > 0 ? Math.max(0, Math.min(100, v / had * 100)).toFixed(0) : 0}%"></i></i></button>`; }).join("") + `<label class="qt qt-all"><span class="qt-n"><b>${cats().filter(c => !c.hidden && !c.ccAccount).length} ›</b></span><span class="qt-c">Tutte le categorie</span><select data-qa="all" aria-label="Tutte le categorie">${catOptions(QA.cat || "", false, QA.date)}</select></label>`; }
  const ls = $("#qa-list"); if (ls && QA.step === 2){ const li = id => { const c = cat(id), v = leftIn(id, QA.date); return v == null ? "" : `<button class="q3-r" data-act="qaPick" data-v="${id}">${emo(c, true)}<span class="grow1">${esc(c.name)}</span><span class="q3-v"><b class="${leftCls(v)}">${money(v)}</b><small>${v >= cents ? `dopo ${money(v - cents)}` : `${money(cents - Math.max(0, v))} di troppo`}</small></span></button>`; };
    const first = [...new Set([QA.cat, ...rc.slice(0, 5)])].filter(x => x && cat(x)); ls.innerHTML = note || `<h3>Le usi di più</h3>${first.map(li).join("")}${groups().filter(g => g.sys !== "cc").map(g => { const x = cats().filter(c => c.group === g.id && !c.hidden && !first.includes(c.id)).map(c => li(c.id)).join(""); return x ? `<h3>${esc(g.name)}</h3>${x}` : ""; }).join("")}`; }
  const cb = QA.cb, cw = $("#qa-combos"); if (cw) cw.innerHTML = QA.kind === "out" && cb.length && !(QV() === 2 && (cents || QA.cat)) ? cb.map((o, i) => `<button class="qa-combo" data-act="qaCombo" data-v="${i}">${esc(o.payee || cat(o.cat)?.name || "")} · ${money(o.amount)}</button>`).join("") : "";
  const tw = twinOf(QA.kind === "out" ? -cents : cents, QA.payee, QA.date), L = $("#qa-left"), go2 = $("#qa-go");
  if (L) L.innerHTML = tw ? twinHtml(tw) : need && V3off() ? QA.cat ? leftLine(QA.cat, cents, QA.date) : cents || QV() === 1 || !cb.length ? "Tocca la categoria da cui escono" : "" : ""; if (go2){ go2.textContent = tw ? "Aggiungi di nuovo" : "Salva"; go2.hidden = QV() === 3 && !note; }
}
const V3off = () => QV() !== 3;
V26.qaNext = () => { if (!qaCents()) return toast("Scrivi l’importo"); QA.step = 2; $(".qa3").dataset.step = "2"; $(".sheet").scrollTop = 0; qaPaint(); };
V26.qaBack = () => { QA.step = 1; $(".qa3").dataset.step = "1"; $(".sheet").scrollTop = 0; qaPaint(); };
V26.qaPick = (id, v) => { QA.cat = v; QA.catTouched = true; qaSave(); };
function qaSave(){
  const amt = qaCents(); if (!amt){ toast("Scrivi l’importo"); return; }
  if (!QA.account){ toast("Aggiungi prima un conto"); return; }
  const a = acct(QA.account);
  if (QA.kind === "out" && a.onBudget && !QA.cat){ toast("Scegli una categoria"); return; }
  const payee = ($("#qa-payee")?.value || "").trim(), paid = $("#qa-paid")?.value, v = qaNeeds() ? leftIn(QA.cat, QA.date) : null;
  const t = { id: newId(), ts: Date.now(), date: QA.date || today(), account: QA.account, amount: QA.kind === "out" ? -amt : amt, payee, cat: a.onBudget ? (QA.kind === "in" ? "rta" : QA.cat) : null, cleared: false };
  if (paid) t.paidBy = paid;
  try { localStorage.setItem("phoenix.wealth.lastAcc", QA.account); } catch(_) {}
  putTx(t); closeSheet(); render(); const n = t.cat && cat(t.cat) ? cat(t.cat).name : "";
  toast(QA.kind === "in" ? `Ricevuti ${money(amt)}` : v == null ? `Spesi ${money(amt)}` : v >= amt ? `Spesi ${money(amt)}. A ${n} restano ${money(v - amt)}` : `Spesi ${money(amt)}. ${n} ha sforato di ${money(amt - v)}`);
}

/* ---------- 4. can I afford it? ---------- */
function openAfford(){
  openSheet(`<h2>Me lo posso permettere?</h2>
    <div class="f2"><label class="f">Importo<input id="af-amt" inputmode="decimal" placeholder="400,00"></label>
    <label class="f">Da<select id="af-cat"><option value="">I miei soldi di tutti i giorni</option>${catOptions("", false).replace(/<option value="">[^<]*<\/option>/, "")}</select></label></div>
    <div id="af-out" class="aff-out"><p class="muted small">Scrivi un importo per vedere cosa cambia nel tuo mese e nei tuoi obiettivi.</p></div>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`, el => {
    const go2 = () => affordPaint(); el.querySelector("#af-amt").addEventListener("input", go2); el.querySelector("#af-cat").addEventListener("change", go2);
  });
}
function goalCats(){ return cats().filter(c => c.target && (c.target.type === "balance" || c.target.type === "bydate")); }
function affordPaint(){
  const amt = Math.abs(parseAmount($("#af-amt").value || "0")), cid = $("#af-cat").value, out = $("#af-out"); if (!out) return;
  if (!amt){ out.innerHTML = `<p class="muted small">Scrivi un importo per vedere cosa cambia nel tuo mese e nei tuoi obiettivi.</p>`; return; }
  const m = curMonth(), B = budgetFor(m), s = safeToSpend(), lines = [];
  let short = 0;
  if (cid){
    const av = B.rows[cid]?.available || 0; short = Math.max(0, amt - av);
    lines.push(short ? `<div class="aff-bad"><b>${esc(cat(cid).name)}</b> ha ${money(Math.max(0, av))}. <b>Mancherebbero ${money(short)}</b>.</div>` : `<div class="aff-ok"><b>Sì.</b> ${esc(cat(cid).name)} ha ${money(av)}; resterebbero ${money(av - amt)}.</div>`);
  } else if (s.perDay != null){
    const after = Math.floor((s.pool - amt) / s.left);
    short = Math.max(0, amt - s.pool);
    lines.push(after >= 0 ? `<div class="${after < s.perDay * .5 ? "aff-warn" : "aff-ok"}">Quello che puoi spendere passa da <b>${money(s.perDay)}</b> a <b>${money(after)} al giorno</b> per i ${s.left} giorni che restano.</div>`
      : `<div class="aff-bad">Per le spese quotidiane restano ${money(s.pool)}. <b>Mancherebbero ${money(short)}</b>.</div>`);
  } else lines.push(`<div class="aff-warn">Scegli la categoria da cui prenderli.</div>`);
  if (short){
    const ev = new Set(everydayCats().map(c => c.id));
    const from = cats().filter(c => !c.ccAccount && c.id !== cid && !ev.has(c.id) && (B.rows[c.id]?.available || 0) > 0 && !(c.target && (c.target.type === "monthly" || c.target.type === "setaside")))
      .sort((a, b) => B.rows[b.id].available - B.rows[a.id].available).slice(0, 3);
    if (from.length) lines.push(`<div class="sect" style="padding:6px 0 4px"><span class="clabel">Coprilo con</span></div>` + from.map(c => `<div class="li"><span class="grow1"><span class="t">${esc(c.name)}</span><span class="s">${money(B.rows[c.id].available)} disponibili${goalDelay(c, Math.min(short, B.rows[c.id].available))}</span></span>${cid && B.rows[c.id].available >= short ? `<button class="btn sm" data-act="affMove" data-v="${c.id}" data-id="${cid}|${short}">Sposta ${money(short)}</button>` : ""}</div>`).join(""));
    else lines.push(`<p class="muted small">Questo mese nessuna categoria ha soldi in più per coprirlo.</p>`);
  }
  const hit = goalCats().filter(c => cid === c.id);
  if (hit.length) lines.push(`<p class="muted small">${esc(hit[0].name)} è un obiettivo${goalDelay(hit[0], amt)}.</p>`);
  out.innerHTML = lines.join("");
}
function goalDelay(c, amt){ const e = goalEta(c); if (!e || !e.perMonth) return ""; const months = Math.ceil(amt / e.perMonth); return months ? ` · se li prendi, questo obiettivo slitta di circa ${months} ${months === 1 ? `mese` : `mesi`}` : ""; }

/* ---------- 5. payday month ---------- */
function payday(){ const p = Number(S.meta?.settings?.payday || 1); return p >= 1 && p <= 28 ? p : 1; }

/* ---------- 6. goal dates ---------- */
function goalEta(c){
  if (!c.target || !(c.target.type === "balance" || c.target.type === "bydate")) return null;
  const m = curMonth(), r = budgetFor(m).rows[c.id]; if (!r) return null;
  const left = c.target.amount - r.available; if (left <= 0) return { done: true };
  const past = [1, 2, 3].map(i => (S.assign[addMonths(m, -i)] || {})[c.id] || 0), perMonth = Math.round(past.reduce((a, b) => a + b, 0) / 3);
  if (perMonth <= 0) return { perMonth: 0 };
  const n = Math.ceil(left / perMonth); return { perMonth, month: addMonths(m, n), n };
}
function etaText(c){ const e = goalEta(c); if (!e || e.done) return ""; if (!e.perMonth) return " · ultimamente niente da parte, quindi ancora nessuna data"; return ` · ≈ ${monthLabel(e.month, true)} ${e.month.slice(0, 4)} di questo passo`; }

/* ---------- 7. end-of-month sweep ---------- */
function sweepInfo(){
  const m = curMonth(), [y, mo] = m.split("-").map(Number), dim = new Date(y, mo, 0).getDate(), d = Number(today().slice(8));
  if (d < dim - 2 || !canEdit()) return null;
  let skip = ""; try { skip = localStorage.getItem("phoenix.wealth.sweep") || ""; } catch(_) {} if (skip === m) return null;
  const B = budgetFor(m), ev = everydayCats(), total = ev.reduce((s, c) => s + Math.max(0, B.rows[c.id]?.available || 0), 0);
  const dests = cats().filter(c => !c.ccAccount && !c.hidden && !ev.some(e => e.id === c.id) && (goalCats().includes(c) || /sav|invest|risparm|poupan|emerg|goal|obiettiv|\breserva/i.test(c.name)));
  return total < 500 || !dests.length ? null : { total, dests };
}
function sweepGo(){
  const m = curMonth(), B = budgetFor(m), dst = $("#sw-dst").value; let n = 0, tot = 0;
  for (const c of everydayCats()){ const v = Math.max(0, B.rows[c.id]?.available || 0); if (v > 0){ moveBetween(m, c.id, dst, v, "sweep"); n++; tot += v; } }
  try { localStorage.setItem("phoenix.wealth.sweep", m); } catch(_) {}
  closeSheet(); render(); toast(`Spostati ${money(tot)} in ${cat(dst)?.name || "obiettivo"}`);
}

/* ---------- 8–9. shared plans: who added what, split and settle up ---------- */
const myUid = () => session?.uid || "me";
async function loadMembers(){
  if (BACKEND !== "supabase" || !S.plan || S.plan.members < 2){ S.members = []; return; }
  const p = S.plan.plan_id; try { const l = (await rpc("pw_members", { p_plan: p })) || []; if (S.plan?.plan_id === p) S.members = l; } catch(e) { if (!e.net) S.members = []; }
}
function memberName(uid){ const m = (S.members || []).find(x => x.user_id === uid); return m ? m.name : uid === myUid() ? "Tu" : "Qualcuno"; }
function feedCard(){
  if (!S.members || S.members.length < 2) return "";
  const me = myUid(), l = allTx().filter(t => t.by && t.by !== me && !t.start && t.date >= addDays(today(), -14)).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 4);
  if (!l.length) return "";
  return `<div class="sect"><h2 class="ov-h">Aggiunti da altri</h2></div><div class="list">${l.map(t => `<div class="li fd-li"><span class="fd-av" aria-hidden="true">${esc((memberName(t.by)[0] || "?").toUpperCase())}</span><span class="grow1"><span class="t">${esc(memberName(t.by))} ha aggiunto ${money(Math.abs(t.amount))}${t.payee ? " · " + esc(t.payee) : ""}</span><span class="s">${esc(dateLabel(t.date))}${t.cat && cat(t.cat) ? " · " + esc(cat(t.cat).name) : ""}</span></span></div>`).join("")}</div>`;
}
const splitOn = () => !!(S.meta?.split?.on && S.members && S.members.length > 1);
function splitBalances(){
  const since = S.meta.split.since || "0000", ms = S.members, bal = {}; ms.forEach(m => bal[m.user_id] = 0);
  for (const t of spendTx()){ if (t.date < since || t.trip) continue; const payer = t.paidBy || t.by; if (!payer || !(payer in bal)) continue;
    const amt = -t.amount, share = amt / ms.length; bal[payer] += amt; ms.forEach(m => bal[m.user_id] -= share); }
  for (const s of (S.meta.split.settle || [])){ if (s.from in bal) bal[s.from] += s.amount; if (s.to in bal) bal[s.to] -= s.amount; }
  return bal;                                           // positive: others owe them; negative: they owe
}
function splitMine(){   // what shared costs come to for you: positive, others owe you
  if (!splitOn()) return null; const bal = splitBalances(), me = myUid();
  return { mine: Math.round(bal[me] || 0), to: Object.entries(bal).filter(([u, v]) => u !== me && v > 0).sort((a, b) => b[1] - a[1])[0]?.[0] };
}
function settleUp(to, amount){
  const s = S.meta.split; (s.settle = s.settle || []).push({ id: newId(), from: myUid(), to, amount: Math.round(Number(amount)), date: today() });
  save("meta"); render(); toast(`Registrato: hai pagato ${money(Number(amount))} ${ART("a", memberName(to))}`);
}

/* ---------- 10. Face ID lock (passkey on this device) ---------- */
const LK = "phoenix.wealth.lock";
function lockCfg(){ try { return JSON.parse(localStorage.getItem(LK) || "null"); } catch(_) { return null; } }
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function lockEnable(){
  if (!window.PublicKeyCredential){ toast("Questo browser non può usare Face ID qui"); return false; }
  try {
    const cred = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: "Phoenix", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: session?.email || "phoenix-wealth", displayName: S.userName || "Phoenix" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" }, timeout: 60000 } });
    localStorage.setItem(LK, JSON.stringify({ id: b64u(cred.rawId), at: today() }));
    S.unlockedAt = Date.now(); toast("Blocco con Face ID attivo"); return true;
  } catch (e){ toast(e && e.name === "NotAllowedError" ? "Face ID non è stato configurato" : "Non riesco ad attivare il blocco: " + said(e.message || e)); return false; }
}
function lockDisable(){ try { localStorage.removeItem(LK); } catch(_) {} hideLock(); toast("Blocco con Face ID disattivato"); }
async function unlock(){
  const c = lockCfg(); if (!c) return hideLock();
  try {
    await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: unb64u(c.id) }], userVerification: "required", timeout: 60000 } });
    S.unlockedAt = Date.now(); hideLock();
  } catch (e){ const n = $("#lk-msg"); if (n) n.textContent = "Non sbloccato. Riprova."; }
}
function showLock(){
  if (!lockCfg()) return; const old = document.getElementById("lk"); if (old){ if (!old.classList.contains("leave")) return; old.remove(); }
  const d = document.createElement("div"); d.id = "lk"; d.className = "lk";
  d.innerHTML = `<picture><source media="(max-width:860px)" srcset="landing/hike-p.webp"><img src="landing/hike.webp" alt=""></picture><div class="lk-in"><div class="mark"><svg viewBox="0 0 89 69" aria-hidden="true">${document.querySelector(".pxbrand svg").innerHTML}</svg>Phoenix<em>Beta</em></div><h2>Ciao di nuovo</h2><p id="lk-msg" role="status">Sblocca con Face ID per vedere i tuoi soldi.</p><button class="btn primary" data-act="unlock">Sblocca</button></div>`;
  document.body.appendChild(d); document.documentElement.classList.add("lk-on"); barTint(SKY, SAND);
}
function hideLock(){ const d = $("#lk"); if (d && !d.classList.contains("leave")){ d.classList.add("leave"); d.inert = true; setTimeout(() => d.remove(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 950); } document.documentElement.classList.remove("lk-on"); if (S.mode !== "auth") barTint(); }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") S.hiddenAt = Date.now();
  else if (lockCfg() && S.hiddenAt && Date.now() - S.hiddenAt > 120000) showLock();     // after 2 minutes away
});

/* ---------- 11. hide amounts ---------- */
const hideOn = () => { try { return localStorage.getItem("phoenix.wealth.hide") === "1"; } catch(_) { return false; } };
function toggleHide(){ try { localStorage.setItem("phoenix.wealth.hide", hideOn() ? "0" : "1"); } catch(_) {} document.documentElement.classList.toggle("hd-on", hideOn()); render(); paintHideBtn(); }
function paintHideBtn(){ const b = $("#hdBtn"); if (b){ b.setAttribute("aria-pressed", hideOn()); b.setAttribute("aria-label", hideOn() ? "Mostra gli importi" : "Nascondi gli importi"); b.innerHTML = hideOn() ? IC_EYE_OFF : IC_EYE; } }
const IC_EYE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>';
const IC_EYE_OFF = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 2l12 12M6.6 6.6a2 2 0 0 0 2.8 2.8M4.2 4.6C2.5 5.8 1.5 8 1.5 8S4 12.5 8 12.5c1.3 0 2.4-.4 3.4-1M7 3.6c.3 0 .7-.1 1-.1 4 0 6.5 4.5 6.5 4.5s-.5 1-1.5 2"/></svg>';

/* ---------- 12. letter notifications (web push; Home Screen app on iPhone) ---------- */
const VAPID_PUBLIC = "BIfD1vIl3tfKWAcPak6q-IBxL9lrASrqy9HctqEWwT7LW25yidgRYIbPbqxtoGUTxZoOBFCb59PAqhHjFJspam4";
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
/* Asks the device once. True when notifications can arrive here. Letters are their own switch: following a trip doesn't turn them on. */
async function pushTurn(){
  if (!pushSupported()){ toast(isStandalone() ? "Su questo dispositivo le notifiche non sono disponibili" : "Prima aggiungi Phoenix alla schermata Home, poi attiva le notifiche da lì"); return false; }
  if (BACKEND !== "supabase"){ toast("Accedi per attivare le notifiche"); return false; }
  try {
    const perm = await Notification.requestPermission(); if (perm !== "granted"){ toast("Le notifiche non sono state consentite"); return false; }
    const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(VAPID_PUBLIC) });
    const j = sub.toJSON(), p = pushLetters();
    await rpc("pw_push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_weekly: !!p.weekly, p_monthly: !!p.monthly, p_quarterly: !!p.quarterly });
    try { localStorage.setItem("phoenix.wealth.push", j.endpoint); } catch(_) {}
    pushSyncPrefs(); return true;
  } catch (e){ toast("Non riesco ad attivare le notifiche: " + said(e.message || e)); return false; }
}
const PUSH_L = "phoenix.wealth.pushletters", pushLettersOn = () => { try { return pushIsOn() && localStorage.getItem(PUSH_L) !== "0"; } catch (_) { return false; } };
/* which letters this device is told about: none when it only follows trips or budgets */
const pushLetters = () => { let no = false; try { no = localStorage.getItem(PUSH_L) === "0"; } catch (_) {} const p = letterPrefs(); return no ? { ...p, weekly: false, monthly: false, quarterly: false } : p; };
async function pushEnable(){
  try { localStorage.removeItem(PUSH_L); } catch (_) {} if (pushIsOn()) pushSyncPrefs(); else if (!await pushTurn()) return;
  toast("Notifiche attive: ti avviso quando una lettera è pronta"); openSettings();
}
function pushNoLetters(){ try { localStorage.setItem(PUSH_L, "0"); } catch (_) {} pushSyncPrefs(); toast("Non riceverai avvisi sulle lettere"); openSettings(); }
async function pushDisable(){
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription();
    if (sub){ await rpc("pw_push_unsubscribe", { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } } catch(_) {}
  try { localStorage.removeItem("phoenix.wealth.push"); localStorage.removeItem(PUSH_L); localStorage.removeItem(PUSH_DUE); } catch(_) {} toast("Notifiche disattivate"); openSettings();
}
async function pushSyncPrefs(){
  let ep = null; try { ep = localStorage.getItem("phoenix.wealth.push"); } catch(_) {} if (!ep || BACKEND !== "supabase") return;
  const p = pushLetters(); const q = { p_endpoint: ep, p_weekly: !!p.weekly, p_monthly: !!p.monthly, p_quarterly: !!p.quarterly, p_quiet: !!p.quiet };
  /* a database without sql/012_lang.sql doesn't know p_lang: the choices still have to be saved, and the language goes along the next time */
  rpc("pw_push_prefs", { ...q, p_lang: LANG }).then(() => { try { localStorage.setItem("phoenix.wealth.pushlang", LANG); } catch (_) {} }, e => e.net ? null : rpc("pw_push_prefs", q)).catch(() => {});
}
/* after a change of language the notices follow */
const pushLang = () => { try { if (pushIsOn() && (localStorage.getItem("phoenix.wealth.pushlang") || "en") !== LANG) pushSyncPrefs(); } catch (_) {} };
/* the morning a scheduled payment is due: its own switch on this device, on unless someone turned it off */
const PUSH_DUE = "phoenix.wealth.pushdue", pushDueOn = () => { try { return pushIsOn() && localStorage.getItem(PUSH_DUE) !== "0"; } catch (_) { return false; } };
V26.pushDue = async () => {
  const on = !pushDueOn(); if (on && !pushIsOn()){ try { localStorage.setItem(PUSH_L, "0"); } catch (_) {} if (!await pushTurn()) return openSettings(); }
  try { await rpc("pw_push_due_set", { p_endpoint: localStorage.getItem("phoenix.wealth.push"), p_on: on }); localStorage.setItem(PUSH_DUE, on ? "1" : "0"); toast(on ? "Riceverai un avviso quella mattina" : "Non riceverai avvisi sui pagamenti programmati"); } catch (e){ toast(rpcMsg(e)); } openSettings();
};
const pushIsOn = () => { try { return !!localStorage.getItem("phoenix.wealth.push"); } catch(_) { return false; } };

/* ---------- 13. line icons (optional; emoji stay the default) ---------- */
const ICON_RULES = [
  [/rent|mortgage|affitto|housing|home|casa|mutuo/i, '<path d="M2.5 7.5 8 3l5.5 4.5V13H2.5z"/><path d="M6.5 13V9.5h3V13"/>'],
  [/electric|power|luce|energia|gas\b|utilit|\bluz\b|bollett|contas? fixa/i, '<path d="M9 1.8 3.8 9h4L7 14.2 12.2 7h-4z"/>'],
  [/internet|wifi|broadband|fibra/i, '<path d="M2 6.5a8.5 8.5 0 0 1 12 0M4.2 8.8a5.4 5.4 0 0 1 7.6 0M6.4 11a2.3 2.3 0 0 1 3.2 0"/><circle cx="8" cy="13" r=".6"/>'],
  [/phone|mobile|cell|telefono|telefon|celular/i, '<rect x="4.5" y="1.8" width="7" height="12.4" rx="1.6"/><path d="M7 12h2"/>'],
  [/subscri|streaming|netflix|spotify|abbonament|assinatura/i, '<path d="M2.5 6.5a5.5 5.5 0 0 1 10-2M13.5 9.5a5.5 5.5 0 0 1-10 2"/><path d="M12.5 1.8v2.7H9.8M3.5 14.2v-2.7h2.7"/>'],
  [/grocer|supermarket|spesa|food\b|mercado/i, '<path d="M1.8 2.5h2l1.6 7.5h7l1.4-5.5H4.3"/><circle cx="6.3" cy="12.8" r="1"/><circle cx="11.3" cy="12.8" r="1"/>'],
  [/eat|restaurant|dining|takeout|take-out|ristorant|delivery|lunch|dinner|pranzo|cena\b|almo[çc]o|jantar|restaurante/i, '<path d="M4.5 1.8v12.4M2.8 1.8v3.5a1.7 1.7 0 0 0 3.4 0V1.8M11.5 14.2V1.8c-1.6.8-2.3 2.6-2.3 4.6v2.8h2.3"/>'],
  [/transport|metro|train|bus|treno|commute|transit|car|fuel|taxi|trasport|tren[oi]\b|\btrem\b|[ôo]nibus/i, '<rect x="3" y="2" width="10" height="9.5" rx="2"/><path d="M3 7.5h10M5 14l1.2-2.5M11 14l-1.2-2.5"/><circle cx="5.6" cy="9.5" r=".5"/><circle cx="10.4" cy="9.5" r=".5"/>'],
  [/shop|clothes|clothing|vestiti|fashion|purchase|roupa|compras/i, '<path d="M3 5h10l-.8 9.2H3.8z"/><path d="M5.8 5V4a2.2 2.2 0 0 1 4.4 0v1"/>'],
  [/personal|care|beauty|hair|barber|haircut|pessoa|parrucch|cabel/i, '<circle cx="4.5" cy="11.5" r="2"/><circle cx="11.5" cy="11.5" r="2"/><path d="M5.8 10 12 2M10.2 10 4 2"/>'],
  [/gym|fitness|sport|palestra|coach|academia/i, '<path d="M1.8 8h12.4M4 5v6M12 5v6M2.5 6.2v3.6M13.5 6.2v3.6"/>'],
  [/health|doctor|medic|pharma|farmacia|dentist|m[ée]dic|salute|sa[úu]de|farm[áa]cia/i, '<path d="M8 13.8S2 10.2 2 6.2A3.2 3.2 0 0 1 8 4.6a3.2 3.2 0 0 1 6 1.6c0 4-6 7.6-6 7.6z"/>'],
  [/emergency|rainy|buffer|insur|emergenz|emerg[êe]nc|\breserva/i, '<path d="M8 1.8 2.8 3.8v4c0 3.2 2.3 5.4 5.2 6.4 2.9-1 5.2-3.2 5.2-6.4v-4z"/>'],
  [/vacation|holiday|travel|trip|viaggi|vacanz|viage|f[ée]rias/i, '<path d="M14.2 2 1.8 7l4.7 1.5L8 13.2z"/><path d="M6.5 8.5 14.2 2"/>'],
  [/gift|regal|present|christmas/i, '<rect x="2.2" y="5.8" width="11.6" height="3" rx=".6"/><path d="M3.2 8.8v5.4h9.6V8.8M8 5.8v8.4M8 5.8C6.8 3 4 3 4.2 4.6 4.4 6 8 5.8 8 5.8zM8 5.8c1.2-2.8 4-2.8 3.8-1.2C11.6 6 8 5.8 8 5.8z"/>'],
  [/saving|risparm|poupan|month savings/i, '<path d="M3.5 7.5a4.5 4.2 0 0 1 8.6-1.6h1.4v2.6l-1.2.6a4.6 4.6 0 0 1-1.8 2V13H8.8v-1.2H6.6V13H4.9v-1.8a4.2 4.2 0 0 1-1.4-3.7z"/><path d="M6.5 3.2h3"/>'],
  [/invest|etf|stock|broker|ibkr/i, '<path d="M2 12.5 6 8.5l2.5 2.5L14 5.5"/><path d="M10.5 5.5H14V9"/>'],
  [/other|misc|varie|expense|altr[oei]\b|outr[oa]s?\b/i, '<circle cx="4" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12" cy="8" r="1"/>'],
  [/large|medium|small/i, '<path d="M2.5 5.5 8 2.5l5.5 3v6L8 14.5l-5.5-3z"/><path d="M2.5 5.5 8 8.5l5.5-3M8 8.5v6"/>']
];
const iconStyle = () => S.meta?.settings?.icons === "line" ? "line" : "emoji";
function lineIcon(c){
  if (c && c.ccAccount) return '<rect x="1.8" y="3.5" width="12.4" height="9" rx="1.6"/><path d="M1.8 6.5h12.4"/>';
  for (const [re, p] of ICON_RULES) if (re.test(c?.name || "")) return p;
  return '<path d="M2.2 2.2h5.6l6 6-5.6 5.6-6-6z"/><circle cx="5" cy="5" r=".8"/>';
}

/* ---------- 14. month close moment ---------- */
function maybeMonthClose(){
  if (!accts().length || S.mode === "auth" || S.mode === "loading" || document.getElementById("lk")) return;
  const d = Number(today().slice(8)); if (d > 7) return;
  const prev = addMonths(curMonth(), -1), key = "phoenix.wealth.closed." + (S.plan?.plan_id || "local");
  let seen = ""; try { seen = localStorage.getItem(key) || ""; } catch(_) {} if (seen === prev) return;
  const from = prev + "-01", to = addDays(curMonth() + "-01", -1), spent = spendBetween(from, to), income = incomeBetween(from, to);
  if (!spent && !income) return;
  try { localStorage.setItem(key, prev); } catch(_) {}
  const top = Object.entries(spendByCatBetween(from, to)).sort((a, b) => b[1] - a[1])[0], kept = income - spent;
  openSheet(`<div class="mc"><span class="clabel">Mese chiuso: ${esc(monthLabel(prev))}</span>
    <div class="mc-big ${kept >= 0 ? "up" : "down"}" data-mc="${kept}">${money(0)}</div>
    <p class="mc-sub">${kept >= 0 ? "messi da parte" : "più spese che entrate"}</p>
    <div class="mc-row"><span><span class="clabel">Entrate</span><b>${money(income)}</b></span><span><span class="clabel">Uscite</span><b>${money(spent)}</b></span>${top && cat(top[0]) ? `<span><span class="clabel">La più grande</span><b>${esc(cat(top[0]).name)}</b></span>` : ""}</div>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button><button class="btn primary" data-act="mcLetter">Leggi la lettera del mese</button></div></div>`, el => {
    const n = el.querySelector("[data-mc]"), to2 = Number(n.dataset.mc), t0 = performance.now(), reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || DISP.motion === "reduce";
    if (reduce){ n.textContent = money(Math.abs(to2)); return; }
    const step = t => { const k = Math.min(1, (t - t0) / 1300), e = 1 - Math.pow(1 - k, 3); n.textContent = money(Math.round(Math.abs(to2) * e)); if (k < 1 && n.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

/* ================= v2.4 forecast with what-if scenarios (wi-) =================
   Scenarios live in the plan (meta.whatif) so they follow you across devices. Each one changes
   income, spending or a single month from a chosen month on, for a set number of months or for
   good. The projection starts from today's money in your budget accounts. */
const WI_TYPES = {
  stop:   { label: "Le entrate si fermano", hint: "per es. perdere il lavoro", unit: "eur", field: "Entrate che restano ogni mese", def: 0 },
  income: { label: "Le entrate cambiano", hint: "un aumento, meno ore, un mese con bonus", unit: "pct", field: "Variazione", def: 10 },
  spend:  { label: "Le spese cambiano", hint: "per una categoria o per tutto", unit: "either", field: "Variazione", def: -10 },
  oneoff: { label: "Una tantum", hint: "un bonus, la riparazione dell’auto, un viaggio", unit: "eur", field: "Importo (− per un costo)", def: -500 },
};
const wiList = () => (S.meta && S.meta.whatif) || [];
function wiActive(e, m){ if (m < e.from) return false; if (!e.months) return true; return monthsBetween(e.from, m).length <= e.months; }
function wiBase(){
  const now = curMonth(), look = S.fc.look || 3, E = engine(), months = [];
  for (let k = 1; k <= 24 && months.length < look; k++){ const m = addMonths(now, -k); if (m < E.first) break; const f = monthFlows(m); if (f.inn || f.out) months.push(m); }
  if (!months.length) return null;
  const flows = months.map(monthFlows), n = months.length;
  const inc = flows.reduce((s, f) => s + f.inn, 0) / n, out = flows.reduce((s, f) => s + f.out, 0) / n;
  const catAvg = {}; for (const m of months){ const o = spendByCatBetween(m + "-01", m + "-31"); for (const k in o) catAvg[k] = (catAvg[k] || 0) + o[k] / n; }
  const cash = accts().filter(a => a.onBudget && !a.closed).reduce((s, a) => s + (E.bal[a.id] || 0), 0);
  const nets = flows.map(f => f.inn - f.out);
  return { months, n, inc, out, catAvg, cash, lo: Math.min(...nets), hi: Math.max(...nets) };
}
function wiProject(b, events){
  const rows = []; let bal = b.cash;
  for (let k = 1; k <= 12; k++){
    const m = addMonths(curMonth(), k), on = events.filter(e => wiActive(e, m));
    let inc = b.inc, out = b.out, once = 0;
    const stop = on.find(e => e.type === "stop"); if (stop) inc = stop.amount || 0;
    for (const e of on.filter(e => e.type === "income")) inc = e.unit === "pct" ? inc * (1 + e.pct / 100) : inc + (e.amount || 0);
    for (const e of on.filter(e => e.type === "spend")){
      const baseC = e.cat ? (b.catAvg[e.cat] || 0) : b.out;
      out += e.unit === "pct" ? baseC * e.pct / 100 : (e.amount || 0);
    }
    for (const e of events.filter(e => e.type === "oneoff" && e.from === m)) once += e.amount || 0;
    inc = Math.max(0, inc); out = Math.max(0, out);
    const net = Math.round(inc - out + once); bal += net;
    rows.push({ m, k, inc: Math.round(inc), out: Math.round(out), once, net, bal });
  }
  return rows;
}
function wiDescribe(e){
  const when = `da ${monthLabel(e.from, true)} ${e.from.slice(0, 4)}${e.months ? ` per ${e.months} ${e.months === 1 ? `mese` : `mesi`}` : ""}`;
  if (e.type === "stop") return `${e.amount ? `${money(e.amount)} al mese che continuano ad arrivare` : "Nessuna entrata"} · ${when}`;
  if (e.type === "income") return `Entrate ${e.unit === "pct" ? (e.pct >= 0 ? "+" : "") + e.pct + "%" : (e.amount >= 0 ? "+" : "−") + money(Math.abs(e.amount)) + " al mese"} · ${when}`;
  if (e.type === "spend") return `${e.cat && cat(e.cat) ? esc(cat(e.cat).name) : "Tutte le spese"} ${e.unit === "pct" ? (e.pct >= 0 ? "+" : "") + e.pct + "%" : (e.amount >= 0 ? "+" : "−") + money(Math.abs(e.amount)) + " al mese"} · ${when}`;
  return `${e.amount >= 0 ? `Entrata di` : `Costo di`} ${money(Math.abs(e.amount))} ${ART("a", monthLabel(e.from))}`;
}
function wiChart(base, scen, b){
  const W = Math.round(Math.min(900, Math.max(320, (document.getElementById("app").clientWidth || 640) - 40))), H = 240, L = 52, R = 14, T = 14, B = 28;
  const bp = [b.cash, ...base.map(r => r.bal)], sp = scen ? [b.cash, ...scen.map(r => r.bal)] : null;
  const lo = [b.cash, ...base.map((r, i) => b.cash + Math.round(b.lo) * (i + 1))], hi = [b.cash, ...base.map((r, i) => b.cash + Math.round(b.hi) * (i + 1))];
  const vals = [...bp, ...(sp || []), ...lo, ...hi, 0];
  let max = Math.max(...vals), min = Math.min(...vals); const pad = (max - min) * .08 || 10000; max += pad; min = Math.min(0, min - pad);
  const x = k => L + (W - L - R) * k / 12, y = v => T + (max - v) / (max - min) * (H - T - B);
  let g = "";
  for (let k = 0; k <= 4; k++){ const v = min + (max - min) * k / 4, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${L - 6}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${esc(compact(v))}</text>`; }
  if (min < 0) g += `<line x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="var(--red)" stroke-opacity=".55"/>`;
  g += `<path d="M${hi.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("L")}L${lo.map((v, k) => [x(12 - k), y(lo[12 - k])]).map(([a, c]) => `${a.toFixed(1)},${c.toFixed(1)}`).join("L")}Z" fill="var(--accent)" fill-opacity=".10"/>`;
  g += `<polyline points="${bp.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}" fill="none" stroke="${sp ? "var(--inkFade)" : "var(--accent)"}" stroke-width="${sp ? 2 : 2.5}" ${sp ? "stroke-dasharray=\"6 5\"" : ""} stroke-linejoin="round"/>`;
  if (sp) g += `<polyline class="wi-line" points="${sp.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round"/>`;
  const main = sp || bp;
  [0, 3, 6, 12].forEach(k => { g += `<circle cx="${x(k).toFixed(1)}" cy="${y(main[k]).toFixed(1)}" r="${k ? 4.5 : 3.5}" fill="${k ? "var(--accent)" : "var(--ink)"}"><title>${k ? `Tra ${k} mesi` : "Oggi"}: ${esc(moneyR(main[k]))}</title></circle>`; });
  for (let k = 0; k <= 12; k += 3) g += `<text x="${x(k).toFixed(1)}" y="${H - 8}" text-anchor="middle">${k ? esc(monthLabel(addMonths(curMonth(), k), true)) : "Oggi"}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="Soldi previsti nei conti del budget nei prossimi 12 mesi">${g}</svg>`;
}
function safeCard(){
  const s = safeToSpend(), up = expectedBetween(today(), addDays(today(), 6));
  return `<div class="card wk-card"><div><span class="clabel">Puoi spendere oggi</span><div class="big">${s.perDay == null ? "—" : money(s.perDay)}</div>
      <div class="muted small">${s.left} ${s.left === 1 ? `giorno` : `giorni`} ${payEnds() ? `a fine mese` : `allo stipendio`}${s.cats.length ? ` · da ${s.cats.map(c => esc(c.name)).join(", ")}` : ""}</div>
      <button class="btn sm" style="margin-top:10px" data-act="afford">Me lo posso permettere?</button></div>
    <div><span class="clabel">Prossimi 7 giorni</span>${up.length ? `<div class="small" style="margin-top:6px">${up.slice(0, 4).map(r => `${esc(dateLabel(r.next))} · ${esc(r.name)} <b>${money(r.amount)}</b>`).join("<br>")}${up.length > 4 ? `<br><span class="muted">altri ${up.length - 4}</span>` : ""}</div>` : `<div class="muted small" style="margin-top:6px">Nessuna spesa ricorrente prevista.</div>`}</div></div>`;
}
function forecastView(){
  const b = wiBase();
  if (!b) return `${safeCard()}<div class="panel empty" style="margin-top:16px"><h2>Lo storico non basta ancora</h2><p>Registra un mese di entrate e spese, o importa lo storico della banca, e Phoenix ti mostra dove sta andando il tuo saldo.</p><button class="btn" data-act="import">Importa lo storico</button></div>`;
  const ev = wiList(), base = wiProject(b, []), scen = ev.length ? wiProject(b, ev) : null, rows = scen || base;
  const out0 = rows.find(r => r.bal < 0), baseOut = base.find(r => r.bal < 0);
  const tile = k => { const r = rows[k - 1], d = r.bal - b.cash, vs = scen ? r.bal - base[k - 1].bal : 0;
    return `<div class="card fctile"><span class="clabel">${k} mesi · ${esc(monthLabel(r.m, true))}</span><div class="big" style="font-size:24px;${r.bal < 0 ? "color:var(--red)" : ""}">${moneyR(r.bal)}</div>
      <div class="delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${moneyR(Math.abs(d))} rispetto a oggi</div>${scen ? `<div class="muted small">${vs >= 0 ? "+" : "−"}${moneyR(Math.abs(vs))} rispetto a ora</div>` : ""}</div>`; };
  const basis = `${b.n === 1 ? `all’ultimo mese` : `agli ultimi ${b.n} mesi`} (${esc(monthLabel(b.months[b.n - 1], true))}–${esc(monthLabel(b.months[0], true))})`;
  const months = Math.floor(b.cash / Math.max(1, b.out));
  return `${safeCard()}<div style="height:16px"></div>${lifeCard()}
  <div class="panel" style="margin-top:16px">
    <span class="clabel">I soldi nei conti del budget oggi</span><div class="big">${money(b.cash)}</div>
    <p class="muted small" style="margin:6px 0 14px">Come ora: entrate di circa <b style="color:var(--ink)">${money(Math.round(b.inc))}</b> e spese di circa <b style="color:var(--ink)">${money(Math.round(b.out))}</b> al mese, in base ${basis}. Senza entrate bastano per circa <b style="color:var(--ink)">${months} ${months === 1 ? `mese` : `mesi`}</b>.</p>
    ${wiChart(base, scen, b)}
    <div class="legend">${scen ? `<span><i style="background:var(--accent)"></i>Il tuo scenario</span><span><i style="background:var(--inkFade)"></i>Come ora</span>` : `<span><i style="background:var(--accent)"></i>Previsto</span>`}<span><i style="background:var(--accent);opacity:.3"></i>Intervallo: dal tuo mese peggiore al migliore</span></div>
  </div>
  <div class="grid fcgrid">${tile(3)}${tile(6)}${tile(12)}</div>
  ${out0 ? `<div class="overbar" style="margin-top:16px"><span class="cnt">!</span><span class="grow1" style="white-space:normal"><b>${scen ? `In questo scenario` : `Di questo passo`} i soldi nei conti del budget finiscono ${ART("a", esc(monthLabel(out0.m)))}.</b>${scen && !baseOut ? ` <span class="muted small">Con la situazione di adesso, nei prossimi 12 mesi non finiscono.</span>` : ""}</span></div>`
    : scen ? `<div class="banner" style="margin-top:16px;background:var(--greenBg);border-color:transparent">In questo scenario i conti del budget restano sopra lo zero per i prossimi 12 mesi; punto più basso <b>${moneyR(Math.min(...scen.map(r => r.bal)))}</b> ${ART("a", esc(monthLabel(scen.reduce((a, r) => r.bal < a.bal ? r : a).m)))}.</div>` : ""}
  <div class="sect"><span class="clabel">E se…</span>${ev.length ? `<button class="btn ghost sm" data-act="wiClear">Togli tutto</button>` : ""}</div>
  <div class="wi-presets">
    <button class="qa-chip" data-act="wiPreset" data-v="job">Perdo il lavoro</button>
    <button class="qa-chip" data-act="wiPreset" data-v="raise">Aumento +10%</button>
    <button class="qa-chip" data-act="wiPreset" data-v="less">Meno entrate nel prossimo trimestre</button>
    <button class="qa-chip" data-act="wiPreset" data-v="more">Più entrate il mese prossimo</button>
    <button class="qa-chip" data-act="wiPreset" data-v="cut">Spendere meno per…</button>
    <button class="qa-chip" data-act="wiPreset" data-v="oneoff">Un costo grosso o un bonus</button>
    <button class="qa-chip" data-act="leOpen" data-v="move">Cambio casa</button>
    <button class="qa-chip" data-act="leOpen" data-v="car">Comprare un’auto</button>
    <button class="qa-chip" data-act="leOpen" data-v="child">Un figlio in arrivo</button>
    <button class="qa-chip" data-act="wiPreset" data-v="custom">Crea il tuo</button></div>
  ${ev.length ? `<div class="list" style="margin-top:12px">${ev.map(e => `<div class="li"><span class="grow1"><span class="t">${esc(e.name ? e.name + ": " + WI_TYPES[e.type].label.toLowerCase() : WI_TYPES[e.type].label)}</span><span class="s">${wiDescribe(e)}</span></span><button class="btn sm" data-act="wiEdit" data-id="${e.id}">Modifica</button><button class="btn sm ghost" data-act="wiDel" data-id="${e.id}" aria-label="Rimuovi">✕</button></div>`).join("")}</div>` : `<p class="muted small" style="margin:10px 4px 0">Aggiungi una o più variazioni e il grafico le confronta con la situazione di adesso. Si sommano: per esempio “Le entrate si fermano da marzo” più “Ristoranti −50%”.</p>`}
  <div class="sect"><span class="clabel">Mese per mese</span><label class="f" style="margin:0;min-width:160px"><select data-fc="look" aria-label="Base di calcolo"><option value="3" ${S.fc.look == 3 ? "selected" : ""}>In base agli ultimi 3 mesi</option><option value="6" ${S.fc.look == 6 ? "selected" : ""}>In base agli ultimi 6 mesi</option><option value="12" ${S.fc.look == 12 ? "selected" : ""}>In base agli ultimi 12 mesi</option></select></label></div>
  <div class="panel" style="padding:6px 0"><div class="scroll-x"><table class="ptable wi-table"><thead><tr><th>Mese</th><th style="text-align:right">Entrate</th><th style="text-align:right">Uscite</th><th style="text-align:right">Saldo</th></tr></thead>
    <tbody>${rows.map(r => `<tr><td>${esc(monthLabel(r.m, true))} ${r.m.slice(2, 4)}${r.once ? ` <span class="muted small">${r.once > 0 ? "+" : "−"}${moneyR(Math.abs(r.once))}</span>` : ""}</td><td style="text-align:right">${moneyR(r.inc)}</td><td style="text-align:right">${moneyR(r.out)}</td><td style="text-align:right;font-weight:600;${r.bal < 0 ? "color:var(--red)" : ""}">${moneyR(r.bal)}</td></tr>`).join("")}</tbody></table></div></div>
  <p class="muted small">Una proiezione dal tuo storico, non una promessa. I conti monitorati, come gli investimenti, restano come sono.</p>`;
}
function wiSheet(e){
  const isNew = !e.id; e = { id: e.id || newId(), type: e.type || "income", from: e.from || addMonths(curMonth(), 1), months: e.months ?? null, unit: e.unit || (WI_TYPES[e.type || "income"].unit === "pct" ? "pct" : "eur"), pct: e.pct ?? WI_TYPES[e.type || "income"].def, amount: e.amount ?? (WI_TYPES[e.type || "income"].unit === "eur" ? WI_TYPES[e.type || "income"].def * 100 : 0), cat: e.cat || "" };
  S.wiDraft = e;
  const monthsOpt = Array.from({ length: 12 }, (_, i) => addMonths(curMonth(), i + 1));
  const paint = () => {
    const d = S.wiDraft, T = WI_TYPES[d.type], el = $("#wi-body"); if (!el) return;
    const showUnit = T.unit === "either" || d.type === "income";
    el.innerHTML = `
      <div class="seg" role="group" aria-label="Tipo di variazione">${Object.entries(WI_TYPES).map(([k, t]) => `<button data-act="wiType" data-v="${k}" aria-pressed="${d.type === k}">${t.label.split(" ")[0]}</button>`).join("")}</div>
      <p class="muted small" style="margin:0 0 10px">${esc(T.label)} — ${esc(T.hint)}</p>
      ${d.type === "spend" ? `<label class="f">Quali spese<select id="wi-cat"><option value="">Tutto</option>${catOptions(d.cat, false).replace(/<option value="">[^<]*<\/option>/, "")}</select></label>` : ""}
      <div class="f2"><label class="f">${d.type === "oneoff" ? "Quando" : "Da"}<select id="wi-from">${monthsOpt.map(m => `<option value="${m}" ${d.from === m ? "selected" : ""}>${esc(monthLabel(m))}</option>`).join("")}</select></label>
      ${d.type === "oneoff" ? "" : `<label class="f">Per<select id="wi-months">${[[null, "Senza fine"], [1, "1 mese"], [2, "2 mesi"], [3, "3 mesi (un trimestre)"], [6, "6 mesi"], [12, "12 mesi"]].map(([v, l]) => `<option value="${v ?? ""}" ${(d.months ?? "") === (v ?? "") ? "selected" : ""}>${l}</option>`).join("")}</select></label>`}</div>
      <div class="f2">${showUnit ? `<label class="f">Come<select id="wi-unit"><option value="pct" ${d.unit === "pct" ? "selected" : ""}>Percentuale</option><option value="eur" ${d.unit === "eur" ? "selected" : ""}>Importo al mese</option></select></label>` : ""}
      <label class="f">${d.unit === "pct" && showUnit ? "Variazione (%)" : esc(T.field)}${d.unit === "pct" && showUnit ? `<input id="wi-val" inputmode="decimal" value="${d.pct}">` : `<input id="wi-val" inputmode="decimal" value="${d.amount ? plain(d.amount) : (d.type === "stop" ? "0" : "")}">`}</label></div>
      <p class="muted small" id="wi-help" style="margin:0">${d.type === "spend" ? "Usa − per spendere meno, per es. −20 (%) o −50 (€)." : d.type === "income" ? "Usa − per entrate più basse, per es. −20 (%)." : d.type === "stop" ? "Sussidi o altre entrate che continuerebbero; 0 se non ce ne sono." : "Usa − per un costo, per es. −1200 per riparare l’auto."}</p>`;
    const rd = () => { const dd = S.wiDraft; dd.from = $("#wi-from").value; if ($("#wi-months")) dd.months = $("#wi-months").value ? Number($("#wi-months").value) : null;
      if ($("#wi-unit")) dd.unit = $("#wi-unit").value; if ($("#wi-cat")) dd.cat = $("#wi-cat").value || "";
      const raw = $("#wi-val").value; if (dd.unit === "pct" && (WI_TYPES[dd.type].unit === "either" || dd.type === "income")) dd.pct = Number(String(raw).replace(",", ".").replace(/[^\d.-]/g, "")) || 0; else dd.amount = parseAmount(raw); };
    el.querySelectorAll("select,input").forEach(i => { i.addEventListener("change", () => { rd(); if (i.id === "wi-unit") paint(); }); i.addEventListener("input", rd); });
  };
  openSheet(`<h2>${isNew ? "Aggiungi un “e se”" : "Modifica “e se”"}</h2><div id="wi-body"></div>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="wiSave">${isNew ? "Aggiungi alla previsione" : "Salva"}</button></div>`, () => paint());
  S.wiPaint = paint;
}
function wiSave(){
  const d = S.wiDraft; if (!d) return;
  if (d.type !== "oneoff" && d.type !== "stop" && !(d.unit === "pct" ? d.pct : d.amount)){ toast("Inserisci la variazione"); return; }
  if (d.type === "oneoff" && !d.amount){ toast("Inserisci l’importo"); return; }
  const clean = { id: d.id, type: d.type, from: d.from, months: d.type === "oneoff" ? null : d.months };
  if (d.type === "income" || d.type === "spend"){ clean.unit = d.unit; if (d.unit === "pct") clean.pct = d.pct; else clean.amount = d.amount; }
  else clean.amount = d.amount || 0;
  if (d.type === "spend" && d.cat) clean.cat = d.cat;
  const l = (S.meta.whatif = S.meta.whatif || []), i = l.findIndex(x => x.id === d.id);
  if (i > -1) l[i] = clean; else l.push(clean);
  save("meta"); closeSheet(); render(); toast("Previsione aggiornata");
}
function wiPreset(v){
  const next = addMonths(curMonth(), 1);
  if (v === "job") return wiSheet({ type: "stop", from: next, months: null, amount: 0 });
  if (v === "raise") return wiSheet({ type: "income", from: next, months: null, unit: "pct", pct: 10 });
  if (v === "less") return wiSheet({ type: "income", from: next, months: 3, unit: "pct", pct: -20 });
  if (v === "more") return wiSheet({ type: "income", from: next, months: 1, unit: "eur", amount: 50000 });
  if (v === "cut") return wiSheet({ type: "spend", from: next, months: null, unit: "pct", pct: -20, cat: (everydayCats()[0] || {}).id || "" });
  if (v === "oneoff") return wiSheet({ type: "oneoff", from: next, amount: -100000 });
  return wiSheet({ type: "income", from: next });
}

/* ================= v2.5: spending filters, full letters, search, scheduled payments =================
   Prefixes: sx- spending · rp- report letters · qs- search · sc- scheduled. */

/* ---------- spending: exclude categories, tap to see the purchases ---------- */
const SX_KEY = () => "phoenix.wealth.spExcl." + (S.plan?.plan_id || "local");
function spExcl(){ try { return new Set(JSON.parse(localStorage.getItem(SX_KEY()) || "[]")); } catch(_) { return new Set(); } }
function setSpExcl(s){ try { localStorage.setItem(SX_KEY(), JSON.stringify([...s])); } catch(_) {} }
function spFilterBar(items){
  const ex = spExcl(), exList = [...ex].filter(id => cat(id));
  const avail = items.filter(x => !ex.has(x.id));
  return `<div class="sx-bar"><span class="clabel" style="margin-right:4px">${exList.length ? "Escluse" : "Vedi tutte le spese"}</span>
    ${exList.map(id => `<button class="sx-chip" data-act="sxDrop" data-id="${id}" aria-label="Includi di nuovo ${esc(cat(id).name)}">${esc(cat(id).name)} <span aria-hidden="true">✕</span></button>`).join("")}
    <select class="sx-add" data-sx="add" aria-label="Escludi una categoria"><option value="">${exList.length ? "Escludi un’altra…" : "Escludi una categoria…"}</option>${avail.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
    ${exList.length ? `<button class="btn ghost sm" data-act="sxClear">Mostra tutto</button>` : ""}</div>`;
}
function openCatTx(cid, months){
  const c = cat(cid); if (!c) return;
  const set = new Set(months), l = spendTx().filter(t => t.cat === cid && set.has(mk(t.date)) && (!S.who || S.view !== "reports" || whoPaid(t) === S.who)).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
  const total = l.reduce((s, t) => s - t.amount, 0), byM = {};
  l.forEach(t => (byM[mk(t.date)] = byM[mk(t.date)] || []).push(t));
  const label = months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0], true)} ${months[0].slice(0, 4)} – ${monthLabel(months[months.length - 1], true)} ${months[months.length - 1].slice(0, 4)}`;
  openSheet(`<div class="row" style="gap:10px">${emo(c)}<div><h2 style="margin:0">${esc(c.name)}</h2><span class="muted small">${esc(label)} · ${l.length} ${l.length === 1 ? `acquisto` : `acquisti`} · ${money(total)}</span></div></div>
    ${Object.keys(byM).sort().reverse().map(m => `<div class="sect" style="padding-top:14px"><span class="clabel">${esc(monthLabel(m))}</span><b class="small">${money(byM[m].reduce((s, t) => s - t.amount, 0))}</b></div>
      <div class="list">${byM[m].map(t => txRow(t, null)).join("")}</div>`).join("") || `<p class="muted">Nessun acquisto in questo periodo.</p>`}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`, null, { wide: true });
}

/* ---------- scheduled payments (yours) — on the calendar, in subscriptions, recorded on the day ---------- */
const SC_FREQ = { week: ["Ogni settimana", 0, 7], month: ["Ogni mese", 1, 0], month2: ["Ogni 2 mesi", 2, 0], quarter: ["Ogni 3 mesi", 3, 0], half: ["Ogni 6 mesi", 6, 0], year: ["Ogni anno", 12, 0], once: ["Una volta sola", 0, 0] };
const scList = () => (S.meta && S.meta.scheduled) || [];
function scNext(s, d){ const f = SC_FREQ[s.freq] || SC_FREQ.month; if (s.freq === "once") return null; if (f[2]) return addDays(d, f[2]);
  const day = Number(s.start.slice(8)); const m2 = addMonths(mk(d), f[1]), [y, mo] = m2.split("-").map(Number), dim = new Date(y, mo, 0).getDate(); return `${m2}-${String(Math.min(day, dim)).padStart(2, "0")}`; }
function scOccurrences(s, from, to){
  const out = []; let d = s.start, n = 0;
  while (d && d <= to && n < 600){ if (d >= from && (!s.end || d <= s.end)) out.push(d); d = scNext(s, d); n++; }
  return out;
}
/* every expected charge (scheduled first, then detected) between two dates */
function expectedAll(from, to){
  const hide = new Set((S.meta && S.meta.radarHide) || []), names = new Set(scList().map(s => normPayee(s.name)));
  const out = [];
  for (const s of scList()) for (const d of scOccurrences(s, from, to)) out.push({ sched: s.id, name: s.name, amount: Math.abs(s.amount), inflow: s.amount > 0, cat: s.cat, next: d });
  for (const r of radar()) if (!hide.has(r.key) && !names.has(normPayee(r.name)) && r.next >= from && r.next <= to) out.push(r);
  return out.sort((a, b) => a.next.localeCompare(b.next));
}
function openScheduleSheet(id, preset){
  const s0 = id ? scList().find(x => x.id === id) : null;
  const s = s0 ? { ...s0 } : { id: newId(), name: preset?.name || "", amount: preset?.amount != null ? -Math.abs(preset.amount) : 0, cat: preset?.cat || "", account: lastAccount(), freq: preset?.freq || "month", start: preset?.date || addDays(today(), 1), auto: true };
  const kind = s.amount > 0 ? "in" : "out";
  openSheet(`<h2>${s0 ? "Modifica pagamento programmato" : "Programma un pagamento"}</h2>
    <div class="seg" role="group" aria-label="Soldi in uscita o in entrata"><button data-act="scKind" data-v="out" aria-pressed="${kind === "out"}">Pagamento</button><button data-act="scKind" data-v="in" aria-pressed="${kind === "in"}">Entrate</button></div>
    <label class="f">Nome<input id="sc-name" value="${esc(s.name)}" placeholder="per es. Affitto, Netflix, Stipendio" autocomplete="off"></label>
    <div class="f2"><label class="f">Importo<input id="sc-amt" inputmode="decimal" value="${s.amount ? plain(Math.abs(s.amount)) : ""}" placeholder="0,00"></label>
    <label class="f">Ogni quanto<select id="sc-freq">${Object.entries(SC_FREQ).map(([k, v]) => `<option value="${k}" ${s.freq === k ? "selected" : ""}>${v[0]}</option>`).join("")}</select></label></div>
    <div class="f2"><label class="f">Prossima data<input id="sc-start" type="date" value="${s.start}"></label>
    <label class="f">Conto<select id="sc-acc">${accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${a.id === s.account ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label></div>
    <label class="f" id="sc-cat-w">Categoria<select id="sc-cat">${catOptions(s.cat, kind === "in")}</select></label>
    <label class="f">Fine (facoltativa)<input id="sc-end" type="date" value="${s.end || ""}"></label>
    <label class="f">Quel giorno<select id="sc-auto"><option value="1" ${s.auto ? "selected" : ""}>Aggiungilo al budget e avvisami</option><option value="ask" ${!s.auto && s.ask ? "selected" : ""}>Chiedimi prima di aggiungerlo</option><option value="0" ${!s.auto && !s.ask ? "selected" : ""}>Mostralo solo nel calendario</option></select></label>
    <div class="actions">${s0 ? `<button class="btn danger" data-act="scDel" data-id="${s.id}">Elimina</button>` : ""}<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="scSave" data-id="${s.id}" data-v="${kind}">Salva</button></div>`);
}
function scSave(id, kind){
  const name = $("#sc-name").value.trim(), amt = Math.abs(parseAmount($("#sc-amt").value)), start = $("#sc-start").value;
  if (!name){ toast("Dagli un nome"); return; } if (!amt){ toast("Inserisci l’importo"); return; } if (!start){ toast("Scegli la prossima data"); return; }
  const kd = document.querySelector('[data-act="scKind"][aria-pressed="true"]')?.dataset.v || kind;
  const s = { id, name, amount: kd === "in" ? amt : -amt, cat: $("#sc-cat").value || (kd === "in" ? "rta" : ""), account: $("#sc-acc").value, freq: $("#sc-freq").value, start, auto: $("#sc-auto").value === "1" }; if ($("#sc-auto").value === "ask") s.ask = true;
  if ($("#sc-end").value) s.end = $("#sc-end").value;
  if (kd === "out" && acct(s.account)?.onBudget && !s.cat){ toast("Scegli una categoria"); return; }
  const old = scList().find(x => x.id === id); if (old && old.done && old.start === s.start) s.done = old.done;
  else if (old && (s.auto || s.ask) && !old.auto && !old.ask && s.start < today()) s.done = addDays(today(), -1);           // switched on later: the past stays as it was
  const l = (S.meta.scheduled = S.meta.scheduled || []), i = l.findIndex(x => x.id === id);
  if (i > -1) l[i] = s; else l.push(s);
  save("meta"); closeSheet(); render(); toast(`${name} programmato · ${SC_FREQ[s.freq][0].toLowerCase()}`);
}
/* Already there, from the bank or by hand: the same amount, or the same name and nearly the same amount, within three days. */
const scThere = (s, d) => { const n = normPayee(s.name); return allTx().some(t => t.account === s.account && !t.xfer && Math.abs(daysBetween(t.date, d)) <= 3 && (t.amount === s.amount || (normPayee(t.payee || "") === n && Math.abs(t.amount - s.amount) <= Math.abs(s.amount) * .25))); };
function scPut(s, d, amount, n = 0){
  const tid = `s${s.id}-${d.replace(/-/g, "")}`, on = acct(s.account)?.onBudget;
  const t = { id: findTx(tid) ? newId() : tid, ts: Date.now() + n, date: d, account: s.account, amount, payee: s.name, cat: on ? (s.cat || (amount > 0 ? "rta" : null)) : null, cleared: false, memo: "Programmati", sched: s.id }; putTx(t); return t;
}
/* record due scheduled payments once, on or after their day; skip if the bank import already has it. The payment and its day make the entry's id,
   so two phones that open at the same moment write the same entry, not two. What was added stands on the overview until someone has seen it. */
function scRunDue(){
  if (!canEdit() || !S.meta || !scList().length) return;
  let made = 0, changed = false; const td = today();
  for (const s of scList()){
    if (!s.auto) continue;
    const from = s.done ? addDays(s.done, 1) : s.start;
    for (const d of scOccurrences(s, from, td)){ if (!scThere(s, d)) scPut(s, d, s.amount, made++); s.done = d; changed = true; }
  }
  if (changed) save("meta");
  if (made) render();
}
/* the payments that ask first: the oldest open day of each, up to a month back */
function scAsk(){
  const td = today(), out = [];
  for (const s of scList()) if (s.ask && !s.auto){ const from = s.done ? addDays(s.done, 1) : s.start, back = addDays(td, -31), d = scOccurrences(s, from > back ? from : back, td).find(x => !scThere(s, x)); if (d) out.push({ s, d }); }
  return out;
}
const scNews = () => allTx().filter(t => t.sched && !t.told && t.date >= addDays(today(), -10) && t.date <= today()).sort((x, y) => y.date.localeCompare(x.date));
const scDay = d => { const n = daysBetween(d, today()); return n === 0 ? "today" : n === 1 ? "yesterday" : `${ART("il", dShort(d))}`; };
function scCard(){
  if (!canEdit() || !accts().length) return ""; const ask = scAsk(), add = scNews(); if (!ask.length && !add.length) return "";
  const icon = id => cat(id) ? emo(cat(id)) : `<span class="emo" aria-hidden="true">📅</span>`, amt = a => `<b class="py-a${a > 0 ? " up" : ""}">${a > 0 ? "+" : ""}${money(a > 0 ? a : -a)}</b>`;
  return `<section class="panel py sc-n" aria-label="Pagamenti programmati"><div class="py-h"><span class="grow1"><h2 class="ov-h">${ask.length ? "Pagamenti programmati" : add.length === 1 ? "È stato aggiunto un pagamento programmato" : `Sono stati aggiunti ${add.length} pagamenti programmati`}</h2><span class="muted small">${ask.length ? `${ask.length} in attesa del tuo ok` : "Phoenix l’ha messo nel budget per te"}</span></span>${add.length ? `<button class="btn" data-act="scSeen">${ask.length ? "Visto" : "OK"}</button>` : ""}</div>
    ${ask.map(({ s, d }) => `<button class="py-r" data-act="scAskOpen" data-id="${esc(s.id)}" data-v="${d}">${icon(s.cat)}<span class="grow1"><b>${esc(s.name)}</b><span><em>${s.amount > 0 ? "È arrivato?" : "Lo aggiungo?"}</em> Scade ${scDay(d)}</span></span>${amt(s.amount)}</button>`).join("")}
    ${add.map(t => `<button class="py-r" data-act="scNewOpen" data-id="${esc(t.id)}">${icon(t.cat)}<span class="grow1"><b>${esc(t.payee)}</b><span>Aggiunto ${scDay(t.date)}, ${esc(acct(t.account)?.name || "")}</span></span>${amt(t.amount)}</button>`).join("")}</section>`;
}
const scTold = l => { const ms = new Set(); for (const t of l){ const f = findTx(t.id); if (f){ f.t.told = 1; ms.add("tx-" + f.m); } } if (ms.size) save(...ms); };
V26.scSeen = () => { scTold(scNews()); render(); };
V26.scNewOpen = id => {
  const t = findTx(id)?.t; if (!t) return; const s = scList().find(x => x.id === t.sched), v = t.amount < 0 && t.cat ? leftIn(t.cat, t.date) : null;
  openSheet(`<h2>${esc(t.payee)}, ${money(Math.abs(t.amount))}</h2><p>Phoenix l’ha aggiunto ${scDay(t.date)}${s ? `, perché l’hai programmato: ${esc(SC_FREQ[s.freq][0].toLowerCase())}` : ""}. Se l’avevi già inserito a mano, togli questo.</p>
    <div class="list"><div class="li"><span class="grow1 t">Conto</span><b>${esc(acct(t.account)?.name || "")}</b></div>${cat(t.cat) ? `<div class="li"><span class="grow1 t">Categoria</span><b>${esc(cat(t.cat).name)}</b></div>` : ""}${v == null ? "" : `<div class="li"><span class="grow1 t">Resta ora</span><b class="${v < 0 ? "down" : ""}">${money(v)}</b></div>`}</div>
    <div class="sc-x"><button class="btn sm" data-act="editTx" data-id="${esc(t.id)}">Modifica</button>${s ? `<button class="btn sm" data-act="scEdit" data-id="${esc(s.id)}">Modifica la programmazione</button>` : ""}</div>
    <div class="actions"><button class="btn" data-act="scOut" data-id="${esc(t.id)}">Toglilo</button><button class="btn primary" data-act="scOk" data-id="${esc(t.id)}">È giusto</button></div>`);
};
V26.scOk = id => { const f = findTx(id); if (f) scTold([f.t]); closeSheet(); render(); };
V26.scOut = id => { const f = findTx(id); if (!f) return; const t = { ...f.t }; removeTx(id); closeSheet(); render(); toastDo(`${t.payee} tolto`, "Annulla", () => { putTx({ ...t, told: 1 }); render(); }); };
V26.scAskOpen = (id, d) => {
  const s = scList().find(x => x.id === id); if (!s) return; const a = Math.abs(s.amount);
  openSheet(`<h2>${esc(s.name)}</h2><p>${s.amount > 0 ? `Scade ${scDay(d)}. È arrivato?` : `Scade ${scDay(d)}. È pagato?`}</p><label class="f">Importo<input id="sk-amt" inputmode="decimal" value="${plain(a)}"></label><div class="qa-left t-left" id="sk-left" aria-live="polite"></div>
    <div class="actions"><button class="btn" data-act="scSkip" data-id="${esc(id)}" data-v="${d}">Stavolta no</button><button class="btn primary" data-act="scYes" data-id="${esc(id)}" data-v="${d}">Aggiungi</button></div>`, el => { const i = el.querySelector("#sk-amt"), f = () => { $("#sk-left").innerHTML = s.amount < 0 && s.cat ? leftLine(s.cat, Math.abs(parseAmount(i.value)), d) : ""; }; i.addEventListener("input", f); f(); });
};
V26.scSkip = (id, d) => { const s = scList().find(x => x.id === id); if (s){ s.done = d; save("meta"); } closeSheet(); render(); toast("Saltato per questa volta"); };
V26.scYes = (id, d) => { const s = scList().find(x => x.id === id), c = Math.abs(parseAmount($("#sk-amt").value)); if (!s) return closeSheet(); if (!c) return toast("Inserisci l’importo"); const t = scPut(s, d, s.amount > 0 ? c : -c); t.told = 1; s.done = d; save("meta", "tx-" + mk(d)); closeSheet(); render(); toast(`${s.name} aggiunto, ${money(c)}`); };

/* ---------- search (magnifier, ⌘K / Ctrl+K, or "/") ---------- */
const QSW = { sel: 0, items: [] };
function qsItemsW(q){
  q = q.trim(); const Q = q.toLowerCase(), out = [];
  const pages = [["Panoramica", () => go("overview")], ["Budget", () => go("budget")], ["Conti", () => go("accounts")], ["Report delle spese", () => { S.report = "spending"; go("reports"); }], ["Calendario", () => { S.report = "cal"; go("reports"); }],
    ["Abbonamenti e pagamenti programmati", () => { S.report = "subs"; go("reports"); }], ["Lettere", () => { S.report = "letters"; go("reports"); }], ["Previsione ed “e se”", () => { S.report = "fc"; go("reports"); }], ["Patrimonio netto", () => { S.report = "nw"; go("reports"); }]];
  const acts = [["Aggiungi una transazione", () => openQuickAdd()], ["Programma un pagamento", () => openScheduleSheet()], ["Me lo posso permettere?", () => openAfford()], ["Importa un file", () => openImport()], ["Impostazioni", () => openSettings("")], ["Come funziona Phoenix", () => V26.gdOpen()], [hideOn() ? "Mostra gli importi" : "Nascondi gli importi", () => toggleHide()]];
  for (const [l, f] of pages) if (!Q || l.toLowerCase().includes(Q)) out.push({ g: "Vai a", h: `<span>${esc(l)}</span>`, run: f });
  if (!S.meta || !S.meta.settings) return out;
  for (const [l, f] of acts) if (Q && l.toLowerCase().includes(Q)) out.push({ g: "Azioni", h: `<span>${esc(l)}</span>`, run: f });
  if (!Q) return out;
  for (const c of cats()) if (c.name.toLowerCase().includes(Q)) out.push({ g: "Categorie", h: `${emo(c, true)}<span>${esc(c.name)}</span>${(() => { const r = budgetFor(curMonth()).rows[c.id]; return r ? `<span class="qs-r">restano ${money(r.available)}</span>` : ""; })()}`, run: () => { go("budget"); setTimeout(() => openCatSheet(c.id), 60); } });
  for (const a of accts()) if (a.name.toLowerCase().includes(Q)) out.push({ g: "Conti", h: `<span>${esc(a.name)}</span><span class="qs-r">${money(engine().bal[a.id] || 0)}</span>`, run: () => { location.hash = "accounts"; setTimeout(() => { S.account = a.id; render(); }, 30); } });
  for (const s of scList()) if (s.name.toLowerCase().includes(Q)) out.push({ g: "Programmati", h: `<span>${esc(s.name)}</span><span class="qs-r">${money(Math.abs(s.amount))} · ${esc(SC_FREQ[s.freq][0].toLowerCase())}</span>`, run: () => openScheduleSheet(s.id) });
  const num = /^[\d.,]+$/.test(q) ? Math.round(parseFloat(q.replace(/\./g, "").replace(",", ".")) * 100) : null;
  const tx = allTx().filter(t => { if (num != null && Math.abs(t.amount) === num) return true; if (num != null && Math.abs(Math.abs(t.amount) - num) <= 100 && num >= 1000) return true;
    const c = t.cat && cat(t.cat); return (t.payee || "").toLowerCase().includes(Q) || (t.memo || "").toLowerCase().includes(Q) || (c && c.name.toLowerCase().includes(Q)) || (isSplit(t) && catLabel(t).toLowerCase().includes(Q)); })
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25);
  for (const t of tx){ const c = t.cat && cat(t.cat);
    out.push({ g: "Transazioni", h: `<span class="qs-d">${esc(dateLabel(t.date))}</span><span class="qs-t">${esc(t.payee || (t.xfer ? "Giroconto" : c ? c.name : "—"))}${t.memo ? ` <span class="muted">· ${esc(t.memo)}</span>` : ""}</span><span class="qs-r ${t.amount > 0 ? "up" : ""}">${money(t.amount)}</span>`, run: () => openTxSheet(t) }); }
  return out;
}
function qsPaintW(){ const L = $("#qs-list"); if (!L) return; let g = "";
  L.innerHTML = QSW.items.length ? QSW.items.map((x, i) => { const hd = x.g !== g ? `<div class="qs-g">${(g = x.g)}</div>` : ""; return hd + `<div class="qs-i${i === QSW.sel ? " on" : ""}" role="option" aria-selected="${i === QSW.sel}" data-qi="${i}">${x.h}</div>`; }).join("")
    : `<p class="muted" style="padding:14px 16px;margin:0">Nessun risultato. Prova con un beneficiario, una categoria, una nota o un importo come 12,50.</p>`;
  const on = L.querySelector(".qs-i.on"); if (on) on.scrollIntoView({ block: "nearest" }); }
function qsOpenW(){
  if (S.mode === "auth" || document.getElementById("lk")) return;
  closeSheet();
  let o = $("#qs"); if (!o){ o = document.createElement("div"); o.id = "qs"; o.className = "qs"; o.innerHTML = `<div class="qs-box" role="dialog" aria-label="Cerca"><div class="qs-in-w"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.8"/><path d="m10.6 10.6 3.4 3.4"/></svg><input id="qs-in" placeholder="Cerca beneficiari, categorie, importi, pagine…" autocomplete="off" enterkeyhint="search"><kbd class="qs-k">esc</kbd></div><div id="qs-list" class="qs-list" role="listbox"></div></div>`; document.body.appendChild(o);
    const i = $("#qs-in");
    i.addEventListener("input", () => { QSW.sel = 0; QSW.items = qsItemsW(i.value); qsPaintW(); });
    i.addEventListener("keydown", e => { if (e.key === "ArrowDown"){ QSW.sel = Math.min(QSW.items.length - 1, QSW.sel + 1); qsPaintW(); e.preventDefault(); } else if (e.key === "ArrowUp"){ QSW.sel = Math.max(0, QSW.sel - 1); qsPaintW(); e.preventDefault(); } else if (e.key === "Enter"){ qsRunW(QSW.sel); e.preventDefault(); } else if (e.key === "Escape"){ qsCloseW(); } });
    $("#qs-list").addEventListener("click", e => { const r = e.target.closest("[data-qi]"); if (r) qsRunW(+r.dataset.qi); });
    o.addEventListener("mousedown", e => { if (e.target.id === "qs") qsCloseW(); });
    o.addEventListener("touchstart", e => { if (e.target.id === "qs") qsCloseW(); }, { passive: true }); }
  o.hidden = false; document.documentElement.classList.add("qs-on");
  const i = $("#qs-in"); i.value = ""; QSW.sel = 0; QSW.items = qsItemsW(""); qsPaintW(); i.focus(); setTimeout(() => { if (document.activeElement !== i) i.focus(); }, 30);
}
function qsCloseW(){ const o = $("#qs"); if (!o || o.hidden) return; o.hidden = true; document.documentElement.classList.remove("qs-on"); }
function qsRunW(i){ const x = QSW.items[i]; qsCloseW(); if (x) x.run(); }
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k"){ e.preventDefault(); const o = $("#qs"); o && !o.hidden ? qsCloseW() : qsOpenW(); return; }
  const a = document.activeElement; if (e.key === "/" && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) && !e.metaKey && !e.ctrlKey && !$(".sheet")){ e.preventDefault(); qsOpenW(); }
});

/* ---------- letters as reports ---------- */
function rpBars(labels, vals, hiIdx){
  const max = Math.max(1, ...vals);
  return `<div class="rp-bars" role="img" aria-label="${esc(labels.map((l, i) => `${l} ${money(vals[i])}`).join(", "))}">${vals.map((v, i) => `<div class="rp-bar${i === hiIdx ? " hi" : ""}"><span class="rp-v">${v ? compact(v) : "—"}</span><i style="height:${Math.max(2, Math.round(v / max * 100))}%"></i><span class="rp-l">${esc(labels[i])}</span></div>`).join("")}</div>`;
}
function rpPill(d, usual){ if (!usual) return `<span class="muted small">nuovo</span>`; const p = Math.round(d / usual * 100); if (Math.abs(p) < 5) return `<span class="rp-flat">≈</span>`;
  return `<span class="rp-pill ${d > 0 ? "dn" : "up"}">${d > 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`; }
function letterReport(kind, back = 0){
  const L = buildLetter(kind, back), P = letterPeriod(kind, back), KL = { weekly: "Report della settimana", monthly: "Report del mese", quarterly: "Report del trimestre" };
  const ev = kind === "weekly" ? new Set(everydayCats().map(c => c.id)) : null;
  const firstDay = spendTx().reduce((m, t) => t.date < m ? t.date : m, "9999");
  const prevP = prevPeriods(kind, P, kind === "weekly" ? 6 : 4).filter(p => p.from >= firstDay);
  const now = spendByCatBetween(P.from, P.to), usualC = {};
  prevP.forEach(p => { const o = spendByCatBetween(p.from, p.to); for (const k in o) usualC[k] = (usualC[k] || 0) + o[k] / prevP.length; });
  const allSpent = Object.values(now).reduce((a, b) => a + b, 0), income = incomeBetween(P.from, P.to), kept = income - allSpent;
  const rowsC = Object.keys({ ...now, ...usualC }).filter(k => cat(k)).map(k => ({ c: cat(k), now: now[k] || 0, usual: Math.round(usualC[k] || 0) })).filter(r => kind === "weekly" ? r.now > 0 : (r.now || r.usual)).sort((a, b) => b.now - a.now).slice(0, 10);
  // the chart: days of the week, weeks of the month, months of the quarter
  let labels = [], vals = [];
  if (kind === "weekly"){ for (let i = 0; i < 7; i++){ const d = addDays(P.from, i); labels.push(new Date(d + "T12:00:00").toLocaleDateString(locale(), { weekday: "short" })); vals.push(spendBetween(d, d)); } }
  else if (kind === "monthly"){ let d = P.from, w = 1; while (d <= P.to){ const e = addDays(d, 6) > P.to ? P.to : addDays(d, 6); labels.push(`${Number(d.slice(8))}–${Number(e.slice(8))}`); vals.push(spendBetween(d, e)); d = addDays(e, 1); w++; } }
  else for (const m of P.months){ labels.push(monthLabel(m, true)); vals.push(spendBetween(m + "-01", m + "-31")); }
  const ed = canEdit(), steps = back ? [] : letterSteps(kind, P), nm = stepMonth(), come = kind === "weekly" || back ? [] : comingIn(nm), well = wentWell(L, steps), lesson = letterLesson(L), teach = Object.keys(letterRead()).filter(k => /\|m/.test(k)).length < 3;
  const big = spendTx().filter(t => t.date >= P.from && t.date <= P.to && t.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, 5);
  const vsU = L.once ? `${money(L.base)} senza le una tantum` : L.usual ? `${L.spent >= L.usual ? "▲" : "▼"} ${money(Math.abs(L.spent - L.usual))} rispetto a ${PW[kind].usual}` : "";
  const tiles = kind === "weekly" ? [["Spese quotidiane", money(L.spent), vsU], ["Tutte le spese", money(allSpent), "bollette incluse"]] : [["Speso", money(allSpent), vsU]];
  if (kind !== "weekly") tiles.push(["Entrate", money(income), ""], ["Messi da parte", money(kept), income ? `${ART("il", Math.round(kept / income * 100))}% delle entrate` : ""]);
  else { const s = safeToSpend(); tiles.push(["Puoi spendere ora", s.perDay == null ? "—" : money(s.perDay) + say("/giorno"), `${s.left} giorni ${payEnds() ? `a fine mese` : `allo stipendio`}`]); }
  if (kind === "quarterly" && P.from >= firstDay){ const a = netWorthAt(addMonths(mk(P.from), -1)), b = netWorthAt(mk(P.to)); tiles.push(["Patrimonio netto", money(b), `${b >= a ? "▲" : "▼"} ${money(Math.abs(b - a))}`]); }
  const sec = (t, body) => body ? `<section class="rp-sec"><h3>${t}</h3>${body}</section>` : "";
  const up = kind === "weekly" ? expectedAll(today(), addDays(today(), 6)) : [];
  const B = kind === "monthly" && P.m ? budgetFor(P.m) : null, R = radar();
  const goals = kind !== "weekly" ? goalCats().map(c => ({ c, e: goalEta(c) })).filter(x => x.e && !x.e.done) : [];
  return `<div class="rp">
    <span class="clabel">${KL[kind]} · ${esc(L.label)}</span><h2 class="rp-h">${esc(L.head)}</h2>
    <div class="rp-tiles">${tiles.map(([l, v, s]) => `<div class="rp-tile"><span class="clabel">${l}</span><b>${v}</b>${s ? `<span class="muted small">${s}</span>` : ""}</div>`).join("")}</div>
    ${well || lesson ? `<div class="lr-n">${well ? `<p><b>${esc(well)}</b></p>` : ""}${lesson ? `<p>${esc(lesson)}</p>` : ""}</div>` : ""}
    ${back ? "" : sec(kind === "weekly" ? "Cosa fare questa settimana" : `Cosa fare per ${esc(monthOnly(nm))}`, steps.length ? `<div class="lr-l">${steps.map(x => stepRow(x, ed)).join("")}</div>` : `<p class="ltr-p" style="margin:0">Niente da cambiare. Continua così.</p>`)}
    ${come.length ? `<div class="lr-c">${sec(`In arrivo ${ART("a", esc(monthOnly(nm)))}, oltre al solito`, comingList(come, ed))}</div>` : ""}
    ${sec(kind === "weekly" ? "Giorno per giorno" : kind === "monthly" ? "Settimana per settimana" : "Mese per mese", rpBars(labels, vals, vals.indexOf(Math.max(...vals))))}
    ${sec("Dove sono andati", rowsC.length ? `<table class="ptable rp-t"><thead><tr><th>Categoria</th><th style="text-align:right">${kind === "weekly" ? "Questa settimana" : kind === "monthly" ? "Questo mese" : "Questo trimestre"}</th><th style="text-align:right">Di solito</th><th style="text-align:right">Variazione</th></tr></thead><tbody>${rowsC.map(r => `<tr${ev && !ev.has(r.c.id) ? ' class="rp-dim"' : ""}><td>${emo(r.c, true)}${esc(r.c.name)}</td><td style="text-align:right">${money(r.now)}</td><td style="text-align:right" class="muted">${r.usual ? money(r.usual) : "—"}</td><td style="text-align:right">${ev && !ev.has(r.c.id) ? '<span class="rp-flat">—</span>' : rpPill(r.now - r.usual, r.usual)}</td></tr>`).join("")}</tbody></table>${ev ? `<p class="muted small" style="margin:6px 0 0">Le settimane si confrontano solo sulle categorie quotidiane; le righe più chiare sono bollette e altri costi che non arrivano ogni settimana.</p>` : ""}` : `<p class="muted">Nessuna spesa in questo periodo.</p>`)}
    ${sec("Gli acquisti più grandi", big.length ? kind === "weekly" ? `<div class="list">${big.map(t => txRow(t, null)).join("")}</div>` : `<div class="list hb-l">${big.map(t => `<div class="li"><span class="grow1"><span class="t">${esc(t.payee || t.memo || catLabel(t))}</span><span class="s">${esc(dShort(t.date))}, ${esc(catLabel(t))}</span></span><b>${money(-t.amount)}</b><button class="lr-o" data-act="lrOnce" data-id="${esc(onceKey(t))}" aria-pressed="${isOnce(t)}" ${ed ? "" : "disabled"}>Una tantum</button></div>`).join("")}</div><p class="muted small" style="margin:8px 0 0">Tocca “Una tantum” su ciò che non torna ogni mese. Phoenix lo esclude quando dice quanto spendi di solito, qui e nei prossimi 90 giorni.</p>` : "")}
    ${kind === "weekly" ? sec("In arrivo nei prossimi 7 giorni", up.length ? `<div class="list">${up.map(x => `<div class="li"><span class="grow1"><span class="t">${esc(x.name)}</span><span class="s">${esc(dateLabel(x.next))}${x.sched ? " · programmato" : " · previsto"}</span></span><b class="${x.inflow ? "up" : ""}">${x.inflow ? "+" : ""}${money(x.amount)}</b></div>`).join("")}</div>` : `<p class="muted" style="margin:0">Niente di programmato o previsto.</p>`) : ""}
    ${B ? sec("Fine del mese", `<p class="ltr-p" style="margin:0 0 6px">${B.overspent.length ? `Oltre il budget: ${B.overspent.map(c => `<b>${esc(c.name)}</b> ${money(-B.rows[c.id].available)}`).join(", ")}.` : "Nessuna categoria oltre il budget."} ${B.underfunded ? `Alle categorie mancano ancora <b>${money(B.underfunded)}</b>.` : "Ogni categoria ha avuto quanto serviva."}</p>`) : ""}
    ${kind !== "weekly" ? sec("Abbonamenti e bollette ricorrenti", R.length || scList().length ? `<p class="ltr-p" style="margin:0">Trovati circa <b>${money(Math.round((R.reduce((s, x) => s + x.yearly, 0)) / 12))}</b> al mese di spese ricorrenti${scList().length ? `, più ${scList().length} ${scList().length === 1 ? `pagamento programmato` : `pagamenti programmati`}` : ""}.${R.filter(x => x.rise).length ? ` Aumenti di prezzo: ${R.filter(x => x.rise).map(x => `${esc(x.name)} +${money(x.rise)}`).join(", ")}.` : ""}</p>` : "") : ""}
    ${goals.length ? sec("Obiettivi", goals.map(x => `<p class="ltr-p" style="margin:0 0 6px"><b>${esc(x.c.name)}</b>${x.e.perMonth ? ` : con ${money(x.e.perMonth)} al mese, ci arrivi verso <b>${esc(monthLabel(x.e.month))}</b>` : " : ultimamente niente da parte"}.</p>`).join("")) : ""}
    ${kind === "quarterly" && L.para.length ? sec("In breve", L.para.map(p => `<p class="ltr-p">${p}</p>`).join("")) : ""}
    ${kind === "weekly" ? "" : `<details class="hb-d" ${teach ? "open" : ""}><summary>Come leggere questi numeri</summary><dl class="lr-d"><dt>Di solito</dt><dd>Il valore centrale dei periodi precedenti. Un mese strano non lo cambia.</dd><dt>Una tantum</dt><dd>Spese grosse, diverse dal resto della categoria, come una riparazione o un volo. Sono soldi veri, ma non dicono nulla delle tue abitudini.</dd><dt>Messi da parte</dt><dd>Entrate meno uscite. Sopra lo zero hai fatto un passo avanti. Sotto, hai usato una parte dei risparmi.</dd><dt>Da parte in una categoria</dt><dd>Soldi che hanno già uno scopo. Se una categoria sfora, prende soldi da un’altra: decidi quale, prima che succeda.</dd></dl></details>`}
    <p class="muted small">Scritta su questo dispositivo con i numeri del tuo piano. Non viene inviato niente.</p></div>`;
}

/* ================= v2.6: 90-day radar (r9-), payday plan (pp-), goals (go-), essential or optional (es-),
   refunds and duplicates (td-), renewals (rn-), life events (le-), what to do now (nx-) =================
   All of it is worked out on this device from the plan already loaded. */
const ordinal = n => LANG !== "en" ? String(n) : n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const dayLong = d => new Date(d + "T12:00:00").toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }).replace(PT_DOT, "");
const dShort = d => new Date(d + "T12:00:00").toLocaleDateString(locale(), { day: "numeric", month: "short" }).replace(PT_DOT, "");      // near dates need no year
const dimOf = m => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };
const cached = (k, f) => { engine(); if (S["_" + k] && S["_" + k].k === CACHE) return S["_" + k].v; const v = f(); S["_" + k] = { k: CACHE, v }; return v; };
const fullMonths = n => { const E = engine(), out = []; for (let k = 1; k <= 36 && out.length < n; k++){ const m = addMonths(curMonth(), -k); if (m < E.first) break; const f = monthFlows(m); if (f.inn || f.out) out.push(m); } return out; };

/* ---------- 90-day radar ---------- */
function flowAccts(){
  const on = accts().filter(a => a.onBudget && !a.closed), pick = S.meta?.settings?.flowAcc;
  if (pick && on.some(a => pick.includes(a.id))) return on.filter(a => pick.includes(a.id));
  const d = on.filter(a => a.type !== "savings"); return d.length ? d : on;
}
const flowFloor = () => S.meta?.settings?.floor ?? 50000;
/* ---------- paydays ----------
   settings.pays: [{ id, name, freq: month | twice | 2w | week, days: [27], on: "2027-01-08", amount, next, payee, since }], set by the person.
   Without it Phoenix guesses from the biggest income of each month (salaryGuess) and says that it's a guess.
   Phoenix plans in calendar months, because rent and bills do. A monthly pay says which month it's for: next = the one after it lands, as for a
   pay on the 27th. Pays that come more often fill this month first, then the next one. */
const PAY_N = { month: 1, twice: 2, "2w": 2, week: 4 }, PAY_ADJ = /reconcil|adjust|balance correction|rettific|ajuste|corre[cç]/i;
const incomes = () => cached("inc", () => Object.keys(S.tx).filter(m => m >= addMonths(curMonth(), -8)).flatMap(m => S.tx[m] || []).flatMap(legs).filter(t => t.cat === "rta" && !t.start && t.amount > 0 && acct(t.account)?.onBudget && !PAY_ADJ.test(t.payee || "")));
/* Regular pay, found from the history: the biggest income of each month, when it is steady. */
function salaryGuess(){ return cached("sal", () => {
  const ms = fullMonths(5), best = [];
  for (const m of ms){ const l = incomes().filter(t => mk(t.date) === m).sort((a, b) => b.amount - a.amount)[0]; if (l) best.push(l); }
  if (best.length < 2 || best.length < ms.length * .6) return null;
  const amt = median(best.map(t => t.amount)), near = best.filter(t => Math.abs(t.amount - amt) <= amt * .35);
  if (near.length < Math.max(2, best.length * .6)) return null;
  return { amount: Math.round(median(near.map(t => t.amount))), day: Math.round(median(near.map(t => Number(t.date.slice(8))))), name: near[0].payee || say("Stipendio"), n: near.length };
}); }
function pays(){ return cached("pays", () => {
  const s = S.meta?.settings || {}; if (s.pays) return s.pays;
  const g = salaryGuess(), d = payday(); if (d === 1 && !g) return []; const day = d > 1 ? d : g.day;
  return [{ id: "guess", guess: 1, name: g?.name || say("Stipendio"), freq: "month", days: [day], amount: g?.amount || s.pay || 0, next: day >= 20 }];
}); }
function payDates(p, from, to){
  const out = []; if (p.freq === "week" || p.freq === "2w"){ const st = p.freq === "week" ? 7 : 14; if (!p.on) return out; let d = addDays(p.on, Math.ceil(daysBetween(p.on, from) / st) * st); for (let i = 0; d <= to && i < 90; i++){ out.push(d); d = addDays(d, st); } return out; }
  for (let m = mk(from); m <= mk(to); m = addMonths(m, 1)) for (const x of (p.days || []).slice().sort((a, b) => a - b)){ const d = `${m}-${pad(Math.min(x, dimOf(m)))}`; if (d >= from && d <= to && !out.includes(d)) out.push(d); }
  return out;
}
/* Which incomes were this pay: near its day (it comes early at weekends), from the same payer if one was picked, closest to the usual amount. */
function payHits(p){ return cached("hit" + JSON.stringify(p), () => {
  const w = { month: 6, twice: 5, "2w": 4, week: 2 }[p.freq] || 6, pool = incomes().filter(t => (!p.payee || normPayee(t.payee) === p.payee) && (!p.amount || t.amount >= p.amount * .5)), used = new Set(), out = [];
  for (const d of payDates(p, addDays(today(), -240), addDays(today(), w))){ const t = pool.filter(t => !used.has(t.id) && Math.abs(daysBetween(d, t.date)) <= w).sort((a, b) => p.amount ? Math.abs(a.amount - p.amount) - Math.abs(b.amount - p.amount) : b.amount - a.amount)[0]; if (t){ used.add(t.id); out.push({ d, t }); } }
  return out; }); }
/* What to expect: the average of the last three, so small changes are followed. A 13th or a bonus (more than a third off) isn't. */
function payAmt(p){ if (p.guess) return p.amount; const l = payHits(p).map(h => h.t.amount).filter(a => !p.amount || Math.abs(a - p.amount) <= p.amount * .35).slice(-3); return l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : p.amount || 0; }
/* Still to come, up to a day. One that's a few days late is expected tomorrow. */
function payEvents(to){ const td = today(), out = []; for (const p of pays()){ const a = payAmt(p); if (!a) continue; const got = new Set(payHits(p).map(h => h.d)), since = p.since || S.meta.settings.created || "";
  for (const d of payDates(p, addDays(td, -5), to)) if (!got.has(d) && (d > td || d > since)) out.push({ d: d <= td ? addDays(td, 1) : d, p, a }); } return out; }
function payLanded(){ let b = null; for (const p of pays()) for (const h of payHits(p)){ const n = daysBetween(h.t.date, today()); if (n >= 0 && n <= 10 && (!b || h.t.date > b.t.date)) b = { ...h, p }; } return b; }
/* What was earned for a month: a pay on 27 December that's for January counts in January. */
function earnedFor(m){ let v = incomeOf(m); for (const p of pays()) if (!p.guess && p.freq === "month" && p.next) for (const h of payHits(p)){ const a = mk(h.t.date), f = addMonths(mk(h.d), 1); if (a === m && f > m) v -= h.t.amount; else if (a < m && f === m) v += h.t.amount; } return v; }
/* The day this month's money has to last until: the end of the month, or an earlier pay that's also for this month. */
function payUntil(){ return cached("until", () => { const td = today(), end = addMonths(curMonth(), 1) + "-01"; let d = end;
  for (const p of pays()){ if (p.freq === "month" && p.next || p.guess && payday() === 1) continue; const got = new Set(payHits(p).map(h => h.d)), n = payDates(p, addDays(td, 1), end).find(x => x < end && !got.has(x)); if (n && n < d) d = n; }
  return { d, pay: d < end }; }); }
const payEnds = () => payUntil().pay, daysToPayday = () => daysBetween(today(), payUntil().d);                  // days the money has to last, today included
const payOrd = d => d >= 31 ? say("l’ultimo giorno del mese") : `${ART("il", ordDay(d))}`;
function payWhen(p){ const D = p.days || []; if (p.freq === "month") return D[0] ? `Arriva ${payOrd(D[0])}` : "Ancora nessun giorno"; if (p.freq === "twice") return `Arriva ${payOrd(D[0])} e ${payOrd(D[1] || D[0])}`; const n = payDates(p, addDays(today(), 1), addDays(today(), 15))[0]; return `${p.freq === "week" ? "Ogni settimana" : "Ogni due settimane"}${n ? `, la prossima volta il ${dShort(n)}` : ""}`; }
const payFor = p => p.freq === "month" ? p.next ? "per il mese dopo" : "per lo stesso mese" : "copre prima questo mese";
function payLine(){ const l = S.meta.settings.pays; if (l) return !l.length ? "nessuna entrata regolare" : l.length > 1 ? `${l.length} entrate regolari` : l[0].freq === "month" ? `stipendio ${payOrd(l[0].days[0])}` : l[0].freq === "twice" ? "stipendio due volte al mese" : l[0].freq === "week" ? "stipendio ogni settimana" : "stipendio ogni due settimane"; const p = pays()[0]; return p ? `stipendio circa ${payOrd(p.days[0])}` : "entrate regolari da impostare"; }

/* The fields that say when money comes, the same in the setup and in the settings. v: { freq, d1, d2, on, next } */
const PAY_F = [["month", "Una volta al mese"], ["twice", "Due volte al mese"], ["2w", "Ogni due settimane"], ["week", "Ogni settimana"]];
const monthOnly = m => new Date(m + "-15T12:00:00").toLocaleDateString(locale(), { month: "long" });
const payNext = v => v.next == null ? Number(v.d1) >= 20 : !!v.next;
function payFields(v){
  const day = (id, l, x) => `<label class="f">${l}<select id="${id}"><option value="">Scegli un giorno</option>${Array.from({ length: 30 }, (_, i) => i + 1).concat(31).map(d => `<option value="${d}" ${d === Number(x) ? "selected" : ""}>${d === 31 ? "L’ultimo giorno" : `Giorno ${ordDay(d)}`}</option>`).join("")}</select></label>`;
  return `<div class="f2"><label class="f">Ogni quanto<select id="pd-f">${PAY_F.map(([k, l]) => `<option value="${k}" ${k === v.freq ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    ${v.freq === "month" ? day("pd-1", "Che giorno", v.d1) : v.freq === "twice" ? day("pd-1", "Primo giorno", v.d1) : `<label class="f">La prossima volta<input id="pd-o" type="date" value="${esc(v.on || "")}"></label>`}</div>${v.freq === "twice" ? `<div class="f2">${day("pd-2", "Secondo giorno", v.d2)}</div>` : ""}
    ${v.freq === "month" ? `<div class="pd-n"><span class="pd-l">Ti serve per</span><div class="seg" role="group" aria-label="Ti serve per"><button type="button" data-act="pdNext" data-v="0" aria-pressed="${!payNext(v)}">Lo stesso mese</button><button type="button" data-act="pdNext" data-v="1" aria-pressed="${payNext(v)}">Il mese dopo</button></div><p class="muted small pd-x">Quello che arriva ${ART("a", monthOnly(curMonth()))} serve per ${monthOnly(addMonths(curMonth(), payNext(v) ? 1 : 0))}.</p></div>`
      : `<p class="muted small pd-h">${v.freq === "twice" ? "Ogni entrata copre prima questo mese, poi il prossimo." : `Phoenix conta ${PAY_N[v.freq]} entrate al mese. In alcuni mesi ce n’è una in più: quella è un extra.`}</p>`}`;
}
function payRead(v){ for (const [k, i] of [["freq", "#pd-f"], ["d1", "#pd-1"], ["d2", "#pd-2"], ["on", "#pd-o"]]) if ($(i)) v[k] = $(i).value; return v; }
const payDays = v => v.freq === "month" ? v.d1 ? [Number(v.d1)] : [] : v.freq === "twice" ? [v.d1, v.d2].filter(Boolean).map(Number).sort((a, b) => a - b) : [], payOk = v => v.freq === "month" ? !!v.d1 : v.freq === "twice" ? !!v.d1 && !!v.d2 && v.d1 !== v.d2 : !!v.on;
const payMake = (v, o) => ({ ...o, freq: v.freq, ...(payDays(v).length ? { days: payDays(v) } : {}), ...(v.freq === "2w" || v.freq === "week" ? { on: v.on } : {}), ...(v.freq === "month" ? { next: payNext(v) } : {}), since: today() });
let PD = null;
V26.pdOpen = () => { const l = pays(), set = !!S.meta.settings.pays, ed = canEdit(); PD = null;
  openSheet(`<h2>Quando arrivano i soldi</h2>${l.length ? `${set ? "" : `<div class="banner"><span>Phoenix lo ha dedotto dal tuo storico. Tocca per correggerlo.</span></div>`}<div class="list">${l.map(p => `<button class="li" data-act="pdEdit" data-id="${p.id}" ${ed ? "" : "disabled"}><span class="grow1"><span class="t">${esc(p.name)}</span><span class="s">${esc(payWhen(p))}, ${payFor(p)}</span></span><b class="up">${payAmt(p) ? `circa ${moneyR(payAmt(p))}` : "–"}</b></button>`).join("")}</div>` : `<p style="margin-top:-6px">Di’ quando arrivano i soldi: Phoenix sa cosa aspettarsi e per quale mese.</p>`}
    <p class="muted small" style="margin-top:14px">Il tuo budget va dal 1° all’ultimo giorno del mese, come affitto e bollette. Quello che arriva a fine mese può servire per il mese dopo: lo scegli per ogni entrata.</p>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button>${ed ? `<button class="btn primary" data-act="pdEdit">${l.length ? "Aggiungi un’altra entrata" : "Aggiungi un’entrata"}</button>` : ""}</div>`); };
V26.pdEdit = id => { if (!canEdit()) return; const p = id && pays().find(x => x.id === id), g = p?.guess;
  PD = { id: g ? "" : id || "", first: !!g, name: p?.name || (pays().length ? "" : say("Stipendio")), amount: p ? plain(g ? payAmt(p) : payHits(p).length ? payAmt(p) : p.amount) : "", freq: p?.freq || "month", d1: p?.days?.[0] || "", d2: p?.days?.[1] || "", on: p?.on || "", next: p ? p.next : null, payee: p?.payee || "" }; pdPaint(); };
function pdPaint(){
  const from = [...new Map(incomes().filter(t => t.payee).map(t => [normPayee(t.payee), t.payee])).entries()].slice(0, 30), v = PD, old = v.id ? S.meta.settings.pays.find(p => p.id === v.id) : null, last = old ? payHits(old).slice(-3).reverse() : [], y = document.querySelector(".sheet")?.scrollTop || 0;
  openSheet(`<h2>${v.id || v.first ? "La tua entrata" : "Aggiungi un’entrata"}</h2><div class="f2"><label class="f">Nome<input id="pd-w" value="${esc(v.name)}" autocomplete="off" maxlength="40" placeholder="Stipendio"></label><label class="f">${v.freq === "month" ? "Importo abituale" : "Importo abituale ogni volta"}<input id="pd-a" inputmode="decimal" autocomplete="off" value="${esc(v.amount)}" placeholder="0,00"></label></div>
    <p class="muted small pd-h">Se cambia un po’ di volta in volta, Phoenix segue le ultime tre.</p>${payFields(v)}
    ${from.length > 1 || v.payee ? `<label class="f">Pagato da<select id="pd-p"><option value="">Chiunque</option>${from.map(([k, n]) => `<option value="${esc(k)}" ${k === v.payee ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>` : ""}
    ${last.length ? `<p class="muted small">Le ultime: ${last.map(h => `${esc(dShort(h.t.date))} ${money(h.t.amount)}`).join(", ")}</p>` : ""}
    <div class="actions">${v.id ? `<button class="btn danger" data-act="pdDel" style="margin-right:auto">Rimuovi</button>` : ""}<button class="btn" data-act="pdOpen">Indietro</button><button class="btn primary" data-act="pdSave">Salva</button></div>`);
  const s = document.querySelector(".sheet"); if (s) s.scrollTop = y;
}
function pdKeep(){ payRead(PD); if ($("#pd-w")) PD.name = $("#pd-w").value; if ($("#pd-a")) PD.amount = $("#pd-a").value; if ($("#pd-p")) PD.payee = $("#pd-p").value; }
document.addEventListener("change", e => { if (e.target.id !== "pd-f" && e.target.id !== "pd-1") return; if (OB && $("#ob-i")){ obKeep(); obStay(); } else if (PD && $("#pd-w")){ pdKeep(); pdPaint(); } });
V26.pdNext = (id, v) => { if (OB && $("#ob-i")){ obKeep(); OB.pd.next = v === "1"; obStay(); } else if (PD){ pdKeep(); PD.next = v === "1"; pdPaint(); } };
V26.pdSave = () => { pdKeep(); const v = PD, a = Math.abs(parseAmount(v.amount)); if (!payOk(v)){ toast(v.freq === "month" ? "Scegli il giorno" : v.freq === "twice" ? "Scegli due giorni diversi" : "Scegli la prossima data"); return; } if (!a){ toast("Scrivi l’importo abituale"); return; }
  const s = S.meta.settings, p = payMake(v, { id: v.id || newId(), name: v.name.trim() || say("Stipendio"), amount: a, ...(v.payee ? { payee: v.payee } : {}) }), l = (s.pays || []).slice(), i = l.findIndex(x => x.id === v.id); if (i >= 0) l[i] = p; else l.push(p);
  s.pays = l; s.payday = l.find(x => x.freq === "month")?.days[0] > 28 ? 28 : l.find(x => x.freq === "month")?.days[0] || 1; save("meta"); invalidate(); render(); V26.pdOpen(); commit("Entrata salvata"); };
V26.pdDel = () => { const s = S.meta.settings; s.pays = s.pays.filter(p => p.id !== PD.id); save("meta"); invalidate(); render(); V26.pdOpen(); commit("Entrata tolta"); };
function radarRepeats(from, to){
  const hide = new Set(S.meta?.radarHide || []), names = new Set(scList().map(s => normPayee(s.name))), out = [];
  for (const r of radar()){
    if (hide.has(r.key) || names.has(normPayee(r.name)) || scList().some(s => scSame(s, r))) continue;
    const day = Number(r.next.slice(8)); let d = r.next, n = 0;
    while (d <= to && n++ < 60){
      if (d >= from) out.push({ name: r.name, amount: r.amount, cat: r.cat, next: d, cadence: r.cadence });
      const step = { month: 1, quarter: 3, year: 12 }[r.cadence];
      if (step){ const m = addMonths(mk(d), step); d = `${m}-${pad(Math.min(day, dimOf(m)))}`; } else d = addDays(d, 7);
    }
  }
  return out;
}
/* ---------- what you usually spend (hb-): the realistic part of the next 90 days ----------
   From full months only. Kept apart, because each says something different about the months to come:
   · regular charges and scheduled payments: placed on their own day
   · what you usually spend in each category: spread over the days you usually spend it, or on its day if it comes about once a month (gym)
   · one-offs: big and unlike anything else in their category. Left out of what's usual; what they cost in a normal quarter is counted as "one-offs"
   · charges that stopped (an old rent): not counted at all */
const radKey = t => normPayee(t.payee) || normPayee(t.memo) || "~" + t.cat + "|" + Math.round(-t.amount / 100);
const scSame = (s, t) => s.amount < 0 && s.freq !== "once" && s.cat === t.cat && Math.abs(-s.amount - Math.abs(t.amount)) <= Math.abs(t.amount) * (Math.abs(t.amount) >= 10000 ? .15 : .02);
/* What comes back every week at the same price is mostly the weekly shop, so it counts as usual spending, on its weekday.
   1: placed by the radar or the schedule, 2: a regular charge that stopped, 0: anything else */
function isRegular(t){
  const R = cached("regs", () => { radar(); const hide = new Set(S.meta?.radarHide || []); return { on: new Map(radar().filter(r => r.cadence !== "week" && !hide.has(r.key)).map(r => [r.key, r.amount])), off: S._radar.gone, names: new Set(scList().filter(s => s.freq !== "once").map(s => normPayee(s.name))) }; });
  const k = radKey(t), a = -t.amount; if (t.amount >= 0) return 0;
  if (t.sched || R.names.has(normPayee(t.payee)) && t.payee || scList().some(s => scSame(s, t))) return 1;
  return R.on.has(k) && Math.abs(a - R.on.get(k)) <= R.on.get(k) * .5 ? 1 : R.off.has(k) ? 2 : 0;
}
const onceKey = t => t.id + "|" + (t.leg || 0);
/* One-offs of the last 13 months. t.once is the person's own word: 1 it was, 0 it wasn't. */
function onces(){ return cached("once", () => {
  const since = addDays(today(), -400), all = spendTx().filter(t => t.date >= since && t.amount < 0), out = new Set(all.filter(t => t.once === 1).map(onceKey));
  const ms = fullMonths(12); if (ms.length < 3) return out;                                    // too early to know what's usual
  const mid = median(ms.map(m => spendBetween(m + "-01", m + "-31"))), min = Math.max(5000, Math.round(mid * .04)), by = {};
  for (const t of all) (by[t.cat] = by[t.cat] || []).push(t);
  for (const k in by){
    const l = by[k], c = cat(k), plan = ["monthly", "setaside"].includes(c.target?.type) ? c.target.amount : 0, one = median(l.map(t => -t.amount)), per = {}; l.forEach(t => per[mk(t.date)] = (per[mk(t.date)] || 0) - t.amount);
    const month = median(ms.map(m => per[m] || 0)), often = new Set(l.filter(t => -t.amount <= mid).map(t => mk(t.date))).size >= ms.length * .6;             // a category that's used most months, or one that's only there for the odd thing
    for (const t of l){ const a = -t.amount; if (t.once != null || a < min || plan >= a * .8 || c.target?.type === "setaside" && a <= plan * 13 || a < month * 1.5 || often && l.length >= 5 && a < one * 3 || isRegular(t)) continue;
      const alike = l.filter(x => x !== t && Math.abs(-x.amount - a) <= a * .35), p = normPayee(t.payee);
      if ((often || !p) && alike.length >= 2 || p && alike.some(x => normPayee(x.payee) === p && Math.abs(daysBetween(x.date, t.date)) < 200)) continue;
      out.add(onceKey(t)); }
  }
  return out; }); }
const isOnce = t => onces().has(onceKey(t));
/* The full months, newest first: what each category cost without regular charges and one-offs, and the one-offs themselves. */
function pastMonths(){ return cached("past", () => { const ms = fullMonths(15), V = Object.fromEntries(ms.map(m => [m, { m, by: {}, sum: 0, once: 0 }])), mid = median(ms.map(m => spendBetween(m + "-01", m + "-31")));
  for (const t of spendTx()){ const v = V[mk(t.date)]; if (!v || isRegular(t)) continue; if (isOnce(t)){ if (-t.amount <= mid) v.once -= t.amount; continue; }      // more than a whole month's spending (a deposit, a car): no guide to the next 90 days
    (v.by[t.cat] = v.by[t.cat] || []).push(t); v.sum -= t.amount; }
  return ms.map(m => V[m]); }); }
/* How far back to look: what the person picked, or the length that would have been closest for the last three months. */
function lookBack(){ return cached("look", () => { const V = pastMonths(), have = V.length, avg = l => l.reduce((s, v) => s + v.sum, 0) / l.length, opts = [3, 6, 12].filter(n => n === 3 || have >= n);
  const off = n => have >= n + 3 ? Math.round([0, 1, 2].reduce((s, i) => s + Math.abs(avg(V.slice(i + 1, i + 1 + n)) - V[i].sum), 0) / 3) : null;
  const t = opts.map(n => ({ n, off: off(n) })), best = t.filter(x => x.off != null).sort((a, b) => a.off - b.off || b.n - a.n)[0], set = opts.includes(S.meta?.settings?.look) ? S.meta.settings.look : 0;
  const n = set || (t.filter(x => x.off != null).length > 1 ? best.n : have >= 6 ? 6 : 3); return { n, set, opts, have, best: t.filter(x => x.off != null).length > 1 ? best.n : 0, off: t.find(x => x.n === n)?.off ?? null }; }); }
/* Any three months in a row in the last year, one-offs included: the cheapest, the dearest, and what one-offs usually come to. */
function quarters(){ return cached("qrt", () => { const V = pastMonths().slice(0, 12), out = []; for (let i = 0; i + 3 <= V.length; i++) out.push(V.slice(i, i + 3)); if (out.length < 4) return null;
  const s = out.map(q => q.reduce((t, v) => t + v.sum + v.once, 0)); return { lo: Math.min(...s), hi: Math.max(...s), once: Math.round(median(out.map(q => q.reduce((t, v) => t + v.once, 0))) / 3) }; }); }
function habits(n){ return cached("hb" + n, () => {
  const V = pastMonths().slice(0, n), N = V.length || 1, ids = [...new Set(V.flatMap(v => Object.keys(v.by)))], rows = [];
  for (const id of ids){ const l = V.flatMap(v => v.by[id] || []), c = cat(id), sum = l.reduce((s, t) => s - t.amount, 0), out = l.filter(t => t.amount < 0); if (!c || sum < 100 * N || !out.length) continue;
    const days = new Set(out.map(t => t.date)).size / N, used = V.filter(v => (v.by[id] || []).some(t => t.amount < 0)).length, d = out.map(t => Number(t.date.slice(8))), day = Math.round(median(d)), near = median(d.map(x => Math.abs(x - day)));
    const r = { c, per: sum / N, times: out.length / N, used, N, k: days >= 2.5 ? "often" : N >= 3 && used / N >= .6 && out.length / N <= 1.7 && near <= 4 ? "monthly" : "some", day };
    if (r.k === "often"){ const w = Array(7).fill(0), tot = out.reduce((s, t) => s - t.amount, 0); out.forEach(t => w[new Date(t.date + "T12:00:00").getDay()] -= t.amount); r.w = w.map(x => (x / tot * 7 * out.length + 8) / (out.length + 8)); }   // few purchases: closer to every day the same
    rows.push(r); }
  const q = quarters(), once = S.meta?.settings?.noOnce || !q ? 0 : q.once;
  rows.sort((a, b) => b.per - a.per); return { rows, once, per: rows.reduce((s, r) => s + r.per, 0), n: V.length, q }; }); }
/* Costs from a year ago that could come back: one-offs of the same days last year that aren't planned yet. */
function yearAgo(from, to){ const names = new Set([...scList(), ...rnList()].map(s => normPayee(s.name))), n = 365, y = d => { const m = addMonths(mk(d), 12); return `${m}-${pad(Math.min(Number(d.slice(8)), dimOf(m)))}`; };
  return spendTx().filter(t => t.amount < 0 && t.again == null && isOnce(t) && t.date >= addDays(from, -n) && y(t.date) >= from && y(t.date) <= to && !names.has(normPayee(t.payee))).map(t => ({ t, d: y(t.date), name: t.payee || t.memo || cat(t.cat).name, amount: -t.amount, cat: t.cat })).sort((a, b) => a.d.localeCompare(b.d)); }
function radar90(){ return cached("r90", () => {
  const F = flowAccts(), ids = new Set(F.map(a => a.id)), E = engine(), td = today(), N = 90, end = addDays(td, N);
  const start = F.reduce((s, a) => s + (E.bal[a.id] || 0), 0), ev = {};
  const add = (d, e) => (ev[d] = ev[d] || []).push(e);
  for (const s of scList()) for (const d of scOccurrences(s, td, end)) if (ids.has(s.account) && !(d === td && (s.done || "") >= d)) add(d, { name: s.name, amount: s.amount, sched: s.id });
  const reps = radarRepeats(td, end).filter(r => r.cadence !== "week"); for (const r of reps) add(r.next, { name: r.name, amount: -r.amount });
  // contracts that renew, when you said what they cost
  const known = new Set([...scList().map(s => normPayee(s.name)), ...reps.map(r => normPayee(r.name))]);
  for (const r of rnList()) if (r.amount && r.every !== 1 && rnNext(r) >= td && rnNext(r) <= end && !known.has(normPayee(r.name))) add(rnNext(r), { name: r.name, amount: -r.amount, renew: r.id });
  // pay: scheduled if you scheduled it, otherwise the paydays you set, or the steady income found in your history
  const schedPay = scList().some(s => s.amount > 0 && s.freq !== "once"), P0 = pays().find(p => payAmt(p)), sal = P0 ? { amount: payAmt(P0), day: P0.days?.[0] || 1, name: P0.name } : null;
  if (!schedPay) for (const e of payEvents(end)) add(e.d, { name: e.p.name, amount: e.a, pay: e.p.id });
  // everything else, as you usually spend it: about once a month on its day, the rest spread over the week the way you do
  const ms = fullMonths(3), n = ms.length || 1, H = habits(lookBack().n), flat = H.rows.filter(r => r.k !== "monthly"), M = 365.25 / 12;
  for (const r of H.rows.filter(r => r.k === "monthly")) for (let m = curMonth(); m <= mk(end); m = addMonths(m, 1)){ const d = `${m}-${pad(Math.min(r.day, dimOf(m)))}`;
    if (d <= td || d > end || m === curMonth() && (S.tx[m] || []).flatMap(legs).some(t => t.cat === r.c.id && -t.amount >= r.per * .5)) continue; add(d, { name: r.c.name, amount: -Math.round(r.per), usual: r.c.id }); }
  const useOn = d => { const wd = new Date(d + "T12:00:00").getDay(); return flat.reduce((s, r) => s + r.per / M * (r.w ? r.w[wd] : 1), H.once / M); }, pace = Math.round((flat.reduce((s, r) => s + r.per, 0) + H.once) / M);
  // money you usually move from these accounts into savings kept out of this view
  let away = 0; for (const m of ms) for (const t of S.tx[m] || []) if (t.xfer && acct(t.xfer)?.onBudget && acct(t.account)?.onBudget){ if (ids.has(t.account) && !ids.has(t.xfer)) away -= t.amount; else if (!ids.has(t.account) && ids.has(t.xfer)) away += t.amount; }
  away = Math.round(away / n);
  if (away > 0) for (let m = curMonth(); m <= mk(end); m = addMonths(m, 1)){
    const got = (S.tx[m] || []).some(t => t.xfer && ids.has(t.account) && !ids.has(t.xfer) && acct(t.xfer)?.onBudget); if (m === curMonth() && got) continue;
    const days = ms.flatMap(x => (S.tx[x] || []).filter(t => t.xfer && ids.has(t.account) && !ids.has(t.xfer) && acct(t.xfer)?.onBudget).map(t => Number(t.date.slice(8)))), dd = Math.round(median(days)) || 25;
    const d = `${m}-${pad(Math.min(dd, dimOf(m)))}`; if (d > td && d <= end) add(d, { name: "Verso i risparmi", amount: -away, move: true });
  }
  const days = [], norm = (H.per + H.once) * 3, more = H.q ? Math.max(0, H.q.hi - norm) : 0, less = H.q ? Math.max(0, norm - H.q.lo) : 0; let bal = start, all = 0;
  for (let i = 0; i <= N; i++){
    const d = addDays(td, i), l = (ev[d] || []).sort((a, b) => b.amount - a.amount), was = Math.round(all); if (i) all += useOn(d);
    const use = Math.round(all) - was; bal += l.reduce((s, e) => s + e.amount, 0) - use;
    days.push({ d, bal, ev: l, use, lo: Math.round(bal - more * i / N), hi: Math.round(bal + less * i / N) });
  }
  const low = days.reduce((a, x) => x.bal < a.bal ? x : a), floor = flowFloor(), below = days.find(x => x.bal < floor) || null, dear = !below && more ? days.find(x => x.lo < floor) || null : null;
  const nextPay = days.find(x => x.ev.some(e => e.pay || (e.sched && e.amount > 0))) || null;
  const beforePay = nextPay ? days.filter(x => x.d < nextPay.d).reduce((a, x) => x.bal < a.bal ? x : a, days[0]) : low;
  return { days, start, low, below, dear, floor, pace, H, band: !!(more || less), sal, known: !!ms.length, income: !!sal || schedPay, nextPay, beforePay, accts: F };
}); }
/* where the missing money could come from: savings outside this view */
function r9Fix(R){
  if (!R.below) return "";
  const first = R.days.indexOf(R.below), until = R.days.slice(first), pay = until.findIndex(x => x.ev.some(e => e.pay || (e.sched && e.amount > 0)));
  const dip = (pay > 0 ? until.slice(0, pay) : until).reduce((a, x) => x.bal < a.bal ? x : a), need = R.floor - dip.bal, E = engine();
  const sav = accts().filter(a => a.onBudget && !a.closed && !R.accts.includes(a) && (E.bal[a.id] || 0) >= need).sort((a, b) => E.bal[b.id] - E.bal[a.id])[0];
  const left = Math.max(1, daysBetween(today(), dip.d));
  return sav ? `Se prima sposti ${money(need)} da ${esc(sav.name)}, resti sopra.` : R.pace && need / left < R.pace ? `Se fino ad allora spendi ${money(Math.ceil(need / left))} in meno al giorno, resti sopra.` : `Per quella data ti servirebbero altri ${money(need)}.`;
}
function r9Chart(R, H = 190){
  const phone = innerWidth < 700, W = phone ? 340 : 700, L = 4, Rr = 4, T = 14, Bm = 22, n = R.days.length;
  const vs = R.days.flatMap(x => R.band ? [x.bal, x.lo, x.hi] : [x.bal]), lo0 = Math.min(...vs, 0, R.floor), hi0 = Math.max(...vs, R.floor), padY = (hi0 - lo0) * .06 || 100, lo = lo0 - (lo0 < 0 ? padY : 0), hi = hi0 + padY;
  const x = i => L + i / (n - 1) * (W - L - Rr), y = v => T + (hi - v) / (hi - lo) * (H - T - Bm);
  const line = R.days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.bal).toFixed(1)}`).join("");
  const cone = R.band ? R.days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.hi).toFixed(1)}`).join("") + R.days.map((d, i) => `L${x(i).toFixed(1)},${y(d.lo).toFixed(1)}`).reverse().join("") + "Z" : "";
  const li = R.days.indexOf(R.low), fy = y(R.floor);
  const months = R.days.map((d, i) => [d, i]).filter(([d, i]) => d.d.endsWith("-01") && i > 4 && i < n - 6);
  const evs = R.days.map((d, i) => { const big = d.ev.filter(e => Math.abs(e.amount) >= 10000); if (!big.length) return ""; const up = big.reduce((s, e) => s + e.amount, 0) > 0; return `<circle cx="${x(i).toFixed(1)}" cy="${y(d.bal).toFixed(1)}" r="3" fill="var(--${up ? "green" : "inkLight"})"/>`; }).join("");
  return `<div class="r9-w"><svg class="r9-svg" viewBox="0 0 ${W} ${H}" data-n="${n}" data-w="${W}" data-h="${H}" tabindex="0" role="img" aria-label="Saldo previsto per i prossimi 90 giorni. Punto più basso ${esc(dayLong(R.low.d))}: ${esc(money(R.low.bal))}. Usa le frecce per leggere ogni giorno.">
    <defs><clipPath id="r9a"><rect x="0" y="0" width="${W}" height="${Math.max(0, fy).toFixed(1)}"/></clipPath><clipPath id="r9b"><rect x="0" y="${fy.toFixed(1)}" width="${W}" height="${H}"/></clipPath></defs>
    ${months.map(([d, i]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - Bm}" stroke="var(--hair)"/>${x(i) - L < 46 ? "" : `<text x="${x(i) + 4}" y="${H - 7}">${esc(monthLabel(mk(d.d), true))}</text>`}`).join("")}
    <text x="${L}" y="${H - 7}">Oggi</text>${cone ? `<path class="r9-cone" d="${cone}" fill="var(--accent)" opacity=".13"/>` : ""}
    <path d="${line}L${x(n - 1)},${H - Bm}L${x(0)},${H - Bm}Z" fill="var(--accent)" opacity=".09" clip-path="url(#r9a)"/>
    <line x1="${L}" x2="${W - Rr}" y1="${fy}" y2="${fy}" stroke="var(--amber)" stroke-dasharray="3 4"/><text x="${W - Rr}" y="${fy - 5}" text-anchor="end">minimo ${esc(money(R.floor).replace(/[.,]00/, ""))}</text>
    <path class="r9-line" pathLength="1" d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round" clip-path="url(#r9a)"/>
    <path class="r9-line" pathLength="1" d="${line}" fill="none" stroke="var(--red)" stroke-width="2.6" stroke-linejoin="round" clip-path="url(#r9b)"/>
    ${evs}<circle cx="${x(li)}" cy="${y(R.low.bal)}" r="5" fill="var(--card)" stroke="var(--${R.low.bal < R.floor ? "red" : "accent"})" stroke-width="2.4"/>
    <g class="r9-cur" hidden><line y1="${T}" y2="${H - Bm}" stroke="var(--ink)" stroke-width="1"/><circle r="4.5" fill="var(--ink)"/></g></svg>
    <div class="r9-read" aria-live="polite">${r9Read(R, li, "Più basso: ")}</div></div>`;
}
function r9Read(R, i, pre = ""){ const x = R.days[i]; return `<span>${pre}<b>${esc(dayLong(x.d))}</b></span><b class="${x.bal < R.floor ? "down" : ""}">${money(x.bal)}</b><span class="muted r9-e">${x.ev.length ? x.ev.map(e => `${esc(e.name)} ${e.amount > 0 ? "+" : "−"}${(e.usual || e.pay ? moneyR : money)(Math.abs(e.amount))}`).join(", ") : i ? `spesa abituale, circa ${moneyR(x.use)}` : "adesso"}</span>`; }
function r9Move(svg, i){
  const R = radar90(), n = R.days.length; i = Math.max(0, Math.min(n - 1, i)); svg.dataset.i = i;
  const W = Number(svg.dataset.w), g = svg.querySelector(".r9-cur"), x = 4 + i / (n - 1) * (W - 8), path = svg.querySelector(".r9-line").getAttribute("d").slice(1).split("L")[i].split(",")[1];
  g.removeAttribute("hidden"); g.firstElementChild.setAttribute("x1", x); g.firstElementChild.setAttribute("x2", x); g.lastElementChild.setAttribute("cx", x); g.lastElementChild.setAttribute("cy", path);
  svg.parentNode.querySelector(".r9-read").innerHTML = r9Read(R, i);
}
const r9At = (svg, cx) => { const b = svg.getBoundingClientRect(); return Math.round((cx - b.left) / b.width * (Number(svg.dataset.n) - 1)); };
document.addEventListener("pointermove", e => { const s = e.target.closest && e.target.closest(".r9-svg"); if (s) r9Move(s, r9At(s, e.clientX)); });
document.addEventListener("pointerdown", e => { const s = e.target.closest && e.target.closest(".r9-svg"); if (s) r9Move(s, r9At(s, e.clientX)); });
document.addEventListener("keydown", e => { const s = e.target.classList && e.target.classList.contains("r9-svg") ? e.target : null; if (!s || !/^Arrow(Left|Right)$/.test(e.key)) return; e.preventDefault(); r9Move(s, Number(s.dataset.i ?? 0) + (e.key === "ArrowRight" ? 1 : -1)); });
function r9Verdict(R){
  if (!R.known) return "Registra un mese di spese e qui vedrai dove sta andando il saldo.";
  if (R.below) return R.below.d === today() ? `Sei già sotto ${money(R.floor)}.` : `Potresti scendere sotto ${money(R.floor)} verso ${ART("il", dShort(R.below.d))}.`;
  if (R.dear) return `Resti sopra ${money(R.floor)}, a meno di spendere come nei mesi più cari: in quel caso scenderesti sotto intorno al ${dShort(R.dear.d)}.`;
  return `Resti sopra ${money(R.floor)} per i prossimi 90 giorni.`;
}
const r9End = R => R.days[R.days.length - 1];
const r9What = R => { const l = R.H.rows.filter(r => r.k !== "monthly").map(r => r.c.name), n = l.length - 3; return n > 1 ? `${l.slice(0, 3).join(", ")} e altri ${n}` : l.slice(0, 4).join(", "); };
function r9Card(){
  const R = radar90(); if (!R.known) return "";
  const next = R.days.slice(0, 32).flatMap(x => x.ev.map(e => ({ ...e, d: x.d }))), soon = next.slice(0, 3), pay = next.find(e => e.amount > 0);
  if (pay && !soon.includes(pay)) soon[2] = pay;                                       // the next pay is always there, after the bills that come first
  return `<section class="panel r9" aria-label="Prossimi 90 giorni"><div class="row between" style="align-items:flex-start"><h2 class="ov-h">Prossimi 90 giorni</h2><button class="btn ghost sm" data-act="r9Open">Dettagli</button></div>
    <p class="ov-lead">${esc(r9Verdict(R))} ${R.below ? r9Fix(R) : `Circa ${moneyR(r9End(R).bal)} il ${esc(dShort(r9End(R).d))}.`}</p>
    ${!R.income ? `<div class="banner" style="margin:0 0 10px">Non trovo ancora uno stipendio regolare, quindi la linea scende soltanto. <button class="lnk" data-act="r9Pay">Aggiungi il tuo stipendio</button></div>` : ""}
    ${r9Chart(R)}
    <ul class="r9-soon">${soon.map(e => `<li><span class="r9-d">${esc(dShort(e.d))}</span><span class="r9-n">${e.pay ? `<button class="lnk" data-act="pdOpen">${esc(e.name)}</button>` : esc(e.name)}</span><b class="${e.amount > 0 ? "up" : ""}">${e.amount > 0 ? "+" : ""}${(e.pay || e.usual ? moneyR : money)(Math.abs(e.amount))}</b></li>`).join("")}
    ${R.pace ? `<li class="r9-u"><button data-act="r9Open"><span class="r9-d">Al giorno</span><span class="r9-n">${esc(r9What(R) || say("Una tantum"))}</span><b>circa ${moneyR(R.pace)}</b></button></li>` : ""}</ul></section>`;
}
/* The whole picture: where the balance ends up, month by month, and what "usual" is made of. */
const wdName = i => new Date(2027, 1, 7 + i, 12).toLocaleDateString(locale(), { weekday: "long" });      // 7 February 2027 is a Sunday
function hbSub(r){
  if (r.k === "monthly") return `una volta al mese, verso ${payOrd(r.day)}`;
  if (r.k === "some") return r.N < 2 ? `${Math.round(r.times)} volte il mese scorso` : `in ${r.used} degli ultimi ${r.N} mesi`;
  const top = r.w.map((w, i) => ({ w, i })).filter(x => x.w >= 1.45).sort((a, b) => b.w - a.w).slice(0, 2).sort((a, b) => (a.i + 6) % 7 - (b.i + 6) % 7), t = `${Math.round(r.times)} volte al mese`;
  return top.length === 2 ? `${t}, soprattutto ${wdName(top[0].i)} e ${wdName(top[1].i)}` : top.length ? `${t}, soprattutto ${wdName(top[0].i)}` : t;
}
function r9Months(R){
  const o = {}; R.days.forEach((x, i) => { const k = mk(x.d), r = o[k] = o[k] || { m: k, inn: 0, fix: 0, use: 0 }; for (const e of x.ev) if (e.amount > 0) r.inn += e.amount; else if (e.usual) r.use -= e.amount; else r.fix -= e.amount; r.use += x.use; r.bal = x.bal; r.d = x.d; });
  const l = Object.values(o), end = r9End(R).d; return l.map((r, i) => ({ ...r, note: !i && !today().endsWith("-01") ? "da oggi" : r.d === end && Number(end.slice(8)) < dimOf(r.m) ? `fino al ${dShort(end)}` : "" }));
}
let R9S = {};
function r9Sheet(){
  const R = radar90(), H = R.H, L = lookBack(), end = r9End(R), y = document.querySelector(".sheet")?.scrollTop || 0; let mo = "", rows = "";
  R.days.forEach((x, i) => { if (!x.ev.length && i) return; if (mk(x.d) !== mo){ mo = mk(x.d); rows += `<tr class="r9-m"><th colspan="3">${esc(monthLabel(mo))}</th></tr>`; }
    rows += `<tr><td>${esc(dayLong(x.d))}</td><td>${x.ev.length ? x.ev.map(e => `${esc(e.name)} <b class="${e.amount > 0 ? "up" : ""}">${e.amount > 0 ? "+" : "−"}${(e.usual || e.pay ? moneyR : money)(Math.abs(e.amount))}</b>`).join("<br>") : "Saldo adesso"}</td><td class="n ${x.bal < R.floor ? "down" : ""}">${money(x.bal)}</td></tr>`; });
  const shown = R9S.all ? H.rows : H.rows.slice(0, 6), ago = yearAgo(addDays(today(), 1), end.d).slice(0, 5), ed = canEdit();
  openSheet(`<h2>Prossimi 90 giorni</h2><p class="muted" style="margin-top:-6px">${esc(r9Verdict(R))} ${R.below ? r9Fix(R) : ""}</p>${r9Chart(R, 210)}
    <div class="hb-e"><span>Probabile il ${esc(dShort(end.d))}</span><b class="${end.bal < R.floor ? "down" : ""}">circa ${moneyR(end.bal)}</b>${R.band ? `<p>${esc(moneyR(end.lo))} se spendi come nei tre mesi più cari dell’ultimo anno, ${esc(moneyR(end.hi))} come nei tre più economici.</p>` : ""}</div>
    <h3 class="hb-h">Mese per mese</h3><table class="ptable hb-m"><thead><tr><th>Mese</th><th>Entrate</th><th>Fisse</th><th>Di solito</th><th>Restano</th></tr></thead><tbody>${r9Months(R).map(r => `<tr><td><b>${esc(monthLabel(r.m, true))}</b>${r.note ? `<span>${esc(r.note)}</span>` : ""}</td><td class="up">${r.inn ? moneyR(r.inn) : "–"}</td><td>${r.fix ? moneyR(r.fix) : "–"}</td><td>${r.use ? moneyR(r.use) : "–"}</td><td class="n ${r.bal < R.floor ? "down" : ""}">${moneyR(r.bal)}</td></tr>`).join("")}</tbody></table>
    <h3 class="hb-h">Quanto spendi di solito</h3><div class="seg" role="group" aria-label="Quanto indietro guardare">${[3, 6, 12].map(n => `<button data-act="hbLook" data-v="${n}" aria-pressed="${n === L.n}" ${L.opts.includes(n) ? "" : "disabled"}>${n} mesi</button>`).join("")}</div>
    <p class="muted small hb-n">${L.off == null ? `La media ${H.n === 1 ? `dell’ultimo mese` : `degli ultimi ${H.n} mesi`}. Migliora con ogni mese che registri.` : `${L.best === L.n ? "Il più preciso per te" : `${L.best} mesi sarebbero stati più precisi`}: negli ultimi tre mesi avrebbe sbagliato di circa ${moneyR(L.off)} al mese.`}</p>
    <div class="list hb-l">${shown.map(r => `<button class="li" data-act="hbSee" data-id="${r.c.id}"><span class="grow1"><span class="t">${emo(r.c, true)}${esc(r.c.name)}</span><span class="s">${esc(hbSub(r))}</span></span><b>${moneyR(r.per)}</b></button>`).join("") || `<div class="li muted">Per ora nient’altro oltre agli addebiti ricorrenti.</div>`}
      ${H.rows.length > 6 ? `<button class="li hb-a" data-act="hbAll">${R9S.all ? "Mostra meno" : `altre ${H.rows.length - 6}`}</button>` : ""}
      ${H.q && H.q.once ? `<div class="li"><span class="grow1"><span class="t">Una tantum</span><span class="s">Spese grosse e insolite. Quanto pesano di solito, divise sui mesi.</span></span><b class="${H.once ? "" : "hb-off"}">${moneyR(H.q.once)}</b>${ed ? stSwitch(H.once, "hbOnce", "Conta le una tantum") : ""}</div>` : ""}
      <div class="li hb-s"><span class="grow1"><span class="t">Al mese, oltre alle spese fisse</span></span><b>circa ${moneyR(H.per + H.once)}</b></div></div>
    ${ago.length ? `<h3 class="hb-h">Un anno fa, di questi tempi</h3><p class="muted small hb-n">Non ancora conteggiate. Pianifica quelle che tornano, così non ti sorprendono.</p><div class="list hb-l">${ago.map(x => `<div class="li"><span class="grow1"><span class="t">${esc(x.name)}</span><span class="s">${esc(dateLabel(x.t.date))}, ${money(x.amount)}</span></span>${ed ? `<button class="btn sm" data-act="hbPlan" data-id="${esc(x.t.id)}">Pianifica</button><button class="btn sm ghost" data-act="hbNo" data-id="${esc(x.t.id)}">Non torna</button>` : ""}</div>`).join("")}</div>` : ""}
    <details class="hb-d" data-k="day" ${R9S.day ? "open" : ""}><summary>Giorno per giorno</summary><table class="ptable r9-t"><colgroup><col><col><col></colgroup><tbody>${rows}</tbody></table><p class="muted small">Negli altri giorni, circa ${moneyR(R.pace)} al giorno di spesa abituale.</p></details>
    <details class="hb-d" data-k="set" ${R9S.set ? "open" : ""}><summary>Conti e avviso</summary>
    <label class="f">Avvisami sotto<input id="r9-floor" inputmode="decimal" value="${plain(R.floor)}"></label>
    <fieldset class="es-f"><legend>Conti da seguire</legend>${accts().filter(a => a.onBudget && !a.closed).map(a => `<label class="ck"><input type="checkbox" data-r9a="${a.id}" ${R.accts.includes(a) ? "checked" : ""}>${esc(a.name)}</label>`).join("")}</fieldset><button class="btn sm primary" data-act="r9Save">Salva</button></details>
    <p class="muted small">Calcolato da ${R.sal ? `le tue entrate (${esc(pays().filter(payAmt).map(p => `${p.name}, circa ${moneyR(payAmt(p))}`).join("; "))}), ` : ""}pagamenti programmati, addebiti ricorrenti e quanto spendi di solito. È una stima, non una promessa.</p>
    <div class="actions"><button class="btn" data-act="scAdd">Programma un pagamento</button><button class="btn primary" data-act="cancel">Fatto</button></div>`, el => { el.querySelectorAll("details.hb-d").forEach(d => d.addEventListener("toggle", () => { R9S[d.dataset.k] = d.open; })); }, { wide: true });
  const sh = document.querySelector(".sheet"); if (sh && R9S.keep) sh.scrollTop = y; R9S.keep = 0;
}
V26.r9Open = () => { R9S = {}; r9Sheet(); };
const hbAgain = () => { invalidate(); render(); R9S.keep = 1; r9Sheet(); };
V26.hbLook = (id, v) => { S.meta.settings.look = Number(v); if (canEdit()) save("meta"); hbAgain(); };
V26.hbOnce = () => { const s = S.meta.settings; if (s.noOnce) delete s.noOnce; else s.noOnce = true; save("meta"); hbAgain(); };
V26.hbAll = () => { R9S.all = !R9S.all; R9S.keep = 1; r9Sheet(); };
V26.hbSee = (id, v) => openCatTx(id, v ? [v] : pastMonths().slice(0, lookBack().n).map(x => x.m));
V26.hbPlan = id => { const t = findTx(id)?.t, x = t && yearAgo(addDays(today(), 1), addDays(today(), 366)).find(q => q.t.id === id); if (x) openScheduleSheet(null, { name: x.name, amount: x.amount, cat: x.cat, freq: "year", date: x.d }); };
V26.hbNo = id => { const f = findTx(id); if (!f) return; f.t.again = 0; save("tx-" + f.m); if (document.querySelector(".rp")) lrAgain(); else hbAgain(); };
V26.r9Save = () => { const ids = [...document.querySelectorAll("[data-r9a]:checked")].map(x => x.dataset.r9a); if (!ids.length){ toast("Scegli almeno un conto"); return; } S.meta.settings.floor = Math.abs(parseAmount($("#r9-floor").value)); S.meta.settings.flowAcc = ids; save("meta"); invalidate(); closeSheet(); render(); toast("Salvato"); };
V26.r9Pay = () => V26.pdOpen();

/* ---------- essential or optional ---------- */
const ESS_RE = /rent|mortgage|affitto|mutuo|aluguel|condo|trasport|electric|power|luce|energia|\bgas\b|utilit|water|acqua|internet|wifi|fibra|phone|mobile|telefon|grocer|supermarket|\bfood\b|spesa|mercado|transport|metro|train|\bbus\b|treno|commute|fuel|petrol|benzina|insur|assicura|health|doctor|medic|pharma|farmacia|dentist|\btax|tasse|imposte|loan|debt|prestito|school|child|baby|kid|nursery|asilo|household|bollett|contas? fixa|financiamento|condom|riscaldament|\bluz\b|[áa]gua|celular|[ôo]nibus|\btrem\b|gasolina|combust|\bseguro|salute|sa[úu]de|m[ée]dic|farm[áa]cia|impost|empr[ée]st|scuola|escola|creche|figli|filho|crian[çc]a|beb[êe]/i;
const isEss = c => c.ess != null ? !!c.ess : ESS_RE.test(c.name || "");
function lifestyle(){ return cached("life", () => {
  const ms = fullMonths(12), E = engine(); if (!ms.length) return null;
  const by = {}; for (const t of spendTx()) if (!t.xfer && ms.includes(mk(t.date))) by[t.cat] = (by[t.cat] || 0) - t.amount;
  let ess = 0, opt = 0; const rows = Object.entries(by).filter(([, v]) => v > 0).map(([k, v]) => ({ c: cat(k), v: v / ms.length })).sort((a, b) => b.v - a.v);
  rows.forEach(r => isEss(r.c) ? ess += r.v : opt += r.v);
  const cash = accts().filter(a => a.onBudget && !a.closed).reduce((s, a) => s + (E.bal[a.id] || 0), 0);
  return { n: ms.length, rows, ess, opt, cash, mEss: ess ? cash / ess : 0, mAll: ess + opt ? cash / (ess + opt) : 0, year: (ess + opt) * 12 };
}); }
const mths = v => v >= 24 ? "più di 2 anni" : v < 1 ? "meno di un mese" : (n => `${n} ${n === 1 ? `mese` : `mesi`}`)(Math.floor(v));
function lifeCard(){
  const L = lifestyle(); if (!L || !(L.ess + L.opt)) return "";
  const pe = L.ess / (L.ess + L.opt) * 100;
  return `<section class="panel es"><h2 class="ov-h">Se le entrate si fermassero oggi</h2>
    <p class="ov-lead">I conti del budget coprirebbero <b>${mths(L.mEss)}</b> di spese essenziali, o <b>${mths(L.mAll)}</b> vivendo come ora.</p>
    <div class="es-bar" role="img" aria-label="${Math.round(pe)}% essenziale, ${Math.round(100 - pe)}% facoltativo"><i style="width:${pe.toFixed(1)}%"></i><i style="width:${(100 - pe).toFixed(1)}%"></i></div>
    <div class="es-k"><span><b>${moneyR(L.ess)}</b> al mese essenziali</span><span><b>${moneyR(L.opt)}</b> facoltativi</span></div>
    <p class="muted small" style="margin:12px 0">Il tuo stile di vita costa circa <b style="color:var(--ink)">${moneyR(L.year)} all’anno</b>, in base ${L.n === 1 ? `all’ultimo mese completo` : `agli ultimi ${L.n} mesi completi`}. Gli investimenti non contano.</p>
    <button class="btn sm" data-act="esOpen">Scegli cosa è essenziale</button></section>`;
}
V26.esOpen = () => {
  const L = lifestyle(), v = {}; (L?.rows || []).forEach(r => v[r.c.id] = r.v);
  const l = cats().filter(c => !c.ccAccount && (!c.hidden || v[c.id])).sort((a, b) => (v[b.id] || 0) - (v[a.id] || 0));
  openSheet(`<h2>Cosa è essenziale?</h2><p class="muted small" style="margin-top:-6px">Essenziale vuol dire che lo pagheresti anche senza entrate. Le prime ipotesi vengono dai nomi.</p>
    <div class="list">${l.map(c => `<div class="li">${emo(c)}<span class="grow1"><span class="t">${esc(c.name)}</span>${v[c.id] ? `<span class="s">${moneyR(v[c.id])} al mese</span>` : ""}</span><button class="es-t" data-act="esTog" data-id="${c.id}" aria-pressed="${isEss(c)}">${isEss(c) ? "Essenziale" : "Facoltativo"}</button></div>`).join("")}</div>
    <div class="actions"><button class="btn primary" data-act="esDone">Fatto</button></div>`);
};
V26.esTog = (id, v, e, el) => { const c = cat(id); c.ess = !isEss(c); save("meta"); invalidate(); el.setAttribute("aria-pressed", c.ess); el.textContent = c.ess ? "Essenziale" : "Facoltativo"; };
V26.esDone = () => { closeSheet(); render(); };

/* ---------- goals with a deadline ---------- */
/* What you have free each month: money in minus money out over the last three full months. */
function goalRoom(){ const ms = fullMonths(3); if (!ms.length) return null; return Math.round(ms.reduce((s, m) => s + monthFlows(m).net, 0) / ms.length); }
function goalPlan(amount, have, due, assignedNow){
  const left = Math.max(0, amount - have), n = Math.max(1, (due >= curMonth() ? monthsBetween(curMonth(), due).length : 1) - (assignedNow > 0 ? 1 : 0));
  return { left, n, per: Math.ceil(left / n) };
}
function goalRows(){
  const B = budgetFor(curMonth());
  return goalCats().filter(c => !c.hidden).map(c => { const r = B.rows[c.id], due = c.target.type === "bydate" ? c.target.due : null, have = Math.max(0, r.available);
    return { c, due, have, amount: c.target.amount, r, ...(due ? goalPlan(c.target.amount, have, due, r.assigned) : { left: Math.max(0, c.target.amount - have), per: 0 }) }; })
    .sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
}
function goalJudge(per, left, exceptId){
  const room = goalRoom(); if (room == null) return { k: "none", t: "Registra un mese intero e saprai se la data è realistica." };
  const others = goalRows().filter(g => g.due && g.left && g.c.id !== exceptId).reduce((s, g) => s + g.per, 0), free = room - others;
  const o = others ? ` Agli altri obiettivi servono ${money(others)}.` : "";
  if (!left) return { k: "ok", t: "I soldi per questo li hai già." };
  if (room <= 0) return { k: "no", t: `Ultimamente spendi circa ${money(-room)} al mese più di quanto guadagni, quindi per questo non c’è ancora niente.`, free };
  if (per <= free * .85) return { k: "ok", t: `Realistico. Ti restano circa ${money(room)} al mese.${o}`, free };
  if (per <= free) return { k: "tight", t: `Possibile, ma stretto: prende quasi tutti i ${money(free)} che hai liberi ogni mese.${o}`, free };
  if (free <= 0) return { k: "no", t: `Non insieme agli altri obiettivi. Ti restano circa ${money(room)} al mese.${o}`, free };
  const m = addMonths(curMonth(), Math.ceil(left / free)); return { k: "no", t: `Non per quella data. Hai circa ${money(free)} liberi al mese: ci arrivi ${ART("a", monthLabel(m))}.${o}`, free, m };
}
function goalsCard(){
  const g = goalRows();
  return `<section class="go" aria-label="Obiettivi">${g.length ? `<div class="go-g">${g.map(x => { const p = Math.min(1, x.have / x.amount), j = x.due && x.left ? goalJudge(x.per, x.left, x.c.id) : null;
      return `<button class="go-c" data-act="goEdit" data-id="${x.c.id}"><span class="row" style="gap:10px">${emo(x.c)}<span class="t">${esc(x.c.name)}</span></span>
        <span class="go-v"><b>${moneyR(x.have)}</b> di ${moneyR(x.amount)}</span><span class="bar"><i style="width:${(p * 100).toFixed(0)}%;background:var(--${!x.left ? "green" : j && j.k === "no" ? "amber" : "accent"})"></i></span>
        <span class="go-s">${!x.left ? "Raggiunto" : x.due ? `${money(x.per)} al mese fino ${ART("a", esc(monthLabel(x.due, true)))} ${x.due.slice(0, 4)}` : "Ancora nessuna data"}</span>
        ${j ? `<span class="go-j ${j.k}">${{ ok: "In linea", tight: "Stretto", no: "Serve più tempo", none: "" }[j.k]}</span>` : ""}</button>`; }).join("")}</div>`
    : `<div class="panel"><p style="margin:0 0 12px">Scrivi cosa vuoi e per quando, come 2.500 € per un viaggio entro luglio. Vedrai quanto serve ogni mese e se è realistico.</p><button class="btn primary" data-act="goNew">Imposta un obiettivo</button></div>`}</section>`;
}
function goalSheet(id){
  const c = id ? cat(id) : null, t = c?.target, r = c ? budgetFor(curMonth()).rows[c.id] : null;
  openSheet(`<h2>${c ? esc(c.name) : "Nuovo obiettivo"}</h2>
    ${c ? "" : `<label class="f">Per cosa?<input id="go-n" placeholder="per es. Giappone a luglio" autocomplete="off"></label>`}
    <div class="f2"><label class="f">Quanto<input id="go-a" inputmode="decimal" value="${t ? plain(t.amount) : ""}" placeholder="2.500"></label>
    <label class="f">Entro<input id="go-d" type="month" value="${t?.due || addMonths(curMonth(), 7)}" min="${curMonth()}"></label></div>
    ${c ? `<p class="muted small" style="margin-top:-4px">Finora ${money(Math.max(0, r.available))} da parte.</p>` : ""}
    <div id="go-o" aria-live="polite"></div>
    <div class="actions">${c ? `<button class="btn" data-act="catSheet" data-id="${c.id}" style="margin-right:auto">Categoria</button>` : ""}<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="goSave" data-id="${id || ""}">Salva obiettivo</button></div>`, el => {
    const upd = () => {
      const a = Math.abs(parseAmount($("#go-a").value)), d = $("#go-d").value || addMonths(curMonth(), 7), o = $("#go-o"); if (!a){ o.innerHTML = ""; return; }
      const P = goalPlan(a, Math.max(0, r?.available || 0), d, r?.assigned || 0), j = goalJudge(P.per, P.left, id);
      const L = lifestyle(), give = j.k === "no" && L ? L.rows.filter(x => !isEss(x.c)).slice(0, 2) : [];
      o.innerHTML = `<div class="go-o ${j.k}">${P.left ? `<div class="go-big"><b>${money(P.per)}</b> al mese per ${P.n} ${P.n === 1 ? `mese` : `mesi`}</div>` : ""}<p>${esc(j.t)}</p>
        ${j.m && j.m > d ? `<button class="btn sm" id="go-later" data-m="${j.m}">Usa invece ${esc(monthLabel(j.m))}</button>` : ""}
        ${give.length ? `<p class="muted small" style="margin-top:10px">Dove potresti tagliare: ${give.map(x => `${esc(x.c.name)} costa ${moneyR(x.v)} al mese`).join("; ")}.</p>` : ""}</div>`;
      const b = $("#go-later"); if (b) b.onclick = () => { $("#go-d").value = b.dataset.m; upd(); };
    };
    el.addEventListener("input", upd); upd();
  });
}
V26.goNew = () => goalSheet(null); V26.goEdit = id => goalSheet(id);
V26.goSave = id => {
  const a = Math.abs(parseAmount($("#go-a").value)), due = $("#go-d").value; if (!a){ toast("Scrivi quanto"); return; } if (!due){ toast("Scegli un mese"); return; }
  let c = id ? cat(id) : null;
  if (!c){ const n = $("#go-n").value.trim(); if (!n){ toast("Scrivi per cosa"); return; }
    let g = groups().find(x => !x.sys && /goal|saving|obiettiv|risparm|meta/i.test(x.name)); if (!g){ g = { id: newId(), name: "Obiettivi" }; S.meta.groups.push(g); }
    c = { id: newId(), group: g.id, name: n, emoji: /[^\u0000-\u00ff]/.test(n) ? undefined : guessEmoji(n), ess: false }; if (c.emoji === "🏷️") c.emoji = "🎯"; S.meta.cats.push(c); }
  c.target = { type: "bydate", amount: a, due }; save("meta"); invalidate(); closeSheet(); if (!id && S.view === "overview") go("goals"); else render(); commit("Obiettivo salvato");
};

/* ---------- payday plan ---------- */
function ppMonth(){ // money that lands late in the month is for the next one, once this month is covered
  const m = curMonth(), d = Number(today().slice(8)), L = payLanded(); if (L && !L.p.guess && L.p.freq === "month"){ const x = addMonths(mk(L.d), L.p.next ? 1 : 0); return x < m ? m : x; }
  if (d < 20) return m;
  if (lateStart() && mk(S.meta.settings.created || "") === m && S.meta.settings.kind) return addMonths(m, 1);      // started in the last days of a month: plan the next one
  const B = budgetFor(m); return B.underfunded > 0 || B.overspent.length ? m : addMonths(m, 1);
}
function ppPlan(m){
  const B = budgetFor(m), ev = new Set(everydayCats().map(c => c.id)), ms = fullMonths(3), avg = {};
  for (const x of ms){ const o = spendByCatBetween(x + "-01", x + "-31"); for (const k in o) avg[k] = (avg[k] || 0) + o[k] / ms.length; }
  const G = { tax: ["Da parte per prime", []], bills: ["Bollette ed essenziali", []], every: ["Quotidiano", []], goals: ["Obiettivi", []], extra: ["Il resto", []], yearly: ["Dalle mensilità extra", []], slow: ["Per i mesi magri", []] };
  let left = Math.max(0, B.rta); const total = left;
  const st = S.meta.settings, bonus = st.extra && st.pay && incomeOf(curMonth()) >= st.pay * 1.5;                 // a 13th salary landed: it fills the yearly costs
  const want = c => { const r = B.rows[c.id]; if (c.owed) return 0; if (bonus && c.year) return Math.max(r.need || 0, c.year - Math.max(0, r.available)); if (r.available < 0) return -r.available + (r.need || 0); if (c.target) return r.need; const a = Math.round((avg[c.id] || 0) / 100) * 100; return a < 500 ? 0 : Math.max(0, a - Math.max(0, r.carryIn) - r.assigned); };
  for (const c of cats()){ if (c.hidden && B.rows[c.id].available >= 0) continue; const w = want(c); if (w <= 0) continue;
    const isGoal = c.target && (c.target.type === "bydate" || c.target.type === "balance"), k = c.target?.type === "share" ? "tax" : bonus && c.year ? "yearly" : c.slow ? "slow" : isGoal ? "goals" : ev.has(c.id) ? "every" : c.ccAccount || isEss(c) || B.rows[c.id].available < 0 ? "bills" : "extra";
    G[k][1].push({ c, want: w }); }
  G.goals[1].sort((a, b) => (a.c.target.due || "9").localeCompare(b.c.target.due || "9"));
  const out = []; for (const k of ["tax", "bills", "every", "yearly", "goals", "extra", "slow"]){ const l = []; for (const x of G[k][1]){ const give = Math.min(x.want, left); left -= give; l.push({ ...x, give }); } if (l.length) out.push({ k, label: G[k][0], l, give: l.reduce((s, x) => s + x.give, 0), want: l.reduce((s, x) => s + x.want, 0) }); }
  return { m, total, out, left };
}
function ppReady(){ // pay landed in the last 10 days and there is money without a job
  if (!canEdit() || budgetFor(curMonth()).rta <= 0) return null;
  const t = payLanded()?.t; if (!t) return null;
  return (S.meta.settings.payDone === t.id) ? null : t;
}
let PP = null;
V26.ppOpen = () => { PP = { m: ppMonth(), off: new Set() }; ppPaint(); };
V26.ppMonth = (id, v) => { PP.m = v; ppPaint(); };
V26.ppOff = id => { PP.off.has(id) ? PP.off.delete(id) : PP.off.add(id); ppPaint(); };
function ppPaint(){
  const P = ppPlan(PP.m), on = P.out.filter(b => !PP.off.has(b.k)), used = on.reduce((s, b) => s + b.give, 0), t = ppReady(), col = { tax: "--c5", bills: "--c1", every: "--c2", goals: "--c3", extra: "--c4", slow: "--c6", yearly: "--c7" }, scroll = document.querySelector(".sheet")?.scrollTop || 0;
  const cm = curMonth(), nm = addMonths(cm, 1);
  openSheet(`<h2>${t ? `Accredito arrivato: ${esc(t.payee || "Stipendio")}` : "Distribuisci i tuoi soldi"}</h2>
    <p class="muted" style="margin-top:-6px">${money(P.total)} da distribuire. ${P.out[0]?.k === "tax" ? "Prima la parte per le tasse, poi bollette, quotidiano e obiettivi." : "Prima le bollette, poi il quotidiano, poi gli obiettivi."}${(L => L && !L.p.guess && L.p.next ? ` ${esc(L.p.name)} del ${esc(dShort(L.t.date))} vale per ${esc(monthLabel(addMonths(mk(L.d), 1)))}.` : "")(payLanded())}</p>
    <div class="seg" role="group" aria-label="Per quale mese"><button data-act="ppMonth" data-v="${cm}" aria-pressed="${PP.m === cm}">${esc(monthLabel(cm))}</button><button data-act="ppMonth" data-v="${nm}" aria-pressed="${PP.m === nm}">${esc(monthLabel(nm))}</button></div>
    ${P.out.length ? `<div class="pp-bar" aria-hidden="true">${on.map(b => `<i style="flex:${b.give};background:var(${col[b.k]})"></i>`).join("")}<i style="flex:${Math.max(0, P.total - used)};background:var(--fill)"></i></div>
    ${P.out.map(b => `<details class="pp-b"${PP.off.has(b.k) ? " data-off" : ""}><summary><i style="background:var(${col[b.k]})"></i><span class="grow1">${b.label}<span class="muted small">${b.l.length} ${b.l.length === 1 ? `categoria` : `categorie`}${b.give < b.want ? `, mancano ${money(b.want - b.give)}` : ""}</span></span><b>${money(b.give)}</b><button class="es-t" data-act="ppOff" data-id="${b.k}" aria-pressed="${!PP.off.has(b.k)}">${PP.off.has(b.k) ? "Saltato" : "Incluso"}</button></summary>
      ${b.l.map(x => `<div class="pp-l"><span>${esc(x.c.name)}</span><span>${money(x.give)}${x.give < x.want ? ` <span class="muted">su ${money(x.want)}</span>` : ""}</span></div>`).join("")}</details>`).join("")}
    <p class="pp-left">${P.total - used > 0 ? `<b>${money(P.total - used)}</b> da pianificare.` : "Tutto ha un suo posto."}</p>` : `<div class="panel"><p style="margin:0">Tutto quello che era previsto per ${esc(monthLabel(PP.m))} è coperto. I soldi possono aspettare, o andare a un obiettivo.</p></div>`}
    <div class="actions"><button class="btn" data-act="ppSkip">Non ora</button>${used ? `<button class="btn primary" data-act="ppGo">Approva ${money(used)}</button>` : `<button class="btn primary" data-act="goNew">Imposta un obiettivo</button>`}</div>`);
  const sh = document.querySelector(".sheet"); if (sh){ sh.scrollTop = scroll; }
}
function ppDone(){ const t = ppReady(); if (t){ S.meta.settings.payDone = t.id; save("meta"); } }
V26.ppSkip = () => { ppDone(); closeSheet(); render(); };
V26.ppGo = () => {
  const P = ppPlan(PP.m), on = P.out.filter(b => !PP.off.has(b.k)); let tot = 0;
  for (const b of on) for (const x of b.l) if (x.give > 0){ setAssigned(PP.m, x.c.id, ((S.assign[PP.m] || {})[x.c.id] || 0) + x.give, "payday"); tot += x.give; }
  ppDone(); closeSheet(); render(); commit(`${money(tot)} messi da parte per ${monthLabel(PP.m)}`);
};

/* ---------- refunds and duplicates ---------- */
function tidyList(){ return cached("tidy", () => {
  const out = [], td = today(), since = addDays(td, -60), all = allTx().filter(t => !t.xfer && !t.start && acct(t.account)?.onBudget), recent = all.filter(t => t.date >= since);
  const used = new Set(all.map(t => t.refundOf).filter(Boolean)), sal = pays().length ? { amount: Math.max(...pays().map(payAmt)) } : null;
  for (const t of recent){
    if (t.amount <= 0 || t.refundOk || t.sched || isSplit(t) || (t.cat && t.cat !== "rta") || (sal && t.amount >= sal.amount * .65)) continue;
    const p = normPayee(t.payee);
    const o = all.filter(x => x.amount < 0 && !used.has(x.id) && x.date <= t.date && daysBetween(x.date, t.date) <= 120 && -x.amount >= t.amount && (p ? normPayee(x.payee) === p : t.amount >= 1000 && x.amount === -t.amount))
      .sort((a, b) => (Math.abs(a.amount + t.amount) - Math.abs(b.amount + t.amount)) || b.date.localeCompare(a.date))[0];
    if (!o) continue; const c = isSplit(o) ? (o.parts.find(x => x.amount === -t.amount) || o.parts[0]).cat : o.cat; if (!cat(c)) continue;
    out.push({ k: "refund", t, o, c });
  }
  const key = t => t.account + "|" + t.amount, by = {}; recent.forEach(t => (by[key(t)] = by[key(t)] || []).push(t));
  const habit = {}; all.filter(t => t.date >= addDays(td, -120)).forEach(t => { const k = normPayee(t.payee) + "|" + t.amount; habit[k] = (habit[k] || 0) + 1; });
  for (const l of Object.values(by)){ if (l.length < 2) continue; l.sort((a, b) => a.date.localeCompare(b.date) || (a.ts || 0) - (b.ts || 0));
    for (let i = 1; i < l.length; i++){ const a = l[i - 1], b = l[i], pa = normPayee(a.payee), pb = normPayee(b.payee), gap = daysBetween(a.date, b.date);
      if (b.dupOk || Math.abs(b.amount) < 200 || gap > 3) continue;
      const same = pa && pa === pb ? habit[pa + "|" + b.amount] < 4 : pa && pb ? false : pa || pb ? a.sched || b.sched || (Math.abs(b.amount) >= 1000 && a.cat === b.cat) : gap === 0 && a.cat === b.cat && Math.abs(b.amount) >= 1000 && habit["|" + b.amount] < 4 && (a.memo || "") === (b.memo || "");
      if (same || (!a.trip !== !b.trip && Math.abs(b.amount) >= 200)) out.push(b.trip && !a.trip ? { k: "dup", t: a, o: b } : { k: "dup", t: b, o: a }); } }
  return out;
}); }
V26.tdOpen = () => {
  const l = tidyList(); if (!l.length){ closeSheet(); render(); toast("Tutto in ordine"); return; }
  const nm = t => esc(t.payee || t.memo || catLabel(t));
  openSheet(`<h2>Da controllare</h2>${l.slice(0, 20).map(x => x.k === "refund"
    ? `<div class="td"><p><b>${money(x.t.amount)} da ${nm(x.t)}</b> (${esc(dShort(x.t.date))}): sembra il rimborso di ${money(-x.o.amount)} spesi ${ART("il", esc(dShort(x.o.date)))}.</p><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" data-act="tdRefund" data-id="${x.t.id}">Rimettili in ${esc(cat(x.c).name)}</button><button class="btn sm" data-act="tdNoRefund" data-id="${x.t.id}">Sono entrate</button></div></div>`
    : `<div class="td"><p><b>${nm(x.t)}, ${money(Math.abs(x.t.amount))}</b> compare due volte in ${esc(acct(x.t.account)?.name || "")}: ${esc(dShort(x.o.date))} e ${esc(dShort(x.t.date))}.</p><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="tdKeep" data-id="${x.t.id}">Tieni entrambe</button><button class="btn sm danger" data-act="tdDel" data-id="${x.t.id}">Elimina la seconda</button></div></div>`).join("")}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`);
};
const tdSet = (id, f) => { const x = findTx(id); if (!x) return; f(x.t); save("tx-" + x.m); invalidate(); render(); V26.tdOpen(); };
V26.tdRefund = id => { const x = tidyList().find(q => q.t.id === id && q.k === "refund"); if (x) tdSet(id, t => { t.cat = x.c; t.refundOf = x.o.id; t.refundOk = 1; }); };
V26.tdNoRefund = id => tdSet(id, t => { t.refundOk = 1; if (!t.cat) t.cat = "rta"; });
V26.tdKeep = id => tdSet(id, t => { t.dupOk = 1; });
V26.tdDel = id => { removeTx(id); render(); V26.tdOpen(); };

/* ---------- renewals: contracts that roll over unless you act ---------- */
const rnList = () => S.meta?.renewals || [];
function rnNext(r){ let d = r.date; if (r.every) while (d < today()){ const m = addMonths(mk(d), Number(r.every)); d = `${m}-${pad(Math.min(Number(r.date.slice(8)), dimOf(m)))}`; } return d; }
const rnAct = r => addDays(rnNext(r), -(r.notice || 0));
function rnDue(){ return rnList().map(r => ({ r, d: rnNext(r), act: rnAct(r) })).filter(x => x.act >= today() && daysBetween(today(), x.act) <= 21 && x.r.seen !== x.d); }
function rnView(){
  const l = rnList().slice().sort((a, b) => rnAct(a).localeCompare(rnAct(b)));
  return `<div class="sect"><span class="clabel">Contratti che si rinnovano</span><button class="btn sm" data-act="rnEdit">Aggiungi un rinnovo</button></div>
  <div class="list">${l.length ? l.map(r => { const past = rnNext(r) < today(); return `<button class="li" data-act="rnEdit" data-id="${r.id}"><span class="grow1"><span class="t">${esc(r.name)}</span><span class="s">${past ? "Terminato: " : "Rinnovo: "}${esc(dateLabel(rnNext(r)))}${r.notice && !past ? `, disdici entro ${ART("il", esc(dShort(rnAct(r))))}` : ""}</span></span>${r.amount ? `<b>${money(r.amount)}</b>` : ""}</button>`; }).join("")
    : `<div class="li muted" style="white-space:normal">Telefono, internet, assicurazione, palestra: aggiungi la data e il preavviso, e ti avviso quando puoi ancora disdire.</div>`}</div>`;
}
V26.rnEdit = id => { const r = rnList().find(x => x.id === id) || { id: "", name: "", date: addMonths(curMonth(), 12) + today().slice(7, 8) + "01", notice: 30, every: 12 };
  openSheet(`<h2>${r.id ? "Modifica rinnovo" : "Aggiungi un rinnovo"}</h2><label class="f">Contratto<input id="rn-n" value="${esc(r.name)}" placeholder="per es. Assicurazione auto" autocomplete="off"></label>
    <div class="f2"><label class="f">Si rinnova il<input id="rn-d" type="date" value="${r.date}"></label><label class="f">Poi<select id="rn-e">${[[12, "Ogni anno"], [6, "Ogni 6 mesi"], [3, "Ogni 3 mesi"], [1, "Ogni mese"], [24, "Ogni 2 anni"], [0, "Finisce e basta"]].map(([k, l]) => `<option value="${k}" ${Number(r.every) === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="f">Preavviso per disdire<select id="rn-x">${[[0, "Nessuno"], [14, "14 giorni"], [30, "30 giorni"], [60, "60 giorni"], [90, "90 giorni"]].map(([k, l]) => `<option value="${k}" ${Number(r.notice) === k ? "selected" : ""}>${l}</option>`).join("")}</select></label><label class="f">Costo (facoltativo)<input id="rn-a" inputmode="decimal" value="${r.amount ? plain(r.amount) : ""}" placeholder="0,00"></label></div>
    <div class="actions">${r.id ? `<button class="btn danger" data-act="rnDel" data-id="${r.id}" style="margin-right:auto">Elimina</button>` : ""}<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="rnSave" data-id="${r.id}">Salva</button></div>`); };
V26.rnSave = id => { const n = $("#rn-n").value.trim(), d = $("#rn-d").value; if (!n || !d){ toast("Aggiungi un nome e una data"); return; }
  const r = { id: id || newId(), name: n, date: d, every: Number($("#rn-e").value), notice: Number($("#rn-x").value), amount: Math.abs(parseAmount($("#rn-a").value)) }; const l = S.meta.renewals = rnList().filter(x => x.id !== r.id); l.push(r); save("meta"); closeSheet(); render(); toast("Rinnovo salvato"); };
V26.rnDel = id => { S.meta.renewals = rnList().filter(x => x.id !== id); save("meta"); closeSheet(); render(); toast("Rinnovo eliminato"); };
V26.rnSeen = id => { const r = rnList().find(x => x.id === id); if (r){ r.seen = rnNext(r); save("meta"); render(); } };

/* ---------- life events: a set of what-ifs at once ---------- */
const LE = {
  move:  { t: "Cambio casa", i: "Caparra e trasloco una volta, poi un affitto diverso.", f: [["once", "Caparra, trasloco, mobili", 350000], ["month", "Affitto e bollette: in più ogni mese", 25000], ["inc", "Entrate: in più ogni mese", 0]] },
  car:   { t: "Comprare un’auto", i: "Un anticipo, un prestito se lo prendi, e i costi di gestione.", f: [["once", "Anticipo", 400000], ["loan", "Rata al mese", 24000], ["loanN", "Mesi di prestito", 48], ["month", "Assicurazione, benzina, parcheggio al mese", 18000]] },
  child: { t: "Un figlio in arrivo", i: "Cose da comprare all’inizio, costi mensili ed entrate più basse durante il congedo.", f: [["once", "Per prepararsi", 250000], ["month", "Ogni mese", 45000], ["leave", "Entrate in meno al mese durante il congedo", 60000], ["leaveN", "Mesi di congedo", 6]] },
};
V26.leOpen = (id, v) => { const L = LE[v]; openSheet(`<h2>${L.t}</h2><p class="muted" style="margin-top:-6px">${L.i} Gli importi sono solo un punto di partenza: metti i tuoi.</p>
    <label class="f">Da<input id="le-m" type="month" value="${addMonths(curMonth(), 3)}" min="${addMonths(curMonth(), 1)}" max="${addMonths(curMonth(), 12)}"></label>
    ${L.f.map(([k, l, d]) => `<label class="f">${l}<input data-le="${k}" inputmode="decimal" value="${/N$/.test(k) ? d : plain(d)}"></label>`).join("")}
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="leSave" data-v="${v}">Vedi cosa succede</button></div>`); };
V26.leSave = (id, v) => {
  const m = $("#le-m").value || addMonths(curMonth(), 1), g = k => { const e = document.querySelector(`[data-le="${k}"]`); return e ? (/N$/.test(k) ? Math.max(1, Math.round(Number(e.value.replace(/\D/g, "")) || 0)) : Math.abs(parseAmount(e.value))) : 0; };
  const l = S.meta.whatif = wiList().slice(), add = o => l.push({ id: newId(), from: m, months: null, unit: "eur", name: LE[v].t, ...o });
  if (g("once")) add({ type: "oneoff", amount: -g("once") });
  if (g("month")) add({ type: "spend", amount: g("month") });
  if (g("loan")) add({ type: "spend", amount: g("loan"), months: g("loanN") });
  if (g("inc")) add({ type: "income", amount: g("inc") });
  if (g("leave")) add({ type: "income", amount: -g("leave"), months: g("leaveN") });
  save("meta"); closeSheet(); S.report = "fc"; if (S.view !== "reports") go("reports"); else render(); toast(`${LE[v].t}: aggiunto alla previsione`);
};

/* A student's money for the months ahead isn't waiting for a plan: this month (or the next) is covered, the rest lasts until more arrives. */
const ahead = () => !!lastWeek() && !ppPlan(ppMonth()).out.length;
/* ---------- what to do now: at most four things, most urgent first ---------- */
function todoList(){
  const out = [], B = budgetFor(curMonth()), R = radar90(), unc = uncategorized().length, ed = canEdit();
  if (S.adminWaiting) out.push({ i: "👋", t: `${S.adminWaiting} ${S.adminWaiting === 1 ? `persona chiede` : `persone chiedono`} di entrare`, s: "Approva o rifiuta la richiesta", b: "Controlla", a: "adOpen" });
  if (S.me?.messages) out.push({ i: "✉️", t: `${S.me.messages} ${S.me.messages === 1 ? `messaggio` : `messaggi`} per te`, s: "Qualcuno ha scritto di Phoenix", b: "Leggi", a: "svOpen" });
  if (S.space >= .8) out.push({ i: "📦", t: S.space >= 1 ? "Il tuo spazio è pieno" : `Hai usato ${ART("il", Math.round(S.space * 100))}% del tuo spazio`, s: S.space >= 1 ? "Non si può salvare niente di nuovo finché non fai spazio" : "Elimina vecchi budget o viaggi, o chiedine altro", b: "Vedi", a: "meOpen", hot: S.space >= 1 ? 1 : 0 });
  const pay = ppReady(); if (pay) out.push({ i: "💶", t: `Accredito: ${pay.payee || "Stipendio"}, ${money(B.rta)} da distribuire`, s: "Bollette, quotidiano e obiettivi sono già compilati per te", b: "Vedi il piano", a: "ppOpen", hot: 1 });
  if (R.known && R.below && daysBetween(today(), R.below.d) <= 45) out.push({ i: "📉", t: r9Verdict(R), s: r9Fix(R).replace(/&[^;]+;/g, "'"), b: "Guarda", a: "r9Open", hot: 1 });
  if (B.overspent.length && ed) out.push({ i: "🩹", t: B.overspent.length === 1 ? `${B.overspent[0].name}: ${money(-B.rows[B.overspent[0].id].available)} oltre il budget` : `${B.overspent.length} categorie oltre il budget`, s: "Copri con soldi messi da parte altrove", b: "Copri", a: "cover", id: B.overspent[0].id });
  const own = splitMine(); if (own && own.mine <= -50 && own.to) out.push({ i: "🤝", t: `Devi ${money(-own.mine)} ${ART("a", memberName(own.to))}`, s: "Spese comuni, divise in parti uguali", b: "Salda", a: "settleUp", id: String(-own.mine), v: own.to });
  const sw = sweepInfo(); if (sw) out.push({ i: "🧹", t: `Nelle categorie quotidiane restano ${money(sw.total)}`, s: "Spostali in un obiettivo prima che finisca il mese", b: "Sposta", a: "sweepOpen" });
  if (B.rta < 0 && ed) out.push({ i: "⚖️", t: `Hai pianificato ${money(-B.rta)} più di quello che hai`, s: "Abbassa qualche importo nel Budget", b: "Sistema", a: "tab", v: "budget" });
  if (unc) out.push({ i: "🏷️", t: `${unc} ${unc === 1 ? `transazione` : `transazioni`} senza categoria`, s: "Fino ad allora non contano nel tuo budget", b: "Sistema", a: "showUncat" });
  for (const x of rnDue()) out.push({ i: "📄", t: `${x.r.name} si rinnova ${ART("il", dShort(x.d))}`, s: x.act === x.d ? "Decidi prima di quel giorno" : `Ultimo giorno per disdire: ${dShort(x.act)}`, b: "Fatto", a: "rnSeen", id: x.r.id });
  const td = ed ? tidyList() : []; if (td.length){ const f = td[0], n = f.t.payee || f.t.memo || catLabel(f.t); out.push({ i: "🔍", t: td.length > 1 ? `${td.length} transazioni da controllare` : f.k === "refund" ? `${n} ${money(f.t.amount)} sembra un rimborso` : `${n} ${money(Math.abs(f.t.amount))} compare due volte`, s: "Rimborsi e possibili doppioni", b: "Controlla", a: "tdOpen" }); }
  const risk = atRisk()[0]; if (risk && !B.overspent.includes(risk.c)) out.push({ i: "⏳", t: `${risk.c.name} finisce verso ${ART("il", dShort(risk.runOut))}`, s: `Restano ${money(Math.max(0, risk.av))}, a circa ${money(Math.round(risk.perDay))} al giorno`, b: "Aggiungi soldi", a: "ctxMove", id: risk.c.id });
  if (ed && !S.meta.settings.pays && !["varies", "last"].includes(S.meta.settings.kind) && R.known && pays().length) out.push({ i: "🗓️", t: "Quando arriva lo stipendio, e quanto?", s: `Phoenix stima: ${moneyR(payAmt(pays()[0]))}, ${payOrd(pays()[0].days[0])}`, b: "Imposta", a: "pdEdit", id: "guess" });
  if (!pay && ed && B.rta >= 2000 && !ahead()) out.push({ i: "💶", t: `${money(B.rta)} ancora da pianificare`, s: "Dividili tra bollette, quotidiano e obiettivi", b: "Pianifica", a: "ppOpen" });
  const hid = new Set(S.meta?.radarHide || []), rise = radar().filter(r => r.rise && r.cadence !== "week" && !hid.has(r.key) && daysBetween(r.last, today()) <= 35)[0]; if (rise) out.push({ i: "🔺", t: `${rise.name} costa ${money(rise.rise)} in più`, s: `Ora ${money(rise.yearly)} all’anno`, b: "Vedi", a: "openSubs" });
  const st = S.meta.settings, m0 = curMonth(); if (ed && st.kind === "last" && !(st.until > today())) out.push({ i: "🎓", t: "Quando arrivano i prossimi soldi?", s: "Phoenix calcola poi quanto puoi spendere a settimana", b: "Imposta", a: "unOpen" });
  if (ed && st.taxMonths){ const mo = Number(m0.slice(5)), T = cats().filter(c => c.target?.type === "share"), have = T.reduce((t, c) => t + Math.max(0, B.rows[c.id].available), 0), paid = T.some(c => B.rows[c.id].activity < 0), now = st.taxMonths.includes(mo) && !paid, next = st.taxMonths.includes(mo % 12 + 1);
    if (T.length && (now || next)) out.push({ i: "🏛️", t: now ? "Questo mese si pagano le tasse" : "Il mese prossimo si pagano le tasse", s: `${money(have)} sono già da parte`, b: "Vedi", a: "tab", v: "budget", hot: now ? 1 : 0 }); }
  if (ed && st.share && !(S.members?.length > 1)) out.push({ i: "👥", t: typeof st.share === "string" ? `Invita ${st.share} in questo budget` : "Invita la persona con cui lo condividi", s: "Accede con la sua e-mail e vede lo stesso budget", b: "Invita", a: "obShare" });
  if (window.Pay) Pay.todo(out);
  return out;
}
V26.openSubs = () => { S.report = "subs"; go("reports"); };
function todoCard(){
  const l = todoList(), n = l.slice(0, S.todoAll ? 20 : 3);
  return `<section class="nx" aria-label="Cosa fare adesso"><h2 class="ov-h">${l.length ? "Cosa fare adesso" : "Oggi niente da fare"}</h2>
    ${l.length ? `<div class="nx-l">${n.map(x => `<div class="nx-i${x.hot ? " hot" : ""}"><span class="nx-e" aria-hidden="true">${x.i}</span><span class="grow1"><b>${esc(x.t)}</b><span>${esc(x.s)}</span></span><button class="btn sm${x.hot ? " primary" : ""}" data-act="${x.a}"${x.id ? ` data-id="${esc(x.id)}"` : ""}${x.v ? ` data-v="${x.v}"` : ""}>${x.b}</button></div>`).join("")}</div>${l.length > 3 ? `<button class="btn ghost sm" data-act="nxAll">${S.todoAll ? "Mostra meno" : `altre ${l.length - 3}`}</button>` : ""}`
    : `<p class="muted" style="margin:4px 0 0">Le bollette sono coperte, nessuna categoria è oltre il budget e nessuna sta per finire.</p>`}</section>`;
}
V26.nxAll = () => { S.todoAll = !S.todoAll; render(); };

/* ---------- the overview: where you stand, what to do, what's coming ---------- */
function ovHeadline(){
  const B = budgetFor(curMonth()), R = radar90(), pay = ppReady(); if (pay) return "Payday.";
  if (R.known && R.below && daysBetween(today(), R.below.d) <= 30) return R.below.d === today() ? "I soldi sono pochi in questo momento." : `Attenzione verso ${ART("il", dShort(R.below.d))}.`;
  if (B.overspent.length) return B.overspent.length === 1 ? "Una cosa da sistemare, poi è tutto a posto." : `${B.overspent.length} cose da sistemare, poi è tutto a posto.`;
  return R.nextPay ? "Tutto a posto fino allo stipendio." : "Tutto in linea.";
}
function overviewView(){
  const m = curMonth(), E = engine(), dt = new Date(today() + "T12:00:00").toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
  if (!accts().length) return pageHead("Benvenuto in Phoenix", dt) + `<div class="panel empty"><h2>Aggiungi il tuo primo conto</h2><p>Parti dal conto dove arriva lo stipendio, o porta qui il tuo storico dalla banca o da YNAB.</p><div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn" data-act="import">Importa un file</button><button class="btn primary" data-act="addAccount">Aggiungi conto</button></div></div>`;
  const B = budgetFor(m), earned = earnedFor(m), R = radar90();
  const spent = spendingByCat([m]), spentTotal = spent.reduce((t, x) => t + x.v, 0); S.spMonths = [m];
  const nw = accts().reduce((t, a) => t + (E.bal[a.id] || 0), 0), nwD = nw - netWorthAt(addMonths(m, -1));
  const recent = allTx().sort((x, y) => y.date.localeCompare(x.date) || (y.ts || 0) - (x.ts || 0)).slice(0, 5), have = R.accts.reduce((t, a) => t + (E.bal[a.id] || 0), 0);
  const pd = R.nextPay ? daysBetween(today(), R.nextPay.d) : null, lw = lastWeek(), rw = runway(), dy = drawLasts();
  const own = splitMine(), goals = goalRows(), g = goals.filter(x => x.left)[0], gj = g && g.due ? { ok: "in linea", tight: "tight", no: "serve più tempo" }[goalJudge(g.per, g.left, g.c.id).k] : "";
  const by = S.members?.length > 1 ? allTx().filter(t => t.by && t.by !== myUid() && !t.start && t.date >= addDays(today(), -14)) : [], who = [...new Set(by.map(t => memberName(t.by)))], last = recent[0];
  const row = (a, t, sub, v = "", c = "") => `<button class="mr${c}" ${a}><span class="grow1"><b>${t}</b><span>${sub}</span></span>${v ? `<b class="mr-v">${v}</b>` : ""}<i aria-hidden="true">›</i></button>`;
  const delta = `<em class="${nwD >= 0 ? "up" : "down"}">${nwD >= 0 ? "▲" : "▼"} ${money(Math.abs(nwD))}</em> da ${esc(monthLabel(addMonths(m, -1), true))}`;
  return pageHead(ovHeadline(), esc(cap(dt))) + `${window.Guide ? Guide.card() : ""}
  <div class="ov-now${Math.max(money(have).length, money(B.rta).length) > 10 ? " ov-long" : ""}">
    <div class="ov-m"><span class="ov-l">Nei tuoi conti</span><b class="ov-b" data-count="${have}">${money(have)}</b><span class="ov-s">${lw ? `<button class="lnk" data-act="unOpen">${moneyR(lw.week)} a settimana fino al ${esc(dShort(lw.until))}</button>` : rw && rw.now >= .1 ? `<button class="lnk" data-act="rwOpen">Copre ${esc(howLong(rw.now))} senza lavoro</button>` : dy ? `I tuoi risparmi durano ${esc(howLong(dy))}` : pd == null ? esc(R.accts.map(a => a.name).join(", ")) : pd === 0 ? "Oggi arriva lo stipendio" : `${pd} ${pd === 1 ? `giorno` : `giorni`} allo stipendio`}</span></div>
    <div class="ov-m"><span class="ov-l">${B.rta < 0 ? "Pianificato troppo" : "Da pianificare"}</span><b class="ov-b ${B.rta < 0 ? "down" : ""}">${money(B.rta)}</b>${B.rta > 0 && lw && ahead() ? `<span class="ov-s">Per i prossimi mesi</span>` : B.rta > 0 && canEdit() ? `<button class="lnk" data-act="ppOpen">Pianifica</button>` : B.rta < 0 && canEdit() ? `<a class="lnk" href="#budget">Sistema</a>` : `<span class="ov-s">${B.rta < 0 ? "Abbassa qualche importo" : B.rta > 0 ? "Ancora senza categoria" : "Tutto ha un suo posto"}</span>`}</div>
    <div class="ov-m ov-w"><span class="ov-l">Spese di ${esc(monthLabel(m, true))}</span><b class="ov-b">${money(spentTotal)}</b><span class="ov-s">su ${money(earned)} guadagnati</span></div>
    <div class="ov-m ov-w"><span class="ov-l">Patrimonio netto</span><b class="ov-b">${money(nw)}</b><span class="ov-s">${delta}</span></div>
  </div>
  <div class="ov-2"><div class="ov-c">${scCard()}${window.Pay ? Pay.card() : ""}${todoCard()}${letterCard()}</div>${r9Card()}</div>
  <h2 class="ov-h mr-h">Tutto il resto</h2>
  <div class="panel mr-l">
    ${row(`data-act="rpOpen" data-v="spending"`, `Spese di ${esc(monthLabel(m, true))}`, earned ? `su ${money(earned)} guadagnati` : "Per categoria", money(spentTotal), " ov-n")}
    ${row(`data-act="rpOpen" data-v="nw"`, "Patrimonio netto", delta, money(nw), " ov-n")}
    ${row(`data-act="tab" data-v="goals"`, "Obiettivi", g ? `${esc(g.c.name)}: ${moneyR(g.have)} di ${moneyR(g.amount)}${gj ? `, ${gj}` : ""}` : goals.length ? "Tutti raggiunti" : "Scrivi cosa vuoi e per quando")}
    ${own && own.mine > -50 ? row(`data-act="spOpen"`, "Spese comuni", own.mine < 50 ? "Siete in pari" : "Devi ricevere", own.mine < 50 ? "" : money(own.mine)) : ""}
    ${row(`data-act="tab" data-v="latest"`, "Ultime transazioni", by.length ? `${by.length} aggiunte da ${who.length === 1 ? esc(who[0]) : "altri"} in due settimane` : last ? `${esc(last.payee || catLabel(last) || "Giroconto")}, ${money(last.amount)}` : "Ancora nessuna. Usa “+ Transazione” per registrarne una.")}
  </div>`;
}
V26.sweepOpen = () => { const w = sweepInfo(); if (!w) return;
  openSheet(`<h2>Avanzi di fine mese</h2><p style="margin-top:-6px">Nelle categorie quotidiane restano ${money(w.total)}. Vuoi spostarli in un obiettivo prima che finisca il mese?</p>
    <label class="f">Sposta in<select id="sw-dst">${w.dests.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
    <div class="actions"><button class="btn" data-act="sweepSkip">Non ora</button><button class="btn primary" data-act="sweepGo">Sposta ${money(w.total)}</button></div>`); };
V26.spOpen = () => { const bal = splitBalances(), me = myUid(), l = Object.entries(bal).filter(([u, v]) => Math.abs(v) >= 50);
  openSheet(`<h2>Spese comuni</h2><p class="muted" style="margin-top:-6px">Spese quotidiane, divise in parti uguali${S.meta.split.since ? ` ${ART("dal", esc(dateLabel(S.meta.split.since)))}` : ""}.</p>${l.length ? `<div class="list">${l.sort((a, b) => b[1] - a[1]).map(([u, v]) => `<div class="li"><span class="grow1 t">${u === me ? "Tu" : esc(memberName(u))} ${v > 0 ? (u === me ? "devi ricevere" : "deve ricevere") : u === me ? "devi dare" : "deve dare"}</span><b>${money(Math.abs(v))}</b></div>`).join("")}</div>` : `<p>Siete in pari.</p>`}
    <div class="actions"><button class="btn primary" data-act="cancel">Chiudi</button></div>`); };
V26.rpOpen = (id, v) => { S.report = v; if (v === "spending"){ S.period = "1"; S.repMonth = curMonth(); } go("reports"); };
/* Two pages that open from the Overview. */
const ovBack = `<div style="padding-top:18px"><button class="btn ghost sm" data-act="tab" data-v="overview" style="margin-left:-10px">‹ Panoramica</button></div>`;
function goalsView(){ return ovBack + pageHead("Obiettivi", "Per cosa stai mettendo da parte, e quanto serve ogni mese.", goalRows().length && canEdit() ? `<button class="btn primary" data-act="goNew">Nuovo obiettivo</button>` : "") + goalsCard(); }
function latestView(){
  const l = allTx().filter(t => !t.start).sort((x, y) => y.date.localeCompare(x.date) || (y.ts || 0) - (x.ts || 0)).slice(0, 40); let rows = "", day = "";
  for (const t of l){ if (t.date !== day){ rows += `<div class="dayhd">${esc(dateLabel(t.date))}</div>`; day = t.date; } rows += txRow(t, null, true); }
  return ovBack + pageHead("Ultime transazioni", "Le ultime 40, da tutti i conti.") + feedCard() + `${S.members?.length > 1 && l.length ? `<div class="sect"><h2 class="ov-h">Tutto</h2></div>` : ""}<div class="list">${rows || `<div class="li muted">Ancora nessuna transazione. Usa “+ Transazione” per registrarne una.</div>`}</div>`;
}

/* ---------- you, partner, household: filter spending by who paid ---------- */
function whoBar(){
  if (!S.members || S.members.length < 2) return "";
  return `<div class="wi-presets" style="margin:0 0 12px" role="group" aria-label="Spese di chi"><button class="qa-chip${!S.who ? " on" : ""}" data-act="who" data-v="">Tutti</button>${S.members.map(x => `<button class="qa-chip${S.who === x.user_id ? " on" : ""}" data-act="who" data-v="${esc(x.user_id)}">${esc(x.user_id === myUid() ? "Tu" : x.name)}</button>`).join("")}</div>`;
}
V26.who = (id, v) => { S.who = v || null; render(); };
const whoPaid = t => t.paidBy || t.by || myUid();
function spendingBy(months){
  if (!S.who) return spendingByCat(months);
  const set = new Set(months), o = {}; for (const t of spendTx()) if (set.has(mk(t.date)) && whoPaid(t) === S.who) o[t.cat] = (o[t.cat] || 0) - t.amount;
  return Object.entries(o).map(([k, v]) => ({ id: k, name: cat(k).name, v })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
}

/* ================= reading a month (lr-): one-offs, what comes next, and what to do about it =================
   The steps follow from this budget's own numbers: every one names an amount and what it's based on, and most can be done with one tap.
   They're worked out new each time, so a step that's done disappears and the next one takes its place. */
const PUT_ASIDE = /sav|invest|risparm|poupan/i;
const putAside = c => PUT_ASIDE.test(c.name) || c.slow || c.once || ["balance", "bydate", "share"].includes(c.target?.type);
const niceUp = c => { const s = c < 20000 ? 500 : 1000; return Math.ceil(c / s) * s; };
const stepMonth = () => Number(today().slice(8)) < 20 ? curMonth() : addMonths(curMonth(), 1);            // late in the month, the next one is what can still be planned
const plainMonths = () => cached("tracked", () => new Set(fullMonths(36)));
/* what each category cost in a stretch of days, without one-offs: { cat: { v, n } } */
function usualBy(from, to){ return cached("ub" + from + to, () => { const o = {}; for (const t of spendTx()) if (t.date >= from && t.date <= to && !isOnce(t)){ const r = o[t.cat] = o[t.cat] || { v: 0, n: 0 }; r.v -= t.amount; if (t.amount < 0) r.n++; } return o; }); }
const usualOf = m => usualBy(m + "-01", m + "-31"), sumV = o => Object.values(o).reduce((s, r) => s + r.v, 0);
const oncesIn = (from, to) => spendTx().filter(t => t.date >= from && t.date <= to && t.amount < 0 && isOnce(t)).sort((a, b) => a.amount - b.amount);
/* Costs of a month that aren't there every month: planned ones, and what happened a year ago. */
function comingIn(m){ return cached("cm" + m, () => {
  const a = m + "-01" < today() ? today() : m + "-01", b = `${m}-${pad(dimOf(m))}`, out = [], names = new Set(), B = budgetFor(m), put = x => { const k = normPayee(x.name); if (names.has(k)) return; names.add(k); out.push({ ...x, have: x.cat && B.rows[x.cat] ? Math.max(0, B.rows[x.cat].available) >= x.amount : false }); };
  if (b < today()) return out;
  for (const s of scList()) if (s.amount < 0 && !["week", "2w", "month"].includes(s.freq)) for (const d of scOccurrences(s, a, b)) put({ name: s.name, amount: -s.amount, cat: s.cat, d });
  for (const r of rnList()) if (r.amount && r.every !== 1 && rnNext(r) >= a && rnNext(r) <= b) put({ name: r.name, amount: r.amount, d: rnNext(r) });
  const hide = new Set(S.meta?.radarHide || []); for (const r of radar()) if (["quarter", "year"].includes(r.cadence) && !hide.has(r.key) && r.next >= a && r.next <= b) put({ name: r.name, amount: r.amount, cat: r.cat, d: r.next });
  for (const x of yearAgo(a, b)) put({ name: x.name, amount: x.amount, cat: x.cat, d: x.d, ago: x.t.id, was: x.t.date });
  return out.sort((x, y) => x.d.localeCompare(y.d)); }); }
function monthSteps(m){ return cached("steps" + m, () => {
  const nm = stepMonth(), have = plainMonths(), l4 = [0, 1, 2, 3].map(i => addMonths(m, -i)).filter(x => have.has(x)), prev = l4.slice(1), now = usualOf(m), out = [], done = new Set(), B = budgetFor(curMonth());
  if (!l4.length || l4[0] !== m) return out;
  const add = (w, x) => out.push({ w, ...x });
  // 1. a usual month costs more than what comes in
  if (l4.length >= 3){ const l3 = l4.slice(0, 3), inn = l3.reduce((s, x) => s + incomeBetween(x + "-01", x + "-31"), 0) / 3, cost = l3.reduce((s, x) => s + sumV(usualOf(x)), 0) / 3;
    if (inn > 0 && cost > inn * 1.03 && cost - inn >= 2000){ const by = {}; l3.forEach(x => { for (const k in usualOf(x)) by[k] = (by[k] || 0) + usualOf(x)[k].v / 3; }); const cut = Object.keys(by).map(cat).filter(c => c && !isEss(c) && !putAside(c)).sort((a, b) => by[b.id] - by[a.id]).slice(0, 2);
      add(100, { i: "⚖️", t: `Un mese normale costa ${moneyR(cost - inn)} più di quanto guadagni`, s: `Escono circa ${moneyR(cost)} ed entrano ${moneyR(inn)}, senza le una tantum.${cut.length ? ` C’è più margine in ${cut.map(c => `${c.name} (${moneyR(by[c.id])})`).join(say(" e "))}.` : ""}`, why: "Una volta va bene, se i soldi erano da parte. Ogni mese vuol dire che il piano è più grande delle entrate.", b: "Provalo", a: "lrCut", id: cut[0]?.id || "" }); } }
  // 2. an amount that is always missed, and 3. one that is never used up
  for (const c of cats()){ if (c.hidden || c.ccAccount || c.owed || c.year || putAside(c)) continue;
    const set = ["monthly", "setaside"].includes(c.target?.type) ? c.target.amount : 0, l = l4.filter(x => S.assign[x]).map(x => ({ sp: usualOf(x)[c.id]?.v || 0, as: S.assign[x][c.id] || 0 })); if (l.length < 3 || !l[0].sp) continue;
    const plan = set || Math.round(median(l.map(y => y.as))), over = l.filter(y => y.sp > (set || y.as) + 200).length, need = l.slice(0, 3).reduce((s, y) => s + y.sp, 0) / 3; if (!plan) continue;
    if (over >= 2 && l[0].sp > plan + 200 && need >= plan * 1.08){ const v = niceUp(need), times = Math.round(l4.slice(0, 3).reduce((s, x) => s + (usualOf(x)[c.id]?.n || 0), 0) / Math.min(3, l4.length)), n0 = Math.floor(plan / (need / Math.max(1, times))), fit = !isEss(c) && times >= 3 && n0 >= 1 && n0 < times ? n0 : 0; done.add(c.id); add(80 + Math.min(9, (v - plan) / 5000), { i: "🎚️", up: v - plan, t: `${c.name}: metti ${moneyR(v)}, non ${moneyR(plan)}`, s: `${over === l.length ? `Ha sforato in tutti gli ultimi ${l.length} mesi` : `Ha sforato in ${over} degli ultimi ${l.length} mesi`} e costa circa ${moneyR(need)}.${fit ? ` ${moneyR(plan)} sono circa ${fit} ${fit === 1 ? `acquisto` : `acquisti`} al mese, e ne fai ${times}.` : ""}`, why: fit ? "Vanno bene entrambe le strade, basta scegliere: metti quanto serve davvero e abbassa qualcos’altro, oppure compra meno spesso. Un importo che sfori ogni mese non aiuta in nessun caso." : "Un importo che sfori ogni mese non ti aiuta a decidere. Metti quanto serve davvero e abbassa qualcos’altro.", b: `Metti ${moneyR(v)}`, a: "lrSet", id: c.id, v: String(v) }); }
    else { const top = Math.max(...l.slice(0, 3).map(y => y.sp)), v = niceUp(top); if (l.slice(0, 3).every(y => y.sp > 0 && y.sp <= plan * .85) && plan - v >= 1000){ done.add(c.id); add(40, { i: "🪙", free: plan - v, t: `${c.name}: bastano ${moneyR(v)}`, s: `Metti da parte ${moneyR(plan)} e in tre mesi non hai mai usato più di ${moneyR(top)}. Così liberi ${moneyR(plan - v)} al mese.`, why: "I soldi che avanzano sempre servono di più altrove.", b: `Metti ${moneyR(v)}`, a: "lrSet", id: c.id, v: String(v) }); } }
  }
  const free = out.filter(x => x.free).sort((a, b) => b.free - a.free)[0]; if (free && out.some(x => x.up)) free.w = 79;           // where the raise can come from, right after it
  // 4. extra costs on their way
  const come = comingIn(nm).filter(x => !x.have), sure = come.filter(x => !x.ago); if (come.length){ const l = sure.length ? sure : come, sum = l.reduce((s, x) => s + x.amount, 0);
    if (sum >= 2000) add(sure.length ? 90 : 60, { i: "📅", t: sure.length ? `Tieni da parte ${moneyR(sum)} per ${monthOnly(nm)}` : `${cap(monthOnly(nm))} può portare ${moneyR(sum)} di spese extra`, s: l.slice(0, 3).map(x => `${x.name} ${moneyR(x.amount)}${x.ago ? "" : `, ${dShort(x.d)}`}`).join("; ") + (sure.length ? "." : say(", come un anno fa.")), why: "Le spese che arrivano una volta l’anno sono quelle che rompono un piano. Metti via i soldi prima di distribuire il resto.", b: l.length === 1 ? "Vedi" : "Vedi", a: "lrComing", v: nm }); }
  // 5. one thing that cost clearly more than usual
  if (prev.length >= 2){ const u = {}; prev.forEach(x => { for (const k in usualOf(x)){ const r = u[k] = u[k] || { v: 0, n: 0 }; r.v += usualOf(x)[k].v / prev.length; r.n += usualOf(x)[k].n / prev.length; } });
    const x = Object.keys(now).map(k => ({ c: cat(k), v: now[k].v, n: now[k].n, u: u[k]?.v || 0, un: u[k]?.n || 0 })).filter(x => x.c && !putAside(x.c) && !done.has(x.c.id) && !x.c.year && !(x.c.target?.at > m + "-31") && x.u > 0 && x.un >= 1.5 && x.v - x.u >= Math.max(2000, x.u * .25)).sort((a, b) => (b.v - b.u) - (a.v - a.u))[0];
    if (x){ const n0 = Math.round(x.un), often = x.n - n0 >= 2 && x.n >= x.un * 1.3, each = x.v / x.n; add(70, { i: "🔎", t: often ? `${x.c.name}: ${x.n} volte invece di ${n0}` : `${x.c.name}: ${moneyR(x.v - x.u)} in più del solito`,
      s: often ? `Sono ${moneyR(x.v - x.u)} in più del solito. Tornando a ${n0} volte, a circa ${moneyR(each)} l’una, costa di nuovo ${moneyR(each * n0)}.` : `Circa ${moneyR(each)} ogni volta invece di ${moneyR(x.u / x.un)}. Con un limite di ${moneyR(x.u / 4.35)} a settimana torna normale.`,
      why: often ? "È più facile cambiare quante volte che quanto: scegli in quali giorni farlo e salta gli altri." : "Guarda i due o tre più grossi. Di solito la differenza è tutta lì.", b: "Vedi", a: "hbSee", id: x.c.id, v: m }); } }
  // 6. one-offs keep coming: a pot for them
  const q = quarters(), jar = cats().find(c => c.once && !c.hidden), l12 = oncesIn(addDays(today(), -365), today()).length; if (q && q.once >= 1000 && !(jar && (jar.target?.amount || 0) >= q.once * .8)){ const v = niceUp(q.once);
    add(oncesIn(m + "-01", m + "-31").length ? 75 : 50, { i: "🧰", t: `Metti da parte ${moneyR(v)} al mese per le una tantum`, s: `Nell’ultimo anno ne hai avute ${l12}. Sono circa ${moneyR(q.once)} al mese.`, why: "Non puoi sapere quale sarà la prossima, solo che ci sarà. Con dei soldi pronti, un telefono rotto è una seccatura e non un problema.", b: `Metti da parte ${moneyR(v)}`, a: "lrPot", v: String(v) }); }
  // 7. a price that went up, 8. money without a job
  const hid = new Set(S.meta?.radarHide || []), rise = radar().filter(r => r.rise && r.cadence !== "week" && !hid.has(r.key) && mk(r.last) >= m).sort((a, b) => b.rise - a.rise)[0]; if (rise) add(35, { i: "🔺", t: `${rise.name} costa ${money(rise.rise)} in più`, s: `Ora sono ${moneyR(rise.yearly)} l’anno. Tienilo, cambia piano o disdici.`, why: "I piccoli aumenti su cose che quasi non noti si sommano.", b: "Vedi", a: "openSubs" });
  if (B.rta >= 2000 && !ahead()) add(30, { i: "💶", t: `${money(B.rta)} senza uno scopo`, s: "Dividili tra bollette, vita quotidiana e obiettivi.", why: "I soldi senza uno scopo si spendono senza accorgersene.", b: "Pianifica", a: "ppOpen" });
  return out.sort((a, b) => b.w - a.w); }); }
/* For a week: what runs out first, and where the money can come from. */
function weekSteps(){ return cached("wsteps", () => {
  const td = today(), end = `${curMonth()}-${pad(dimOf(curMonth()))}`, left = daysBetween(td, end) + 1, B = budgetFor(curMonth()), risk = atRisk(), span = daysBetween(addMonths(curMonth(), -3) + "-01", curMonth() + "-01"), pace = spendByCatBetween(addMonths(curMonth(), -3) + "-01", addDays(curMonth() + "-01", -1));
  const spare = everydayCats().filter(c => !risk.some(r => r.c === c)).map(c => ({ c, v: (B.rows[c.id]?.available || 0) - (pace[c.id] || 0) / span * left })).filter(x => x.v >= 500).sort((a, b) => b.v - a.v);
  let used = 0; return risk.slice(0, 2).map(r => { const need = r.perDay * left - r.av, from = spare.find(x => x.v >= Math.min(need, 1000)) || (B.rta - used >= need ? { c: { id: "rta" }, v: B.rta - used } : null), v = from ? Math.min(Math.ceil(need / 500) * 500, Math.floor(from.v / 100) * 100) : 0; if (from?.c.id === "rta") used += v; else if (from) from.v -= v;
    return { i: "⏳", t: r.av <= 0 ? `${r.c.name}: soldi finiti` : `${r.c.name} finisce verso ${ART("il", dShort(r.runOut))}`, s: `${r.av > 0 ? `${money(r.av)} per ${left} ${left === 1 ? `giorno` : `giorni`} fanno ${money(Math.floor(r.av / left))} al giorno; di solito ne spendi ${money(Math.round(r.perDay))}.` : `Di solito spendi ${money(Math.round(r.perDay))} al giorno, e ${left === 1 ? `manca` : `mancano`} ${left} ${left === 1 ? `giorno` : `giorni`}.`}${!from ? "" : from.c.id === "rta" ? ` ${money(B.rta)} ancora da pianificare.` : ` ${from.c.name} può cedere ${moneyR(v)}.`}`,
      why: from ? "Spostare soldi di proposito non è sforare. Scoprirlo a fine mese sì." : "Nessun’altra categoria ha soldi da cedere: questi devono bastare.", ...(from ? { b: from.c.id === "rta" ? `Aggiungi ${moneyR(v)}` : `Sposta ${moneyR(v)}`, a: "lrMove", id: r.c.id, v: `${from.c.id}|${v}` } : { b: "Vedi", a: "hbSee", id: r.c.id, v: curMonth() }) }; }); }); }
const letterSteps = (kind, P) => kind === "weekly" ? weekSteps() : monthSteps(mk(P.to)).slice(0, 3);
/* One thing that went well: the biggest drop against usual that isn't savings, or money kept. */
function wentWell(L, steps){ const d = L.moves.filter(x => !steps.some(s => s.id === x.c.id) && x.d <= -1500 && x.usual > 0 && !putAside(x.c)).sort((a, b) => a.d - b.d)[0];
  return d ? `${d.c.name}: ${moneyR(-d.d)} in meno del solito.` : L.kind !== "weekly" && L.income > L.spent ? `Hai tenuto ${moneyR(L.income - L.spent)} di quello che è entrato.` : ""; }
/* What the numbers of this letter teach, in one or two sentences. Always about what happened here. */
function letterLesson(L){
  if (L.kind === "weekly") return L.usual && L.pct > 8 ? "Una settimana cara dice poco. Se lo sono tre di fila, l’importo del mese è troppo basso o qualcosa è cambiato." : "";
  const kept = L.income - L.spent;
  if (L.once && L.baseUsual) return L.base <= L.baseUsual * 1.08 ? "Non è stato un brutto mese. È arrivata una spesa grossa, il resto era come sempre. Giudicati sul numero senza una tantum, e metti via qualcosa ogni mese per la prossima." : "Due cose insieme: una spesa una tantum e un mese già più caro. La una tantum è passata. Il resto è ciò che puoi cambiare.";
  if (L.income && kept < 0) return "È uscito più di quanto è entrato, e non per una spesa una tantum. Una volta va bene, se i soldi erano da parte. Se il prossimo mese è uguale, il piano è più grande delle entrate.";
  if (L.usual && L.pct > 8) return "Un mese caro è normale. Guarda quale categoria l’ha fatto salire, non il totale: il totale non ti dice cosa cambiare.";
  if (L.income && kept > 0) return "Il numero da guardare è quanto tieni, più di quanto spendi. Decidi a cosa serve prima che inizi il nuovo mese, o se ne va da solo.";
  return "Dopo tre mesi Phoenix sa cosa è normale per te, e questa lettera diventa più precisa.";
}
const stepRow = (x, ed) => `<div class="lr-i"><span class="nx-e" aria-hidden="true">${x.i}</span><div class="lr-t"><b>${esc(x.t)}</b><span>${esc(x.s)}</span><em>${esc(x.why)}</em>${x.b && (ed || ["hbSee", "openSubs", "lrComing", "lrCut"].includes(x.a)) ? `<button class="btn sm" data-act="${x.a}"${x.id ? ` data-id="${esc(x.id)}"` : ""}${x.v ? ` data-v="${esc(x.v)}"` : ""}>${esc(x.b)}</button>` : ""}</div></div>`;
let LR = null;                                                                          // the letter that's open, to draw it again after a step
function lrAgain(){ invalidate(); render(); if (!LR) return; const y = document.querySelector(".sheet")?.scrollTop || 0; openLetter(LR.kind, LR.back); const s = document.querySelector(".sheet"); if (s) s.scrollTop = y; }
V26.lrSet = (id, v) => { const c = cat(id); if (!c || !canEdit()) return; c.target = { ...(["monthly", "setaside"].includes(c.target?.type) ? c.target : { type: "monthly" }), amount: Number(v), at: today() }; save("meta"); lrAgain(); commit(`${c.name}: ${moneyR(Number(v))} al mese`); };
V26.lrMove = (id, v) => { const [from, a] = v.split("|"); if (!cat(id) || from !== "rta" && !cat(from) || !canEdit()) return; moveBetween(curMonth(), from, id, Number(a), "cover"); lrAgain(); commit(`Spostati ${moneyR(Number(a))} in ${cat(id).name}`); };
V26.lrPot = (id, v) => { if (!canEdit()) return; let c = cats().find(c => c.once && !c.hidden);
  if (!c){ let g = groups().find(x => !x.sys && /goal|saving|obiettiv|risparm|meta/i.test(x.name)) || groups().find(x => !x.sys); if (!g){ g = { id: newId(), name: say("Obiettivi") }; S.meta.groups.push(g); } c = { id: newId(), group: g.id, name: say("Una tantum"), emoji: "🧰", once: 1 }; S.meta.cats.push(c); }
  c.target = { type: "setaside", amount: Number(v) }; save("meta"); lrAgain(); commit("Le una tantum ora hanno il loro posto nel budget"); };
V26.lrOnce = id => { const [i, leg] = id.split("|"), f = findTx(i), t = f && legs(f.t).find(x => (x.leg || 0) === Number(leg)); if (!t || !canEdit()) return; f.t.once = isOnce(t) ? 0 : 1; save("tx-" + f.m); lrAgain(); };
V26.lrCut = id => { closeSheet(); S.report = "fc"; go("reports"); setTimeout(() => wiSheet({ type: "spend", from: addMonths(curMonth(), 1), months: null, unit: "pct", pct: -15, cat: id }), 260); };
V26.lrComing = (id, v) => { const l = comingIn(v), ed = canEdit(), e = document.querySelector(".lr-c"); if (e){ e.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  openSheet(`<h2>In arrivo ${ART("a", esc(monthOnly(v)))}</h2>${comingList(l, ed)}<div class="actions"><button class="btn primary" data-act="cancel">Chiudi</button></div>`); };
const comingList = (l, ed) => `<div class="list hb-l">${l.map(x => `<div class="li"><span class="grow1"><span class="t">${esc(x.name)}</span><span class="s">${x.ago ? `Un anno fa, il ${esc(dShort(x.was))}` : esc(dayLong(x.d))}${x.have ? ", i soldi ci sono" : ""}</span></span><b>${moneyR(x.amount)}</b>${x.ago && ed ? `<span class="hb-b"><button class="btn sm" data-act="hbPlan" data-id="${esc(x.ago)}">Pianifica</button><button class="btn sm ghost" data-act="hbNo" data-id="${esc(x.ago)}">Non torna</button></span>` : ""}</div>`).join("")}</div>`;

/* ================= v2.6: the letter as a 20-second story (st-) ================= */
let ST = null;
const safeTxt = (s, pre) => s.perDay == null ? "" : s.perDay < 100 ? `<p>Fino ${payEnds() ? `a fine mese` : `allo stipendio`} non restano soldi per le spese quotidiane.</p>` : `<p>${pre} <b>${money(s.perDay)}</b> al giorno.</p>`;
function storySlides(kind, back = 0){
  const L = buildLetter(kind, back), P = L.P, N = PW[kind], out = [], ab = Math.abs(L.pct ?? 0);
  const steps = back ? [] : letterSteps(kind, P), nm = stepMonth(), word = L.pct == null || !L.usual ? N.your : ab <= 8 ? N.normal : L.pct > 0 ? (ab > 40 ? N.dear : N.more) : ab > 40 ? N.least : N.less;
  const d = L.once ? L.base - L.baseUsual : L.spent - L.usual, mx = Math.max(L.spent, L.usual, 1);
  out.push(`<p class="st-k">${esc(L.label)}</p><h2>${word}</h2><div class="st-n" data-to="${L.spent}">${money(L.spent)}</div><p>${kind === "weekly" ? "per le cose di tutti i giorni" : "spesi in tutto"}${L.once ? `. <b>${money(L.once)}</b> erano una tantum. Senza, ${ab <= 8 ? "è quanto spendi di solito" : `sono <b>${money(Math.abs(d))} ${d > 0 ? "più" : "meno"}</b> del solito`}` : L.usual ? `, ${ab <= 8 ? "circa quanto spendi di solito" : `<b>${money(Math.abs(d))} ${d > 0 ? `in più` : `in meno`}</b> del solito`}` : ""}.</p>
    ${L.usual ? `<div class="st-bars"><div><i style="--w:${(L.spent / mx * 100).toFixed(0)}%"></i><span>${N.This}</span></div><div class="dim"><i style="--w:${(L.usual / mx * 100).toFixed(0)}%"></i><span>Di solito</span></div></div>` : ""}`);
  const put = /sav|invest|risparm|poupan/i, mv = L.moves.filter(x => x.usual > 0 && !put.test(x.c.name) && Math.abs(x.d) >= 800)[0];
  if (mv){ const p = Math.round(mv.d / mv.usual * 100), m2 = Math.max(mv.now, mv.usual);
    out.push(`<div class="st-e" aria-hidden="true">${esc(catEmoji(mv.c))}</div><h2>${esc(mv.c.name)} ${p > 0 ? "in aumento" : "in calo"}.</h2><div class="st-n">${p >= 150 ? `${(mv.now / mv.usual).toLocaleString(locale(), { maximumFractionDigits: 1 })}×` : `${p > 0 ? "+" : "−"}${Math.abs(p)}%`}</div><p>${money(mv.now)} contro ${money(Math.round(mv.usual))} di solito.${L.moves[1] && L.moves[1].usual && Math.abs(L.moves[1].d) > 800 ? L.moves[1].d > 0 === mv.d > 0 ? ` Anche ${esc(L.moves[1].c.name)} ${L.moves[1].d > 0 ? `in aumento` : `in calo`}, di ${money(Math.abs(L.moves[1].d))}.` : ` ${esc(L.moves[1].c.name)} invece ${L.moves[1].d > 0 ? `in aumento` : `in calo`}, di ${money(Math.abs(L.moves[1].d))}.` : ""}</p>
      <div class="st-bars"><div><i style="--w:${(mv.now / m2 * 100).toFixed(0)}%"></i><span>${N.This}</span></div><div class="dim"><i style="--w:${(mv.usual / m2 * 100).toFixed(0)}%"></i><span>Di solito</span></div></div>`); }
  const l = spendTx().filter(t => t.date >= P.from && t.date <= P.to && t.amount < 0);
  if (l.length){
    if (kind === "weekly"){
      const v = Array.from({ length: 7 }, (_, i) => { const x = addDays(P.from, i); return { d: x, v: Math.max(0, spendBetween(x, x)) }; }), top = v.reduce((a, b) => b.v > a.v ? b : a), big = l.filter(t => t.date === top.d).sort((a, b) => a.amount - b.amount)[0], free = v.filter(x => !x.v).length;
      if (top.v) out.push(`<h2>Il giorno più caro: ${new Date(top.d + "T12:00:00").toLocaleDateString(locale(), { weekday: "long" })}.</h2><div class="st-days">${v.map(x => `<div class="${x === top ? "on" : ""}"><i style="--h:${(x.v / top.v * 100).toFixed(0)}%"></i><span>${new Date(x.d + "T12:00:00").toLocaleDateString(locale(), { weekday: "narrow" })}</span></div>`).join("")}</div><p>${money(top.v)} in quel giorno${big ? `, soprattutto ${esc(big.payee || cat(big.cat)?.name || "")}` : ""}.${free ? ` ${free} ${free === 1 ? `giorno` : `giorni`} senza spendere niente.` : ""}</p>`);
    } else { const big = L.once ? L.lone.slice(0, 4) : l.sort((a, b) => a.amount - b.amount).slice(0, 3); out.push(`<h2>${L.once ? big.length === 1 ? "La una tantum." : "Le una tantum." : "I tre più grandi."}</h2><ol class="st-l">${big.map(t => `<li><span>${esc(t.payee || cat(t.cat)?.name || "")}</span><b>${money(-t.amount)}</b></li>`).join("")}</ol>${L.once ? `<p>${big.length === 1 ? "Non dice come vivi." : "Non dicono come vivi."} Il resto sì.</p>` : ""}`); }
  }
  if (kind === "weekly" && !back){ const up = expectedAll(today(), addDays(today(), 6)).filter(x => !x.inflow), s = safeToSpend();
    out.push(up.length ? `<h2>${up.length === 1 ? "Un pagamento" : `${up.length} pagamenti`} questa settimana.</h2><ol class="st-l">${up.slice(0, 5).map(x => `<li><span>${esc(x.name)}<small>${esc(dayLong(x.next))}</small></span><b>${money(x.amount)}</b></li>`).join("")}</ol>${safeTxt(s, "Seguendo il piano, puoi spendere circa")}` : `<h2>Una settimana tranquilla in arrivo.</h2><p>Nessun pagamento regolare nei prossimi sette giorni.</p>${safeTxt(s, "Puoi spendere circa")}`); }
  else if (kind !== "weekly" && L.income){ const k = L.income - L.spent; out.push(`<h2>${k >= 0 ? `Hai messo da parte` : `Hai usato in più`}</h2><div class="st-n" data-to="${Math.abs(k)}">${money(Math.abs(k))}</div><p>Entrati ${money(L.income)}, usciti ${money(L.spent)}.${k > 0 ? ` È ${ART("il", Math.round(k / L.income * 100))}% di quello che hai guadagnato.` : ""}</p>`); }
  if (!back && steps.length) out.push(`<h2>${kind === "weekly" ? "Cosa fare." : `Per ${esc(monthOnly(nm))}.`}</h2><ol class="st-l st-s">${steps.map(x => `<li><span>${esc(x.t)}<small>${esc(x.s)}</small></span></li>`).join("")}</ol><button class="btn st-go" data-act="stReport">Fallo ora</button>`);
  else if (!back){ const t = todoList().filter(x => x.a !== "adOpen")[0];
    out.push(t ? `<h2>Una cosa da fare.</h2><p class="st-big">${esc(t.t)}.</p><p>${esc(t.s)}.</p><button class="btn st-go" data-act="stDo" data-v="${t.a}|${esc(t.id || "")}|${t.v || ""}">${t.b}</button>` : `<h2>Niente da fare.</h2><p class="st-big">Le bollette sono coperte, nessuna categoria è oltre il budget.</p><p>${N.bye}</p>`); }
  return { L, out };
}
function openStory(kind, back = 0){
  closeSheet(); const s = storySlides(kind, back); ST = { kind, back, i: 0, ...s, el: document.createElement("div"), was: document.activeElement };
  ST.el.className = "st"; ST.el.setAttribute("role", "dialog"); ST.el.setAttribute("aria-modal", "true"); ST.el.setAttribute("aria-label", "La tua lettera");
  document.body.appendChild(ST.el); document.documentElement.classList.add("st-on"); stPaint();
}
function stPaint(){
  const { i, out, el, L } = ST, n = out.length, last = i === n - 1, tone = n > 1 ? Math.round(i / (n - 1) * 4) : 4;
  el.className = "st st-t" + tone;
  el.innerHTML = `<div class="st-top"><div class="st-p" aria-hidden="true">${out.map((_, k) => `<i class="${k <= i ? "on" : ""}"></i>`).join("")}</div><button class="st-x" data-act="stClose" aria-label="Chiudi">×</button></div>
    <button class="st-tap st-prev" data-act="stPrev" aria-label="Indietro" ${i ? "" : "hidden"}></button><button class="st-tap st-next" data-act="stNext" aria-label="Avanti" ${last ? "hidden" : ""}></button>
    <div class="st-c" aria-live="polite">${out[i]}</div>
    <div class="st-foot">${last ? `<button class="btn" data-act="stReport">Leggi il report completo</button><button class="btn st-go2" data-act="stClose">Fatto</button>` : `<span aria-hidden="true">Tocca per continuare</span><button class="btn st-skip" data-act="stReport">Report completo</button>`}</div>`;
  if (last) markLetterRead(L.id);
  el.tabIndex = -1; el.focus({ preventScroll: true });
  const nEl = el.querySelector(".st-n[data-to]"); if (nEl && !S.hideNow && !matchMedia("(prefers-reduced-motion: reduce)").matches && DISP.motion !== "reduce"){ const to = Number(nEl.dataset.to), t0 = performance.now(); const step = t => { const k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3); nEl.textContent = money(Math.round(to * e)); if (k < 1 && nEl.isConnected) requestAnimationFrame(step); }; requestAnimationFrame(step); }
}
function stEnd(){ if (!ST) return; ST.el.remove(); document.documentElement.classList.remove("st-on"); const w = ST.was; ST = null; render(); if (w && w.isConnected) w.focus({ preventScroll: true }); }
V26.stNext = () => { if (ST && ST.i < ST.out.length - 1){ ST.i++; stPaint(); } };
V26.stPrev = () => { if (ST && ST.i){ ST.i--; stPaint(); } };
V26.stClose = () => { if (ST){ markLetterRead(ST.L.id); stEnd(); } };
V26.stReport = () => { const { kind, back } = ST; markLetterRead(ST.L.id); stEnd(); openLetter(kind, back); };
V26.stDo = (id, v) => { const [a, i, vv] = v.split("|"); V26.stClose(); const b = document.createElement("button"); b.dataset.act = a; if (i) b.dataset.id = i; if (vv) b.dataset.v = vv; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); };
V26.pushQuiet = () => { const p = letterPrefs(); p.quiet = !p.quiet; setLetterPrefs(p); pushSyncPrefs(); openSettings(); };
/* a tapped notice opens the story (#story-weekly) or the access requests (#people) */
function openFromHash(){ const h = location.hash.slice(1), k = (h.match(/^story-(weekly|monthly|quarterly)$/) || [])[1]; if (!k && h !== "people" && h !== "service") return; history.replaceState(null, "", location.pathname + location.search + "#overview"); S.view = "overview"; if (k && accts().length) openStory(k); else if (h === "people" && S.me?.admin) V26.adOpen(); else if (h === "service" && S.me?.admin) V26.svOpen(); }
V26.stOpen = (id, v) => openStory(v, Number(id) || 0);
document.addEventListener("keydown", e => { if (!ST) return; if (e.key === "ArrowRight") V26.stNext(); else if (e.key === "ArrowLeft") V26.stPrev(); else if (e.key === "Escape") V26.stClose(); else return; e.preventDefault(); });
let stX = null; document.addEventListener("touchstart", e => { stX = ST ? e.touches[0].clientX : null; }, { passive: true });
document.addEventListener("touchend", e => { if (!ST || stX == null) return; const d = e.changedTouches[0].clientX - stX; stX = null; if (Math.abs(d) > 50){ e.preventDefault(); d < 0 ? V26.stNext() : V26.stPrev(); } });

/* ================= v2.6: people (pl-, ad-, me-): your account, who is in a plan, who may join =================
   Every rule here is enforced again by the database; these screens only ask. */
const canRpc = () => BACKEND === "supabase" && S.mode === "cloud";
const demoOnly = () => { toast("Funziona dopo che hai fatto l’accesso"); };
async function loadMe(){ if (BACKEND !== "supabase") return; try { const m = await rpc("pw_me", {}); if (m){ S.me = m; S.meOld = false; S.adminWaiting = m.admin ? (m.waiting || 0) : 0; S.space = m.used != null && m.space ? m.used / m.space : 0; if (m.name) S.userName = m.name; } } catch(_) {} }
const rpcMsg = e => said((e.message || "Qualcosa è andato storto").replace(/^.*?:\s*(?=[A-Z])/, ""));
/* What the database and the sign-in service answer, in English. The right-hand side is what people read. */
const SAID = {
  "not on the Phoenix Wealth invite list": "Questo account non è ancora nella lista degli invitati di Phoenix",
  "Only the plan's owner can do that": "Può farlo solo il proprietario del piano",
  "only the plan owner can share it": "Solo il proprietario del piano può condividerlo",
  "Enter a valid e-mail address": "Inserisci un’e-mail valida",
  "Enter a valid e-mail address, so you can get an answer": "Inserisci un’e-mail valida, così puoi ricevere una risposta",
  "no access to this plan": "Non hai più accesso a questo budget",
  "no write access to this plan": "Puoi vedere questo piano ma non modificarlo",
  "no access to this trip": "Non hai più accesso a questo viaggio",
  "sign in first": "Prima accedi",
  "admins only": "Può farlo solo chi gestisce Phoenix",
  "You own a plan other people use. Make someone else the owner first, or remove them.": "Sei proprietario di un piano usato da altri. Prima passalo a qualcun altro, o rimuovi le altre persone.",
  "You own this plan. Make someone else the owner first.": "Sei proprietario di questo piano. Prima passalo a qualcun altro.",
  "The admin account can't be deleted from the app": "L’account dell’amministratore non si può eliminare dall’app",
  "Too many open invitations": "Troppi inviti aperti",
  "You can only change your own name": "Puoi cambiare solo il tuo nome",
  "Write a message of up to 2,000 letters": "Scrivi un messaggio di massimo 2.000 caratteri",
  "Type your name": "Scrivi il tuo nome",
  "Names can have up to 40 letters": "I nomi possono avere al massimo 40 lettere",
  "Use a name of 1 to 40 letters": "Usa un nome da 1 a 40 lettere",
  "Use a name of 1 to 60 letters": "Usa un nome da 1 a 60 lettere",
  "Too many tries. Ask the person who invited you for a link.": "Troppi tentativi. Chiedi un link a chi ti ha invitato.",
  "Too many requests right now. Try again in an hour.": "Troppe richieste in questo momento. Riprova tra un’ora.",
  "Too many messages right now. Try again later.": "Troppi messaggi in questo momento. Riprova più tardi.",
  "That person isn't in this plan": "Quella persona non è in questo piano",
  "A trip can have up to 40 people": "Un viaggio può avere al massimo 40 persone",
  "Give the trip a name of up to 60 letters": "Dai al viaggio un nome di massimo 60 lettere",
  "Only the person who made this trip can do that": "Può farlo solo chi ha creato il viaggio",
  "Only the person who made this trip can remove people": "Solo chi ha creato il viaggio può rimuovere persone",
  "Only a finished trip can be taken off your list": "Puoi togliere dall’elenco solo un viaggio finito",
  "The person who made the trip stays in it": "Chi ha creato il viaggio resta dentro",
  "They are part of an expense. Take them out of it first.": "Fa parte di una spesa. Prima toglila da lì.",
  "This trip is finished. Reopen it to make changes.": "Questo viaggio è finito. Riaprilo per fare modifiche.",
  "No more bills can be read today. You can still add the items yourself.": "Per oggi non si possono leggere altri conti. Puoi sempre aggiungere le voci a mano.",
  "You sent three reminders here today. Try again tomorrow.": "Oggi hai già mandato tre promemoria qui. Riprova domani.",
  "Write up to 160 letters": "Scrivi al massimo 160 caratteri",
  "You're not part of this any more": "Non ne fai più parte",
  "This trip is finished, so nobody new can be added.": "Questo viaggio è finito, quindi non si possono aggiungere altre persone.",
  "This trip can't be brought back": "Questo viaggio non si può recuperare",
  "This trip has 3,000 expenses. Start a new one.": "Questo viaggio ha 3.000 spese. Iniziane uno nuovo.",
  "You have 100 trips. Delete an old one first.": "Hai 100 viaggi. Prima eliminane uno vecchio.",
  "This link doesn't work any more. Ask your friend for a new one.": "Questo link non funziona più. Chiedine uno nuovo a chi te l’ha mandato.",
  "That name is already on the list": "Quel nome è già nell’elenco",
  "That name is already on the list. Pick it, or add an initial.": "Quel nome è già nell’elenco. Scegli quello, o aggiungi un’iniziale.",
  "That name belongs to someone with an account. Pick another or add yours.": "Quel nome è di una persona con un account. Scegline un altro o aggiungi il tuo.",
  "The parts don't add up to the total": "Le quote non corrispondono al totale",
  "Every part has to be zero or more": "Ogni quota deve essere zero o più",
  "That expense isn't complete": "Quella spesa non è completa",
  "Someone in this expense isn't in the trip": "In questa spesa c’è qualcuno che non è nel viaggio",
  "A payment goes from one person to another": "Un pagamento va da una persona a un’altra",
  "This photo is too big. Try another one.": "Questa foto è troppo grande. Provane un’altra.",
  "This photo can't be used. Try another one.": "Questa foto non si può usare. Provane un’altra.",
  "There's no space left for this photo. Delete an old trip or budget first.": "Non c’è più spazio per questa foto. Prima elimina un vecchio viaggio o budget.",
  "The person who made this trip has no space left. Ask them to make some.": "Chi ha creato questo viaggio non ha più spazio. Chiedi di liberarne un po’.",
  "That's a lot of photos for one day. Try again tomorrow.": "Sono tante foto per un giorno solo. Riprova domani.",
  "New password should be different from the old password.": "Scegli una password che qui non hai mai usato",
  "Invalid Refresh Token": "L’accesso è scaduto. Accedi di nuovo."
};
const said = m => SAID[m] || m;
const viaTxt = v => v.replace(/^the budget (?=“)/, say("il budget ")).replace(/^the trip (?=“)/, say("il viaggio ")).replace(/^In the trip /, say("Nel viaggio "));   // written by the database
V26.meOpen = () => { if (canRpc()) loadMe().then(() => { const b = $("#me-sp"); if (b) b.innerHTML = acSpace(); }); openSheet(`<h2>Il tuo account</h2>
    <label class="f">Il tuo nome<input id="me-n" value="${esc(S.userName || "")}" autocomplete="name" maxlength="40"></label>
    <p class="muted small" style="margin-top:-4px">Le persone con cui condividi un piano vedono questo nome. Accedi come <b>${esc(session?.email || "sample@example.com")}</b>.</p>
    <div class="actions" style="justify-content:flex-start"><button class="btn primary" data-act="meName">Salva nome</button></div>
    <h3 style="margin-top:20px">Password</h3><label class="f">Nuova password<input id="me-p" type="password" autocomplete="new-password" minlength="10" placeholder="Almeno 10 caratteri"></label>
    <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="mePw">Cambia password</button></div>${acMe()}<div id="me-sp">${acSpace()}</div>
    <h3 style="margin-top:20px">I tuoi dati</h3><div class="actions" style="justify-content:flex-start;margin-top:0"><button class="btn" data-act="export">Scarica tutto (JSON)</button><button class="btn" data-act="exportCsv">Transazioni (CSV)</button><button class="btn" data-act="pvOpen">Chi può vedere cosa</button></div>${acLinks()}
    <details class="me-d"><summary>Elimina il mio account</summary><p class="muted small">Elimina il tuo accesso e ogni piano in cui ci sei solo tu. Dai piani condivisi esci tu, e il piano resta agli altri. Se sei proprietario di un piano condiviso, prima passalo a qualcuno. I viaggi che hai creato passano a un’altra persona con un account, o vengono eliminati se nessun altro ne ha uno; il tuo nome resta su quello che hai pagato. I backup vengono cancellati dopo 30 giorni.</p>
      <label class="f">Scrivi la tua e-mail per confermare<input id="me-x" type="email" autocomplete="off"></label><button class="btn danger" data-act="meDelete">Elimina il mio account</button></details>
    <div class="actions"><button class="btn ghost" data-act="signout" style="margin-right:auto">Esci</button><button class="btn" data-act="cancel">Chiudi</button></div>`); };
V26.meName = async () => { const n = $("#me-n").value.trim(); if (!n){ toast("Scrivi il tuo nome"); return; } if (!canRpc()) return demoOnly(); try { await rpc("pw_set_name", { p_name: n }); S.userName = n; await loadMembers(); render(); toast("Nome salvato"); } catch (e){ toast(rpcMsg(e)); } };
V26.mePw = async () => { const p = $("#me-p").value; if (!canRpc()) return demoOnly(); const bad = await pwProblem(p, session?.email); if (bad){ toast(bad); return; } try { await supaAuth("user", { password: p }, "PUT", await freshToken()); $("#me-p").value = ""; toast("Password cambiata"); } catch (e){ toast(rpcMsg(e)); } };
V26.meDelete = async () => { if (!canRpc()) return demoOnly(); if ($("#me-x").value.trim().toLowerCase() !== (session?.email || "").toLowerCase()){ toast("Non è l’e-mail con cui hai fatto l’accesso"); return; }
  try { if (dirty.size) await flush(); await rpc("pw_delete_account", {}); dirty.clear(); storeSession(null); try { ["phoenix.wealth.push", "phoenix.wealth.lock", PLAN_KEY].forEach(k => localStorage.removeItem(k)); } catch(_) {} S.authNote = "Il tuo account è stato eliminato."; await signOut(); } catch (e){ toast(rpcMsg(e)); } };
V26.authUp = (id, v) => { S.authEmail = ($("#au-email")?.value || "").trim(); S.authUp = !!v; S.authMsg = S.authNote = ""; render(); if (!/^#(join|signin)/.test(location.hash)) history.replaceState(null, "", location.pathname + "#signin"); };
V26.authHome = (id, v) => { if (window.PhoenixLanding) PhoenixLanding.to(v || "hero"); };
V26.pvOpen = () => openSheet(`<h2>Chi può vedere cosa</h2><ul class="pv-l"><li><b>Il tuo piano</b> si apre solo per te e per le persone che aggiungi. Il database rifiuta tutti gli altri, anche chi usa Phoenix.</li><li><b>Un viaggio</b> mostra persone, spese e saldi a chi ne fa parte e a chiunque abbia il link privato. Non mostra mai un budget, un conto o un’e-mail. Chi ha creato il viaggio può sostituire il link in qualsiasi momento.</li><li><b>Chi gestisce Phoenix</b> vede il tuo nome, la tua e-mail, quando hai usato l’app l’ultima volta e quanto spazio occupi, mai i tuoi soldi. Si occupa del database, quindi tecnicamente potrebbe arrivare ai dati salvati, come in ogni servizio. Non esiste una schermata per farlo, e non guarda se non sei tu a chiedere di sistemare qualcosa.</li><li><b>Nessun collegamento alla banca.</b> Aggiungi tu le transazioni o importi un file. Phoenix non ha mai le credenziali della banca.</li><li><b>Niente pubblicità, niente tracciamento</b>, e niente viene venduto o ceduto.</li><li><b>Dove sono conservati:</b> da Supabase, a Francoforte. Le pagine arrivano da Vercel, che conserva anche dei backup cifrati che non può aprire. Questo dispositivo tiene una copia del tuo budget finché non esci, così Phoenix si apre anche senza connessione. Puoi disattivarla nelle Impostazioni.</li><li><b>Le notifiche delle lettere</b> nominano una categoria e una percentuale, mai un importo. Puoi fare in modo che non dicano niente di personale.</li><li><b>Se te ne vai:</b> scarica tutto o elimina il tuo account quando vuoi. I backup vengono cancellati dopo 30 giorni.</li></ul>${acLinks()}<div class="actions"><button class="btn primary" data-act="cancel">Chiudi</button></div>`);

/* Someone you shared with who has no account yet: their personal link, sent from here. Only the admin can. */
async function plLink(email, fresh){
  let c; try { c = ((await rpc("pw_admin_people", {})).people.find(p => p.email === email) || {}).code; } catch (e){ toast(rpcMsg(e)); return; }
  if (!c){ toast(`${email} può aprire “${S.plan.name}” al prossimo accesso`); V26.plOpen(); return; }
  openSheet(`<h2>${fresh ? "Condiviso. Ora invia il link" : "Invia il link"}</h2><p><b>${esc(email)}</b> non ha ancora un account. Con questo link personale può crearne uno. Funziona una volta sola e solo per quell’e-mail.</p><p class="muted small">Vedrà “${esc(S.plan.name)}” e può iniziare un budget suo, che nessun altro vede.</p><div class="actions"><button class="btn" data-act="plOpen">Più tardi</button><button class="btn primary" data-act="adLink" data-id="${esc(email)}" data-v="${esc(c)}">Invia il link</button></div>`);
}
V26.plLink = (id, v) => plLink(v);

const ROLE_L = { owner: "Proprietario", editor: "Può modificare", viewer: "Può vedere" };
V26.plOpen = async () => {
  let P = { members: (S.members || []).map(m => ({ ...m, email: "" })), invites: [] };
  if (canRpc()) try { P = await rpc("pw_plan_people", { p_plan: S.plan.plan_id }) || P; } catch(_) {}
  const own = !S.plan || S.plan.role === "owner", me = myUid();
  openSheet(`<h2>Persone in “${esc(S.plan?.name || "Piano di esempio")}”</h2>
    <div class="list">${P.members.map(m => `<div class="li"><span class="fd-av" aria-hidden="true">${esc((m.name || "?")[0].toUpperCase())}</span><span class="grow1"><span class="t">${esc(m.name)}${m.user_id === me ? " (tu)" : ""}</span><span class="s">${esc(m.email || ROLE_L[m.role])}</span></span>${own && m.user_id !== me ? `<select class="pl-r" data-plr="${esc(m.user_id)}" data-was="${m.role}" aria-label="Cosa può fare ${esc(m.name)}"><option value="editor" ${m.role === "editor" ? "selected" : ""}>Può modificare</option><option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Può vedere</option><option value="owner">Rendi proprietario</option><option value="remove">Rimuovi</option></select>` : `<span class="muted small">${ROLE_L[m.role]}</span>`}</div>`).join("") || `<div class="li muted">Solo tu.</div>`}
      ${P.invites.map(v => `<div class="li"><span class="fd-av" aria-hidden="true">✉︎</span><span class="grow1"><span class="t">${esc(v.email)}</span><span class="s">${v.allowed ? "Invito inviato, non ancora aperto" : "In attesa che Gabriel dia il via"}</span></span>${own && v.allowed && S.me?.admin ? `<button class="btn sm" data-act="plLink" data-v="${esc(v.email)}">Invia link</button>` : ""}${own ? `<button class="btn sm ghost" data-act="plCancel" data-v="${esc(v.email)}">Annulla</button>` : ""}</div>`).join("")}</div>
    ${own ? `<div class="panel" style="margin-top:16px"><h3 style="margin:0 0 4px">Aggiungi qualcuno</h3><p class="muted small" style="margin:0 0 10px">Accede con la sua e-mail e vede questo piano accanto al suo. Vedrà tutto quello che c’è in questo piano.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><input id="sh-email" class="fld" type="email" inputmode="email" autocomplete="off" placeholder="their@email.com" style="flex:1;min-width:180px"><select id="sh-role" class="fld"><option value="editor">Può modificare</option><option value="viewer">Può vedere</option></select><button class="btn primary" data-act="sharePlan">Condividi</button></div></div>` : ""}
    ${S.plan ? `<div class="actions" style="justify-content:flex-start">${own ? `<button class="btn sm" data-act="plRename">Rinomina il piano</button>${S.plans.length > 1 ? `<button class="btn sm danger" data-act="plDelete">Elimina il piano</button>` : ""}` : `<button class="btn sm danger" data-act="plLeave">Esci da questo piano</button>`}</div>` : ""}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`);
};
document.addEventListener("change", async e => { const u = e.target.dataset && e.target.dataset.plr; if (!u) return; const v = e.target.value, n = memberName(u);
  if (v === "owner" && !confirm(`Vuoi rendere ${n} proprietario? Potrai ancora modificare, ma solo quella persona potrà aggiungere o rimuovere altri.`) || v === "remove" && !confirm(`Rimuovere ${n}? Perde subito l’accesso a questo piano. Quello che ha aggiunto resta.`)){ e.target.value = e.target.dataset.was; return; }
  if (!canRpc()) return demoOnly();
  try { await rpc("pw_member_set", { p_plan: S.plan.plan_id, p_user: u, p_role: v }); S.plans = await rpc("pw_my_plans", {}) || S.plans; S.plan = S.plans.find(p => p.plan_id === S.plan.plan_id) || S.plan; await loadMembers(); render(); toast(v === "remove" ? `${n} non ha più accesso` : "Salvato"); V26.plOpen(); } catch (err){ toast(rpcMsg(err)); e.target.value = e.target.dataset.was; } });
V26.plCancel = async (id, v) => { try { await rpc("pw_invite_cancel", { p_plan: S.plan.plan_id, p_email: v }); toast("Invito annullato"); V26.plOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.plRename = () => promptSheet("Rinomina il piano", "Nome del piano", S.plan.name, async n => { try { await rpc("pw_rename_plan", { p_plan: S.plan.plan_id, p_name: n }); S.plan.name = n; render(); toast("Piano rinominato"); } catch (e){ toast(rpcMsg(e)); } });
async function planGone(msg){ await Copy.wipePlan(S.plan.plan_id); clearPlan(); S.plan = null; closeSheet(); S.mode = "loading"; render(); try { await supaLoad(); S.mode = "cloud"; } catch(e){ S.mode = e.status === 401 ? "auth" : "unreachable"; } render(); toast(msg); }
V26.plLeave = async id => { const p = (S.plans || []).find(x => x.plan_id === id) || S.plan; if (!canRpc()) return demoOnly(); if (!confirm(`Uscire da “${p.name}”? Per tornare servirà un nuovo invito.`)) return; try { await rpc("pw_leave", { p_plan: p.plan_id }); if (p.plan_id === S.plan?.plan_id) await planGone("Sei uscito dal piano"); else { S.plans = S.plans.filter(x => x !== p); render(); toast("Sei uscito dal piano"); } } catch (e){ toast(rpcMsg(e)); } };
/* Deleting a budget takes two steps: what goes, then its name typed out. */
V26.plDelete = id => { const p = (S.plans || []).find(x => x.plan_id === id) || S.plan; if (!p) return; if (!canRpc()) return demoOnly();
  if (S.plans.length < 2){ openSheet(`<h2>Questo è il tuo unico budget</h2><p>Creane prima un altro, poi potrai eliminare “${esc(p.name)}”. Per lasciare del tutto Phoenix, vai in Il tuo account.</p><div class="actions"><button class="btn" data-act="cancel">Chiudi</button><button class="btn primary" data-act="newPlan">Nuovo budget</button></div>`); return; }
  openSheet(`<h2>Eliminare “${esc(p.name)}”?</h2><p>Spariscono conti, spese, obiettivi e lettere${p.members > 1 ? `, per tutte le ${p.members} persone che ne fanno parte` : ""}. Non si può annullare.</p>${p.plan_id === S.plan?.plan_id ? `<p><button type="button" class="lnk" data-act="export">Scarica prima una copia</button></p>` : ""}<div class="actions"><button class="btn" data-act="cancel">Tienilo</button><button class="btn danger" data-act="plDelete2" data-id="${esc(p.plan_id)}">Continua</button></div>`); };
V26.plDelete2 = id => { const p = S.plans.find(x => x.plan_id === id); openSheet(`<h2>Confermi?</h2><label class="f">Scrivi “${esc(p.name)}” per eliminarlo<input id="pl-del" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="actions"><button class="btn" data-act="cancel">Tienilo</button><button class="btn danger go" id="pl-go" data-act="plDeleteGo" data-id="${esc(id)}" disabled>Elimina per sempre</button></div>`, () => { const i = $("#pl-del"); i.focus(); i.oninput = () => { $("#pl-go").disabled = i.value.trim().toLowerCase() !== p.name.trim().toLowerCase(); }; }); };
V26.plDeleteGo = async (id, v, e, el) => { el.disabled = true; try { await rpc("pw_delete_plan", { p_plan: id }); if (id === S.plan?.plan_id) await planGone("Budget eliminato"); else { S.plans = S.plans.filter(p => p.plan_id !== id); closeSheet(); render(); toast("Budget eliminato"); } } catch (x){ el.disabled = false; toast(rpcMsg(x)); } };

/* Gabriel's screen: who asked to join, who is in. No financial data is available here. */
const agoTxt = d => { if (!d) return "nessun accesso finora"; const n = daysBetween(d.slice(0, 10), today()); return n <= 0 ? "ultimo accesso oggi" : n === 1 ? "ultimo accesso ieri" : n < 60 ? `ultimo accesso ${n} giorni fa` : `ultimo accesso ${dateLabel(d.slice(0, 10))}`; };
V26.adOpen = async () => {
  let D; try { D = await rpc("pw_admin_people", {}); } catch (e){ toast(rpcMsg(e)); return; }
  S.adminWaiting = D.requests.length; S.adPeople = D.people;
  openSheet(`<h2>Chi può usare Phoenix</h2><p class="muted" style="margin-top:-6px">Un account ha bisogno del tuo sì: qui, condividendo un budget, o partecipando a un viaggio creato da te. Vedi chi sono, mai i loro soldi.</p>
    ${D.requests.length ? `<h3>Chiedono di entrare</h3>${D.requests.map(q => `<div class="td"><p><b>${esc(q.name || q.email)}</b><br><span class="muted small">${esc(q.email)}, ${esc(dateLabel(q.at.slice(0, 10)))}${q.via ? `, invito a un piano da ${esc(q.via)}` : ""}</span>${q.note ? `<br>“${esc(viaTxt(q.note))}”` : ""}</p><div class="row" style="gap:8px"><button class="btn sm primary" data-act="adSet" data-v="approve" data-id="${esc(q.email)}">Fai entrare</button><button class="btn sm" data-act="adSet" data-v="decline" data-id="${esc(q.email)}">Rifiuta</button></div></div>`).join("")}` : ""}
    <h3 style="margin-top:16px">Fai entrare qualcuno</h3><div class="row" style="gap:8px;flex-wrap:wrap"><input id="ad-e" class="fld" type="email" inputmode="email" autocomplete="off" placeholder="their@email.com" style="flex:1;min-width:180px"><button class="btn primary" data-act="adInvite">Fai entrare</button></div>
    <h3 style="margin-top:20px">Persone</h3><div class="list">${D.people.map(p => `<div class="li ad-p"><span class="fd-av" aria-hidden="true">${esc((p.name || p.email)[0].toUpperCase())}</span><span class="grow1"><span class="t">${esc(p.name || p.email)}</span>${p.name ? `<span class="s">${esc(p.email)}</span>` : ""}<span class="s">${p.joined ? agoTxt(p.seen) + adUse(p) : "non si è ancora iscritto"}</span>${p.via ? `<span class="s">tramite ${esc(viaTxt(p.via))}</span>` : ""}</span>${p.admin ? `<span class="muted small">Amministratore</span>` : `<span class="ad-b">${p.joined ? `<button class="btn sm" data-act="adSpace" data-id="${esc(p.email)}" data-v="${p.space || ""}">Spazio</button>${p.codes ? `<button class="btn sm" data-act="adCodes" data-id="${esc(p.email)}">Reimposta i codici</button>` : ""}<button class="btn sm ghost" data-act="adSet" data-v="remove" data-id="${esc(p.email)}">Blocca</button>` : `<button class="btn sm" data-act="adLink" data-id="${esc(p.email)}" data-v="${esc(p.code || "")}">Invia link</button><button class="btn sm ghost" data-act="adSet" data-v="remove" data-id="${esc(p.email)}">Annulla</button>`}</span>`}</div>`).join("")}</div>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`, null, { wide: true });
};
V26.adSet = async (id, v) => { if (v === "remove" && !confirm(`Vuoi impedire ${ART("a", id)} di aprire Phoenix? I suoi dati restano, e se lo riammetti torna tutto come prima.`)) return;
  try { await rpc("pw_admin_set", { p_email: id, p_action: v }); toast(v === "approve" ? `${id} ora può entrare` : "Fatto"); await V26.adOpen(); render(); if (v === "approve") V26.adLink(id, (S.adPeople || []).find(p => p.email === id)?.code); } catch (e){ toast(rpcMsg(e)); } };
V26.adInvite = () => { const e = $("#ad-e").value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)){ toast("Inserisci la sua e-mail"); return; } V26.adSet(e, "approve"); };
V26.adLink = async (id, code) => { const url = location.origin + location.pathname + "#join" + (code ? "=" + code : ""), text = `Ci sei. Crea qui il tuo account Phoenix con ${id}. Il link è solo per te e funziona una volta: ${url}`;
  if (navigator.share && innerWidth < 900) try { await navigator.share({ text }); return; } catch (e){ if (e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(text); toast("Messaggio copiato. Incollalo e invialo."); } catch(_) { openSheet(`<h2>Invia questo</h2><p style="user-select:text">${esc(text)}</p><div class="actions"><button class="btn primary" data-act="cancel">Chiudi</button></div>`); } };

/* ================= first run (ob-): four ways to start a budget, or none =================
   Which one fits depends on how money comes in, because that changes how you plan:
     steady  the same pay every month: bills first, yearly costs split over 12 months
     varies  up and down: a share for tax first, planned on a slow month, good months build up for slow ones
     last    an amount that has to last: what can be spent each week until more arrives
     pension a pension every month: health and home first, and savings that last
   Every line: [name, emoji, thousandths of a month's money, marks, key]. The amounts are only a first guess to change.
   Marks: d everyday, e essential, y yearly (guessed and typed per year), o off to begin with, p a share of what comes in, b kept back for slow months.
   The key lets an answer (OB_ASK) switch a line on, or say it can go first. */
let OB = null;
const OB_BILLS = [["Affitto o mutuo", "🏠", 300, "e"], ["Luce e gas", "⚡", 40, "e"], ["Internet", "🌐", 12, "e"], ["Telefono", "📱", 8, "e"], ["Abbonamenti", "🔁", 12, "", "subs"], ["Assicurazione", "🛡️", 20, "eo"], ["Rata del prestito", "🏦", 80, "eo", "loan"]];
const OB_EVERY = [["Spesa", "🛒", 140, "de"], ["Ristoranti", "🍽️", 60, "d", "eat"], ["Trasporti", "🚇", 50, "de"], ["Benzina e parcheggi", "⛽", 50, "deo", "car"], ["Animale domestico", "🐕", 30, "eo", "pet"], ["Shopping", "🛍️", 40, "d", "shop"], ["Salute", "💊", 15, "e"], ["Cura personale", "💇", 15, "o"]];
const OB_KIDS = [["Asilo o scuola", "🧸", 100, "eo", "kids"], ["Attività dei bambini", "⚽", 30, "o", "kids"], ["Vestiti dei bambini", "👟", 20, "eo", "kids"]];
const OB_CAR = ["Assicurazione e bollo auto", "🚙", 30, "yeo", "car"], OB_XMAS = ["Natale e compleanni", "🎁", 25, "y"];
const OB_KINDS = {
  steady: { e: "💼", t: "Dipendente", s: "Lo stesso stipendio ogni mese. Prima le bollette, spese annuali divise in 12 mesi.", h: "Stipendio", q: "Fai rendere di più lo stipendio",
    g: () => [["Bollette", OB_BILLS], ["Quotidiano", OB_EVERY],
      ["Una volta l’anno", [["Vacanze", "✈️", 60, "y", "vac"], OB_XMAS, OB_CAR, ["Riparazioni in casa", "🔧", 20, "yo"]], "Scrivi quanto spendi all’anno: metti da parte un po’ ogni mese."],
      ["Obiettivi", [["Emergenze", "🛟", 90, "", "emerg"], ["Un mese in anticipo", "📅", 0, "o", "ahead"], ["Extra per i miei debiti", "🏦", 0, "o", "debt"], ["Qualcosa che desidero", "🎯", 0, "o", "goal"]]]] },
  varies: { e: "🧾", t: "Freelance", s: "Va su e giù. Prima le tasse, e i mesi buoni coprono quelli magri.", h: "Quanto entra", q: "Farli durare tra un lavoro e l’altro",
    g: () => [["Lavoro", [["Tasse e contributi", "🏛️", 0, "pe"], ["Commercialista", "🧮", 30, "e"], ["Programmi e strumenti", "💻", 25, "e"], ["Viaggi di lavoro", "🚆", 20, "o"], ["Nuova attrezzatura", "🖥️", 20, "yo"]]],
      ["Bollette", OB_BILLS], ["Quotidiano", OB_EVERY],
      ["Una volta l’anno", [["Vacanze", "✈️", 50, "y", "vac"], OB_XMAS, OB_CAR], "Scrivi quanto spendi all’anno: metti da parte un po’ ogni mese."],
      ["Mesi magri", [["Mesi magri", "🌧️", 0, "b"]], "Qui va quello che avanza nei mesi buoni, finché copre i mesi che vuoi avere al sicuro."]] },
  last: { e: "🎓", t: "Studente", s: "Una somma che deve durare. Vedi quanto puoi spendere ogni settimana.", h: "Quanto deve durare?", q: "Farli durare di più",
    g: () => [["Bollette", [["Affitto o stanza", "🛏️", 350, "e", "rent"], ["Telefono", "📱", 20, "e"], ["Abbonamenti", "🔁", 15, "", "subs"], ["Luce e gas", "⚡", 40, "eo", "own"], ["Internet", "🌐", 25, "eo", "own"]]],
      ["Quotidiano", [["Spesa", "🛒", 230, "de", "food"], ["Uscite", "🍻", 100, "d", "out"], ["Trasporti", "🚇", 50, "de"], ["Shopping", "🛍️", 40, "d", "shop"]]],
      ["Studi", [["Libri e corsi", "📚", 40, "e"], ["Tasse universitarie", "🎓", 80, "yeo"]]],
      ["Obiettivi", [["Viaggi con gli amici", "🎒", 60, "", "trips"], ["Cuscinetto", "🛟", 40, "e"]]]] },
  pension: { e: "☀️", t: "In pensione", s: "Una pensione ogni mese. Prima salute e casa, e risparmi che durano.", h: "La tua pensione", q: "Vivere con tranquillità",
    g: () => [["Bollette", [["Affitto o mutuo", "🏠", 250, "eo"], ["Luce e gas", "⚡", 80, "e"], ["Telefono e internet", "☎️", 25, "e"], ["Spese di casa", "🏘️", 50, "e"], ["Assicurazione", "🛡️", 20, "eo"], ["Abbonamenti", "🔁", 10, "o", "subs"]]],
      ["Quotidiano", [["Spesa", "🛒", 220, "de"], ["Ristoranti", "🍽️", 40, "d", "eat"], ["Trasporti", "🚇", 30, "de"], ["Benzina e parcheggi", "⛽", 50, "deo", "car"], ["Animale domestico", "🐕", 30, "eo", "pet"], ["Shopping", "🛍️", 30, "d", "shop"]]],
      ["Salute", [["Medicine", "💊", 40, "e"], ["Visite e dentista", "🩺", 30, "ye"], ["Aiuto in casa", "🧹", 150, "eo", "help"]], "Per le visite scrivi quanto spendi all’anno."],
      ["Famiglia e tempo libero", [["Figli e nipoti", "🧒", 50, "o", "fam"], ["Hobby e uscite", "🎨", 30, "", "fun"]]],
      ["Una volta l’anno", [["Vacanze", "✈️", 50, "y", "vac"], OB_XMAS, OB_CAR], "Scrivi quanto spendi all’anno: metti da parte un po’ ogni mese."],
      ["Obiettivi", [["Per gli imprevisti", "🛟", 60, "e", "sur"]]]] } };
/* Three or four questions for each, all optional. Every answer changes the budget: fx says how. */
const OB_EXTRA = "Paga vacanze, Natale e le altre spese annuali, così i mesi normali sono più leggeri.", OB_AIM = "Quello che avanza ogni mese va lì.";
const OB_ASK = {
  steady: [
    { k: "life", q: "Cosa fa parte della tua vita?", many: 1, o: [["car", "🚗 Auto"], ["kids", "🧸 Bambini"], ["pet", "🐕 Animale domestico"], ["loan", "🏦 Prestito"]] },
    { k: "extra", q: "Hai mensilità extra durante l’anno?", o: [["0", "No"], ["1", "Tredicesima"], ["2", "Tredicesima e quattordicesima"]], fx: a => a === "0" ? "Allora le spese annuali si dividono in 12 mesi." : OB_EXTRA },
    { k: "safe", q: "Se lo stipendio si fermasse, per quanto ce la faresti?", o: [["a", "Meno di un mese"], ["b", "Da 1 a 3 mesi"], ["c", "Di più"]], fx: a => a === "a" ? "Allora ogni mese va di più alle emergenze." : a === "b" ? "Il fondo emergenze continua a crescere." : "Allora il fondo emergenze può aspettare e quei soldi sono liberi per altro." },
    { k: "aim", q: "Cosa vuoi soprattutto dai tuoi soldi?", o: [["ahead", "Avere un mese di anticipo"], ["debt", "Meno debiti"], ["goal", "Risparmiare per qualcosa"], ["see", "Vedere dove vanno"]], fx: a => a === "see" ? "Allora non si decide niente al posto tuo: quello che avanza resta libero." : OB_AIM } ],
  varies: [
    { k: "life", q: "Cosa fa parte della tua vita?", many: 1, o: [["car", "🚗 Auto"], ["kids", "🧸 Bambini"], ["pet", "🐕 Animale domestico"], ["loan", "🏦 Prestito"]] },
    { k: "ready", q: "Per quanto tempo vuoi essere al sicuro senza lavoro?", o: [["1", "1 mese"], ["3", "3 mesi"], ["6", "6 mesi"]], fx: () => "Quello che avanza nei mesi buoni si accumula finché li copre." },
    { k: "cut", q: "Cosa taglieresti per primo in un mese magro?", many: 1, o: [["eat", "🍽️ Ristoranti"], ["shop", "🛍️ Shopping"], ["subs", "🔁 Abbonamenti"], ["vac", "✈️ Vacanze"]], fx: () => obStretch() },
    { k: "tax", q: "In quali mesi paghi le tasse?", many: 1, months: 1, fx: () => "Phoenix te lo ricorda il mese prima e mostra quanto c’è da parte." } ],
  last: [
    { k: "home", q: "Dove vivi?", o: [["fam", "Con la mia famiglia"], ["shared", "Appartamento condiviso o studentato"], ["own", "Per conto mio"]], fx: a => a === "fam" ? "Allora niente affitto e meno per la spesa." : a === "own" ? "Allora paghi anche luce e internet." : "" },
    { k: "cut", q: "A cosa rinunceresti per primo se i soldi scarseggiano?", many: 1, o: [["out", "🍻 Uscite"], ["shop", "🛍️ Shopping"], ["trips", "🎒 Viaggi"], ["subs", "🔁 Abbonamenti"]], fx: () => obStretch() },
    { k: "room", q: "Quanto margine vuoi alla fine?", o: [["0", "Non serve"], ["14", "Due settimane"], ["30", "Un mese"]], fx: a => a === "0" ? "" : "Così non è un problema se i prossimi soldi arrivano tardi." } ],
  pension: [
    { k: "life", q: "Per cosa spendi regolarmente?", many: 1, o: [["help", "🧹 Aiuto in casa"], ["fam", "🧒 Figli e nipoti"], ["car", "🚗 Auto"], ["pet", "🐕 Animale domestico"]] },
    { k: "save", q: "Vivi in parte dei tuoi risparmi?", o: [["n", "No"], ["y", "Sì"]], fx: a => a !== "y" ? "" : obCents(OB.sav) && obCents(OB.draw) ? `A questo ritmo durano ${howLong(obCents(OB.sav) / obCents(OB.draw))}.` : "Phoenix mostra quanto durano." },
    { k: "extra", q: "A dicembre ricevi la tredicesima?", o: [["0", "No"], ["1", "Sì"]], fx: a => a === "0" ? "Allora le spese annuali si dividono in 12 mesi." : OB_EXTRA },
    { k: "aim", q: "Cosa conta di più per te?", o: [["sur", "Non restare mai senza"], ["fam", "Aiutare la mia famiglia"], ["fun", "Uscite e hobby"]], fx: () => OB_AIM } ] };
const obCents = v => Math.abs(parseAmount(v || "")), obRound = c => c >= 20000 ? Math.round(c / 1000) * 1000 : c >= 1000 ? Math.round(c / 500) * 500 : c > 0 ? Math.max(100, Math.round(c / 100) * 100) : 0;
/* What there is to plan with in a month, from what was typed. Nothing typed: no guesses. */
function obBase(){
  const i = obPay(), end = OB.until > today() ? addDays(OB.until, Number(OB.a.room || 0)) : null;
  if (OB.kind === "last"){ if (!end) return obCents(OB.bal) || i; const l = laterMonths(end); return Math.round((obCents(OB.bal) + i * l) / Math.max(1, l + (lateStart() ? 0 : 1))); }
  return OB.kind === "varies" ? Math.round(i * (1 - obPct() / 100)) : i + (OB.kind === "pension" && OB.a.save === "y" ? obCents(OB.draw) : 0);
}
const obPaid = () => OB.kind === "steady" || OB.kind === "pension", obPay = () => obCents(OB.in) * (obPaid() ? PAY_N[OB.pd.freq] : 1);      // a month's pay
const obPct = () => Math.min(90, pctOf(OB.pct || "")), obSig = () => [OB.kind, obBase(), OB.pct, OB.share, OB.with, JSON.stringify(OB.a)].join("|");
function obFill(){
  const base = obBase(), sig = obSig(), A = OB.a; if (OB.sig === sig) return; OB.sig = sig;
  const L = OB_KINDS[OB.kind].g(), life = A.life || [], own = OB.share && OB.kind !== "pension";
  if (own){ const who = OB.with || "", me = OB.name || S.me?.name || ""; L.splice(2, 0, ["Soldi personali", [[me ? `Soldi personali di ${me}` : "I miei soldi personali", "👛", 40, "d"], [who ? `Soldi personali di ${who}` : "I suoi soldi personali", "👛", 40, "d"]], "Ognuno li spende senza chiedere."]); }
  if (OB.kind !== "last" && OB.kind !== "pension" && (own || life.includes("kids"))) L.splice(L.findIndex(g => g[0] === "Once a year"), 0, ["Bambini", OB_KIDS]);
  let n = 0; OB.groups = L.map(([name, l, note]) => ({ name, note, l: l.map(([t, e, w, f, k]) => {
    if (k === "emerg" && A.safe === "a") w *= 1.5; if (k === "food" && A.home === "fam") w *= .4;
    const on = k === "rent" ? A.home !== "fam" : k === "own" ? A.home === "own" : k === "emerg" ? A.safe !== "c" : !f.includes("o") || life.includes(k);
    return { id: "o" + n++, n: t, e, k, on, d: f.includes("d"), ess: f.includes("e"), y: f.includes("y"), p: f.includes("p"), b: f.includes("b"), amt: obRound(base * w * (f.includes("y") ? 12 : 1) / 1000) }; }) }));
  const aim = A.aim && A.aim !== "see" && obAll().find(x => x.k === A.aim), left = Math.floor((base - obMonth()) / 500) * 500;
  if (aim && left > 0){ aim.amt = (aim.on ? aim.amt : 0) + left; aim.on = true; }
}
const obAll = () => OB.groups.flatMap(g => g.l), obCuts = () => (OB_ASK[OB.kind].find(q => q.k === "cut")?.o || []).map(o => o[0]);
/* A 13th or 14th salary pays for yearly costs, in order, as far as it goes: { line: cents paid from it }. */
function obCov(){ let left = obPay() * Number(OB.a.extra || 0); const out = {}; if (left) for (const x of obAll()) if (x.on && x.y && x.amt){ out[x.id] = left >= x.amt * .9 ? x.amt : left; left = Math.max(0, left - x.amt); } return out; }
const obMonth = skip => { const c = obCov(); return obAll().filter(x => x.on && !x.p && !x.b && !(skip && skip.includes(x.k))).reduce((s, x) => s + (x.y ? Math.round((x.amt - (c[x.id] || 0)) / 12) : x.amt), 0); };
const obYear = x => { const c = obCov()[x.id] || 0, m = (x.amt - c) / 12; return !x.amt ? say("All’anno") : m < 50 ? say("Dalle mensilità extra") : c ? `${moneyR(m)} al mese, il resto dalle mensilità extra` : `${moneyR(m)} al mese`; };
/* How long a number of months is, in words. */
const howLong = n => n >= 24 ? `circa ${Math.floor(n / 12)} anni` : n >= 10 ? `circa ${Math.round(n)} mesi` : n > .95 && n < 1.05 ? "circa un mese" : `circa ${n.toLocaleString(locale(), { maximumFractionDigits: 1 })} mesi`;
/* What cutting back does: more months for a freelancer, a later day for a student. */
function obStretch(){
  const cut = OB.a.cut || []; if (!cut.length) return ""; obFill(); const m = obMonth(), l = obMonth(cut), bal = obCents(OB.bal); if (!m || l >= m || !bal) return "Phoenix mostra quanto durano in più i tuoi soldi senza.";
  if (OB.kind === "varies") return `Quello che hai ora copre ${howLong(bal / m)} senza lavoro. Senza queste spese, ${howLong(bal / l)}.`;
  return OB.until > today() ? `Senza, i soldi durano fino al ${dShort(addDays(OB.until, Math.round(daysBetween(today(), OB.until) * (m / l - 1))))} circa.` : "Phoenix mostra quanto durano in più i tuoi soldi senza.";
}
function obQ(q){
  const a = OB.a[q.k], has = v => q.many ? (a || []).includes(v) : a === v, o = q.months ? Array.from({ length: 12 }, (_, i) => [String(i + 1), cap(monthLabel(`2027-${pad(i + 1)}`, true))]) : q.o, fx = q.fx && (q.many ? a?.length : a) ? q.fx(a) : "";
  return `<section class="ob-q"><h2>${q.q}</h2><div class="ob-t${q.months ? " ob-mo" : ""}" role="group" aria-label="${esc(q.q)}">${o.map(([v, l]) => `<button data-act="obPick" data-id="${q.k}" data-v="${v}" aria-pressed="${has(v)}">${esc(l)}</button>`).join("")}</div>
    ${q.k === "save" && a === "y" ? `<div class="f2"><label class="f">I tuoi risparmi<input id="ob-sv" inputmode="decimal" autocomplete="off" value="${esc(OB.sav || "")}" placeholder="0,00" data-obs></label><label class="f">Quanto prelevi ogni mese<input id="ob-dr" inputmode="decimal" autocomplete="off" value="${esc(OB.draw || "")}" placeholder="0,00" data-obs></label></div>` : ""}<p class="ob-fx" ${fx ? "" : "hidden"} data-obfx="${q.k}">${esc(fx)}</p></section>`;
}
document.addEventListener("input", e => { if (!OB || !e.target.matches("[data-obs]")) return; obKeep(); const p = document.querySelector('[data-obfx="save"]'); p.hidden = false; p.textContent = OB_ASK.pension.find(q => q.k === "save").fx("y"); });
function obSum(){
  const base = obBase(), m = obMonth(), left = base - m, day = obAll().filter(x => x.on && x.d).reduce((s, x) => s + x.amt, 0), last = OB.kind === "last" && base > 0, end = OB.until > today() ? addDays(OB.until, Number(OB.a.room || 0)) : null, wk = !last ? 0 : end ? weekFor(end, obCents(OB.bal), obCents(OB.in), m - day, lateStart() ? 0 : m - day) : (left + day) * 7 / 30.4;
  const more = [], bal = obCents(OB.bal), slow = obAll().some(x => x.on && x.b);
  if (OB.kind === "varies" && base) more.push(obPct() ? `Calcolato su un mese magro, tolto il ${obPct()}% per le tasse.` : "Calcolato su un mese magro.");
  if (OB.kind === "varies" && bal && m) more.push(`Quello che hai ora copre ${howLong(bal / m)} senza lavoro.`);
  if (last && left >= 0 && wk > 0) more.push(OB.until > today() ? `Tolte bollette e obiettivi, restano ${moneyR(wk)} a settimana fino al ${dShort(OB.until)}.` : `Tolte bollette e obiettivi, restano ${moneyR(wk)} a settimana.`);
  if (OB.kind === "pension" && OB.a.save === "y" && obCents(OB.sav) && obCents(OB.draw)) more.push(`I tuoi risparmi durano ${howLong(obCents(OB.sav) / obCents(OB.draw))}.`);
  if (base && left < 0) more.push(`${moneyR(-left)} in più di quello che c’è. Abbassa qualche importo.`); else if (base && !last && !(slow && left >= 100)) more.push(left >= 500 ? `${moneyR(left)} non hanno ancora un posto. Possono aspettare o andare a un obiettivo.` : "Tutto ha un suo posto.");
  return `<b class="ob-t1${base && left < 0 ? " down" : ""}">${moneyR(m)}</b> <span class="muted">${base ? `su ${moneyR(base)} al mese` : "al mese"}</span>${base ? `<span class="bar" aria-hidden="true"><i style="width:${Math.min(100, m / base * 100).toFixed(0)}%;background:var(${left < 0 ? "--red" : "--accent"})"></i></span>` : ""}<span class="ob-t2">${more.map(esc).join(" ")}</span>`;
}
function obRow(x){
  const v = x.p ? (obPct() || "") : x.b ? "" : x.amt ? plain(x.amt) : "";
  return `<div class="ob-r" data-ob="${x.id}"><span class="emo" aria-hidden="true">${esc(x.e)}</span><span class="grow1"><b>${esc(x.n)}</b>${x.y ? `<span class="muted small" data-oby="${x.id}">${obYear(x)}</span>` : x.p ? `<span class="muted small">Di tutto quello che entra</span>` : x.b ? `<span class="muted small">Si riempie con quello che avanza</span>` : ""}</span>
    ${x.b ? "" : `<span class="ob-n"><input inputmode="decimal" data-obv="${x.id}" value="${v}" placeholder="0" aria-label="${esc(x.n)}">${x.p ? "<i>%</i>" : ""}</span>`}<button class="ob-x" data-act="obOff" data-id="${x.id}" aria-label="Togli ${esc(x.n)}">✕</button></div>`;
}
function welcomeView(){
  if (!OB) OB = { step: 0, name: S.me?.name || "", cur: CUR0, how: "fresh", kind: "", a: {}, pd: { freq: "month" }, acc: say("Conto corrente") };
  const n = 5, bar = `<div class="ob-p" role="progressbar" aria-valuemin="1" aria-valuemax="${n}" aria-valuenow="${OB.step + 1}">${Array.from({ length: n }, (_, i) => `<i class="${i <= OB.step ? "on" : ""}"></i>`).join("")}</div>`;
  const K = OB_KINDS[OB.kind], skip = `<p class="ob-skip"><button class="lnk" data-act="obSkip">${OB.again ? "Non ora" : "Salta, lo preparo io"}</button></p>`;
  const nav = (act, label) => `<div class="actions"><button class="btn" data-act="obBack" style="margin-right:auto">Indietro</button><button class="btn primary" data-act="${act}">${label}</button></div>${skip}`;
  const num = (id, l, v, ph = "0.00") => `<label class="f">${l}<input id="${id}" inputmode="decimal" autocomplete="off" value="${esc(v || "")}" placeholder="${ph}"></label>`;
  const has = OB.again && accts().length, acct1 = has || OB.how === "bank" ? "" : `<div class="f2"><label class="f">Il tuo conto principale<input id="ob-a" value="${esc(OB.acc)}" autocomplete="off"></label>${OB.kind === "last" ? "" : num("ob-b", "Quanto c’è oggi", OB.bal)}</div>`;
  const step = OB.hist ? () => `<h1>Porta il tuo storico</h1><p class="muted">Puoi farlo anche più avanti, dalle Impostazioni.</p><div class="ob-c">${[["ynab", "Da YNAB", "Esporta il piano da lì, poi scegli il file. Conti, categorie e storico arrivano qui."], ["bank", "Dalla mia banca", "Prima scegli un budget di partenza, poi un estratto conto CSV, Excel o OFX."]].map(([k, t, d]) => `<button class="ob-o" data-act="obHow" data-v="${k}"><b>${t}</b><span>${d}</span></button>`).join("")}</div><div class="actions"><button class="btn" data-act="obBack" style="margin-right:auto">Indietro</button></div>` : [
    () => `<h1>Ciao. Per chi è Phoenix?</h1><p class="muted">Il tuo nome lo vedono solo le persone con cui scegli di condividere un piano.</p><label class="f">Il tuo nome<input id="ob-n" value="${esc(OB.name)}" autocomplete="given-name" maxlength="40"></label>
      <label class="f">Valuta<select id="ob-c">${["EUR","USD","GBP","CHF","BRL","CAD","AUD","JPY","SEK","NOK","DKK","PLN"].map(c => `<option ${c === OB.cur ? "selected" : ""}>${c}</option>`).join("")}</select></label><div class="actions"><button class="btn primary" data-act="obNext">Continua</button></div>`,
    () => `<h1>Come arrivano i tuoi soldi?</h1><p class="muted">Phoenix ti prepara un budget di partenza adatto. Puoi cambiare tutto.</p><div class="ob-c">${Object.entries(OB_KINDS).map(([k, x]) => `<button class="ob-o ob-k" data-act="obKind" data-v="${k}"><span class="ob-e" aria-hidden="true">${x.e}</span><span><b>${x.t}</b><span>${x.s}</span></span></button>`).join("")}</div>
      ${OB.again ? `<div class="actions"><button class="btn" data-act="obSkip" style="margin-right:auto">Non ora</button></div>` : `<div class="ob-own"><button class="btn" data-act="obSkip">Salta, lo preparo io</button>${OB.how === "bank" ? "" : `<button class="lnk" data-act="obHist">Ho il mio storico in YNAB o in banca</button>`}</div><div class="actions"><button class="btn ghost" data-act="obBack" style="margin-right:auto">Indietro</button></div>`}`,
    () => `<h1>${K.h}</h1><p class="muted">Lascia vuoto quello che non sai.</p>
      ${OB.kind === "steady" || OB.kind === "pension" ? `${num("ob-i", OB.pd.freq !== "month" ? "Quanto arriva ogni volta" : OB.kind === "pension" ? "La tua pensione al mese" : "Arriva sul conto ogni mese", OB.in)}${payFields(OB.pd)}`
      : OB.kind === "varies" ? `<div class="f2">${num("ob-i", "In un mese magro, circa", OB.in)}${num("ob-t", "Da parte per le tasse, in %", OB.pct, "0")}</div><p class="muted small ob-note">Se parti da un mese magro, quello brutto non fa male. Non sai quanto per le tasse? Chiedi al commercialista e aggiungilo dopo.</p>`
      : `<div class="f2">${num("ob-b", "Sul conto oggi", OB.bal)}<label class="f">Quando ne arrivano altri?<input id="ob-u" type="date" min="${addDays(today(), 1)}" value="${esc(OB.until || "")}"></label></div>${num("ob-i", "Entra ogni mese, se c’è qualcosa", OB.in)}`}
      ${acct1}
      <div class="ob-sh"><span class="grow1">${OB.kind === "pension" ? `<b>Qualcuno mi aiuta con i soldi</b><span class="muted small">Può vedere questo budget o gestirlo con te</span>` : `<b>Condivido questo budget</b><span class="muted small">Con partner, famiglia o coinquilini</span>`}</span>${stSwitch(!!OB.share, "obShareOn", "Condivido questo budget")}</div>
      ${OB.share ? `<label class="f">Il suo nome<input id="ob-w" value="${esc(OB.with || "")}" autocomplete="off" maxlength="40"></label>` : ""}${nav("obNums", "Continua")}`,
    () => `<h1>${K.q}</h1><p class="muted">Salta quelle che vuoi. Ogni risposta cambia il tuo budget.</p>${OB_ASK[OB.kind].map(obQ).join("")}${nav("obAsk", "Vedi il mio budget")}`,
    () => `<h1>Il tuo budget di partenza</h1><p class="muted">${obBase() ? "Questi importi sono solo una prima stima. Cambiali e togli quello che non ti serve." : "Scrivi quanto pensi di spendere. Puoi anche lasciare vuoto."}</p>
      <div class="ob-sum" id="ob-sum" aria-live="polite">${obSum()}</div>
      ${OB.groups.map((g, i) => `<section class="ob-s"><h2>${esc(g.name)}</h2>${g.note ? `<p class="muted small">${esc(g.note)}</p>` : ""}${g.l.some(x => x.on) ? `<div class="ob-l">${g.l.filter(x => x.on).map(obRow).join("")}</div>` : ""}
        <div class="ob-t">${g.l.filter(x => !x.on).map(x => `<button data-act="obOn" data-id="${x.id}">+ ${esc(x.n)}</button>`).join("")}<button class="ob-new" data-act="obNew" data-v="${i}">+ Altro</button></div></section>`).join("")}
      ${nav("obDone", OB.how === "bank" ? "Scegli il file" : OB.again ? "Aggiungi al mio budget" : "Crea il mio budget")}` ][OB.step];
  return `<section class="welcome ob">${bar}${step()}</section>`;
}
const obGo = n => { OB.step = n; render(); scrollTo(0, 0); }, obKeep = () => { const v = i => $(i)?.value.trim(); for (const [k, i] of [["name", "#ob-n"], ["cur", "#ob-c"], ["in", "#ob-i"], ["pct", "#ob-t"], ["bal", "#ob-b"], ["until", "#ob-u"], ["acc", "#ob-a"], ["with", "#ob-w"], ["sav", "#ob-sv"], ["draw", "#ob-dr"]]) if ($(i)) OB[k] = v(i); if (OB.pd) payRead(OB.pd); };
V26.obNext = () => { obKeep(); if (!OB.name){ toast("Scrivi il tuo nome"); $("#ob-n").focus(); return; } obGo(1); };
V26.obBack = () => { obKeep(); if (OB.hist){ OB.hist = false; return obGo(1); } obGo(Math.max(0, OB.step - 1)); };
V26.obHist = () => { OB.hist = true; obGo(1); };
V26.obHow = (id, v) => { OB.hist = false; if (v === "ynab"){ obCreate(true); setTimeout(() => openImport(null), 80); return; } OB.how = v; obGo(1); };
V26.obKind = (id, v) => { if (OB.kind !== v) OB.a = {}; OB.kind = v; obGo(2); };
V26.obShareOn = () => { obKeep(); OB.share = !OB.share; const y = scrollY; render(); scrollTo(0, y); if (OB.share) $("#ob-w")?.focus(); };
V26.obNums = () => { obKeep(); if (obPaid() && OB.pd.freq === "twice" && OB.pd.d1 && OB.pd.d1 === OB.pd.d2){ toast("Scegli due giorni diversi"); return; } if (OB.until && OB.until <= today()){ toast("Scegli un giorno dopo oggi"); return; } obGo(3); };
V26.obAsk = () => { obKeep(); obFill(); obGo(4); };
V26.obPick = (id, v) => { obKeep(); const q = OB_ASK[OB.kind].find(x => x.k === id), a = OB.a[id]; OB.a[id] = q.many ? (a || []).includes(v) ? a.filter(x => x !== v) : [...(a || []), v] : a === v ? undefined : v; obStay(); };
const obStay = () => { const y = scrollY; render(); scrollTo(0, y); }, obItem = id => obAll().find(x => x.id === id);
V26.obOff = id => { const x = obItem(id); if (x.own){ const g = OB.groups.find(g => g.l.includes(x)); g.l.splice(g.l.indexOf(x), 1); } else x.on = false; obStay(); };
V26.obOn = id => { obItem(id).on = true; obStay(); };
V26.obNew = (id, v) => promptSheet("Nuova categoria", "Nome", "", n => { const g = OB.groups[Number(v)]; g.l.push({ id: "n" + Date.now(), n, e: guessEmoji(n), on: true, own: true, amt: 0, d: g.l.some(x => x.d), y: g.l.every(x => x.y) }); obStay(); });
document.addEventListener("input", e => { const id = e.target.dataset?.obv; if (!id || !OB) return; const x = obItem(id); if (x.p) OB.pct = e.target.value; else x.amt = obCents(e.target.value);
  if (x.p) OB.sig = obSig(); $("#ob-sum").innerHTML = obSum(); document.querySelectorAll("[data-oby]").forEach(y => { y.textContent = obYear(obItem(y.dataset.oby)); }); });
V26.obSkip = () => { obKeep(); if (OB.again){ OB = null; render(); return; } obCreate(true); };
V26.obAgain = () => { const s = S.meta.settings; OB = { step: 1, again: true, name: S.userName || S.me?.name || "", cur: s.currency, how: "fresh", kind: "", a: {}, pd: { freq: "month" }, acc: say("Conto corrente") }; render(); scrollTo(0, 0); };
V26.obDone = () => {
  const file = OB.how === "bank", add = !file && !(OB.again && accts().length), nm = OB.acc || say("Conto corrente"), bal = add ? parseAmount(OB.bal || "") : 0, sav = OB.kind === "pension" && OB.a.save === "y" ? obCents(OB.sav) : 0, draw = obCents(OB.draw); obCreate(false);
  if (add){ const a = { id: newId(), name: nm, type: "checking", onBudget: true }; S.meta.accounts.push(a); save("meta"); if (bal) putTx({ id: newId(), ts: Date.now(), date: today(), account: a.id, amount: bal, payee: "Saldo iniziale", cat: "rta", start: true, cleared: true }); }
  if (sav){ const a = { id: newId(), name: say("Risparmi"), type: "asset", onBudget: false }; S.meta.accounts.push(a); if (draw) S.meta.settings.draw = { acc: a.id, month: draw }; save("meta"); putTx({ id: newId(), ts: Date.now(), date: today(), account: a.id, amount: sav, payee: "Saldo iniziale", cat: null, start: true, cleared: true }); }
  invalidate(); render(); if (file) setTimeout(() => openImport(null), 80);
  else if (budgetFor(curMonth()).rta > 0) setTimeout(V26.ppOpen, 200);
};
function obCreate(blank){
  const gs = [], cs = [], kind = blank ? null : OB.kind;
  if (!blank){ const m = obMonth(), cov = obCov(), cut = OB.a.cut; for (const g of OB.groups){ const on = g.l.filter(x => x.on); if (!on.length) continue; const gid = newId(); gs.push({ id: gid, name: g.name });
    for (const x of on){ const pct = x.p ? obPct() : 0, c = cov[x.id] || 0, y = x.y ? Math.round((x.amt - c) / 12) : 0, target = x.p ? pct ? { type: "share", pct } : null : x.b ? m ? { type: "balance", amount: m * Number(OB.a.ready || 1) } : null : x.y ? y ? { type: "setaside", amount: y } : null : !x.amt ? null : g.l.some(q => q.d) || x.ess ? { type: "monthly", amount: x.amt } : { type: "setaside", amount: x.amt };
      cs.push({ id: newId(), group: gid, name: x.n, emoji: x.e, ess: cut?.length && obCuts().includes(x.k) ? !cut.includes(x.k) : !!x.ess, ...(x.d ? { day: true } : {}), ...(x.b ? { slow: true } : {}), ...(c ? { year: x.amt } : {}), ...(target ? { target } : {}) }); } } }
  const A = OB.a || {}, last = kind === "last", inc = kind ? obPay() : 0, paid = !!kind && obPaid(), extra = { ...(paid && payOk(OB.pd) ? { pays: [payMake(OB.pd, { id: newId(), name: kind === "pension" ? say("Pensione") : say("Stipendio"), amount: obCents(OB.in) })] } : {}), ...(kind ? { kind } : {}), ...(last && OB.until ? { until: OB.until } : {}), ...(last && inc ? { inMonth: inc } : {}), ...(last && Number(A.room) ? { room: Number(A.room) } : {}), ...(Number(A.extra) && inc ? { pay: inc, extra: Number(A.extra) } : {}), ...(A.tax?.length ? { taxMonths: A.tax.map(Number) } : {}), ...(kind === "varies" ? { ready: Number(A.ready || 1) } : {}), ...(kind && OB.share ? { share: OB.with || true } : {}) }, day = Math.min(28, payDays(OB.pd || {})[0] || 1);
  if (OB.again && S.meta.settings.pays) delete extra.pays;
  if (OB.again){ Object.assign(S.meta.settings, extra, paid && !S.meta.settings.pays ? { payday: day } : {}); S.meta.groups.push(...gs); S.meta.cats.push(...cs); }
  else S.meta = { settings: { currency: OB.cur, payday: paid ? day : 1, created: today(), app: PHX.app, schema: PHX.schema, ...extra }, accounts: [], groups: gs, cats: cs };
  const nm = OB.name, first = !OB.again; save("meta"); invalidate(); if (first) S.userName = nm;
  if (first && canRpc()){ rpc("pw_set_name", { p_name: nm }).catch(() => {}); if (S.plan && ["Il mio piano", say("Il mio piano")].includes(S.plan.name) && S.plan.role === "owner"){ const n = `Piano di ${nm}`; rpc("pw_rename_plan", { p_plan: S.plan.plan_id, p_name: n }).then(() => { S.plan.name = n; }).catch(() => {}); } }
  OB = null; go("overview"); render();
}
V26.obShare = () => { delete S.meta.settings.share; save("meta"); invalidate(); render(); V26.plOpen(); };

/* Money that has to last: what's in the accounts and still to come, less the bills and goals until then, per week. Months are counted
   whole, because rent is due whole: paying a bill you planned changes nothing, only everyday spending does. */
const laterMonths = until => monthsBetween(curMonth(), mk(until)).length - 1, lateStart = () => Number(today().slice(8)) >= 24;
const weekFor = (until, cash, inMonth, perMonth, now) => { const l = laterMonths(until); return Math.max(0, Math.round((cash + (inMonth - perMonth) * l - now) / Math.max(1, daysBetween(today(), until) / 7))); };
function lastWeek(){
  const s = S.meta.settings; if (s.kind !== "last" || !(s.until > today())) return null;
  const E = engine(), m = curMonth(), B = budgetFor(m), ev = new Set(everydayCats().map(c => c.id)), cash = flowAccts().reduce((t, a) => t + (E.bal[a.id] || 0), 0), past = lateStart() && mk(s.created || "") === m;
  let now = 0, per = 0; for (const c of cats()){ if (c.ccAccount || c.hidden || ev.has(c.id)) continue; const r = B.rows[c.id], t = c.target; now += Math.max(0, r.available) + (past ? 0 : r.need || 0); if (t && (t.type === "monthly" || t.type === "setaside")) per += t.amount; }
  return { until: s.until, week: weekFor(addDays(s.until, s.room || 0), cash, s.inMonth || 0, per, now) };
}
/* One month of the budget, and the same with only what's essential. */
function monthCost(){ let all = 0, lean = 0; const cut = []; for (const c of cats()){ if (c.ccAccount || c.hidden || c.slow || !["monthly", "setaside"].includes(c.target?.type)) continue; all += c.target.amount; if (isEss(c)) lean += c.target.amount; else cut.push(c); } return { all, lean, cut }; }
const cutNames = l => l.sort((a, b) => b.target.amount - a.target.amount).map(c => c.name).join(", ");
V26.unOpen = () => { const s = S.meta.settings, w = lastWeek(), M = monthCost(), more = w && M.lean && M.lean < M.all ? Math.round(daysBetween(today(), w.until) * (M.all / M.lean - 1)) : 0;
  openSheet(`<h2>Farli durare</h2>${w ? `<p style="margin-top:-6px">Puoi spendere circa <b>${moneyR(w.week)} a settimana</b> fino al ${esc(dShort(w.until))}. Bollette e obiettivi fino ad allora sono già tolti.</p>${more > 2 ? `<p>Se i soldi scarseggiano, senza ${esc(cutNames(M.cut))} durano fino al ${esc(dShort(addDays(w.until, more)))} circa.</p>` : ""}` : `<p style="margin-top:-6px">Di’ quando arrivano altri soldi e Phoenix calcola quanto puoi spendere ogni settimana.</p>`}
    <div class="f2"><label class="f">Quando ne arrivano altri?<input id="un-d" type="date" min="${addDays(today(), 1)}" value="${s.until > today() ? esc(s.until) : ""}"></label><label class="f">Margine alla fine<select id="un-r">${[["0", "Non serve"], ["14", "Due settimane"], ["30", "Un mese"]].map(([v, l]) => `<option value="${v}" ${v === String(s.room || 0) ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <label class="f">Entra ogni mese, se c’è qualcosa<input id="un-i" inputmode="decimal" value="${s.inMonth ? plain(s.inMonth) : ""}" placeholder="0,00"></label>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="unSave">Salva</button></div>`); };
V26.unSave = () => { const d = $("#un-d").value; if (!(d > today())){ toast("Scegli un giorno dopo oggi"); return; } const s = S.meta.settings; s.until = d; s.room = Number($("#un-r").value); s.inMonth = obCents($("#un-i").value); save("meta"); invalidate(); closeSheet(); render(); const w = lastWeek(); commit(`Circa ${moneyR(w.week)} a settimana`); };

/* A freelancer's money, without what belongs to the tax office: how many months it covers if no work comes in. */
function runway(){
  if (S.meta.settings.kind !== "varies") return null; const E = engine(), B = budgetFor(curMonth()), M = monthCost(); if (!M.all) return null;
  const cash = accts().filter(a => a.onBudget && !a.closed && a.type !== "credit").reduce((t, a) => t + (E.bal[a.id] || 0), 0) - cats().filter(c => c.target?.type === "share").reduce((t, c) => t + Math.max(0, B.rows[c.id].available) + (B.rows[c.id].need || 0), 0);
  return cash > 0 ? { now: cash / M.all, less: M.lean ? cash / M.lean : 0, cash, all: M.all, cut: M.cut } : null;
}
V26.rwOpen = () => { const R = runway(), want = S.meta.settings.ready || 1; if (!R) return; const miss = Math.max(0, R.all * want - R.cash);
  openSheet(`<h2>Se il lavoro si fermasse</h2><p style="margin-top:-6px">Quello che hai copre <b>${esc(howLong(R.now))}</b> del tuo budget. La parte per le tasse è già tolta.</p>
    ${R.cut.length && R.less - R.now >= .1 ? `<p>Senza ${esc(cutNames(R.cut))} diventano <b>${esc(howLong(R.less))}</b>.</p>` : ""}
    <label class="f">Voglio essere al sicuro per<select id="rw-n">${[["1", "1 mese"], ["2", "2 mesi"], ["3", "3 mesi"], ["6", "6 mesi"], ["12", "12 mesi"]].map(([v, l]) => `<option value="${v}" ${v === String(want) ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <p class="muted small">${miss ? `Mancano ${moneyR(miss)}. Si accumulano in “Mesi magri” quando distribuisci un mese buono.` : "Ci sei."}</p>
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button><button class="btn primary" data-act="rwSave">Salva</button></div>`); };
V26.rwSave = () => { const n = Number($("#rw-n").value), c = cats().find(c => c.slow); S.meta.settings.ready = n; if (c) c.target = { type: "balance", amount: monthCost().all * n }; save("meta"); invalidate(); closeSheet(); render(); commit("Salvato"); };
/* A pensioner's savings outside the budget, at the amount taken out each month: in months. */
function drawLasts(){ const d = S.meta.settings.draw, a = d && acct(d.acc); return a && !a.closed && d.month > 0 && (engine().bal[a.id] || 0) > 0 ? engine().bal[a.id] / d.month : 0; }

/* The product page shows this app, with sample data, in a phone (?demo&embed) and opens screens in it. */
const EMBED = /[?&]embed\b/.test(location.search);
function stageAct(a){ if (ST) stEnd(); closeSheet(); const pay = findTx("embed-pay"), want = a && a[0] === "ppOpen"; if (!!pay !== !!want){ if (want) putTx({ id: "embed-pay", ts: Date.now(), date: today(), account: accts()[0].id, amount: 285000, payee: "Acme S.p.A.", cat: "rta", cleared: true }); else removeTx("embed-pay"); render(); } if (S.view !== "overview") go("overview"); scrollTo(0, 0); if (!a) return;
  if (a[0] === "story") openStory("weekly");
  else if (a[0] === "ppOpen"){ PP = { m: addMonths(curMonth(), 1), off: new Set() }; ppPaint(); }
  else if (a[0] === "goNew"){ goalSheet(null); $("#go-n").value = "Giappone a luglio"; const i = $("#go-a"); const y = curMonth() > curMonth().slice(0, 4) + "-05" ? Number(curMonth().slice(0, 4)) + 1 : curMonth().slice(0, 4); $("#go-d").value = y + "-07"; let k = 0; const T = "2,500"; const t = setInterval(() => { if (!i.isConnected || k >= T.length) return clearInterval(t); i.value += T[k++]; i.dispatchEvent(new Event("input", { bubbles: true })); }, 130); } }

/* ---- sample data (?demo): realistic, internally consistent, nothing saved ----
   Four months of a fictional household in Milan. Used for the signed-out preview,
   screenshots and the browser tests, so reviews judge the design, not the noise. */
function sampleData(){
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const id = (() => { let n = 0; return p => p + (++n).toString(36); })();
  const g = { cc: {id: id("g"), name: "Pagamenti carte di credito", sys: "cc"}, bills: {id: id("g"), name: "Bollette"}, life: {id: id("g"), name: "Quotidiano"}, goals: {id: id("g"), name: "Obiettivi"} };
  const A = { cur: {id: id("a"), name: "Conto corrente", type: "checking", onBudget: true}, card: {id: id("a"), name: "Carta di credito", type: "credit", onBudget: true},
              sav: {id: id("a"), name: "Risparmi", type: "savings", onBudget: true}, inv: {id: id("a"), name: "Portafoglio ETF", type: "investment", onBudget: false} };
  const C = {}; const cat = (k, grp, name, emoji, target) => (C[k] = {id: id("c"), group: grp.id, name, emoji, ...(target ? {target} : {})});
  C.cc = {id: id("c"), group: g.cc.id, name: A.card.name, ccAccount: A.card.id};
  cat("rent", g.bills, "Affitto", "🏠", {type: "monthly", amount: 95000});
  cat("power", g.bills, "Luce", "⚡", {type: "setaside", amount: 6000});
  cat("net", g.bills, "Internet", "🌐", {type: "monthly", amount: 2990});
  cat("phone", g.bills, "Telefono", "📱", {type: "monthly", amount: 1200});
  cat("subs", g.bills, "Abbonamenti", "🔁", {type: "monthly", amount: 3300});
  cat("food", g.life, "Spesa", "🛒", {type: "monthly", amount: 40000});
  cat("out", g.life, "Ristoranti", "🍽️", {type: "monthly", amount: 15000});
  cat("move", g.life, "Trasporti", "🚇", {type: "monthly", amount: 3900});
  cat("shop", g.life, "Shopping", "🛍️");
  cat("gym", g.life, "Palestra", "🏋️", {type: "monthly", amount: 5500});
  cat("emerg", g.goals, "Emergenze", "🛟", {type: "balance", amount: 600000});
  cat("trip", g.goals, "Vacanze", "✈️", {type: "bydate", amount: 120000, due: addMonths(curMonth(), 6)});
  cat("gifts", g.goals, "Regali", "🎁", {type: "setaside", amount: 5000});
  const meta = { settings: { currency: CUR0, created: addMonths(curMonth(), -3) + "-01", pays: [{ id: "pay1", name: say("Stipendio"), freq: "month", days: [1], next: false, amount: 285000, since: addMonths(curMonth(), -3) + "-01" }], app: PHX.app, schema: PHX.schema },
    accounts: Object.values(A), groups: [g.cc, g.bills, g.life, g.goals], cats: Object.values(C) };
  const tx = {}, assign = {}, end = today();
  const put = (date, account, amount, payee, c, extra) => { if (date > end) return; const m = mk(date); (tx[m] = tx[m] || []).push({id: id("t"), ts: 0, date, account, amount, payee, cat: c, cleared: date < end, ...extra}); };
  const first = addMonths(curMonth(), -3);
  put(first + "-01", A.cur.id, 180000, "Saldo iniziale", "rta", {start: true});
  put(first + "-01", A.sav.id, 450000, "Saldo iniziale", "rta", {start: true});
  put(first + "-01", A.card.id, -38000, "Saldo iniziale", "start", {start: true});
  put(first + "-01", A.inv.id, 1520000, "Saldo iniziale", null, {start: true});
  for (let i = 0; i < 4; i++){
    const m = addMonths(first, i), d = n => `${m}-${pad(n)}`;
    put(d(1), A.cur.id, 285000, "Acme S.p.A. — stipendio", "rta");
    put(d(2), A.cur.id, -95000, "Padrone di casa", C.rent.id);
    put(d(5), A.card.id, -2990, "Fastweb", C.net.id); put(d(6), A.card.id, -1200, "Iliad", C.phone.id);
    put(d(7), A.card.id, i < 3 ? -1799 : -1999, "Netflix", C.subs.id); put(d(9), A.card.id, -1099, "Spotify", C.subs.id);
    put(d(3), A.cur.id, -3900, "ATM Milano", C.move.id); put(d(4), A.card.id, -5500, "Virgin Active", C.gym.id);
    if (i % 3 === 1) put(d(12), A.cur.id, -16800, "A2A Energia", C.power.id);
    [3, 8, 13, 17, 22, 27].forEach(n => put(d(n), A.card.id, -Math.round(4500 + rnd() * 5200), rnd() < .5 ? "Esselunga" : "Carrefour Express", C.food.id));
    [6, 14, 20, 26].forEach(n => put(d(n), A.card.id, -Math.round(1800 + rnd() * 3400), ["Pizzeria Da Michele", "Sushi Bar", "Bar Magenta", "Deliveroo"][Math.floor(rnd() * 4)], C.out.id));
    if (rnd() < .8) put(d(18), A.card.id, -Math.round(3000 + rnd() * 9000), rnd() < .5 ? "Zara" : "Amazon", C.shop.id);
    put(d(25), A.cur.id, -30000, "Giroconto ai risparmi", null, {xfer: A.sav.id});
    put(d(28), A.cur.id, -72000, "Pagamento carta", null, {xfer: A.card.id});
    put(d(15), A.inv.id, Math.round((rnd() - .35) * 30000), "Variazione del valore di mercato", null);
    const a = assign[m] = {};
    [["rent", 95000], ["power", 6000], ["net", 2990], ["phone", 1200], ["subs", 3300], ["food", 40000], ["out", 15000], ["move", 3900], ["shop", 8000], ["gym", 5500], ["emerg", 80000], ["trip", 20000], ["gifts", 5000]]
      .forEach(([k, v]) => a[C[k].id] = v);
    if (i === 0){ a[C.cc.id] = 38000; a[C.emerg.id] += 550000; }
  }
  // recent odds and ends: a split purchase, a refund, a payment entered twice, a contract that renews
  const ago = n => addDays(end, -n);
  put(ago(9), A.card.id, -8640, "Coop", null, { parts: [{ cat: C.food.id, amount: -6150 }, { cat: C.shop.id, amount: -2490 }] });
  put(ago(8), A.card.id, -4990, "Decathlon", C.shop.id); put(ago(2), A.card.id, 4990, "Decathlon", "rta");
  put(ago(3), A.card.id, -3250, "Trattoria Milanese", C.out.id, { ts: 1 }); put(ago(2), A.card.id, -3250, "Trattoria Milanese", C.out.id, { ts: 2 });
  Object.values(tx).flat().forEach((t, i) => { t.by = i % 3 ? "me" : "luca"; });
  meta.renewals = [{ id: "rn1", name: "Assicurazione casa", date: addDays(end, 26), every: 12, notice: 14, amount: 18000 }];
  return { meta, assign, tx, moves: [] };
}
function bootDemo(){
  BACKEND = "demo"; const d = sampleData();
  S.meta = d.meta; S.assign = d.assign; S.tx = d.tx; S.moves = d.moves; S.userName = "Anna";
  S.plan = { plan_id: "demo", name: "Famiglia di esempio", role: "owner", members: 2 }; S.plans = [S.plan];
  S.members = [{ user_id: "me", name: "Anna", role: "owner" }, { user_id: "luca", name: "Luca", role: "editor" }];
  S.mode = "local"; invalidate(); render();
}

/* ---- boot ---- */
async function boot(){
  pageTexts();
  if (!(window.claude && window.claude.use) && (!window.Trips || !window.acHash || !window.Pay || !Copy.isFine)){   // part of the app didn't arrive: ask once more, then say so
    let again = 1; try { again = sessionStorage.getItem("phoenix.again"); sessionStorage.setItem("phoenix.again", "1"); } catch(_) {} if (!again) return location.reload();
    $("#app").innerHTML = `<div class="empty"><h2>Phoenix non si è caricato del tutto</h2><p>Controlla la connessione e riprova.</p><button class="btn" onclick="location.reload()">Riprova</button></div>`; return;
  }
  try { sessionStorage.removeItem("phoenix.again"); } catch(_) {}
  let open = 0; try { open = Number(sessionStorage.getItem("phoenix.open")); sessionStorage.removeItem("phoenix.open"); } catch (_) {}
  if (lockCfg() && !EMBED && !(Date.now() - open < 20000)) showLock();
  if (/[?&]demo\b/.test(location.search)) return bootDemo();
  render();
  const inClaude = !!(window.claude && window.claude.use);
  if (!inClaude) return bootSupabase();
  let loadTimer = setTimeout(() => { if (S.mode === "loading"){ S.mode = "unreachable"; render(); } }, 10000);
  try {
    const [db, user] = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
    if (!db || !user) throw 0;
    const id = await user.id(); if (!id) throw 0;
    DB = db; UID = id; BACKEND = "claude";
    try { S.userName = (await user.name()) || ""; } catch(_) {}
    col().onSnapshot(snap => {
      if (!snap.metadata.fromCache) clearTimeout(loadTimer);
      if (S.mode === "loading" || S.mode === "unreachable") S.mode = "cloud";
      applyDocs(snap.docs.map(d => ({ id: d.id, data: d.data() })), !snap.metadata.fromCache);
    }, err => { clearTimeout(loadTimer); S.mode = S.mode === "cloud" && !(err && err.code === "revoked") ? "cloud" : "local"; render(); });
  } catch (_) { clearTimeout(loadTimer); S.mode = "local"; render(); }
}
async function bootSupabase(){
  BACKEND = "supabase";
  // Returning from an e-mail link: #access_token=…&refresh_token=…&type=magiclink|signup|recovery
  const h = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  let recovery = false;
  if (h.get("access_token")){
    recovery = h.get("type") === "recovery";
    acceptSession({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: h.get("expires_in") });
    try { const u = await supaAuth("user", null, "GET", h.get("access_token")); session.email = u.email; session.uid = u.id; storeSession(session); } catch(_) {}
    history.replaceState(null, "", location.pathname + "#overview"); S.view = "overview";
  } else if (h.get("error_description")) { S.authMsg = h.get("error_description").replace(/\+/g, " "); history.replaceState(null, "", location.pathname); }
  loadSession(); acHash(); const inv = (location.hash.match(/^#join=([0-9a-f]{20})$/) || [])[1]; if (inv) S.invite = inv;
  if (!session){ Copy.tidy(); if (window.Trips && Trips.guest()) return; S.mode = "auth"; render(); return; }
  S.userName = (session.email || "").split("@")[0];
  Copy.onlyMine(session.uid);
  if (await openPlan()){ if (recovery) openNewPasswordSheet(); else acAsk(); }
}
setInterval(() => { if (document.visibilityState === "visible" && BACKEND === "supabase" && S.mode === "cloud" && !S.off && !dirty.size && !inflight.size && !document.querySelector(".sheet,.ctxmenu") && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) Copy.reach(); }, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") Copy.reach();                                    // also tries again if the budget couldn't be reached
  else if (dirty.size && BACKEND) flush();
});
/* Signed out, or in again, in another window of this browser: this one follows. */
addEventListener("storage", e => {
  if (e.key !== SUPA.authKey || BACKEND !== "supabase" || !session) return; const was = session; loadSession(); if (session && session.uid === was.uid) return;
  if (session){ location.reload(); return; }
  S.prevUid = was.uid; S.authEmail = was.email; S.allowChecked = false; if (!dirty.size){ clearPlan(); S.plan = null; S.plans = []; S.me = null; } closeSheet(); S.mode = "auth"; S.authMsg = "Sei uscito in un’altra finestra."; render();
});

/* ---- sign-in (Supabase e-mail + password, or an e-mail link) ---- */
async function doAuth(kind){
  const email = ($("#au-email")?.value || "").trim(), pw = $("#au-pw")?.value || "", agreed = !!$("#au-ok")?.checked;
  if (!email || !/@/.test(email)){ S.authMsg = "Inserisci la tua e-mail."; render(); return; }
  const T = window.Trips ? Trips.pending() : null, nm = ($("#au-name")?.value || "").trim(); S.authEmail = email; if (T && kind === "signup"){ S.authName = nm; S.authOk = agreed; }
  S.authBusy = true; S.authMsg = S.authNote = ""; render();
  const back = location.origin + location.pathname;
  try {
    if (kind === "signin"){
      if (!pw){ throw new Error("Inserisci la password, o usa “Accedi con un link”."); }
      acceptSession(await supaAuth("token?grant_type=password", { email, password: pw }));
      S.authBusy = false; S.userName = email.split("@")[0]; S.mode = "loading"; render();
      if (S.prevUid && S.prevUid !== session.uid){ clearPlan(); S.plan = null; S.plans = []; S.me = null; }
      Copy.onlyMine(session.uid);
      if (S.prevUid && S.prevUid === session.uid && dirty.size){ try { await flush(); } catch(_) {} }
      else { const c = await Copy.read(); if (c && c.left.length) Copy.show(c); }                // changes from before the sign-in ran out
      S.prevUid = null; S.authMsg = "";
      try { await supaLoad(); if (flushing) await flushing; } catch(e){ S.authBusy = false; S.mode = "auth"; if (e.net) S.authMsg = e.message; render(); return; }
      S.mode = "cloud"; render(); acAsk(); if (!dirty.size) toast("Accesso fatto · tutto è salvato"); return;
    }
    if (kind === "signup"){
      S.authOk = agreed; if (!agreed) throw new Error("Prima spunta la casella per accettare le condizioni.");
      const bad = await pwProblem(pw, email); if (bad) throw new Error(bad);
      let inv = S.invite || "";
      if (!inv && T){ const r = await Trips.invite(T, email);
        if (r.state === "have"){ S.authUp = false; S.authNote = `Quell’e-mail ha già un account. Accedi e “${T.title}” passa lì.`; S.authBusy = false; render(); return; }
        if (r.state === "asked"){ S.authAsked = email; S.authBusy = false; render(); return; }
        if (r.state !== "go") throw new Error("Quell’e-mail ha già un suo invito. Apri il link che hai ricevuto, o usa un’altra e-mail.");
        inv = r.code; }
      const j = await supaAuth("signup?redirect_to=" + encodeURIComponent(back), { email, password: pw, data: { invite: inv } });
      S.termsOk = true;
      if (j.access_token){ acceptSession(j); S.invite = ""; if (/^#join/.test(location.hash)) history.replaceState(null, "", location.pathname + "#overview"); S.authBusy = false; S.mode = "loading"; S.userName = nm || email.split("@")[0]; render(); if (nm) await rpc("pw_set_name", { p_name: nm }).catch(() => {}); await supaLoad(); S.mode = "cloud"; render(); acAsk(); return; }
      S.authNote = `Controlla ${email} e conferma l’indirizzo, poi accedi qui.`;
    }
    if (kind === "link"){ await supaAuth("otp?redirect_to=" + encodeURIComponent(back), { email, create_user: true }); S.authNote = `Abbiamo inviato un link di accesso a ${email}. Aprilo su questo dispositivo.`; }
    if (kind === "reset"){ await supaAuth("recover?redirect_to=" + encodeURIComponent(back), { email }); S.authNote = `Se ${email} ha un account, sta arrivando un link per cambiare la password.`; }
  } catch (e){ S.authMsg = /invalid login/i.test(e.message) ? "E-mail e password non corrispondono."
    : /rate limit/i.test(e.message) ? "Nell’ultima ora sono partite troppe e-mail di accesso. Aspetta un po’ e riprova; se hai già un account, accedi con la password."
    : /invite_code/i.test(e.message) || kind === "signup" && /database error/i.test(e.message) ? "Serve il link che ti ha mandato Gabriel, e l’e-mail che ha autorizzato. Riapri il link, o chiedigliene uno nuovo."
    : /database error saving new user|signups_closed/i.test(e.message) ? "Phoenix è in beta e per ora si entra solo su invito. Se hai già un account, accedi con la password."
    : /not authorized/i.test(e.message) ? "A questo indirizzo non si possono ancora inviare e-mail. Usa la password, o chiedi a Gabriel."
    : /not confirmed/i.test(e.message) ? "Prima conferma la tua e-mail: apri il link che ti abbiamo mandato, poi accedi qui."
    : /already registered/i.test(e.message) ? "Quell’e-mail ha già un account. Accedi con la password, o usa “Password dimenticata”."
    : said(e.message); }
  S.authBusy = false; render();
}
async function signOut(sure){
  if (BACKEND === "supabase"){
    if ((dirty.size || inflight.size) && !S.off) await flush();
    if (session && sure !== true){                                               // signing out deletes what's on this device, so say what would be lost
      const w = Copy.waiting(), l = await Copy.left() || 0, n = w.n + l, t = l ? `${n} ${n === 1 ? "modifica" : "modifiche"}` : w.t;
      if (n){ openSheet(`<h2>${esc(t[0].toUpperCase() + t.slice(1))} da salvare</h2><p>Non c’è connessione, quindi ${n === 1 ? `esiste` : `esistono`} solo su questo dispositivo. Se esci ora, si ${n === 1 ? `perde` : `perdono`}.</p><div class="actions"><button class="btn danger" data-act="signoutAnyway" style="margin-right:auto">Esci comunque</button><button class="btn primary" data-act="cancel">Resta connesso</button></div>`); return; }
    }
    try { if (session) await Promise.race([fetch(SUPA.url + "/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: SUPA.key, Authorization: "Bearer " + session.access_token } }), new Promise(r => setTimeout(r, 4000))]); } catch(_) {}
    storeSession(null); await Copy.wipe();
  }
  clearPlan(); S.allowChecked = false; S.needCode = false; S.me = null; S.space = 0; S.adminWaiting = 0; S.plan = null; S.plans = []; S.off = 0; closeSheet(); S.mode = "auth"; render();
}
V26.signoutAnyway = () => signOut(true);
function openNewPasswordSheet(){
  openSheet(`<h2>Imposta una nuova password</h2><label class="f">Nuova password<input id="np" type="password" autocomplete="new-password" minlength="10" placeholder="Almeno 10 caratteri"></label>
    <div class="actions"><button class="btn" data-act="cancel">Più tardi</button><button class="btn primary" id="np-ok">Salva password</button></div>`, el => {
    el.querySelector("#np-ok").onclick = async () => {
      const pw = $("#np").value, bad = await pwProblem(pw, session?.email); if (bad){ toast(bad); return; }
      try { await supaAuth("user", { password: pw }, "PUT", await freshToken()); closeSheet(); toast("Password aggiornata"); } catch(e){ toast(said(e.message)); }
    };
  });
}

/* ---------------- category emojis ---------------- */
const EMOJI_RULES = [
  [/rent|mortgage|affitto|aluguel|housing|home|casa|mutuo/i, "🏠"], [/electric|power|luce|energia|gas\b|utilit|\bluz\b|bollett|contas? fixa/i, "⚡"],
  [/water|acqua|[áa]gua/i, "💧"], [/internet|wifi|broadband|fibra/i, "🌐"], [/phone|mobile|cell|telefono|telefon|celular/i, "📱"],
  [/subscri|streaming|netflix|spotify|abbonament|assinatura/i, "🔁"], [/grocer|supermarket|spesa|food\b|mercado/i, "🛒"],
  [/eat|restaurant|dining|takeout|take-out|ristorant|delivery|lunch|dinner|pranzo|cena\b|almo[çc]o|jantar|restaurante/i, "🍽️"], [/coffee|caff|cafe|caf[eé]/i, "☕"],
  [/transport|metro|train|bus|treno|commute|transit|trasport|tren[oi]\b|\btrem\b|[ôo]nibus/i, "🚇"], [/car|fuel|petrol|benzina|parking|auto\b|gasolina|combust|parcheggio|estaciona/i, "🚗"],
  [/taxi|uber|ride/i, "🚕"], [/shop|clothes|clothing|vestiti|fashion|roupa|compras/i, "🛍️"], [/personal|care|beauty|hair|barber|haircut|pessoa|parrucch|cabel/i, "💇"],
  [/gym|fitness|sport|palestra|academia/i, "🏋️"], [/health|doctor|medic|pharma|farmacia|dentist|m[ée]dic|salute|sa[úu]de|farm[áa]cia/i, "🩺"], [/insur|assicura|\bseguro/i, "🛡️"],
  [/emergency|rainy|buffer|emergenz|emerg[êe]nc|\breserva/i, "🛟"], [/vacation|holiday|travel|trip|viaggi|vacanz|viage|f[ée]rias/i, "✈️"], [/gift|regal|present/i, "🎁"],
  [/saving|risparm|poupan/i, "🏦"], [/invest|etf|stock|broker|ibkr/i, "📈"], [/educat|course|school|book|libri|educa|scuola|escola|livro/i, "📚"],
  [/pet|dog|cat\b|vet|\bcane\b|gatto|cachorro/i, "🐾"], [/kid|child|baby|bambin|figli|filho|crian[çc]a|beb[êe]/i, "🧸"], [/entertain|fun|movie|cinema|game|hobby/i, "🎟️"],
  [/bar\b|drinks|beer|wine|aperitiv|birra|cerveja|vinho/i, "🍷"], [/tax|tasse|imposte|impost/i, "🧾"], [/charity|donat|donazion|doa[çc]/i, "💝"], [/tech|software|app/i, "💻"],
  [/furnit|house|maint|repair|ikea|mobili|m[óo]ve[il]/i, "🛋️"], [/loan|debt|prestito|credit|empr[ée]st/i, "💳"], [/wedding|party|event/i, "🎉"], [/other|misc|varie|altr[oei]\b|outr[oa]s?\b/i, "🧩"]
];
const EMOJI_PICKS = ["🏠","⚡","💧","🌐","📱","🔁","🛒","🍽️","☕","🚇","🚗","🛍️","💇","🏋️","🩺","🛡️","🛟","✈️","🎁","🏦","📈","📚","🐾","🧸","🎟️","🍷","🧾","💝","💻","🛋️","💳","🎉","🧩","💶","🎓","🏖️","🍕","🎵","🧹","👶"];
function guessEmoji(name){ for (const [re, e] of EMOJI_RULES) if (re.test(name || "")) return e; return "🏷️"; }
function catEmoji(c){ if (!c) return "🏷️"; if (c.ccAccount) return "💳"; return c.emoji || guessEmoji(c.name); }
function emo(c, sm){
  if (iconStyle() === "line") return `<span class="emo ic-line${sm ? " sm" : ""}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${lineIcon(c)}</svg></span>`;
  return `<span class="emo${sm ? " sm" : ""}" aria-hidden="true">${esc(catEmoji(c))}</span>`; }

/* ---------------- domain helpers ---------------- */
const accts = () => S.meta?.accounts || [];
const acct = id => accts().find(a => a.id === id);
const cats = () => S.meta?.cats || [];
const cat = id => cats().find(c => c.id === id);
const groups = () => S.meta?.groups || [];
const isTracking = a => a && !a.onBudget;
function allTx(){ return Object.values(S.tx).flat(); }
/* A purchase split across categories carries t.parts = [{cat, amount}], which add up to t.amount.
   legs() gives one line per category, so every total counts each part where it belongs. */
const isSplit = t => !!(t.parts && t.parts.length);
function legs(t){ return isSplit(t) ? t.parts.map((p, i) => ({ ...t, parts: null, leg: i + 1, cat: p.cat, amount: p.amount })) : [t]; }
function allLegs(){ return allTx().flatMap(legs); }
function findTx(id){ for (const m in S.tx){ const i = S.tx[m].findIndex(t => t.id === id); if (i > -1) return {m, i, t: S.tx[m][i]}; } return null; }
function putTx(t){
  if (BACKEND === "supabase" && session?.uid){ if (!t.by) t.by = session.uid; else if (t.by !== session.uid) t.editedBy = session.uid; }
  const f = findTx(t.id);
  if (f){ S.tx[f.m].splice(f.i, 1); save("tx-" + f.m); }
  const m = mk(t.date); (S.tx[m] = S.tx[m] || []).push(t); save("tx-" + m);
  invalidate();
}
function removeTx(id){ const f = findTx(id); if (!f) return; S.tx[f.m].splice(f.i, 1); save("tx-" + f.m); invalidate(); }
function ccCatFor(accountId){ return cats().find(c => c.ccAccount === accountId); }
function catLabel(t){
  if (isSplit(t)) return "Divisa: " + [...new Set(t.parts.map(p => p.cat === "rta" ? "Entrate" : cat(p.cat)?.name || "Categoria eliminata"))].join(", ");
  if (t.xfer && !t.cat) return "Giroconto";
  if (t.cat === "rta") return t.start ? "Saldo iniziale" : "Entrate";
  if (t.cat === "start") return "Saldo iniziale";
  const c = cat(t.cat); return c ? c.name : (t.cat ? "Categoria eliminata" : (isTracking(acct(t.account)) ? "Monitorato" : "Senza categoria"));
}

/* ---------------- the budget engine ---------------- */
let CACHE = null;
function invalidate(){ CACHE = null; }
function engine(){
  if (CACHE) return CACHE;
  const byMonth = {}; // m -> {act:{cat:cents}, income, incomeReal, spendCats:{}}
  const bal = {}; const balCleared = {}; const nwByMonth = {};
  const B = m => byMonth[m] || (byMonth[m] = {act:{}, income:0, incomeReal:0});
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  for (const t of allTx()){
    const m = mk(t.date), b = B(m), a = acct(t.account), x = t.xfer ? acct(t.xfer) : null;
    add(bal, t.account, t.amount); if (t.cleared) add(balCleared, t.account, t.amount);
    if (t.xfer){ add(bal, t.xfer, -t.amount); if (t.cleared) add(balCleared, t.xfer, -t.amount); }
    add(nwByMonth, m, 0);
    if (!a) continue;
    if (!t.xfer){
      if (!a.onBudget) continue;
      const cc = a.type === "credit" ? ccCatFor(a.id) : null;
      for (const p of legs(t)){
        if (!p.cat || p.cat === "start") continue;
        if (p.cat === "rta"){ b.income += p.amount; if (!t.start) b.incomeReal += p.amount; continue; }
        add(b.act, p.cat, p.amount);
        if (cc) add(b.act, cc.id, -p.amount);
      }
    } else if (x){
      if (a.onBudget && x.onBudget){
        if (a.type === "credit"){ const cc = ccCatFor(a.id); if (cc) add(b.act, cc.id, -t.amount); }
        if (x.type === "credit"){ const cc = ccCatFor(x.id); if (cc) add(b.act, cc.id, t.amount); }
      } else if (a.onBudget !== x.onBudget && t.cat){
        const amt = a.onBudget ? t.amount : -t.amount;
        if (t.cat === "rta"){ b.income += amt; b.incomeReal += amt; } else add(b.act, t.cat, amt);
      }
    }
  }
  const allMonths = new Set([...Object.keys(byMonth), ...Object.keys(S.assign), curMonth()]);
  const sorted = [...allMonths].sort();
  CACHE = { byMonth, bal, balCleared, first: sorted[0], last: sorted[sorted.length-1] };
  return CACHE;
}
function budgetFor(target){
  const E = engine();
  const first = E.first < target ? E.first : target;
  const carry = {}; let overspendPrior = 0, income = 0, assignedCum = 0, lastOverspend = 0;
  let rows = {};
  for (const m of monthsBetween(first, target)){
    const b = E.byMonth[m] || {act:{}, income:0}, asg = S.assign[m] || {};
    income += b.income;
    rows = {}; lastOverspend = 0;
    for (const c of cats()){
      const assigned = asg[c.id] || 0, activity = b.act[c.id] || 0;
      assignedCum += assigned;
      const available = (carry[c.id] || 0) + assigned + activity;
      rows[c.id] = {assigned, activity, available, carryIn: carry[c.id] || 0};
    }
    if (m < target){
      for (const c of cats()){
        const av = rows[c.id].available;
        if (av < 0 && !c.owed){ overspendPrior += -av; lastOverspend += -av; carry[c.id] = 0; } else carry[c.id] = av;   // owed: with friends, not overspent
      }
    }
  }
  let future = 0;
  for (const m in S.assign) if (m > target) for (const k in S.assign[m]) if (cat(k)) future += S.assign[m][k];
  // assignments to deleted categories still count against income
  // A past month shows today's Ready to Assign, as YNAB does: later months' assignments would
  // otherwise make every old month look over-assigned.
  const rta = target < curMonth() ? budgetFor(curMonth()).rta : income - assignedCum - overspendPrior - future;
  const visible = cats().filter(c => !c.hidden);
  let assignedT = 0, activityT = 0, availableT = 0, underfunded = 0, overspent = [];
  for (const c of cats()){
    const r = rows[c.id]; assignedT += r.assigned; activityT += r.activity; availableT += r.available;
    r.need = needFor(c, r, target);
    underfunded += r.need;
    if (r.available < 0 && !c.owed) overspent.push(c);
  }
  const prevOver = (() => { // overspending from the month just before target, which reduces this month's RTA
    if (target <= first) return 0;
    const p = budgetForNoRecurse(addMonths(target, -1)); return p;
  })();
  return { rows, rta, income: (E.byMonth[target]||{}).income || 0, assignedT, activityT, availableT, underfunded, overspent, future, visible, prevOver };
}
function budgetForNoRecurse(m){
  // overspending carried out of month m (cash-like overspend that comes out of Ready to assign)
  const E = engine(); const carry = {}; let over = 0;
  for (const mm of monthsBetween(E.first < m ? E.first : m, m)){
    const b = E.byMonth[mm] || {act:{}}, asg = S.assign[mm] || {}; over = 0;
    for (const c of cats()){
      const av = (carry[c.id]||0) + (asg[c.id]||0) + (b.act[c.id]||0);
      if (av < 0 && !c.owed){ over += -av; carry[c.id] = 0; } else carry[c.id] = av;
    }
  }
  return over;
}
function chipCls(c, r){
  if (c.owed) return "zero";
  if (r.available < 0) return "neg";
  if (r.need > 0) return "warn";
  if (r.available === 0) return "zero";
  return "pos";
}

/* ---------------- Phoenix compatibility ----------------
   Phoenix shares Phoenix's tokens, logo, nav vocabulary and hash routing
   (#overview, #budget, #accounts, #reports), so Phoenix can link straight in.
   Data is kept in one versioned shape (meta / assign / tx-YYYY-MM) that maps 1:1 onto
   future Supabase tables (wealth_meta, wealth_assign, wealth_tx keyed by auth.uid()),
   so the storage adapter below is the only piece to swap when this moves onto
   Phoenix's own Supabase project and its e-mail-code sign-in. */
const PHX = { app: "phoenix-wealth", schema: 1, themeKey: "phoenix.wealth.theme" };

/* ---------------- theme (Light / Dark switch, as in Phoenix) ---------------- */
function storedTheme(){
  try {
    const t = localStorage.getItem(PHX.themeKey); if (t === "light" || t === "dark") return t;
    const p = JSON.parse(localStorage.getItem("phoenix.prefs") || "{}");          // Phoenix's own prefs, when served from the same origin
    if (p && p.themes && p.profile && p.themes[p.profile]) return p.themes[p.profile];
  } catch(_) {}
  return null;
}
function effectiveTheme(){ return document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"); }
function applyTheme(t){
  if (typeof auLight === "function" && auLight.was !== undefined) auLight.was = t || ""; else if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  const e = effectiveTheme();
  $("#thLight").setAttribute("aria-pressed", e === "light"); $("#thDark").setAttribute("aria-pressed", e === "dark");
}
function setTheme(t){ try { localStorage.setItem(PHX.themeKey, t); } catch(_) {} applyTheme(t); render(); }
applyTheme(storedTheme());
/* display settings (design system: text size, higher contrast, colour-blind colours, reduced motion) — this device only */
let DISP = {};
function applyDisplay(){ const r = document.documentElement; ["text", "contrast", "cb", "motion"].forEach(k => { if (DISP[k]) r.dataset[k] = DISP[k]; else delete r.dataset[k]; }); }
function setDisplay(d){ DISP = d; try { localStorage.setItem("phoenix.wealth.display", JSON.stringify(d)); } catch(_) {} applyDisplay(); }
try { DISP = JSON.parse(localStorage.getItem("phoenix.wealth.display") || "{}") || {}; } catch(_) { DISP = {}; }
applyDisplay();
matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => applyTheme(storedTheme()));

/* ---------------- icons (Phoenix stroke set, 16px / 1.5) ---------------- */
const IC = {
  overview: '<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 8 11 5"/></svg>',
  budget: '<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M5 9.5h3"/></svg>',
  accounts: '<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 6 8 2.5 14 6M3 6.5v5.5M6.3 6.5v5.5M9.7 6.5v5.5M13 6.5v5.5M2 13.5h12"/></svg>',
  reports: '<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12.5V3M2 12.5h12"/><path d="M4.5 10 7 6.5l2.5 2L13.5 4"/></svg>',
  card: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="3.5" width="13" height="9" rx="1.5"/><path d="M1.5 6.5h13"/></svg>',
  cash: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="4" width="13" height="8" rx="1"/><circle cx="8" cy="8" r="1.8"/></svg>',
  growth: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 11.5 6 8l2.5 2.5L13.5 5"/><path d="M10.5 5h3v3"/></svg>',
  bank: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 6 8 2.5 14 6M3.5 6.5v5M8 6.5v5M12.5 6.5v5M2 13.5h12"/></svg>'
};
const TABS = [["overview","Panoramica","A che punto è questo mese"],["budget","Budget","Il tuo piano del mese"],["accounts","Conti","I saldi e le transazioni che li formano"],["reports","Report","Dove sono andati i soldi, e come stai messo"]];

/* ---------------- routing (#hash, like Phoenix) ---------------- */
const SUBS = ["goals", "latest"];   // opened from the Overview, which stays lit in the menu
function viewFromHash(){ const h = (location.hash || "").replace(/^#/, "").toLowerCase(); return h === "budgets" || SUBS.includes(h) ? h : /^(trip\/|t=)/.test(h) ? "trip" : TABS.some(t => t[0] === h) ? h : "overview"; }
function go(v){ S.account = null; S.editCats = false; if (location.hash !== "#" + v) location.hash = v; else { S.view = v; render(); } window.scrollTo(0, 0); }
window.addEventListener("hashchange", () => { S.view = viewFromHash(); S.account = null; S.editCats = false; window.scrollTo(0, 0); render(); window.scrollTo(0, 0); });
S.view = viewFromHash();

/* ---------------- rendering ---------------- */
function renderNav(show){
  $("#pxlinks").innerHTML = show ? TABS.map(([k, l]) => `<a href="#${k}" class="${S.view === k || (k === "overview" && SUBS.includes(S.view)) ? "on" : ""}" ${S.view === k ? 'aria-current="page"' : ""}>${IC[k]}<span>${l}</span></a>`).join("") : "";
  const n = (S.userName || "").trim();
  $("#pxAv").textContent = n ? n[0].toUpperCase() : "·";
  $("#pxNm").textContent = n ? n.split(/[ ._]/)[0] : "Profilo";
  $(".pxprof").hidden = S.mode === "auth";
  const bd = $("#bdBtn"); bd.hidden = !show || !S.plan; if (S.plan) bd.firstElementChild.textContent = S.plan.name;
}
function pageHead(title, sub, right){
  return `<header class="pxhead"><div class="tt"><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${right || ""}</header>`;
}
function render(){
  S.hideNow = hideOn(); document.documentElement.classList.toggle("hd-on", S.hideNow); paintHideBtn();
  const app = $("#app");
  const ready = S.meta && S.meta.settings;
  const fab = $("#fab"); fab.hidden = !ready || !accts().length || S.mode === "auth"; if (fab.dataset.act !== "newTx"){ fab.dataset.act = "newTx"; fab.textContent = "+ Transazione"; }
  if (window.Trips && Trips.takes()) return Trips.render(app);
  const land = S.mode === "auth" && wantLanding(); if (!land && window.PhoenixLanding) PhoenixLanding.unmount();
  auBg();
  if (S.mode === "auth"){ renderNav(false); app.innerHTML = authView(); if (land) loadLanding(); return; }
  if (S.mode === "loading"){ renderNav(false); app.innerHTML = `<div class="empty"><p>Carico il tuo budget…</p></div>`; return; }
  if (S.mode === "unreachable" && (!ready || S.old)){ renderNav(false); app.innerHTML = `<div class="empty"><h2>Per ora il tuo budget non è raggiungibile</h2><p>${S.old ? "Qui Phoenix non si collega da più di un mese, quindi serve una connessione prima di mostrarti i numeri." : "Non c’è connessione, e questo dispositivo non ha ancora una copia del tuo budget."} Phoenix continua a provare.</p><button class="btn" onclick="location.reload()">Riprova</button></div>`; return; }
  if (!ready || OB?.again){ renderNav(false); if (OB?.again) fab.hidden = true; app.innerHTML = welcomeView(); return; }
  renderNav(true);
  const banner = EMBED ? "" : S.mode === "local" ? `<div class="banner" style="margin-top:18px"><b>Dati di esempio.</b> Una famiglia inventata; le modifiche che fai qui non vengono salvate. <a href="./#signin" style="color:var(--accent);font-weight:600">Accedi</a></div>` : "";
  const v = { overview: overviewView, budget: budgetView, accounts: accountsView, reports: reportsView, goals: goalsView, latest: latestView }[S.view] || overviewView;
  const y = window.scrollY, rx = $(".rp-t")?.scrollLeft;
  renderSaveState();
  const fresh = S.lastView !== S.view; S.lastView = S.view;
  app.classList.toggle("mo-enter", fresh); app.classList.toggle("mo-bars", fresh);
  if (fresh) setTimeout(() => app.classList.remove("mo-enter", "mo-bars"), 1200);
  app.innerHTML = banner + v() + `<footer class="pxfoot">Phoenix beta${S.plan ? " · " + esc(S.plan.name) + (S.plan.members > 1 ? " · condiviso con " + (S.plan.members - 1) + (S.plan.members === 2 ? " persona" : " persone") : " · solo per te") : ""}</footer>`;
  window.scrollTo(0, y); rpTabs(rx);
  if (!S.hideNow) countUpOnce();
  // Not while the figures come from the copy on this device: someone else may have recorded those payments since.
  if (!S.mcChecked && !S.old && !S.off && S.meta && S.meta.settings && (S.mode === "cloud" || S.mode === "local")){ S.mcChecked = true; setTimeout(scRunDue, 300); setTimeout(maybeMonthClose, 600); }
  if (/^#(story-|people$)/.test(location.hash) && (S.mode === "cloud" || S.mode === "local")) setTimeout(openFromHash, 60);
}
/* The strip of reports is wider than a phone: keep the open one in the middle, moving on from where the strip was. */
function rpTabs(from){
  const b = $(".rp-t"), on = b?.querySelector('[aria-pressed="true"]'); if (!on || b.scrollWidth <= b.clientWidth) return;
  const to = on.offsetLeft - b.offsetLeft - (b.clientWidth - on.offsetWidth) / 2, calm = from == null || matchMedia("(prefers-reduced-motion: reduce)").matches || DISP.motion === "reduce";
  if (from != null) b.scrollLeft = from; b.scrollTo({ left: to, behavior: calm ? "auto" : "smooth" });
}
/* The key figure counts up to today's value once a day, never on refresh, never with reduced motion. */
function countUpOnce(){
  const el = document.querySelector("[data-count]"); if (!el) return;
  const day = today(), key = "phoenix.wealth.counted";
  let last = ""; try { last = localStorage.getItem(key) || ""; } catch(_) {}
  if (last === day || matchMedia("(prefers-reduced-motion: reduce)").matches || DISP.motion === "reduce") return;
  try { localStorage.setItem(key, day); } catch(_) {}
  const to = Number(el.dataset.count) || 0, t0 = performance.now(), dur = 1100;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = money(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = money(to); };
  requestAnimationFrame(step);
}
/* iOS ignores user-scalable=no in Safari; block pinch-zoom gestures directly. */
document.addEventListener("gesturestart", e => e.preventDefault(), { passive: false });
/* Signed out it's one page over the dune (landing.js). Someone who has never signed in on this device meets Phoenix first and finds "Sign in" at the
   top. Everyone else gets the form, with the product page underneath as they scroll: it loads after the form and never redraws it, so nothing typed is lost. */
const LANDING = true;       // false leaves only the sign-in form
function wantLanding(){ return LANDING && BACKEND === "supabase" && !S.needCode && !S.noLanding; }
const authKnown = () => { if (S.prevUid) return true; try { return !!localStorage.getItem(PLAN_KEY); } catch (_) { return false; } };
/* First visit: no form yet. A personal link, a trip, a message about signing in, the Home Screen app and #signin all go straight to the form. */
function authIntro(){ return S.mode === "auth" && wantLanding() && !authKnown() && !isStandalone() && S.authUp === undefined && !S.invite && !S.authMsg && !S.authNote && !S.authBusy && !(window.Trips && Trips.pending()) && !/^#(signin|join)\b/.test(location.hash); }
function loadLanding(){
  if (window.PhoenixLanding) return PhoenixLanding.mount(authIntro());
  if (loadLanding.busy) return; loadLanding.busy = 1; const x = document.createElement("script"); x.src = LANG === "en" ? "landing.js" : LANG + "/landing.js";
  const end = () => { loadLanding.busy = 0; if (!window.PhoenixLanding){ const first = authIntro(); S.noLanding = true; if (first) render(); else document.querySelectorAll(".au-cue,.au-ask").forEach(e => e.remove()); } else if (S.mode === "auth" && wantLanding()) PhoenixLanding.mount(authIntro()); };
  x.onload = x.onerror = end; document.head.appendChild(x);
}
/* The signed-out page is always light, like its photographs; your own theme comes back when you're in. */
function auLight(on){ const r = document.documentElement; if (on === (auLight.was !== undefined)) return; if (on){ auLight.was = r.dataset.theme || ""; r.dataset.theme = "light"; } else { if (auLight.was) r.dataset.theme = auLight.was; else delete r.dataset.theme; auLight.was = undefined; } }
/* Safari colours its own bars, at the top and at the bottom, from whatever is fixed to that edge, and keeps a colour until that element is gone.
   Two strips that paint nothing carry the colours of the page at each edge; new ones every time the colour changes. Called without colours: the app's own. */
const SKY = "#9EBCF1", SAND = "#B83A09";
function barTint(top, bottom){
  const k = top ? top + bottom : ""; if (barTint.k === k || (!k && !barTint.k)) return; barTint.k = k; document.querySelectorAll(".sf-e").forEach(e => e.remove());
  document.documentElement.style.backgroundColor = document.body.style.backgroundColor = top || "";
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.dataset.own = m.dataset.own || m.content; m.content = top || m.dataset.own; }); if (!k) return;
  for (const [edge, c] of [["top", top], ["bottom", bottom]]){ const e = document.createElement("i"); e.className = "sf-e"; e.setAttribute("aria-hidden", "true"); e.style.cssText = `${edge}:0;background-color:${c}`; document.body.append(e); }
}
/* The dune stays put while the form redraws: signing in shows the whole ridge, creating an account moves closer to the walkers, and getting in walks past them. */
const DUNE = `<picture><source media="(max-width:860px)" srcset="landing/hike-p.webp"><img src="landing/hike.webp" alt=""></picture>`;
function auBg(gone){
  auLight(!gone && S.mode === "auth");
  let b = $("#aubg"); const on = !gone && (S.mode === "auth" || (b && S.mode === "loading" && !b.classList.contains("leave")));
  document.documentElement.classList.toggle("au-on", !!on);
  if (!on){ if (!document.documentElement.classList.contains("lk-on")) barTint(); } else if (!document.documentElement.classList.contains("lp-on")) barTint(SKY, SAND);
  if (!on){ if (b && !b.classList.contains("leave")){ if (gone) b.remove(); else { b.classList.add("leave"); setTimeout(() => b.remove(), 1100); } } return; }
  if (b && b.classList.contains("leave")){ b.remove(); b = null; }
  if (!b){ b = document.createElement("div"); b.id = "aubg"; b.setAttribute("aria-hidden", "true"); b.innerHTML = DUNE; document.body.prepend(b); requestAnimationFrame(() => requestAnimationFrame(() => b.classList.add("in"))); }
  if (S.mode === "auth") b.classList.toggle("up", authIsUp());
}
function authIsUp(){ return S.needCode && session ? false : S.authUp ?? /^#join/.test(location.hash); }
function authView(){
  if (authIntro()) return "";          // landing.js opens the page
  const busy = S.authBusy ? "disabled" : "", up = authIsUp(), code = S.needCode && !!session, more = wantLanding(), T = !code && window.Trips ? Trips.pending() : null, form = !up || S.invite || T;
  const known = authKnown();
  const h = code ? "Ancora un passaggio" : up ? "Crea il tuo account" : known || T ? "Ciao di nuovo" : "Accedi";
  const sub = code ? "La password è giusta. Ora il codice dal telefono." : T ? (up ? `“${esc(T.title)}” passa lì, e hai un budget tutto tuo che vedi solo tu.` : `“${esc(T.title)}” passa nel tuo account quando accedi.`) : up ? S.invite ? "Usa l’e-mail autorizzata da Gabriel e scegli una password." : "Serve un link personale." : known ? "Il tuo piano si apre solo per te e per le persone che ne fanno parte." : `Phoenix è in beta. ${more ? "È la prima volta? Scorri per vedere cosa fa." : "È un budget per te e per chi vive con te."}`;
  return `<section class="welcome au">
    <div class="au-t"><div class="mark"><svg viewBox="0 0 89 69" aria-hidden="true">${document.querySelector(".pxbrand svg").innerHTML}</svg>Phoenix</div>
    ${T ? `<button type="button" class="au-back" data-act="tpBack">‹ Torna a ${esc(T.title)}</button>` : ""}<h1>${h}</h1>
    <p>${sub}</p></div>
    ${code ? acCodeView() : S.authAsked && T ? `<div class="panel" role="status"><h3 style="margin:0 0 8px">La tua richiesta è arrivata a Gabriel</h3><p style="margin:0">Quando autorizza ${esc(S.authAsked)}, ti manda un link personale per creare il tuo account. Fino ad allora il viaggio funziona come prima.</p><div class="actions" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="tpBack">Torna a ${esc(T.title)}</button></div></div>` : !form ? `<div class="panel"><p>Apri su questo dispositivo il link che hai ricevuto. Non ce l’hai ancora? Chiedi di entrare nella beta e te ne mandiamo uno.</p>
      ${more ? `<div class="actions au-ask" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="authHome" data-v="ask">Entra nella beta</button></div>` : ""}<p class="au-sw">Hai già un account? <button class="lnk" data-act="authUp" data-v="">Accedi</button></p></div>` : `<div class="panel">
      ${S.authNote ? `<div class="banner gold" role="status">${esc(S.authNote)}</div>` : ""}
      ${S.authMsg ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">${esc(S.authMsg)}</div>` : ""}
      ${up && T ? `<label class="f">Il tuo nome<input id="au-name" autocomplete="name" maxlength="40" value="${esc(S.authName ?? T.name)}"></label>` : ""}
      <label class="f">E-mail<input id="au-email" type="email" autocomplete="email" inputmode="email" value="${esc(S.authEmail || "")}" placeholder="nome@example.com"></label>
      <label class="f">Password<input id="au-pw" type="password" autocomplete="${up ? "new-password" : "current-password"}" placeholder="${up ? "Almeno 10 caratteri" : ""}"></label>
      ${up ? `<label class="ac-ok"><input type="checkbox" id="au-ok" ${S.authOk ? "checked" : ""}><span>Ho almeno 18 anni e accetto le <button type="button" class="lnk" data-act="acLegal" data-v="terms">condizioni d’uso</button>. L’<button type="button" class="lnk" data-act="acLegal" data-v="privacy">informativa sulla privacy</button> dice cosa viene conservato su di me.</span></label>` : ""}
      <div class="actions" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="auth" data-v="${up ? "signup" : "signin"}" ${busy}>${S.authBusy ? "Un momento…" : up ? "Crea account" : "Accedi"}</button></div>
      ${up ? "" : `<div class="authlinks"><button data-act="auth" data-v="link" ${busy}>Accedi con un link</button><button data-act="auth" data-v="reset" ${busy}>Password dimenticata</button></div>`}
      ${up || T || S.invite ? `<p class="au-sw">${up ? "Hai già un account?" : "È la prima volta qui?"} <button class="lnk" data-act="authUp" data-v="${up ? "" : "1"}">${up ? "Accedi" : "Crea il tuo account"}</button></p>` : ""}
    </div>`}
    ${more ? `<button type="button" class="au-cue" data-act="authHome">Cosa fa Phoenix<svg viewBox="0 0 14 9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1.5 7 7l5.5-5.5"/></svg></button>` : ""}
  </section>`;
}
/* ---- welcome / setup ---- */
/* ---- overview ---- */
function netWorthAt(m){ let s = 0; for (const t of allTx()) if (mk(t.date) <= m){ s += t.amount; if (t.xfer) s -= t.amount; } return s; }
function uncategorized(){ return allTx().filter(t => !t.xfer && !t.cat && !isSplit(t) && acct(t.account)?.onBudget); }
function rtaCard(B, m, wide){
  const cls = B.rta > 0 ? "pos" : B.rta < 0 ? "neg" : "zero";
  const label = B.rta > 0 ? "Da pianificare" : B.rta < 0 ? "Pianificato più di quello che hai" : "Tutto pianificato";
  const dotc = B.rta > 0 ? "var(--green)" : B.rta < 0 ? "var(--red)" : "var(--muted)";
  let action = "";
  if (B.rta > 0 && B.underfunded > 0) action = `<button class="btn sm primary" data-act="autoAssign" data-v="${m}">Riempi le categorie · ${money(Math.min(B.rta, B.underfunded))}</button>`;
  else if (B.rta > 0 && S.view !== "budget") action = `<a class="btn sm" href="#budget">Pianifica</a>`;
  if (B.rta < 0) action = `<span class="small muted">Abbassa qualche importo per sistemare.</span>`;
  return `<div class="rtacard ${cls}" role="status" ${wide ? 'style="flex-direction:row;align-items:center;flex-wrap:wrap"' : ""}>
    <div style="flex:1;min-width:200px"><span class="clabel"><span class="dot" style="background:${dotc}"></span>${esc(label)}</span>
      <div class="amt" style="margin-top:10px" data-count="${B.rta}">${money(B.rta)}</div>
      ${B.future ? `<div class="small muted" style="margin-top:6px">${money(B.future)} già messi da parte per i prossimi mesi</div>` : ""}</div>
    ${action ? `<div class="foot">${action}</div>` : ""}</div>`;
}
function catBars(items, total){
  return items.map((x, i) => `<div class="sx-row" style="margin-bottom:14px" data-act="spCat" data-id="${x.id}" role="button" tabindex="0" aria-label="${esc(x.name)}: vedi gli acquisti"><div class="row between"><span style="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${emo(cat(x.id), true)}${esc(x.name)}</span><span style="white-space:nowrap"><b>${money(x.v)}</b> <span class="muted small">${total ? Math.round(x.v/total*100) : 0}%</span></span></div><div class="bar" style="margin-left:30px"><i style="width:${total ? (x.v/total*100).toFixed(1) : 0}%;background:var(${PALETTE[i % PALETTE.length]})"></i></div></div>`).join("");
}
/* ---- budget ---- */
function budgetView(){
  const m = S.month, B = budgetFor(m), touch = asTouch();
  const ordered = groups().map(g => ({g, cs: cats().filter(c => c.group === g.id && (!c.hidden || S.editCats))}));
  const hiddenCount = cats().filter(c => c.hidden).length;
  const sw = `<div class="monthsw">
    <button class="iconbtn" data-act="month" data-v="-1" aria-label="Mese precedente">‹</button>
    <span class="lbl">${esc(monthLabel(m))}</span>
    <button class="iconbtn" data-act="month" data-v="1" aria-label="Mese successivo">›</button>
    ${m !== curMonth() ? `<button class="btn sm" data-act="gotoMonth" data-v="${curMonth()}">Oggi</button>` : ""}
  </div>`;
  let html = pageHead("Budget", "Il tuo piano del mese, categoria per categoria.", sw) + `
  <div class="rtabar">${rtaCard(B, m, true)}</div>
  ${B.overspent.length ? `<div class="overbar" role="alert"><span class="cnt">${B.overspent.length}</span><span class="grow1"><b>${B.overspent.length === 1 ? `Oltre il budget` : `Oltre il budget`}</b><span class="muted small"> · ${B.overspent.slice(0,3).map(c => esc(catEmoji(c) + " " + c.name) + " " + money(B.rows[c.id].available)).join(", ")}${B.overspent.length > 3 ? "…" : ""}</span></span><button class="btn sm primary" data-act="cover">Copri</button></div>` : ""}
  ${B.prevOver ? `<div class="banner">${money(B.prevOver)} oltre il budget ${ART("a", esc(monthLabel(addMonths(m,-1))))}. Sono stati tolti dai soldi da pianificare di questo mese.</div>` : ""}
  <div class="row between" style="margin:0 4px 14px;flex-wrap:wrap;gap:8px">
    <span class="muted small">Da parte ${money(B.assignedT)} · Movimenti ${money(B.activityT)} · Restano ${money(B.availableT)} · <span class="hint">${touch ? "tocca un importo per cambiarlo" : "scrivi +50 o −20 per aggiungere o togliere"}, tieni premuta una categoria per altre opzioni</span></span>
    <span class="row" style="gap:6px">${S.editCats ? `<button class="btn sm" data-act="addGroup">+ Gruppo</button>` : `<button class="btn sm" data-act="autoOpen">⚡ Compila</button>`}<button class="btn sm ${S.editCats ? "primary" : ""}" data-act="toggleEdit">${S.editCats ? "Fatto" : "Modifica categorie"}</button></span>
  </div>`;
  if (!groups().length) return html + `<div class="panel empty"><p>Ancora nessuna categoria. Crea un gruppo, poi aggiungi le categorie per cui spendi.</p><div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn" data-act="addGroup">Aggiungi un gruppo</button><button class="btn primary" data-act="obAgain">Usa un budget di partenza</button></div></div>`;
  html += `<div class="bcols"><span class="clabel">Categoria</span><span class="clabel">Da parte</span><span class="clabel col-act">Movimenti</span><span class="clabel">Restano</span></div>`;
  for (const {g, cs} of ordered){
    if (!cs.length && !S.editCats && g.sys) continue;
    const tot = cs.reduce((s, c) => { const r = B.rows[c.id]; s.a += r.assigned; s.x += r.activity; s.v += r.available; return s; }, {a:0, x:0, v:0});
    const col = S.collapsed[g.id];
    html += `<section class="bgroup"><div class="ghead"><button class="gname" data-act="collapse" data-id="${g.id}" aria-expanded="${!col}"><i>▼</i>${esc(g.name)}</button><span>${money(tot.a)}</span><span class="col-act">${money(tot.x)}</span><span>${money(tot.v)}</span></div>`;
    if (S.editCats) html += `<div class="gtools">${g.sys ? `<span class="muted small">Le categorie per pagare le carte si creano da sole per ogni conto carta di credito.</span>` : `<button class="btn sm" data-act="addCat" data-id="${g.id}">+ Categoria</button><button class="btn sm" data-act="renameGroup" data-id="${g.id}">Rinomina</button><button class="btn sm" data-act="moveGroup" data-id="${g.id}" data-v="-1" aria-label="Sposta il gruppo in su">↑</button><button class="btn sm" data-act="moveGroup" data-id="${g.id}" data-v="1" aria-label="Sposta il gruppo in giù">↓</button><button class="btn sm danger" data-act="deleteGroup" data-id="${g.id}">Elimina</button>`}</div>`;
    if (!col) for (const c of cs){
      const r = B.rows[c.id], tl = targetLine(c, r);
      const nb = BV() ? leftBar(c, r, tl) : null; if (nb) Object.assign(tl, nb); const barc = nb ? nb.col : tl.cls === "zero" ? "var(--faint)" : tl.cls === "pos" ? "var(--green)" : tl.cls === "warn" ? "var(--amber)" : "var(--red)";
      html += `<div class="crow" data-cid="${c.id}"${c.hidden ? ' style="opacity:.55"' : ""}>
        <div class="cname">${emo(c)}<div class="ctext"><button class="cn" data-act="catSheet" data-id="${c.id}"><span class="mobemo" aria-hidden="true">${iconStyle() === "line" ? `<svg class="ic-mob" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${lineIcon(c)}</svg>` : esc(catEmoji(c))} </span>${esc(c.name)}${c.hidden ? " (nascosta)" : ""}</button>
          ${tl.pct !== null ? `<div class="bar"><i style="width:${(tl.pct*100).toFixed(0)}%;background:${barc}"></i></div>` : ""}
          ${tl.text ? `<div class="meta${nb && nb.cls === "warn" ? " warn" : nb && nb.cls === "neg" ? " neg" : ""}">${esc(tl.text)}</div>` : ""}</div></div>
        <span class="num">${touch ? `<button class="assign-in" data-act="asOpen" data-id="${c.id}" aria-label="Cambia quanto è da parte per ${esc(c.name)}, ora ${money(r.assigned)}">${plain(r.assigned)}</button>` : `<input class="assign-in" inputmode="decimal" aria-label="Messi da parte per ${esc(c.name)}" data-assign="${c.id}" value="${plain(r.assigned)}">`}</span>
        <span class="num col-act muted">${money(r.activity)}</span>
        <span class="num"><span class="chip ${chipCls(c, r)}">${money(r.available)}</span></span>
      </div>`;
    }
    html += `</section>`;
  }
  if (!S.editCats && hiddenCount) html += `<p class="muted small" style="margin:4px">${hiddenCount} ${hiddenCount === 1 ? `categoria nascosta` : `categorie nascoste`}: tocca “Modifica categorie” per ${hiddenCount === 1 ? `vederla` : `vederle`}.</p>`;
  return html;
}
function autoAssign(m){ S.month = m; return applyAuto("targets");
}
function autoAssignOld(m){
  const B = budgetFor(m); let left = B.rta;
  for (const c of cats()){
    if (left <= 0) break;
    const need = B.rows[c.id].need; if (!need || c.hidden) continue;
    const give = Math.min(need, left);
    setAssigned(m, c.id, (B.rows[c.id].assigned || 0) + give); left -= give;
  }
  toast("Categorie riempite"); render();
}

/* ---- accounts & register ---- */
const ATYPES = {checking:"Conto corrente", savings:"Risparmi", cash:"Contanti", credit:"Carta di credito", investment:"Investimento (monitorato)", loan:"Prestito o mutuo (monitorato)", asset:"Altro bene (monitorato)"};
const AICON = {checking:"bank", savings:"bank", cash:"cash", credit:"card", investment:"growth", loan:"bank", asset:"growth"};
function accountsView(){
  if (S.account === "__uncat") return uncatView();
  if (S.account && acct(S.account)) return registerView(acct(S.account));
  const E = engine();
  const open = accts().filter(a => !a.closed), closed = accts().filter(a => a.closed);
  const total = accts().reduce((s, a) => s + (E.bal[a.id] || 0), 0);
  const sec = (title, list) => list.length ? `<div class="sect"><span class="clabel">${title}</span><b>${money(list.reduce((s,a)=>s+(E.bal[a.id]||0),0))}</b></div><div class="list">${list.map(a => `<button class="li" data-act="openAcct" data-id="${a.id}"><span class="acctic">${IC[AICON[a.type]] || IC.bank}</span><span class="grow1"><span class="t">${esc(a.name)}</span><span class="s">${esc(ATYPES[a.type] || a.type)}</span></span><b style="color:${(E.bal[a.id]||0)<0?"var(--red)":"inherit"}">${money(E.bal[a.id])}</b></button>`).join("")}</div>` : "";
  return pageHead("Conti", accts().length ? `Patrimonio netto <b style="color:var(--ink)">${money(total)}</b>. I conti del budget hanno i soldi con cui pianifichi; i conti monitorati contano solo per il patrimonio netto.` : "I conti del budget hanno i soldi con cui pianifichi; i conti monitorati contano solo per il patrimonio netto.", `<span class="row" style="gap:8px"><button class="btn" data-act="import">Importa</button><button class="btn primary" data-act="addAccount">Aggiungi conto</button></span>`) +
  (!accts().length ? `<div class="panel empty"><h2>Ancora nessun conto</h2><p>Aggiungi un conto corrente, un risparmio, i contanti o una carta di credito; oppure importa un file CSV, Excel, OFX o di YNAB e i conti arrivano insieme.</p><div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn" data-act="import">Importa un file</button><button class="btn primary" data-act="addAccount">Aggiungi conto</button></div></div>` : "") +
  sec("Budget", open.filter(a => a.onBudget)) + sec("Monitorato", open.filter(a => !a.onBudget)) + sec("Chiusi", closed);
}
function uncatView(){
  const list = uncategorized().sort((x, y) => y.date.localeCompare(x.date));
  return `<div style="padding-top:18px"><button class="btn ghost sm" data-act="closeAcct" style="margin-left:-10px">‹ Tutti i conti</button></div>` +
    pageHead("Da mettere in una categoria", "Le uscite contano nel budget quando hanno una categoria. Toccane una per sceglierla.") +
    `<div class="list">${list.length ? list.map(t => txRow(t, null)).join("") : `<div class="li muted">Tutto a posto.</div>`}</div>`;
}
function registerView(a){
  const E = engine();
  const list = allTx().filter(t => t.account === a.id || t.xfer === a.id).sort((x, y) => y.date.localeCompare(x.date) || (y.ts||0) - (x.ts||0));
  const q = (S.q || "").toLowerCase();
  const shown = q ? list.filter(t => (t.payee||"").toLowerCase().includes(q) || catLabel(t).toLowerCase().includes(q) || (t.memo||"").toLowerCase().includes(q)) : list;
  let rows = "", lastDay = "";
  for (const t of shown.slice(0, S.limit || 300)){ if (t.date !== lastDay){ rows += `<div class="dayhd">${esc(dateLabel(t.date))}</div>`; lastDay = t.date; } rows += txRow(t, a.id, true); }
  const unc = E.bal[a.id] - (E.balCleared[a.id] || 0);
  return `<div style="padding-top:18px"><button class="btn ghost sm" data-act="closeAcct" style="margin-left:-10px">‹ Tutti i conti</button></div>` +
  pageHead(a.name, esc(ATYPES[a.type] || a.type) + (a.closed ? " · chiuso" : ""), `<span class="row" style="gap:8px"><button class="btn sm" data-act="import" data-id="${a.id}">Importa</button><button class="btn sm" data-act="editAcct" data-id="${a.id}">Modifica conto</button></span>`) + `
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card"><span class="clabel">Saldo attuale</span><div class="big" style="font-size:22px;color:${E.bal[a.id] < 0 ? "var(--red)" : "inherit"}">${money(E.bal[a.id])}</div></div>
    <div class="card"><span class="clabel">Contabilizzato</span><div class="big" style="font-size:22px">${money(E.balCleared[a.id])}</div></div>
    <div class="card"><span class="clabel">Non contabilizzato</span><div class="big" style="font-size:22px">${money(unc)}</div></div>
  </div>
  ${window.Pay && !a.closed ? Pay.line(a) : ""}
  <label class="f" style="margin-bottom:12px"><input type="search" placeholder="Cerca beneficiario, categoria o nota" data-act="search" value="${esc(S.q||"")}" aria-label="Cerca transazioni"></label>
  <div class="list">${shown.length ? rows : `<div class="li muted">${q ? "Nessuna transazione corrisponde." : "Ancora nessuna transazione in questo conto."}</div>`}</div>
  ${shown.length > (S.limit || 300) ? `<div class="actions" style="justify-content:center"><button class="btn" data-act="more">Mostra altre</button></div>` : ""}`;
}
function txRow(t, viewAcct, noDate){
  const flip = viewAcct && t.xfer === viewAcct;
  const amt = flip ? -t.amount : t.amount;
  const other = t.xfer ? acct(flip ? t.account : t.xfer) : null;
  const title = t.xfer ? `Giroconto ${amt < 0 ? `verso` : `da`} ${other ? other.name : "conto"}` : (t.payee || "Nessun beneficiario");
  const needs = !t.xfer && !t.cat && !isSplit(t) && acct(t.account)?.onBudget;
  const sub = [noDate ? null : dateLabel(t.date), needs ? null : (t.xfer ? (t.cat ? catLabel(t) : null) : catLabel(t)), !viewAcct ? (acct(t.account)||{}).name : null, t.memo].filter(Boolean).join(" · ");
  const c = cat(t.cat);
  return `<div class="li"><button class="clr ${t.cleared ? "on" : ""}" data-act="clear" data-id="${t.id}" aria-label="${t.cleared ? "Contabilizzato" : "Non contabilizzato"}" aria-pressed="${!!t.cleared}">c</button>
    ${c ? emo(c) : `<span class="emo" aria-hidden="true">${isSplit(t) ? "➗" : t.xfer ? "↔︎" : t.cat === "rta" ? "💶" : "·"}</span>`}
    <button class="grow1" data-act="editTx" data-id="${t.id}" style="border:0;background:none;padding:0;text-align:left;min-width:0"><span class="t">${esc(title)}</span><span class="s">${needs ? `<span class="chip gold" style="padding:0 7px;font-size:11px">Senza categoria</span> ` : ""}${esc(sub)}</span></button>
    <span class="${amt > 0 ? "amt-pos" : "amt-neg"}">${amt > 0 ? "+" : ""}${money(amt)}</span></div>`;
}
/* ---- reports ---- */
function periodMonths(p){
  const m = curMonth();
  if (p === "1") return [S.repMonth || m];
  if (p === "ytd") return monthsBetween(m.slice(0,4) + "-01", m);
  if (p === "all") return monthsBetween(engine().first, m);
  return monthsBetween(addMonths(m, -(Number(p)-1)), m);
}
function spendingByCat(months){
  const E = engine(), sums = {};
  for (const m of months){ const b = E.byMonth[m]; if (!b) continue; for (const k in b.act){ const c = cat(k); if (!c || c.ccAccount || c.owed) continue; sums[k] = (sums[k]||0) + b.act[k]; } }
  return Object.entries(sums).map(([k, v]) => ({id: k, name: cat(k).name, v: -v})).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
}
/* ---------------- forecast: "if you carry on like this" ---------------- */
function moneyR(c){ const cur = S.meta?.settings?.currency || OB?.cur || "EUR"; return dots(new Intl.NumberFormat(locale(), {style:"currency", currency:cur, useGrouping: "always", maximumFractionDigits:0}).format(Math.round((c||0)/100))); }
S.fc = S.fc || { look: 3, adj: 0, extra: 0 };
function monthFlows(m){
  // real money in and out of budget accounts in month m: no starting balances, no moves between your own budget accounts
  let inn = 0, out = 0;
  for (const t of S.tx[m] || []){
    if (t.start) continue;
    const a = acct(t.account), x = t.xfer ? acct(t.xfer) : null;
    let v = 0;
    if (!x){ if (a && a.onBudget) v = t.trip ? legs(t).reduce((s, p) => s + (cat(p.cat)?.owed ? 0 : p.amount), 0) : t.amount; }   // from a trip: only your part
    else if (a && x && a.onBudget !== x.onBudget) v = a.onBudget ? t.amount : -t.amount;
    if (v > 0) inn += v; else out -= v;
  }
  return { inn, out, net: inn - out };
}

function reportsView(){
  const tabs = [["spending","Spese"],["cal","Calendario"],["subs","Abbonamenti"],["letters","Lettere"],["iv","Entrate e uscite"],["nw","Patrimonio netto"],["fc","Previsione"]];
  let body = "";
  if (S.report === "spending"){
    const months = periodMonths(S.period), allItems = spendingBy(months), ex = spExcl(), items = allItems.filter(x => !ex.has(x.id)), total = items.reduce((s, x) => s + x.v, 0);
    S.spMonths = months;
    const opts = [["1","Un mese"],["3","Ultimi 3 mesi"],["6","Ultimi 6 mesi"],["12","Ultimi 12 mesi"],["ytd","Da inizio anno"],["all","Da sempre"]];
    const monthOpts = monthsBetween(engine().first, curMonth()).reverse();
    body = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <label class="f" style="margin:0;flex:1;min-width:150px"><select data-act="period" aria-label="Periodo">${opts.map(([v,l]) => `<option value="${v}" ${S.period===v?"selected":""}>${l}</option>`).join("")}</select></label>
      ${S.period === "1" ? `<label class="f" style="margin:0;flex:1;min-width:150px"><select data-act="repMonth" aria-label="Mese">${monthOpts.map(m => `<option value="${m}" ${(S.repMonth||curMonth())===m?"selected":""}>${esc(monthLabel(m))}</option>`).join("")}</select></label>` : ""}
    </div>
    ${whoBar()}${spFilterBar(allItems)}
    <div class="panel"><span class="clabel">Spese totali${ex.size ? " · escluse " + [...ex].filter(id => cat(id)).map(id => esc(cat(id).name)).join(", ") : ""}</span><div class="big">${money(total)}</div>
      ${months.length > 1 ? `<div class="muted small" style="margin-top:4px">${money(Math.round(total / months.length))} al mese in media</div>` : ""}
      <div class="stack" aria-hidden="true">${items.map((x, i) => `<i style="width:${(x.v/total*100).toFixed(2)}%;background:var(${PALETTE[i % PALETTE.length]})"></i>`).join("")}</div>
      ${items.length ? catBars(items, total) : `<p class="muted">Nessuna spesa in questo periodo.</p>`}
      ${items.length ? `<p class="muted small" style="margin:4px 0 0">Tocca una categoria per vedere ogni acquisto.</p>` : ""}</div>`;
  } else if (S.report === "iv"){
    const months = monthsBetween(addMonths(curMonth(), -5), curMonth()), E = engine();
    const inc = months.map(m => (E.byMonth[m]||{}).incomeReal || 0), sp = months.map(m => spendingByCat([m]).reduce((s,x)=>s+x.v,0));
    const active = Math.max(1, months.filter((m, i) => inc[i] || sp[i]).length), ai = inc.reduce((a,b)=>a+b,0)/active, as = sp.reduce((a,b)=>a+b,0)/active;
    const verdict = !ai && !as ? "Registra entrate e spese per confrontarle." : ai >= as ? `In media ogni mese guadagni ${money(Math.round(ai - as))} più di quanto spendi.` : `In media ogni mese spendi ${money(Math.round(as - ai))} più di quanto guadagni.`;
    body = `<div class="panel"><span class="clabel">Ultimi 6 mesi</span><p style="margin:8px 0 12px;font-weight:700;font-size:16px">${esc(verdict)}</p>
      ${barChart(months.map(m => monthLabel(m, true)), [{v: inc, c:"--green", n:"Entrate"}, {v: sp, c:"--gold", n:"Spese"}])}
      <div class="legend"><span><i style="background:var(--green)"></i>Entrate</span><span><i style="background:var(--gold)"></i>Spese</span></div></div>
      <div class="list">${months.slice().reverse().map((m, i) => { const k = 5 - i; return `<div class="li"><span class="grow1 t">${esc(monthLabel(m))}</span><span class="small muted">entrate ${money(inc[k])} · uscite ${money(sp[k])}</span><b class="${inc[k]-sp[k] < 0 ? "down" : "up"}">${money(inc[k]-sp[k])}</b></div>`; }).join("")}</div>`;
  } else if (S.report === "fc"){
    body = forecastView();
  } else if (S.report === "cal"){
    body = calendarView();
  } else if (S.report === "subs"){
    body = subsView();
  } else if (S.report === "letters"){
    body = lettersView();
  } else {
    const months = monthsBetween(addMonths(curMonth(), -11), curMonth());
    const end = {}; for (const m of months) end[m] = {a:0, d:0};
    const balAt = {}; const txs = allTx().slice().sort((a, b) => a.date.localeCompare(b.date)); let i = 0;
    for (const m of months){
      while (i < txs.length && mk(txs[i].date) <= m){ const t = txs[i++]; balAt[t.account] = (balAt[t.account]||0) + t.amount; if (t.xfer) balAt[t.xfer] = (balAt[t.xfer]||0) - t.amount; }
      for (const k in balAt){ if (balAt[k] >= 0) end[m].a += balAt[k]; else end[m].d += -balAt[k]; }
    }
    const last = end[curMonth()], first = end[months[0]], nwL = last.a - last.d, nwF = first.a - first.d;
    body = `<div class="panel"><span class="clabel">Patrimonio netto</span><div class="big">${money(nwL)}</div>
      <div class="delta ${nwL - nwF >= 0 ? "up" : "down"}">${nwL - nwF >= 0 ? "▲" : "▼"} ${money(Math.abs(nwL - nwF))} in 12 mesi</div>
      <div style="margin-top:12px">${barChart(months.map(m => monthLabel(m, true)), [{v: months.map(m => end[m].a), c:"--c3", n:"Beni"}, {v: months.map(m => -end[m].d), c:"--red", n:"Debiti"}], {line: months.map(m => end[m].a - end[m].d), stacked:true})}</div>
      <div class="legend"><span><i style="background:var(--c3)"></i>Beni ${money(last.a)}</span><span><i style="background:var(--red)"></i>Debiti ${money(last.d)}</span><span><i style="background:var(--gold)"></i>Patrimonio netto</span></div></div>`;
  }
  return pageHead("Report", "Dove sono andati i soldi, e a che punto sei.") +
  `<div class="seg rp-t" role="group" aria-label="Report" style="max-width:760px;overflow-x:auto;scrollbar-width:none">${tabs.map(([k,l]) => `<button data-act="report" data-v="${k}" aria-pressed="${S.report===k}">${l}</button>`).join("")}</div>${body}`;
}
function barChart(labels, series, opts = {}){
  const W = Math.round(Math.min(900, Math.max(320, (document.getElementById("app").clientWidth || 640) - 40)));
  const H = 240, L = 46, R = 8, T = 12, Bm = 26, n = labels.length;
  const vals = series.flatMap(s => s.v).concat(opts.line || []);
  const rawMax = Math.max(0, ...vals), rawMin = Math.min(0, ...vals);
  const span = (rawMax - rawMin) || 100;
  const mag = Math.pow(10, Math.floor(Math.log10(span / 4))), f = (span / 4) / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
  const min = Math.floor(rawMin / step) * step, max = Math.max(min + step, Math.ceil(rawMax / step) * step);
  const range = max - min, y = v => T + (max - v) / range * (H - T - Bm);
  const slot = (W - L - R) / n, bw = Math.min(opts.stacked ? 34 : 22, opts.stacked ? slot * 0.6 : slot * 0.72 / series.length);
  let g = "";
  for (let v = min; v <= max + step / 2; v += step){ const yy = y(v); g += `<line x1="${L}" x2="${W-R}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="var(--line)" ${v === 0 ? "" : "stroke-dasharray=\"2 4\""}/><text x="${L-6}" y="${(yy+4).toFixed(1)}" text-anchor="end">${esc(compact(v))}</text>`; }
  labels.forEach((lb, i) => {
    const x0 = L + slot * i + (slot - (opts.stacked ? bw : bw * series.length)) / 2;
    series.forEach((s, j) => { const v = s.v[i], x = opts.stacked ? x0 : x0 + j * bw, y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v)); g += `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, bw-2).toFixed(1)}" height="${Math.max(0, y2 - y1).toFixed(1)}" rx="3" fill="var(${s.c})"><title>${esc(s.n)} ${esc(lb)}: ${esc(money(v))}</title></rect>`; });
    if (n <= 8 || W > 560 || i % 2 === (n - 1) % 2) g += `<text x="${(L + slot * i + slot/2).toFixed(1)}" y="${H-8}" text-anchor="middle">${esc(lb)}</text>`;
  });
  if (opts.line){ const pts = opts.line.map((v, i) => [(L + slot*i + slot/2).toFixed(1), y(v).toFixed(1)]); g += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--gold)" stroke-width="2"/>` + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--gold)"/>`).join(""); }
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="Grafico">${g}</svg>`;
}
function compact(c){ return new Intl.NumberFormat(locale(), {notation:"compact", maximumFractionDigits:1}).format(c/100); }

/* ---------------- sheets (modals) ---------------- */
let sheetClose = null, LEFTS = {};
/* pages with something to lose: pulled away by accident, they can come back */
const SHEET_KEEP = ["saveTx", "qaSave", "qaNext", "scSave", "pySave", "tpSave", "blSave", "tpCreate"].map(a => `[data-act="${a}"]`).join(",");
function openSheet(html, onMount, opts){
  const layer = $("#layer"); LEFTS = {}; document.querySelectorAll(".toast.do").forEach(x => x.remove());
  layer.innerHTML = `<div class="overlay" data-act="overlay"><div class="sheet${opts && opts.wide ? " wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
  const s = layer.querySelector(".sheet"), first = layer.querySelector("input:not([type=hidden]):not([hidden]),select,textarea"); if (first && window.innerWidth > 700) first.focus();
  sheetClose = () => { layer.innerHTML = ""; sheetClose = null; };
  s.addEventListener("input", () => { s.typed = true; }); s.addEventListener("click", e => { if (e.target.closest(".qa-key")) s.typed = true; }); sheetPull(s);
  onMount && onMount(s); layer.querySelectorAll(".qa-pad").forEach(tickOn);
}
/* closed by pulling it down or by a tap beside it */
function sheetAway(){
  const layer = $("#layer"), o = layer.firstElementChild, s = o && o.querySelector(".sheet"); if (!s) return closeSheet();
  const shut = sheetClose, keep = s.typed && s.querySelector(SHEET_KEEP); if (document.activeElement && o.contains(document.activeElement)) document.activeElement.blur(); closeSheet();
  if (keep) toastDo("Chiuso senza salvare", "Riapri", () => { if (layer.firstElementChild) return; s.style.cssText = o.style.cssText = ""; o.classList.remove("off", "kb"); layer.append(o); sheetClose = shut; });
}
function sheetPull(s){
  let y0 = null, x0 = 0, dy = 0, on = false, last = [0, 0], v = 0; const o = s.parentElement;
  s.addEventListener("touchstart", e => {
    y0 = null; if (e.touches.length > 1 || window.innerWidth > 700 || e.target.closest("input[type=range],.r9-svg,textarea")) return;
    for (let n = e.target; n && n !== o; n = n.parentElement) if (n.scrollTop > 0) return;              // first back to the top, then down
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = v = 0; on = false; last = [y0, e.timeStamp];
  }, { passive: true });
  s.addEventListener("touchmove", e => {
    if (y0 == null) return; const t = e.touches[0], dx = Math.abs(t.clientX - x0); dy = t.clientY - y0;
    if (!on){ if (Math.max(dx, Math.abs(dy)) < 4) return; if (dy <= 0 || dx > dy || !e.cancelable){ y0 = null; return; } on = true; s.style.animation = "none"; s.style.transition = "none"; }
    e.preventDefault(); const gap = e.timeStamp - last[1]; if (gap > 0) v = (t.clientY - last[0]) / gap; last = [t.clientY, e.timeStamp];
    s.style.transform = `translateY(${Math.max(0, dy)}px)`; o.style.background = `rgba(1,8,18,${(.5 * Math.max(0, 1 - dy / s.offsetHeight)).toFixed(3)})`;
  }, { passive: false });
  const end = () => {
    if (!on){ y0 = null; return; } on = false; y0 = null; const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dy > Math.min(130, s.offsetHeight * .3) || (v > .5 && dy > 36)){ if (calm) return sheetAway(); s.style.transition = ""; o.classList.add("off"); s.style.transform = "translateY(105%)"; o.style.background = "rgba(1,8,18,0)"; setTimeout(() => { if (o.isConnected) sheetAway(); }, 190); }
    else { s.style.transition = ""; s.classList.add("back"); s.style.transform = ""; o.style.background = ""; setTimeout(() => s.classList.remove("back"), 280); }
  };
  s.addEventListener("touchend", end); s.addEventListener("touchcancel", end);
}
/* An iPhone lays its keyboard over the page and doesn't make the page shorter. The open sheet moves up to sit on top of it, with the field in view. */
function sheetFit(){
  const w = window.visualViewport, o = document.querySelector("#layer .overlay"); if (!w || !o) return;
  const s = o.querySelector(".sheet"), a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && o.contains(a) && w.scale < 1.05, h = typing ? Math.round(o.getBoundingClientRect().bottom - w.offsetTop - w.height) : 0, up = h > 80, was = o.classList.contains("kb");
  o.classList.toggle("kb", up); if (!up){ if (was){ o.style.removeProperty("--kb"); o.style.removeProperty("--vv"); } return; }
  o.style.setProperty("--kb", h + "px"); o.style.setProperty("--vv", Math.round(w.height) + "px");
  const r = a.getBoundingClientRect(), q = s.getBoundingClientRect(); if (r.top < q.top + 40 || r.bottom > q.bottom - 70) s.scrollTop += r.top - q.top - Math.max(40, (q.height - r.height) / 2 - 30);
}
if (window.visualViewport) for (const e of ["resize", "scroll"]) visualViewport.addEventListener(e, sheetFit);
for (const e of ["focusin", "focusout"]) document.addEventListener(e, () => { if ($("#layer .overlay")) for (const t of [0, 120, 400]) setTimeout(sheetFit, t); });
function closeSheet(){ sheetClose && sheetClose(); }
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

function openAccountSheet(a){
  const E = engine();
  openSheet(`<h2>${a ? "Modifica conto" : "Aggiungi conto"}</h2>
    <label class="f">Nome<input id="a-name" value="${esc(a?.name || "")}" placeholder="per es. Conto principale" autocomplete="off"></label>
    <label class="f">Tipo<select id="a-type" ${a ? "disabled" : ""}>${Object.entries(ATYPES).map(([k,l]) => `<option value="${k}" ${a?.type===k?"selected":""}>${l}</option>`).join("")}</select></label>
    ${a ? `<p class="muted small">Saldo ${money(E.bal[a.id])}. Se la banca mostra un’altra cifra, <button type="button" class="lnk" data-act="bkOpen" data-id="${a.id}">confrontali</button>.</p>` :
    `<label class="f">Saldo di oggi<input id="a-bal" inputmode="decimal" placeholder="0,00"></label><p class="muted small" id="a-hint">Per una carta di credito o un prestito, scrivi quanto devi come numero positivo.</p>`}
    <div class="actions">${a ? `<button class="btn danger" data-act="deleteAcct" data-id="${a.id}">Elimina</button><button class="btn" data-act="toggleClose" data-id="${a.id}">${a.closed ? "Riapri" : "Chiudi conto"}</button>` : ""}
    <button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="saveAcct" data-id="${a?.id || ""}">${a ? "Salva" : "Aggiungi conto"}</button></div>`);
}
function saveAccount(id){
  const name = $("#a-name").value.trim(); if (!name) { toast("Dai un nome al conto"); return; }
  if (id){ const a = acct(id); a.name = name; const cc = ccCatFor(id); if (cc) cc.name = name; save("meta"); closeSheet(); invalidate(); render(); return; }
  const type = $("#a-type").value, onBudget = ["checking","savings","cash","credit"].includes(type);
  let bal = parseAmount($("#a-bal").value);
  if (type === "credit" || type === "loan") bal = -Math.abs(bal);
  const a = {id: newId(), name, type, onBudget};
  S.meta.accounts.push(a);
  if (type === "credit"){
    let g = groups().find(x => x.sys === "cc");
    if (!g){ g = {id: newId(), name: "Pagamenti carte di credito", sys: "cc"}; S.meta.groups.unshift(g); }
    S.meta.cats.push({id: newId(), group: g.id, name, ccAccount: a.id});
  }
  save("meta");
  if (bal) putTx({id: newId(), ts: Date.now(), date: today(), account: a.id, amount: bal, payee: "Saldo iniziale", cat: onBudget && type !== "credit" ? "rta" : (type === "credit" ? "start" : null), start: true, cleared: true});
  closeSheet(); invalidate(); render(); toast("Conto aggiunto");
}
function deleteAccount(id){
  const n = allTx().filter(t => t.account === id || t.xfer === id).length;
  if (!confirm(n ? `Eliminare questo conto e le sue ${n} transazioni? Non si può annullare. Se invece lo chiudi, lo storico resta.` : "Eliminare questo conto?")) return;
  for (const m in S.tx){ const before = S.tx[m].length; S.tx[m] = S.tx[m].filter(t => t.account !== id && t.xfer !== id); if (S.tx[m].length !== before) save("tx-" + m); }
  S.meta.accounts = accts().filter(a => a.id !== id);
  const cc = ccCatFor(id); if (cc){ S.meta.cats = cats().filter(c => c !== cc); cleanAssign(cc.id); }
  if (!cats().some(c => c.ccAccount)) S.meta.groups = groups().filter(g => g.sys !== "cc");
  save("meta"); S.account = null; closeSheet(); invalidate(); render();
}
function cleanAssign(cid){ let ch = false; for (const m in S.assign){ if (cid in S.assign[m]){ delete S.assign[m][cid]; ch = true; if (!Object.keys(S.assign[m]).length) delete S.assign[m]; } } if (ch) save("assign"); }

/* transaction sheet */
let TXO = null, TXK = "out", TXS = null;          // TXS: the lines of a split being edited, or null
function splitPaint(allowed){
  const w = $("#t-split"); if (!w) return;
  $("#t-cat-w").hidden = !!TXS || !allowed;
  if (!allowed){ w.innerHTML = ""; return; }
  if (!TXS){ w.innerHTML = `<button type="button" class="btn sm" data-act="splitStart" style="margin:-4px 0 14px">Dividi in più categorie</button>`; return; }
  w.innerHTML = `<fieldset class="tsp"><legend>Dividi in più categorie</legend>${TXS.map((l, i) => `<div class="tsp-l"><select data-tsp="cat" data-i="${i}" aria-label="Categoria ${i + 1}">${catOptions(l.cat, TXK === "in")}</select><input data-tsp="amt" data-i="${i}" inputmode="decimal" value="${esc(l.amt)}" placeholder="0,00" aria-label="Importo ${i + 1}"><button type="button" class="tsp-x" data-act="splitDel" data-v="${i}" aria-label="Togli la riga ${i + 1}">×</button></div>`).join("")}
    <div class="row between" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn sm" data-act="splitAdd">Aggiungi una riga</button><span id="tsp-left" class="small" aria-live="polite"></span></div></fieldset>`;
  splitLeft();
}
function splitSum(){ return (TXS || []).reduce((s, l) => s + Math.abs(parseAmount(l.amt)), 0); }
function splitLeft(){
  const o = $("#tsp-left"); if (!o || !TXS) return;
  const total = Math.abs(parseAmount($("#t-amt").value)), d = total - splitSum();
  o.innerHTML = !total ? "Inserisci sopra il totale" : d === 0 ? `<b class="up">I conti tornano</b>` : d > 0 ? `<button type="button" class="btn sm" data-act="splitFill">Restano ${money(d)}: aggiungi all’ultima riga</button>` : `<b class="down">${money(-d)} di troppo</b>`;
}
document.addEventListener("input", e => { const k = e.target.dataset && e.target.dataset.tsp; if (!k || !TXS) return; TXS[Number(e.target.dataset.i)][k] = e.target.value; if (k === "amt") splitLeft(); });
function splitAct(act, v){
  const total = Math.abs(parseAmount($("#t-amt").value));
  if (act === "splitStart") TXS = [{ cat: $("#t-cat").value || "", amt: "" }, { cat: "", amt: "" }];
  else if (act === "splitAdd") TXS.push({ cat: "", amt: "" });
  else if (act === "splitDel"){ TXS.splice(Number(v), 1); if (TXS.length < 2){ const c = TXS[0]?.cat || ""; TXS = null; refreshTx(c); return; } }
  else if (act === "splitFill"){ const l = TXS[TXS.length - 1], d = total - splitSum(); l.amt = plain(Math.abs(parseAmount(l.amt)) + d); }
  splitPaint(true); txLeft();
}
function catOptions(sel, inflow, left, ex){                                  // left: a day; each category then says what it has in that month
  const has = c => { const v = left ? leftIn(c.id, left, ex) : null; return v == null ? "" : ` · ${money(v)}`; };
  let o = inflow ? `<option value="rta" ${sel==="rta"?"selected":""}>Entrate</option>` : `<option value="">Scegli una categoria</option>`;
  for (const g of groups()){ if (g.sys === "cc") continue; const cs = cats().filter(c => c.group === g.id && (!c.hidden || c.id === sel)); if (!cs.length) continue; o += `<optgroup label="${esc(g.name)}">${cs.map(c => `<option value="${c.id}" ${sel===c.id?"selected":""}>${esc(c.name)}${has(c)}</option>`).join("")}</optgroup>`; }
  return o;
}
function openTxSheet(t, preset){
  if (t && t.trip && window.Trips && Trips.fromTx(t)) return;
  const openAcc = accts().filter(a => !a.closed || (t && (a.id === t.account || a.id === t.xfer)));
  TXK = t ? (t.xfer ? "xfer" : t.amount > 0 ? "in" : "out") : "out";
  let from = t?.account || (acct(S.account) ? S.account : null) || openAcc.find(a => a.onBudget)?.id || openAcc[0]?.id, to = t?.xfer || "", amt = t ? Math.abs(t.amount) : 0;
  if (t && t.xfer && t.amount > 0){ from = t.xfer; to = t.account; }
  const payees = [...new Set(allTx().map(x => x.payee).filter(p => p && p !== "Starting balance"))].slice(0, 200);
  const accOpts = sel => openAcc.map(a => `<option value="${a.id}" ${a.id===sel?"selected":""}>${esc(a.name)}</option>`).join("");
  openSheet(`<h2>${t ? "Modifica transazione" : "Nuova transazione"}</h2>
    <div class="seg" role="group" aria-label="Tipo">${[["out","Uscita"],["in","Entrata"],["xfer","Giroconto"]].map(([k,l]) => `<button data-act="txKind" data-v="${k}" aria-pressed="${TXK===k}">${l}</button>`).join("")}</div>
    <label class="f">Importo<input id="t-amt" inputmode="decimal" value="${amt ? plain(amt) : ""}" placeholder="0,00"></label>
    <label class="f"><span id="t-acc-l">Conto</span><select id="t-acc" data-act="txRefresh">${accOpts(from)}</select></label>
    <label class="f" id="t-to-w">Al conto<select id="t-to" data-act="txRefresh">${accOpts(to)}</select></label>
    <label class="f" id="t-payee-w">Beneficiario<input id="t-payee" list="payees" value="${esc(t?.payee || "")}" autocomplete="off" placeholder="Chi hai pagato?"><datalist id="payees">${payees.map(p => `<option value="${esc(p)}">`).join("")}</datalist></label>
    <label class="f" id="t-cat-w">Categoria<select id="t-cat"></select></label>
    <div class="qa-left t-left" id="t-left" aria-live="polite"></div>
    <div id="t-split"></div>
    ${S.members && S.members.length > 1 ? `<label class="f" id="t-paid-w">Pagato da<select id="t-paid">${S.members.map(x => `<option value="${esc(x.user_id)}" ${(t?.paidBy || t?.by || myUid()) === x.user_id ? "selected" : ""}>${esc(x.user_id === myUid() ? "Tu" : x.name)}</option>`).join("")}</select></label>` : ""}
    <label class="f">Data<input id="t-date" type="date" value="${t?.date || today()}"></label>
    <label class="f">Nota<input id="t-memo" value="${esc(t?.memo || "")}" autocomplete="off"></label>
    <label class="row small" style="margin:4px 0 12px;font-weight:600"><input type="checkbox" id="t-clr" ${t?.cleared ? "checked" : ""}> Contabilizzata (compare nell’estratto conto)</label>
    <div class="actions">${t ? `<button class="btn danger" data-act="deleteTx" data-id="${t.id}">Elimina</button>` : ""}<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="saveTx" data-id="${t?.id || ""}">Salva</button></div>`,
    () => { TXS = t && isSplit(t) ? t.parts.map(p => ({ cat: p.cat, amt: plain(Math.abs(p.amount)) })) : null; TXO = t || null; $("#t-amt").addEventListener("input", splitLeft); for (const i of ["#t-amt", "#t-payee"]) $(i).addEventListener("input", txLeft); $("#t-cat").addEventListener("change", txLeft); $("#t-date").addEventListener("change", () => refreshTx()); refreshTx(t?.cat ?? preset?.cat ?? (TXK === "in" ? "rta" : "")); });
}
function refreshTx(selCat){
  const from = acct($("#t-acc").value), to = acct($("#t-to").value);
  const cur = selCat !== undefined ? selCat : $("#t-cat").value;
  $("#t-to-w").hidden = TXK !== "xfer"; $("#t-payee-w").hidden = TXK === "xfer";
  $("#t-acc-l").textContent = TXK === "xfer" ? "Dal conto" : "Conto";
  let needCat;
  if (TXK === "xfer") needCat = from && to && from.onBudget !== to.onBudget; else needCat = from && from.onBudget;
  $("#t-cat-w").hidden = !needCat;
  if (needCat){ const inflow = TXK === "in" || (TXK === "xfer" && to && to.onBudget); $("#t-cat").innerHTML = catOptions(cur, inflow, $("#t-date").value, TXO); }
  if (TXK === "xfer" || !needCat) TXS = null;
  if (TXS && TXK === "out") TXS.forEach(l => { if (l.cat === "rta") l.cat = ""; });
  splitPaint(needCat && TXK !== "xfer"); txLeft();
}
function txLeft(){
  const o = $("#t-left"); if (!o) return; const c = $("#t-cat").value, d = $("#t-date").value || today(), cents = Math.abs(parseAmount($("#t-amt").value)), tw = TXO || TXK === "xfer" ? null : twinOf(TXK === "in" ? cents : -cents, $("#t-payee").value, d), b = document.querySelector('.sheet [data-act="saveTx"]');
  o.innerHTML = tw ? twinHtml(tw) : TXK !== "out" || TXS || $("#t-cat-w").hidden || !c ? "" : leftLine(c, cents, d, TXO); if (b && !TXO) b.textContent = tw ? "Aggiungi di nuovo" : "Salva";
}
function saveTx(id){
  const amt = Math.abs(parseAmount($("#t-amt").value)); if (!amt){ toast("Inserisci un importo"); return; }
  const from = $("#t-acc").value, date = $("#t-date").value || today();
  if (!from){ toast("Aggiungi prima un conto"); return; }
  const old = id ? findTx(id)?.t : null;
  const t = {id: id || newId(), ts: old?.ts || Date.now(), date, memo: $("#t-memo").value.trim(), cleared: $("#t-clr").checked};
  for (const k of ["by", "paidBy", "sched", "told", "refundOf", "refundOk", "dupOk"]) if (old && old[k] !== undefined) t[k] = old[k];   // keep what this form doesn't show
  if ($("#t-paid") && ($("#t-paid").value !== (old?.by || myUid()) || t.paidBy)) t.paidBy = $("#t-paid").value;
  const catSel = $("#t-cat-w").hidden ? null : ($("#t-cat").value || null);
  if (TXK === "xfer"){
    const to = $("#t-to").value; if (!to || to === from){ toast("Scegli un altro conto di destinazione"); return; }
    Object.assign(t, {account: from, xfer: to, amount: -amt, cat: catSel});
    if (!$("#t-cat-w").hidden && !catSel){ toast("Scegli una categoria per questo giroconto"); return; }
  } else if (TXS){
    const sg = TXK === "in" ? 1 : -1, ps = TXS.filter(l => l.cat || parseAmount(l.amt)).map(l => ({ cat: l.cat, amount: sg * Math.abs(parseAmount(l.amt)) }));
    if (ps.some(p => !p.cat || !p.amount)){ toast("Ogni riga ha bisogno di una categoria e di un importo"); return; }
    if (splitSum() !== amt){ toast(`Le righe fanno ${money(splitSum())}, non ${money(amt)}`); return; }
    Object.assign(t, { account: from, amount: sg * amt, payee: $("#t-payee").value.trim(), cat: ps.length === 1 ? ps[0].cat : null });
    if (ps.length > 1) t.parts = ps;
  } else {
    if (!$("#t-cat-w").hidden && !catSel){ toast("Scegli una categoria"); return; }
    Object.assign(t, {account: from, amount: TXK === "in" ? amt : -amt, payee: $("#t-payee").value.trim(), cat: catSel});
  }
  if (old?.start) t.start = true;
  putTx(t); closeSheet(); render(); toast(id ? "Transazione aggiornata" : "Transazione aggiunta");
}

/* category sheet */
function openCatSheet(cid){
  const c = cat(cid); if (!c) return;
  const m = S.view === "budget" ? S.month : curMonth(), B = budgetFor(m), r = B.rows[c.id];
  const t = c.target || {type:"none", amount:0};
  const others = cats().filter(x => x.id !== c.id && !x.hidden);
  const cur = catEmoji(c);
  openSheet(`<h2 class="row" style="gap:12px">${emo(c)}<span>${esc(c.name)}</span></h2>
    <p class="muted small" style="margin-top:-6px">${esc(monthLabel(m))}: ${money(r.assigned)} da parte, movimenti ${money(r.activity)}, restano <b style="color:var(--${chipCls(c, r) === "zero" ? "muted" : chipCls(c, r) === "warn" ? "amber" : chipCls(c, r) === "pos" ? "green" : "red"})">${money(r.available)}</b></p>
    <div class="ctxrow">
      <button class="btn sm" data-act="ctxAddTx" data-id="${c.id}">+ Transazione</button><button class="btn sm" data-act="ctxMove" data-id="${c.id}">Sposta soldi</button>
      <button class="btn sm" data-act="ctxActivity" data-id="${c.id}">Movimenti</button><button class="btn sm" data-act="ctxMoves" data-id="${c.id}">Spostamenti</button>
    </div>
    ${c.ccAccount ? "" : `<div class="panel row between" style="gap:10px;flex-wrap:wrap;margin-top:12px"><span><span class="clabel">Quanto serve</span><br><b>${c.target ? esc(TTYPES[c.target.type]?.[0] || "Quanto serve") + " · " + (c.target.type === "share" ? c.target.pct + "%" : money(c.target.amount)) + (c.target.type === "bydate" ? " entro " + esc(monthLabel(c.target.due)) : "") : "Non hai ancora detto quanto serve"}</b></span><button class="btn sm primary" data-act="ctxTarget" data-id="${c.id}">${c.target ? "Modifica quanto serve" : "Scrivi quanto serve"}</button></div>`}
    ${c.ccAccount ? `<p class="muted small">Questa categoria contiene i soldi messi da parte per pagare ${esc(c.name)}. Quando spendi con la carta, i soldi arrivano qui da soli dalla categoria in cui hai speso.</p>` : `
    <div class="f2"><label class="f">Nome<input id="c-name" value="${esc(c.name)}"></label>
    <label class="f">Emoji<input id="c-emoji" value="${esc(cur)}" maxlength="8" style="font-size:20px"></label></div>
    <div class="pv-row" style="border:0;padding-top:0"><span><b>Se le entrate si fermassero</b><span class="muted small"> · lo pagheresti ancora?</span></span><button class="es-t" data-act="esTog" data-id="${c.id}" aria-pressed="${isEss(c)}">${isEss(c) ? "Essenziale" : "Facoltativo"}</button></div>
    <div class="emogrid" role="group" aria-label="Scegli un’emoji">${EMOJI_PICKS.map(e => `<button type="button" data-act="pickEmoji" data-v="${e}" aria-pressed="${e === cur}">${e}</button>`).join("")}</div>
    <div class="f2"><label class="f">Gruppo<select id="c-group">${groups().filter(g => !g.sys).map(g => `<option value="${g.id}" ${g.id===c.group?"selected":""}>${esc(g.name)}</option>`).join("")}</select></label>
</div>
    <div class="actions" style="justify-content:flex-start">
      <button class="btn sm" data-act="moveCat" data-id="${c.id}" data-v="-1">Sposta in su</button><button class="btn sm" data-act="moveCat" data-id="${c.id}" data-v="1">Sposta in giù</button>
      <button class="btn sm" data-act="hideCat" data-id="${c.id}">${c.hidden ? "Mostra categoria" : "Nascondi categoria"}</button>
      <button class="btn sm danger" data-act="deleteCat" data-id="${c.id}">Elimina</button>
    </div>`}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button>${c.ccAccount ? "" : `<button class="btn primary" data-act="saveCat" data-id="${c.id}">Salva modifiche</button>`}</div>`);
}
function saveCat(cid){
  const c = cat(cid), name = $("#c-name").value.trim(); if (!name){ toast("Il nome non può essere vuoto"); return; }
  c.name = name; c.group = $("#c-group").value;
  const e = ($("#c-emoji").value || "").trim(); c.emoji = e ? [...e].slice(0, 4).join("") : guessEmoji(name);
  save("meta"); invalidate(); closeSheet(); render(); commit("Categoria salvata");
}
function deleteCat(cid){
  const used = allLegs().some(t => t.cat === cid) || Object.values(S.assign).some(m => m[cid]);
  if (used){ if (confirm("Questa categoria ha uno storico. Vuoi nasconderla? Le spese passate restano nei report.")){ cat(cid).hidden = true; save("meta"); invalidate(); closeSheet(); render(); } return; }
  if (!confirm("Eliminare questa categoria?")) return;
  S.meta.cats = cats().filter(c => c.id !== cid); save("meta"); invalidate(); closeSheet(); render();
}
function moveInArray(arr, item, dir, sameFn){
  const peers = arr.filter(sameFn), i = peers.indexOf(item), j = i + dir;
  if (j < 0 || j >= peers.length) return false;
  const a = arr.indexOf(item), b = arr.indexOf(peers[j]); [arr[a], arr[b]] = [arr[b], arr[a]]; return true;
}
function promptSheet(title, label, value, cb){
  openSheet(`<h2>${esc(title)}</h2><label class="f">${esc(label)}<input id="p-in" value="${esc(value||"")}" autocomplete="off"></label><div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" id="p-ok">Salva</button></div>`, el => {
    const go = () => { const v = $("#p-in").value.trim(); if (!v) { toast("Inserisci un nome"); return; } closeSheet(); cb(v); };
    el.querySelector("#p-ok").onclick = go; el.querySelector("#p-in").onkeydown = e => { if (e.key === "Enter") go(); };
    setTimeout(() => $("#p-in")?.focus(), 30);
  });
}
/* Settings: a short list of groups, each saying how it stands now, and one page per group. S.setPg is the open page ("" = the list).
   Everything is saved the moment it changes (setApply), so there is no Save button to forget. */
const ST_I = {
  me: '<circle cx="12" cy="8.2" r="3.7"/><path d="M4.8 20c.6-3.9 3.5-6 7.2-6s6.6 2.1 7.2 6"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M2.8 19.500c.500-3.4 3-5.2 6.2-5.200s5.7 1.8 6.2 5.200M15.8 5.600a3.2 3.2 0 0 1 0 5.800M18 14.700c1.9.700 3 2.3 3.3 4.8"/>',
  budget: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  look: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.500a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/>',
  privacy: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.2 10.500V7.800a3.8 3.8 0 0 1 7.6 0v2.7"/>',
  letters: '<rect x="3" y="5.5" width="18" height="13.5" rx="2.5"/><path d="m4 7.5 8 6 8-6"/>',
  pay: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.8"/><path d="M10.5 18.300h3"/>',
  data: '<path d="M12 3.500v11m0 0 4-4m-4 4-4-4M4.5 16v2.500a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V16"/>',
  users: '<circle cx="10" cy="8.2" r="3.7"/><path d="M3 20c.600-3.9 3.3-6 7-6 1.3 0 2.5.300 3.5.800M18 14v6m-3-3h6"/>',
  guide: '<circle cx="12" cy="12" r="8.5"/><path d="M9.600 9.700a2.5 2.5 0 1 1 3.700 2.200c-.800.450-1.300.900-1.300 1.800"/><path d="M12 16.600v.1"/>',
  service: '<path d="M4 17a8.5 8.5 0 1 1 16 0"/><path d="m12 15 3.5-5"/>' };
const ordDay = d => LANG !== "en" ? String(d) : d + (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");
const CUR_N = { EUR: "Euro", USD: "Dollaro USA", GBP: "Sterlina britannica", CHF: "Franco svizzero", BRL: "Real brasiliano", CAD: "Dollaro canadese", AUD: "Dollaro australiano", JPY: "Yen giapponese", SEK: "Corona svedese", NOK: "Corona norvegese", DKK: "Corona danese", PLN: "Zloty polacco" };
function stSwitch(on, act, label, v){ return `<button class="pf-sw" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${act}"${v ? ` data-v="${v}"` : ""}><i></i></button>`; }
function stRow(t, sub, ctl){ return `<div class="pf-r"><span class="grow1"><b>${t}</b>${sub ? `<span>${sub}</span>` : ""}</span>${ctl}</div>`; }
function stSel(key, opts, val, dis){ return `<select data-set="${key}" aria-label="${{ currency: "Valuta", payday: "Giorno dello stipendio", icons: "Icone delle categorie", theme: "Tema", text: "Dimensione del testo", contrast: "Contrasto", cb: "Colori su e giù", motion: "Animazioni" }[key]}"${dis ? " disabled" : ""}>${opts.map(([v, l]) => `<option value="${v}"${String(v) === String(val) ? " selected" : ""}>${l}</option>`).join("")}</select>`; }
function stList(){
  const own = BACKEND === "supabase" && S.plan, L = letterPrefs(), on = [["weekly", say("settimanale")], ["monthly", say("mensile")], ["quarterly", say("trimestrale")]].filter(([k]) => L[k]).map(x => x[1]), th = storedTheme(), cap = t => t[0].toUpperCase() + t.slice(1);
  const line = (k, t, sub, act, hot) => `<button class="pf-g" ${act ? `data-act="${act}"` : `data-act="setPg" data-v="${k}"`}><svg viewBox="0 0 24 24" aria-hidden="true">${ST_I[k]}</svg><span class="grow1"><b>${t}</b><span>${sub}</span></span>${hot ? `<em>${hot}</em>` : ""}<i aria-hidden="true">›</i></button>`;
  const set = S.meta?.settings || {}, extra = [DISP.text === "large" && "testo più grande", DISP.contrast === "more" && "contrasto più alto", DISP.cb === "on" && "blu e arancione", DISP.motion === "reduce" && "meno animazioni"].filter(Boolean);
  const group = l => l.length ? `<div class="pf-l">${l.join("")}</div>` : "";
  return `<h2>Impostazioni</h2>` + (S.meta ? "" : `<p class="muted small">Modalità demo: le modifiche non vengono salvate.</p>`)
    + group([own ? line("me", esc(S.userName || S.me?.name || "Il tuo account"), esc(session?.email || "Nome, password, elimina account"), "meOpen") : "", own ? line("people", "Budget e persone", `${esc(S.plan.name)}, ${S.plan.members > 1 ? `condiviso con ${S.plan.members - 1} ${S.plan.members === 2 ? "persona" : "persone"}` : "solo tu"}`) : S.meta && S.members?.length > 1 ? line("people", "Budget e persone", `Condiviso con ${S.members.length - 1} ${S.members.length === 2 ? "persona" : "persone"}`) : ""].filter(Boolean))
    + (S.meta ? group([line("budget", "Il tuo budget", `${CUR_N[set.currency || "EUR"] || esc(set.currency)}, ${payLine()}`), own ? line("pay", "Acquisti da Apple Pay", window.Pay && Pay.on() ? "Attivi" : "Non configurati", "pyOpen") : "", line("letters", "Lettere e notifiche", `${on.length ? cap(on.length > 1 ? on.slice(0, -1).join(", ") + say(" e ") + on.at(-1) : on[0]) : "Nessuna lettera"}, notifiche ${pushIsOn() ? `attive` : `disattivate`}`)].filter(Boolean)) : "")
    + group([line("look", "Aspetto", cap([th ? th : "segue il dispositivo", ...extra].join(", "))), line("privacy", "Privacy e blocco", `Face ID ${lockCfg() ? `attivo` : `disattivato`}, importi ${hideOn() ? `nascosti` : `visibili`}`), S.meta ? line("data", "I tuoi dati", "Importa, scarica o elimina") : ""].filter(Boolean))
    + (S.meta ? group([line("guide", "Come funziona Phoenix", "Un breve giro, una routine e qualche consiglio", "gdOpen")]) : "")
    + (own && S.me?.admin ? `<h3 class="pf-h">Gestione di Phoenix</h3>` + group([line("users", "Chi può usare Phoenix", S.adminWaiting ? "Ci sono persone in attesa" : "Fai entrare le persone", "adOpen", S.adminWaiting), line("service", "Servizio", "Quanto è pieno, messaggi, backup", "svOpen", S.me.messages)]) : "")
    + `<div class="actions">${BACKEND === "supabase" ? `<button class="btn ghost" data-act="signout" style="margin-right:auto">Esci</button>` : ""}<button class="btn" data-act="cancel">Chiudi</button></div>`;
}
const ST_PG = {
  people: ["Budget e persone", () => { const ROLE = { owner: "Proprietario", editor: "Può modificare", viewer: "Può vedere" }, own = BACKEND === "supabase" && S.plan;
    return (own ? `<div class="pw-plans">${S.plans.map(p => `<button class="pw-plan${p.plan_id === S.plan.plan_id ? " on" : ""}" data-act="switchPlan" data-id="${esc(p.plan_id)}" aria-pressed="${p.plan_id === S.plan.plan_id}"><b>${esc(p.name)}</b><span>${ROLE[p.role] || esc(p.role)}, ${p.members} ${p.members === 1 ? "persona" : "persone"}</span></button>`).join("")}
      <button class="pw-plan pw-new" data-act="newPlan"><b>Nuovo budget</b><span>Uno separato, per esempio per la famiglia</span></button></div>` + stRow(`Persone in “${esc(S.plan.name)}”`, S.plan.members > 1 ? `Condiviso con ${S.plan.members - 1} ${S.plan.members === 2 ? "persona" : "persone"}` : "Solo tu", `<button class="btn sm" data-act="plOpen">${S.plan.role === "owner" ? "Condividi o gestisci" : "Vedi"}</button>`) : "")
      + (S.meta && S.members?.length > 1 ? stRow("Dividi le spese comuni", "Le spese quotidiane si dividono in parti uguali, e vedi chi deve a chi", stSwitch(S.meta.split?.on, "splitToggle", "Dividi le spese comuni")) : ""); }],
  budget: ["Il tuo budget", () => { const no = !canEdit(), set = S.meta.settings || {}, l0 = () => pays().map(p => `${esc(p.name)}: ${esc((w => w[0].toLowerCase() + w.slice(1))(payWhen(p)))}, ${payFor(p)}`).join("<br>") || "Da impostare";
    return stRow("Valuta", "", stSel("currency", Object.entries(CUR_N).map(([k, n]) => [k, `${n} (${k})`]), set.currency || "EUR", no)) + stRow("Entrate regolari", l0(), `<button class="btn sm" data-act="pdOpen">${no ? "Vedi" : "Variazione"}</button>`) + stRow("Icone delle categorie", S.members?.length > 1 ? "Uguale per tutti in questo budget" : "", stSel("icons", [["emoji", "Emoji"], ["line", "Icone al tratto"]], iconStyle(), no)) + (no ? `<p class="muted small">Le può cambiare solo chi può modificare questo budget.</p>` : ""); }],
  letters: ["Lettere e notifiche", () => { const L = letterPrefs();
    return `<p class="pf-p">Un breve riepilogo di com’è andata. Resta nella Panoramica finché non lo leggi.</p>` + [["weekly", "Settimana", "Ogni lunedì: la settimana passata e cosa arriva"], ["monthly", "Mese", "Il primo del mese: il mese appena finito"], ["quarterly", "Trimestre", "Ogni 3 mesi: il quadro generale"]].map(([k, l, d]) => stRow(l, d, stSwitch(L[k], "ltrToggle", l, k))).join("")
      + `<h3 class="pf-h">Notifiche</h3>` + stRow("Avvisami quando una lettera è pronta", pushIsOn() || isStandalone() ? "Su questo dispositivo" : "Apri Phoenix dalla schermata Home per attivarle", stSwitch(pushLettersOn(), pushLettersOn() ? "pushNoLetters" : "pushOn", "Avvisami quando una lettera è pronta")) + stRow("Nomina la categoria cambiata di più", "Mai un importo. Disattivala per sapere solo che una lettera è pronta", stSwitch(!L.quiet, "pushQuiet", "Nomina la categoria cambiata di più"))
      + stRow("Pagamenti programmati", "La mattina in cui ne scade uno", stSwitch(pushDueOn(), "pushDue", "Avvisami quando scade un pagamento programmato"))
      + stRow("Viaggi e budget condivisi", "In I tuoi budget, scorri una riga verso sinistra per sapere delle nuove spese", `<button class="btn sm" data-act="bdOpen">I tuoi budget</button>`) + (pushIsOn() ? stRow("Tutto su questo dispositivo", "", `<button class="btn sm" data-act="pushOff">Disattiva</button>`) : ""); }],
  look: ["Aspetto", () => stRow("Lingua", "", stSel("lang", LANGS, LANG)) + stRow("Tema", "", stSel("theme", [["", "Come il dispositivo"], ["light", "Chiaro"], ["dark", "Scuro"]], storedTheme() || "")) + stRow("Dimensione del testo", "", stSel("text", [["", "Standard"], ["large", "Più grande"]], DISP.text || "")) + stRow("Contrasto", "", stSel("contrast", [["", "Standard"], ["more", "Più alto"]], DISP.contrast || "")) + stRow("Su e giù", "Blu e arancione si distinguono meglio in caso di daltonismo", stSel("cb", [["", "Verde e rosso"], ["on", "Blu e arancione"]], DISP.cb || "")) + stRow("Animazioni", "", stSel("motion", [["", "Come il dispositivo"], ["reduce", "Meno"]], DISP.motion || "")) + `<p class="muted small">Valgono solo per questo dispositivo.</p>`],
  privacy: ["Privacy e blocco", () => stRow("Blocco con Face ID", "Chiede il tuo viso quando l’app si apre su questo dispositivo", stSwitch(lockCfg(), lockCfg() ? "lockOff" : "lockOn", "Blocco con Face ID")) + (BACKEND === "supabase" ? stRow("Apri senza connessione", "Tiene una copia del tuo budget su questo dispositivo finché non esci", stSwitch(!!Copy.on(), Copy.on() ? "copyOff" : "copyOn", "Apri senza connessione")) : "") + stRow("Nascondi gli importi", "L’occhio in alto fa la stessa cosa", stSwitch(hideOn(), "hide", "Nascondi gli importi")) + stRow("Chi può vedere cosa", "E come vengono custoditi i tuoi dati", `<button class="btn sm" data-act="pvOpen">Leggi</button>`)],
  data: ["I tuoi dati", () => stRow("Importa un file", "Dalla banca, da YNAB o da un backup di Phoenix", `<button class="btn sm" data-act="import">Scegli</button>`) + stRow("Tutto", "Una copia completa che puoi ricaricare più avanti (JSON)", `<button class="btn sm" data-act="export">Scarica</button>`) + stRow("Transazioni", "Per Excel o Numbers (CSV)", `<button class="btn sm" data-act="exportCsv">Scarica</button>`)
    + `<details class="pf-d"><summary>Elimina i dati di questo budget</summary><p class="muted small">Rimuove ogni conto, transazione e categoria di questo budget, per tutti quelli che ne fanno parte. I backup si conservano per 30 giorni. Scrivi ELIMINA per confermare.</p><div class="row"><input id="s-del" placeholder="ELIMINA" aria-label="Scrivi ELIMINA per confermare" autocomplete="off"><button class="btn danger" data-act="wipe">Elimina tutto</button></div></details>`] };
function openSettings(pg){
  if (pg !== undefined) S.setPg = pg; if (!ST_PG[S.setPg] || !S.meta && S.setPg !== "look" && S.setPg !== "privacy") S.setPg = "";
  const p = ST_PG[S.setPg], html = p ? `<button class="btn ghost sm pf-b" data-act="setPg" data-v="">‹ Impostazioni</button><h2>${p[0]}</h2><div class="pf-c">${p[1]()}</div><div class="actions"><span class="muted small" style="margin-right:auto;align-self:center">Si salva mentre modifichi</span><button class="btn" data-act="cancel">Chiudi</button></div>` : stList();
  const open = $("#layer .sheet.pf"); if (open){ const y = pg === undefined ? open.scrollTop : 0; open.innerHTML = html; open.scrollTop = y; if (pg !== undefined) open.querySelector(p ? ".pf-b" : ".pf-g")?.focus({ preventScroll: true }); return; }
  openSheet(html, el => el.classList.add("pf"));
}
V26.setPg = (id, v) => openSettings(v || "");
V26.ltrToggle = (id, v) => { const p = letterPrefs(); p[v] = !p[v]; setLetterPrefs(p); pushSyncPrefs(); openSettings(); render(); };
function setApply(k, v){
  if (k === "lang") return setLang(v, 1);
  if (k === "theme"){ if (v) setTheme(v); else { try { localStorage.removeItem(PHX.themeKey); } catch(_) {} applyTheme(null); } }
  else if (["text", "contrast", "cb", "motion"].includes(k)) setDisplay({ ...DISP, [k]: v });
  else { S.meta.settings[k] = k === "payday" ? Number(v) || 1 : v; save("meta"); invalidate(); }
  render();
}
document.addEventListener("change", e => { const k = e.target.dataset?.set; if (k) setApply(k, e.target.value); });
/* Another language is another set of scripts: get them first, so the change also works when the connection drops straight after. */
const LANGS = [["en", "English"], ["it", "Italiano"], ["pt", "Português (Brasil)"]];
/* The flag at the top right: tap it, choose a language. The same menu sits on the home page (landing.js); the website's own is in site/build.py, which takes the flags from here. */
const FLAGS = {
  en: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#012169" d="M0 0h24v24H0z"/><path stroke="#fff" stroke-width="5" d="m0 0 24 24M24 0 0 24"/><path stroke="#C8102E" stroke-width="2" d="m0 0 24 24M24 0 0 24"/><path stroke="#fff" stroke-width="8" d="M12 0v24M0 12h24"/><path stroke="#C8102E" stroke-width="4.6" d="M12 0v24M0 12h24"/></svg>`,
  it: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M0 0h24v24H0z"/><path fill="#009246" d="M0 0h8v24H0z"/><path fill="#CE2B37" d="M16 0h8v24h-8z"/></svg>`,
  pt: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#009739" d="M0 0h24v24H0z"/><path fill="#FEDD00" d="M12 4 21.6 12 12 20 2.4 12z"/><circle cx="12" cy="12" r="4.2" fill="#012169"/><path fill="none" stroke="#fff" stroke-width="1.1" d="M8 11.3c2.8-.5 5.7.3 7.9 1.9"/></svg>`
};
const langMenu = () => `<button type="button" class="fl" data-act="flOpen" aria-haspopup="menu" aria-expanded="false" aria-label="Lingua">${FLAGS[LANG]}</button>`;
/* The list hangs on the page itself, over a clear sheet: inside the bar, which clips what's wider than the screen, an iPhone could flicker or lose it. */
function flShut(back){ const m = $("#flm"); if (!m) return; m.remove(); document.querySelectorAll('.fl[aria-expanded="true"]').forEach(b => { b.setAttribute("aria-expanded", "false"); if (back) b.focus({ preventScroll: true }); }); }
V26.flShut = () => flShut();
V26.flOpen = (id, v, e, b) => {
  if ($("#flm")) return flShut(1); const r = b.getBoundingClientRect(), m = document.createElement("div"); m.id = "flm"; m.dataset.act = "flShut";
  m.innerHTML = `<div role="menu" aria-label="Lingua" style="top:${Math.round(r.bottom + 10)}px;right:${Math.max(8, Math.round(document.documentElement.clientWidth - r.right))}px">${LANGS.map(([k, l]) => `<button type="button" role="menuitemradio" aria-checked="${k === LANG}" data-act="lang" data-v="${k}" lang="${k === "pt" ? "pt-BR" : k}">${FLAGS[k]}<span>${l}</span></button>`).join("")}</div>`;
  document.body.append(m); b.setAttribute("aria-expanded", "true"); if (!e.detail) m.querySelector('[aria-checked="true"]').focus();
};
document.addEventListener("keydown", e => {
  const m = $("#flm"); if (!m) return; const l = [...m.querySelectorAll("button")], i = l.indexOf(document.activeElement);
  if (e.key === "Escape" || e.key === "Tab") flShut(1); else if (e.key === "ArrowDown" || e.key === "ArrowUp") l[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + l.length) % l.length].focus(); else return; e.preventDefault(); e.stopPropagation();
}, true);
async function setLang(v, st){
  const back = () => { if (st) openSettings("look"); };                                  // the list in Settings goes back to what it was
  flShut(); if (v === LANG || !LANGS.some(l => l[0] === v)) return; toast("Un momento…");
  if (dirty.size && BACKEND === "supabase"){ await flush(); if (dirty.size && !Copy.safe()){ toast("Aspetta che partano le ultime modifiche, poi riprova"); back(); return; } }
  try { for (const r of await Promise.all((window.FILES?.[v] || []).map(f => fetch(f)))) if (!r.ok) throw 0; } catch (_){ toast("Nessuna connessione. Riprova quando torni online."); back(); return; }
  try { localStorage.setItem("phoenix.wealth.lang", v); } catch (_) {} await Promise.race([Copy.lang(v, navigator.serviceWorker?.controller ? window.FILES?.[v] : null), new Promise(r => setTimeout(r, 1500))]);
  if (!$("#lk")) try { sessionStorage.setItem("phoenix.open", Date.now()); } catch (_) {}      // already unlocked: Face ID isn't asked again for this one reload
  const u = new URL(location.href); u.searchParams.delete("lang"); history.replaceState(null, "", u); location.reload();
}
V26.lang = (id, v) => setLang(v);
/* the few texts that are in index.html itself */
function pageTexts(){
  $(".pxprof").insertAdjacentHTML("beforebegin", langMenu());
  if (LANG === "en") return;
  for (const [q, at, t] of [["#pxnav .pxbrand", "aria-label", "Phoenix, panoramica"], ["#bdBtn", "aria-label", "I tuoi budget e viaggi"], ["#gsUp", "", "Crea account"], ["#fab", "", "+ Transazione"], ["#pxNm", "", "Profilo"], ["#saveBtn", "", "Salvato"], ["#hdBtn", "aria-label", "Nascondi gli importi"], ["#app > .empty p", "", "Carico il tuo budget…"], [".thsw", "aria-label", "Tema"], ["#thLight", "", "Chiaro"], ["#thDark", "", "Scuro"], [".thbtn", "aria-label", "Passa da chiaro a scuro"], ["#qsBtn", "aria-label", "Cerca (⌘K)"], ["#qsBtn", "title", "Cerca · ⌘K o /"], [".pxprof", "aria-label", "Profilo e impostazioni"]]){
    const e = $(q); if (e) at ? e.setAttribute(at, t) : e.textContent = t; }
  document.title = "Phoenix"; const d = document.querySelector('meta[name="description"]'); if (d) d.content = "Un’app per il budget, per te e per chi vive con te. Vedi se è tutto a posto fino allo stipendio, pianifichi la paga e dividi i viaggi con gli amici. Gratis durante la beta.";
}
async function offerDownload(filename, data){
  if (window.claude && window.claude.use){
    try { const dl = await window.claude.use("downloads"); if (dl){ await dl.save({filename, data}); return; } }
    catch (e) { if (e && e.code && e.code !== "not_granted") { toast("Download annullato"); return; } }
  }
  try {
    const url = URL.createObjectURL(new Blob([data], {type: filename.endsWith(".csv") ? "text/csv" : "application/json"}));
    const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch(_) { toast("Qui i download non sono disponibili"); }
}
async function wipe(){
  if ($("#s-del").value.trim() !== say("ELIMINA")){ toast("Scrivi ELIMINA per confermare"); return; }
  dirty.clear(); closeSheet();
  if (S.mode === "cloud"){ try { await wipeAll(); } catch(_) { toast("Non è stato possibile eliminare alcuni dati. Riprova."); return; } }
  S.meta = null; S.assign = {}; S.tx = {}; S.moves = []; invalidate();
  S.view = "overview"; render(); toast("Il tuo budget è stato eliminato");
}
/* ---------------- import: CSV · TSV · TXT · Excel · OFX/QFX · QIF · JSON (YNAB-aware) ---------------- */
let IMP = null;
const IMP_FIELDS = [["date","Data"],["payee","Beneficiario / descrizione"],["amount","Importo (con segno)"],["outflow","Uscita / addebito"],["inflow","Entrata / accredito"],["category","Categoria"],["group","Gruppo della categoria"],["memo","Nota / causale"],["account","Conto"],["cleared","Contabilizzato"]];
const IMP_SYN = {
  date: /^(date|data|fecha|datum|transaction date|booking date|posted|posting date|value date|data (operazione|contabile|valuta|registrazione|contabilizzazione)|data movimento|data d[aeo] (transa[çc][ãa]o|compra|lan[çc]amento|movimenta[çc][ãa]o|opera[çc][ãa]o)|data (transa[çc][ãa]o|lan[çc]amento))$/i,
  payee: /^(payee|description|descrizione|beneficiario|merchant|name|narrative|details|counterparty|descri[çc][ãa]o|hist[óo]rico|causale|descrizione operazione|transaction description|favorecido|estabelecimento|lan[çc]amento|t[íi]tulo|operazione|controparte|esercente|dettagli|beneficiario \/ descrizione|favorecido \/ descri[çc][ãa]o)$/i,
  amount: /^(amount|importo|valor|betrag|montant|sum|value|importo \(eur\)|amount \(eur\)|transaction amount|importo \(?€\)?|importo in euro|valor \(?r\$\)?|valor em r\$|quantia)$/i,
  outflow: /^(outflow|debit|d[ée]bitos?|uscita|sa[íi]das?|addebit[oi]|uscite|dare|withdrawal|money out|paid out|spent)$/i,
  inflow: /^(inflow|credit|cr[ée]ditos?|entrata|entradas?|accredit[oi]|entrate|avere|deposit|money in|paid in|received)$/i,
  category: /^(category|categoria|categorie|kategorie|category name)$/i,
  group: /^(category group|gruppo|grupo|gruppo della categoria|grupo da categoria|group|master category)$/i,
  memo: /^(memo|notes?|nota|reference|riferimento|observa[çc][ãa]o|comment)$/i,
  account: /^(account|conto|conta|konto|account name)$/i,
  cleared: /^(cleared|status|stato|contabilizzat[oa]|compensad[oa])$/i
};
function loadScript(src){ return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Non riesco a caricare il lettore di Excel. Salva il foglio come CSV e importa quello.")); document.head.appendChild(s); }); }

function openImport(accId){
  IMP = { accId: accId || null };
  openSheet(`<h2>Importa dati</h2>
    <p class="muted small" style="margin-top:-6px">CSV, TSV o TXT dalla banca, Excel (.xlsx, .xls, .ods), OFX/QFX, QIF, JSON; anche i file esportati da YNAB (registro e piano) e i backup di Phoenix.</p>
    <div class="drop" id="imp-drop"><p style="margin:0 0 12px;font-weight:600">Trascina qui un file</p>
      <label class="btn primary" style="cursor:pointer">Scegli un file<input type="file" id="imp-file" hidden accept=".csv,.tsv,.txt,.tab,.ofx,.qfx,.qif,.json,.xlsx,.xls,.xlsm,.ods,text/*"></label></div>
    <label class="f" style="margin-top:16px">Oppure incolla le righe<textarea id="imp-paste" placeholder="Data;Beneficiario;Importo&#10;08/11/2026;Esselunga;-45,20"></textarea></label>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" id="imp-go">Leggi il testo incollato</button></div>`, el => {
    const drop = el.querySelector("#imp-drop");
    el.querySelector("#imp-file").onchange = e => { const f = e.target.files[0]; if (f) readImportFile(f); };
    el.querySelector("#imp-go").onclick = () => { const t = el.querySelector("#imp-paste").value; if (!t.trim()){ toast("Prima incolla qualche riga"); return; } ingestText(t, "pasted.txt"); };
    ["dragenter","dragover"].forEach(k => drop.addEventListener(k, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave","drop"].forEach(k => drop.addEventListener(k, e => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", e => { const f = e.dataTransfer.files[0]; if (f) readImportFile(f); });
  });
}
async function readImportFile(f){
  const name = f.name || "file"; const ext = (name.split(".").pop() || "").toLowerCase();
  try {
    if (["xlsx","xls","xlsm","ods","numbers"].includes(ext)){
      if (ext === "numbers") throw new Error("I file di Numbers non si possono leggere direttamente. In Numbers esporta in CSV o Excel, poi importa quello.");
      if (!window.XLSX) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: false });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const table = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }).map(r => r.map(c => String(c ?? "").trim()));
      return ingestTable(table, name);
    }
    if (ext === "pdf") throw new Error("Qui gli estratti conto in PDF non si possono leggere. Quasi tutte le banche offrono anche un file CSV o Excel: importa quello.");
    const buf = await f.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(buf);
    ingestText(text, name);
  } catch (e){ toast(e.message || "Non riesco a leggere quel file."); }
}
function ingestText(text, name){
  text = text.replace(/^\uFEFF/, "");
  const t = text.trim();
  try {
    if (t[0] === "{" || t[0] === "["){
      const j = JSON.parse(t);
      if (j && j.meta && j.meta.settings && (j.tx || j.assign)) return openRestore(j);
      const arr = Array.isArray(j) ? j : (Array.isArray(j.transactions) ? j.transactions : null);
      if (arr && arr.length && typeof arr[0] === "object"){ const keys = [...new Set(arr.flatMap(o => Object.keys(o)))]; return ingestTable([keys, ...arr.map(o => keys.map(k => o[k] == null ? "" : String(o[k])))], name); }
      throw new Error("Questo JSON non sembra contenere transazioni o un backup di Phoenix.");
    }
    if (/<STMTTRN>/i.test(t)) return ingestTable(parseOFX(t), name);
    if (/^!Type:/im.test(t)) return ingestTable(parseQIF(t), name);
    return ingestTable(parseDelimited(t), name);
  } catch (e){ toast(e.message || "Non riesco a leggere quei dati."); }
}
function parseDelimited(text){
  const lines = text.split(/\r\n|\n|\r/).filter(l => l.trim()).slice(0, 40);
  const count = (l, d) => { let n = 0, q = false; for (const ch of l){ if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; };
  let best = null, bestScore = 0;
  for (const d of [",", ";", "\t", "|"]){
    const counts = lines.map(l => count(l, d)).filter(n => n > 0); if (!counts.length) continue;
    const mode = counts.sort((a,b) => counts.filter(x => x === b).length - counts.filter(x => x === a).length)[0];
    const score = counts.filter(n => n === mode).length * Math.min(mode, 8);
    if (score > bestScore){ bestScore = score; best = d; }
  }
  if (!best) return text.split(/\r\n|\n|\r/).filter(l => l.trim()).map(l => l.trim().split(/\s{2,}/));
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (q){ if (ch === '"'){ if (text[i+1] === '"'){ cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === best){ row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r"){ if (ch === "\r" && text[i+1] === "\n") i++; row.push(cell.trim()); if (row.some(c => c !== "")) rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell.trim()); if (row.some(c => c !== "")) rows.push(row);
  return rows;
}
function parseOFX(t){
  const out = [["Data","Beneficiario","Importo","Nota"]];
  const tag = (blk, k) => { const m = blk.match(new RegExp("<" + k + ">([^<\\r\\n]*)", "i")); return m ? m[1].trim() : ""; };
  for (const blk of t.split(/<STMTTRN>/i).slice(1)){
    const d = tag(blk, "DTPOSTED").slice(0, 8);
    out.push([d.length === 8 ? `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}` : d, tag(blk, "NAME") || tag(blk, "PAYEE") || tag(blk, "MEMO"), tag(blk, "TRNAMT"), tag(blk, "NAME") ? tag(blk, "MEMO") : ""]);
  }
  if (out.length === 1) throw new Error("In questo file OFX non ci sono transazioni.");
  return out;
}
function parseQIF(t){
  const out = [["Data","Beneficiario","Importo","Nota","Categoria"]]; let cur = {};
  for (const raw of t.split(/\r\n|\n|\r/)){
    const l = raw.trim(); if (!l) continue; const k = l[0], v = l.slice(1).trim();
    if (k === "^"){ if (cur.D || cur.T) out.push([cur.D || "", cur.P || "", cur.T || cur.U || "", cur.M || "", cur.L || ""]); cur = {}; }
    else if ("DTUPML".includes(k)) cur[k] = v.replace(/'/g, "/");
  }
  if (out.length === 1) throw new Error("In questo file QIF non ci sono transazioni.");
  return out;
}
function ingestTable(table, name){
  table = table.filter(r => r && r.some(c => String(c).trim() !== ""));
  if (table.length < 2) { toast("In quel file non c’è niente da importare."); return; }
  const width = Math.max(...table.slice(0, 30).map(r => r.length));
  let h = 0;
  for (let i = 0; i < Math.min(15, table.length - 1); i++){
    const r = table[i], filled = r.filter(c => c !== "").length, texty = r.filter(c => c && !/^[-+()€$£\d.,\s/:]+$/.test(c)).length;
    if (filled >= Math.min(2, width) && texty >= Math.max(1, filled - 1) && (table[i+1] || []).filter(c => c !== "").length >= filled - 1){ h = i; break; }
  }
  const header = table[h].map((c, i) => c || `Colonna ${i+1}`);
  const rows = table.slice(h + 1).map(r => header.map((_, i) => r[i] ?? ""));
  const map = {};
  for (const [k] of IMP_FIELDS){ const i = header.findIndex(x => IMP_SYN[k].test(String(x).trim())); if (i > -1 && !Object.values(map).includes(i)) map[k] = i; }
  const ynabCombo = header.findIndex(x => /^category group\/category$/i.test(x));
  if (ynabCombo > -1 && map.category == null) map.category = ynabCombo;
  if (map.date == null){ const i = header.findIndex((_, i) => rows.slice(0, 10).filter(r => parseDate(r[i], "auto-dmy")).length >= Math.min(3, rows.length)); if (i > -1) map.date = i; }
  if (map.amount == null && map.outflow == null && map.inflow == null){ const i = header.findIndex((_, i) => i !== map.date && rows.slice(0, 10).filter(r => /\d/.test(r[i]) && /^[-+(]?[€$£]?\s?[\d.,]+\)?-?$/.test(String(r[i]).trim())).length >= Math.min(3, rows.length)); if (i > -1) map.amount = i; }
  if (map.payee == null){ const i = header.findIndex((_, i) => !Object.values(map).includes(i) && rows.slice(0, 10).filter(r => /[a-z]{3}/i.test(r[i])).length >= Math.min(3, rows.length)); if (i > -1) map.payee = i; }
  const isPlan = header.some(x => /^month$/i.test(x)) && header.some(x => /^assigned$|^budgeted$/i.test(x));
  const dfmt = detectDateFmt(rows.map(r => r[map.date]).filter(Boolean));
  const acctNames = map.account != null ? [...new Set(rows.map(r => r[map.account]).filter(Boolean))] : [];
  Object.assign(IMP, { name, header, rows, map, mode: isPlan ? "plan" : "tx", dfmt, sign: "negOut", createCats: true, skipDup: true,
    target: IMP.accId || (accts().find(a => !a.closed) || {}).id || "__new", newName: "Conto importato", newType: "checking",
    acctMap: Object.fromEntries(acctNames.map(n => { const a = accts().find(x => x.name.toLowerCase() === n.toLowerCase()); return [n, a ? a.id : "new:" + (/card|carta|cart[ãa]o|amex|visa|mastercard|credit/i.test(n) ? "credit" : "checking")]; })) });
  if (isPlan){ IMP.planMonth = header.findIndex(x => /^month$/i.test(x)); IMP.planAssigned = header.findIndex(x => /^assigned$|^budgeted$/i.test(x)); }
  renderImport();
}
function detectDateFmt(vals){
  let dmy = false, mdy = false;
  for (const v of vals.slice(0, 400)){ const m = String(v).match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); if (!m) continue; if (+m[1] > 12) dmy = true; if (+m[2] > 12) mdy = true; }
  if (dmy && !mdy) return "dmy"; if (mdy && !dmy) return "mdy";
  return /^en-US/i.test(locale()) ? "mdy" : "dmy";
}
function parseDate(s, fmt){
  s = String(s || "").trim(); if (!s) return null;
  let y, m, d, r;
  if ((r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{4})(\d{2})(\d{2})$/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))){ y = +r[3]; if (y < 100) y += 2000; if (fmt === "mdy") [m, d] = [+r[1], +r[2]]; else [d, m] = [+r[1], +r[2]]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)){ const dt = new Date(Math.round((+s - 25569) * 86400000)); [y, m, d] = [dt.getUTCFullYear(), dt.getUTCMonth()+1, dt.getUTCDate()]; }
  else { const t = Date.parse(s); if (isNaN(t)) return null; const dt = new Date(t); [y, m, d] = [dt.getFullYear(), dt.getMonth()+1, dt.getDate()]; }
  if (!(y > 1970 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function parseMonth(s){
  const iso = parseDate(s, "dmy"); if (iso) return mk(iso);
  let r = String(s).trim().match(/^(\d{1,2})[-/.](\d{4})$/); if (r) return `${r[2]}-${pad(+r[1])}`;
  const t = Date.parse("1 " + String(s).replace(/[-']/g, " ")); if (!isNaN(t)){ const dt = new Date(t); return `${dt.getFullYear()}-${pad(dt.getMonth()+1)}`; }
  return null;
}
function impAmount(s){
  s = String(s ?? "").trim(); if (!s) return 0;
  let neg = /^\(.*\)$/.test(s) || /-\s*$/.test(s) || /\bDR\b|\bD$/i.test(s);
  const v = parseAmount(s.replace(/[()]/g, "").replace(/-\s*$/, "").replace(/\b(CR|DR|C|D)$/i, ""));
  return neg ? -Math.abs(v) : v;
}
const normName = s => String(s || "").replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "").trim().toLowerCase();
function resolveCatName(raw, grp){
  let name = String(raw || "").trim(), group = String(grp || "").trim();
  if (!name) return null;
  if (!group && name.includes(": ")){ const i = name.indexOf(": "); group = name.slice(0, i); name = name.slice(i + 2); }
  if (/^(inflow|ready to assign|to be budgeted|income|entrate|renda$|da pianificare|a planejar)/i.test(name) || /^inflow/i.test(group)) return { rta: true };
  if (/credit card payments/i.test(group)) return null;
  return { name, group };
}
function findCat(name){ const n = normName(name); return cats().find(c => normName(c.name) === n); }
function computeImport(){
  const I = IMP, M = I.map, out = [], bad = []; let dups = 0;
  const existing = new Map();
  const key = (a, d, amt, p) => `${a}|${d}|${amt}|${normName(p).slice(0, 24)}`;
  for (const t of allTx()){ const k1 = key(t.account, t.date, t.amount, t.xfer ? "" : t.payee); existing.set(k1, (existing.get(k1) || 0) + 1); if (t.xfer){ const k2 = key(t.xfer, t.date, -t.amount, ""); existing.set(k2, (existing.get(k2) || 0) + 1); } }
  for (const r of I.rows){
    const date = parseDate(r[M.date], I.dfmt);
    let amount;
    if (M.outflow != null || M.inflow != null) amount = Math.abs(impAmount(M.inflow != null ? r[M.inflow] : 0)) - Math.abs(impAmount(M.outflow != null ? r[M.outflow] : 0));
    else amount = impAmount(r[M.amount]) * (I.sign === "posOut" ? -1 : 1);
    if (!date || !amount){ bad.push(r); continue; }
    const accName = M.account != null ? r[M.account] : null;
    const payee = M.payee != null ? r[M.payee] : "";
    const xm = payee.match(/^(?:transfer|giroconto|transfer[êe]ncia)\s*:\s*(.+)$/i);
    out.push({ date, amount, payee, memo: M.memo != null ? r[M.memo] : "", accName, xferName: xm ? xm[1].trim() : null,
      cat: M.category != null ? resolveCatName(r[M.category], M.group != null ? r[M.group] : "") : null,
      cleared: M.cleared != null ? /^(c|r|cleared|reconciled|yes|s[iìí]|sim|true|1)$/i.test(String(r[M.cleared]).trim()) : true });
  }
  return { out, bad, existing, key, dups };
}
function impAccountFor(it){
  if (IMP.map.account != null){ const v = IMP.acctMap[it.accName]; return v; }
  return IMP.target;
}
function renderImport(){
  const I = IMP, opts = sel => `<option value="">— nessuna —</option>` + I.header.map((h, i) => `<option value="${i}" ${sel === i ? "selected" : ""}>${esc(h)}</option>`).join("");
  let body = "";
  if (I.mode === "plan"){
    const months = [...new Set(I.rows.map(r => parseMonth(r[I.planMonth])).filter(Boolean))].sort();
    body = `<div class="banner gold">Sembra l’esportazione del piano di un budget (importi assegnati per mese). ${months.length ? `Va da ${esc(monthLabel(months[0]))} a ${esc(monthLabel(months[months.length-1]))}.` : ""}</div>
      <div class="f2"><label class="f">Colonna del mese<select data-imp="planMonth">${opts(I.planMonth)}</select></label><label class="f">Colonna degli importi assegnati<select data-imp="planAssigned">${opts(I.planAssigned)}</select></label>
      <label class="f">Colonna della categoria<select data-imp="map.category">${opts(I.map.category)}</select></label><label class="f">Colonna del gruppo<select data-imp="map.group">${opts(I.map.group)}</select></label></div>
      <p class="muted small">Le categorie che non esistono ancora vengono create nel loro gruppo. Quello che era da parte in quei mesi viene sostituito.</p>
      <div class="actions"><button class="btn ghost" id="imp-astx">Trattale invece come transazioni</button><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" id="imp-apply">Importa il piano</button></div>`;
  } else {
    const C = computeImport(), M = I.map;
    let dup = 0, ready = [];
    const seen = new Map(C.existing);
    for (const it of C.out){ const a = impAccountFor(it), k = C.key(a, it.date, it.amount, it.xferName ? "" : it.payee); if (I.skipDup && seen.get(k) > 0){ seen.set(k, seen.get(k) - 1); dup++; continue; } ready.push(it); }
    // Bank statements vs what you typed by hand: same account and amount within 3 days is the same
    // payment. Skip it, and give your entry the bank's payee if it had none.
    I.fill = []; let matched = 0;
    if (I.skipDup){
      const used = new Set();
      ready = ready.filter(it => {
        if (it.xferName) return true;
        const a = impAccountFor(it); if (!a || a.startsWith?.("new:")) return true;
        const hit = allTx().find(t => !used.has(t.id) && t.account === a && !t.xfer && t.amount === it.amount && Math.abs(daysBetween(t.date, it.date)) <= 3);
        if (!hit) return true;
        used.add(hit.id); matched++; if (!hit.payee && it.payee) I.fill.push({ id: hit.id, payee: it.payee }); return false;
      });
    }
    dup += matched;
    // Categories you didn't give: use the one you usually pick for that payee.
    for (const it of ready) if (!it.cat && !it.xferName && it.amount < 0){ const c = learnedCat(it.payee); if (c && c !== "rta" && cat(c)) it.learned = c; }
    I.ready = ready;
    const acctOpts = sel => accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${sel === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("") + Object.entries(ATYPES).map(([k, l]) => `<option value="new:${k}" ${sel === "new:" + k ? "selected" : ""}>Nuovo conto · ${esc(l)}</option>`).join("");
    const accBlock = M.account != null
      ? `<h3>Conti nel file</h3>${Object.keys(I.acctMap).map(n => `<label class="f">${esc(n)}<select data-impacct="${esc(n)}">${acctOpts(I.acctMap[n])}</select></label>`).join("")}`
      : `<div class="f2"><label class="f">Importa in<select data-imp="target">${accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${I.target === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}<option value="__new" ${I.target === "__new" ? "selected" : ""}>Un nuovo conto…</option></select></label>
         ${I.target === "__new" ? `<label class="f">Nome del nuovo conto<input data-imp="newName" value="${esc(I.newName)}"></label><label class="f">Tipo<select data-imp="newType">${Object.entries(ATYPES).map(([k,l]) => `<option value="${k}" ${I.newType===k?"selected":""}>${l}</option>`).join("")}</select></label>` : ""}</div>`;
    const preview = ready.slice(0, 8).map(it => `<tr><td>${esc(dateLabel(it.date))}</td>${M.account != null ? `<td>${esc(it.accName || "")}</td>` : ""}<td>${esc(it.xferName ? "Giroconto: " + it.xferName : it.payee)}</td><td>${it.xferName ? "<span class=\"muted\">Giroconto</span>" : it.cat ? (it.cat.rta ? "Entrate" : esc(it.cat.name)) : (it.amount > 0 ? "Da pianificare" : "<span class=\"muted\">senza categoria</span>")}</td><td class="n ${it.amount > 0 ? "amt-pos" : ""}">${money(it.amount)}</td></tr>`).join("");
    body = `<div class="f2">
      ${IMP_FIELDS.map(([k, l]) => `<label class="f">${l}<select data-imp="map.${k}">${opts(M[k])}</select></label>`).join("")}
      <label class="f">Formato della data<select data-imp="dfmt"><option value="dmy" ${I.dfmt==="dmy"?"selected":""}>Giorno / mese / anno</option><option value="mdy" ${I.dfmt==="mdy"?"selected":""}>Mese / giorno / anno</option></select></label>
      ${M.amount != null && M.outflow == null && M.inflow == null ? `<label class="f">Segno degli importi<select data-imp="sign"><option value="negOut" ${I.sign==="negOut"?"selected":""}>I numeri negativi sono uscite</option><option value="posOut" ${I.sign==="posOut"?"selected":""}>I numeri positivi sono uscite</option></select></label>` : ""}
    </div>
    ${accBlock}
    <label class="row small" style="margin:4px 0 6px;font-weight:600"><input type="checkbox" data-imp="createCats" ${I.createCats ? "checked" : ""}> Crea le categorie che non esistono ancora</label>
    <label class="row small" style="margin:0 0 12px;font-weight:600"><input type="checkbox" data-imp="skipDup" ${I.skipDup ? "checked" : ""}> Salta le transazioni già presenti in Phoenix</label>
    <div class="panel" style="padding:12px 14px"><div class="row between" style="margin-bottom:8px;flex-wrap:wrap"><b>${ready.length === 1 ? `${ready.length} transazione pronta` : `${ready.length} transazioni pronte`}</b><span class="muted small">${dup ? `${dup} già nel tuo piano (stesso importo e data) · ` : ""}${I.ready.filter(x => x.learned).length ? `${I.ready.filter(x => x.learned).length} con categoria presa dal tuo storico · ` : ""}${C.bad.length ? `${C.bad.length} righe saltate, senza data o importo` : "tutte le righe lette"}</span></div>
      <div class="scroll-x"><table class="ptable"><thead><tr><th>Data</th>${M.account != null ? "<th>Conto</th>" : ""}<th>Beneficiario</th><th>Categoria</th><th style="text-align:right">Importo</th></tr></thead><tbody>${preview || `<tr><td colspan="5" class="muted">Ancora niente da importare: controlla le colonne della data e dell’importo.</td></tr>`}</tbody></table></div></div>
    <p class="muted small">Se questo file contiene tutto lo storico di un conto, le prime righe includono già il saldo di apertura: dopo l’importazione controlla il saldo iniziale di quel conto.</p>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" id="imp-apply" ${ready.length ? "" : "disabled"}>Importa ${ready.length}</button></div>`;
  }
  openSheet(`<h2>Importa da ${esc(I.name)}</h2><p class="muted small" style="margin-top:-6px">${I.rows.length} righe, ${I.header.length} colonne. Controlla come sono state abbinate le colonne.</p>${body}`, el => {
    el.addEventListener("change", e => {
      const t = e.target, k = t.dataset.imp, ka = t.dataset.impacct;
      if (ka != null){ IMP.acctMap[ka] = t.value; return renderImport(); }
      if (!k) return;
      const v = t.type === "checkbox" ? t.checked : t.value;
      if (k.startsWith("map.")){ const f = k.slice(4); if (v === "") delete IMP.map[f]; else IMP.map[f] = +v; }
      else if (k === "planMonth" || k === "planAssigned") IMP[k] = v === "" ? -1 : +v;
      else IMP[k] = v;
      renderImport();
    });
    const ap = el.querySelector("#imp-apply"); if (ap) ap.onclick = () => IMP.mode === "plan" ? applyPlan() : applyImport();
    const tx = el.querySelector("#imp-astx"); if (tx) tx.onclick = () => { IMP.mode = "tx"; renderImport(); };
  }, { wide: true });
}
function createAccount(name, type){
  const onBudget = ["checking","savings","cash","credit"].includes(type);
  const a = { id: newId(), name, type, onBudget };
  S.meta.accounts.push(a);
  if (type === "credit"){
    let g = groups().find(x => x.sys === "cc");
    if (!g){ g = { id: newId(), name: "Pagamenti carte di credito", sys: "cc" }; S.meta.groups.unshift(g); }
    S.meta.cats.push({ id: newId(), group: g.id, name, ccAccount: a.id });
  }
  return a;
}
function ensureCat(name, groupName){
  const c = findCat(name); if (c) return c;
  if (!IMP.createCats) return null;
  const gname = groupName && !/credit card payments/i.test(groupName) ? groupName : "Importati";
  let g = groups().find(x => !x.sys && normName(x.name) === normName(gname));
  if (!g){ g = { id: newId(), name: gname }; S.meta.groups.push(g); }
  const nc = { id: newId(), group: g.id, name, emoji: guessEmoji(name) };
  S.meta.cats.push(nc); return nc;
}
function applyImport(){
  const I = IMP, made = {}, touched = new Set();
  const resolveAcc = v => {
    if (!v || v === "__new"){ if (!made.__single) made.__single = createAccount(I.newName.trim() || "Conto importato", I.newType); return made.__single.id; }
    if (v.startsWith("new:")) return null;
    return v;
  };
  if (I.map.account != null) for (const n in I.acctMap) if (I.acctMap[n].startsWith("new:")) made[n] = createAccount(n, I.acctMap[n].slice(4));
  const accIdFor = it => I.map.account != null ? (made[it.accName] ? made[it.accName].id : I.acctMap[it.accName]) : resolveAcc(I.target);
  const accByName = n => { const k = normName(n); return (made[Object.keys(made).find(x => normName(x) === k)] || accts().find(a => normName(a.name) === k) || {}).id; };
  const pending = new Map(); let n = 0;
  for (const it of I.ready){
    const accId = accIdFor(it); if (!accId) continue;
    const a = acct(accId);
    const t = { id: newId(), ts: Date.now() + n, date: it.date, account: accId, amount: it.amount, memo: it.memo || "", cleared: it.cleared, imported: true };
    if (it.xferName){
      const other = accByName(it.xferName);
      if (other && other !== accId){
        const pk = [it.date, Math.abs(it.amount), [accId, other].sort().join("|")].join("#");
        if (pending.get(pk)){ pending.set(pk, pending.get(pk) - 1); continue; }   // the other side of a transfer already imported
        pending.set(pk, (pending.get(pk) || 0) + 1);
        t.xfer = other;
        if (it.cat && !it.cat.rta && a && acct(other) && a.onBudget !== acct(other).onBudget){ const c = ensureCat(it.cat.name, it.cat.group); if (c) t.cat = c.id; }
      } else t.payee = it.payee;
    } else t.payee = it.payee;
    if (!t.xfer && a && a.onBudget){
      if (it.cat && it.cat.rta) t.cat = "rta";
      else if (it.cat){ const c = ensureCat(it.cat.name, it.cat.group); t.cat = c ? c.id : (it.amount > 0 ? "rta" : null); }
      else t.cat = it.amount > 0 ? "rta" : (it.learned || null);
    }
    const m = mk(t.date); (S.tx[m] = S.tx[m] || []).push(t); touched.add("tx-" + m); n++;
  }
  let filled = 0;
  for (const f of I.fill || []){ const x = findTx(f.id); if (x && !x.t.payee){ x.t.payee = f.payee; touched.add("tx-" + x.m); filled++; } }
  save("meta", ...touched); invalidate(); closeSheet(); render();
  toast(`${n === 1 ? `Importata ${n} transazione` : `Importate ${n} transazioni`}${filled ? ` · ${filled === 1 ? `${filled} beneficiario completato` : `${filled} beneficiari completati`}` : ""}`);
}
function applyPlan(){
  const I = IMP; let n = 0;
  for (const r of I.rows){
    const m = parseMonth(r[I.planMonth]); if (!m) continue;
    const cr = resolveCatName(r[I.map.category], I.map.group != null ? r[I.map.group] : ""); if (!cr || cr.rta) continue;
    const c = findCat(cr.name) || ensureCat(cr.name, cr.group); if (!c) continue;
    const v = impAmount(r[I.planAssigned]);
    const mm = S.assign[m] = S.assign[m] || {}; if (v) mm[c.id] = v; else delete mm[c.id]; n++;
  }
  for (const m in S.assign) if (!Object.keys(S.assign[m]).length) delete S.assign[m];
  save("meta", "assign"); invalidate(); closeSheet(); render(); toast(`Importati ${n} importi mensili`);
}
function openRestore(j){
  const nTx = Object.values(j.tx || {}).reduce((s, l) => s + (l || []).length, 0);
  openSheet(`<h2>Ripristina un backup</h2><p>Questo backup di Phoenix contiene ${j.meta.accounts?.length || 0} conti, ${j.meta.cats?.length || 0} categorie e ${nTx} transazioni.</p>
    <div class="banner">Il ripristino sostituisce tutto quello che c’è ora nel tuo budget.</div>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" id="rs-ok">Sostituisci il mio budget</button></div>`, el => {
    el.querySelector("#rs-ok").onclick = () => {
      const old = Object.keys(S.tx).map(m => "tx-" + m);
      S.meta = j.meta; S.assign = j.assign || {}; S.tx = j.tx || {};
      save("meta", "assign", ...old, ...Object.keys(S.tx).map(m => "tx-" + m)); invalidate(); closeSheet(); render(); toast("Backup ripristinato");
    };
  });
}

/* ---------------- money moves log (View moves) ---------------- */
function logMove(entries){
  const L = S.moves = S.moves || [];
  const ts = Date.now();
  entries.forEach(e => L.push({ ts, ...e }));
  if (L.length > 600) L.splice(0, L.length - 600);
  save("moves");
}
/* What was typed in an amount that's already set aside: 200 replaces it, +50 and −20 change it, 200+50 is worked out.
   An amount below zero is edited as it stands, so there −25 replaces −20 (always: a sign is a change, as on the number pad). */
function typedSum(text, cur, always){
  const s = String(text ?? "").replace(/[−–]/g, "-").replace(/[^\d.,+\-=]/g, ""), abs = s[0] === "=", parts = s.replace("=", "").match(/[+-]?[^+-]+/g) || [];
  const v = parts.reduce((a, p) => a + (p[0] === "-" ? -1 : 1) * parseAmount(p.replace(/^[+-]/, "")), 0), rel = !abs && (s[0] === "+" || s[0] === "-" && (always || cur > 0));
  return { v: rel ? cur + v : v, sum: rel || parts.length > 1 };
}
/* setAssigned with a reason, so every change to an assigned amount is traceable */
function setAssigned(m, cid, cents, why, other){
  const mm = S.assign[m] = S.assign[m] || {};
  const before = mm[cid] || 0;
  if (cents) mm[cid] = cents; else delete mm[cid];
  if (!Object.keys(mm).length) delete S.assign[m];
  if (cents !== before) logMove([{ m, c: cid, d: cents - before, why: why || "typed", o: other || null }]);
  save("assign"); invalidate();
}
/* major changes: write now and confirm */
async function commit(msg){
  if (S.mode !== "cloud"){ if (msg) toast(msg); return; }
  if (!S.off){ clearTimeout(flushTimer); await flush(); renderSaveState(); }
  if (!dirty.size && !inflight.size) toast(msg ? msg + " · salvato" : "Salvato");
  else if (S.off){ toast(msg ? msg + " · in attesa di connessione" : "Ancora nessuna connessione. Le modifiche partono da sole."); Copy.reach(); }
}
function renderSaveState(){
  Copy.paint(); const b = $("#saveBtn"); if (!b) return;
  const pending = dirty.size + inflight.size;
  b.hidden = !(S.meta && (S.mode === "cloud" || S.mode === "local")) || S.mode === "auth";
  const pr = document.querySelector(".pxprof"); if (pr) pr.hidden = S.mode === "auth";
  if (S.mode === "local"){ b.className = "savebtn off"; b.innerHTML = "Demo"; b.title = "Modalità demo: non viene salvato niente"; return; }
  if (S.off && pending){ b.className = "savebtn"; b.innerHTML = "In attesa"; b.title = "Resta su questo dispositivo e parte appena torni online"; return; }
  if (inflight.size){ b.className = "savebtn busy"; b.innerHTML = "Salvo…"; return; }
  if (pending){ b.className = "savebtn due"; b.innerHTML = "Salva"; b.title = "Salva ora le modifiche"; return; }
  b.className = "savebtn ok"; b.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M3.5 8.5l3 3 6-7"/></svg>Salvato`; b.title = "Tutto è salvato";
}

/* ---------------- targets ---------------- */
const TTYPES = {
  setaside: ["Metti da parte ogni mese", "Metti da parte questa cifra ogni mese, qualunque cosa resti."],
  monthly:  ["Riporta a questa cifra ogni mese", "Ogni mese la categoria torna a questa cifra."],
  balance:  ["Raggiungi un saldo", "Arriva a un totale e tienilo lì."],
  bydate:   ["Raggiungi un saldo entro una data", "Dividi la cifra nei mesi che mancano alla data."],
  share:    ["Una parte di quello che entra", "Ogni volta che arrivano soldi, questa parte si mette da parte per prima. Utile per le tasse."]
};
/* money that came in that month, without starting balances */
const incomeOf = m => Math.max(0, engine().byMonth[m]?.incomeReal || 0);
function needFor(c, r, m){
  const t = c.target; if (t?.type === "share"){ r.base = incomeOf(m || S.month); return Math.max(0, Math.round(r.base * t.pct / 100) - r.assigned); }
  if (!t || !t.amount) return 0;
  const carry = Math.max(0, r.carryIn);
  if (t.type === "setaside") return Math.max(0, t.amount - r.assigned);
  if (t.type === "monthly")  return Math.max(0, t.amount - r.assigned - carry);
  if (t.type === "balance")  return Math.max(0, t.amount - r.available);
  if (t.type === "bydate"){
    const mm = m || S.month, due = t.due || mm;
    const left = due >= mm ? monthsBetween(mm, due).length : 1;
    const remaining = Math.max(0, t.amount - carry);
    const perMonth = Math.ceil(remaining / left);
    return Math.max(0, Math.min(perMonth, t.amount - carry) - r.assigned);
  }
  return 0;
}
function targetLine(c, r){
  if (c.owed) return { text: r.available < 0 ? `${money(-r.available)} tornano quando gli amici pagano` : r.available > 0 ? `${money(r.available)} da parte per pagare gli amici` : "Nessuno deve niente a nessuno", cls: "zero", pct: null };
  const t = c.target;
  if (c.ccAccount){
    const owed = -(engine().bal[c.ccAccount] || 0);
    if (r.available < 0) return {text:`${money(-r.available)} oltre il budget`, cls:"neg", pct:0};
    return {text: owed > 0 ? `Da pagare ${money(owed)}` : "Carta saldata", cls: owed > r.available && owed > 0 ? "warn" : "pos", pct: owed > 0 ? Math.min(1, Math.max(0, r.available) / owed) : 1};
  }
  const spentTxt = r.activity < 0 ? ` · spesi ${money(-r.activity)}` : "";
  if (r.available < 0){ const had = r.assigned + Math.max(0, r.carryIn); return {text: had > 0 ? `Oltre di ${money(-r.available)} · spesi ${money(-r.activity)} su ${money(had)}` : `${money(-r.available)} oltre il budget`, cls:"neg", pct:1, over:true}; }
  if (!t && c.year) return { text: r.available >= c.year ? `${money(c.year)} per l’anno ci sono già${spentTxt}` : `${money(c.year)} l’anno, dalle mensilità extra${spentTxt}`, cls: r.available >= c.year ? "pos" : "zero", pct: Math.min(1, Math.max(0, r.available) / c.year) };
  if (t?.type === "share") return !r.base ? { text: `${t.pct}% di quello che entra${spentTxt}`, cls: "zero", pct: null } : r.need > 0 ? { text: `Mancano ${money(r.need)} · ${t.pct}% di ${money(r.base)}${spentTxt}`, cls: "warn", pct: Math.min(1, r.assigned / (r.assigned + r.need)) } : { text: `Coperta · ${t.pct}% di ${money(r.base)}${spentTxt}`, cls: "pos", pct: 1 };
  if (!t || !t.amount){
    if (r.activity < 0 && r.available === 0) return {text:"Speso tutto", cls:"zero", pct:1};
    return {text: r.activity < 0 ? `Spesi ${money(-r.activity)}` : "", cls:"zero", pct: null};
  }
  if (t.type === "setaside" || t.type === "monthly"){
    const got = r.assigned + (t.type === "monthly" ? Math.max(0, r.carryIn) : 0), pct = Math.min(1, got / t.amount);
    return r.need > 0 ? {text:`Servono altri ${money(r.need)}${spentTxt}`, cls:"warn", pct} : {text:`Coperta · ${money(t.amount)}${spentTxt}`, cls:"pos", pct:1};
  }
  if (t.type === "bydate"){
    const pct = Math.min(1, Math.max(0, r.available) / t.amount);
    if (r.available >= t.amount) return {text:`Raggiunto · ${money(t.amount)}`, cls:"pos", pct:1};
    return r.need > 0 ? {text:`Servono ${money(r.need)} questo mese · ${money(t.amount)} entro ${monthLabel(t.due, true)} ${t.due.slice(0,4)}${etaText(c)}`, cls:"warn", pct} : {text:`In linea · ${money(t.amount)} entro ${monthLabel(t.due, true)} ${t.due.slice(0,4)}${etaText(c)}`, cls:"pos", pct};
  }
  const pct = Math.min(1, Math.max(0, r.available) / t.amount);
  return r.need > 0 ? {text:`Mancano ${money(r.need)} su ${money(t.amount)}${etaText(c)}`, cls:"warn", pct} : {text:`Raggiunto · ${money(t.amount)}`, cls:"pos", pct:1};
}
/* The bar on a budget line. Green is money still there to spend: full when nothing is spent, empty when it's all gone. Money saved up for a goal is
   another colour, because that one should grow. */
const BV = () => window.PX_TRY && PX_TRY.bar !== undefined ? PX_TRY.bar : 1;
function leftBar(c, r, tl){
  if (c.owed) return null; if (c.ccAccount) return r.available < 0 ? null : { ...tl, col: tl.cls === "warn" ? "var(--amber)" : "var(--accent)" };   // money waiting to pay the card isn't there to spend
  const t = c.target, spent = Math.max(0, -r.activity), had = r.available + spent, more = `Mancano ${moneyR(r.need)}`;
  if (r.available < 0) return { text: `${money(-r.available)} in più`, cls: "neg", pct: 1, col: "var(--red)" };
  if ((t && t.type === "share") || (!t && c.year)) return { pct: tl.pct, cls: tl.cls === "warn" ? "warn" : "pos", text: tl.text, col: "var(--accent)" };   // tax, or a yearly cost: these lines say where the money comes from
  const goal = t && (t.type === "balance" || t.type === "bydate") ? t.amount : 0;
  if (goal) return { pct: tl.pct, cls: t.type === "bydate" && r.need > 0 ? "warn" : "pos", text: r.available >= goal ? `${moneyR(goal)} raggiunti` : t.type === "bydate" && r.need > 0 ? more : `Messi ${moneyR(r.available)} di ${moneyR(goal)}`, col: "var(--accent)" };
  if (had <= 0) return r.need > 0 ? { text: more, cls: "warn", pct: 0, col: "var(--green)" } : { text: "", cls: "zero", pct: null, col: "" };
  return { pct: Math.max(0, Math.min(1, r.available / had)), col: "var(--green)", cls: r.need > 0 ? "warn" : "pos", text: r.need > 0 ? more : !spent ? "Ancora niente speso" : r.available === 0 ? `Spesi tutti i ${moneyR(spent)}` : `Spesi ${moneyR(spent)} di ${moneyR(had)}` };
}
function openTargetSheet(cid){
  const c = cat(cid); if (!c) return;
  const t = c.target || { type: "setaside", amount: 0 };
  const defDue = t.due || addMonths(curMonth(), 11);
  openSheet(`<h2 class="row" style="gap:12px">${emo(c)}<span>Quanto serve per ${esc(c.name)}</span></h2>
    <div class="tchoices">${Object.entries(TTYPES).map(([k, [l, d]]) => `<label class="tchoice"><input type="radio" name="tt" value="${k}" ${t.type === k || (!c.target && k === "setaside") ? "checked" : ""}><span><b>${l}</b><span class="muted small">${d}</span></span></label>`).join("")}</div>
    <div class="f2"><label class="f"><span id="t-amt-l">Importo</span><input id="t-amount" inputmode="decimal" value="${t.type === "share" ? t.pct : t.amount ? plain(t.amount) : ""}" placeholder="0,00"></label>
    <label class="f" id="t-due-w">Entro<input id="t-due" type="month" value="${defDue}" min="${curMonth()}"></label></div>
    <p class="muted small" id="t-hint"></p>
    <div class="actions">${c.target ? `<button class="btn danger" data-act="clearTarget" data-id="${c.id}" style="margin-right:auto">Togli importo</button>` : ""}<button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="saveTarget" data-id="${c.id}">Salva importo</button></div>`, el => {
    const upd = () => {
      const type = el.querySelector("input[name=tt]:checked").value, amt = Math.abs(parseAmount($("#t-amount").value));
      $("#t-due-w").style.visibility = type === "bydate" ? "visible" : "hidden"; $("#t-amt-l").textContent = type === "share" ? "Percentuale" : "Importo";
      let h = "";
      if (amt && type === "share"){ $("#t-hint").textContent = `Quando entrano ${money(100000)}, ${money(Math.round(100000 * pctOf($("#t-amount").value) / 100))} vanno da parte.`; return; }
      if (amt && type === "bydate"){ const due = $("#t-due").value || defDue; const n = due >= S.month ? monthsBetween(S.month, due).length : 1; h = `Circa ${money(Math.ceil(amt / n))} al mese per ${n} ${n === 1 ? `mese` : `mesi`}.`; }
      else if (amt && type === "setaside") h = `${money(amt)} da parte ogni mese, ${money(amt * 12)} all’anno.`;
      else if (amt && type === "monthly") h = `Ogni mese la categoria torna a ${money(amt)}.`;
      else if (amt) h = `Aggiungi quando puoi finché non arriva a ${money(amt)}.`;
      $("#t-hint").textContent = h;
    };
    el.addEventListener("input", upd); el.addEventListener("change", upd); upd();
  });
}
const pctOf = v => Math.min(100, Math.abs(parseAmount(String(v).replace("%", ""))) / 100);
function saveTarget(cid){
  const c = cat(cid), type = document.querySelector("input[name=tt]:checked").value, amt = Math.abs(parseAmount($("#t-amount").value));
  if (!amt){ toast("Inserisci l’importo che serve"); return; }
  c.target = type === "share" ? { type, pct: pctOf($("#t-amount").value) } : { type, amount: amt }; if (type === "bydate") c.target.due = $("#t-due").value || addMonths(curMonth(), 11);
  save("meta"); invalidate(); closeSheet(); render(); commit("Importo salvato");
}

/* ---------------- auto-assign: targets or past behaviour ---------------- */
const AUTO = {
  targets: ["Quello che serve ancora a ogni categoria", "Riempie ogni categoria a cui manca qualcosa, finché ci sono soldi da pianificare."],
  lastAssigned: ["Come il mese scorso", "Ripete quello che hai messo da parte in ogni categoria il mese scorso."],
  lastSpent: ["Speso il mese scorso", "Mette da parte quello che ogni categoria è costata il mese scorso."],
  avgSpent: ["Spesa media, ultimi 3 mesi", "Mette da parte la spesa media mensile di ogni categoria."],
  reset: ["Riparti da zero", "Azzera tutti gli importi messi da parte questo mese."]
};
function autoProposal(kind, m){
  const B = budgetFor(m), out = {};
  const prev = addMonths(m, -1), E = engine();
  const spentIn = (mm, cid) => Math.max(0, -((E.byMonth[mm] || {act:{}}).act[cid] || 0));
  let left = B.rta;
  for (const c of cats()){
    if (c.hidden) continue;
    const r = B.rows[c.id]; let v = null;
    if (kind === "targets"){ if (!r.need || left <= 0) continue; const give = Math.min(r.need, left); left -= give; v = r.assigned + give; }
    else if (kind === "lastAssigned"){ if (c.ccAccount) continue; v = (S.assign[prev] || {})[c.id] || 0; }
    else if (kind === "lastSpent"){ if (c.ccAccount) continue; v = spentIn(prev, c.id); }
    else if (kind === "avgSpent"){ if (c.ccAccount) continue; const ms = [1,2,3].map(k => addMonths(m, -k)); v = Math.round(ms.reduce((s, mm) => s + spentIn(mm, c.id), 0) / 3); }
    else if (kind === "reset"){ v = 0; }
    if (v !== null && v !== r.assigned) out[c.id] = { from: r.assigned, to: v };
  }
  return out;
}
function openAutoSheet(kind){
  const m = S.month; kind = kind || "targets";
  const P = autoProposal(kind, m), B = budgetFor(m);
  const delta = Object.values(P).reduce((s, x) => s + x.to - x.from, 0);
  const rows = Object.entries(P).slice(0, 60).map(([id, x]) => `<div class="li" style="padding:9px 14px">${emo(cat(id))}<span class="grow1 t">${esc(cat(id).name)}</span><span class="muted small">${money(x.from)} →</span><b>${money(x.to)}</b></div>`).join("");
  openSheet(`<h2>Compila il mese</h2><p class="muted small" style="margin-top:-6px">${esc(monthLabel(m))} · ${money(B.rta)} da pianificare</p>
    <div class="tchoices">${Object.entries(AUTO).map(([k, [l, d]]) => `<label class="tchoice"><input type="radio" name="auto" value="${k}" ${k === kind ? "checked" : ""} data-act="autoKind"><span><b>${l}</b><span class="muted small">${d}</span></span></label>`).join("")}</div>
    <div class="list" style="max-height:260px;overflow:auto;margin-top:6px">${rows || `<div class="li muted">Con questa scelta non cambia niente.</div>`}</div>
    <div class="row between" style="margin-top:12px;flex-wrap:wrap"><span class="small">${Object.keys(P).length} ${Object.keys(P).length === 1 ? `categoria` : `categorie`} · ${delta >= 0 ? `mette da parte` : `libera`} <b>${money(Math.abs(delta))}</b></span>
      ${B.rta - delta < 0 ? `<span class="chip neg">Restano ${money(B.rta - delta)} da pianificare</span>` : `<span class="chip pos">Restano ${money(B.rta - delta)} da pianificare</span>`}</div>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="applyAuto" data-v="${kind}" ${Object.keys(P).length ? "" : "disabled"}>Applica e salva</button></div>`);
}
function applyAuto(kind){
  const m = S.month, P = autoProposal(kind, m);
  for (const [id, x] of Object.entries(P)) setAssigned(m, id, x.to, "auto:" + kind);
  closeSheet(); render(); commit(kind === "reset" ? `Azzerato: ${monthLabel(m)}` : `Compilato: ${monthLabel(m)}`);
}

/* ---------------- move money / cover overspending ---------------- */
function moveBetween(m, src, dst, amt, why){
  const a = S.assign[m] || {};
  if (src !== "rta") setAssigned(m, src, (a[src] || 0) - amt, why || "move", dst);
  setAssigned(m, dst, ((S.assign[m] || {})[dst] || 0) + amt, why || "move", src);
}
/* Change what's set aside in a category. A number alone is the new total, + and − change what's there: the same rule as typing in the
   field on a computer (typedSum). The money comes from, or goes to, what's left to plan or another category. */
let AS = null;
const asTouch = () => matchMedia("(pointer:coarse)").matches;
const padKey = (d, k) => k === "⌫" ? d.slice(0, -1) : k === "," ? (d.includes(",") ? d : (d || "0") + ",") : d.includes(",") && d.split(",")[1].length >= 2 || d.replace(",", "").length >= 9 ? d : (d === "0" ? "" : d) + k;
const padCents = d => { const [i, f = ""] = d.split(","); return Number(i || 0) * 100 + Number((f + "00").slice(0, 2)); };
const PAD_IC = { "+": "M9 3.5v11M3.5 9h11", "-": "M3.5 9h11", "⌫": "M6.2 4h8.3v10H6.2L2 9zM8.4 7.2l3.6 3.6M12 7.2l-3.6 3.6" };
const padHtml = (act, signs) => { const key = k => `<button class="qa-key${signs && /[-+⌫,]/.test(k) ? " pm-k" : signs && k === "0" ? " pm-0" : ""}" data-act="${act}" data-v="${k}" aria-label="${k === "⌫" ? "Elimina" : k === "," ? "Virgola dei decimali" : k === "+" ? "Aggiungi" : k === "-" ? "Togli" : k}">${signs && PAD_IC[k] ? `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="${PAD_IC[k]}"/></svg>` : k}</button>`;
  return `<div class="qa-pad${signs ? " pm" : ""}">${(signs ? ["1","2","3","⌫","4","5","6","+","7","8","9","-","0",","] : ["1","2","3","4","5","6","7","8","9",",","0","⌫"]).map(key).join("")}</div>`; };
function openMoveSheet(cid){ const r = budgetFor(S.view === "budget" ? S.month : curMonth()).rows[cid]; V26.asOpen(cid, r.available > 0 ? "-" : "+"); }
V26.asOpen = (id, v) => {
  const c = cat(id); if (!c) return; if (!canEdit()){ toast("Puoi vedere questo piano ma non modificarlo"); return; }
  AS = { cid: id, m: S.view === "budget" ? S.month : curMonth(), d: v || "", other: "rta" };
  openSheet(`<div class="qa as"><div class="qa-top"><h2 class="row">${emo(c)}<span>${esc(c.name)}</span></h2><span class="muted small">${esc(monthLabel(AS.m))}</span></div>
    ${asTouch() ? `<div class="as-x" id="as-x"></div><div class="qa-amt" id="as-amt" aria-live="polite"></div>` : `<label class="as-f"><span id="as-x"></span><input class="qa-amt as-in" id="as-in" inputmode="text" autocomplete="off" value="${esc(AS.d === "-" ? "−" : AS.d)}" aria-label="Nuovo totale, oppure + e − per cambiarlo"></label>`}
    <div id="as-more"></div>${asTouch() ? padHtml("asKey", true) : ""}
    <button class="btn primary qa-save" id="as-go" data-act="asSave"></button></div>`, el => {
    const i = el.querySelector("#as-in"); if (i){ i.oninput = () => { AS.d = i.value; asPaint(); }; i.onkeydown = e => { if (e.key === "Enter"){ e.preventDefault(); V26.asSave(); } }; }
    el.addEventListener("change", e => { if (e.target.id === "as-o"){ AS.other = e.target.value; asPaint(); } });
    asPaint();
  });
};
/* on the pad: digits with a comma, cut at the signs */
const asParts = d => d.replace(/−/g, "-").match(/[+-]?[^+-]*/g).filter(Boolean);
function asSum(){
  const B = budgetFor(AS.m), r = B.rows[AS.cid], typed = /\d/.test(AS.d), d0 = asTouch() ? asParts(AS.d).map(p => (p.match(/^[+-]/) || [""])[0] + (padCents(p.replace(/^[+-]/, "")) / 100).toFixed(2)).join("") : AS.d;
  const x = typed ? typedSum(d0, r.assigned, true) : { v: r.assigned }, d = x.v - r.assigned, o = AS.other === "rta" ? B.rta : B.rows[AS.other].available;
  return { B, r, typed, d, o, v: x.v, dir: d ? Math.sign(d) : /^\s*[-−]/.test(AS.d) ? -1 : /^\s*\+/.test(AS.d) ? 1 : 0 };
}
function asPaint(){
  const { B, r, typed, d, o, v, dir } = asSum(), c = cat(AS.cid), box = $("#as-amt"), oc = AS.other === "rta" ? null : cat(AS.other), go = $("#as-go"), signed = /^\s*[+\-−]/.test(AS.d);
  if (box){ box.textContent = money(v); box.classList.toggle("as-0", !typed); box.classList.toggle("as-l", money(v).length > 11); }
  const sum = asTouch() && AS.d ? (signed ? money(r.assigned) : "") + asParts(AS.d).map((p, i) => { const g = (p.match(/^[+-]/) || [""])[0], n = p.replace(/^[+-]/, ""); return (g ? ` ${g === "-" ? "−" : "+"} ` : "") + (n ? money(padCents(n)) : ""); }).join("") : "";
  $("#as-x").textContent = box ? (AS.d ? signed || asParts(AS.d).length > 1 ? sum : "Nuovo totale" : "Da parte ora") : `${money(r.assigned)} da parte ora`;
  const row = (l, a, b) => `<div class="as-r"><span>${l}</span><span>${a === b ? "" : `<s>${money(a)}</s> → `}<b${b < 0 ? ` class="down"` : ""}>${money(b)}</b></span></div>`;
  const quick = [r.available < 0 ? ["+", -r.available, "oltre il budget"] : r.need > 0 ? ["+", r.need, "quanto manca"] : 0, r.available > 0 ? ["-", r.available, "tutto quello che resta"] : 0].filter(Boolean);
  const list = cats().filter(x => x.id !== AS.cid && !x.hidden && (dir < 0 || B.rows[x.id].available > 0 || x.id === AS.other));
  const warn = d > 0 && o - d < 0 ? (oc ? `È più di quanto resta in ${esc(oc.name)}.` : `Hai ${money(Math.max(0, o))} da pianificare. Puoi prenderli da un’altra categoria.`) : d < 0 && r.available + d < 0 ? `È più di quanto resta in ${esc(c.name)}.` : "";
  $("#as-more").innerHTML = `${dir ? `<label class="as-o"><span>${dir > 0 ? "Prendi da" : "Metti in"}</span><select id="as-o"><option value="rta">💶 Da pianificare (${money(B.rta)})</option>${list.map(x => `<option value="${x.id}"${x.id === AS.other ? " selected" : ""}>${esc(catEmoji(x))} ${esc(x.name)} (${money(B.rows[x.id].available)})</option>`).join("")}</select></label>`
      : `<div class="as-q">${quick.length ? quick.map(q => `<button class="qa-combo" data-act="asQuick" data-v="${q[0]}${q[1]}">${q[0] === "-" ? "−" : "+"} ${money(q[1])} ${q[2]}</button>`).join("") : `<span class="muted small">Scrivi un nuovo totale, oppure usa + e −</span>`}</div>`}
    <div class="as-t">${box ? "" : row("Da parte", r.assigned, v)}${row(`Restano in ${esc(c.name)}`, r.available, r.available + d)}${row(oc ? `Restano in ${esc(oc.name)}` : "Da pianificare", o, o - d)}</div>
    ${warn ? `<p class="as-w" role="status">${warn}</p>` : ""}`;
  go.textContent = !d ? "Salva" : signed ? d > 0 ? `Aggiungi ${money(d)}` : `Togli ${money(-d)}` : `Imposta a ${money(v)}`; go.disabled = !d;
}
V26.asKey = (id, k) => {
  const P = asParts(AS.d), last = P[P.length - 1] || "", g = (last.match(/^[+-]/) || [""])[0], n = last.replace(/^[+-]/, "");
  if (k === "+" || k === "-") AS.d = g && !n ? AS.d.slice(0, -1) + k : P.length < 6 ? AS.d + k : AS.d;
  else if (k === "⌫") AS.d = AS.d.slice(0, -1);
  else AS.d = AS.d.slice(0, AS.d.length - n.length) + padKey(n, k);
  asPaint();
};
V26.asQuick = (id, v) => { const n = Math.abs(Number(v)), i = $("#as-in"); AS.d = v[0] + (i ? plain(n) : (n / 100).toFixed(2).replace(".", ",").replace(/,00$/, "")); if (i){ i.value = AS.d.replace("-", "−"); i.focus(); } asPaint(); };
V26.asSave = () => {
  const { r, d, v } = asSum(), { m, cid, other } = AS, n = cat(cid).name, amt = Math.abs(d), signed = /^\s*[+\-−]/.test(AS.d); if (!d){ toast("Scrivi l’importo"); return; }
  if (other !== "rta") moveBetween(m, d > 0 ? other : cid, d > 0 ? cid : other, amt);
  else if (signed) setAssigned(m, cid, v, "move", "rta"); else setAssigned(m, cid, v);
  closeSheet(); render();
  commit(other !== "rta" ? `Spostati ${money(amt)} da ${d > 0 ? cat(other).name : n} a ${d > 0 ? n : cat(other).name}` : !signed ? `${n}: ${money(v)} da parte` : d > 0 ? `Aggiunti ${money(amt)} a ${n}` : `Tolti ${money(amt)} da ${n}`);
};
function openCoverSheet(cid){
  const m = S.month, B = budgetFor(m);
  const over = B.overspent; if (!over.length){ toast("Niente oltre il budget"); return; }
  const c = cat(cid) && B.rows[cid].available < 0 ? cat(cid) : over[0], need = -B.rows[c.id].available;
  const sources = cats().filter(x => x.id !== c.id && !x.hidden && B.rows[x.id].available > 0);
  const byGroup = groups().map(g => [g, sources.filter(s => s.group === g.id)]).filter(([, l]) => l.length);
  openSheet(`<div class="coverhead"><span class="clabel" style="color:inherit;opacity:.85">Copri lo sforamento</span><div class="row" style="justify-content:center;gap:10px;margin-top:8px">${emo(c)}<b style="font-size:17px">${esc(c.name)}</b></div><div class="amt">${money(-need)}</div>
    ${over.length > 1 ? `<div class="row" style="justify-content:center;gap:6px;flex-wrap:wrap;margin-top:10px">${over.map(o => `<button class="btn sm ${o.id === c.id ? "primary" : ""}" data-act="cover" data-id="${o.id}">${esc(catEmoji(o))} ${esc(o.name)}</button>`).join("")}</div>` : ""}</div>
    <h3 style="margin-top:16px">Coprilo con</h3>
    ${B.rta > 0 ? `<div class="list" style="margin-bottom:10px"><button class="li" data-act="coverFrom" data-id="${c.id}" data-v="rta"><span class="emo">💶</span><span class="grow1 t">Da pianificare</span><span class="chip pos">${money(B.rta)}</span></button></div>` : ""}
    ${byGroup.map(([g, l]) => `<div class="clabel" style="margin:12px 4px 6px">${esc(g.name)}</div><div class="list">${l.map(s => `<button class="li" data-act="coverFrom" data-id="${c.id}" data-v="${s.id}">${emo(s)}<span class="grow1 t">${esc(s.name)}</span><span class="chip pos">${money(B.rows[s.id].available)}</span></button>`).join("")}</div>`).join("") || (B.rta > 0 ? "" : `<p class="muted">Nessuna categoria ha soldi disponibili. Prima assegna altre entrate.</p>`)}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`);
}
function coverFrom(cid, src){
  const m = S.month, B = budgetFor(m), need = -B.rows[cid].available;
  const have = src === "rta" ? B.rta : B.rows[src].available, amt = Math.min(need, have);
  if (amt <= 0) return;
  if (src === "rta") setAssigned(m, cid, (B.rows[cid].assigned || 0) + amt, "cover", "rta");
  else moveBetween(m, src, cid, amt, "cover");
  const left = budgetFor(m).overspent;
  commit(`Coperti ${money(amt)}`);
  if (left.length) openCoverSheet(left[0].id); else { closeSheet(); }
  render();
}

/* ---------------- category activity & moves ---------------- */
function openActivitySheet(cid){
  const c = cat(cid), m = S.view === "budget" ? S.month : curMonth();
  const list = (c.ccAccount ? allTx() : allLegs()).filter(t => mk(t.date) === m && (t.cat === cid || (c.ccAccount && (t.account === c.ccAccount || t.xfer === c.ccAccount)))).sort((a, b) => b.date.localeCompare(a.date));
  const total = list.reduce((s, t) => s + (t.cat === cid ? (acct(t.account)?.onBudget ? t.amount : -t.amount) : 0), 0);
  openSheet(`<h2 class="row" style="gap:12px">${emo(c)}<span>Movimenti: ${esc(c.name)}</span></h2>
    <p class="muted small" style="margin-top:-6px">${esc(monthLabel(m))} · ${list.length} ${list.length === 1 ? `transazione` : `transazioni`}${c.ccAccount ? "" : ` · ${money(total)}`}</p>
    <div class="list">${list.length ? list.map(t => txRow(t, null)).join("") : `<div class="li muted">Questo mese nessuna transazione in questa categoria.</div>`}</div>
    <div class="actions"><button class="btn" data-act="addTxCat" data-id="${c.id}">+ Transazione</button><button class="btn primary" data-act="cancel">Fatto</button></div>`, null, { wide: true });
}
function openMovesSheet(cid){
  const c = cat(cid), m = S.view === "budget" ? S.month : curMonth();
  const list = (S.moves || []).filter(x => x.c === cid && x.m === m).slice().reverse();
  const label = x => {
    const o = x.o === "rta" ? "Da pianificare" : x.o ? (cat(x.o)?.name || "una categoria eliminata") : null;
    if (x.why === "move" || x.why === "cover") return x.d > 0 ? `${x.why === "cover" ? `Copertura` : `Spostamento`} da ${o}` : `Spostamento in ${o}`;
    if (x.why && x.why.startsWith("auto:")) return `Compilato · ${AUTO[x.why.slice(5)]?.[0] || ""}`;
    return "Metti da parte";
  };
  openSheet(`<h2 class="row" style="gap:12px">${emo(c)}<span>Spostamenti: ${esc(c.name)}</span></h2>
    <p class="muted small" style="margin-top:-6px">Ogni modifica a quello che è da parte in ${esc(monthLabel(m))}.</p>
    <div class="list">${list.length ? list.map(x => `<div class="li"><span class="grow1"><span class="t">${esc(label(x))}</span><span class="s">${new Date(x.ts).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></span><b class="${x.d > 0 ? "up" : "down"}">${x.d > 0 ? "+" : "−"}${money(Math.abs(x.d))}</b></div>`).join("") : `<div class="li muted">Questo mese ancora nessuno spostamento.</div>`}</div>
    <div class="actions"><button class="btn primary" data-act="cancel">Fatto</button></div>`);
}

/* ---------------- press-and-hold menu ---------------- */
const CTX_ITEMS = [
  ["ctxAddTx", "Aggiungi transazione", '<circle cx="8" cy="8" r="6"/><path d="M8 5v6M5 8h6"/>'],
  ["ctxActivity", "Vedi movimenti", '<path d="M2 12.5V3M2 12.5h12"/><path d="M4.5 10 7 6.5l2.5 2L13.5 4"/>'],
  ["ctxMoves", "Vedi spostamenti", '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v2.5H5M8 5v3l2 1.5"/>'],
  ["ctxMove", "Sposta soldi", '<path d="M3 5h9l-2.5-2.5M13 11H4l2.5 2.5"/>'],
  ["ctxTarget", "Modifica quanto serve", '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="3"/><circle cx="8" cy="8" r=".6" fill="currentColor"/>'],
  ["ctxDetails", "Vedi dettagli", '<circle cx="3.5" cy="8" r="1" fill="currentColor"/><circle cx="8" cy="8" r="1" fill="currentColor"/><circle cx="12.5" cy="8" r="1" fill="currentColor"/>']
];
function openCtxMenu(cid, x, y, row){
  closeCtxMenu();
  const c = cat(cid); if (!c) return;
  const items = CTX_ITEMS.filter(([k]) => !(c.ccAccount && k === "ctxTarget"));
  const menu = document.createElement("div");
  menu.className = "ctxmenu"; menu.setAttribute("role", "menu"); menu._t = Date.now();
  menu.innerHTML = `<div class="ctxtitle">${esc(catEmoji(c))} ${esc(c.name)}</div>` + items.map(([k, l, ic]) => `<button role="menuitem" data-act="${k}" data-id="${cid}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">${ic}</svg>${l}</button>`).join("");
  const scrim = document.createElement("div"); scrim.className = "ctxscrim"; scrim.dataset.act = "ctxClose";
  document.body.append(scrim, menu);
  if (row){ row.classList.add("pressed"); menu._row = row; }
  const w = menu.offsetWidth, h = menu.offsetHeight;
  const left = Math.max(10, Math.min(x - 20, innerWidth - w - 10)), R = row && asTouch() ? row.getBoundingClientRect() : null, up = R ? R.top : y, down = R ? R.bottom : y, top = down + h + 14 > innerHeight ? Math.max(10, up - h - 10) : down + 10;
  menu.style.left = left + "px"; menu.style.top = top + "px";
  menu.querySelector("button").focus({ preventScroll: true });
  tick(12); tickOn(menu);
}
/* A tick you can feel. Android vibrates whenever asked. An iPhone has no such thing for web apps: the only tick is a native switch being toggled,
   up to iOS 26.4 also by a script, from 26.5 only by the finger that taps it. So buttons get an invisible switch under the finger (tickOn),
   and holding can't tick there: the row lifts instead. */
const TICK_IOS = /iPhone/.test(navigator.userAgent) && "switch" in HTMLInputElement.prototype;
function tick(ms = 8){ if (navigator.vibrate) try { navigator.vibrate(ms); } catch(_) {} else if (TICK_IOS) try { const l = document.createElement("label"); l.className = "tk"; l.innerHTML = `<input type="checkbox" switch tabindex="-1">`; document.body.append(l); l.click(); l.remove(); } catch(_) {} }
function tickOn(root){ if (!TICK_IOS) return; root.querySelectorAll("button:not([disabled])").forEach(b => { if (!b.querySelector(".tk")) b.insertAdjacentHTML("beforeend", `<label class="tk" aria-hidden="true"><input type="checkbox" switch tabindex="-1"></label>`); }); }
document.addEventListener("click", e => { if (e.target.matches?.(".tk input")) e.stopImmediatePropagation(); }, true);        // the switch's own click isn't a second tap
document.addEventListener("pointerdown", e => { if (navigator.vibrate && e.target.closest?.(".qa-key,.ctxmenu button")) tick(6); });
function closeCtxMenu(){ const m = document.querySelector(".ctxmenu"); if (m && m._row) m._row.classList.remove("pressed"); document.querySelectorAll(".ctxmenu,.ctxscrim").forEach(e => e.remove()); }
(function wirePressAndHold(){
  let timer = null, sx = 0, sy = 0, fired = false, firedAt = 0;
  const rowOf = t => t.closest && t.closest(".crow[data-cid]");
  document.addEventListener("pointerdown", e => {
    const row = rowOf(e.target); if (!row || e.target.closest("input,select") || e.button > 0) return;
    sx = e.clientX; sy = e.clientY; fired = false; row.classList.add("holding");
    timer = setTimeout(() => { fired = true; firedAt = Date.now(); row.classList.remove("holding"); openCtxMenu(row.dataset.cid, sx, sy, row); }, 480);
  });
  const cancel = () => { clearTimeout(timer); timer = null; document.querySelectorAll(".crow.holding").forEach(r => r.classList.remove("holding")); };
  document.addEventListener("pointermove", e => { if (timer && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) cancel(); });
  document.addEventListener("pointerup", cancel); document.addEventListener("pointercancel", cancel);
  document.addEventListener("click", e => { if (fired){ fired = false; if (Date.now() - firedAt < 1500 && !e.target.closest(".ctxmenu")){ e.stopPropagation(); e.preventDefault(); } } }, true);
  document.addEventListener("contextmenu", e => { const row = rowOf(e.target); if (!row || e.target.closest("input")) return; e.preventDefault(); cancel(); fired = false; openCtxMenu(row.dataset.cid, e.clientX, e.clientY, row); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeCtxMenu(); });
  window.addEventListener("scroll", () => { const m = document.querySelector(".ctxmenu"); if (m && Date.now() - (m._t || 0) > 350) closeCtxMenu(); }, { passive: true });
})();

/* ---------------- events ---------------- */
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, v = el.dataset.v;
  if (act === "overlay"){ if (e.target === el) sheetAway(); return; }
  if (["search","period","repMonth","txRefresh"].includes(act)) return;
  switch (act){
    case "tab": go(v); break;
    case "theme": setTheme(v); break;
    case "settings": openSettings(""); break;
    case "cancel": closeSheet(); break;
    case "month": S.month = addMonths(S.month, Number(v)); render(); break;
    case "gotoMonth": S.month = v; if (S.view !== "budget") go("budget"); else render(); break;
    case "collapse": S.collapsed[id] = !S.collapsed[id]; render(); break;
    case "toggleEdit": S.editCats = !S.editCats; render(); break;
    case "autoAssign": autoAssign(v); break;
    case "addAccount": openAccountSheet(); break;
    case "editAcct": openAccountSheet(acct(id)); break;
    case "saveAcct": saveAccount(id); break;
    case "deleteAcct": deleteAccount(id); break;
    case "toggleClose": { const a = acct(id); a.closed = !a.closed; save("meta"); closeSheet(); render(); break; }
    case "openAcct": S.account = id; S.q = ""; S.limit = 300; render(); window.scrollTo(0,0); break;
    case "closeAcct": S.account = null; render(); break;
    case "newTx": if (!accts().length){ openAccountSheet(); break; } openQuickAdd(); break;
    case "qaKind": QA.kind = v; if (v === "in") QA.cat = null; qaPaint(); break;
    case "qaKey": QA.digits = padKey(QA.digits, v); qaPaint(); break;
    case "qaCat": QA.cat = v; QA.catTouched = true; qaPaint(); break;
    case "qaCombo": { const o = recentCombos()[Number(v)]; if (!o) break; QA.digits = (o.amount / 100).toFixed(2).replace(".", ",").replace(/,00$/, ""); QA.cat = o.cat; QA.catTouched = true; if (o.payee){ $("#qa-payee").value = o.payee; QA.payee = o.payee; } if (acct(o.account)){ QA.account = o.account; $("#qa-acc").value = o.account; } qaPaint(); break; }
    case "qaSave": qaSave(); break;
    case "qaMore": { const q = { ...QA }, amt = qaCents(), payee = ($("#qa-payee")?.value || "").trim(); closeSheet(); openTxSheet(null, { cat: q.kind === "in" ? "rta" : q.cat }); TXK = q.kind; document.querySelectorAll('[data-act="txKind"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.v === TXK)); if (amt) $("#t-amt").value = plain(amt); $("#t-payee").value = payee; if (acct(q.account)) $("#t-acc").value = q.account; $("#t-date").value = q.date; refreshTx(q.kind === "in" ? "rta" : (q.cat || "")); break; }
    case "afford": openAfford(); break;
    case "affMove": { const [dst, amt] = (id || "").split("|"); moveBetween(curMonth(), v, dst, Number(amt), "afford"); render(); affordPaint(); toast(`Spostati ${money(Number(amt))} da ${cat(v)?.name}`); break; }
    case "sweepGo": sweepGo(); break;
    case "sweepSkip": try { localStorage.setItem("phoenix.wealth.sweep", curMonth()); } catch(_) {} closeSheet(); render(); break;
    case "settleUp": settleUp(v, id); break;
    case "splitToggle": { S.meta.split = S.meta.split || {}; S.meta.split.on = !S.meta.split.on; if (S.meta.split.on && !S.meta.split.since) S.meta.split.since = today(); save("meta"); openSettings(); render(); break; }
    case "lockOn": lockEnable().then(() => openSettings()); break;
    case "lockOff": lockDisable(); openSettings(); break;
    case "unlock": unlock(); break;
    case "hide": toggleHide(); if ($("#layer .sheet.pf")) openSettings(); break;
    case "pushOn": pushEnable(); break;
    case "pushOff": pushDisable(); break;
    case "pushNoLetters": pushNoLetters(); break;
    case "mcLetter": closeSheet(); openLetter("monthly"); break;
    case "editTx": openTxSheet(findTx(id)?.t); break;
    case "txKind": TXK = v; document.querySelectorAll('[data-act="txKind"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v)); refreshTx(v === "in" ? "rta" : ""); break;
    case "saveTx": saveTx(id); break;
    case "deleteTx": if (confirm("Eliminare questa transazione?")){ removeTx(id); closeSheet(); render(); } break;
    case "clear": { const f = findTx(id); if (f){ f.t.cleared = !f.t.cleared; save("tx-" + f.m); invalidate(); render(); } break; }
    case "catSheet": openCatSheet(id); break;
    case "saveCat": saveCat(id); break;
    case "saveNow": if (S.mode === "cloud") commit(); else toast("Modalità demo: qui non viene salvato niente"); break;
    case "autoOpen": openAutoSheet("targets"); break;
    case "autoKind": openAutoSheet(el.value); break;
    case "applyAuto": applyAuto(v); break;
    case "cover": if (S.view !== "budget"){ S.month = curMonth(); go("budget"); } openCoverSheet(id); break;
    case "coverFrom": coverFrom(id, v); break;
    case "ctxClose": closeCtxMenu(); break;
    case "ctxAddTx": case "addTxCat": closeCtxMenu(); closeSheet(); if (!accts().length){ openAccountSheet(); break; } openTxSheet(null, { cat: id }); break;
    case "ctxActivity": closeCtxMenu(); openActivitySheet(id); break;
    case "ctxMoves": closeCtxMenu(); openMovesSheet(id); break;
    case "ctxMove": closeCtxMenu(); openMoveSheet(id); break;
    case "ctxTarget": closeCtxMenu(); openTargetSheet(id); break;
    case "ctxDetails": closeCtxMenu(); openCatSheet(id); break;
    case "saveTarget": saveTarget(id); break;
    case "clearTarget": { const c = cat(id); c.target = null; save("meta"); invalidate(); closeSheet(); render(); commit("Importo tolto"); break; }
    case "hideCat": { const c = cat(id); c.hidden = !c.hidden; save("meta"); invalidate(); closeSheet(); render(); break; }
    case "deleteCat": deleteCat(id); break;
    case "moveCat": { const c = cat(id); if (moveInArray(S.meta.cats, c, Number(v), x => x.group === c.group)){ save("meta"); render(); } break; }
    case "addGroup": promptSheet("Nuovo gruppo", "Nome del gruppo", "", n => { S.meta.groups.push({id: newId(), name: n}); save("meta"); S.editCats = true; render(); }); break;
    case "renameGroup": { const g = groups().find(x => x.id === id); promptSheet("Rinomina gruppo", "Nome del gruppo", g.name, n => { g.name = n; save("meta"); render(); }); break; }
    case "moveGroup": { const g = groups().find(x => x.id === id); if (moveInArray(S.meta.groups, g, Number(v), () => true)){ save("meta"); render(); } break; }
    case "deleteGroup": {
      const inside = cats().filter(c => c.group === id);
      if (inside.length){ toast("Prima sposta o elimina le categorie di questo gruppo"); break; }
      S.meta.groups = groups().filter(g => g.id !== id); save("meta"); render(); break;
    }
    case "addCat": promptSheet("Nuova categoria", "Nome della categoria", "", n => { S.meta.cats.push({id: newId(), group: id, name: n, emoji: guessEmoji(n)}); save("meta"); invalidate(); render(); }); break;
    case "report": S.report = v; render(); break;
    case "openForecast": e.preventDefault(); S.report = "fc"; go("reports"); break;
    case "fcReset": S.fc = { look: 3, adj: 0, extra: 0 }; render(); break;
    case "splitStart": case "splitAdd": case "splitDel": case "splitFill": splitAct(act, v); break;
    case "wiPreset": wiPreset(v); break;
    
    case "qsOpen": qsOpenW(); break;
    case "spCat": openCatTx(id, S.spMonths || [curMonth()]); break;
    case "sxDrop": { const x = spExcl(); x.delete(id); setSpExcl(x); render(); break; }
    case "sxClear": setSpExcl(new Set()); render(); break;
    case "scAdd": openScheduleSheet(null, v ? { date: v } : null); break;
    case "scEdit": openScheduleSheet(id); break;
    case "scKind": { document.querySelectorAll('[data-act="scKind"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v)); $("#sc-cat").innerHTML = catOptions(v === "in" ? "rta" : "", v === "in"); break; }
    case "scSave": scSave(id, v); break;
    case "scDel": S.meta.scheduled = scList().filter(x => x.id !== id); save("meta"); closeSheet(); render(); toast("Pagamento programmato eliminato"); break;
    case "scFromRadar": { const r = radar().find(x => x.key === id); if (r) openScheduleSheet(null, { name: r.name, amount: r.amount, cat: r.cat, freq: r.cadence === "year" ? "year" : r.cadence === "quarter" ? "quarter" : r.cadence === "week" ? "week" : "month", date: r.next }); break; }
    case "radarHide": { S.meta.radarHide = [...new Set([...(S.meta.radarHide || []), id])]; save("meta"); render(); toast("Tolto dagli abbonamenti"); break; }
    case "wiEdit": { const e = wiList().find(x => x.id === id); if (e) wiSheet({ ...e }); break; }
    case "wiDel": S.meta.whatif = wiList().filter(x => x.id !== id); save("meta"); render(); break;
    case "wiClear": S.meta.whatif = []; save("meta"); render(); break;
    case "wiType": { const d = S.wiDraft, T = WI_TYPES[v]; d.type = v; d.unit = T.unit === "eur" ? "eur" : "pct"; d.pct = T.unit === "eur" ? 0 : T.def; d.amount = T.unit === "eur" ? T.def * 100 : 0; if (v === "oneoff") d.months = null; S.wiPaint && S.wiPaint(); break; }
    case "wiSave": wiSave(); break;
    case "export": offerDownload("phoenix-wealth.json", JSON.stringify({meta: S.meta, assign: S.assign, tx: S.tx, moves: S.moves || []}, null, 2)); break;
    case "exportCsv": {
      const rows = [["Data","Conto","Beneficiario","Categoria","Nota","Importo","Contabilizzato"]];
      allLegs().sort((a,b) => a.date.localeCompare(b.date)).forEach(t => rows.push([t.date, acct(t.account)?.name || "", t.xfer ? `Giroconto: ${acct(t.xfer)?.name || ""}` : (t.payee||""), catLabel(t), t.memo||"", (t.amount/100).toFixed(2), t.cleared ? say("sì") : say("no")]));
      offerDownload("phoenix-wealth-transactions.csv", rows.map(r => r.map(x => `"${String(x).replace(/"/g,'""')}"`).join(",")).join("\n")); break;
    }
    case "wipe": wipe(); break;
    case "switchPlan": switchPlan(id); break;
    case "calMonth": S.calMonth = v; render(); break;
    case "calDay": openDaySheet(v); break;
    case "openCal": e.preventDefault(); S.report = "cal"; go("reports"); break;
    case "openLetter": openLetter(v); break;
    case "openLetterBack": openLetter(v, Number(id) || 0); break;
    case "letterDone": markLetterRead(v); closeSheet(); render(); break;
    case "newPlan": closeSheet(); promptSheet("Nuovo piano", "Nome del piano", "", n => newPlan(n)); break;
    case "sharePlan": sharePlan(); break;
    case "import": closeSheet(); openImport(id || (S.view === "accounts" && S.account && S.account !== "__uncat" ? S.account : null)); break;
    case "signout": signOut(); break;
    case "auth": S.authEmail = ($("#au-email")?.value || "").trim(); doAuth(v); break;
    case "pickEmoji": $("#c-emoji").value = v; document.querySelectorAll('[data-act="pickEmoji"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v)); break;
    case "showUncat": S.account = "__uncat"; if (S.view !== "accounts"){ location.hash = "accounts"; setTimeout(() => { S.account = "__uncat"; render(); }, 0); } else render(); window.scrollTo(0,0); break;
    case "more": S.limit = (S.limit || 300) + 300; render(); break;
    case "thtoggle": setTheme(effectiveTheme() === "dark" ? "light" : "dark"); break;
    default: if (Object.hasOwn(V26, act)) V26[act](id, v, e, el);
  }
});
document.addEventListener("change", e => {
  const el = e.target;
  if (el.dataset.assign){
    const cid = el.dataset.assign, cur = (S.assign[S.month] || {})[cid] || 0, x = typedSum(el.value, cur);
    setAssigned(S.month, cid, x.v); render(); if (x.sum) toast(`${cat(cid)?.name}: ${money(cur)} → ${money(x.v)}`);
    return;
  }
  const act = el.dataset.act;
  if (el.dataset.fc){ const k = el.dataset.fc; S.fc[k] = k === "extra" ? parseAmount(el.value) : Number(el.value); render(); return; }
  if (act === "period"){ S.period = el.value; render(); }
  else if (act === "repMonth"){ S.repMonth = el.value; render(); }
  else if (act === "txRefresh") refreshTx();
  else if (el.dataset.sx === "add" && el.value){ const x = spExcl(); x.add(el.value); setSpExcl(x); render(); }
  else if (el.dataset.qa === "all" && QA){ QA.cat = el.value || null; QA.catTouched = true; qaPaint(); }
});
document.addEventListener("keydown", e => { if (e.target.dataset && e.target.dataset.assign && e.key === "Enter") e.target.blur(); });
document.addEventListener("focusin", e => { if (e.target.dataset && e.target.dataset.assign) setTimeout(() => e.target.select(), 0); });
document.addEventListener("keydown", e => { if (e.key === "Enter" && (e.target.id === "au-pw" || e.target.id === "au-email")){ S.authEmail = ($("#au-email")?.value || "").trim(); doAuth(authIsUp() ? "signup" : "signin"); } });
let searchT = null;
document.addEventListener("input", e => {
  if (e.target.dataset.act === "search"){
    clearTimeout(searchT); const val = e.target.value;
    searchT = setTimeout(() => { S.q = val; const pos = e.target.selectionStart; render(); const s = document.querySelector('[data-act="search"]'); if (s){ s.focus(); s.setSelectionRange(pos, pos); } }, 200);
  }
});
window.addEventListener("beforeunload", e => { if (dirty.size || inflight.size){ if (S.off && Copy.safe()) return; flush(); e.preventDefault(); e.returnValue = ""; } });

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();   // trips.js loads first
window.PHOENIX_APP = 1;
