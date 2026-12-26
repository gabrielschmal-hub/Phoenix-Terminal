/* Phoenix: terms and privacy, two-step login, passwords, and the service page for the person who runs it (ac-).
   Loaded after the main script in index.html and uses its functions. The database checks every rule again (sql/007_protection.sql). */
(() => {
const LEGAL = window.LEGAL_V = "2026-12-26";
/* When the Phoenix account and later the company exist, their name and address go here; the notice must then say who is responsible (GDPR article 13). */
const WHO = "", MAIL = "";
const css = document.createElement("style"); css.textContent = `
.ac-doc{max-width:42em;line-height:1.6} .ac-doc h3{margin:22px 0 4px;font-size:17px} .ac-doc p{margin:0 0 10px} .ac-doc ul{margin:0 0 10px;padding-left:20px} .ac-doc li{margin-bottom:6px} .ac-doc a{color:var(--accent);text-decoration:underline}
.ac-ok{display:flex;gap:12px;align-items:flex-start;margin:4px 0 14px;font-size:14.5px;line-height:1.45;min-height:40px;cursor:pointer} .ac-ok input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--accent)}
.ac-code{font-size:26px!important;letter-spacing:.24em;text-align:center;font-variant-numeric:tabular-nums} .ac-qr{display:block;width:190px;height:190px;background:#fff;border-radius:16px;padding:10px;margin:6px auto 14px;box-sizing:border-box} .ac-key{font:500 13.5px/1.6 ui-monospace,Menlo,Consolas,monospace;word-break:break-all;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px 14px;user-select:all;-webkit-user-select:all}
.ac-steps{padding-left:22px;margin:0 0 14px;line-height:1.55} .ac-steps li{margin-bottom:10px} .ac-m{margin:0 0 16px} .ac-m .row{align-items:baseline;gap:12px} .ac-m .bar{margin-top:8px}
.pv-row .btn{white-space:nowrap;flex:none} .actions + label.f{margin-top:16px}
.sheet #aw-t{font:inherit;font-size:16px;min-height:130px}
.ad-b{display:flex;gap:6px;align-items:center;flex:none} @media (max-width:700px){ .ad-p{flex-wrap:wrap} .ad-p .ad-b:not(:empty){flex:1 0 100%;padding-left:46px;margin-top:-2px;flex-wrap:wrap} }
.ac-leg{display:flex;gap:4px 18px;flex-wrap:wrap} .ac-leg button{min-height:40px}`;
document.head.appendChild(css);
const lnk = (v, t) => `<button type="button" class="lnk" data-act="acLegal" data-v="${v}">${t}</button>`;
window.acLinks = () => `<div class="ac-leg">${lnk("privacy", "Privacy notice")}${lnk("terms", "Terms of use")}</div>`;

/* ---------- the two documents ---------- */
const mail = MAIL ? `write to <a href="mailto:${MAIL}">${MAIL}</a>` : `<button type="button" class="lnk" data-act="acWrite">send a message</button>`;
const DOC = {
  privacy: ["Privacy notice", `<p>This says what Phoenix keeps about you, why, and what you can do about it.</p>
<h3>Who is responsible</h3><p>${WHO || "Phoenix is in beta and run privately from Italy."} For anything about your data, ${mail}. You'll get an answer by e-mail.</p>
<h3>What is kept, and why</h3><ul>
<li><b>Your account:</b> name, e-mail, an unreadable form of your password, when you signed in, and from which device and internet address. It's needed to let you in and keep others out.</li>
<li><b>Your budget:</b> accounts, amounts, purchases, categories, goals and notes that you type or import. It's needed to give you the app. Leave out things you don't want stored, such as health details in a note.</li>
<li><b>Purchases from Apple Pay, if you turn that on:</b> the shop, the amount, the card's name and the time, sent by your iPhone. They leave the waiting list when you add them to your budget, or after 60 days.</li>
<li><b>Trips:</b> the names of the people in a trip and what each one paid. If a friend added your name to a trip, that is how we have it. If you add your own photo to a trip, a smaller copy of it is kept with the trip. It's made on your device and leaves out where and when the photo was taken.</li>
<li><b>Photos of bills,</b> only if you take one: the photo is read once to get the list of items, and then it's gone. Phoenix keeps the items and who had them, never the photo. A bill can show part of a card number, so cover it if you'd rather not send it.</li>
<li><b>Requests to join and messages:</b> the name, e-mail and text you send.</li>
<li><b>Safety records:</b> who was given access to a budget and when. They're kept for a year.</li>
<li><b>Notifications,</b> only if you turn them on: an address your phone or browser gives out for that purpose, and which trips and budgets you want to hear about. Reminders you send to others are deleted after 30 days.</li></ul>
<p>In legal terms: your account, budget and trips are used to provide the service you asked for (GDPR article 6.1.b). Safety records, requests, and the names of friends in a trip rest on a legitimate interest in running a safe, usable app (6.1.f). Notifications rest on your consent (6.1.a), which you can take back in Settings.</p>
<p>Nothing is sold, used for advertising, or used to make automatic decisions about you. There are no trackers and no cookies. Your browser keeps your sign-in, a few display choices and a copy of your budget, so Phoenix opens without a connection. Signing out deletes the sign-in and the copy. You can turn the copy off in Settings.</p>
<h3>Who can see it</h3><ul>
<li>The people you share a budget or a trip with. Anyone who has a trip's private link can see that trip.</li>
<li><b>Supabase</b> stores the data in Frankfurt, Germany. Its companies in Singapore and the United States can be involved in running the service, under the European Commission's standard contract clauses.</li>
<li><b>Vercel</b>, in the United States, sends the pages to your browser, so it sees your internet address. It also stores locked backup copies that it can't open, and passes the photo of a bill on to Google without keeping it.</li>
<li><b>Google</b> reads the photo of a bill when you take one, on its servers in the European Union. It isn't used to train its models.</li>
<li>Apple, Google or Mozilla carry notifications, which are encrypted on the way.</li>
<li>When you choose a password, five characters of its scrambled form are checked against the public list of leaked passwords at haveibeenpwned.com. The password itself never leaves your device.</li>
<li>The person who runs Phoenix sees your name, e-mail, when you were last active and how much space you use. They look after the database and could technically reach what's in it. The app gives them no screen for your money, and they only look if you ask them to fix something.</li></ul>
<h3>How long</h3><p>As long as you have an account. When you delete it, your data goes at once and disappears from backups within 30 days. Removed trips and expenses also go after 30 days. A trip's photo goes at once when you change it, or with your account. Declined requests and answered messages are deleted after 90 days. If you haven't signed in for two years, you'll hear from us before the account is deleted.</p>
<h3>Your rights</h3><p>You can see, correct, download, move, limit or delete your data, and object to its use. Most of this is in Your account; for the rest, ${mail}. You'll get an answer within a month. If you're not happy with it, you can complain to the Italian data protection authority, the <a href="https://www.garanteprivacy.it" target="_blank" rel="noopener">Garante per la protezione dei dati personali</a>, or to the one where you live.</p>
<p class="muted small">Version of 26 December 2026. If something important changes, the app will tell you before it applies.</p>`],
  terms: ["Terms of use", `<p>Phoenix is a free budgeting app in beta, run privately. By using it, you agree to this.</p>
<h3>Your account</h3><p>You must be at least 18. Your account is yours alone: don't share your password. If you think someone got in, change it and sign out your other devices.</p>
<h3>Not financial advice</h3><p>The app does sums with the numbers you give it. Forecasts, goals and suggestions are estimates. They aren't financial, tax or legal advice, and the decisions are yours. The app can't move your money.</p>
<h3>Sharing</h3><p>Whoever you add to a budget sees all of it. Whoever has a trip's link sees that trip and its photo. Only add other people's details, or photos of them, if they'd be fine with it.</p>
<h3>What to expect</h3><p>Phoenix is in beta and offered as it is. It can have mistakes, be offline, change or stop. If it's going to stop, you'll get at least 30 days to download your data, unless something outside our control makes that impossible. Keep your own copy of anything important: you can download everything in Your account.</p>
<h3>Fair use</h3><p>Don't try to get into other people's data, overload the app or use it for something illegal. An account that does can be closed. Each account has a set amount of space, shown in Your account. You can leave whenever you like.</p>
<h3>Responsibility</h3><p>Since the app is free, we aren't responsible for losses from relying on its numbers or from it being unavailable, as far as the law allows. Nothing here limits responsibility for intent or gross negligence, or the rights the law gives you as a consumer.</p>
<h3>Law</h3><p>Italian law applies. If you're a consumer living in another EU country, the protections of that country's law stay yours.</p>
<p class="muted small">Version of 26 December 2026. A question? ${mail.replace("send a message", "Send a message").replace("write to", "Write to")}.</p>`] };
V26.acLegal = (id, v, e) => { if (e) e.preventDefault(); const d = DOC[v] || DOC.privacy; openSheet(`<article class="ac-doc"><h2 tabindex="-1">${d[0]}</h2>${d[1]}</article><div class="actions" style="justify-content:space-between">${v === "terms" ? lnk("privacy", "Privacy notice") : lnk("terms", "Terms of use")}<button class="btn primary" data-act="cancel">Close</button></div>`, null, { wide: true }); };
window.acHash = () => { const h = location.hash.slice(1); if (h !== "privacy" && h !== "terms" && h !== "write") return false; history.replaceState(null, "", location.pathname + location.search); setTimeout(() => h === "write" ? V26.acWrite() : V26.acLegal(null, h), 60); return true; };
/* a message to whoever runs the service: from an account it carries that e-mail, otherwise it asks for one */
V26.acWrite = () => { if (BACKEND === "demo") return demoOnly(); openSheet(`<h2>Send a message</h2><p>It goes to the person who runs Phoenix. The answer comes ${session?.email ? `to <b>${esc(session.email)}</b>` : "by e-mail"}.</p>${session?.email ? "" : `<label class="f">Your e-mail<input id="aw-e" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com"></label>`}
  <label class="f">Message<textarea id="aw-t" rows="5" maxlength="2000"></textarea></label><div class="actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="acWriteGo">Send</button></div>`); };
V26.acWriteGo = async (id, v, e, el) => { const t = $("#aw-t").value.trim(), m = $("#aw-e")?.value.trim(); if (m != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)){ toast("Enter your e-mail address"); return; } if (!t){ toast("Write a message first"); return; }
  el.disabled = true; try { const h = { apikey: SUPA.key, "Content-Type": "application/json" }; if (session) h.Authorization = "Bearer " + await freshToken(); const q = await fetch(SUPA.url + "/rest/v1/rpc/pw_message", { method: "POST", headers: h, body: JSON.stringify({ p_text: t, p_email: m || null }) }); if (!q.ok) throw new Error(said((await q.json().catch(() => ({}))).message) || "It didn't go through. Try again."); closeSheet(); toast("Sent"); } catch (x){ el.disabled = false; toast(rpcMsg(x)); } };
/* asked once per version: accounts made before the terms existed, by e-mail link, or when they change. The person who wrote them isn't asked. */
window.acAsk = async () => {
  if (!canRpc() || !S.me || S.me.admin || !("accepted" in S.me) || (S.me.accepted || "") >= LEGAL) return;
  if (S.termsOk){ S.termsOk = false; try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; return; } catch (_) {} }
  openSheet(`<h2>${S.me.accepted ? "The terms have changed" : "Before you go on"}</h2><p>Two short pages say what Phoenix is, and what it keeps about you.</p>${acLinks()}<label class="ac-ok" style="margin-top:14px"><input type="checkbox" id="ac-y"><span>I'm 18 or older and I agree to the terms of use.</span></label><div class="actions"><button class="btn ghost" data-act="signout" style="margin-right:auto">Sign out</button><button class="btn primary" data-act="acYes">Continue</button></div>`);
};
V26.acYes = async () => { if (!$("#ac-y").checked){ toast("Tick the box to go on"); return; } try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; closeSheet(); } catch (e){ toast(rpcMsg(e)); } };

/* ---------- passwords ---------- */
window.pwProblem = async (pw, email) => {
  if (pw.length < 10) return "Use at least 10 characters. Three or four random words work well.";
  const low = pw.toLowerCase(), who = (email || "").toLowerCase().split("@")[0]; if (who.length > 3 && low.includes(who) || /^(.)\1+$/.test(pw) || /phoenix ?wealth/.test(low)) return "That's too easy to guess. Choose something else.";
  try {   // only the first five characters of the scrambled password are sent; if the list can't be reached, carry on
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw)))].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(), c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
    const ask = headers => fetch("https://api.pwnedpasswords.com/range/" + h.slice(0, 5), { headers, signal: c.signal, referrerPolicy: "no-referrer" });
    const r = await ask({ "Add-Padding": "true" }).catch(e => { if (c.signal.aborted) throw e; return ask({}); }), x = r.ok ? await r.text() : ""; clearTimeout(t);   // the padding header hides the size of the answer; if a browser may not send it, ask without
    if (x.split("\n").some(l => { const [s, n] = l.trim().split(":"); return s === h.slice(5) && Number(n) > 0; })) return "This password has been in a data leak somewhere. Choose another one.";
  } catch (_) {}
  return "";
};

