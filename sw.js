// Offline shell + Leaflet + Google Fonts cache; Supabase API and Storage calls stay network-only.
const CACHE = 'dhafra-v15';
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'css/app.css?v=10',
  'rank.js',
  'js/main.js',
  'js/views.js',
  'js/views-shared.js',
  'js/views-events.js',
  'js/views-research.js',
  'js/data.js',
  'js/ui.js',
  'js/camera.js',
  'js/geo.js',
  'js/queue.js',
  'js/config.js',
  'js/export.js',
  'js/passport.js',
  'js/nearby.js', 'js/inat.js', 'js/places.js', 'js/research-links.js', 'js/views-help.js', 'data/places.json',
  'data/osm_waste_uae.json',
  'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png',
];

const EXTERNAL_ASSET_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isLocal = url.origin === location.origin;
  const isAssetHost = EXTERNAL_ASSET_HOSTS.has(url.hostname);
  if (!isLocal && !isAssetHost) return;

  e.respondWith(
    fetch(e.request).then(res => {
      if (res && (res.ok || res.type === 'opaque')) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || (isLocal && e.request.mode === 'navigate' ? caches.match('index.html') : undefined))),
  );
});
