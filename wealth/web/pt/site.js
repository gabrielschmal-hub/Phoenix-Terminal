/* The website pages: menu, films, the trip steps and the split calculator. Nothing here talks to the database, and nothing typed here is sent or kept. */
(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
/* menu */
const nav = $(".nav"), menu = $(".menu"), mn = $(".mn"), hero = $(".hero");
const bar = () => nav.classList.toggle("on", scrollY > (hero && nav.classList.contains("lt") && !document.body.classList.contains("night") ? hero.offsetHeight - 70 : 24)); addEventListener("scroll", bar, { passive: true }); addEventListener("resize", bar); bar();
const open = on => { menu.hidden = !on; mn.setAttribute("aria-expanded", on); mn.setAttribute("aria-label", on ? "Fechar o menu" : "Menu"); root.classList.toggle("mo", on); document.querySelectorAll("main,footer").forEach(e => { e.inert = on; }); if (on) menu.querySelector("a").focus({ preventScroll: true }); };
mn.onclick = () => open(menu.hidden); addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden){ open(false); mn.focus(); } }); matchMedia("(min-width:1021px)").addEventListener("change", () => open(false)); addEventListener("pageshow", () => open(false));
/* the language chosen here is the app's language too */
const say = s => s; $$(".lg a,.fl a").forEach(a => { if (a.lang === root.lang) a.setAttribute("aria-current", "true"); a.onclick = () => { try { localStorage.setItem("phoenix.wealth.lang", a.lang.slice(0, 2)); } catch (_) {} }; });
const fl = $(".fl"); addEventListener("click", e => { if (!fl.contains(e.target)) fl.open = false; }); addEventListener("keydown", e => { if (e.key === "Escape" && fl.open){ fl.open = false; fl.firstElementChild.focus(); } });
/* somebody who is signed in on this device goes back to the app instead of being asked to join */
try { if (localStorage.getItem("phoenix.wealth.auth")) { $$("[data-sign]").forEach(a => { a.textContent = "Abrir o Phoenix"; a.href = document.querySelector(".logo").getAttribute("href"); }); $$("[data-join]").forEach(a => a.remove()); } } catch (_) {}
if (window.PhoenixFilm) PhoenixFilm.init(document);
/* trips: the phone beside the steps follows them */
const steps = $$(".how li"), shots = $$(".how .st img");
if (steps.length){
  const set = i => { steps.forEach((s, k) => s.classList.toggle("on", k === i)); shots.forEach((s, k) => s.classList.toggle("on", k === i)); }; set(0);
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) set(steps.indexOf(e.target)); }), { rootMargin: "-45% 0px -45% 0px" }); steps.forEach(s => io.observe(s));
}
/* trips: who pays whom. Whole cents; the leftover cents of an uneven split go to the first people, one each. */
const box = $("#calc");
if (box){
  const list = $("#cr"), out = $("#cr-out"), add = $("#cr-add"), money = new Intl.NumberFormat({ en: "en-IE", it: "it-IT", "pt-BR": "pt-BR" }[root.lang], { style: "currency", currency: root.lang === "pt-BR" ? "BRL" : "EUR" }), P = [["Você", "240"], ["Lucas", "96"], ["Marta", ""], ["Paulo", "60"]];
  const cents = s => { s = String(s).replace(/[^\d.,]/g, ""); const m = s.match(/^(.*)[.,](\d{1,2})$/); const v = m ? Number(m[1].replace(/[.,]/g, "") || 0) * 100 + Number(m[2].padEnd(2, "0")) : Number(s.replace(/[.,]/g, "") || 0) * 100; return Math.min(v, 99999999); };
  const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
  const settle = bal => { const r = [], b = bal.slice(); for (let n = 0; n < 60; n++){ let a = 0, z = 0; b.forEach((v, i) => { if (v < b[a]) a = i; if (v > b[z]) z = i; }); const v = Math.min(-b[a], b[z]); if (v <= 0) break;
    const twin = b.findIndex((x, i) => x > 0 && x === -b[a]), to = twin >= 0 ? twin : z, amt = Math.min(-b[a], b[to]); r.push([a, to, amt]); b[a] += amt; b[to] -= amt; } return r; };
  const paint = () => {
    const paid = P.map(p => cents(p[1])), tot = paid.reduce((a, b) => a + b, 0), each = Math.floor(tot / P.length), rest = tot - each * P.length, bal = paid.map((v, i) => v - each - (i < rest ? 1 : 0)), S = settle(bal), nm = i => P[i][0].trim() || "Pessoa " + (i + 1), you = n => n.toLowerCase() === say("Você").toLowerCase();
    out.replaceChildren(el("p", { textContent: !tot ? "Digite quanto cada um pagou." : S.length ? `${S.length} ${S.length > 1 ? `pagamentos` : `pagamento`}, e todo mundo fica quite.` : "Todo mundo já está quite." }), el("p", { textContent: tot ? `${money.format(tot / 100)} no total, ${money.format(each / 100)} por pessoa.` : "As contas aparecem aqui." }),
      el("ul", {}, ...S.map(([a, b, v]) => el("li", {}, el("span", {}, el("b", { textContent: you(nm(a)) ? "Você" : nm(a) }), you(nm(a)) ? say(" paga a ") : say(" paga a "), el("b", { textContent: you(nm(b)) ? say("você") : nm(b) })), el("b", { textContent: money.format(v / 100) })))));
  };
  const draw = focus => {
    list.replaceChildren(...P.map((p, i) => { const n = el("input", { value: p[0], maxLength: 24, autocomplete: "off", oninput: e => { p[0] = e.target.value; paint(); } }), a = el("input", { value: p[1], inputMode: "decimal", placeholder: "0", maxLength: 12, autocomplete: "off", oninput: e => { p[1] = e.target.value; paint(); } }), x = el("button", { type: "button", textContent: "×", onclick: () => { P.splice(i, 1); draw(Math.max(0, i - 1)); } });
      n.setAttribute("aria-label", "Nome da pessoa " + (i + 1)); a.setAttribute("aria-label", "Quanto pagou a pessoa " + (i + 1) + " , em reais"); x.setAttribute("aria-label", "Tirar a pessoa " + (i + 1) + " da lista"); x.style.visibility = P.length > 2 ? "" : "hidden"; return el("div", { className: "cr" }, n, a, x); }));
    add.disabled = P.length >= 8; paint(); if (focus != null) list.children[focus]?.querySelector("input").focus(); };
  add.onclick = () => { P.push(["", ""]); draw(P.length - 1); }; draw(); window.__settle = settle;
}
/* pricing: the receipt carries today's date */
const d = $("#rc-d"); if (d) d.textContent = new Date().toLocaleDateString({ en: "en-GB", it: "it-IT", "pt-BR": "pt-BR" }[root.lang], { day: "numeric", month: "long", year: "numeric" });
})();
