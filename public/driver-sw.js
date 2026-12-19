const CACHE_NAME = 'alfuraidawi-driver-shell-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache
        .addAll([
          '/driver',
          '/driver-manifest.webmanifest',
          '/driver-icon.svg',
          '/driver-192x192.png',
          '/driver-512x512.png',
        ])
        .catch(() => undefined)
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate' && url.pathname.startsWith('/driver')) {
    event.respondWith(
      fetch(req).catch(() => caches.match('/driver'))
    );
    return;
  }

  if (
    url.pathname === '/driver-manifest.webmanifest' ||
    url.pathname.startsWith('/driver-')
  ) {
    event.respondWith(
      fetch(req).catch(() => caches.match(req))
    );
  }
});
