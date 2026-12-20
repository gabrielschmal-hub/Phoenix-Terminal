// Phoenix Wealth service worker: shows letter notices and opens the app when tapped.
// It caches nothing, so the app is always the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) {}
  e.waitUntil(self.registration.showNotification(d.title || "Phoenix Wealth", {
    body: d.body || "", icon: "icon-192.png", badge: "icon-192.png", tag: "letter-" + (d.kind || "x"), data: { view: d.view || "overview" }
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
