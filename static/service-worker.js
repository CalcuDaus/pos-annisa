const STATIC_CACHE = 'pos-annisa-static-v2';
const IMMUTABLE_CACHE = 'pos-annisa-immutable-v2';
const VALID_CACHES = [STATIC_CACHE, IMMUTABLE_CACHE];

// Only precache the offline fallback page — never precache HTML routes like '/' or '/login'
const PRECACHE_URLS = [
  '/offline.html'
];

// Install event - precache offline fallback and activate immediately
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

// Activate event - purge old caches and take control immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (!VALID_CACHES.includes(cacheName)) {
              return caches.delete(cacheName);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch event - Network-First for HTML/navigation, Cache-First only for hashed immutable assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests and cross-origin requests
  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Always bypass Service Worker for API calls, SvelteKit version checks, and the SW script itself
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/_app/version.json' ||
    url.pathname === '/service-worker.js'
  ) {
    return;
  }

  // Navigation / HTML requests: always Network-First so new deployments never serve stale login/app HTML
  const acceptHeader = request.headers.get('accept') || '';
  if (request.mode === 'navigate' || acceptHeader.includes('text/html')) {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlineResponse = await caches.match('/offline.html');
        return offlineResponse || new Response('Offline', { status: 503, statusText: 'Offline' });
      })
    );
    return;
  }

  // Hashed immutable assets built by Vite/SvelteKit: safe to serve Cache-First
  if (url.pathname.startsWith('/_app/immutable/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }

        return fetch(request).then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const responseToCache = response.clone();
            caches.open(IMMUTABLE_CACHE).then((cache) => cache.put(request, responseToCache));
          }
          return response;
        });
      })
    );
    return;
  }

  // Other same-origin static files (manifest, icons, etc.): Network-First with cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, responseToCache));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        return cached || Response.error();
      })
  );
});

// Background sync for offline transactions (future enhancement)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-transactions') {
    event.waitUntil(syncTransactions());
  }
});

async function syncTransactions() {
  console.log('[Service Worker] Syncing offline transactions...');
  // Future: sync offline transactions when back online
}

// Push notification support (future enhancement)
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || 'POS-Annisa';
  const options = {
    body: data.body || 'You have a new notification',
    icon: '/icon-192.svg',
    badge: '/icon-192.svg',
    data: data.url || '/'
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data)
  );
});
