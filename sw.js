const CACHE = "score-flow-v6";
const ASSETS = ["./", "./index.html", "./style.css", "./manifest.json", "./js/core.js", "./js/tab.js", "./js/tab-model.js", "./js/staff.js", "./js/guitar.js", "./js/store.js", "./js/play.js", "./js/app.js",
  "./vendor/pdfjs/pdf.min.mjs", "./vendor/pdfjs/pdf.worker.min.mjs",
  "./sample/sample-1.jpg", "./sample/sample-2.jpg", "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith("score-flow-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// 最新を優先し、圏外ではキャッシュで動く
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
