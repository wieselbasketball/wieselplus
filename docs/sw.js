// WieselPlus Service Worker: macht die App installierbar und zeigt bei schlechtem Netz den letzten Stand.
// Immer erst aus dem Netz, nur bei Fehler aus dem Cache (Daten bleiben so aktuell). Firebase/Google laufen am Cache vorbei.
const CACHE = 'wieselplus-v14';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      // no-cache: beim Server nachfragen (ETag), damit neue Versionen sofort ankommen statt nach bis zu 10 Min. Browser-Cache
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) { const c = await caches.open(CACHE); c.put(u.origin + u.pathname, r.clone()); }
      return r;
    } catch (err) {
      const hit = await caches.match(u.origin + u.pathname);
      if (hit) return hit;
      throw err;
    }
  })());
});
