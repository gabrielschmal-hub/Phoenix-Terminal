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
window.acLinks = () => `<div class="ac-leg">${lnk("privacy", "Informativa sulla privacy")}${lnk("terms", "Condizioni d’uso")}</div>`;

/* ---------- the two documents ---------- */
const mail = MAIL ? `scrivi a <a href="mailto:${MAIL}">${MAIL}</a>` : `<button type="button" class="lnk" data-act="acWrite">invia un messaggio</button>`;
const DOC = {
  privacy: ["Informativa sulla privacy", `<p>Qui trovi cosa conserva Phoenix su di te, perché, e cosa puoi fare.</p>
<h3>Chi è responsabile</h3><p>${WHO || "Phoenix è in beta e gestito privatamente dall’Italia."} Per qualsiasi cosa sui tuoi dati, ${mail}. Riceverai una risposta per e-mail.</p>
<h3>Cosa viene conservato, e perché</h3><ul>
<li><b>Il tuo account:</b> nome, e-mail, una forma illeggibile della password, quando hai fatto l’accesso, e da quale dispositivo e indirizzo internet. Serve per far entrare te e tenere fuori gli altri.</li>
<li><b>Il tuo budget:</b> conti, importi, acquisti, categorie, obiettivi e note che scrivi o importi. Serve per darti l’app. Lascia fuori quello che non vuoi conservare, come dettagli sulla salute in una nota.</li>
<li><b>Acquisti da Apple Pay, se li attivi:</b> il negozio, l’importo, il nome della carta e l’ora, inviati dal tuo iPhone. Escono dalla lista d’attesa quando li aggiungi al budget, o dopo 60 giorni.</li>
<li><b>Viaggi:</b> i nomi delle persone di un viaggio e quello che ognuna ha pagato. Se un amico ha aggiunto il tuo nome a un viaggio, è così che lo abbiamo. Se aggiungi una tua foto a un viaggio, ne conserviamo una copia più piccola. Viene creata sul tuo dispositivo e non contiene dove e quando la foto è stata scattata.</li>
<li><b>Foto dei conti,</b> solo se ne scatti una: la foto viene letta una volta per ricavare l’elenco delle voci e poi non c’è più. Phoenix conserva le voci e chi le ha prese, mai la foto. Un conto può mostrare una parte del numero di una carta: coprila, se preferisci non inviarla.</li>
<li><b>Richieste di entrare e messaggi:</b> il nome, l’e-mail e il testo che invii.</li>
<li><b>Registri di sicurezza:</b> chi ha avuto accesso a un budget e quando. Si conservano per un anno.</li>
<li><b>Notifiche,</b> solo se le attivi: un indirizzo che il telefono o il browser fornisce per questo scopo, e i viaggi e i budget di cui vuoi avere notizie. I promemoria che mandi agli altri vengono eliminati dopo 30 giorni.</li></ul>
<p>In termini legali: account, budget e viaggi si usano per fornire il servizio che hai chiesto (GDPR, articolo 6.1.b). I registri di sicurezza, le richieste e i nomi degli amici in un viaggio si basano sul legittimo interesse a gestire un’app sicura e utilizzabile (6.1.f). Le notifiche si basano sul tuo consenso (6.1.a), che puoi revocare nelle Impostazioni.</p>
<p>Niente viene venduto, usato per la pubblicità o usato per prendere decisioni automatiche su di te. Non ci sono tracciamento né cookie. Il browser conserva il tuo accesso, alcune scelte di visualizzazione e una copia del budget, così Phoenix si apre senza connessione. Quando esci, l’accesso e la copia vengono cancellati. Puoi disattivare la copia nelle Impostazioni.</p>
<h3>Chi può vederli</h3><ul>
<li>Le persone con cui condividi un budget o un viaggio. Chi ha il link privato di un viaggio può vedere quel viaggio.</li>
<li><b>Supabase</b> conserva i dati a Francoforte, in Germania. Le sue società a Singapore e negli Stati Uniti possono essere coinvolte nella gestione del servizio, secondo le clausole contrattuali tipo della Commissione europea.</li>
<li><b>Vercel</b>, negli Stati Uniti, invia le pagine al tuo browser, quindi vede il tuo indirizzo internet. Conserva anche copie di sicurezza bloccate che non può aprire, e passa la foto di un conto a Google senza conservarla.</li>
<li><b>Google</b> legge la foto di un conto quando ne scatti una, sui suoi server nell’Unione Europea. Non la usa per addestrare i suoi modelli.</li>
<li>Apple, Google o Mozilla trasportano le notifiche, che sono cifrate durante il percorso.</li>
<li>Quando scegli una password, cinque caratteri della sua forma cifrata vengono confrontati con l’elenco pubblico delle password trapelate su haveibeenpwned.com. La password non lascia mai il tuo dispositivo.</li>
<li>Chi gestisce Phoenix vede il tuo nome, la tua e-mail, quando hai usato l’app l’ultima volta e quanto spazio occupi. Si occupa del database e tecnicamente potrebbe arrivare al contenuto. L’app non offre nessuna schermata per vedere i tuoi soldi, e guarda solo se sei tu a chiedere di sistemare qualcosa.</li></ul>
<h3>Per quanto tempo</h3><p>Finché hai un account. Quando lo elimini, i tuoi dati spariscono subito e dai backup entro 30 giorni. Anche i viaggi e le spese rimossi spariscono dopo 30 giorni. La foto di un viaggio sparisce subito quando la cambi, o insieme al tuo account. Le richieste rifiutate e i messaggi a cui è stato risposto vengono eliminati dopo 90 giorni. Se non accedi per due anni, ti scriviamo prima di eliminare l’account.</p>
<h3>I tuoi diritti</h3><p>Puoi vedere, correggere, scaricare, trasferire, limitare o eliminare i tuoi dati, e opporti al loro uso. Quasi tutto si fa in Il tuo account; per il resto, ${mail}. Riceverai una risposta entro un mese. Se non ti soddisfa, puoi fare reclamo al <a href="https://www.garanteprivacy.it" target="_blank" rel="noopener">Garante per la protezione dei dati personali</a>, o all’autorità del paese in cui vivi.</p>
<p class="muted small">Versione del 26 dicembre 2026. Se cambia qualcosa di importante, l’app te lo dice prima che entri in vigore.</p>`],
  terms: ["Condizioni d’uso", `<p>Phoenix è un’app gratuita per il budget, in beta e gestita privatamente. Usandola, accetti queste condizioni.</p>
<h3>Il tuo account</h3><p>Devi avere almeno 18 anni. L’account è solo tuo: non condividere la password. Se pensi che qualcuno sia entrato, cambiala e disconnetti gli altri dispositivi.</p>
<h3>Non è consulenza finanziaria</h3><p>L’app fa i conti con i numeri che le dai. Previsioni, obiettivi e suggerimenti sono stime. Non sono consulenza finanziaria, fiscale o legale, e le decisioni sono tue. L’app non può muovere i tuoi soldi.</p>
<h3>Condivisione</h3><p>Chi aggiungi a un budget lo vede tutto. Chi ha il link di un viaggio vede quel viaggio e la sua foto. Aggiungi dati o foto di altre persone solo se a loro sta bene.</p>
<h3>Cosa aspettarsi</h3><p>Phoenix è in beta e viene offerto così com’è. Può avere errori, essere offline, cambiare o chiudere. Se dovesse chiudere, avrai almeno 30 giorni per scaricare i tuoi dati, salvo che qualcosa fuori dal nostro controllo lo renda impossibile. Tieni una tua copia di tutto ciò che è importante: puoi scaricare tutto in Il tuo account.</p>
<h3>Uso corretto</h3><p>Non cercare di arrivare ai dati di altri, non sovraccaricare l’app e non usarla per qualcosa di illegale. Un account che lo fa può essere chiuso. Ogni account ha uno spazio limitato, indicato in Il tuo account. Puoi andartene quando vuoi.</p>
<h3>Responsabilità</h3><p>Dato che l’app è gratuita, non rispondiamo di perdite dovute all’aver fatto affidamento sui suoi numeri o al fatto che non fosse disponibile, nei limiti consentiti dalla legge. Niente qui limita la responsabilità per dolo o colpa grave, né i diritti che la legge ti dà come consumatore.</p>
<h3>Legge</h3><p>Si applica la legge italiana. Se sei un consumatore e vivi in un altro paese dell’UE, le tutele previste dalla legge di quel paese restano tue.</p>
<p class="muted small">Versione del 26 dicembre 2026. Una domanda? ${mail.replace("invia un messaggio", "Invia un messaggio").replace("scrivi a", "Scrivi a")}.</p>`] };
V26.acLegal = (id, v, e) => { if (e) e.preventDefault(); const d = DOC[v] || DOC.privacy; openSheet(`<article class="ac-doc"><h2 tabindex="-1">${d[0]}</h2>${d[1]}</article><div class="actions" style="justify-content:space-between">${v === "terms" ? lnk("privacy", "Informativa sulla privacy") : lnk("terms", "Condizioni d’uso")}<button class="btn primary" data-act="cancel">Chiudi</button></div>`, null, { wide: true }); };
window.acHash = () => { const h = location.hash.slice(1); if (h !== "privacy" && h !== "terms" && h !== "write") return false; history.replaceState(null, "", location.pathname + location.search); setTimeout(() => h === "write" ? V26.acWrite() : V26.acLegal(null, h), 60); return true; };
/* a message to whoever runs the service: from an account it carries that e-mail, otherwise it asks for one */
V26.acWrite = () => { if (BACKEND === "demo") return demoOnly(); openSheet(`<h2>Invia un messaggio</h2><p>Arriva a chi gestisce Phoenix. La risposta arriva ${session?.email ? `a <b>${esc(session.email)}</b>` : "per e-mail"}.</p>${session?.email ? "" : `<label class="f">La tua e-mail<input id="aw-e" type="email" inputmode="email" autocomplete="email" placeholder="nome@example.com"></label>`}
  <label class="f">Messaggio<textarea id="aw-t" rows="5" maxlength="2000"></textarea></label><div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="acWriteGo">Invia</button></div>`); };
