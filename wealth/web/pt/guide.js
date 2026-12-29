/* Phoenix: how it works (gd-). A page with the idea, a routine and tips, and a short tour of each screen on the person's own figures.
   Loaded after the main script in index.html and uses its functions. What was seen stays on this device; nothing is sent.
   A stop points at something that's on the screen (sel). A stop whose target isn't there, for example because there's no history yet, is left out. */
const GD = { sec: "", i: 0, l: [], el: null, back: null, mo: null }, GD_K = "phoenix.wealth.guide";
const gdMem = () => { try { return JSON.parse(localStorage.getItem(GD_K)) || {}; } catch (_) { return {}; } }, gdKeep = o => { try { localStorage.setItem(GD_K, JSON.stringify({ ...gdMem(), ...o })); } catch (_) {} };
const gdRow = () => { const l = [...document.querySelectorAll(".crow[data-cid]")].filter(r => { const c = cat(r.dataset.cid); return c && !c.ccAccount && !c.owed && r.offsetParent; }), B = budgetFor(S.month).rows; return l.find(r => B[r.dataset.cid].assigned > 0 && B[r.dataset.cid].available > 0) || l[0] || null; }, gdIn = (r, q) => r ? r.querySelector(q) : null;
const GD_S = {
  overview: { n: "Visão geral", s: "Como você está e o que fazer agora", l: [
    { el: () => document.querySelector(".ov-now .ov-m"), t: "Quanto você tem", s: "O dinheiro das contas que você acompanha, somado. A linha abaixo diz quanto tempo precisa durar." },
    { el: () => document.querySelectorAll(".ov-now .ov-m")[1], t: "A planejar", s: "Dinheiro ainda sem categoria. Leve a zero: assim tudo tem um destino e nada é gasto duas vezes.", tip: "“Planejar” sugere como distribuir: primeiro as contas, depois o dia a dia, depois as metas." },
    { el: () => document.querySelector(".ov-c .nx"), t: "O que fazer agora", s: "As poucas coisas que precisam de você, a mais urgente primeiro. Se só tiver um minuto, faça estas." },
    { el: () => document.querySelector(".ov-c .ltr-card"), t: "Suas cartas", s: "Um olhar rápido sobre a semana, o mês e o trimestre, com passos para o que vem.", tip: "Marque os gastos pontuais na carta mensal. Todas as estimativas melhoram." },
    { el: () => document.querySelector(".r9 .r9-svg"), f: "drag", t: "Próximos 90 dias", s: "Para onde vai o seu saldo, com seu salário, as contas e o que você costuma gastar.", tip: "Deslize o dedo pela linha para ler qualquer dia. “Detalhes” mostra do que ela é feita." },
    { el: () => document.querySelector("#fab:not([hidden])"), f: "tap", t: "Adicione o que você gasta", s: "Valor, loja, salvo. O Phoenix lembra a qual categoria cada loja pertence." }] },
  budget: { n: "Orçamento", s: "Dê um destino ao seu dinheiro", l: [
    { el: () => document.querySelector(".rtabar"), t: "Comece por aqui", s: "Quanto você ainda pode planejar neste mês. Se estiver abaixo de zero, você planejou mais do que tem: reduza alguns valores." },
    { id: "set", el: () => gdIn(gdRow(), ".assign-in"), f: "tap", t: "Reservado", s: "Quanto esta categoria recebe no mês. Toque para mudar.", tip: "+50 soma e −20 tira. Você nunca precisa calcular o novo total." },
    { el: () => gdIn(gdRow(), ".chip"), t: "Resta", s: "Quanto você ainda pode gastar nela. Olhe aqui antes de comprar algo, não o saldo do banco.", tip: "O que sobra no fim do mês fica na categoria." },
    { id: "hold", el: gdRow, f: "hold", t: "Segure uma linha", s: "Mova dinheiro para outra categoria, mude quanto precisa ou veja o que comprou, sem abrir." },
    { el: () => document.querySelector('[data-act="autoOpen"]'), f: "tap", t: "Preencha o mês inteiro", s: "Repita o mês passado, use o que você gasta de verdade ou complete o que falta." },
    { el: () => document.querySelector(".monthsw"), t: "Planeje também o mês seguinte", s: "Recebe no fim do mês? Avance um mês e distribua o dinheiro lá." }] },
  accounts: { n: "Contas", s: "Confira com o seu banco", l: [
    { el: () => document.querySelector('#app .list .li[data-act="openAcct"]')?.closest(".list"), t: "Dois tipos de contas", s: "O dinheiro de uma conta do orçamento é o que você planeja. Uma conta monitorada, como investimentos, conta apenas no patrimônio." },
    { el: () => document.querySelector('#app [data-act="import"]'), f: "tap", t: "Traga seu histórico", s: "Importe um arquivo do banco ou do YNAB. Depois de três meses completos, as estimativas ficam boas." },
    { el: () => document.querySelector('#app .li[data-act="openAcct"]'), f: "tap", t: "Abra uma conta", s: "Lá estão todas as compras, com uma busca.", tip: "“Conferir com o banco” compara o saldo com o do banco e ajuda a achar a diferença. Uma vez por mês basta." }] },
  reports: { n: "Relatórios", s: "Veja para onde foi e teste decisões", l: [
    { el: () => document.querySelector(".rp-t"), f: "drag", t: "Sete relatórios", s: "Deslize a faixa para o lado para ver todos." },
    { go: "spending", el: () => document.querySelector("#app .panel"), t: "Para onde foi", s: "Toque em uma categoria para ver cada compra.", tip: "Deixe de fora as grandes, como o aluguel, e o resto fica mais fácil de comparar." },
    { go: "cal", el: () => document.querySelector("#app .panel"), t: "Dia a dia", s: "Quanto mais escuro o dia, mais você gastou. Toque em um para ver o que foi." },
    { go: "subs", el: () => document.querySelector("#app .panel, #app .list"), t: "Assinaturas", s: "O Phoenix encontra sozinho o que se repete e avisa quando um preço sobe." },
    { go: "fc", el: () => document.querySelector("#app .wi-presets") || document.querySelector("#app .panel"), t: "Teste uma decisão antes", s: "Um aluguel mais alto, um carro novo, menos delivery: veja o efeito no saldo antes de decidir." }] },
  trips: { n: "Viagens e orçamentos compartilhados", s: "Divida gastos ou planeje em conjunto", l: [
    { el: () => document.querySelector("#app .bd-l"), t: "Seus orçamentos", s: "Um para você, um para a casa. Toque em um para abrir. Cada um guarda seus próprios números." },
    { el: () => document.querySelector("#app .bd-l .li"), f: "swipe", t: "Deslize uma linha para a esquerda", s: "Ative os avisos, mande um lembrete aos outros ou exclua." },
    { el: () => document.querySelectorAll("#app .bd-h")[1]?.nextElementSibling, t: "Viagens e grupos", s: "Cada um adiciona o que pagou, e o Phoenix calcula quem deve a quem. Os amigos não precisam de conta." },
    { el: () => document.querySelector('#app [data-act="tpMake"]'), f: "tap", t: "Crie um", s: "Dê um nome, mande o link e seus amigos já entram.", tip: "Serve também para dividir apartamento, não só para viagens." }] }
};
const GD_O = Object.keys(GD_S);

