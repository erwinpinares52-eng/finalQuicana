const CACHE_NAME = "quicana-shell-v7";
const APP_SHELL = [
  "./cliente/index.html",
  "./admin/admin.html",
  "./cliente/styles.css?v=7",
  "./admin/manifest.webmanifest",
  "./admin/admin.css?v=5",
  "./admin/menu.js?v=5",
  "./assets/css/ventas.css",
  "./assets/js/pwa-install.js",
  "./manifest.webmanifest",
  "./assets/pwa/icon-192.png",
  "./assets/pwa/icon-512.png"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Do not cache database, authentication, or function traffic.
  if (url.pathname.includes("/rest/v1/") || url.pathname.includes("/auth/v1/") || url.pathname.includes("/functions/v1/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(request).then(cached => cached || caches.match("./cliente/index.html"))));
    return;
  }
  // Primero la red, para que los cambios publicados se vean; la copia guardada solo se usa sin conexión.
  event.respondWith(fetch(request).then(response => {
    if (response && response.ok && response.type === "basic") {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match(request)));
});
