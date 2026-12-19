const CACHE_NAME = 'timer-pwa-20261219163306';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './theme-yume.css',
  './theme/bg.jpg',
  './theme/bow.png',
  './theme/bow.webp',
  './theme/chara.png',
  './theme/kuromi.jpg',
  './theme/mymelody.jpg',
  './theme/kitty.jpg',
  './theme/cinnamon.jpg',
  './theme/kikilala.jpg',
  './xlsx-exporter.js',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) {
    return;
  }
  // Same-origin GETs always revalidate with the server so updates show on the next open
  let netReq = event.request;
  if (event.request.method === 'GET' && url.origin === self.location.origin) {
    netReq = event.request.mode === 'navigate'
      ? new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' })
      : new Request(event.request, { cache: 'no-cache' });
  }
  event.respondWith(
    fetch(netReq)
      .then((res) => {
        if (event.request.method === 'GET' && res.status === 200 && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