V26.acWriteGo = async (id, v, e, el) => { const t = $("#aw-t").value.trim(), m = $("#aw-e")?.value.trim(); if (m != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)){ toast("Inserisci la tua e-mail"); return; } if (!t){ toast("Prima scrivi un messaggio"); return; }
  el.disabled = true; try { const h = { apikey: SUPA.key, "Content-Type": "application/json" }; if (session) h.Authorization = "Bearer " + await freshToken(); const q = await fetch(SUPA.url + "/rest/v1/rpc/pw_message", { method: "POST", headers: h, body: JSON.stringify({ p_text: t, p_email: m || null }) }); if (!q.ok) throw new Error(said((await q.json().catch(() => ({}))).message) || "Non è partito. Riprova."); closeSheet(); toast("Inviato"); } catch (x){ el.disabled = false; toast(rpcMsg(x)); } };
/* asked once per version: accounts made before the terms existed, by e-mail link, or when they change. The person who wrote them isn't asked. */
window.acAsk = async () => {
  if (!canRpc() || !S.me || S.me.admin || !("accepted" in S.me) || (S.me.accepted || "") >= LEGAL) return;
  if (S.termsOk){ S.termsOk = false; try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; return; } catch (_) {} }
  openSheet(`<h2>${S.me.accepted ? "Le condizioni sono cambiate" : "Prima di continuare"}</h2><p>Due pagine brevi spiegano cos’è Phoenix e cosa conserva su di te.</p>${acLinks()}<label class="ac-ok" style="margin-top:14px"><input type="checkbox" id="ac-y"><span>Ho almeno 18 anni e accetto le condizioni d’uso.</span></label><div class="actions"><button class="btn ghost" data-act="signout" style="margin-right:auto">Esci</button><button class="btn primary" data-act="acYes">Continua</button></div>`);
};
V26.acYes = async () => { if (!$("#ac-y").checked){ toast("Spunta la casella per continuare"); return; } try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; closeSheet(); } catch (e){ toast(rpcMsg(e)); } };

