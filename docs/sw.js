// WieselPlus Service Worker: macht die App installierbar und zeigt bei schlechtem Netz den letzten Stand.
// Immer erst aus dem Netz, nur bei Fehler aus dem Cache (Daten bleiben so aktuell). Firebase/Google laufen am Cache vorbei.
const CACHE = 'wieselplus-v180';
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
// Push (Firebase Cloud Messaging, nur Daten-Nachrichten): {data: {title, body, url, tag}}
self.addEventListener('push', e => {
  let d = {}; try { const j = e.data?.json() || {}; d = { ...(j.notification || {}), ...(j.data || {}) }; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'WieselPlus', {
    body: d.body || '', tag: d.tag || undefined, data: { url: d.url || './' }, icon: 'icons/ball-192.png', badge: 'icons/ball-192.png',
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.registration.scope) && 'focus' in c) { await c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  })());
});