/* ---------- two-step login ---------- */
const factors = async () => ((await supaAuth("user", null, "GET", await freshToken())).factors || []).filter(f => f.factor_type === "totp");
const verify = async (fid, code) => { const t = await freshToken(), c = await supaAuth(`factors/${fid}/challenge`, {}, "POST", t); acceptSession(await supaAuth(`factors/${fid}/verify`, { challenge_id: c.id, code }, "POST", t)); };
const sixOf = el => (el?.value || "").replace(/\D/g, "").slice(0, 6), codeMsg = e => /invalid|expired|code/i.test(e.message) ? "That code isn't right. Wait for the next one and try again." : said(e.message);
window.acCodeView = () => `<div class="panel">${S.authMsg ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">${esc(S.authMsg)}</div>` : ""}
  <label class="f">Code from your authenticator app<input id="ac-c" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
  <div class="actions" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="acCode" ${S.authBusy ? "disabled" : ""}>${S.authBusy ? "One moment…" : "Continue"}</button></div>
  <p class="au-sw">Lost your codes? <button class="lnk" data-act="acWrite">Send a message</button> to have them reset, or <button class="lnk" data-act="signout">use another account</button>.</p></div>`;
V26.acCode = async () => {
  const c = sixOf($("#ac-c")); if (c.length < 6 || S.authBusy) return; S.authBusy = true; S.authMsg = ""; render();
  try { let last; const fs = (await factors()).filter(f => f.status === "verified"); if (!fs.length) throw new Error("Two-step login isn't on for this account. Sign in again."); for (const f of fs){ try { await verify(f.id, c); last = null; break; } catch (e){ last = e; } } if (last) throw last; }
  catch (e){ S.authBusy = false; S.authMsg = codeMsg(e); render(); $("#ac-c")?.focus(); return; }
  S.authBusy = false; S.needCode = false; S.mode = "loading"; render();
  try { if (dirty.size && S.prevUid === session.uid) await flush(); await supaLoad(); S.prevUid = null; S.mode = "cloud"; render(); acAsk(); } catch (e){ S.mode = e.status === 401 || !session ? "auth" : "unreachable"; render(); }
};
document.addEventListener("input", e => { if (e.target.id === "ac-c" && sixOf(e.target).length === 6) V26.acCode(); if (e.target.id === "ac-n" && sixOf(e.target).length === 6) V26.acOnOk(); });
V26.acOn = async () => {
  if (!canRpc()) return demoOnly();
  try {
    const t = await freshToken(), all = await factors(); for (const f of all) if (f.status !== "verified") await supaAuth("factors/" + f.id, null, "DELETE", t).catch(() => {});
    const f = await supaAuth("factors", { factor_type: "totp", friendly_name: "Phoenix " + new Date().toISOString().slice(0, 16), issuer: "Phoenix" }, "POST", t); S.fid = f.id;
    const q = f.totp.qr_code || "", src = q.startsWith("data:") ? q : "data:image/svg+xml;utf8," + encodeURIComponent(q);
    openSheet(`<h2>${all.some(x => x.status === "verified") ? "Add a second device" : "Turn on two-step login"}</h2><ol class="ac-steps"><li>Open an authenticator app. On an iPhone, the Passwords app does this. Google Authenticator and 1Password work too.</li><li>Add Phoenix: <a class="btn sm" href="${esc(f.totp.uri)}" style="margin:6px 0;display:inline-flex">Add on this device</a> or scan this with another one.</li></ol>
      <img class="ac-qr" alt="Square code to scan with an authenticator app" src="${esc(src)}"><details style="margin-bottom:14px"><summary class="muted small" style="min-height:32px;cursor:pointer">Type it in instead</summary><div class="ac-key">${esc(f.totp.secret)}</div></details>
      <label class="f">Now type the 6 numbers it shows<input id="ac-n" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
      <div class="actions"><button class="btn" data-act="cancel">Not now</button><button class="btn primary" data-act="acOnOk">Turn on</button></div>`);
  } catch (e){ toast(rpcMsg(e)); }
};
V26.acOnOk = async () => { const c = sixOf($("#ac-n")); if (c.length < 6){ toast("Type the 6 numbers"); return; } if (V26.acOnOk.busy) return; V26.acOnOk.busy = 1;
  try { await verify(S.fid, c); const n = (await factors()).filter(f => f.status === "verified").length; if (S.me) S.me.codes = n;
    openSheet(`<h2>${n > 1 ? "Second device added" : "Two-step login is on"}</h2><p>From now on, signing in asks for your password and a code. Your other devices were signed out.</p>${n > 1 ? "" : `<p><b>If you lose this phone,</b> you lose the codes. Add them on a second device now, or send a message later to have them reset.</p>`}<div class="actions">${n > 1 ? "" : `<button class="btn" data-act="acOn">Add a second device</button>`}<button class="btn primary" data-act="cancel">Done</button></div>`); }
  catch (e){ toast(codeMsg(e)); const i = $("#ac-n"); if (i){ i.value = ""; i.focus(); } } finally { V26.acOnOk.busy = 0; } };
V26.acOff = async () => { if (!confirm("Turn off two-step login? Your password alone will open your budget.")) return; try { const t = await freshToken(); for (const f of await factors()) await supaAuth("factors/" + f.id, null, "DELETE", t); if (S.me) S.me.codes = 0; toast("Two-step login is off"); V26.meOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.acOut = async () => { if (!canRpc()) return demoOnly(); if (!confirm("Sign out every other phone and computer?")) return; try { await supaAuth("logout?scope=others", {}, "POST", await freshToken()); toast("Your other devices are signed out"); } catch (e){ toast(rpcMsg(e)); } };
window.acMe = () => { const n = S.me?.codes || 0; return `<h3 style="margin-top:20px">Signing in</h3>
  <div class="pv-row"><span><b>Two-step login</b><span class="muted small"> · ${n ? `on${n > 1 ? `, ${n} devices` : ""}` : "ask for a code from your phone too"}</span></span>${n ? `<span class="row" style="gap:8px">${n < 2 ? `<button class="btn sm" data-act="acOn">Add device</button>` : ""}<button class="btn sm ghost" data-act="acOff">Turn off</button></span>` : `<button class="btn sm primary" data-act="acOn">Turn on</button>`}</div>
  <div class="pv-row"><span><b>Lost a phone?</b><span class="muted small"> · sign out everywhere else</span></span><button class="btn sm" data-act="acOut">Sign out others</button></div>`; };

/* ---------- space: what you use of what you have ---------- */
const mbs = n => { const m = n / 1048576; return m >= 10 ? String(Math.round(m)) : m < .05 ? "less than 0.1" : m.toLocaleString(locale(), { maximumFractionDigits: 1 }); };
const barCol = p => `var(${p >= 100 ? "--red" : p >= 80 ? "--brand" : "--accent"})`;
window.acSpace = () => { const demo = !canRpc(), u = demo ? 130000 : S.me?.used, m = demo ? 5242880 : S.me?.space; if (u == null || !m) return ""; const p = u / m * 100;
  return `<h3 style="margin-top:20px">Your space</h3><div class="ac-m"><div class="row between"><span>${mbs(u)} MB used</span><b>${mbs(m)} MB</b></div><div class="bar" role="img" aria-label="${Math.round(p)}% used"><i style="width:${Math.min(100, Math.max(1.5, p)).toFixed(1)}%;background:${barCol(p)}"></i></div>
  <p class="muted small" style="margin:8px 0 0">${p >= 100 ? "It's full, so new things can't be saved. Delete old budgets or trips, or " + mail + " to ask for more." : p >= 80 ? "Nearly full. Delete old budgets or trips, or " + mail + " to ask for more." : "Counts the budgets you own and the trips you made. Three years of purchases take about 0.1 MB, a trip photo about 0.2 MB."}</p></div>`; };
window.acFull = () => { if (S.fullTold && Date.now() - S.fullTold < 6e5) return; S.fullTold = Date.now(); const own = !S.plan || S.plan.role === "owner";
  openSheet(`<h2>${own ? "Your space is full" : "This budget's space is full"}</h2><p>Your last changes are on this screen but aren't saved. ${own ? "Delete an old budget or trip, or remove purchases you don't need, and they'll save by themselves." : "The person who owns this budget needs to make room, then they'll save by themselves."}</p><div class="actions">${own ? `<button class="btn" data-act="acWrite">Ask for more</button><button class="btn primary" data-act="meOpen">See my space</button>` : `<button class="btn primary" data-act="cancel">OK</button>`}</div>`); };

