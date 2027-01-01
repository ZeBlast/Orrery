// Trakt: sign-in, reading your history, watchlist, ratings and dropped shows, and sending changes made here.
// The pure rules (what Trakt's data means for a title here, and what to send back) have no DOM, so Node tests them.
import { convertScore, seasonEpisode, applyRules, today, newEntry } from './model.js';

const API = 'https://api.trakt.tv';
const AUTH = 'https://auth.trakt.tv';

// ---- Sign-in with PKCE: the page proves itself with a one-time code, so no secret is ever in it ----
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => base64url(crypto.getRandomValues(new Uint8Array(n)));

// A Client ID as pasted: copies from a phone can carry spaces, line breaks, invisible characters or the label beside it.
export function traktClientIdFrom(text) {
  const id = String(text || '').replace(/[\s\u200b-\u200d\u2060\ufeff\u00a0]/g, '').replace(/^(trakt)?client_?id[:=]?/i, '');
  return /^[A-Za-z0-9_-]{16,}$/.test(id) ? id : '';
}

export async function traktSignInUrl(clientId, redirect) {
  const verifier = random(48), state = random(16);
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, state,
    code_challenge: challenge, code_challenge_method: 'S256' });
  return { url: `${AUTH}/oauth/authorize?${query}`, verifier, state };
}

const unreachable = () => `Could not reach Trakt. Check your connection, and that your Trakt app lists ${typeof location === 'undefined' ? 'this site' : location.origin} under JavaScript (CORS) origins.`;

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (res?.ok) return data;
  const error = new Error(!res ? unreachable() : data?.error_description || data?.error || `Trakt returned an error (${res.status}).`);
  error.status = res?.status;
  error.signedOut = res?.status === 400 || res?.status === 401;
  throw error;
}

// The token Trakt gives for a sign-in lasts a week; a refresh token gets the next one, and can be used only once.
const token = t => ({ access: t.access_token, refresh: t.refresh_token, expiresAt: ((t.created_at || 0) * 1000 || Date.now()) + (t.expires_in || 7 * 86400) * 1000 });
export const traktExchange = async (clientId, redirect, code, verifier) =>
  token(await post(`${AUTH}/oauth/token`, { code, client_id: clientId, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }));
export const traktRefresh = async (clientId, redirect, refresh) =>
  token(await post(`${AUTH}/oauth/token`, { refresh_token: refresh, client_id: clientId, redirect_uri: redirect, grant_type: 'refresh_token' }));
export const traktRevoke = (clientId, access) => post(`${AUTH}/oauth/revoke`, { token: access, client_id: clientId }).catch(() => {});

// ---- Calls to the API ----
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function trakt(clientId, access, method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': clientId, ...(access && { Authorization: `Bearer ${access}` }) },
      ...(body && { body: JSON.stringify(body) })
    }).catch(() => null);
    // Trakt allows about one change a second; it says how long to wait when that is passed.
    if (res?.status === 429 && attempt < 3) { await wait((Number(res.headers.get('Retry-After')) || 2) * 1000); continue; }
    if (res?.ok) return res.status === 204 ? null : res.json().catch(() => null);
    const error = new Error(!res ? unreachable() : res.status === 401 ? 'Your Trakt sign-in has ended.'
      : res.status === 403 ? 'Trakt did not accept the app ID. Check it in Settings.'
      : res.status === 420 ? 'Your Trakt account is at one of its limits (a free account’s watchlist holds 250 titles).' : `Trakt returned an error (${res.status}).`);
    error.status = res?.status;
    error.signedOut = res?.status === 401;
    throw error;
  }
}

// Lists that come in pages. An empty page, or one that adds nothing new (in case Trakt sends the whole list every
// time), ends it; a short page does not, since Trakt may send fewer than asked for.
async function pages(get, path, limit = 100, most = 100) {
  const out = [], seen = new Set();
  for (let page = 1; page <= most; page++) {
    const rows = await get(`${path}${path.includes('?') ? '&' : '?'}page=${page}&limit=${limit}`) || [];
    const fresh = (Array.isArray(rows) ? rows : []).filter(r => { const id = JSON.stringify([r.type, r.id, r.episode?.ids?.trakt, r.show?.ids?.trakt ?? r.show?.ids?.tmdb, r.movie?.ids?.trakt ?? r.movie?.ids?.tmdb, r.season?.ids?.trakt, r.season?.number]); return !seen.has(id) && seen.add(id); });
    out.push(...fresh);
    if (!rows.length || !fresh.length) break;
  }
  return out;
}

