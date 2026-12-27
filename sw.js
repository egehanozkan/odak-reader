const CACHE_NAME = 'odak-cache-v1.1.2';

// Uygulamanin calismasi icin gereken her sey kendi sunucumuzda; ilk acilista cihaza indirilir.
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './tailwind.css',
  './manifest.json',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/jszip.min.js',
  './src/app.js',
  './src/core/turkish-text.js',
  './src/core/toc-detector.js',
  './src/core/pdf-extractor.js',
  './src/core/rsvp-engine.js',
  './src/storage/book-store.js',
  './src/ui/fulltext-virtual.js',
  './src/ui/quote-card.js',
  './src/ui/library-view.js',
  './src/ui/bookmarks-view.js',
  './src/ui/calibration-modal.js',
  './src/workers/pdf-clean-worker.js'
];

// Yazi tipleri disaridan gelir; ilk cevrimici kullanimda onbellege alinir
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

// Internet yavassa kullaniciyi bekletmeyip onbellekteki surume dus
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // HTTP onbellegini atla ki yeni surum eski dosyalarla karismasin; biri inmezse kurulum iptal olur
    await Promise.all(APP_SHELL_ASSETS.map(async (url) => {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res || !res.ok) throw new Error(`Onbellege alinamadi: ${url}`);
      await cache.put(url, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

async function fetchFresh(req, timeoutMs) {
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(req, { cache: 'no-cache', signal: controller.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Ag varken her zaman guncel dosya; ag yok ya da yavassa onbellek
async function networkFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  try {
    const res = await fetchFresh(req, cached ? NETWORK_TIMEOUT_MS : 0);
    if (res && res.ok) {
      await cache.put(req, res.clone());
      return res;
    }
    return cached || res;
  } catch (e) {
    if (cached) return cached;
    if (req.mode === 'navigate') {
      const fallback = await cache.match('./index.html');
      if (fallback) return fallback;
    }
    return Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      await cache.put(req, res.clone());
    }
    return res;
  } catch (e) {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  } else if (FONT_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(req));
  }
});
