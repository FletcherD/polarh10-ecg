// Serves the app from a local copy so it opens offline. Each visit refreshes the copy for the next one.
const CACHE = 'polarh10-ecg';
const FILES = ['./', 'app.js', 'polar.js', 'recorder.js', 'recordings.js', 'store.js', 'time-chart.js', 'time.js', 'views.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

// addAll stores all files or none, so versions are never mixed.
async function refresh() {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(file => new Request(file, { cache: 'no-cache' })));
}

self.addEventListener('install', event => event.waitUntil(refresh().then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data === 'refresh') event.waitUntil(refresh());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(event.request, { ignoreSearch: true }) ?? fetch(event.request);
  })());
});