// Everything Orrery reads from your Trakt account, in one go.
// Trakt's list of watched shows can leave out shows whose episodes are in your watch history, so the episodes in
// your history are read too, and an episode in either one counts as watched.
export async function readTrakt(get) {
  const [shows, movies, watchlist, ratings, dropped, history] = [
    // Read page by page in case Trakt splits them; a list Trakt sends whole ends after the first page.
    await pages(get, '/sync/watched/shows?extended=full'),
    await pages(get, '/sync/watched/movies?extended=full'),
    await pages(get, '/sync/watchlist?extended=full'),
    // Full details here too, so a show known only from your history, ratings or drops still says whether it is anime.
    await pages(get, '/sync/ratings?extended=full'),
    await pages(get, '/users/hidden/dropped?extended=full'),
    await pages(get, '/sync/history/episodes?extended=full', 100, 300)
  ];
  return { shows: shows || [], movies: movies || [], watchlist, ratings, dropped, history };
}

// ---- What Trakt's data says, title by title ----
const time = s => (s && Date.parse(s)) || 0;
export const EMPTY = Object.freeze({ ep: 0, plays: 0, rating: 0, list: false, drop: false });
const FIELDS = ['ep', 'plays', 'rating', 'list', 'drop'];

// One record per movie or show, by its TMDB number. A show's episodes watched before its progress was reset on
// Trakt (to watch it again) do not count towards where you are.
export function traktLibrary({ shows = [], movies = [], watchlist = [], ratings = [], dropped = [], history = [] }) {
  const items = new Map();
  const item = (kind, media, at = 0) => {
    const id = media?.ids?.tmdb;
    if (!id) return null;
    const key = `${kind}:${id}`;
    if (!items.has(key)) items.set(key, { kind, id, title: '', year: null, anime: false, seasons: new Map(), plays: 0, list: false,
      listSeasons: new Set(), rating: 0, seasonRatings: new Map(), drop: false, at: 0 });
    const it = items.get(key);
    it.title ||= media.title || '';
    it.year ||= media.year || null;
    if ((media.genres || []).includes('anime')) it.anime = true;
    it.at = Math.max(it.at, at);
    return it;
  };
  const resets = new Map();
  const watch = (it, season, number) => {
    if (!it.seasons.has(season)) it.seasons.set(season, new Set());
    it.seasons.get(season).add(number);
  };
  for (const w of shows) {
    const it = item('tv', w.show, Math.max(time(w.last_watched_at), time(w.last_updated_at)));
    if (!it) continue;
    const reset = time(w.reset_at);
    if (reset) resets.set(it, reset);
    it.fromList = true;
    for (const s of w.seasons || []) for (const e of s.episodes || []) if (!reset || time(e.last_watched_at) > reset) watch(it, s.number, e.number);
  }
  for (const h of history) {
    if (h.type !== 'episode' || !h.episode) continue;
    const it = item('tv', h.show, time(h.watched_at));
    if (!it) continue;
    const reset = resets.get(it);
    if (reset && time(h.watched_at) <= reset) continue;
    const before = it.seasons.get(h.episode.season)?.size || 0;
    watch(it, h.episode.season, h.episode.number);
    if ((it.seasons.get(h.episode.season)?.size || 0) > before) it.fromHistory = true;
  }
  for (const w of movies) {
    const it = item('movie', w.movie, Math.max(time(w.last_watched_at), time(w.last_updated_at)));
    if (it) it.plays = w.plays || 0;
  }
  for (const w of watchlist) {
    if (w.type === 'movie') { const it = item('movie', w.movie, time(w.listed_at)); if (it) it.list = true; }
    else if (w.type === 'show') { const it = item('tv', w.show, time(w.listed_at)); if (it) it.list = true; }
    else if (w.type === 'season' && w.season) { const it = item('tv', w.show, time(w.listed_at)); if (it) it.listSeasons.add(w.season.number); }
  }
  for (const r of ratings) {
    if (r.type === 'movie' || r.type === 'show') { const it = item(r.type === 'show' ? 'tv' : 'movie', r[r.type], time(r.rated_at)); if (it) it.rating = r.rating || 0; }
    else if (r.type === 'season' && r.season) { const it = item('tv', r.show, time(r.rated_at)); if (it) it.seasonRatings.set(r.season.number, r.rating || 0); }
  }
  for (const d of dropped) {
    const it = d.show && item('tv', d.show, time(d.hidden_at));
    if (it) it.drop = true;
  }
  return items;
}

