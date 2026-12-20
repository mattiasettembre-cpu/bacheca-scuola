// Prima prova la rete (sempre la versione più nuova), se non c'è usa la copia salvata: così l'app si apre anche offline.
// Cambiare VERSIONE a ogni aggiornamento: il telefono scarica i file nuovi e l'app si ricarica da sola.
const VERSIONE = "3.0.0";
const CACHE = "spazio-" + VERSIONE;
const FILE = ["./", "index.html", "app.js", "core.js", "progressi.js", "materiale.js", "manifest.webmanifest", "icone/icona-180.png", "icone/icona-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith(".json")) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow("./"))));
});
