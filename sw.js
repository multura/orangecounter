const CACHE_NAME = 'mandarin-cache-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './main.js',
  'https://fonts.googleapis.com/icon?family=Material+Icons'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  // simple cache-first strategy
  e.respondWith(
    caches.match(e.request).then(resp => {
      if (resp) return resp;
      return fetch(e.request).then(r => {
        // optionally cache new GET requests for future
        if (e.request.method === 'GET' && r && r.status === 200 && r.type !== 'opaque') {
          const copy = r.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(e.request, copy));
        }
        return r;
      }).catch(()=> caches.match('./'));
    })
  );
});