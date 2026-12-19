import { BackgroundSyncPlugin } from 'workbox-background-sync';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

const ledgerBgSyncPlugin = new BackgroundSyncPlugin('alfuraidawi-ledger-queue', {
  maxRetentionTime: 24 * 60,
});

registerRoute(
  ({ url }) => url.pathname === '/api/ledger',
  new NetworkOnly({
    plugins: [ledgerBgSyncPlugin],
  }),
  'PUT'
);

registerRoute(
  ({ url }) => url.pathname === '/api/ledger' || url.pathname.startsWith('/api/cloud/'),
  new NetworkOnly()
);

// Offline SPA navigation fallback, excluding server-rendered legal/verification, separate driver app, & API routes
try {
  const navHandler = createHandlerBoundToURL('/index.html');
  const navRoute = new NavigationRoute(navHandler, {
    denylist: [
      /^\/api\//,
      /^\/driver(?:\/|$)/,
      /^\/driver-manifest\.webmanifest$/,
      /^\/driver-sw\.js$/,
      /^\/download\/[^/]+\.apk$/,
      /^\/privacy/,
      /^\/support/,
      /^\/\.well-known\//,
    ],
  });
  registerRoute(navRoute);
} catch {
  // Fallback in dev mode when index.html is served directly by Vite
}

// Cache Google Fonts stylesheets & font binaries
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Cache local images and icons cleanly
registerRoute(
  ({ request }) => request.destination === 'image',
  new CacheFirst({
    cacheName: 'app-images-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

// Network-first for health/publishing config checks
registerRoute(
  ({ url }) => url.pathname === '/api/publishing/config' || url.pathname === '/api/health',
  new NetworkFirst({
    cacheName: 'app-config-cache',
    networkTimeoutSeconds: 4,
  })
);

// Background Sync: retry pending ledger/cloud sync when connectivity returns
self.addEventListener('sync', (event) => {
  if (event.tag === 'alfuraidawi-ledger-sync') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'LEDGER_BACKGROUND_SYNC' });
        }
      })
    );
  }
});

// Periodic Background Sync: keep store config & manifest fresh
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'alfuraidawi-periodic-refresh') {
    event.waitUntil(
      fetch('/api/health', { cache: 'no-store' }).catch(() => undefined)
    );
  }
});

// Push Notifications & click handler
self.addEventListener('push', (event) => {
  let payload = {
    title: 'الفريداوي للحديد والصلب',
    body: 'لديك تحديث جديد في نظام الفواتير والمخزون.',
    url: '/',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: parsed.title || payload.title,
          body: parsed.body || payload.body,
          url: parsed.url || payload.url,
        };
      }
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'ar',
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
