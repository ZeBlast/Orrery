// Keeps the app itself openable offline. Data from AniList and TMDB is never cached here.
const CACHE = 'orrery-shell-v9';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'api.js', 'model.js', 'store.js', 'trakt.js', 'sky.js', 'icon.svg', 'tmdb.svg',
  'manifest.webmanifest', 'fonts/manrope-latin-wght-normal.woff2', 'fonts/cormorant-latin-wght-italic.woff2'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
// Older copies of Orrery are cleared out; other apps on the same site keep theirs.
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('orrery-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const cached = () => caches.match(request, { ignoreSearch: true });
  // Network first, so an update shows on the next visit.
  const network = fetch(request.url, { cache: 'no-cache' }).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(c => c.put(request, copy)); }
    return response;
  });
  // On a weak phone signal, open from the saved copy after 3 seconds; the network answer still updates it.
  const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(cached).then(hit => hit || network);
  e.waitUntil(network.catch(() => {}));
  e.respondWith(Promise.race([network.catch(() => cached().then(hit => hit || Response.error())), slow]));
});
