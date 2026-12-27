const CACHE_NAME = 'odak-cache-v1.1.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './src/app.js',
  './src/core/turkish-text.js',
  './src/core/toc-detector.js',
  './src/core/pdf-extractor.js',
  './src/core/rsvp-engine.js',
  './src/storage/book-store.js',
  './src/ui/fulltext-virtual.js',
  './src/ui/quote-card.js'
];

const CDN_WARM_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'
];

const ALLOWED_CDN_HOSTS = new Set([
  'cdn.tailwindcss.com',
  'cdnjs.cloudflare.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

async function fetchAndCache(cache, requestOrUrl, fallbackNoCors = false) {
  try {
    const res = await fetch(requestOrUrl);
    if (res && (res.ok || res.type === 'opaque')) {
      await cache.put(requestOrUrl, res.clone());
      return res;
    }
  } catch (err) {
    if (fallbackNoCors && typeof requestOrUrl === 'string') {
      try {
        const opaqueRes = await fetch(requestOrUrl, { mode: 'no-cors' });
        if (opaqueRes && (opaqueRes.ok || opaqueRes.type === 'opaque')) {
          await cache.put(requestOrUrl, opaqueRes.clone());
          return opaqueRes;
        }
      } catch (e) {}
    }
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL_ASSETS);
    await Promise.allSettled(
      CDN_WARM_ASSETS.map((url) => fetchAndCache(cache, url, true))
    );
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
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);

      const networkPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            void cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      if (fresh) return fresh;

      if (req.mode === 'navigate') {
        const fallback = await cache.match('./index.html');
        if (fallback) return fallback;
      }
      return Response.error();
    })());
    return;
  }

  if (ALLOWED_CDN_HOSTS.has(url.hostname)) {
    event.respondWith((async () => {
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
    })());
  }
});