/* ---------- the service page: how full it is, how the backups are doing ---------- */
const kb = n => n > 1048576 ? (n / 1048576).toLocaleString(locale(), { maximumFractionDigits: n > 104857600 ? 0 : 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const when = d => { const x = new Date(d); return `${dateLabel(new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10))}, ${x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
const b64 = b => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }, un64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
V26.svOpen = async () => {
  let D; try { D = await rpc("pw_admin_status", {}); } catch (e){ toast(rpcMsg(e)); return; } S.sv = D; if (S.me) S.me.messages = (D.messages || []).length;
  const pc = D.db / D.db_max * 100, late = D.key && (!D.good || Date.now() - new Date(D.good) > 30 * 36e5) && Date.now() - new Date(D.key.at) > 30 * 36e5, bad = (D.runs || []).find(r => r.note);
  openSheet(`<h2>Service</h2>
    <div class="ac-m"><div class="row between"><b>Database</b><span>${kb(D.db)} of 500 MB</span></div><div class="bar" role="img" aria-label="${pc.toFixed(0)}% full"><i style="width:${Math.max(1, pc).toFixed(1)}%;background:var(${pc > 80 ? "--red" : pc > 60 ? "--brand" : "--accent"})"></i></div></div>
    <div class="pv-row" style="margin-bottom:12px"><span><b>${D.mb_each} MB for each person</b><span class="muted small"> · room for ${Math.floor(D.db_max / 1048576 / D.mb_each)} people if everyone filled it</span></span><button class="btn sm" data-act="svSpace" data-v="${D.mb_each}">Change</button></div>
    <p>${D.people} ${D.people === 1 ? "person" : "people"}, ${D.active} active in the last 30 days. ${D.plans} ${D.plans === 1 ? "budget" : "budgets"} and ${D.trips} ${D.trips === 1 ? "trip" : "trips"}.${D.others ? ` ${D.others} old ${D.others === 1 ? "account" : "accounts"} without access.` : ""}</p>
    <p class="muted small">Monthly traffic isn't visible from here. Supabase shows it under Usage; the free plan includes 5 GB for all your projects together.</p>
    ${(D.messages || []).length ? `<h3 style="margin-top:20px">Messages</h3>${D.messages.map(m => `<div class="td"><p><span class="muted small">${esc(m.email)}, ${esc(when(m.at))}</span><br><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.body)}</span></p><div class="row" style="gap:8px"><a class="btn sm primary" href="mailto:${encodeURIComponent(m.email)}?subject=Phoenix">Answer</a><button class="btn sm" data-act="svDone" data-id="${esc(m.id)}">Done</button></div></div>`).join("")}` : ""}
    <h3 style="margin-top:20px">Backups</h3>
    ${!D.key ? `<p>A locked copy of everything, every night, kept outside the database. Only your key opens it, so nobody else can read it.</p><div class="actions" style="justify-content:flex-start"><button class="btn primary" data-act="svKey">Set up backups</button></div>`
    : `${late ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">The last night's copy is missing.${bad ? ` ${esc(bad.note)}.` : ""}</div>` : ""}<p>${D.good ? `Last good copy: <b>${esc(when(D.good))}</b>${D.runs?.[0]?.bytes ? `, ${kb(D.runs.find(r => r.stored_at)?.bytes || 0)}` : ""}. ${D.kept} ${D.kept === 1 ? "copy" : "copies"} from the last 30 days.` : "The first copy is made tonight."}</p>
      <p class="muted small">Every copy is opened, put back into empty tables and compared row by row before it counts as good. It opens with your key ${esc(D.key.print.slice(0, 4) + " " + D.key.print.slice(4))}.</p>
      <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svNow">${D.good ? "Try one now" : "Make the first one now"}</button>${D.good ? `<button class="btn" data-act="svTest">Check it with my key</button><button class="btn" data-act="svSave">Save a copy here</button>` : ""}<button class="btn ghost" data-act="svKey">New key</button></div>`}
    <div class="actions"><button class="btn" data-act="cancel">Close</button></div>`);
};
V26.svDone = async id => { try { await rpc("pw_admin_done", { p_id: id }); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svSpace = (id, v) => promptSheet("Space for each person", "MB for each person (the whole database has 500)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 1 && m <= 500)){ toast("Choose between 1 and 500 MB"); return V26.svOpen(); } try { await rpc("pw_admin_space", { p_mb: m }); } catch (e){ toast(rpcMsg(e)); } V26.svOpen(); });
V26.adSpace = (id, v) => promptSheet(`Space for ${id}`, "MB for this person (0 gives them the usual amount)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 0 && m <= 500)){ toast("Choose between 0 and 500 MB"); return V26.adOpen(); } try { await rpc("pw_admin_set", { p_email: id, p_action: "mb:" + m }); toast("Saved"); } catch (e){ toast(rpcMsg(e)); } V26.adOpen(); });
window.adUse = p => p.used == null ? "" : `, ${mbs(p.used)} of ${p.space} MB`;
V26.svKey = async () => {
  if (S.sv?.key && !confirm("Make a new key? Keep the old one too: it still opens the copies made so far.")) return;
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), j = await crypto.subtle.exportKey("jwk", kp.privateKey), raw = new Uint8Array([...un64(j.d), ...un64(j.x), ...un64(j.y)]);
  const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", raw.slice(32)))].slice(0, 4).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(); S.newKey = { text: "PWK1-" + b64(raw), pub: { kty: "EC", crv: "P-256", x: j.x, y: j.y }, print };
  openSheet(`<h2>Your backup key</h2><p>This opens your backups, and nothing else does. It was made on this device and isn't sent anywhere. <b>If you lose it, nobody can open them.</b></p><div class="ac-key" id="sv-k">${S.newKey.text}</div>
    <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svCopy">Copy</button><button class="btn" data-act="svFile">Save as a file</button></div>
    <label class="f">Save it in your password manager. Then paste it back here to be sure<input id="sv-p" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label>
    <div class="actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="svKeyOk">Use this key</button></div>`);
};
V26.svCopy = async () => { try { await navigator.clipboard.writeText(S.newKey.text); toast("Copied"); } catch (_) { toast("Select the key and copy it"); } };
const save = (name, body) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body])); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
V26.svFile = () => save(`Phoenix backup key ${S.newKey.print}.txt`, `Phoenix backup key ${S.newKey.print}, made ${today()}\nOpens the locked backup copies. Keep it private, and don't lose it.\n\n${S.newKey.text}\n`);
V26.svKeyOk = async () => { if ($("#sv-p").value.replace(/\s/g, "") !== S.newKey.text){ toast("That isn't the same key. Paste it from where you saved it."); return; } try { await rpc("pw_backup_key_set", { p_pub: S.newKey.pub, p_print: S.newKey.print }); S.newKey = null; toast("Backups are set up"); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svNow = async (id, v, e, el) => { if (el) { el.disabled = true; el.textContent = "Making it…"; } const was = S.sv?.good; let ok = false, none = false; try { const r = await fetch("api/backup"); ok = r.ok; none = r.status === 503; } catch (_) {} await V26.svOpen(); toast(none ? "The storage for backups isn't there yet. It has to be made at Vercel first." : !ok ? "It didn't work. Try again in a few minutes." : S.sv.good === was ? "Today's copy is already there" : "Copy made and checked"); };
const latest = async () => { const r = await fetch("api/backup?latest=1", { headers: { Authorization: "Bearer " + await freshToken() } }); if (!r.ok) throw new Error(r.status === 404 ? "There's no copy yet" : "Couldn't get the copy. Try again later."); return new Uint8Array(await r.arrayBuffer()); };
const part = f => { if (new TextDecoder().decode(f.slice(0, 4)) !== "PWB1") throw new Error("That isn't a Phoenix backup"); const n = new DataView(f.buffer, f.byteOffset).getUint32(4), head = f.slice(8, 8 + n); return { head, about: JSON.parse(new TextDecoder().decode(head)), body: f.slice(8 + n) }; };
/* same steps as supabase/functions/wealth-backup/seal.ts */
window.acUnlock = async (file, keyText) => {
  const m = keyText.replace(/\s+/g, "").match(/PWK1-([A-Za-z0-9_-]{128})/); if (!m) throw new Error("That isn't a backup key"); const raw = un64(m[1]), [d, x, y] = [0, 32, 64].map(i => b64(raw.slice(i, i + 32))), { head, about, body } = part(file), C = { name: "ECDH", namedCurve: "P-256" };
  const priv = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d, x, y }, C, false, ["deriveBits"]), pub = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", ...about.epk }, C, false, []);
  const k = await crypto.subtle.importKey("raw", await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256), "HKDF", false, ["deriveKey"]), key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: un64(about.salt), info: new TextEncoder().encode("phoenix-wealth-backup") }, k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let z; try { z = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(about.iv), additionalData: head }, key, body); } catch (_) { throw new Error("This key doesn't open this copy"); }
  return { about, data: JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).text()) };
};
V26.svTest = () => openSheet(`<h2>Check it with your key</h2><p>This gets the newest copy and opens it here, on this device, to prove your key works.</p><label class="f">Your backup key<input id="sv-t" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label><div id="sv-r" role="status"></div><div class="actions"><button class="btn" data-act="svOpen">Back</button><button class="btn primary" data-act="svTestGo">Open the copy</button></div>`);
V26.svTestGo = async () => { const out = $("#sv-r"); out.innerHTML = `<p class="muted">Opening…</p>`; try { const { data } = await acUnlock(await latest(), $("#sv-t").value), T = data.tables, tx = T["wealth.docs"].filter(d => d.doc_id.startsWith("tx-")).reduce((n, d) => n + (d.body.list || []).length, 0); $("#sv-t").value = "";
    out.innerHTML = `<div class="banner gold"><span><b>Your key works.</b> The copy from ${esc(when(data.at))} has ${T["auth.users"].length} accounts, ${T["wealth.plans"].length} ${T["wealth.plans"].length === 1 ? "budget" : "budgets"}, ${tx.toLocaleString(locale())} transactions and ${T["wealth.trips"].length} ${T["wealth.trips"].length === 1 ? "trip" : "trips"}.</span></div>`; }
  catch (e){ out.innerHTML = `<div class="banner" style="background:var(--redBg);border-color:transparent">${esc(rpcMsg(e))}.</div>`; } };
V26.svSave = async () => { try { const f = await latest(); save(`Phoenix ${part(f).about.at.slice(0, 10)}.pwbackup`, f); } catch (e){ toast(rpcMsg(e)); } };
V26.adCodes = async id => { if (!confirm(`Reset two-step login for ${id}? Do this only if you're sure it's really them asking. They'll sign in with just their password.`)) return; try { await rpc("pw_admin_set", { p_email: id, p_action: "codes_off" }); toast("Reset. They can sign in with their password."); V26.adOpen(); } catch (e){ toast(rpcMsg(e)); } };
})();
