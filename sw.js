// Service worker PingPong : app shell + modules Firebase en cache, réseau pour tout le reste.
// Garder CACHE_NAME synchronisé avec APP_VERSION / APP_DATE (index.html) : 'pingpong-v<version>-<AAAAMMJJ>'.
const CACHE_NAME = 'pingpong-v1.10-20261217';
const FIREBASE_VERSION = '12.19.0';
const CDN = 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/';
const FIREBASE_URLS = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map((f) => CDN + f);
const SHELL_URLS = ['./', './index.html'];
const PRECACHE = [...SHELL_URLS, ...FIREBASE_URLS];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pingpong-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const NAV_TIMEOUT_MS = 3000;
const SCOPE_PATH = new URL(self.registration.scope).pathname;

// Seule la page de l'app (racine du scope ou index.html) alimente le cache de navigation.
const isAppPage = (url) => url.pathname === SCOPE_PATH || url.pathname.endsWith('/index.html');

// Navigation : réseau d'abord (3 s max) pour que l'app installée reste à jour ; cache en secours hors ligne.
async function navigate(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NAV_TIMEOUT_MS);
  try {
    const res = await fetch(req, { signal: ctrl.signal });
    if (res.ok && res.type === 'basic' && isAppPage(new URL(req.url))) {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(SHELL_URLS.map((u) => cache.put(u, res.clone())));
    }
    return res;
  } catch (e) {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match('./index.html')) || (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./')) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Modules Firebase (CDN, version figée) : cache-first. Les appels Firestore/Auth (API) ne sont jamais interceptés.
  if (FIREBASE_URLS.includes(url.origin + url.pathname)) {
    event.respondWith(caches.open(CACHE_NAME).then((c) => c.match(req.url)).then((hit) => hit || fetch(req)));
    return;
  }
  // Page de l'app : réseau d'abord.
  if (url.origin === self.location.origin && req.mode === 'navigate') event.respondWith(navigate(req));
});
