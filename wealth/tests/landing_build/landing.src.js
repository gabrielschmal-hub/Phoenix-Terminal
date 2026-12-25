/* Phoenix: the product page. On a first visit it opens the site (class lp-new); for people who have an account it comes under the sign-in
   form (index.html). Both lie over a photograph that stays in place; the hero here is see-through and continues on the same photograph.
   Real photographs (landing/CREDITS.md) and real pieces of the app, captured from the sample household.
   Loaded by index.html only when nobody is signed in. API: PhoenixLanding.mount(first visit?) / unmount() / to("hero" | "ask" | "in"). */
(() => {
const UI = /*FRAGMENTS*/;
const $$ = (r, s) => [...r.querySelectorAll(s)], cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ease = t => t * t * (3 - 2 * t);
const MARKD = document.querySelector(".pxbrand svg path").getAttribute("d");
const FAQ = [
  ["Does it connect to my bank?", "No. You add purchases as you go, or import a file from your bank (CSV, Excel, OFX or QIF). There is no bank login to hand over."],
  ["Can I bring my budget from YNAB?", "Yes. Export your plan there and choose the file here. Accounts, categories, transactions and what you set aside each month come with it."],
  ["Who can see my money?", "You, and the people you add to a plan. The person who runs it sees who has an account and has no screen that shows anyone's money. As with any service, whoever looks after the database could technically reach what's stored in it."],
  ["Is there an app?", "Open it on your phone and add it to the Home Screen. It opens full screen, with Face ID and notifications, and works without a connection."],
  ["Why can't I just sign up?", "Phoenix is in beta, so we let people in one at a time."],
];
const pic = (n, alt, phone, eager) => `<picture>${phone ? `<source media="(max-width:760px)" srcset="landing/${n}-p.webp">` : ""}<img src="landing/${n}.webp" alt="${alt}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></picture>`;
const ui = (k, cls, label) => `<div class="lp-ui ${cls}" role="img" aria-label="${label}"><div inert>${UI[k]}</div></div>`;
const CSS = `
html.lp-on{background:#fff;scroll-padding-top:72px} html.lp-on #pxnav,html.lp-on #fab{display:none!important}
#lp{position:relative;z-index:1;color:#1D1D1F;font:19px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:clip}
#lp *{box-sizing:border-box} #lp :where(h1,h2,h3,p):where(:not(.lp-ui *)){margin:0} #lp img{display:block} #lp .lp-in{max-width:1080px;margin:0 auto;padding:0 24px}
#lp .lp-h1,#lp .lp-h{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif;font-weight:600;letter-spacing:-.03em;text-wrap:balance}
#lp .lp-h{font-size:clamp(36px,5.2vw,64px);line-height:1.06} #lp .lp-t{font-size:clamp(18px,1.7vw,21px);color:#6E6E73;max-width:31em;margin-top:18px;text-wrap:pretty}
#lp .lp-b{font:500 17px/1 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;border:0;border-radius:999px;min-height:48px;padding:0 24px;cursor:pointer;background:#1D1D1F;color:#fff;transition:background-color .2s} #lp .lp-b:hover{background:#3A3A3C} #lp .lp-b:disabled{opacity:.5}
#lp .lp-l{all:unset;cursor:pointer;font-size:17px;line-height:48px;color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px} #lp :focus-visible{outline:3px solid #0A66E4;outline-offset:3px;border-radius:6px} #lp .lp-b:focus-visible{border-radius:999px}
#lp main>section{background:#fff} #lp .lp-nav{position:fixed;inset:0 0 auto;z-index:20;padding-top:env(safe-area-inset-top,0px);transition:background-color .3s} html.lp-on .au .mark{visibility:hidden} #lp a.lp-l{text-decoration:underline}
#lp .lp-mn{display:none;border:0;background:none;width:44px;height:44px;margin-right:-10px;padding:0;position:relative;cursor:pointer;color:inherit} #lp .lp-mn i{position:absolute;left:11px;width:22px;height:2px;border-radius:2px;background:currentColor;transition:transform .3s cubic-bezier(.22,.8,.24,1)} #lp .lp-mn i:first-child{top:17px} #lp .lp-mn i:last-child{top:25px} #lp .lp-mn[aria-expanded=true] i:first-child{transform:translateY(4px) rotate(45deg)} #lp .lp-mn[aria-expanded=true] i:last-child{transform:translateY(-4px) rotate(-45deg)}
#lp .lp-menu{position:fixed;inset:0;z-index:19;background:#fff;padding:calc(86px + env(safe-area-inset-top,0px)) 24px calc(24px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;overflow:auto} #lp .lp-menu[hidden]{display:none} #lp .lp-menu a{font:600 32px/1.1 -apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif;letter-spacing:-.03em;color:inherit;text-decoration:none;padding:13px 0} #lp .lp-menu .lp-l{font-size:19px;text-decoration:none;margin-top:10px} #lp .lp-menu .lp-b{margin-top:auto;min-height:52px} html.lp-mo{overflow:hidden} html.lp-mo #lp .lp-nav{background:none!important;-webkit-backdrop-filter:none;backdrop-filter:none} html.lp-mo #lp{z-index:3} #lp .lp-nav.on{background:rgba(255,255,255,.88);-webkit-backdrop-filter:blur(20px) saturate(160%);backdrop-filter:blur(20px) saturate(160%)}
#lp .lp-nav .lp-in{display:flex;align-items:center;gap:26px;height:58px;max-width:1240px} #lp .lp-logo{display:flex;align-items:center;gap:8px;font-size:18px;font-weight:600;letter-spacing:-.02em;margin-right:auto;white-space:nowrap} #lp .lp-logo em{font:500 12px/1 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;letter-spacing:0;border:1px solid currentColor;border-radius:99px;padding:4px 8px;opacity:.72} #lp .lp-si{transition:opacity .25s,visibility .25s,background-color .2s} #lp .lp-nav.top .lp-si{opacity:0;visibility:hidden} #lp .lp-sheet h3{margin-top:0} #lp .lp-logo svg{width:27px;height:21px;fill:#1D1D1F} #lp .lp-nav.on .lp-logo svg{fill:#F28C28} #lp .lp-nav .lp-l{font-size:15px;line-height:44px;text-decoration:none} #lp .lp-nav .lp-l:hover{text-decoration:underline;text-underline-offset:4px} #lp .lp-nav .lp-b{min-height:34px;padding:0 16px;font-size:14.5px;position:relative} #lp .lp-nav .lp-b::after{content:"";position:absolute;inset:-5px 0}

#lp main>.lp-hero{height:170svh;position:relative;background:none} #lp .lp-pin{position:sticky;top:0;height:100lvh;min-height:560px;overflow:hidden}
#lp .lp-hero .lp-in{position:relative;height:100%;max-width:1240px} #lp .lp-ht{position:absolute;left:24px;top:clamp(104px,17svh,190px);max-width:640px;opacity:calc(var(--a,1) - var(--p,0)*2.6);transform:translateY(calc(var(--p,0)*-120px))}
#lp .lp-h1{font-size:clamp(44px,6.1vw,84px);line-height:1.01;letter-spacing:-.04em} #lp .lp-ht p{font-size:clamp(18px,1.7vw,22px);line-height:1.4;max-width:25em;margin-top:22px} #lp .lp-note{position:absolute;left:24px;right:24px;top:calc(100svh - 20px);transform:translateY(-100%);font-size:13px;line-height:1.35;color:#fff;opacity:calc(1 - var(--p,0)*4)} #lp .lp-day .lp-sm{font-size:14px;color:#6E6E73;margin-top:16px} #lp .lp-c{display:flex;gap:6px 24px;flex-wrap:wrap;margin-top:26px;align-items:center}
#lp .lp-ph{position:absolute;right:6%;top:23svh;width:clamp(290px,25vw,350px);padding:9px;border-radius:52px;background:#1D1D1F;transform:translate(calc(var(--c,0)*var(--p,0)),calc(var(--p,0)*var(--up,-15svh)))} #lp .lp-ph div{border-radius:43px;overflow:hidden;background:#F5F4F0;padding-top:16px} #lp .lp-ph img{width:100%;height:auto}

/* a first visit: the page opens here, with the app already in view */
#lp:not(.lp-new) .lp-jn,#lp.lp-new .lp-ol{display:none} #lp.lp-new .lp-ht{animation:lp-in .5s ease both} #lp.lp-new .lp-ph{animation:lp-in .7s ease .1s both} @keyframes lp-in{from{opacity:0}} #lp.lp-new .lp-nav:not(.on) .lp-si{background:rgba(255,255,255,.62);color:#1D1D1F} #lp.lp-new .lp-nav:not(.on) .lp-si:hover{background:rgba(255,255,255,.85)}

#lp .lp-say{padding:16vh 0} #lp .lp-say p{font-size:clamp(30px,4.5vw,54px);line-height:1.16;font-weight:600;letter-spacing:-.028em;max-width:19em;text-wrap:pretty} #lp .lp-say i{font-style:normal;opacity:var(--o,1)}

#lp .lp-fm{padding:0 0 15vh} #lp .lp-fm .lp-in{max-width:1240px} #lp .lp-fr{max-width:1240px;margin:56px auto 0;padding:0 24px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px} #lp .lp-fr h3{font-size:21px;line-height:1.3;font-weight:600;letter-spacing:-.015em;margin-top:20px} #lp .lp-fr p{color:#6E6E73;font-size:17px;margin-top:4px;text-wrap:pretty} #lp .lp-fr .lp-l{font-size:16px;line-height:44px;display:inline-block}
#lp .lp-pay{padding-top:2vh} #lp .lp-grow{height:145svh;position:relative;margin-top:7vh} #lp .lp-gp{position:sticky;top:0;height:100lvh;overflow:hidden} #lp .lp-gp picture{position:absolute;inset:0;clip-path:inset(calc(var(--i,0)*7svh) calc(var(--i,0)*11vw) round calc(var(--i,0)*28px))} #lp .lp-gp picture img{width:100%;height:100%;object-fit:cover;transform:scale(calc(1.14 - var(--p,0)*.14))}
#lp .lp-sheet{position:absolute;left:50%;top:50%;width:min(440px,calc(100vw - 40px));transform:translate(-50%,calc(-50% + var(--s,0)*110svh));background:#fff;border-radius:24px;padding:26px 24px}

#lp .lp-day{padding:15vh 0 14vh} #lp .lp-day .lp-ui{margin-top:64px} #lp .lp-day .r9{border:0;box-shadow:none;background:#F5F5F7;border-radius:28px;padding:40px;margin:0;display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);gap:0 48px} #lp .r9>.row,#lp .r9>.ov-lead{grid-column:1/-1} #lp .lp-day .r9-soon{align-self:center;margin:0} #lp .lp-day .r9-soon li{padding:15px 0;font-size:16px} #lp .lp-day .r9-read{background:#fff;font-size:16px;padding:12px 16px} #lp .lp-day .r9-w{margin-top:14px} #lp .lp-day .ov-h{font-size:22px} #lp .lp-day .ov-lead{font-size:17px}
#lp .lp-mv .r9-line{stroke-dasharray:var(--d,1) 1} #lp .lp-mv .r9-svg circle,#lp .lp-mv .r9-svg path[opacity]{opacity:calc((var(--d,1) - .8)*5)} #lp .lp-mv .r9-svg path[opacity]{opacity:calc((var(--d,1) - .8)*.45)}





#lp .lp-do{padding:0 0 15vh} #lp .lp-dg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:44px} #lp .lp-dg a{color:inherit;text-decoration:none;display:block} #lp .lp-dp{display:block;aspect-ratio:4/5;border-radius:20px;overflow:hidden;background:#F1EEE6} #lp .lp-dp img{width:100%;height:100%;object-fit:cover;transition:transform .5s cubic-bezier(.2,.7,.2,1)} #lp .lp-dg a:hover img{transform:scale(1.035)} #lp .lp-dg b{display:block;font-size:20px;font-weight:600;letter-spacing:-.015em;margin-top:14px;line-height:1.3} #lp .lp-dg b+span{display:block;color:#6E6E73;font-size:16px;line-height:1.4;text-wrap:pretty}
#lp .lp-rc{font:600 clamp(30px,3.4vw,44px)/1 -apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,system-ui,sans-serif;letter-spacing:-.04em;font-style:normal;height:100%;display:flex;flex-direction:column;justify-content:flex-end;padding:0 18px 20px;font-variant-numeric:tabular-nums} #lp .lp-rc u{text-decoration:none;font-size:15px;font-weight:500;letter-spacing:0;border-top:2px dashed #C9C4B8;padding-top:16px;margin-bottom:8px;color:#6E6E73}
#lp .lp-faq{padding:0 0 15vh} #lp .lp-faq .lp-in{display:grid;grid-template-columns:1fr 1.7fr;gap:32px 64px} #lp details.lp-q{border-top:1px solid #D2D2D7} #lp details.lp-q:last-child{border-bottom:1px solid #D2D2D7} #lp .lp-q summary{list-style:none;cursor:pointer;padding:19px 44px 19px 0;font-size:19px;font-weight:600;letter-spacing:-.012em;position:relative} #lp summary::-webkit-details-marker{display:none} #lp .lp-q summary::after{content:"";position:absolute;right:8px;top:27px;width:10px;height:10px;border:solid #6E6E73;border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .25s} #lp .lp-q[open] summary::after{transform:translateY(5px) rotate(225deg)} #lp .lp-q p{padding:0 44px 24px 0;color:#6E6E73;font-size:17px;max-width:36em}

#lp .lp-ask{display:grid;grid-template-columns:1fr 1fr;min-height:86svh;background:#F5F5F7} #lp .lp-ask .lp-im{position:relative;overflow:hidden} #lp .lp-im img{position:absolute;left:0;top:-9%;width:100%;height:118%;object-fit:cover;transform:translateY(calc((var(--v,.5) - .5)*14%))} #lp .lp-ask .lp-tx{align-self:center;padding:90px clamp(24px,6vw,96px);width:100%;max-width:620px}
#lp form{display:grid;gap:14px;margin-top:34px} #lp form label{font-size:15px;color:#6E6E73;display:grid;gap:6px} #lp form label[hidden]{display:none} #lp form input{font:17px/1.2 -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;padding:15px 16px;border-radius:12px;border:1px solid #C7C7CC;background:#fff;color:#1D1D1F;width:100%} #lp form .lp-m{min-height:1.5em;font-size:16px} #lp form .lp-m.bad{color:#C4281E} #lp .lp-hp{position:absolute;left:-9999px} #lp form .lp-b{justify-self:start}
#lp footer{font-size:14px;color:#6E6E73;padding:26px 0 calc(34px + env(safe-area-inset-bottom,0px));background:#F5F5F7;border-top:1px solid #D2D2D7} #lp footer .lp-in{display:flex;gap:0 26px;flex-wrap:wrap} #lp footer .lp-l{font-size:14px;line-height:44px} #lp footer span{line-height:44px} #lp footer details,#lp .lp-lg{flex-basis:100%} #lp .lp-lg{display:flex;gap:0 26px;flex-wrap:wrap} #lp .lp-lg [aria-current]{text-decoration:none;color:#1D1D1F} #lp footer summary{cursor:pointer;line-height:44px} #lp footer a{color:inherit}
#lp .lp-ui{font-size:16px;line-height:1.45} #lp .lp-ui button{cursor:default} #lp .lp-nav button{white-space:nowrap}

@media (max-width:1020px){ #lp .lp-nav .lp-x{display:none} #lp .lp-mn{display:block} #lp .lp-nav .lp-in{gap:10px} }
@media (max-width:365px){ #lp .lp-logo em{display:none} }
@media (max-width:860px){
#lp .lp-fm{padding-bottom:13vh} #lp .lp-fr{margin-top:34px;grid-template-columns:repeat(3,min(74vw,330px));gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding:0 24px;scrollbar-width:none} #lp .lp-fr::-webkit-scrollbar{display:none} #lp .lp-fr article{scroll-snap-align:start;min-width:0}
#lp .lp-nav .lp-in{gap:10px;padding:0 18px;height:54px} #lp .lp-logo{font-size:17px} #lp .lp-logo svg{width:25px} #lp .lp-nav .lp-b{padding:0 14px}
#lp .lp-note{text-align:center} #lp .lp-ht{left:24px;right:24px;top:max(92px,12svh)} #lp .lp-h1{font-size:clamp(36px,11.3vw,56px)} #lp .lp-ht p{font-size:18px;margin-top:16px} #lp .lp-c{margin-top:18px}
#lp .lp-ph{right:auto;left:50%;top:100svh;width:min(76vw,300px,37svh);transform:translate(-50%,calc(var(--p,0)*var(--up,-88svh)))}
#lp.lp-new .lp-note{display:none} #lp.lp-new .lp-c{gap:4px 16px} #lp.lp-new .lp-ht .lp-b{font-size:16.5px;padding:0 21px} #lp.lp-new .lp-ht .lp-l{font-size:16px}
#lp .lp-say{padding:13vh 0} #lp .lp-day{padding:13vh 0 12vh} #lp .lp-day .lp-ui{margin:40px -8px 0} #lp .lp-day .r9{grid-template-columns:minmax(0,1fr);padding:24px 20px;border-radius:24px} #lp .lp-day .r9-soon{margin-top:12px} #lp .lp-day .r9-soon li{padding:11px 0}
#lp .lp-gp picture{clip-path:inset(calc(var(--i,0)*8svh) calc(var(--i,0)*24px) round calc(var(--i,0)*24px))} #lp .lp-sheet{width:calc(100vw - 24px);max-width:440px;padding:22px 20px;border-radius:22px}
#lp .lp-do{padding-bottom:13vh} #lp .lp-dg{grid-template-columns:1fr 1fr;gap:24px 14px;margin-top:28px} #lp .lp-dp{aspect-ratio:1;border-radius:18px} #lp .lp-dg b{font-size:18px;margin-top:10px} #lp .lp-dg b+span{font-size:15px}
#lp .lp-faq .lp-in{grid-template-columns:minmax(0,1fr)} #lp .lp-faq{padding-bottom:12vh}
#lp .lp-ask{grid-template-columns:1fr} #lp .lp-ask .lp-im{height:42svh} #lp .lp-ask .lp-im img{object-position:50% 80%} #lp .lp-ask .lp-tx{padding:44px 24px 56px} #lp form .lp-b{justify-self:stretch}
}
@media (max-width:500px){ #lp .lp-h1{text-wrap:wrap} }
@media (max-width:360px){ #lp .lp-sheet>div{zoom:.84} }
@media (max-height:640px) and (min-width:861px){ #lp .lp-ht{top:84px} #lp .lp-h1{font-size:52px} }
@media (prefers-reduced-motion:reduce){ #lp *{transition:none!important;animation:none!important} #lp main>.lp-hero{height:auto} #lp .lp-grow{height:auto} #lp .lp-pin,#lp .lp-gp{position:relative} }
`;
const INV = () => !!(S.invite || window.Trips && Trips.pending());      // already invited: the form at the top is theirs
const PRE = LANG === "en" ? "" : LANG + "/";                    // the website pages in this language
const PAGES = [["what-you-get", "What you get"], ["trips", "Trips"], ["pricing", "Pricing"], ["your-data", "Your data"], ["about", "About"]];
const FILM = [["payday", "Payday", "One month runs out twelve days early. The next one has a plan."], ["rome", "A weekend in Rome", "Four friends, twelve little debts, two payments."], ["bike", "The bike", "The bank says yes. The month says not yet."]];
const DOORS = [["what-you-get", "What you get", "One month, from payday to the last day.", `<img src="landing/city-p.webp" alt="" loading="lazy" decoding="async">`], ["trips", "Trips", "One link, and everyone ends up even.", `<img src="landing/sea.webp" alt="" loading="lazy" decoding="async">`], ["pricing", "Pricing", "The whole receipt.", `<i class="lp-rc"><u>Total</u>€0.00</i>`], ["your-data", "Your data", "Who can see what.", `<img src="landing/walk.webp" alt="" loading="lazy" decoding="async">`]];
const LOGO = `<svg viewBox="0 0 89 69" aria-hidden="true"><path fill-rule="evenodd" d="${MARKD}"/></svg>`;
const SAY = "When your pay arrives, Phoenix sets aside what the month needs. Then it shows you the next 90 days of your account, so you see a tight week while there's still time to do something about it.";
const html = mv => `<style>${CSS}</style>
<nav class="lp-nav" aria-label="Phoenix"><div class="lp-in"><span class="lp-logo">${LOGO}<span>Phoenix</span><em>Beta</em></span>${PAGES.map(([h, t]) => `<a class="lp-l lp-x" href="${PRE}${h}">${t}</a>`).join("")}<button class="lp-b lp-si" type="button" data-lp="in">Sign in</button>${langMenu()}<button class="lp-mn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="lp-menu"><i></i><i></i></button></div></nav>
<div class="lp-menu" id="lp-menu" hidden>${PAGES.map(([h, t]) => `<a href="${PRE}${h}">${t}</a>`).join("")}<button class="lp-b" type="button" data-lp="in">Sign in</button></div>
<main class="${mv ? "lp-mv" : ""}">
<section class="lp-hero"><div class="lp-pin"><div class="lp-in">
  <div class="lp-ht"><h2 class="lp-h1">Know you're fine until payday.</h2><p>Phoenix is a budgeting app for you and the people you live with.<span class="lp-jn"> It's free while it's in beta.</span></p><div class="lp-c">${INV() ? `<button class="lp-b" type="button" data-lp="in">Create your account</button><button class="lp-l" type="button" data-lp="try">Try it with sample data</button>` : `<button class="lp-b lp-jn" type="button" data-lp="ask">Join the beta</button><button class="lp-l lp-jn" type="button" data-lp="try">Try it with sample data</button><button class="lp-b lp-ol" type="button" data-lp="try">Try it with sample data</button>`}</div></div><p class="lp-sm lp-note">The screens on this page use sample data from an invented household.</p>
  <div class="lp-ph"><div><img src="landing/app.webp" width="1170" height="2532" alt="The Phoenix overview on a phone. It says: You're fine until payday."></div></div></div></div></section>
<section class="lp-say" id="lp-what"><div class="lp-in"><p>${SAY.split(" ").map(w => `<i>${w}</i>`).join(" ")}</p></div></section>
<section class="lp-fm" id="lp-films"><div class="lp-in"><h2 class="lp-h">A month, a weekend, a bike.</h2><p class="lp-t">Three ordinary stories, half a minute each.</p></div><div class="lp-fr" data-films>${FILM.map(([k, t, p]) => `<article><div data-film="${k}"></div><h3>${t}</h3><p>${p}</p></article>`).join("")}</div></section>
<section class="lp-pay"><div class="lp-in"><h2 class="lp-h">A plan for your pay, the day it lands.</h2><p class="lp-t">Bills are covered first, then everyday spending, then goals. Change what you like and approve it.</p></div>
  <div class="lp-grow"><div class="lp-gp">${pic("market", "Bowls of spices, dried flowers and pigments on a market stall", 1)}${ui("pay", "lp-sheet", "A payday plan of €3,103.11 shared between bills, everyday spending and goals")}</div></div></section>
<section class="lp-day"><div class="lp-in"><h2 class="lp-h">The next 90 days, on one line.</h2><p class="lp-t">Rent, subscriptions, the card payment, your next pay. If your account is going to run low, you'll know which day.</p>${ui("r9", "", "Expected balance for the next 90 days. The lowest point is Sunday 31 January at €4,395.46")}<p class="lp-sm">Sample data from an invented household.</p></div></section>
<section class="lp-do" id="lp-more"><div class="lp-in"><h2 class="lp-h">Have a look around.</h2><div class="lp-dg">${DOORS.map(([h, t, p, i]) => `<a href="${PRE}${h}"><span class="lp-dp">${i}</span><b>${t}</b><span>${p}</span></a>`).join("")}</div></div></section>
<section class="lp-faq" id="lp-faq"><div class="lp-in"><h2 class="lp-h">Questions</h2><div>${FAQ.map(([q, a]) => `<details class="lp-q"><summary>${q}</summary><p>${a}</p></details>`).join("")}</div></div></section>
<section class="lp-ask" id="lp-ask"><div class="lp-im">${pic("dunes", "Footprints crossing a sand dune in evening light")}</div><div class="lp-tx"><h2 class="lp-h">Join the beta</h2><p class="lp-t">Leave your name and e-mail. A person reads every request, so give us a day. We use them only to answer you.</p>
  <form novalidate><label>Your name<input name="n" autocomplete="name" maxlength="60" required></label><label>E-mail<input name="e" type="email" autocomplete="email" inputmode="email" maxlength="200" required></label><label>How did you hear about it? (optional)<input name="w" maxlength="300"></label><input class="lp-hp" name="site" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="lp-b" type="submit">Join the beta</button><p class="lp-m" role="status"></p></form></div></section>
</main>
<footer><div class="lp-in"><span>Phoenix, made in Milan</span>${PAGES.map(([h, t]) => `<a class="lp-l" href="${PRE}${h}">${t}</a>`).join("")}<button class="lp-l" type="button" data-lp="in">Sign in</button><button class="lp-l" type="button" data-lp="privacy">Who can see what</button><button class="lp-l" type="button" data-act="acLegal" data-v="privacy">Privacy notice</button><button class="lp-l" type="button" data-act="acLegal" data-v="terms">Terms of use</button><div class="lp-lg" role="group" aria-label="Language">${LANGS.map(([k, l]) => `<a class="lp-l" href="./?lang=${k}" lang="${k}" hreflang="${k}"${k === LANG ? " aria-current=\"true\"" : ""}>${l}</a>`).join("")}</div><details><summary>Photographs</summary>Dune walkers, market and rooftops: Budgie Backgrounds, public domain (CC0). Sea: Nattu Adnan, Unsplash. Footprints: David Emrich, Unsplash. Two walkers: Evening Breeze by Asahachi Kono, public domain (CC0).</details></div></footer>`;

let el = null, off = [], jump = null, place = null;
function mount(first){
  if (el){ if (el.classList.contains("lp-new") !== !!first){ el.classList.toggle("lp-new", !!first); place(); } return; } const rm = matchMedia("(prefers-reduced-motion: reduce)").matches, root = document.documentElement;
  root.classList.add("lp-on");
  el = document.createElement("div"); el.id = "lp"; el.className = first ? "lp-new" : ""; el.innerHTML = html(!rm); document.body.appendChild(el);
  const on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); }, q = s => el.querySelector(s);
  const nav = q(".lp-nav"), hero = q(".lp-hero"), pin = q(".lp-pin"), ph = q(".lp-ph"), ht = q(".lp-ht"), say = q(".lp-say p"), words = $$(say, "i"), grow = q(".lp-grow"), gp = q(".lp-gp"), sheet = q(".lp-sheet"), day = q(".lp-day .lp-ui"), ims = $$(el, ".lp-im");
  let raf = 0;
  const paint = () => { raf = 0; const vh = innerHeight, phone = innerWidth <= 860;
    const T = el.offsetTop, end = T + hero.offsetHeight, bg = document.getElementById("aubg");        // the form's height comes first
    nav.classList.toggle("top", scrollY < T - vh * .45); nav.classList.toggle("on", scrollY > end - vh + 30 || rm && scrollY > T + 40); if (bg) bg.classList.toggle("off", scrollY > end + 40);
    const ground = scrollY + vh > el.querySelector(".lp-ask").getBoundingClientRect().top + scrollY + vh * .4 ? "#F5F5F7" : "#FFFFFF"; barTint(nav.classList.contains("on") ? "#FFFFFF" : SKY, scrollY + vh > end + 8 ? ground : SAND);
    const cue = document.querySelector(".au-cue"); if (cue) cue.style.opacity = cl(1 - scrollY / 140).toFixed(2);
    if (rm) return;
    ht.style.setProperty("--a", cl((scrollY - T + vh * .42) / (vh * .3)).toFixed(3));       // the headline comes in once it's over the sky
    const h = cl((scrollY - T) / (hero.offsetHeight - vh)); pin.style.setProperty("--p", ease(h).toFixed(4)); if (bg) bg.style.setProperty("--p", ease(h).toFixed(4));
    if (scrollY < end){ const H = ph.offsetHeight, top = ph.offsetTop; ph.style.setProperty("--up", Math.round((vh - H) / 2 + 22 - top) + "px"); if (!phone) ph.style.setProperty("--c", Math.round((ph.offsetParent.clientWidth - ph.offsetWidth) / 2 - ph.offsetLeft) + "px"); }
    let r = say.getBoundingClientRect(); if (r.top < vh && r.bottom > 0){ const k = cl((vh * .82 - r.top) / (vh * .42 + r.height * .55)) * (words.length + 5); words.forEach((w, i) => w.style.setProperty("--o", (.16 + .84 * cl((k - i) / 5)).toFixed(2))); }
    r = grow.getBoundingClientRect(); if (r.top < vh && r.bottom > 0){ const run = r.height - vh; gp.style.setProperty("--i", (1 - ease(cl((vh * .55 - r.top) / (vh * .55)))).toFixed(3)); const p = cl(-r.top / run); gp.style.setProperty("--p", p.toFixed(3)); sheet.style.setProperty("--s", Math.pow(1 - cl((p - .08) / .62), 2).toFixed(4)); }
    r = day.getBoundingClientRect(); if (r.top < vh && r.bottom > 0) day.style.setProperty("--d", cl((vh * .8 - r.top) / (vh * .55)).toFixed(3));
    for (const m of ims){ r = m.getBoundingClientRect(); if (r.top < vh && r.bottom > 0) m.style.setProperty("--v", ((vh - r.top) / (vh + r.height)).toFixed(3)); }
  };
  const ask = () => { if (!raf) raf = requestAnimationFrame(paint); };
  place = () => { ph.style.top = innerWidth <= 860 && el.classList.contains("lp-new") ? Math.round(Math.max(ht.offsetTop + ht.offsetHeight + 30, innerHeight * .54)) + "px" : ""; paint(); };       // on a phone the app looks in from below the words
  on(window, "scroll", ask, { passive: true }); on(window, "resize", place); on(q(".lp-ph img"), "load", ask); place(); off.push(() => cancelAnimationFrame(raf));
  const go = n => n.scrollIntoView({ behavior: rm || Math.abs(n.getBoundingClientRect().top) > innerHeight * 3 ? "instant" : "smooth" });
  jump = k => { if (k === "in" && el.classList.contains("lp-new")){ location.hash = "signin"; if (matchMedia("(pointer:fine)").matches) setTimeout(() => document.getElementById("au-email")?.focus({ preventScroll: true }), 120); }
    else if (k === "in"){ root.scrollIntoView({ behavior: scrollY > innerHeight * 3 || rm ? "instant" : "smooth" }); if (matchMedia("(pointer:fine)").matches) document.getElementById("au-email")?.focus({ preventScroll: true }); }
    else if (k === "ask"){ go(q(".lp-ask .lp-tx")); q("form input").focus({ preventScroll: true }); } else go(hero); };
  const menu = q(".lp-menu"), mn = q(".lp-mn"), open = v => { menu.hidden = !v; mn.setAttribute("aria-expanded", v); mn.setAttribute("aria-label", v ? "Close the menu" : "Menu"); root.classList.toggle("lp-mo", v); for (const x of [q("main"), q("footer"), document.getElementById("app")]) if (x) x.inert = v; if (v) menu.querySelector("a").focus({ preventScroll: true }); };
  on(mn, "click", () => open(menu.hidden)); on(window, "keydown", e => { if (e.key === "Escape" && !menu.hidden){ open(false); mn.focus(); } }); on(window, "resize", () => { if (innerWidth > 1020 && !menu.hidden) open(false); }); off.push(() => { root.classList.remove("lp-mo"); const a = document.getElementById("app"); if (a) a.inert = false; });
  const films = () => { if (el && window.PhoenixFilm) off.push(PhoenixFilm.init(el)); }; if (window.PhoenixFilm) films(); else { const x = document.createElement("script"); x.src = (LANG === "en" ? "" : LANG + "/") + "film.js"; x.onload = films; document.head.appendChild(x); }
  const hash = () => { const h = location.hash.slice(1); if (h === "ask") jump("ask"); else if (h === "questions") go(q("#lp-faq")); else if (h === "films") go(q("#lp-films")); }; on(window, "hashchange", hash); setTimeout(() => el && hash(), 80);
  on(el, "click", e => { const b = e.target.closest("[data-lp],[data-to]"); if (!b) return; if (!menu.hidden) open(false); if (b.dataset.to) return go(q("#" + b.dataset.to)); const k = b.dataset.lp;
    if (k === "in" || k === "ask") jump(k); else if (k === "try") location.href = "./?demo#overview"; else if (k === "privacy") V26.pvOpen(); });
  const form = q("form"), msg = q(".lp-m"), say2 = (t, bad) => { msg.textContent = t; msg.classList.toggle("bad", !!bad); };
  on(form, "submit", async e => { e.preventDefault(); const n = form.n.value.trim(), m = form.e.value.trim();
    if (!n){ say2("Type your name.", 1); form.n.focus(); return; } if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)){ say2("That e-mail doesn't look complete.", 1); form.e.focus(); return; } if (form.site.value){ say2("Sent."); return; }
    const b = form.querySelector("button"); b.disabled = true; say2("Sending…");
    try { const r = await fetch(SUPA.url + "/rest/v1/rpc/pw_request_access", { method: "POST", headers: { apikey: SUPA.key, "Content-Type": "application/json" }, body: JSON.stringify({ p_email: m, p_name: n, p_note: form.w.value.trim() }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "");
      say2(`Sent. When it's your turn, you get a personal link to create your account with ${m}.`); $$(form, "label").forEach(x => x.hidden = true); b.hidden = true; }
    catch (err){ say2(err.message && err.message.length < 90 && !/fetch/i.test(err.message) ? err.message : "It didn't go through. Check your connection and try again.", 1); } b.disabled = false; });
}
function unmount(){ if (!el) return; off.forEach(f => f()); off = []; el.remove(); el = null; document.documentElement.classList.remove("lp-on"); const bg = document.getElementById("aubg"); if (bg){ bg.classList.remove("off"); bg.style.removeProperty("--p"); barTint(SKY, SAND); } scrollTo(0, 0); }
window.PhoenixLanding = { mount, unmount, to: k => jump && el && jump(k) };
})();
