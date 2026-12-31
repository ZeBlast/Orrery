// Keeps the app itself openable offline. Data from AniList and TMDB is never cached here.
importScripts('alerts.js');
const CACHE = 'orrery-shell-v13';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'api.js', 'model.js', 'store.js', 'trakt.js', 'alerts.js', 'sky.js', 'icon.svg', 'tmdb.svg',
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

// ---- New-episode alerts ----
// Chrome wakes this now and then for an installed Orrery (it chooses when, at most about twice a day). It reads your
// library, asks AniList and TMDB what aired in the last three days, and shows what is new. It never changes the library.
const kv = (mode, act) => new Promise((resolve, reject) => {
  const req = indexedDB.open('shelf', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result, tx = db.transaction('kv', mode), r = act(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(r.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  };
});

async function checkEpisodes() {
  const state = await kv('readonly', s => s.get('state'));
  if (!state?.episodeAlerts || !state.entries) return;
  const seen = await kv('readonly', s => s.get('alertsSeen')) || {};
  const now = Date.now();
  const events = await OrreryAlerts.recent(state.entries, state.tmdbKey, now, (url, init) => fetch(url, init));
  const { alerts, seen: next } = OrreryAlerts.pick(state.entries, events, seen, state.episodeAlertsSince || 0, now);
  // An alert that cannot be shown (notifications turned off since) is skipped, not tried again later as old news.
  for (const a of alerts) await self.registration.showNotification(a.title, { body: a.body, tag: a.tag, icon: 'icon-512.png', data: { at: now } }).catch(() => {});
  await kv('readwrite', s => s.put(next, 'alertsSeen'));
}

self.addEventListener('periodicsync', e => { if (e.tag === 'episodes') e.waitUntil(checkEpisodes().catch(() => {})); });
// The app asks for a check when you turn alerts on or press Check now, so they can be tried at once.
self.addEventListener('message', e => { if (e.data === 'check-episodes') e.waitUntil(checkEpisodes().catch(() => {})); });
// Tapping an alert opens Orrery, or brings it forward if it is already open.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname));
    return open ? open.focus() : clients.openWindow(self.registration.scope);
  }));
});