/* ---------- passwords ---------- */
window.pwProblem = async (pw, email) => {
  if (pw.length < 10) return "Usa almeno 10 caratteri. Tre o quattro parole a caso vanno bene.";
  const low = pw.toLowerCase(), who = (email || "").toLowerCase().split("@")[0]; if (who.length > 3 && low.includes(who) || /^(.)\1+$/.test(pw) || /phoenix ?wealth/.test(low)) return "È troppo facile da indovinare. Scegline un’altra.";
  try {   // only the first five characters of the scrambled password are sent; if the list can't be reached, carry on
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw)))].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(), c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
    const ask = headers => fetch("https://api.pwnedpasswords.com/range/" + h.slice(0, 5), { headers, signal: c.signal, referrerPolicy: "no-referrer" });
    const r = await ask({ "Add-Padding": "true" }).catch(e => { if (c.signal.aborted) throw e; return ask({}); }), x = r.ok ? await r.text() : ""; clearTimeout(t);   // the padding header hides the size of the answer; if a browser may not send it, ask without
    if (x.split("\n").some(l => { const [s, n] = l.trim().split(":"); return s === h.slice(5) && Number(n) > 0; })) return "Questa password è già finita in una fuga di dati. Scegline un’altra.";
  } catch (_) {}
  return "";
};

