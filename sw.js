// Service worker de Sillage : garde l'application disponible quand le réseau flanche.
// Les fichiers de l'app sont pris sur le réseau quand il répond vite, sinon dans le cache.
// Les tuiles de carte, itinéraires et recherches ne passent pas par ici.

const CACHE = 'sillage-v5';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js', 'js/geo.js', 'js/store.js', 'js/geocode.js', 'js/routing.js', 'js/guidance.js',
  'js/location.js', 'js/gmeter.js', 'js/speedlimit.js', 'js/icons.js', 'js/mapstyle.js', 'js/map.js', 'js/hud.js',
  'js/roaddata.js', 'js/signs.js', 'js/scale.js', 'js/sun.js',
  'vendor/maplibre-gl.mjs', 'vendor/maplibre-gl-worker.mjs', 'vendor/maplibre-gl.css',
  'fonts/barlow-condensed-latin-500-normal.woff2', 'fonts/barlow-condensed-latin-600-normal.woff2',
  'fonts/barlow-condensed-latin-700-normal.woff2', 'fonts/barlow-latin-400-normal.woff2',
  'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (!cached) return network;
      // Réseau lent ou absent : on sert la copie gardée au bout de 2,5 s.
      const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 2500));
      return Promise.race([network.catch(() => cached), timeout]);
    })(),
  );
});
