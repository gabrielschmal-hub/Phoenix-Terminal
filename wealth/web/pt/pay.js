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
const pyWhen = at => { const d = new Date(at), day = isoDay(d); return { day, txt: `${day === today() ? "hoje" : day === addDays(today(), -1) ? "ontem" : dShort(day)} às ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}` }; };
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
    need: a.foreign ? `Pago ${p.amount}. Digite em ${S.meta?.settings?.currency || "EUR"}` : !a.cents ? "O valor não chegou" : dup ? "Parece uma que você já adicionou" : !acc ? "Qual conta?" : !c && !track ? "Falta a categoria" : "" };
}
function pyCardHtml(){
  if (!PY.list.length || !pyHere() || !canEdit() || !accts().length) return "";
  const l = PY.list.map(pyInfo), ok = l.filter(x => x.ready).length, show = l.slice(0, PY.all ? 300 : l.length === 3 ? 3 : 2);
  return `<section class="panel py" aria-label="Compras do Apple Pay"><div class="py-h"><span class="grow1"><h2 class="ov-h">Do Apple Pay</h2><span class="muted small">${l.length} ${l.length === 1 ? `compra` : `compras`} esperando</span></span>${ok ? `<button class="btn primary" data-act="pyAddAll">${ok === l.length ? ok === 1 ? "Adicionar" : `Adicionar as ${ok}` : `Adicionar ${ok}`}</button>` : ""}</div>
    ${show.map(x => `<button class="py-r" data-act="pyEdit" data-id="${esc(x.p.id)}">${x.cat ? emo(cat(x.cat)) : `<span class="py-q" aria-hidden="true">?</span>`}<span class="grow1"><b>${esc(x.name || "Loja desconhecida")}</b><span>${x.need ? `<em>${esc(x.need)}</em>, ` : x.cat ? esc(cat(x.cat).name) + ", " : ""}${esc(x.when)}</span></span><b class="py-a">${x.cents ? money(x.cents) : x.foreign ? esc(x.p.amount) : "–"}</b></button>`).join("")}
    ${l.length > 3 ? `<button class="btn ghost sm" data-act="pyMore">${PY.all ? "Mostrar menos" : `mais ${l.length - 2}`}</button>` : ""}</section>`;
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
V26.pyAddAll = () => { const l = PY.list.map(pyInfo).filter(x => x.ready), seen = new Set(), go2 = l.filter(x => { const k = x.p.amount + x.p.shop + x.p.at; return seen.has(k) ? false : seen.add(k); }); if (!go2.length) return; go2.forEach(x => pyPut(x)); pyClear(go2.map(x => x.p.id)); render(); toast(`${go2.length === 1 ? `${go2.length} compra adicionada` : `${go2.length} compras adicionadas`}, ${money(go2.reduce((s, x) => s + x.cents, 0))}`); };
V26.pyEdit = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return; const x = pyInfo(p), cur = S.meta?.settings?.currency || "EUR";
  openSheet(`<h2>${esc(x.name || "Uma compra")}</h2><p class="muted small" style="margin-top:-6px">${esc(x.when[0].toUpperCase() + x.when.slice(1))}${p.card ? `, pago com ${esc(p.card)}` : ""}</p>
    ${x.dup ? `<div class="banner"><span>Você já tem ${money(-x.dup.amount)}${x.dup.payee ? ` em ${esc(x.dup.payee)}` : ""} em ${esc(dShort(x.dup.date))}. Se for esta compra, pule.</span></div>` : ""}${x.foreign ? `<div class="banner"><span>Você pagou ${esc(p.amount)}. O app do banco mostra quanto isso deu em ${esc(cur)}.</span></div>` : ""}
    <div class="f2"><label class="f">Valor em ${esc(cur)}<input id="py-amt" inputmode="decimal" value="${x.cents ? plain(x.cents) : ""}" placeholder="0,00"></label><label class="f">Loja<input id="py-shop" value="${esc(x.name)}" autocomplete="off"></label></div>
    <label class="f" id="py-cat-w">Categoria<select id="py-cat">${catOptions(x.cat || "", false, x.day)}</select></label><div class="qa-left t-left" id="py-left" aria-live="polite"></div>
    <div class="f2"><label class="f">Conta<select id="py-acc">${x.acc ? "" : `<option value="">De qual conta é este cartão?</option>`}${accts().filter(a => !a.closed).map(a => `<option value="${a.id}" ${a.id === x.acc ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label><label class="f">Data<input id="py-day" type="date" value="${x.day}"></label></div>
    <p class="muted small">Na próxima vez, esta loja e este cartão já vêm preenchidos.</p>
    <div class="actions"><button class="btn" data-act="pySkip" data-id="${esc(id)}">Pular</button><button class="btn primary" data-act="pySave" data-id="${esc(id)}">Adicionar</button></div>`, el => {
    const a = el.querySelector("#py-acc"), f = () => { const no = el.querySelector("#py-cat-w").hidden = !!(a.value && !acct(a.value).onBudget), c = el.querySelector("#py-cat").value; el.querySelector("#py-left").innerHTML = no || !c ? "" : leftLine(c, Math.abs(parseAmount(el.querySelector("#py-amt").value)), el.querySelector("#py-day").value); }; for (const i of ["#py-acc", "#py-cat", "#py-amt", "#py-day"]) el.querySelector(i).addEventListener("input", f); f(); });
};
V26.pySave = id => {
  const p = PY.list.find(x => x.id === id); if (!p) return closeSheet(); const x = pyInfo(p), cents = Math.abs(parseAmount($("#py-amt").value)), acc = $("#py-acc").value, c = $("#py-cat").value, name = $("#py-shop").value.trim();
  if (!cents) return toast("Digite o valor"); if (!acc) return toast("Escolha a conta"); if (acct(acc).onBudget && !c) return toast("Escolha uma categoria");
  const m = S.meta, k = normPayee(p.shop), ck = pyCard(p.card); let ch = false;
  if (ck && m.payCards?.[ck] !== acc){ m.payCards = { ...m.payCards, [ck]: acc }; ch = true; }
  if (k && c && acct(acc).onBudget && m.payCats?.[k] !== c){ const e = Object.entries({ ...m.payCats, [k]: c }); m.payCats = Object.fromEntries(e.slice(-400)); ch = true; } if (ch) save("meta");
  pyPut(x, { cents, acc, cat: c, name, day: $("#py-day").value || x.day }); pyClear([id]); closeSheet(); render(); toast(`${name || "Compra"} adicionado, ${money(cents)}`);
};
V26.pySkip = id => { pyClear([id]); closeSheet(); render(); toast("Pulado"); };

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
  PY.list = [{ id: "d1", amount: CUR0 === "BRL" ? "R$ 23,80" : "€23.80", shop: "PAO DE ACUCAR 214", card: "Visa", at: at(12, 40) }, { id: "d2", amount: CUR0 === "BRL" ? "R$ 6,20" : "€6.20", shop: "BAR DO ZE", card: "Visa", at: at(8, 15) }]; }
/* On the overview: the list itself, and a nudge when it's not set up or waits in another budget. */
function pyTodo(out){
  if (!canRpc()) return; if (PY.list.length && !pyHere()){ const p = S.plans.find(x => x.plan_id === PY.plan); out.push({ i: "📲", t: `${PY.list.length} ${PY.list.length === 1 ? `compra esperando` : `compras esperando`} em “${p.name}”`, s: "Vieram do Apple Pay", b: "Abrir", a: "switchPlan", id: p.plan_id }); }
  let seen = 1; try { seen = localStorage.getItem(PY_SEEN); } catch (_) {} if (!PY.on && PY.at && !seen && canEdit() && /iPhone/.test(navigator.userAgent)) out.push({ i: "📲", t: "Deixe o Apple Pay registrar suas compras", s: "Pague com o iPhone e adicione aqui com um toque", b: "Configurar", a: "pyOpen" });
}

/* ---------- setting it up ---------- */
const pyUrl = () => `${SUPA.url}/rest/v1/rpc/pw_pay?apikey=${SUPA.key}`;
V26.pyOpen = async () => { try { localStorage.setItem(PY_SEEN, "1"); } catch (_) {} if (canRpc()) await pyLoad(true); PY.key = PY.on ? PY.key || pyKept() : null; pySheet(); };
function pySheet(){
  const other = PY.on && !pyHere() ? S.plans.find(p => p.plan_id === PY.plan) : null, steps = PY.key;
  const cp = (l, v) => `<button class="btn sm" data-act="pyCopy" data-v="${v}">${l}</button>`;
  const hand = `<p class="muted" style="margin-top:-4px">Você faz isso uma vez, no app Atalhos do seu iPhone. Volte aqui para copiar cada parte.</p>
    <ol class="py-s"><li>Abra o Atalhos e toque em <b>+</b> para um novo atalho. Se ele pedir para você descrever, toque em <b>Editar</b>.</li>
      <li>Toque em <b>Automação</b> acima da lista de ações. Entre os apps, escolha <b>Carteira</b>, o acionador para quando você aproxima um cartão. Vale para qualquer cartão; você também pode escolher só alguns.</li>
      <li>Busque <b>Obter Conteúdo do URL</b> e toque. Cole este endereço ali.<span class="py-c">${cp("Copiar endereço", "url")}</span></li>
      <li>Abra essa ação pela setinha. Coloque o método em <b>POST</b> e o corpo do pedido em <b>JSON</b>.</li>
      <li>Adicione quatro campos do tipo <b>Texto</b>. À esquerda, digite o nome. Nos três últimos, toque à direita e escolha a variável <b>Transação</b>. Depois toque na palavra azul e escolha a parte.
        <dl><div><dt>key</dt><dd>cole sua chave ${cp("Copiar chave", "key")}</dd></div><div><dt>amount</dt><dd><span>Transação, <b>Valor</b></span></dd></div><div><dt>shop</dt><dd><span>Transação, <b>Comerciante</b></span></dd></div><div><dt>card</dt><dd><span>Transação, <b>Cartão ou passe</b></span></dd></div></dl></li>
      <li>Toque na seta ao lado de Carteira no topo. <b>Automação</b> ligada, confirmação antes de executar desligada.</li>
      <li>Toque em <b>ⓘ</b>, depois em <b>Privacidade</b>, e ligue a opção que permite executar com o iPhone bloqueado.</li>
      <li>Toque em <b>▶</b> uma vez para testar a conexão. Você não precisa comprar nada. Se o iPhone pedir permissão, toque em <b>Permitir Sempre</b>.</li>
      <li>Volte aqui. Quando aparecer <b>Seu iPhone está conectado</b>, está pronto: pague em uma loja com o iPhone e a compra aparece sozinha.</li></ol>
    <details class="bk-fix py-o"><summary>iOS 26 ou anterior?</summary><p>Faça isto no lugar dos passos 1 e 2:</p><ol class="py-s"><li>No Atalhos, toque em <b>Automação</b> embaixo, depois em <b>+</b>. Escolha <b>Transação</b> ou <b>Carteira</b>.</li><li>Marque seus cartões, escolha <b>Executar Imediatamente</b>, toque em <b>Seguinte</b>.</li><li>Crie um novo atalho, ou uma nova automação em branco.</li></ol><p>Continue com os passos 3 a 5 e o passo 8 e toque em <b>OK</b>. A palavra azul pode se chamar entrada do atalho em vez de Transação.</p></details>`, easy = !!PAY_LINK && !PY.hand;
  openSheet(`<h2>Compras do Apple Pay</h2>${steps ? `${easy ? `<ol class="py-s py-e"><li><b>Adicione o atalho</b><p>Sua chave já está copiada. Cole quando o Atalhos pedir.</p><a class="btn primary" href="${esc(PAY_LINK)}" target="_blank" rel="noopener" data-act="pyGet">Adicione o atalho</a></li>
      <li><b>Ligue</b><p>Abra o atalho e ligue a automação dele. A Apple deixa este passo com você.</p><a class="btn" href="shortcuts://open-shortcut?name=${encodeURIComponent(PAY_NAME)}">Abrir no Atalhos</a></li>
      <li><b>Pague alguma coisa</b><p>Com Apple Pay, em uma loja.</p></li></ol>
    <details class="bk-fix py-o"><summary>O atalho não tem automação?</summary><p>iPhones com iOS 26 ou anterior não trazem junto. Adicione uma vez:</p><ol class="py-s"><li>No Atalhos, toque em <b>Automação</b>, depois em <b>+</b>. Escolha <b>Transação</b> ou <b>Carteira</b>.</li><li>Marque seus cartões, escolha <b>Executar Imediatamente</b>, toque em <b>Seguinte</b>.</li><li>Escolha o atalho <b>${PAY_NAME}</b>.</li></ol><p class="muted small">Ainda com dificuldade? <button type="button" class="lnk" data-act="pyHand">Monte à mão</button>, ou <button type="button" class="lnk" data-act="pyCopy" data-v="key">copie a chave</button> de novo.</p></details>` : hand}
    <div class="banner py-w" id="py-wait" role="status"></div>
    <p class="muted small">Guarde a chave só para você. Ela só pode adicionar compras à sua lista. Não consegue ler seu orçamento. Ela aparece só agora; você pode criar outra quando quiser.</p><div class="actions"><button class="btn primary" data-act="pyShut">Pronto</button></div>`
  : PY.on ? `<div class="banner${PY.last || PY.test ? " gold" : ""}" id="py-on" role="status"><span>${PY.last ? `<b>Está ligado.</b> A última compra chegou ${esc(pyWhen(PY.last).txt)}.${PY.test > PY.last ? ` Último teste: ${esc(pyWhen(PY.test).txt)}.` : ""}` : PY.test ? `<b>Seu iPhone está conectado.</b> Testado ${esc(pyWhen(PY.test).txt)}. Nenhuma compra chegou ainda.` : "<b>Ainda não conectado.</b> Nada chegou do seu iPhone desde que você começou."}</span></div>
    ${other ? `<div class="pv-row"><span>As compras vão para <b>${esc(other.name)}</b></span><button class="btn sm" data-act="pyPlan">Enviar para cá</button></div>` : ""}
    ${PY.last || PY.test ? "" : `<p>Os passos vêm com uma nova chave. Se você já criou o atalho, cole a nova chave nele.</p>`}
    <h3>Confira se funciona</h3><p style="margin:0 0 18px">Abra o atalho no app Atalhos e toque em <b>▶</b>. Você não precisa comprar nada. Esta página mostra então quando o iPhone foi testado pela última vez.</p>
    ${PY.last || PY.test ? `<h3>Se faltar uma compra</h3><ul class="py-u"><li>Confira se os dados celulares estão ligados para a Carteira: Ajustes, Apps, Carteira.</li><li>Às vezes o iPhone perde um pagamento, e compras online podem não chegar. Adicione essas à mão.</li><li>De vez em quando, compare seu saldo com o do banco. Isso mostra o que falta.</li></ul>` : ""}
    <div class="actions"><button class="btn danger" data-act="pyOff">Desligar</button>${PY.last || PY.test ? `<button class="btn" data-act="pyKey">Nova chave</button><button class="btn primary" data-act="cancel">Fechar</button>` : `<button class="btn" data-act="cancel">Fechar</button><button class="btn primary" data-act="pyKey">Ver os passos</button>`}</div>`
  : `<p>Pague com o iPhone e a compra espera aqui, com a categoria que você costuma escolher. Um toque e ela entra.</p><p>Seu banco não está conectado. O celular envia a loja, o valor e o nome do cartão, mais nada. Eles saem da lista de espera quando você adiciona, ou depois de 60 dias.</p><p class="muted small">Você configura uma vez no app Atalhos, em cerca de ${PAY_LINK ? "um minuto" : "cinco minutos"}. É preciso um iPhone com iOS 17 ou mais novo.</p>
    <div class="actions"><button class="btn" data-act="cancel">Agora não</button><button class="btn primary" data-act="pyKey">Configurar</button></div>`}`);
  if (steps) pyPaint(); if (steps || PY.on){ clearInterval(PY.poll); PY.poll = setInterval(() => { if (!$("#py-wait,#py-on")){ clearInterval(PY.poll); return; } if (document.visibilityState === "visible") pyLoad(true); }, 5000); }
}
function pyPaint(){ const el = $("#py-wait"); if (!el) return; const p = PY.last ? PY.list[0] : null; el.classList.toggle("gold", !!(PY.last || PY.test)); el.innerHTML = PY.last ? `<span><b>Funciona.</b> ${p ? `Acabou de chegar: ${esc(pyName(p.shop) || "Uma compra")}${p.amount ? `, ${esc(p.amount)}` : ""}.` : "Sua primeira compra chegou."}</span>` : PY.test ? `<span><b>Seu iPhone está conectado.</b> Agora pague algo em uma loja. Pode fechar: a compra vai aparecer na visão geral.</span>` : `<span>Esperando seu iPhone. Toque em <b>▶</b> no atalho para testar a conexão.</span>`; }
V26.pyKey = async () => {
  if (!canRpc()) return demoOnly(); if (PY.on && !PY.key && (PY.last || PY.test) && !confirm("Criar uma nova chave? A que está no celular para de funcionar até você colar a nova.")) return;
  try { PY.key = await rpc("pw_pay_key", { p_plan: S.plan.plan_id }); pyKeep(PY.key); PY.on = true; PY.plan = S.plan.plan_id; PY.last = PY.test = null; pySheet(); } catch (e){ toast(rpcMsg(e)); }
};
V26.pyCopy = async (id, v, e, el) => { const t = v === "key" ? PY.key : pyUrl(), was = el.textContent; try { await navigator.clipboard.writeText(t); el.textContent = "Copiado"; setTimeout(() => { el.textContent = was; }, 1800); } catch (_) { const i = document.createElement("input"); i.value = t; i.readOnly = true; i.className = "py-i"; el.replaceWith(i); i.focus(); i.select(); toast("Copie daqui"); } };
V26.pyGet = () => { try { navigator.clipboard.writeText(PY.key).catch(() => {}); } catch (_) {} };          // the link itself opens Shortcuts
V26.pyHand = () => { PY.hand = true; pySheet(); };
V26.pyShut = () => { clearInterval(PY.poll); PY.key = null; PY.hand = false; pyKeep(); closeSheet(); render(); };
V26.pyPlan = async () => { try { await rpc("pw_pay_plan", { p_plan: S.plan.plan_id }); await pyLoad(true); pySheet(); } catch (e){ toast(rpcMsg(e)); } };
V26.pyOff = async () => { if (!canRpc()) return demoOnly(); if (!confirm(`Desligar isto?${PY.list.length ? ` ${PY.list.length === 1 ? `${PY.list.length} compra em espera também se perde` : `${PY.list.length} compras em espera também se perdem`}.` : ""}`)) return; try { await rpc("pw_pay_off", {}); pyKeep(); Object.assign(PY, { on: false, plan: null, last: null, test: null, list: [], key: null }); closeSheet(); render(); toast("Desligado. Você pode excluir a automação no Atalhos."); } catch (e){ toast(rpcMsg(e)); } };

/* ================= checking an account against the bank ================= */
const bkAmt = (t, a) => t.account === a ? t.amount : t.xfer === a ? -t.amount : 0, bkOwe = a => a.type === "credit" || a.type === "loan";
const bkLine = a => { const c = a.chk; if (!c) return "Ainda não conferida com o banco"; const n = daysBetween(c.d, today()); return `Conferida com o banco ${n < 1 ? "hoje" : n === 1 ? "ontem" : `em ${dShort(c.d)}`}`; };
let BK = null;
V26.bkOpen = id => { const a = acct(id); if (!a) return; const pad = asTouch(); BK = { id, digits: "", neg: false };
  openSheet(`<h2>Conferir ${esc(a.name)}</h2><p>Abra ${a.type === "cash" ? "a carteira e conte o que há nela" : bkOwe(a) ? "o app do banco e digite quanto você deve agora" : "o app do banco e digite o saldo que ele mostra agora"}.</p>
    ${pad ? `<input type="hidden" id="bk-v"><div class="bk-a"><span class="muted small">${bkOwe(a) ? "Quanto você deve" : a.type === "cash" ? "Quanto você tem" : "Saldo no banco"}</span><button class="qa-amt" id="bk-amt" data-act="bkAgain" aria-live="polite">${money(0)}</button></div><div id="bk-pad">${!bkOwe(a) && a.type !== "cash" ? `<button class="btn ghost sm bk-neg" data-act="bkNeg" aria-pressed="false">Está negativo</button>` : ""}${padHtml("bkKey")}</div>`
    : `<label class="f">${bkOwe(a) ? "Quanto você deve" : a.type === "cash" ? "Quanto você tem" : "Saldo no banco"}<input id="bk-v" inputmode="decimal" placeholder="0,00" autocomplete="off"></label>`}<div id="bk-out" aria-live="polite"></div>
    <div class="actions" id="bk-act"><button class="btn" data-act="cancel">Cancelar</button><button class="btn primary" data-act="bkGo">Comparar</button></div>`, el => { const i = el.querySelector("#bk-v"); if (!pad) i.focus(); i.addEventListener("keydown", e => { if (e.key === "Enter") V26.bkGo(); }); i.addEventListener("input", () => { if (BK.d !== undefined){ BK.d = undefined; $("#bk-out").innerHTML = ""; $("#bk-act").innerHTML = `<button class="btn" data-act="cancel">Cancelar</button><button class="btn primary" data-act="bkGo">Comparar</button>`; } }); });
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
const bkRow = (t, a, s) => `<button class="li" data-act="bkTx" data-id="${esc(t.id)}"><span class="grow1"><span class="t">${esc(t.xfer ? "Transferência" : t.payee || catLabel(t))}</span><span class="s">${esc(dateLabel(t.date))}${s ? ". " + s : ""}</span></span><b>${money(bkAmt(t, a))}</b></button>`;
V26.bkGo = () => {
  const a = acct(BK?.id), raw = $("#bk-v").value.trim(); if (!a) return; if (!/\d/.test(raw)) return toast("Digite o saldo que o banco mostra"); const bank = bkOwe(a) ? -Math.abs(parseAmount(raw)) : parseAmount(raw), r = bkResult(a, bank); Object.assign(BK, r, { bank });
  const out = $("#bk-out"), act = $("#bk-act"), ed = canEdit(), M = money(Math.abs(r.d)); if ($("#bk-pad")) $("#bk-pad").hidden = true;
  if (r.k !== "off"){
    if (ed){ a.chk = { d: today(), v: bank }; save("meta"); const wait = new Set((r.pend || []).map(t => t.id)); for (const t of allTx().filter(t => (t.account === a.id || t.xfer === a.id) && !t.cleared && !wait.has(t.id) && t.date <= today())){ t.cleared = true; save("tx-" + mk(t.date)); } invalidate(); }
    out.innerHTML = `<div class="banner gold"><span><b>${r.k === "same" ? "Está igual." : "Fica igual quando estes forem lançados."}</b> ${r.k === "same" ? "Tudo desta conta está no seu orçamento." : `O banco ainda não considerou ${r.pend.length === 1 ? "este" : `estes ${r.pend.length}`}.`}</span></div>${r.pend ? `<div class="list">${r.pend.map(t => bkRow(t, a.id)).join("")}</div>` : ""}`;
    act.innerHTML = `<button class="btn primary" data-act="bkEnd">Pronto</button>`; return;
  }
  out.innerHTML = `<div class="banner"><span><b>${bkOwe(a) ? `Você deve ${M} a ${r.d < 0 ? `mais` : `menos`} do que o Phoenix diz.` : `O banco tem ${M} a ${r.d < 0 ? `menos` : `mais`}.`}</b> O Phoenix diz ${money(bkOwe(a) ? Math.abs(r.ours) : r.ours)}.</span></div>
    ${r.wait ? `<p>${r.wait === 1 ? `${r.wait} compra do Apple Pay ainda espera` : `${r.wait} compras do Apple Pay ainda esperam`} na visão geral. ${r.wait === 1 ? `Adicione-a` : `Adicione-as`} antes, depois compare de novo.</p>` : ""}
    ${r.twice.length ? `<h3>Pode ser isto</h3><div class="list">${r.twice.map(t => bkRow(t, a.id, "Está duas vezes, ou não está no banco")).join("")}</div>` : r.sign.length ? `<h3>Pode ser isto</h3><div class="list">${r.sign.map(t => bkRow(t, a.id, "Entrada no lugar de saída, ou o contrário")).join("")}</div>` : r.wait ? "" : `<p>${r.d < 0 ? "Provavelmente falta uma compra. Procure na lista do banco uma deste valor, ou algumas que somem isso." : "Pode ter entrado dinheiro que ainda não está aqui, ou uma compra está duas vezes."}</p>`}
    ${ed ? `<details class="bk-fix"><summary>Não encontrou? Corrija a diferença</summary><p class="muted small">${r.d < 0 ? `Tira` : `Soma`} ${M} ${r.d < 0 ? `desta` : `nesta`} conta em uma linha chamada “Correção de saldo”.</p>${a.onBudget ? `<label class="f">Categoria<select id="bk-cat">${catOptions("rta", true).replace("A planejar (renda)", "A planejar")}</select></label>` : ""}<button class="btn" data-act="bkFix">Adicionar a correção</button></details>` : ""}`;
  act.innerHTML = `<button class="btn" data-act="cancel">Depois</button>${ed ? `<button class="btn primary" data-act="bkAdd">${r.d < 0 ? "Adicionar a compra que falta" : "Adicionar o dinheiro que entrou"}</button>` : ""}`;
};
V26.bkTx = id => { const f = findTx(id); if (f) openTxSheet(f.t); };
V26.bkEnd = () => { closeSheet(); render(); };
V26.bkAdd = () => { const a = acct(BK.id), c = Math.abs(BK.d), out = BK.d < 0; S.account = S.view === "accounts" ? a.id : S.account; openTxSheet(null); const f = $("#t-amt"); if (!f) return; if (!out) document.querySelector('[data-act="txKind"][data-v="in"]')?.click(); const acc = $("#t-acc"); if (acc) acc.value = a.id; $("#t-amt").value = plain(c); $("#t-amt").dispatchEvent(new Event("input", { bubbles: true })); };
V26.bkFix = () => { const a = acct(BK.id), c = a.onBudget ? $("#bk-cat").value : null; if (a.onBudget && !c) return toast("Escolha uma categoria"); putTx({ id: newId(), ts: Date.now(), date: today(), account: a.id, amount: BK.d, payee: "Correção de saldo", cat: c, cleared: true }); a.chk = { d: today(), v: BK.bank }; save("meta"); closeSheet(); render(); toast(`${a.name} agora está igual ao banco`); };
/* One gentle reminder: the account you use most, when it hasn't been compared for two weeks. */
function bkTodo(out){
  if (!canEdit() || BACKEND === "demo") return; const since = addDays(today(), -30), n = {}; for (const t of allTx()) if (t.date >= since && !t.start) n[t.account] = (n[t.account] || 0) + 1;
  const a = accts().filter(x => !x.closed && x.onBudget && x.type !== "cash" && n[x.id] >= 5 && (!x.chk || daysBetween(x.chk.d, today()) >= 14)).sort((x, y) => n[y.id] - n[x.id])[0]; if (a) out.push({ i: "🏦", t: `${a.name} está igual ao seu banco?`, s: a.chk ? `Última conferência: ${dShort(a.chk.d)}` : "Compare o saldo para achar o que falta", b: "Conferir", a: "bkOpen", id: a.id });
}
document.head.insertAdjacentHTML("beforeend", `<style>
.py{margin:16px 0 0} .py-h{display:flex;align-items:center;gap:12px;margin-bottom:6px} .py-h .ov-h{margin:0} .py-h .grow1{flex:1;min-width:0} .py-h .btn{flex:none;min-height:42px}
.py-r{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:10px 0;border:0;border-top:1px solid var(--hair);background:none;color:inherit;font:inherit;text-align:left} .py-r .grow1{flex:1;min-width:0} .py-r b{font-size:15px;font-weight:600} .py-r .grow1 b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .py-r .grow1 span{display:block;font-size:13px;color:var(--inkLight);line-height:1.4;margin-top:1px} .py-r em{font-style:normal;font-weight:600;color:var(--amber)} .py-a{font-variant-numeric:tabular-nums;white-space:nowrap}
.py-q{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;background:var(--hair);color:var(--inkLight);font-weight:600}
.py-s{margin:0 0 14px;padding-left:22px;display:grid;gap:13px;line-height:1.45} .py-s li::marker{font-weight:600} .py-s dl{margin:8px 0 0} .py-s dl div{display:flex;align-items:center;gap:12px;min-height:44px;border-top:1px solid var(--hair);padding:4px 0} .py-s dt{flex:none;width:66px;font-weight:600} .py-s dd{margin:0;flex:1;display:flex;align-items:center;gap:8px;flex-wrap:wrap} .py-s dd .btn{margin-left:auto} .py-e>li>b{display:block} .py-e p{margin:2px 0 9px;color:var(--inkLight)} .py-e>li:last-child p{margin-bottom:0} .py-e .btn{display:inline-flex;align-items:center;min-height:44px;text-decoration:none} .py-o ol{margin-top:8px} .py-c{display:block;margin-top:8px} .py-s .btn{min-height:40px} .py-i{width:100%;font-size:16px} .py-u{margin:0 0 6px;padding-left:20px;display:grid;gap:7px;line-height:1.45}
.bk-l{display:flex;align-items:center;gap:12px;margin-bottom:16px;padding:14px 16px} .bk-l .btn{flex:none;min-height:42px} #bk-out .list{margin:0 0 14px} #bk-out h3{margin:4px 0 8px} .bk-fix summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600;color:var(--accent)} .bk-fix .btn{min-height:42px;padding-block:0} .bk-fix .f select{width:100%;min-width:0;box-sizing:border-box}
</style>`);
window.Pay = { card: () => { if (BACKEND === "demo") pyDemo(); return pyCardHtml(); }, load: pyLoad, on: () => PY.on, todo: out => { pyTodo(out); bkTodo(out); }, line: a => `<div class="card bk-l"><span class="grow1"><b>${esc(bkLine(a))}</b></span><button class="btn" data-act="bkOpen" data-id="${esc(a.id)}">${a.type === "cash" ? "Contar" : "Conferir com o banco"}</button></div>` };
