/*
 * Service worker : fait fonctionner l'app sans réseau (salle de sport en sous-sol).
 *  - l'app elle-même (pages, styles, polices) est gardée sur le téléphone dès la première visite ;
 *  - les données utiles à la salle (programme, séances, progrès) sont gardées à chaque consultation ;
 *  - ce que le client note sans réseau est envoyé plus tard par l'app (voir logStore.ts).
 * Ce fichier est complété au moment du build (liste des fichiers et numéro de version).
 */
const VERSION = '__VERSION__';
const SHELL = `shell-${VERSION}`;
const API = 'api-v1';
const PHOTOS = 'photos-v1';
const PRECACHE = __PRECACHE__;
const OFFLINE_API = ['/api/auth/state', '/api/me/home', '/api/me/stats', '/api/me/logs', '/api/me/lessons', '/api/me/history', '/api/me/records'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('shell-') && key !== SHELL) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// À la déconnexion, l'app demande d'effacer les données gardées sur l'appareil.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'clear-api-cache') event.waitUntil(Promise.all([caches.delete(API), caches.delete(PHOTOS)]));
});

const offline = () =>
  new Response(JSON.stringify({ error: 'offline', message: 'Pas de connexion. Vérifie ton réseau puis réessaie.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });

/** Le réseau d'abord ; s'il ne répond pas (ou trop lentement), la dernière copie connue. */
async function networkFirst(request) {
  const cache = await caches.open(API);
  const cached = await cache.match(request);
  const network = fetch(request).then((response) => {
    if (response.ok) void cache.put(request, response.clone());
    else if (response.status === 401 || response.status === 403) void cache.delete(request);
    return response;
  });
  if (!cached) return network.catch(offline);
  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), 4000));
  return Promise.race([network, slow]).catch(() => cached);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Le logo du coach et les photos d'exercices ne changent jamais à la même adresse : gardés dès la première fois.
  const photo = url.pathname.startsWith('/api/exercise-images/') || (url.pathname.startsWith('/banque/') && url.pathname.endsWith('.webp'));
  if (photo || url.pathname.startsWith('/api/brand/')) {
    event.respondWith(
      caches.open(photo ? PHOTOS : API).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) void cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    if (OFFLINE_API.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) event.respondWith(networkFirst(request));
    return;
  }
  if (url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest') return;

  if (request.mode === 'navigate') {
    // L'app s'ouvre tout de suite depuis le téléphone ; une nouvelle version s'installe en arrière-plan.
    event.respondWith(caches.match('/', { cacheName: SHELL }).then((cached) => cached ?? fetch(request)));
    return;
  }
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ??
        fetch(request).then((response) => {
          if (response.ok && (url.pathname.startsWith('/assets/') || url.pathname === '/banque/index.json')) {
            const copy = response.clone();
            void caches.open(SHELL).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
