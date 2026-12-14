// Network first for the app's own files, cache as a fallback so the shell opens with no signal.
// Supabase and map tile calls are never cached here.
const CACHE = 'dhafra-v1';
const SHELL = ['./', 'index.html', 'css/app.css', 'rank.js', 'js/main.js', 'js/views.js', 'js/data.js', 'js/ui.js',
  'js/camera.js', 'js/geo.js', 'js/queue.js', 'js/config.js', 'js/export.js', 'js/passport.js', 'manifest.webmanifest', 'icons/icon.svg'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