// What Trakt has for one title here: a whole series, one season, or a movie. Episodes are counted, specials left out.
export function traktView(it, e) {
  if (!it) return { ...EMPTY, at: 0 };
  if (e.kind === 'movie') return { ep: it.plays ? 1 : 0, plays: it.plays, rating: it.rating, list: it.list, drop: false, at: it.at };
  const whole = e.season === null || e.season === undefined;
  const ep = whole ? [...it.seasons].filter(([n]) => n > 0).reduce((sum, [, eps]) => sum + eps.size, 0) : it.seasons.get(e.season)?.size || 0;
  return { ep, plays: 0, rating: whole ? it.rating : it.seasonRatings.get(e.season) || 0, list: whole ? it.list : it.listSeasons.has(e.season), drop: it.drop, at: it.at };
}

// Trakt rates from 1 to 10.
export const traktRating = e => e.score ? Math.min(10, Math.max(1, Math.round(convertScore(e.score, e.scoreFormat, 'POINT_100') / 10))) : 0;

// The same five things, as this title stands here. Trakt has no Rewatching, so while you rewatch, where you are on
// Trakt stays where it was, and each episode you watch again is sent as one more play.
export function localView(e, snap) {
  const rating = traktRating(e), list = e.status === 'PLANNING';
  if (e.kind === 'movie') {
    const watched = e.status === 'COMPLETED' || e.progress >= 1 || e.repeat > 0;
    return { ep: watched ? 1 : 0, plays: watched ? 1 + (e.repeat || 0) : 0, rating, list, drop: false };
  }
  const ep = e.status === 'REPEATING' ? snap?.ep ?? (e.total || e.progress) : e.progress;
  return { ep, plays: 0, rating, list, drop: e.status === 'DROPPED' };
}

// Takes what changed on Trakt since the last sync into a title here. A field changed both here (and still waiting
// to be sent) and on Trakt keeps whichever change is newer. The first time a title is matched there is no last sync:
// then the furthest point and the most plays win (so nothing seen is ever lost), a score beats no score (so a title
// never scored on one side cannot clear the other's), and for the rest the newer side wins.
// Returns the title, which fields came from Trakt, and whether anything here still has to go to Trakt.
export function fromTrakt(e, view, snap, { pending = false } = {}) {
  const mine = localView(e, snap);
  const first = !snap;
  const take = [];
  let push = false;
  for (const f of FIELDS) {
    if (first) {
      if (view[f] === mine[f]) continue;
      const trakt = f === 'ep' || f === 'plays' ? view[f] > mine[f]
        : f === 'rating' && (!view.rating || !mine.rating) ? !!view.rating : view.at >= (e.updatedAt || 0);
      if (trakt) take.push(f); else push = true;
    } else {
      if (view[f] === snap[f]) continue; // not changed on Trakt
      // Fewer episodes or plays than at the last sync counts only when Trakt shows activity on the title since then.
      // Otherwise Trakt simply has not recorded (or not yet shown) what Orrery sent, and nothing seen is taken away.
      if ((f === 'ep' || f === 'plays') && view[f] < snap[f] && (view.at || 0) <= (snap.at || 0)) continue;
      if (pending && mine[f] !== snap[f] && (e.editedAt || 0) > view.at) continue; // changed here more recently
      take.push(f);
    }
  }
  if (!take.length) return { entry: e, take, push };
  const has = f => take.includes(f);
  const next = { ...e };
  if (has('rating')) next.score = view.rating ? convertScore(view.rating, 'POINT_10', e.scoreFormat || 'POINT_10') : 0;
  if (e.kind === 'movie') {
    if (has('ep')) {
      next.progress = view.ep;
      if (view.ep) next.status = 'COMPLETED';
      else if (e.status === 'COMPLETED' || e.status === 'REPEATING') next.status = 'PLANNING';
    }
    if (has('plays') && view.plays) next.repeat = view.plays - 1;
  } else if (has('ep') && e.status !== 'REPEATING') next.progress = view.ep;
  if (has('list') && view.list && !next.progress && next.status !== 'DROPPED') next.status = 'PLANNING';
  // Trakt drops a whole show, so a season here that you finished stays finished.
  if (has('drop')) {
    if (view.drop && next.status !== 'COMPLETED') next.status = 'DROPPED';
    else if (!view.drop && next.status === 'DROPPED') next.status = next.progress ? 'CURRENT' : 'PLANNING';
  }
  const out = applyRules(e, next, today(view.at ? new Date(view.at) : new Date()));
  out.updatedAt = Math.max(e.updatedAt || 0, view.at || Date.now());
  return { entry: out, take, push };
}