/* ---------- the page: the idea, the tours, a routine, tips ---------- */
const GD_R = [
  ["💶", "Quando você recebe", "3 minutos", "Distribua o dinheiro novo: primeiro as contas, depois o dia a dia, depois as metas. Não deixe nada sem categoria.", "plan", "Planejar"],
  ["👀", "Antes de comprar algo", "5 segundos", "Olhe “Resta” na categoria, não o saldo do banco. Não basta? Mova um pouco de outra, de propósito.", "", ""],
  ["📬", "Uma vez por semana", "1 minuto", "Leia a carta semanal e faça o que está em “O que fazer agora”.", "", ""],
  ["📅", "No dia 1º", "5 minutos", "Leia a carta mensal, marque os gastos pontuais e siga os passos. Depois confira as contas com o banco.", "month", "A carta do mês passado"]];
const GD_T = [
  ["Segure uma categoria", "Mova dinheiro, mude quanto precisa ou veja as compras direto da lista.", "hold"],
  ["Some e tire", "Toque em um valor e digite +50 ou −20. O Phoenix calcula o novo total.", "set"],
  ["Encontre qualquer coisa", "Busque uma loja, uma categoria, uma nota ou um valor como 12,50.", "find"],
  ["Cabe no meu bolso?", "Digite um preço e veja o efeito no seu mês e nas suas metas.", "afford"],
  ["Uma nota, várias categorias", "Comida e xampu na mesma loja? Abra a compra e divida.", ""],
  ["Veja o que é “normal” para você", "“Detalhes” nos próximos 90 dias mostra quanto cada categoria custa, em 3, 6 ou 12 meses.", "r9"],
  ["Deixe as compras chegarem sozinhas", "Pague com o Apple Pay e a compra espera por você no Phoenix. Configura-se uma vez, no iPhone.", "pay"],
  ["Oculte seus valores", "O olho no topo esconde todos os números, para quando alguém estiver olhando sua tela.", "hide"],
  ["Sem conexão? Continue", "As compras que você adiciona no metrô são enviadas quando a conexão volta.", ""]];
