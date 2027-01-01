// What the browser tests share: a small web server for this folder, a Chrome to drive, and a made-up library.
// Nothing here talks to AniList, TMDB or Trakt: every request that leaves the page gets an empty answer, and posters
// are drawn by the test server.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

// Chrome from CHROME_PATH, or where GitHub's Ubuntu runners and most Linux and Mac machines keep it.
const CHROMES = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
export const chromePath = CHROMES.find(p => existsSync(p));
let puppeteer = null;
try { puppeteer = (await import('puppeteer-core')).default; } catch { /* the tests skip */ }
// Why the tests cannot run here, if they cannot.
export const skip = !puppeteer ? 'puppeteer-core is not installed (npm install --no-save puppeteer-core)' : !chromePath ? 'no Chrome found (set CHROME_PATH)' : false;

export async function start() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith('/Orrery/')) { res.writeHead(404).end(); return; }
    // Stand-in posters for the made-up library.
    const cover = path.match(/^\/Orrery\/test-cover\/(\d+)\.svg$/);
    if (cover) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(coverSvg(Number(cover[1]))); return; }
    let file = normalize(join(ROOT, path.slice('/Orrery/'.length) || 'index.html'));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (file.endsWith('/')) file += 'index.html';
    try { res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/Orrery/`;
  const args = ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ') : [])];
  const browser = await puppeteer.launch({ executablePath: chromePath, args, headless: true });
  return { base, browser, close: async () => { await browser.close(); server.close(); } };
}

const hue = n => (n * 47) % 360;
const coverSvg = (n, w = 230, h = 345) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue(n)},55%,35%)"/><text x="12" y="${h - 16}" font-size="28" fill="#fff" font-family="sans-serif">#${n}</text></svg>`;

// A made-up library: anime, manga, TV and movies in every status.
export function seed(extra = {}) {
  const now = Date.now();
  const words = ['Star', 'Night', 'Blade', 'Ocean', 'Silent', 'Crimson', 'Garden', 'Iron', 'Paper', 'Moon', 'Frost', 'Echo', 'Lantern', 'Wild', 'Glass', 'Hollow', 'Sky', 'River', 'Ember', 'Clock'];
  const nouns = ['Chronicle', 'Academy', 'Hunter', 'Diaries', 'Saga', 'Protocol', 'Kingdom', 'Requiem', 'Journey', 'Club', 'Witch', 'Detective', 'Frontier', 'Symphony'];
  const genres = ['Action', 'Drama', 'Comedy', 'Fantasy', 'Romance', 'Sci-Fi', 'Slice of Life', 'Mystery', 'Thriller', 'Sports'];
  const st = ['CURRENT', 'COMPLETED', 'COMPLETED', 'PLANNING', 'PAUSED', 'DROPPED', 'REPEATING'];
  const entries = {};
  let n = 0;
  const mk = (kind, i) => {
    n++;
    const status = st[(i * 5 + n) % st.length];
    const total = kind === 'movie' ? 1 : kind === 'manga' ? 120 + i : 12 + (i % 14);
    const progress = status === 'COMPLETED' ? total : status === 'PLANNING' ? 0 : Math.max(1, Math.floor(total * ((i % 9) + 1) / 11));
    const title = `${words[i % 20]} ${nouns[(i * 3) % 14]} ${kind} ${i}`;
    const key = kind === 'anime' || kind === 'manga' ? `anilist:${1000 + n}` : kind === 'tv' ? `tmdb:tv:${2000 + n}:s1` : `tmdb:movie:${3000 + n}`;
    entries[key] = {
      key, source: key.split(':')[0], kind, id: 1000 + n, season: kind === 'tv' ? 1 : null, title, titles: [title],
      cover: `test-cover/${n}.svg`, banner: '', format: { anime: 'TV', manga: 'MANGA', tv: 'SEASON', movie: 'MOVIE' }[kind],
      year: 2005 + (i % 21), country: 'JP', genres: [genres[i % 10], genres[(i + 3) % 10]], tags: [], studios: [],
      total, volumes: null, duration: kind === 'movie' ? 110 : 24, average: 70, release: 'FINISHED', airSeason: 'FALL', url: '', description: 'A made-up title.',
      airing: false, next: null, aired: total, status, score: status === 'PLANNING' ? 0 : (i % 10) + 1, scoreFormat: 'POINT_10', advancedScores: {},
      progress, progressVolumes: 0, repeat: 0, priority: 0, private: false, hidden: false, notes: '', customLists: [],
      startedAt: status === 'PLANNING' ? '' : '2025-03-01', completedAt: status === 'COMPLETED' ? `2026-0${1 + (i % 9)}-15` : '',
      favourite: false, addedAt: now - i * 864e5, updatedAt: now - n * 36e5, editedAt: null, fetchedAt: now,
      ...(kind === 'tv' && { seasons: [{ number: 1, count: total }] })
    };
  };
  for (let i = 0; i < 90; i++) mk('anime', i);
  for (let i = 0; i < 30; i++) mk('manga', i);
  for (let i = 0; i < 30; i++) mk('tv', i);
  for (let i = 0; i < 20; i++) mk('movie', i);
  return { version: 1, deleted: {}, customLists: [], advancedScoring: [], scoreFormat: 'POINT_10', removedLists: [], username: '', lastSync: now, autoSync: false,
    tmdbKey: '', view: 'grid', showLists: [], friendsShown: true, traktRepaired: true, traktSplitDone: true, reviewShown: new Date().getFullYear() - 1, entries, ...extra };
}

// A page at the given size, its library replaced by `data`, opened at `path` (?share=… say).
export async function open(env, { width = 412, height = 915, touch = width <= 700, data = seed(), path = '' } = {}) {
  const page = await env.browser.newPage();
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 });
  if (touch) await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36');
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('dialog', d => d.dismiss());
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.hostname === '127.0.0.1') return r.continue();
    return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"data":null}' });
  });
  await page.goto(env.base, { waitUntil: 'networkidle2' });
  if (data) {
    await page.evaluate(s => new Promise(res => {
      const r = indexedDB.open('shelf', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(s, 'state'); tx.oncomplete = () => { r.result.close(); res(); }; };
    }), data);
    await page.evaluate(() => localStorage.removeItem('shelf-view'));
  }
  await page.goto(env.base + path, { waitUntil: 'networkidle2' });
  await sleep(500);
  return page;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
// The library as saved, straight from the browser's storage.
export const stored = page => page.evaluate(() => new Promise(res => {
  const r = indexedDB.open('shelf', 1);
  r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('state'); g.onsuccess = () => { r.result.close(); res(g.result); }; };
}));
// The visible titles' keys, top to bottom.
export const shownKeys = page => page.evaluate(() => [...document.querySelectorAll('#results .card')].filter(c => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).map(c => c.dataset.key));
export async function goToList(page, name) {
  await page.evaluate(n => [...document.querySelectorAll('#lists button')].find(b => b.textContent.trim().startsWith(n)).click(), name);
  await sleep(700);
}