// A movie or show that is on Trakt and not here yet. Its details come from TMDB once a key is set (needsDetails).
export function entryFromTrakt(it, scoreFormat, now = Date.now(), season = null) {
  const name = it.title || `${it.kind === 'movie' ? 'Movie' : 'TV'} #${it.id}`;
  const base = newEntry({
    key: `tmdb:${it.kind}:${it.id}` + (season === null ? '' : `:s${season}`), source: 'tmdb', kind: it.kind, id: it.id, season,
    title: season === null ? name : `${name}: Season ${season}`,
    titles: [], year: it.year, format: it.kind === 'movie' ? 'MOVIE' : season === null ? 'SERIES' : 'SEASON', total: it.kind === 'movie' ? 1 : null,
    url: `https://www.themoviedb.org/${it.kind}/${it.id}` + (season === null ? '' : `/season/${season}`), fetchedAt: now, needsDetails: true, scoreFormat,
    addedAt: it.at || now, updatedAt: 0
  }, now);
  const view = traktView(it, base);
  const { entry } = fromTrakt(base, view, { ...EMPTY });
  return { ...entry, addedAt: it.at || now, updatedAt: it.at || now, editedAt: null, fromTrakt: true, trakt: { ...view } };
}

// The seasons of a show on Trakt that you watched some of or have on your watchlist, specials left out.
export const traktSeasons = it => [...new Set([...[...it.seasons.keys()].filter(n => n > 0 && it.seasons.get(n).size), ...[...it.listSeasons].filter(n => n > 0)])].sort((a, b) => a - b);

// A show on Trakt comes in as one title per season when you keep seasons apart (and it has more than one), so it
// matches a device where each season was added on its own. A movie, or a show with one season, is one title.
export function entriesFromTrakt(it, scoreFormat, { perSeason = true, now = Date.now() } = {}) {
  const seasons = it.kind === 'tv' && perSeason ? traktSeasons(it) : [];
  if (seasons.length < 2) return [entryFromTrakt(it, scoreFormat, now)];
  return seasons.map(n => entryFromTrakt(it, scoreFormat, now, n));
}

// ---- What to send for one title: the difference between it here and what Trakt had at the last sync ----
const ids = e => ({ tmdb: e.id });
const at = when => new Date(when).toISOString();
// A title never sent before goes with the date you finished it, when there is one; anything else is watched now.
const firstDate = (e, now) => /^\d{4}-\d{2}-\d{2}$/.test(e.completedAt || '') ? `${e.completedAt}T12:00:00.000Z` : at(now);

function episodes(e, from, to, when) {
  const out = [];
  for (let n = from; n <= to; n++) {
    const place = e.season === null || e.season === undefined ? seasonEpisode(e.seasons, n) : { season: e.season, episode: n };
    if (!place) return null; // a whole series whose seasons are not known yet: wait until they are
    out.push({ ...place, watched_at: when });
  }
  return out;
}