V26.gdOpen = () => { gdKeep({ off: 1 }); if (document.querySelector(".gd-c")) render(); const done = gdMem().done || {}, own = BACKEND === "supabase" && S.plan, trip = !!window.Trips;
  const act = (v, l) => v ? `<button class="btn sm" data-act="gdTry" data-v="${v}">${l}</button>` : "";
  openSheet(`<h2>Como o Phoenix funciona</h2>
    <h3 class="gd-hd">A ideia</h3><ol class="gd-idea"><li><b>Planeje só o dinheiro que você tem.</b> O que está nas contas hoje, não o que talvez entre.</li><li><b>Dê um destino a tudo.</b> Aluguel, comida, uma viagem. “A planejar” chega a zero.</li><li><b>Olhe “Resta” antes de comprar.</b> O saldo do banco não sabe que o aluguel ainda vem.</li></ol>
    <h3 class="gd-hd">Me mostre o app</h3><p class="muted small gd-p">Nas suas próprias telas, menos de um minuto cada.</p><div class="pf-l">${GD_O.filter(k => k !== "trips" || trip).map(k => `<button class="pf-g" data-act="gdGo" data-v="${k}"><span class="grow1"><b>${GD_S[k].n}</b><span>${GD_S[k].s}</span></span>${done[k] ? `<em class="gd-ok">Visto</em>` : ""}<i aria-hidden="true">›</i></button>`).join("")}</div>
    <h3 class="gd-hd">Uma rotina que funciona</h3>${GD_R.map(([i, t, d, s, v, l]) => `<div class="lr-i"><span class="nx-e" aria-hidden="true">${i}</span><div class="lr-t"><b>${t}</b><em class="gd-d">${d}</em><span>${s}</span>${v === "plan" && !canEdit() ? "" : act(v, l)}</div></div>`).join("")}
    <h3 class="gd-hd">Dicas e truques</h3>${GD_T.filter(x => x[2] !== "pay" || own || BACKEND === "demo").map(([t, s, v]) => `<div class="gd-r"><span class="grow1"><b>${t}</b><span>${s}</span></span>${act(v, "Testar")}</div>`).join("")}
    <div class="actions"><button class="btn primary" data-act="cancel">Pronto</button></div>`); };
