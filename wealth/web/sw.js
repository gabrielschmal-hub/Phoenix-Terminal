// Phoenix service worker.
// 1. Keeps the app's own files on the device, so Phoenix opens without a connection. Never figures, trips or photos of yours: those are in
//    offline.js (your budget) or only on the server. The website's other pages aren't touched.
// 2. Shows notifications (letters, new expenses, reminders) and opens the app where they belong when one is tapped.
//
// The newest version always comes first: opening Phoenix asks the server, and the kept files are used only if it doesn't answer in time.
// The page and its scripts belong together, so a new version is kept, and shown, only once all of it has arrived. The scripts carry a
// fingerprint of their content in the address (tests/stamp.py), which is how one version is told from another.
const FILES = "phoenix-files-1", HOME = new URL("./", self.registration.scope).href, WAIT = 3000;
const EXTRA = ["manifest.webmanifest", "favicon.svg", "favicon-32.png", "icon-192.png", "apple-touch-icon.png", "landing/hike.webp", "landing/hike-p.webp"].map(f => new URL(f, HOME).href);
const LANG = new URL("__lang", HOME).href;                                               // written by the page: which language's scripts to keep
const scripts = (html, lang) => [...html.matchAll(/"((?:(it|pt)\/)?[\w-]+\.js\?v=[0-9a-f]{8})"/g)].filter(m => (m[2] || "en") === lang).map(m => new URL(m[1], HOME).href);
const after = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));

async function get(url){ const r = await fetch(url, { cache: "no-cache", credentials: "same-origin" }); if (!r.ok || r.redirected) throw new Error("not there"); return r; }
/* keeps one whole version; if any script doesn't arrive, the version before stays */
async function keep(html, headers){
  const c = await caches.open(FILES), lang = await c.match(LANG).then(r => r ? r.text() : "en"), want = scripts(html, lang); if (want.length < 5) return false;   // not the app (an error page, a Wi-Fi sign-in page)
  const old = await c.match(HOME); if (old && await old.text() === html && await c.match(want[0])) return true;
  const got = await Promise.all(want.map(async u => [u, await c.match(u) || await get(u)]));
  for (const [u, r] of got) await c.put(u, r);
  await c.put(HOME, new Response(html, { headers }));
  const stay = new Set([HOME, LANG, ...want, ...EXTRA]);
  await Promise.all(EXTRA.map(u => get(u).then(r => c.put(u, r)).catch(() => {})));
  for (const k of await c.keys()) if (!stay.has(k.url)) await c.delete(k);
  return true;
}
const page = (html, r) => { const h = new Headers(r.headers); h.delete("content-encoding"); h.delete("content-length"); return new Response(html, { status: r.status, headers: h }); };
async function newest(req){                                                            // the page from the server, together with its scripts
  const r = await fetch(req); if (!r.ok || r.type !== "basic") return r.status >= 500 ? Promise.reject(new Error("down")) : r;
  const html = await r.text(), out = page(html, r); if (!scripts(html, "en").length) return out;
  try { await keep(html, out.headers); } catch (e){ if (e.name !== "QuotaExceededError") throw e; }
  return out;
}
async function open(e){
  const old = await caches.open(FILES).then(c => c.match(HOME)).catch(() => null), net = newest(e.request);
  if (!old) return net.catch(() => fetch(e.request));
  e.waitUntil(net.catch(() => {}));                                                    // too late for now, in time for the next visit
  return Promise.race([net, after(self.navigator.onLine === false ? 300 : WAIT)]).then(r => r || old, () => old);
}
async function file(e, sure){
  const c = await caches.open(FILES), old = await c.match(e.request.url); if (old && sure) return old;   // the address says which version it is
  const net = fetch(e.request); if (!old) return net; e.waitUntil(net.catch(() => {}));
  return Promise.race([net, after(WAIT)]).then(r => r && r.ok ? r : old, () => old);
}

self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(get(HOME).then(async r => { const h = await r.text(); return keep(h, page(h, r).headers); }).catch(() => {})); });
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return; const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  const at = u.origin + u.pathname;
  if (e.request.mode === "navigate"){ if (at === HOME || at === HOME + "index.html") e.respondWith(open(e)); return; }
  if (/\.js$/.test(u.pathname) && /^\?v=[0-9a-f]{8}$/.test(u.search)) e.respondWith(file(e, true)); else if (EXTRA.includes(u.href)) e.respondWith(file(e, false));
});

self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) {}
  e.waitUntil(self.registration.showNotification(d.title || "Phoenix", {
    body: d.body || "", icon: "icon-192.png", badge: "icon-192.png", tag: d.tag || "letter-" + (d.kind || "x"), data: { view: d.view || "overview" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL("./#" + ((e.notification.data && e.notification.data.view) || "overview"), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    for (const c of cs) if (c.url.startsWith(self.registration.scope)) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