// The parts of Trakt's request bodies for one title, and the record of Trakt to keep once they have gone.
export function traktChanges(e, snap, now = Date.now()) {
  const was = snap || EMPTY, mine = localView(e, snap);
  const out = { history: [], unhistory: [], rate: [], unrate: [], list: [], unlist: [], drop: [], undrop: [] };
  const next = { ...mine };
  let wait = false;
  // `fresh`: matched with Trakt for the first time, so what catches Trakt up is dated like a title never sent.
  const when = snap && !snap.fresh ? at(now) : firstDate(e, now);
  const whole = e.season === null || e.season === undefined;
  if (e.kind === 'movie') {
    if (mine.plays > was.plays) for (let i = was.plays; i < mine.plays; i++) out.history.push({ type: 'movie', ids: ids(e), watched_at: when });
    else if (!mine.plays && was.plays) out.unhistory.push({ type: 'movie', ids: ids(e) });
  } else {
    if (mine.ep > was.ep) {
      const eps = episodes(e, was.ep + 1, mine.ep, when);
      if (eps) out.history.push(...eps.map(p => ({ type: 'episode', ids: ids(e), ...p })));
      else { next.ep = was.ep; wait = true; }
    } else if (mine.ep < was.ep) {
      const eps = episodes(e, mine.ep + 1, was.ep, null);
      if (eps) out.unhistory.push(...eps.map(p => ({ type: 'episode', ids: ids(e), season: p.season, episode: p.episode })));
      else { next.ep = was.ep; wait = true; }
    }
    // Episodes watched again while rewatching, and the ones still to go when a rewatch is marked finished.
    const rep = snap?.rep ?? 0;
    const upTo = e.status === 'REPEATING' ? e.progress : snap?.rep != null && e.status === 'COMPLETED' ? e.total || e.progress : rep;
    if (upTo > rep) {
      const eps = episodes(e, rep + 1, upTo, at(now));
      if (eps) out.history.push(...eps.map(p => ({ type: 'episode', ids: ids(e), ...p })));
    }
    if (e.status === 'REPEATING') next.rep = Math.max(rep, e.progress);
    if (e.status === 'REPEATING' && e.progress < rep) next.rep = e.progress;
  }
  const target = whole ? { type: e.kind === 'movie' ? 'movie' : 'show', ids: ids(e) } : { type: 'season', ids: ids(e), season: e.season };
  if (mine.rating !== was.rating) (mine.rating ? out.rate : out.unrate).push({ ...target, ...(mine.rating && { rating: mine.rating, rated_at: at(now) }) });
  if (mine.list !== was.list) (mine.list ? out.list : out.unlist).push(target);
  if (e.kind === 'tv' && mine.drop !== was.drop) (mine.drop ? out.drop : out.undrop).push({ type: 'show', ids: ids(e) });
  // `wait`: episodes that cannot be named until TMDB gives the show's seasons; they go on a later try.
  return { out, next, wait };
}

// A title removed here leaves Trakt's watchlist and ratings. Its watch history on Trakt goes only when you chose that
// in the removal window (job.history); a season removed here clears only that season's history.
export function traktRemoval(job) {
  const out = { history: [], unhistory: [], rate: [], unrate: [], list: [], unlist: [], drop: [], undrop: [] };
  const whole = job.season === null || job.season === undefined;
  const target = whole ? { type: job.kind === 'movie' ? 'movie' : 'show', ids: { tmdb: job.id } } : { type: 'season', ids: { tmdb: job.id }, season: job.season };
  if (job.snap?.rating) out.unrate.push(target);
  if (job.snap?.list) out.unlist.push(target);
  if (job.history === true) out.unhistory.push(target);
  return out;
}