V26.gdTry = (id, v) => {
  if (v === "hold" || v === "set") return gdStart("budget", v); closeSheet();
  if (v === "find") return qsOpenW(); if (v === "afford") return openAfford(); if (v === "pay") return V26.pyOpen(); if (v === "hide"){ toggleHide(); return; }
  if (v === "plan") return budgetFor(curMonth()).rta > 0 ? V26.ppOpen() : (toast("Já está tudo planejado"), go("budget"));
  if (v === "month") return openLetter("monthly"); if (v === "r9") return radar90().known ? V26.r9Open() : toast("Primeiro é preciso um mês completo de histórico"); };
/* offered once, at the top of the overview, until it's taken or turned down */
const gdCard = () => EMBED || gdMem().off || !accts().length ? "" : `<section class="gd-c" aria-label="Como o Phoenix funciona"><span class="grow1"><b>Como o Phoenix funciona</b><span>Um passeio rápido, com dicas</span></span><button class="btn primary sm" data-act="gdGo" data-v="overview">Mostrar</button><button class="iconbtn" data-act="gdNo" aria-label="Não, obrigado">×</button></section>`;
V26.gdNo = () => { gdKeep({ off: 1 }); render(); toast("Está nos Ajustes, em “Como o Phoenix funciona”"); };

/* ---------- the tour ---------- */
V26.gdGo = (id, v) => gdStart(GD_S[v] ? v : "overview");
function gdStart(sec, only){
  gdKeep({ off: 1 }); closeSheet(); closeCtxMenu(); GD.back = GD.back || { report: S.report, month: S.month }; S.account = null; S.editCats = false;
  if (sec === "budget") S.month = curMonth(); if (sec === "reports") gdReport("spending"); if (sec === "trips") V26.bdOpen(); else go(sec);
  const want = sec === "trips" ? "budgets" : sec, t0 = Date.now(), n0 = performance.now(), wait = () => { if (S.view !== want && performance.now() - n0 < 1500) return setTimeout(wait, 40);
    render(); GD.sec = sec; GD.only = only || ""; GD.l = GD_S[sec].l.filter(s => only ? s.id === only : s.go ? s.go !== "fc" || wiBase() : s.el()); GD.i = 0; if (!GD.l.length){ gdShut(); toast("Ainda não há nada para mostrar aqui"); return; } gdDraw(1); };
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
  o.querySelector(".gd-b").innerHTML = `<div class="gd-top"><span>${GD.only ? "Testar" : `${GD_S[GD.sec].n}, ${GD.i + 1} de ${n}`}</span><button class="iconbtn" data-act="gdShut" aria-label="Fechar">×</button></div><h3 id="gd-t">${s.t}</h3><p>${s.s}</p>${s.tip ? `<p class="gd-tip"><b>Dica</b> ${s.tip}</p>` : ""}
    <div class="gd-a">${GD.i ? `<button class="btn ghost" data-act="gdStep" data-v="-1">Voltar</button>` : ""}<button class="btn primary" data-act="${GD.only ? "gdShut" : "gdStep"}" data-v="1">${GD.only ? "Vou tentar" : last ? "Pronto" : "Avançar"}</button></div>`;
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
  b.innerHTML = `<h3 id="gd-t">${nx ? `${GD_S[GD.sec].n}: pronto` : "Agora você já conhece tudo"}</h3><p>${nx ? `Continue com ${GD_S[nx].n} ou comece a usar. O passeio, uma rotina e as dicas ficam sempre nos Ajustes, em “Como o Phoenix funciona”.` : "A rotina e as dicas ficam sempre nos Ajustes, em “Como o Phoenix funciona”."}</p>
    <div class="gd-a"><button class="btn ghost" data-act="gdShut">Por agora, chega</button>${nx ? `<button class="btn primary" data-act="gdGo" data-v="${nx}">Continuar</button>` : `<button class="btn primary" data-act="gdTips">Dicas e truques</button>`}</div>`;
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