/* ---------- two-step login ---------- */
const factors = async () => ((await supaAuth("user", null, "GET", await freshToken())).factors || []).filter(f => f.factor_type === "totp");
const verify = async (fid, code) => { const t = await freshToken(), c = await supaAuth(`factors/${fid}/challenge`, {}, "POST", t); acceptSession(await supaAuth(`factors/${fid}/verify`, { challenge_id: c.id, code }, "POST", t)); };
const sixOf = el => (el?.value || "").replace(/\D/g, "").slice(0, 6), codeMsg = e => /invalid|expired|code/i.test(e.message) ? "Il codice non è giusto. Aspetta il prossimo e riprova." : said(e.message);
window.acCodeView = () => `<div class="panel">${S.authMsg ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">${esc(S.authMsg)}</div>` : ""}
  <label class="f">Codice dalla tua app di autenticazione<input id="ac-c" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
  <div class="actions" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="acCode" ${S.authBusy ? "disabled" : ""}>${S.authBusy ? "Un momento…" : "Continua"}</button></div>
  <p class="au-sw">Hai perso i codici? <button class="lnk" data-act="acWrite">Invia un messaggio</button> per farli reimpostare, o <button class="lnk" data-act="signout">usa un altro account</button>.</p></div>`;
V26.acCode = async () => {
  const c = sixOf($("#ac-c")); if (c.length < 6 || S.authBusy) return; S.authBusy = true; S.authMsg = ""; render();
  try { let last; const fs = (await factors()).filter(f => f.status === "verified"); if (!fs.length) throw new Error("La verifica in due passaggi non è attiva per questo account. Accedi di nuovo."); for (const f of fs){ try { await verify(f.id, c); last = null; break; } catch (e){ last = e; } } if (last) throw last; }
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
    openSheet(`<h2>${all.some(x => x.status === "verified") ? "Aggiungi un secondo dispositivo" : "Attiva la verifica in due passaggi"}</h2><ol class="ac-steps"><li>Apri un’app di autenticazione. Su iPhone lo fa l’app Password. Vanno bene anche Google Authenticator e 1Password.</li><li>Aggiungi Phoenix: <a class="btn sm" href="${esc(f.totp.uri)}" style="margin:6px 0;display:inline-flex">Aggiungi su questo dispositivo</a> o inquadra questo con un altro.</li></ol>
      <img class="ac-qr" alt="Codice quadrato da inquadrare con un’app di autenticazione" src="${esc(src)}"><details style="margin-bottom:14px"><summary class="muted small" style="min-height:32px;cursor:pointer">Oppure scrivilo a mano</summary><div class="ac-key">${esc(f.totp.secret)}</div></details>
      <label class="f">Ora scrivi i 6 numeri che mostra<input id="ac-n" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
      <div class="actions"><button class="btn" data-act="cancel">Non ora</button><button class="btn primary" data-act="acOnOk">Attiva</button></div>`);
  } catch (e){ toast(rpcMsg(e)); }
};
V26.acOnOk = async () => { const c = sixOf($("#ac-n")); if (c.length < 6){ toast("Scrivi i 6 numeri"); return; } if (V26.acOnOk.busy) return; V26.acOnOk.busy = 1;
  try { await verify(S.fid, c); const n = (await factors()).filter(f => f.status === "verified").length; if (S.me) S.me.codes = n;
    openSheet(`<h2>${n > 1 ? "Secondo dispositivo aggiunto" : "La verifica in due passaggi è attiva"}</h2><p>D’ora in poi per accedere servono la password e un codice. Gli altri dispositivi sono stati disconnessi.</p>${n > 1 ? "" : `<p><b>Se perdi questo telefono,</b> perdi i codici. Aggiungili ora su un secondo dispositivo, o invia un messaggio più avanti per farli reimpostare.</p>`}<div class="actions">${n > 1 ? "" : `<button class="btn" data-act="acOn">Aggiungi un secondo dispositivo</button>`}<button class="btn primary" data-act="cancel">Fatto</button></div>`); }
  catch (e){ toast(codeMsg(e)); const i = $("#ac-n"); if (i){ i.value = ""; i.focus(); } } finally { V26.acOnOk.busy = 0; } };
V26.acOff = async () => { if (!confirm("Disattivare la verifica in due passaggi? Basterà la password per aprire il tuo budget.")) return; try { const t = await freshToken(); for (const f of await factors()) await supaAuth("factors/" + f.id, null, "DELETE", t); if (S.me) S.me.codes = 0; toast("La verifica in due passaggi è disattivata"); V26.meOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.acOut = async () => { if (!canRpc()) return demoOnly(); if (!confirm("Disconnettere tutti gli altri telefoni e computer?")) return; try { await supaAuth("logout?scope=others", {}, "POST", await freshToken()); toast("Gli altri dispositivi sono stati disconnessi"); } catch (e){ toast(rpcMsg(e)); } };
window.acMe = () => { const n = S.me?.codes || 0; return `<h3 style="margin-top:20px">Accesso</h3>
  <div class="pv-row"><span><b>Verifica in due passaggi</b><span class="muted small"> · ${n ? `attiva${n > 1 ? `, ${n} dispositivi` : ""}` : "chiede anche un codice dal telefono"}</span></span>${n ? `<span class="row" style="gap:8px">${n < 2 ? `<button class="btn sm" data-act="acOn">Aggiungi dispositivo</button>` : ""}<button class="btn sm ghost" data-act="acOff">Disattiva</button></span>` : `<button class="btn sm primary" data-act="acOn">Attiva</button>`}</div>
  <div class="pv-row"><span><b>Hai perso un telefono?</b><span class="muted small"> · disconnetti tutti gli altri</span></span><button class="btn sm" data-act="acOut">Disconnetti gli altri</button></div>`; };

/* ---------- space: what you use of what you have ---------- */
const mbs = n => { const m = n / 1048576; return m >= 10 ? String(Math.round(m)) : m < .05 ? "meno di 0,1" : m.toLocaleString(locale(), { maximumFractionDigits: 1 }); };
const barCol = p => `var(${p >= 100 ? "--red" : p >= 80 ? "--brand" : "--accent"})`;
window.acSpace = () => { const demo = !canRpc(), u = demo ? 130000 : S.me?.used, m = demo ? 5242880 : S.me?.space; if (u == null || !m) return ""; const p = u / m * 100;
  return `<h3 style="margin-top:20px">Il tuo spazio</h3><div class="ac-m"><div class="row between"><span>${mbs(u)} MB usati</span><b>${mbs(m)} MB</b></div><div class="bar" role="img" aria-label="${Math.round(p)}% usato"><i style="width:${Math.min(100, Math.max(1.5, p)).toFixed(1)}%;background:${barCol(p)}"></i></div>
  <p class="muted small" style="margin:8px 0 0">${p >= 100 ? "È pieno, quindi non si può salvare niente di nuovo. Elimina vecchi budget o viaggi, oppure " + mail + " per averne altro." : p >= 80 ? "Quasi pieno. Elimina vecchi budget o viaggi, oppure " + mail + " per averne altro." : "Conta i budget di cui sei proprietario e i viaggi che hai creato. Tre anni di acquisti occupano circa 0,1 MB, la foto di un viaggio circa 0,2 MB."}</p></div>`; };
window.acFull = () => { if (S.fullTold && Date.now() - S.fullTold < 6e5) return; S.fullTold = Date.now(); const own = !S.plan || S.plan.role === "owner";
  openSheet(`<h2>${own ? "Il tuo spazio è pieno" : "Lo spazio di questo budget è pieno"}</h2><p>Le ultime modifiche sono su questo schermo ma non sono salvate. ${own ? "Elimina un vecchio budget o viaggio, o togli gli acquisti che non ti servono, e si salveranno da sole." : "Il proprietario di questo budget deve fare spazio, poi si salveranno da sole."}</p><div class="actions">${own ? `<button class="btn" data-act="acWrite">Chiedine altro</button><button class="btn primary" data-act="meOpen">Vedi il mio spazio</button>` : `<button class="btn primary" data-act="cancel">OK</button>`}</div>`); };

/* ---------- the service page: how full it is, how the backups are doing ---------- */
const kb = n => n > 1048576 ? (n / 1048576).toLocaleString(locale(), { maximumFractionDigits: n > 104857600 ? 0 : 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const when = d => { const x = new Date(d); return `${dateLabel(new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10))}, ${x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
const b64 = b => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }, un64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
V26.svOpen = async () => {
  let D; try { D = await rpc("pw_admin_status", {}); } catch (e){ toast(rpcMsg(e)); return; } S.sv = D; if (S.me) S.me.messages = (D.messages || []).length;
  const pc = D.db / D.db_max * 100, late = D.key && (!D.good || Date.now() - new Date(D.good) > 30 * 36e5) && Date.now() - new Date(D.key.at) > 30 * 36e5, bad = (D.runs || []).find(r => r.note);
  openSheet(`<h2>Servizio</h2>
    <div class="ac-m"><div class="row between"><b>Database</b><span>${kb(D.db)} di 500 MB</span></div><div class="bar" role="img" aria-label="${pc.toFixed(0)}% pieno"><i style="width:${Math.max(1, pc).toFixed(1)}%;background:var(${pc > 80 ? "--red" : pc > 60 ? "--brand" : "--accent"})"></i></div></div>
    <div class="pv-row" style="margin-bottom:12px"><span><b>${D.mb_each} MB a persona</b><span class="muted small"> · spazio per ${Math.floor(D.db_max / 1048576 / D.mb_each)} persone se tutte lo riempissero</span></span><button class="btn sm" data-act="svSpace" data-v="${D.mb_each}">Variazione</button></div>
    <p>${D.people} ${D.people === 1 ? "persona" : "persone"}, ${D.active} attive negli ultimi 30 giorni. ${D.plans} ${D.plans === 1 ? "budget" : "budget"} e ${D.trips} ${D.trips === 1 ? "viaggio" : "viaggi"}.${D.others ? ` ${D.others === 1 ? `${D.others} vecchio account` : `${D.others} vecchi account`} senza accesso.` : ""}</p>
    <p class="muted small">Il traffico mensile da qui non si vede. Supabase lo mostra in Usage; il piano gratuito include 5 GB per tutti i tuoi progetti insieme.</p>
    ${(D.messages || []).length ? `<h3 style="margin-top:20px">Messaggi</h3>${D.messages.map(m => `<div class="td"><p><span class="muted small">${esc(m.email)}, ${esc(when(m.at))}</span><br><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.body)}</span></p><div class="row" style="gap:8px"><a class="btn sm primary" href="mailto:${encodeURIComponent(m.email)}?subject=Phoenix">Rispondi</a><button class="btn sm" data-act="svDone" data-id="${esc(m.id)}">Fatto</button></div></div>`).join("")}` : ""}
    <h3 style="margin-top:20px">Backup</h3>
    ${!D.key ? `<p>Una copia cifrata di tutto, ogni notte, fuori dal database. Si apre solo con la tua chiave, quindi nessun altro può leggerla.</p><div class="actions" style="justify-content:flex-start"><button class="btn primary" data-act="svKey">Configura i backup</button></div>`
    : `${late ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">Manca la copia dell’ultima notte.${bad ? ` ${esc(bad.note)}.` : ""}</div>` : ""}<p>${D.good ? `Ultima copia buona: <b>${esc(when(D.good))}</b>${D.runs?.[0]?.bytes ? `, ${kb(D.runs.find(r => r.stored_at)?.bytes || 0)}` : ""}. ${D.kept} ${D.kept === 1 ? "copia" : "copie"} degli ultimi 30 giorni.` : "La prima copia si fa stanotte."}</p>
      <p class="muted small">Ogni copia viene aperta, rimessa in tabelle vuote e confrontata riga per riga prima di essere considerata buona. Si apre con la tua chiave ${esc(D.key.print.slice(0, 4) + " " + D.key.print.slice(4))}.</p>
      <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svNow">${D.good ? "Provane una ora" : "Fai ora la prima"}</button>${D.good ? `<button class="btn" data-act="svTest">Controllala con la mia chiave</button><button class="btn" data-act="svSave">Salva una copia qui</button>` : ""}<button class="btn ghost" data-act="svKey">Nuova chiave</button></div>`}
    <div class="actions"><button class="btn" data-act="cancel">Chiudi</button></div>`);
};
V26.svDone = async id => { try { await rpc("pw_admin_done", { p_id: id }); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svSpace = (id, v) => promptSheet("Spazio per ogni persona", "MB per ogni persona (tutto il database ne ha 500)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 1 && m <= 500)){ toast("Scegli tra 1 e 500 MB"); return V26.svOpen(); } try { await rpc("pw_admin_space", { p_mb: m }); } catch (e){ toast(rpcMsg(e)); } V26.svOpen(); });
V26.adSpace = (id, v) => promptSheet(`Spazio per ${id}`, "MB per questa persona (0 le dà la quantità normale)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 0 && m <= 500)){ toast("Scegli tra 0 e 500 MB"); return V26.adOpen(); } try { await rpc("pw_admin_set", { p_email: id, p_action: "mb:" + m }); toast("Salvato"); } catch (e){ toast(rpcMsg(e)); } V26.adOpen(); });
window.adUse = p => p.used == null ? "" : `, ${mbs(p.used)} di ${p.space} MB`;
V26.svKey = async () => {
  if (S.sv?.key && !confirm("Creare una nuova chiave? Conserva anche quella vecchia: apre ancora le copie fatte finora.")) return;
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), j = await crypto.subtle.exportKey("jwk", kp.privateKey), raw = new Uint8Array([...un64(j.d), ...un64(j.x), ...un64(j.y)]);
  const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", raw.slice(32)))].slice(0, 4).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(); S.newKey = { text: "PWK1-" + b64(raw), pub: { kty: "EC", crv: "P-256", x: j.x, y: j.y }, print };
  openSheet(`<h2>La chiave dei tuoi backup</h2><p>Questa apre i tuoi backup, e nient’altro lo fa. È stata creata su questo dispositivo e non viene inviata da nessuna parte. <b>Se la perdi, nessuno può aprirli.</b></p><div class="ac-key" id="sv-k">${S.newKey.text}</div>
    <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svCopy">Copia</button><button class="btn" data-act="svFile">Salva come file</button></div>
    <label class="f">Salvala nel tuo gestore di password. Poi incollala di nuovo qui, per sicurezza<input id="sv-p" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label>
    <div class="actions"><button class="btn" data-act="cancel">Annulla</button><button class="btn primary" data-act="svKeyOk">Usa questa chiave</button></div>`);
};
V26.svCopy = async () => { try { await navigator.clipboard.writeText(S.newKey.text); toast("Copiato"); } catch (_) { toast("Seleziona la chiave e copiala"); } };
const save = (name, body) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body])); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
V26.svFile = () => save(`Chiave dei backup di Phoenix ${S.newKey.print}.txt`, `Chiave dei backup di Phoenix ${S.newKey.print}, creata il ${today()}
Apre le copie di backup cifrate. Tienila privata e non perderla.

${S.newKey.text}
`);
V26.svKeyOk = async () => { if ($("#sv-p").value.replace(/\s/g, "") !== S.newKey.text){ toast("Non è la stessa chiave. Incollala da dove l’hai salvata."); return; } try { await rpc("pw_backup_key_set", { p_pub: S.newKey.pub, p_print: S.newKey.print }); S.newKey = null; toast("I backup sono configurati"); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svNow = async (id, v, e, el) => { if (el) { el.disabled = true; el.textContent = "La sto creando…"; } const was = S.sv?.good; let ok = false, none = false; try { const r = await fetch("api/backup"); ok = r.ok; none = r.status === 503; } catch (_) {} await V26.svOpen(); toast(none ? "Lo spazio per i backup non c’è ancora. Prima va creato su Vercel." : !ok ? "Non ha funzionato. Riprova tra qualche minuto." : S.sv.good === was ? "La copia di oggi c’è già" : "Copia creata e controllata"); };
const latest = async () => { const r = await fetch("api/backup?latest=1", { headers: { Authorization: "Bearer " + await freshToken() } }); if (!r.ok) throw new Error(r.status === 404 ? "Non c’è ancora una copia" : "Non riesco a prendere la copia. Riprova più tardi."); return new Uint8Array(await r.arrayBuffer()); };
const part = f => { if (new TextDecoder().decode(f.slice(0, 4)) !== "PWB1") throw new Error("Non è un backup di Phoenix"); const n = new DataView(f.buffer, f.byteOffset).getUint32(4), head = f.slice(8, 8 + n); return { head, about: JSON.parse(new TextDecoder().decode(head)), body: f.slice(8 + n) }; };
/* same steps as supabase/functions/wealth-backup/seal.ts */
window.acUnlock = async (file, keyText) => {
  const m = keyText.replace(/\s+/g, "").match(/PWK1-([A-Za-z0-9_-]{128})/); if (!m) throw new Error("Non è una chiave di backup"); const raw = un64(m[1]), [d, x, y] = [0, 32, 64].map(i => b64(raw.slice(i, i + 32))), { head, about, body } = part(file), C = { name: "ECDH", namedCurve: "P-256" };
  const priv = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d, x, y }, C, false, ["deriveBits"]), pub = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", ...about.epk }, C, false, []);
  const k = await crypto.subtle.importKey("raw", await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256), "HKDF", false, ["deriveKey"]), key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: un64(about.salt), info: new TextEncoder().encode("phoenix-wealth-backup") }, k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let z; try { z = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(about.iv), additionalData: head }, key, body); } catch (_) { throw new Error("Questa chiave non apre questa copia"); }
  return { about, data: JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).text()) };
};
V26.svTest = () => openSheet(`<h2>Controllala con la tua chiave</h2><p>Prende la copia più recente e la apre qui, su questo dispositivo, per provare che la chiave funziona.</p><label class="f">La chiave dei tuoi backup<input id="sv-t" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label><div id="sv-r" role="status"></div><div class="actions"><button class="btn" data-act="svOpen">Indietro</button><button class="btn primary" data-act="svTestGo">Apri la copia</button></div>`);
V26.svTestGo = async () => { const out = $("#sv-r"); out.innerHTML = `<p class="muted">Apro…</p>`; try { const { data } = await acUnlock(await latest(), $("#sv-t").value), T = data.tables, tx = T["wealth.docs"].filter(d => d.doc_id.startsWith("tx-")).reduce((n, d) => n + (d.body.list || []).length, 0); $("#sv-t").value = "";
    out.innerHTML = `<div class="banner gold"><span><b>La tua chiave funziona.</b> La copia (${esc(when(data.at))}) ha ${T["auth.users"].length} account, ${T["wealth.plans"].length} ${T["wealth.plans"].length === 1 ? "budget" : "budget"}, ${tx.toLocaleString(locale())} transazioni e ${T["wealth.trips"].length} ${T["wealth.trips"].length === 1 ? "viaggio" : "viaggi"}.</span></div>`; }
  catch (e){ out.innerHTML = `<div class="banner" style="background:var(--redBg);border-color:transparent">${esc(rpcMsg(e))}.</div>`; } };
V26.svSave = async () => { try { const f = await latest(); save(`Phoenix ${part(f).about.at.slice(0, 10)}.pwbackup`, f); } catch (e){ toast(rpcMsg(e)); } };
V26.adCodes = async id => { if (!confirm(`Reimpostare la verifica in due passaggi per ${id}? Fallo solo se hai la certezza che è davvero questa persona a chiederlo. Potrà accedere con la sola password.`)) return; try { await rpc("pw_admin_set", { p_email: id, p_action: "codes_off" }); toast("Reimpostata. Può accedere con la password."); V26.adOpen(); } catch (e){ toast(rpcMsg(e)); } };
})();