// Many titles' parts, as Trakt's request bodies: { movies: [...], shows: [{ ids, seasons: [{ number, episodes }] }] }.
export function traktBody(parts) {
  const movies = [], shows = new Map();
  const show = p => {
    const key = `${p.ids.tmdb}`;
    if (!shows.has(key)) shows.set(key, { ids: p.ids, seasons: new Map(), extra: {} });
    return shows.get(key);
  };
  const extraShows = [];
  for (const p of parts) {
    const { type, season, episode, ...rest } = p;
    if (type === 'movie') movies.push(rest);
    else if (type === 'show') { const { ids: i, ...more } = rest; Object.keys(more).length ? extraShows.push({ ids: i, ...more }) : show(p).plain = true; }
    else {
      const s = show(p);
      if (!s.seasons.has(season)) s.seasons.set(season, { number: season });
      const target = s.seasons.get(season);
      if (type === 'episode') (target.episodes ||= []).push({ number: episode, ...(rest.watched_at && { watched_at: rest.watched_at }) });
      else Object.assign(target, Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'ids')));
    }
  }
  const showList = [...extraShows];
  for (const s of shows.values()) {
    if (s.plain) showList.push({ ids: s.ids });
    if (s.seasons.size) showList.push({ ids: s.ids, seasons: [...s.seasons.values()] });
  }
  return { ...(movies.length && { movies }), ...(showList.length && { shows: showList }) };
}

// Which request each part goes to, in the order they are sent.
// The movies and shows (by TMDB number) that Trakt answered it could not find, from the answers to what was sent.
export function traktNotFound(answers) {
  const out = new Set();
  for (const a of answers) {
    const nf = a?.not_found || {};
    for (const m of nf.movies || []) if (m?.ids?.tmdb) out.add(`movie:${m.ids.tmdb}`);
    for (const s of [...nf.shows || [], ...nf.seasons || []]) if (s?.ids?.tmdb) out.add(`tv:${s.ids.tmdb}`);
  }
  return out;
}

// How much of a watch-history send Trakt says it added. Trakt answers 201 even when it adds nothing, so a send
// only counts as landed when Trakt added as many plays as were sent.
export function historyTaken(parts, answer) {
  const sentEpisodes = parts.filter(p => p.type === 'episode').length, sentMovies = parts.filter(p => p.type === 'movie').length;
  // Trakt counts a play it already had, with the same time, as updated: it is on Trakt all the same.
  const count = kind => (answer?.added?.[kind] || 0) + (answer?.updated?.[kind] || 0);
  const episodes = count('episodes'), movies = count('movies');
  const already = (answer?.updated?.episodes || 0) + (answer?.updated?.movies || 0);
  return { sentEpisodes, sentMovies, episodes, movies, already, short: episodes < sentEpisodes || movies < sentMovies };
}

// Titles here with more watched than Trakt showed at the last full read: their watch history did not reach Trakt.
export function historyBehind(entries) {
  return entries.filter(e => e.source === 'tmdb' && e.trakt && e.traktSeen && e.status !== 'REPEATING' && (() => {
    const mine = localView(e, e.trakt);
    return e.kind === 'movie' ? mine.plays > e.traktSeen.plays : mine.ep > e.traktSeen.ep;
  })());
}

export const TRAKT_SENDS = [
  ['unhistory', '/sync/history/remove'], ['history', '/sync/history'], ['unrate', '/sync/ratings/remove'], ['rate', '/sync/ratings'],
  ['unlist', '/sync/watchlist/remove'], ['list', '/sync/watchlist'], ['undrop', '/users/hidden/dropped/remove'], ['drop', '/users/hidden/dropped']
];

// The parts above in four groups that are sent and kept apart: a group whose send fails is tried again later,
// without stopping the others. Within a group, removing goes before adding.
export const TRAKT_GROUPS = { history: ['unhistory', 'history'], rating: ['unrate', 'rate'], list: ['unlist', 'list'], drop: ['undrop', 'drop'] };
const GROUP_FIELDS = { history: ['ep', 'plays', 'rep'], rating: ['rating'], list: ['list'], drop: ['drop'] };
export const traktGroup = part => Object.keys(TRAKT_GROUPS).find(g => TRAKT_GROUPS[g].includes(part));
// The groups a title had something to send in.
export const traktGroupsOf = out => new Set(Object.entries(out).filter(([, v]) => v.length).map(([k]) => traktGroup(k)));

// What Trakt has for a title after a send in which some groups did not go through: the old record, with the new
// values of each group that did. So the next send repeats only what failed, and never sends episodes twice.
export function traktLanded(snap, next, failed) {
  if (!failed.size) return next;
  const out = { ...(snap || EMPTY) };
  for (const [group, fields] of Object.entries(GROUP_FIELDS)) {
    if (failed.has(group)) continue;
    for (const f of fields) if (f in next) out[f] = next[f]; else if (f === 'rep') delete out.rep;
  }
  // `fresh` dates catch-up episodes like a title never sent; once its episodes have gone, it no longer applies.
  if (!failed.has('history')) delete out.fresh;
  return out;
}

