// CINEMATECA Â· service worker: la aplicaciÃ³n abre sin conexiÃ³n; las imÃ¡genes de TMDB quedan en cachÃ©.
const VERSION = 'cinemateca-v46';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/print.css', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/util.js', 'js/i18n.js', 'js/settings.js', 'js/genres.js', 'js/db.js', 'js/store.js', 'js/tmdb.js', 'js/watch.js', 'js/sync.js', 'js/components.js', 'js/tagsuggest.js', 'js/tvnav.js',
  'js/views/search.js', 'js/views/detail.js', 'js/views/collection.js', 'js/views/settings.js', 'js/views/print.js', 'js/views/import.js', 'js/views/lists.js', 'js/views/family.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'cinemateca-img').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // Red primero, siempre revalidando con el servidor (para recibir actualizaciones); cachÃ© si no hay conexiÃ³n.
    const fresh = e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request, { cache: 'no-cache' });
    e.respondWith(fresh.then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
  } else if (url.hostname === 'image.tmdb.org') {
    e.respondWith(caches.open('cinemateca-img').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') c.put(e.request, r.clone());
      return r;
    }));
  }
});
