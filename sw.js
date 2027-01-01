// Keeps the app itself openable offline, and quick to open on a weak signal: Orrery starts from its saved copy at once
// and never waits for the network. Data from AniList and TMDB is never cached here.
// A new version arrives as a new CACHE name: the browser sees this file change, saves the whole new set in the
// background, and Orrery offers to reload. So CACHE goes up with every change to the app (GitHub checks this).
importScripts('alerts.js');
const CACHE = 'orrery-shell-v19';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'dom.js', 'library.js', 'anilist-sync.js', 'trakt-sync.js', 'reviews.js', 'keys.js', 'api.js', 'model.js', 'store.js', 'trakt.js', 'alerts.js', 'sky.js', 'icon.svg', 'tmdb.svg',
  'icon-180.png', 'icon-512.png', 'manifest.webmanifest', 'fonts/manrope-latin-wght-normal.woff2', 'fonts/cormorant-latin-wght-italic.woff2'];

// Each file is read fresh from the site (not from the browser's own short-term copy), so one version is saved whole.
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE)
  .then(c => c.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())));
// Older copies of Orrery are cleared out; other apps on the same site keep theirs.
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('orrery-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    // The saved copy first. Shortcuts and sign-ins add ?… to the address, which does not change the page.
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    // Anything not saved yet (a font for other alphabets, say) comes from the network and is kept for next time.
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => fetch(request)));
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
  for (const a of alerts) await self.registration.showNotification(a.title, { body: a.body, tag: a.tag, icon: 'icon-512.png', data: { at: now, key: a.key || null } }).catch(() => {});
  await kv('readwrite', s => s.put(next, 'alertsSeen'));
}

self.addEventListener('periodicsync', e => { if (e.tag === 'episodes') e.waitUntil(checkEpisodes().catch(() => {})); });
// The app asks for a check when you turn alerts on or press Check now, so they can be tried at once.
self.addEventListener('message', e => { if (e.data === 'check-episodes') e.waitUntil(checkEpisodes().catch(() => {})); });
// Tapping an alert opens that title in Orrery (Watching, for an alert about several), or brings Orrery forward if it is
// already open and shows it there.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const key = e.notification.data?.key || null;
  const scope = self.registration.scope;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).pathname.startsWith(new URL(scope).pathname));
    if (open) { open.postMessage({ open: key }); return open.focus(); }
    return clients.openWindow(new URL(key ? `./?open=${encodeURIComponent(key)}` : './?list=CURRENT', scope).href);
  }));
});