// ---- Paused and Dropped, which Trakt has no place for, kept in private Trakt lists that Orrery looks after ----
export const STATUS_LISTS = {
  paused: { status: 'PAUSED', name: 'Orrery: Paused', label: 'Paused' },
  dropped: { status: 'DROPPED', name: 'Orrery: Dropped', label: 'Dropped' }
};

// The titles on one of those lists, as movie:ID, tv:ID (a whole show) and tv:ID:sN (one season).
export function statusListKeys(rows = []) {
  const out = new Set();
  for (const r of rows) {
    if (r.type === 'movie' && r.movie?.ids?.tmdb) out.add(`movie:${r.movie.ids.tmdb}`);
    else if (r.type === 'show' && r.show?.ids?.tmdb) out.add(`tv:${r.show.ids.tmdb}`);
    else if (r.type === 'season' && r.show?.ids?.tmdb && r.season) out.add(`tv:${r.show.ids.tmdb}:s${r.season.number}`);
  }
  return out;
}
export const listKey = e => e.kind === 'movie' ? `movie:${e.id}` : e.season === null || e.season === undefined ? `tv:${e.id}` : `tv:${e.id}:s${e.season}`;
// Whether a title here is on the list: a season counts when it or its whole show is there, a whole show when it is.
export const onStatusList = (keys, e) => keys.has(listKey(e)) || (e.kind === 'tv' && e.season !== null && e.season !== undefined && keys.has(`tv:${e.id}`));

// What to do for each title, given what the list holds now (`keys`) and what it held for that title at the last
// sync (e.traktLists[name]). A change on one side only is taken from that side; changed on both, this device wins.
// Returns titles to set or clear the status on here, and titles to add to or take off the list.
export function statusListPlan(entries, name, keys) {
  const { status } = STATUS_LISTS[name];
  const plan = { take: [], add: [], remove: [], snap: [] };
  for (const e of entries) {
    const mine = e.status === status, theirs = onStatusList(keys, e), was = e.traktLists?.[name];
    let final = mine;
    if (was === undefined) {
      if (theirs && !mine) { plan.take.push([e.key, true]); final = true; }
      else if (mine && !theirs) plan.add.push(e);
    } else if (mine !== was) (mine ? plan.add : plan.remove).push(e);
    else if (theirs !== was) { plan.take.push([e.key, theirs]); final = theirs; }
    if (final !== was) plan.snap.push([e.key, final]);
  }
  return plan;
}

// The status a title takes when another device sets or clears Paused or Dropped on it.
export function withStatusList(e, name, on) {
  const { status } = STATUS_LISTS[name];
  if (on) return e.status === status ? e : { ...e, status };
  if (e.status !== status) return e;
  return { ...e, status: !e.progress ? 'PLANNING' : e.total && e.progress >= e.total ? 'COMPLETED' : 'CURRENT' };
}

// The request body that adds titles to a list or takes them off: movies, whole shows, and seasons under their show.
export function statusListBody(entries) {
  const movies = [], shows = new Map();
  for (const e of entries) {
    if (e.kind === 'movie') { movies.push({ ids: { tmdb: e.id } }); continue; }
    if (!shows.has(e.id)) shows.set(e.id, { ids: { tmdb: e.id } });
    const show = shows.get(e.id);
    if (e.season !== null && e.season !== undefined) (show.seasons ||= []).push({ number: e.season });
    else show.whole = true;
  }
  const out = [];
  for (const s of shows.values()) {
    const { whole, ...rest } = s;
    if (whole) out.push({ ids: rest.ids });
    if (rest.seasons) out.push(rest);
  }
  return { ...(movies.length && { movies }), ...(out.length && { shows: out }) };
}

// Everything on one of your Trakt lists, page by page.
export const readList = (get, id) => pages(get, `/users/me/lists/${id}/items/movie,show,season`);
