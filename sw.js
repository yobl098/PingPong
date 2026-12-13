// Service worker PingPong : app shell + modules Firebase en cache, réseau pour tout le reste.
// Garder CACHE_NAME synchronisé avec APP_VERSION / APP_DATE (index.html) : 'pingpong-v<version>-<AAAAMMJJ>'.
const CACHE_NAME = 'pingpong-v1.0-20261213';
const FIREBASE_VERSION = '12.19.0';
const CDN = 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/';
const FIREBASE_URLS = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map((f) => CDN + f);
const SHELL_URLS = ['./', './index.html'];
const PRECACHE = [...SHELL_URLS, ...FIREBASE_URLS];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pingpong-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Les modules Firebase (CDN, version figée) : cache-first. Les appels Firestore/Auth (API) ne sont jamais interceptés.
  if (FIREBASE_URLS.includes(url.origin + url.pathname)) {
    event.respondWith(caches.match(req.url).then((hit) => hit || fetch(req)));
    return;
  }
  // Page de l'app : cache-first, sans tenir compte de ?emulator=1 ni du #hash.
  if (url.origin === self.location.origin && req.mode === 'navigate') {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')).then((hit) => hit || fetch(req))
    );
  }
});
