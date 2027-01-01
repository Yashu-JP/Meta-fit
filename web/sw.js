/* Meta-fit service worker — network-first for app navigation and API, cache-first for static assets. */
const VERSION = 'metafit-v2.1.0';
const STATIC_CACHE = `${VERSION}-static`;
const CORE_ASSETS = [
  '/', '/index.html', '/manifest.webmanifest',
  '/css/global.css', '/css/layout.css', '/css/components.css', '/css/dashboard.css', '/css/meta-home.css', '/css/nutrition.css',
  '/css/anatomy.css', '/css/workout.css', '/css/activity.css', '/css/pages.css', '/css/auth.css', '/css/twin.css',
  '/js/app.js', '/js/icons.js', '/js/charts.js', '/js/navigation.js', '/js/auth.js', '/js/ui.js', '/js/twin.js',
  '/js/dashboard.js', '/js/athletecard.js', '/js/nutrition.js', '/js/workout.js', '/js/activity.js', '/js/steptracker.js', '/js/insights.js',
  '/js/anatomy.js', '/js/anatomy3d.js',
  '/js/analytics.js', '/js/settings.js',
  '/assets/fonts/fraunces.woff2', '/assets/fonts/manrope.woff2',
  '/assets/icons/logo.png', '/assets/icons/logo.svg', '/assets/icons/icon-32.png', '/assets/icons/icon-192.png', '/assets/icons/icon-512.png', '/assets/icons/icon-180.png', '/assets/icons/maskable-512.png', '/assets/icons/favicon.ico',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => undefined).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('metafit-') && !k.startsWith(VERSION)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || url.pathname.startsWith('/docs') || url.pathname.startsWith('/openapi')) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((res) => { const copy = res.clone(); caches.open(STATIC_CACHE).then((c) => c.put('/index.html', copy)); return res; }).catch(() => caches.match('/index.html')),
    );
    return;
  }
  // Stale-while-revalidate for static assets (keeps JS/CSS fresh without blocking offline)
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((res) => {
        if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(STATIC_CACHE).then((c) => c.put(request, copy)); }
        return res;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});
