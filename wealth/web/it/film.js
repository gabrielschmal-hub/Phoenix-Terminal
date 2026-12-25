/* The short films on the website (home page and site pages). A film plays by itself, without sound, while most of it is on the screen.
   Nothing is downloaded before a film is nearly there. Someone who asked their device for less motion or less data gets a play button instead.
   A group (data-films) plays one after the other on a computer; on a phone the one in view plays. API: PhoenixFilm.html(key) and PhoenixFilm.init(root) → stop(). */
(() => {
const FILMS = {
  payday: ["Giorno dello stipendio", "Un mese in 28 secondi. Affitto, cene e un weekend fuori portano il conto sotto zero con dodici giorni ancora da vivere. Poi lo stesso mese con un piano per lo stipendio, i prossimi 90 giorni su una linea, e tutti in casa con lo stesso quadro. In inglese."],
  rome: ["Un weekend a Roma", "Quattro amici passano un weekend a Roma. Entrano nel viaggio con un link, aggiungono quello che ognuno ha pagato, e dodici piccoli debiti diventano due pagamenti. In inglese."],
  bike: ["La bici", "Qualcuno vuole una bici da 1.290 euro. Il saldo in banca dice sì, le spese del mese dicono no. Diventa un obiettivo, un po’ da ogni stipendio, e a maggio i soldi ci sono. In inglese."] };
const css = `.fm{position:relative;margin:0;border-radius:var(--fr,28px);overflow:hidden;background:#1D1D1F;aspect-ratio:9/16;isolation:isolate;-webkit-mask-image:radial-gradient(#fff,#000)} .fm video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.fm-c{position:absolute;right:12px;bottom:12px;display:flex;gap:8px;z-index:1} .fm-c button{all:unset;box-sizing:border-box;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;cursor:pointer;background:rgba(20,20,22,.52);color:#fff;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);transition:background-color .2s} .fm-c button:hover{background:rgba(20,20,22,.8)} .fm-c button:focus-visible{outline:3px solid #fff;outline-offset:2px} .fm-c svg{width:20px;height:20px;fill:currentColor}
.fm-big{all:unset;position:absolute;inset:0;display:grid;place-items:center;cursor:pointer} .fm-big span{width:76px;height:76px;border-radius:50%;background:rgba(20,20,22,.6);display:grid;place-items:center;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)} .fm-big svg{width:30px;height:30px;fill:#fff;margin-left:4px} .fm-big:focus-visible span{outline:3px solid #fff;outline-offset:3px} .fm.run .fm-big,.fm:not(.ask) .fm-big{display:none} .fm.ask:not(.run) .fm-c{display:none}`;
const I = { play: '<path d="M6 3.6v16.8c0 .8.9 1.3 1.6.8l13-8.4c.6-.4.6-1.2 0-1.6l-13-8.4c-.7-.5-1.6 0-1.6.8z"/>', pause: '<path d="M6 3h4v18H6zM14 3h4v18h-4z"/>', off: '<path d="M4 9v6h4l5 4.5v-15L8 9zM22 9.4 20.6 8 18 10.6 15.4 8 14 9.4l2.6 2.6L14 14.6l1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z" transform="translate(-1 0)"/>', on: '<path d="M3 9v6h4l5 4.5v-15L7 9zM15 8.2v7.6a4.4 4.4 0 0 0 0-7.6zM15 4v2.1a6.2 6.2 0 0 1 0 11.8V20a8.2 8.2 0 0 0 0-16z"/>' };
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const html = k => `<div class="fm" data-film="${k}"><video muted playsinline preload="none" poster="/film/${k}.webp" aria-label="${FILMS[k][1]}"></video><button type="button" class="fm-big" aria-label="Guarda il film: ${FILMS[k][0]}"><span>${ic("play")}</span></button><div class="fm-c"><button type="button" data-fm="play" aria-label="Metti in pausa il film">${ic("pause")}</button><button type="button" data-fm="sound" aria-label="Attiva l’audio">${ic("off")}</button></div></div>`;
function init(root){
  if (!document.getElementById("fm-css")){ const s = document.createElement("style"); s.id = "fm-css"; s.textContent = css; document.head.append(s); }
  root.querySelectorAll("[data-film]:empty").forEach(e => { e.outerHTML = html(e.dataset.film); });
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !!(navigator.connection && navigator.connection.saveData), F = [...root.querySelectorAll(".fm")].map(el => ({ el, v: el.querySelector("video"), seen: 0, stop: calm, g: el.closest("[data-films]") }));
  const load = f => { if (!f.v.getAttribute("src")){ f.v.src = `/film/${f.el.dataset.film}.mp4`; f.v.preload = "auto"; } };
  const face = f => { const on = !f.v.paused; f.el.classList.toggle("run", on || f.v.currentTime > 0); const [p, s] = f.el.querySelectorAll(".fm-c button"); p.innerHTML = ic(on ? "pause" : "play"); p.setAttribute("aria-label", on ? "Metti in pausa il film" : "Avvia il film"); s.innerHTML = ic(f.v.muted ? "off" : "on"); s.setAttribute("aria-label", f.v.muted ? "Attiva l’audio" : "Disattiva l’audio"); };
  const play = f => { load(f); const p = f.v.play(); if (p) p.catch(e => { if (e.name === "NotAllowedError"){ f.stop = true; f.el.classList.add("ask"); } }); };     // iPhones in low power mode don't start films by themselves
  const row = g => g && g.scrollWidth <= g.clientWidth + 4;       // side by side: one at a time, in order
  let turn = 0;
  const pick = () => { for (const f of F){ let want = f.seen > .55 && !f.stop && !document.hidden; if (want && row(f.g)){ const G = F.filter(x => x.g === f.g && !x.stop); want = G[turn % G.length] === f; } if (want){ if (f.v.paused) play(f); } else if (!f.v.paused) f.v.pause(); } };
  const near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !calm){ load(F.find(f => f.el === e.target)); near.unobserve(e.target); } }), { rootMargin: "400px 200px" });
  const view = new IntersectionObserver(es => { es.forEach(e => { F.find(f => f.el === e.target).seen = e.intersectionRatio; }); pick(); }, { threshold: [0, .3, .56, .8] });
  const off = [];
  for (const f of F){
    if (calm) f.el.classList.add("ask"); near.observe(f.el); view.observe(f.el);
    const on = (t, k, h) => { t.addEventListener(k, h); off.push(() => t.removeEventListener(k, h)); };
    for (const k of ["play", "pause", "volumechange"]) on(f.v, k, () => face(f));
    on(f.v, "ended", () => { const G = F.filter(x => x.g === f.g && !x.stop); if (f.g && row(f.g) && G.length > 1){ turn = (G.indexOf(f) + 1) % G.length; const n = G[turn]; load(n); n.v.currentTime = 0; pick(); } else { f.v.currentTime = 0; play(f); } });
    on(f.el, "click", e => { const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.fm === "sound"){ const m = !f.v.muted; F.forEach(x => { x.v.muted = true; }); f.v.muted = m; if (!m){ f.v.currentTime = 0; f.stop = false; if (f.g && row(f.g)) turn = F.filter(x => x.g === f.g && !x.stop).indexOf(f); pick(); if (f.v.paused) play(f); } }
      else if (f.v.paused){ f.stop = false; f.el.classList.remove("ask"); if (f.g && row(f.g)) turn = F.filter(x => x.g === f.g && !x.stop).indexOf(f); f.seen = Math.max(f.seen, .6); play(f); pick(); }
      else { f.stop = true; f.v.pause(); } face(f); });
    face(f);
  }
  document.addEventListener("visibilitychange", pick); off.push(() => document.removeEventListener("visibilitychange", pick));
  return () => { near.disconnect(); view.disconnect(); off.forEach(h => h()); F.forEach(f => { f.v.pause(); f.v.removeAttribute("src"); f.v.load(); }); };
}
window.PhoenixFilm = { html, init, FILMS };
})();
