const CACHE_NAME = 'timer-pwa-20261222235603';
const FONT_CACHE = 'timer-fonts-v1';

// これがそろわないとアプリが開けないので、全部保存できてから新しい版に切り替える
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './theme-yume.css',
  './xlsx-exporter.js',
  './app.js',
  './manifest.json'
];
const IMAGE_ASSETS = [
  './theme/bg.jpg',
  './theme/bow-hd.webp',
  './theme/chara.webp',
  './theme/kuromi.jpg',
  './theme/mymelody.jpg',
  './theme/kitty.jpg',
  './theme/cinnamon.jpg',
  './theme/kikilala.jpg',
  './icon-192.png',
  './icon-512.png'
];
// 電波が弱いとき、この時間だけ待って返事がなければ保存してあるものを使う
const SLOW_NETWORK_MS = 4000;

// ブラウザ側の古いキャッシュではなく、必ずサーバーの最新を保存する
const fresh = (url) => new Request(url, { cache: 'reload' });

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS.map(fresh));
    await Promise.allSettled(IMAGE_ASSETS.map((url) => cache.add(fresh(url))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== FONT_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 「app.js?v=...」のような版番号つきでも、保存してある「app.js」を見つけられるようにする
async function findSaved(request) {
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match(request)) ||
    (await cache.match(request, { ignoreSearch: true })) ||
    (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
}

async function networkFirst(event) {
  const { request } = event;
  const netReq = request.mode === 'navigate'
    ? new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(request, { cache: 'no-cache' });

  const network = fetch(netReq).then(async (res) => {
    if (res.status === 200) {
      const copy = res.clone();
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, copy).catch(() => {});
    }
    return res;
  });
  event.waitUntil(network.catch(() => {}));

  let timerId;
  const slow = new Promise((resolve) => { timerId = setTimeout(() => resolve(null), SLOW_NETWORK_MS); });
  try {
    const res = await Promise.race([network, slow]);
    if (res) return res;
    return (await findSaved(request)) || (await network);
  } catch (_) {
    return (await findSaved(request)) || Response.error();
  } finally {
    clearTimeout(timerId);
  }
}

// 文字のデザイン（Google Fonts）も保存して、電波がなくても同じ見た目にする
async function fontFirst(event) {
  const cache = await caches.open(FONT_CACHE);
  const saved = await cache.match(event.request);
  if (saved) return saved;
  const res = await fetch(event.request);
  if (res.ok || res.type === 'opaque') {
    event.waitUntil(cache.put(event.request, res.clone()).catch(() => {}));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.includes('/api/')) return;
    event.respondWith(networkFirst(event));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(fontFirst(event));
  }
});
