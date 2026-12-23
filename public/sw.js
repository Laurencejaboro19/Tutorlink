/* TutorLink-NG service worker: faster repeat visits, an offline page, and push notifications.
   Only public, versioned files are cached. Pages and data always come from the network, so
   nothing private is ever stored here. */
const CACHE = "tl-static-v1";
const CORE = ["/offline.html", "/brand/logo-192.webp", "/brand/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Files and downloads go straight to the server, which checks how each one is being opened.
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    e.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/") || url.pathname.startsWith("/vision/")) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok && res.status === 200) c.put(request, res.clone());
        return res;
      }),
    );
  }
});

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {
    d = {};
  }
  e.waitUntil(self.registration.showNotification(d.title || "TutorLink-NG", { body: d.body || "", tag: d.tag, icon: "/brand/icon-192.png", badge: "/brand/badge-96.png", data: { url: d.url || "/notifications" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // Only ever open our own pages.
  const target = new URL(e.notification.data?.url || "/", location.origin);
  const href = target.origin === location.origin ? target.href : location.origin;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) return c.navigate(href).then((x) => (x || c).focus()).catch(() => self.clients.openWindow(href));
      return self.clients.openWindow(href);
    }),
  );
});
