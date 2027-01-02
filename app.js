import { EXPIRES_AFTER, FORMATS, KINDS, REFRESH_AFTER, STATUSES, absoluteEpisode, anilistAiring, animeSeason, animeTwins, applyRules, behind, compareTitles, convertScore, isUpNext, mediaFromAniList, mediaFromTmdb, needsRefresh, newEntry, nextAt, reviewYears, seLabel, seasonEpisode, select, sharedQuery, showScore, stats, statusLabel, stripTmdb, tmdbAge, watchOptions, watchRegion } from './model.js';
import { aniListAiring, aniListExtras, friendsFeed, searchAniList, searchAniListBoth, searchTmdb, seasonAnime, tmdbDetails, tmdbExtras } from './api.js';
import { STATUS_LISTS, historyBehind, traktClientIdFrom, traktSeasons } from './trakt.js';
import { startSky } from './sky.js';
import { load } from './store.js';
import { $, h, hideToast, toast, toastBox } from './dom.js';
import { base, blank, persist, state, setState, loadLibrary } from './library.js';
import { REFUSALS, finishSignIn, flushOutbox, flushing, goneDialog, goneTitles, importDialog, queue, signIn, signOut, signedIn, stuckChanges, sync, syncing } from './anilist-sync.js';
import { STAYS_WORDS, TRAKT_GROUP_WORDS, finishTraktSignIn, flushTrakt, queueTrakt, resendHistory, sendAllToTrakt, setStatusList, statusListOn, staysHere, traktFlushing, traktOn, traktSignIn, traktSignOut, unsentToTrakt } from './trakt-sync.js';
import { reviewDialog, twinsDialog } from './reviews.js';
import './keys.js';

export const filter = { kind: '', status: '', list: '', favourite: false, upnext: false, friends: false, home: false, genres: [], year: '', country: '', query: '', sort: 'title', reverse: false };
export let shown = 60, visible = [];
export const VIEW = 'shelf-view';
export const VIEWS = ['grid', 'compact', 'rows'];
export const VIEW_NAMES = { grid: 'Grid', compact: 'Small grid', rows: 'List' };
export const svg = d => `<svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${d}</svg>`;
export const HEART = { off: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>', on: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' };
export const VIEW_ICONS = {
  grid: svg('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  compact: svg([4, 10, 16].flatMap(y => [4, 10, 16].map(x => `<rect x="${x}" y="${y}" width="4.5" height="4.5" rx="1"/>`)).join('')),
  rows: svg('<rect x="4" y="5" width="16" height="3" rx="1.5"/><rect x="4" y="10.5" width="16" height="3" rx="1.5"/><rect x="4" y="16" width="16" height="3" rx="1.5"/>')
};
export const PLURAL = { anime: 'Anime', manga: 'Manga', tv: 'TV', movie: 'Movies' };
// Each list keeps its own sort: what you are watching by what you touched last, what you finished by when, and the
// rest by the sort that was in use before lists had their own.
export const SORT_DEFAULTS = { CURRENT: 'updated', REPEATING: 'updated', COMPLETED: 'completed' };
export let sorts = {}, sortFallback = 'title', sortedList = null;
export const listKey = (f = filter) => f.status || (f.list && `list:${f.list}`) || (f.favourite && 'favourites') || (f.upnext && 'upnext') || 'all';
export const sortFor = key => sorts[key] || { sort: SORT_DEFAULTS[key] || sortFallback, reverse: false };
try {
  const saved = JSON.parse(localStorage.getItem(VIEW));
  const { kind, status, list, favourite, upnext, friends, home, sort, reverse } = saved || {};
  if (saved?.sorts && typeof saved.sorts === 'object') sorts = saved.sorts;
  else if (sort && sort !== 'title') sortFallback = sort;
  // On a computer Orrery opens on its home page the first time.
  if (!saved && !matchMedia('(max-width:700px)').matches) filter.home = true;
  Object.assign(filter, Object.fromEntries(Object.entries({ kind, status, list, favourite, upnext, friends, home, sort, reverse }).filter(([, v]) => v !== undefined)));
} catch { /* start with everything shown */ }
// On a phone Orrery always opens on Watching; the type, sort and order are remembered.
if (matchMedia('(max-width:700px)').matches) Object.assign(filter, { status: 'CURRENT', list: '', favourite: false, upnext: false, friends: false, home: false });
// Shortcuts on the home-screen icon and taps on new-episode alerts open Orrery with ?do=add, ?do=search, ?list=CURRENT
// or ?open=<title>. They are read once here; the address is tidied after sign-ins have read theirs.
export const launchAsk = new URLSearchParams(location.search);
if (launchAsk.get('list') === 'CURRENT') Object.assign(filter, { kind: '', status: 'CURRENT', list: '', favourite: false, upnext: false, friends: false, home: false, query: '' });

// Re-fetches ageing movie and TV details, and drops any that cannot be renewed in time.
export let refreshing = false;
export async function refreshTmdb() {
  if (refreshing) return;
  refreshing = true;
  const groups = new Map();
  // Without a key nothing can be renewed, so only the five-month rule applies.
  for (const e of Object.values(state.entries)) if (needsRefresh(e) && (state.tmdbKey || tmdbAge(e) > REFRESH_AFTER)) {
    const id = `${e.kind}:${e.id}`;
    groups.set(id, [...groups.get(id) || [], e.key]);
  }
  for (const keys of groups.values()) {
    const first = state.entries[keys[0]];
    if (!first) continue;
    let d = null, gone = false;
    if (state.tmdbKey) {
      try { d = await tmdbDetails(state.tmdbKey, first.kind, first.id); } catch (error) { gone = error.status === 404; }
    }
    for (const key of keys) {
      const e = state.entries[key];
      if (!e) continue;
      const found = d && (e.season === null || d.seasons?.some(s => s.season_number === e.season));
      if (found) {
        const media = mediaFromTmdb(e.kind, d, e.season);
        const next = { ...e, ...media, genres: e.genresEdited ? e.genres : media.genres, needsDetails: false };
        // A show brought in from Trakt is known to be finished only once TMDB says how many episodes it has: all of
        // them watched, and nothing more to come (or, for a season, the whole season aired).
        if (e.needsDetails && next.status === 'CURRENT' && next.total && next.progress >= next.total && (!next.airing || next.aired >= next.total)) next.status = 'COMPLETED';
        state.entries[key] = next;
      } else if (gone || d || (!state.tmdbKey && tmdbAge(e) > REFRESH_AFTER) || tmdbAge(e) > EXPIRES_AFTER) {
        state.entries[key] = stripTmdb(e);
      }
    }
  }
  refreshing = false;
  if (!groups.size) return;
  await persist();
  render();
}

// `keep` names dates you cleared on purpose, which stay empty instead of being filled in with today.
export const keepEmpty = (entry, keep = []) => { for (const f of keep) entry[f] = ''; return entry; };
export function change(key, patch, keep) {
  const before = state.entries[key];
  const after = keepEmpty(applyRules(before, { ...before, ...patch }), keep);
  after.updatedAt = after.editedAt = Date.now();
  state.entries[key] = after;
  queue(key, 'save', { fav: after.favourite !== before.favourite });
  persist();
  glide = true;
  render();
}

export function put(entry) {
  const was = state.entries[entry.key];
  state.entries[entry.key] = entry;
  delete state.deleted[entry.key];
  // Undoing a removal that has not reached AniList yet simply cancels it.
  if (state.traktOutbox[entry.key]?.op === 'delete') delete state.traktOutbox[entry.key];
  if (state.outbox[entry.key]?.op === 'delete') delete state.outbox[entry.key];
  else queue(entry.key, 'save', { fav: !!was && was.favourite !== entry.favourite || !was && entry.favourite });
  persist();
  glide = true;
  render();
}

// A change made straight from a card, which can be taken back.
// What a +1 reached, in words: Episode 8 of 13, Chapter 40, or S2 E5 on a whole series.
export function progressWords(e) {
  if (e.seasons && e.progress) {
    const p = seasonEpisode(e.seasons, e.progress), count = e.seasons.find(x => x.number === p.season)?.count;
    return `Season ${p.season}, episode ${p.episode}${count ? ` of ${count}` : ''}`;
  }
  return `${e.kind === 'manga' ? 'Chapter' : 'Episode'} ${e.progress}${e.total ? ` of ${e.total}` : ''}`;
}
export function quick(key, patch, message) {
  const before = state.entries[key];
  bumped = key;
  change(key, patch);
  const e = state.entries[key];
  const done = e.status === 'COMPLETED' && before.status !== 'COMPLETED';
  // Dates filled in with today can be taken back at once, for something watched long ago.
  const filled = ['startedAt', 'completedAt'].filter(f => !before[f] && e[f]);
  toast(message || (done ? `Finished ${e.title}` : e.favourite !== before.favourite ? `${e.favourite ? 'Favourite' : 'No longer a favourite'}: ${e.title}` : null) || (e.progress !== before.progress ? `${e.title}: ${progressWords(e)}` : `${statusLabel(e.status, e.kind)}: ${e.title}`),
    [...filled.length ? [['No date', () => { change(key, {}, filled); toast(`No date for ${e.title}`); }]] : [], ...done ? [['Rate it', () => editor(key)]] : [], ['Undo', () => put(before)]]);
}

// Every status in two taps: from a long press or a swipe to the left on a card.
export function quickMenu(key, at) {
  const e = state.entries[key];
  if (!e) return;
  const act = swipeAction(e);
  const pick = patch => { closeDialog(); quick(key, patch); };
  sheet(e.title,
    act && h('button', { className: 'primary wide-button', onclick: () => pick(act[2]) }, act[0]),
    h('div', { className: 'chips status-chips' }, STATUSES.map(st => h('button', {
      'aria-pressed': String(e.status === st), onclick: () => e.status !== st && pick({ status: st })
    }, statusLabel(st, e.kind)))),
    h('p', { className: 'label quick-label' }, 'Score'),
    scoreChips(key, 'quick-score'),
    h('div', { className: 'row sheet-actions' },
      h('button', { onclick: () => editor(key) }, 'Edit details'),
      h('button', { className: 'danger', onclick: () => { closeDialog(); remove(key); } }, 'Remove')));
  if (at) popupAt($('dialog'), at);
}

// A movie or show you watched on Trakt asks first whether its Trakt watch history goes too, since Trakt cannot bring
// history back. Undoing an add (ask: false) removes it straight away.
export function remove(key, { ask = true } = {}) {
  const e = state.entries[key];
  if (!e) return;
  const watched = traktOn() && state.traktPush && e.source === 'tmdb' && e.trakt && (e.trakt.ep || e.trakt.plays);
  if (ask && watched) return removeDialog(key);
  removeNow(key, false);
}

export function removeDialog(key) {
  const e = state.entries[key];
  const what = e.kind === 'movie' ? 'this movie' : e.season !== null && e.season !== undefined ? `season ${e.season}` : 'every episode of this show';
  sheet(`Remove ${e.title}?`,
    h('p', { className: 'muted' }, `It is in your Trakt watch history. Clearing that history deletes your Trakt plays of ${what}, and Trakt cannot bring them back.`),
    h('div', { className: 'row wrap sheet-actions' },
      h('button', { className: 'danger', onclick: () => { closeDialog(); removeNow(key, true); } }, 'Remove and clear Trakt history'),
      h('button', { onclick: () => { closeDialog(); removeNow(key, false); } }, 'Remove, keep Trakt history'),
      h('button', { onclick: closeDialog }, 'Cancel')));
}

export function removeNow(key, history) {
  const before = state.entries[key];
  delete state.entries[key];
  state.deleted[key] = Date.now();
  queue(key, 'delete', { entry: before, history });
  persist();
  glide = true;
  render();
  // The removal waits ten seconds before it goes, so Undo stops it, history included.
  toast(signedIn() && state.pushChanges && before.source === 'anilist' ? `Removed ${before.title} here and from AniList`
    : history ? `Removed ${before.title} here and its watch history from Trakt`
    : traktOn() && before.trakt && (before.trakt.list || before.trakt.rating) ? `Removed ${before.title} here and from your Trakt watchlist and ratings` : `Removed ${before.title}`,
    [['Undo', () => put(before)]]);
}

export function add(media, patch = {}, keep) {
  const base = newEntry({ ...media, scoreFormat: state.scoreFormat });
  const entry = keepEmpty(applyRules(base, { ...base, ...patch }), keep);
  entry.editedAt = Date.now();
  put(entry);
  return entry;
}

// Air dates for anime still coming out, including ones added here that are not on your AniList.
export let airingChecked = 0;
export async function refreshAnime() {
  if (Date.now() - airingChecked < 5 * 60e3) return;
  airingChecked = Date.now();
  const ids = Object.values(state.entries).filter(e => e.kind === 'anime' && e.source === 'anilist' && e.airing !== false
    && ['CURRENT', 'REPEATING', 'PLANNING', 'PAUSED'].includes(e.status)).map(e => e.id);
  if (!ids.length) return;
  try {
    for (const m of await aniListAiring(ids)) {
      const e = state.entries[`anilist:${m.id}`];
      if (e) state.entries[e.key] = { ...e, ...anilistAiring(m) };
    }
    await persist();
    render();
  } catch { /* offline: the next check tries again */ }
}

// Posters load as they come into view and decode off the main thread; the size is known up front, so nothing jumps.
// Posters on a phone's dense screen: the browser picks AniList's extra large cover or TMDB's w500 where the normal one
// would look soft, and keeps the normal one where it is sharp enough. A bigger copy that fails falls back to it.
export const POSTER_SIZES = { grid: '(max-width:700px) 50vw, 200px', compact: '(max-width:700px) 33vw, 130px' };
export function posterSet(url) {
  const ani = url.match(/\/cover\/(medium|large)\//);
  if (ani) return `${url} ${ani[1] === 'large' ? 230 : 100}w, ${url.replace(ani[0], '/cover/extraLarge/')} 460w`;
  const tmdb = url.match(/\/t\/p\/w(\d+)\//);
  if (tmdb && Number(tmdb[1]) < 500) return `${url} ${tmdb[1]}w, ${url.replace(tmdb[0], '/t/p/w500/')} 500w`;
  return '';
}
export const cover = (e, sizes) => {
  if (!e.cover) return h('div', { className: 'nocover' }, e.title);
  const img = h('img', { src: e.cover, alt: '', loading: 'lazy', decoding: 'async', width: 230, height: 345 });
  const set = sizes && posterSet(e.cover);
  if (set) {
    img.sizes = sizes;
    img.srcset = set;
    img.onerror = () => { if (img.srcset) { img.removeAttribute('srcset'); img.src = e.cover; } };
  }
  return img;
};
export const scoreText = e => showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat);
// A whole series reads as the last episode seen, S2 E5; the bar under it shows how far through the series that is.
export const progressText = e => e.kind === 'movie' ? '' : e.seasons && e.progress ? seLabel(seasonEpisode(e.seasons, e.progress)) : `${e.progress} / ${e.total || '?'}`;
export const day = (time, withTime) => new Date(time).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...withTime && { hour: 'numeric', minute: '2-digit' } });
// The next episode, or how many are out that you have not seen.
// The next episode's date, wherever the title shows, for anything not finished.
export function nextText(e) {
  const at = nextAt(e);
  if (!at || at < Date.now() - 864e5 || e.status === 'COMPLETED') return '';
  const which = e.seasons && e.next.season ? `S${e.next.season} E${e.next.seasonEpisode}` : `Ep ${e.next.episode}`;
  return `${which} · ${day(at, e.next.at)}`;
}

// The card's own button: +1 while watching, Start when planned, Watched for a movie.
export function cardAction(e) {
  const going = ['CURRENT', 'REPEATING'].includes(e.status);
  // A movie is one sitting, so it is marked watched rather than counted up.
  return e.kind === 'movie' ? (e.status !== 'COMPLETED' && e.status !== 'DROPPED' ? ['Watched', `Mark ${e.title} watched`, { status: 'COMPLETED' }] : null)
    : going && (!e.total || e.progress < e.total) ? ['+1', `Add one to ${e.title}`, { progress: e.progress + 1 }]
    : e.status === 'PLANNING' ? ['Start', `Start ${e.title}`, { status: 'CURRENT' }] : null;
}
// Swiping right does the card's action, or picks a finished or paused title back up.
export const swipeAction = e => cardAction(e)
  || (e.status === 'COMPLETED' ? ['Rewatch', `Start ${e.title} again`, { status: 'REPEATING' }]
  : ['PAUSED', 'DROPPED'].includes(e.status) ? ['Resume', `Resume ${e.title}`, { status: 'CURRENT' }] : null);

export let bumped = '';
// A card already drawn is reused while its title, the score format and the day stay the same, so a +1, a sync or
// a list switch builds only the cards that changed instead of every card on the screen.
export const drawn = new Map();
export function cardFor(e) {
  const stamp = `${e.updatedAt}|${state.scoreFormat}|${state.view}|${new Date().toDateString()}`;
  const had = drawn.get(e.key);
  if (had && had.e === e && had.stamp === stamp && bumped !== e.key) { had.el.classList.remove('bump'); return had.el; }
  const el = card(e);
  drawn.set(e.key, { e, stamp, el });
  return el;
}
export function card(e) {
  const action = cardAction(e);
  const score = scoreText(e);
  const bump = bumped === e.key;
  if (bump) bumped = '';
  // A tap anywhere on the card opens the editor, except on its own +1 button. Swipes and holds never count as taps.
  return h('article', { className: `card ${e.status.toLowerCase()}${bump ? ' bump' : ''}`, 'data-key': e.key,
    onclick: ev => { if (!ev.target.closest('.step, .heart-btn')) { openFrom = ev.currentTarget; editor(e.key); } },
    oncontextmenu: ev => { ev.preventDefault(); if (!$('dialog').open) quickMenu(e.key, { x: ev.clientX, y: ev.clientY }); } },
    h('button', { className: 'open', 'aria-label': `Edit ${e.title}` }, cover(e, POSTER_SIZES[state.view]),
      behind(e) > 0 && h('b', { className: 'badge' }, `${behind(e)} new`),
      score && h('b', { className: 'score' }, ['POINT_5', 'POINT_3'].includes(state.scoreFormat) ? score : `✦ ${score}`)),
    h('div', { className: 'info' },
      h('h3', { title: e.title }, e.title),
      h('p', { className: 'meta muted' }, [KINDS[e.kind], e.year].filter(Boolean).join(' · ')),
      h('p', { className: 'genres muted' }, e.genres.join(', ')),
      h('p', { className: 'status' }, statusLabel(e.status, e.kind)),
      // Episodes out that you have not seen show as a badge on the poster; the next one's date shows here.
      nextText(e) && h('p', { className: 'next' }, `Next: ${nextText(e)}`),
      // In list view on a computer, the extra room shows more about the title.
      h('p', { className: 'extra muted' }, [KINDS[e.kind], formatText(e), e.airSeason ? `${e.airSeason[0]}${e.airSeason.slice(1).toLowerCase()} ${e.year || ''}` : '', e.studios.join(', '),
        e.total && e.kind !== 'movie' ? `${e.total} ${e.kind === 'manga' ? 'chapters' : 'episodes'}` : '', e.duration && e.kind === 'movie' ? runtime(e.duration) : '', e.average ? `Average ${e.average}%` : ''].filter(Boolean).join(' · ')),
      // A finished title has a full bar, even when its length is unknown (a manga still coming out reads 120 / ?).
      h('div', { className: 'orbit', style: `--done:${e.status === 'COMPLETED' ? 100 : e.total ? Math.min(100, e.progress / e.total * 100) : 0}%` }, h('i')),
      h('div', { className: 'foot' },
        h('span', {}, progressText(e)),
        action && h('button', { className: 'step', 'aria-label': action[1], onclick: () => quick(e.key, action[2]) }, action[0]),
        // A heart on every title: an outline, or filled for a favourite. A tap changes it at once.
        h('button', { className: e.favourite ? 'heart-btn on' : 'heart-btn', innerHTML: HEART[e.favourite ? 'on' : 'off'],
          'aria-label': e.favourite ? `${e.title} is a favourite. Remove from favourites` : `Add ${e.title} to favourites`, 'aria-pressed': String(!!e.favourite),
          onclick: () => change(e.key, { favourite: !e.favourite }) }))));
}

export const options = (values, current) => values.map(([value, label]) => h('option', { value, selected: String(value) === String(current) }, label));
export const distinct = field => [...new Set(Object.values(state.entries).map(e => e[field]).filter(Boolean))].sort();

// Switching lists, kinds or views slides the titles across instead of jumping. `way` is the direction
// of a swipe: -1 brings the next list in from the right, 1 the previous one from the left.
export let slideWay = 0, centerList = false;

// ---- The list highlight ----
// One highlight sits behind the list buttons and glides between them, so during a swipe it can sit part
// of the way between two lists, exactly as far as the page has moved.
export let pillAt = null;
export const rectOf = b => b && { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
export const mix = (a, b, p) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p });
export const scrollFor = b => {
  if (!b) return 0;
  const row = $('lists');
  return Math.max(0, Math.min(row.scrollWidth - row.clientWidth, b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2));
};
// Page, highlight, label colours and the row's scroll all settle with this one curve and duration.
export const SNAP_MS = 260, SNAP = `${SNAP_MS}ms cubic-bezier(.2,.8,.2,1)`;
export const ease = (() => {
  // cubic-bezier(.2,.8,.2,1), solved for x by Newton's method, so scripted motion matches the CSS.
  const [x1, y1, x2, y2] = [.2, .8, .2, 1];
  const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  const slope = (a, b, t) => 3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t;
  return x => { let t = x; for (let i = 0; i < 6; i++) t -= (at(x1, x2, t) - x) / (slope(x1, x2, t) || 1); return at(y1, y2, Math.min(1, Math.max(0, t))); };
})();
// Scrolls the list row along the same curve as everything else, instead of the browser's own smooth scroll.
export let scrollTween = 0;
export function scrollRow(to, animate) {
  cancelAnimationFrame(scrollTween);
  const row = $('lists'), from = row.scrollLeft;
  if (!animate || reduced() || Math.abs(to - from) < 1) { row.scrollLeft = to; return; }
  const start = performance.now();
  const step = now => {
    const k = Math.min(1, (now - start) / SNAP_MS);
    row.scrollLeft = from + (to - from) * ease(k);
    if (k < 1) scrollTween = requestAnimationFrame(step);
  };
  scrollTween = requestAnimationFrame(step);
}
// The highlight is one layer the size of the whole row, cut to the shape of a pill. Moving it changes only
// the cut (no layout), so it can follow the finger every frame and glide with the same curve as the page.
export function placePill(r, animate) {
  const row = $('lists');
  let el = row.querySelector('.pill');
  if (!el) row.prepend(el = h('span', { className: 'pill', 'aria-hidden': 'true' }));
  const W = row.scrollWidth, H = row.scrollHeight;
  if (el.dataset.size !== `${W}x${H}`) { el.style.width = `${W}px`; el.style.height = `${H}px`; el.dataset.size = `${W}x${H}`; }
  el.style.transition = animate && !reduced() ? `clip-path ${SNAP}` : 'none';
  el.style.clipPath = `inset(${r.y}px ${W - r.x - r.w}px ${H - r.y - r.h}px ${r.x}px round 99px)`;
}
// Label colours run from plain (0) to lit (1) through --lit, so they can sit part of the way during a swipe.
export const lightLabels = (pairs, animate) => {
  $('lists').classList.toggle('settling', !!animate && !reduced());
  for (const [b, v] of pairs) if (b) b.style.setProperty('--lit', v);
};

// Genres, year and country in one window, opened from the button beside the search.
export function filtersSheet() {
  const all = Object.values(state.entries);
  const apply = () => { shown = 60; render(); };
  const genres = [...new Set(all.flatMap(e => e.genres))].sort();
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const year = h('select', { 'aria-label': 'Year', onchange: ev => { filter.year = ev.target.value; apply(); } },
    options([['', 'Any year'], ...distinct('year').reverse().map(y => [y, y])], filter.year));
  const country = h('select', { 'aria-label': 'Country', onchange: ev => { filter.country = ev.target.value; apply(); } },
    options([['', 'Any country'], ...distinct('country').map(c => [c, /^[A-Z]{2}$/.test(c) ? names.of(c) : c])], filter.country));
  const chips = h('div', { className: 'chips' }, genres.map(g => h('button', {
    type: 'button', 'aria-pressed': String(filter.genres.includes(g)),
    onclick: ev => {
      filter.genres = filter.genres.includes(g) ? filter.genres.filter(x => x !== g) : [...filter.genres, g];
      ev.currentTarget.setAttribute('aria-pressed', String(filter.genres.includes(g)));
      apply();
    }
  }, g)));
  const selects = h('div', { className: 'filter-selects' }, year, country);
  enhanceSelect(year, 'Year');
  enhanceSelect(country, 'Country');
  sheet('Genres and filters',
    genres.length ? chips : h('p', { className: 'muted' }, 'Genres appear here once your list has titles.'),
    selects,
    h('div', { className: 'row sheet-actions' },
      h('button', { onclick: () => { Object.assign(filter, { genres: [], year: '', country: '' }); apply(); filtersSheet(); } }, 'Clear filters'),
      h('button', { className: 'primary', onclick: closeDialog }, 'Done')));
}
export function slide(update, way = slideWay) {
  slideWay = 0;
  if (!document.startViewTransition || reduced()) return update();
  document.documentElement.dataset.slide = way < 0 ? 'left' : way > 0 ? 'right' : 'fade';
  document.startViewTransition(update).finished.finally(() => delete document.documentElement.dataset.slide);
}

// ---- Friends: the AniList feed of the people you follow, read only ----
export const feed = { items: [], page: 0, more: true, loading: false, at: 0, error: '', kind: null };
export const FEED_TYPES = { anime: ['ANIME_LIST', 'TEXT'], manga: ['MANGA_LIST', 'TEXT'], '': ['ANIME_LIST', 'MANGA_LIST', 'TEXT'] };
export async function loadFeed(reset) {
  if (feed.loading || !signedIn()) return;
  if (reset || feed.kind !== filter.kind) Object.assign(feed, { items: [], page: 0, more: true, error: '', kind: filter.kind });
  if (!feed.more || !FEED_TYPES[filter.kind]) return;
  feed.loading = true;
  showFeed();
  try {
    const got = await friendsFeed(state.anilistToken, feed.page + 1, FEED_TYPES[filter.kind]);
    if (feed.kind !== filter.kind) return;
    feed.page++;
    feed.items.push(...got.items.filter(a => !feed.items.some(b => b.id === a.id)));
    feed.more = got.more;
    feed.at = Date.now();
  } catch (error) {
    feed.error = error.message;
    if (error.signedOut) signOut('Your AniList sign-in has ended. Sign in again in Settings to see your friends.');
  } finally {
    feed.loading = false;
    showFeed();
  }
}
// Only the feed is redrawn as pages arrive, never the whole screen.
// When the feed was last updated, and Refresh, on the search line while Friends is open.
export function feedBar() {
  $('feedBar').hidden = !filter.friends;
  if (!filter.friends) return;
  $('feedStatus').textContent = !signedIn() ? '' : feed.loading ? 'Updating…' : feed.at ? `Updated ${ago(feed.at)}` : '';
  $('feedRefresh').hidden = !signedIn() || !FEED_TYPES[filter.kind];
  $('feedRefresh').disabled = feed.loading;
}
$('feedRefresh').onclick = () => loadFeed(true);
export const showFeed = () => {
  feedBar();
  if (pending) return;
  if (filter.friends && $('results').classList.contains('feed')) $('results').replaceChildren(...feedView());
  else if (filter.home && $('results').classList.contains('home')) $('results').querySelector('.home-feed')?.replaceChildren(...feedView());
};
// The computer home page: your friends on the left; on the right what you are watching, then the next episodes
// of titles you plan to watch, soonest first.
export const HOME_ROWS = 5;
export const homeOpen = { watching: false, soon: false };
export function homeView() {
  const mine = Object.values(state.entries).filter(e => (!filter.kind || e.kind === filter.kind) && !e.hidden);
  // What has new episodes out comes first, most behind first; then what you touched last. The rest is one tap away.
  const watching = select(state.entries, { ...filter, home: false, status: 'CURRENT', query: '' }, state.scoreFormat)
    .sort((a, b) => (behind(b) > 0) - (behind(a) > 0) || behind(b) - behind(a) || b.updatedAt - a.updatedAt || compareTitles(a, b));
  const soon = mine.filter(e => e.status === 'PLANNING' && nextAt(e) && nextAt(e) > Date.now() - 864e5).sort((a, b) => nextAt(a) - nextAt(b));
  const list = (items, empty, which) => {
    if (!items.length) return h('p', { className: 'muted home-empty' }, empty);
    const all = homeOpen[which] || items.length <= HOME_ROWS + 2;
    return [h('div', { className: 'rows home-rows' }, (all ? items : items.slice(0, HOME_ROWS)).map(cardFor)),
      !all && h('button', { type: 'button', className: 'home-more', onclick: () => { homeOpen[which] = true; render(); } }, `Show all ${items.length}`)];
  };
  const doing = filter.kind === 'manga' ? 'reading' : 'watching';
  return [
    h('section', { className: 'home-col' }, h('h2', {}, 'Friends'), h('div', { className: 'feed home-feed' }, feedView())),
    h('section', { className: 'home-col' },
      h('h2', {}, filter.kind === 'manga' ? 'Reading' : 'Watching', h('small', { className: 'muted' }, ` ${watching.length}`)),
      list(watching, `Nothing you're ${doing} right now.`, 'watching'),
      h('h2', {}, 'Coming up from Planning', h('small', { className: 'muted' }, ` ${soon.length}`)),
      list(soon, 'No air dates yet for the titles you plan to watch.', 'soon'))];
}
// AniList posts are written in its own markup; here they show as plain text, with spoilers kept hidden.
export const postText = text => (text || '').replace(/img\d*%?\(([^)]*)\)/gi, '').replace(/(youtube|webm)\(([^)]*)\)/gi, '').replace(/~!([\s\S]*?)!~/g, '[spoiler]')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/[_*~#>`]{1,3}/g, '')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim();
// A title in the feed opens in the editor: to change it if it is on your list, or to add it.
export function openFeedMedia(m) {
  const media = mediaFromAniList(m);
  if (state.entries[media.key]) editor(media.key);
  else editor(media.key, null, newEntry({ ...media, scoreFormat: state.scoreFormat }));
}
export function activity(a) {
  const who = h('p', { className: 'who' },
    a.user.avatar?.medium ? h('img', { className: 'avatar', src: a.user.avatar.medium, alt: '', loading: 'lazy', decoding: 'async', width: 24, height: 24 }) : h('span', { className: 'avatar' }),
    h('b', {}, a.user.name), h('time', { className: 'muted', datetime: new Date(a.createdAt * 1000).toISOString() }, ago(a.createdAt * 1000)));
  if (a.type === 'TEXT') return h('article', { className: 'activity text' }, h('div', {}, who, h('p', { className: 'post' }, postText(a.text))));
  if (!a.media) return null;
  const title = a.media.title.userPreferred || a.media.title.romaji;
  const did = (a.progress ? `${a.status} ${a.progress} of` : a.status) || '';
  const open = () => openFeedMedia(a.media);
  return h('article', { className: 'activity' },
    h('button', { className: 'poster', onclick: open, 'aria-label': `Open ${title}` },
      a.media.coverImage?.large ? h('img', { src: a.media.coverImage.large, alt: '', loading: 'lazy', decoding: 'async', width: 52, height: 78 }) : h('span', { className: 'nocover' })),
    h('div', {}, who, h('p', { className: 'what' }, `${did.charAt(0).toUpperCase()}${did.slice(1)} `, h('button', { className: 'title-link', onclick: open }, title))));
}
export function feedView(limit) {
  if (!signedIn()) return [h('div', { className: 'feed-note' },
    h('p', {}, 'Friends shows what the people you follow on AniList have watched, read and posted.'),
    h('p', { className: 'muted' }, 'Sign in with AniList in Settings to see it.'),
    limit ? null : h('button', { className: 'primary', onclick: settings }, 'Open Settings'))];
  if (!FEED_TYPES[filter.kind]) return [h('p', { className: 'feed-note muted' }, 'Friends covers anime and manga only, since that is what AniList shares. Pick All, Anime or Manga to see it.')];
  const items = (limit ? feed.items.slice(0, limit) : feed.items).map(activity).filter(Boolean);
  if (limit) return items.length ? items : [h('p', { className: 'feed-note muted' }, 'Loading your friends…')];
  const end = feed.loading ? h('p', { className: 'feed-note muted' }, feed.items.length ? 'Loading more…' : 'Loading your friends…')
    : feed.error ? h('div', { className: 'feed-note' }, h('p', { className: 'danger' }, feed.error), h('button', { onclick: () => loadFeed(!feed.items.length) }, 'Try again'))
    : !feed.items.length ? h('p', { className: 'feed-note muted' }, 'Nothing yet. Follow people on AniList and their updates show here.')
    : feed.more ? h('div', { className: 'feed-more' }) : h('p', { className: 'feed-note muted' }, 'That is everything for now.');
  // More loads by itself as the end of the feed comes into view.
  if (end.className === 'feed-more') new IntersectionObserver((seen, watcher) => { if (seen.some(x => x.isIntersecting)) { watcher.disconnect(); loadFeed(); } }, { rootMargin: '600px' }).observe(end);
  // On Home the status and Refresh sit over the feed; on Friends they are on the search line.
  const top = filter.home && h('div', { className: 'feed-top' }, h('span', { className: 'muted' }, feed.at ? `Updated ${ago(feed.at)}` : ''),
    h('button', { type: 'button', disabled: feed.loading, onclick: () => loadFeed(true) }, 'Refresh'));
  return [top, ...items, end].filter(Boolean);
}

// The list row fades at an edge with more lists past it, so it is clear the row scrolls.
export function fitAside() {
  const aside = document.querySelector('aside');
  aside.classList.toggle('pinned', aside.scrollHeight + 100 < innerHeight);
}
addEventListener('resize', fitAside);
export function fadeLists() {
  const row = $('lists');
  row.classList.toggle('more-left', row.scrollLeft > 4);
  row.classList.toggle('more-right', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  $('moreLeft').hidden = !row.classList.contains('more-left');
  $('moreRight').hidden = !row.classList.contains('more-right');
}
$('lists').addEventListener('scroll', fadeLists, { passive: true });

// On a phone the header, search and lists scroll away with the titles, and come back as soon as you scroll up a
// little, so another list or the search is always one short flick away.
export const barsQuery = matchMedia('(max-width:700px)');
export let lastY = scrollY, upBy = 0;
export function placeBars() {
  const body = document.body;
  if (!barsQuery.matches) { body.classList.remove('bars-stuck', 'bars-away'); lastY = scrollY; return; }
  const header = document.querySelector('header'), aside = document.querySelector('aside');
  document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
  document.documentElement.style.setProperty('--aside-h', `${aside.offsetHeight}px`);
  const y = scrollY, past = header.offsetHeight + aside.offsetHeight + 20;
  // Once the page has moved at all the bars are solid, so titles never show through the search line and the lists.
  if (y <= past) { body.classList.toggle('bars-stuck', y > 2); body.classList.remove('bars-away'); upBy = 0; lastY = y; return; }
  body.classList.add('bars-stuck');
  if (y > lastY) { upBy = 0; if (!document.activeElement?.closest?.('aside')) body.classList.add('bars-away'); }
  else if ((upBy += lastY - y) > 24) body.classList.remove('bars-away');
  lastY = y;
}
addEventListener('scroll', () => requestAnimationFrame(placeBars), { passive: true });
barsQuery.addEventListener('change', placeBars);
requestAnimationFrame(placeBars);
// The arrows scroll the row most of a screen that way.
for (const [id, way] of [['moreLeft', -1], ['moreRight', 1]]) $(id).onclick = () => $('lists').scrollBy({ left: way * $('lists').clientWidth * 0.7, behavior: reduced() ? 'auto' : 'smooth' });
addEventListener('resize', fadeLists);

// ---- Titles that move ----
// After a +1, a status change, a removal or an undo, the titles that stay glide to their new places, a title that
// leaves fades out where it was, and one that arrives fades in, instead of the whole list jumping in one frame.
// Only titles on or near the screen are measured, and a change that moves a great many simply redraws.
export let glide = false;
export function cardRects() {
  const m = new Map();
  for (const el of $('results').children) {
    if (!el.dataset?.key) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > -100 && r.top < innerHeight + 100) m.set(el.dataset.key, { r, el });
  }
  return m;
}
export function glideCards(before) {
  const moves = [], now = new Set();
  for (const el of $('results').children) {
    const k = el.dataset?.key;
    if (!k) continue;
    now.add(k);
    const r = el.getBoundingClientRect();
    if (r.bottom < -100 || r.top > innerHeight + 100) continue;
    const was = before.get(k);
    if (was) { const dx = was.r.left - r.left, dy = was.r.top - r.top; if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moves.push([el, dx, dy]); }
    else if (r.bottom > 0 && r.top < innerHeight) moves.push([el, null]);
  }
  const gone = [...before].filter(([k]) => !now.has(k));
  if (moves.length + gone.length > 48) return;
  for (const [el, dx, dy] of moves) el.animate(dx === null
    ? [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }]
    : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
  { duration: dx === null ? 240 : SNAP_MS + 40, delay: dx === null ? 80 : 0, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
  for (const [, { r, el }] of gone) {
    const ghost = el.cloneNode(true);
    ghost.removeAttribute('data-key');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', pointerEvents: 'none', zIndex: '2' });
    document.body.append(ghost);
    const end = () => ghost.remove();
    ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(end, end);
  }
}

// The highlight behind the type buttons (All, Anime, Manga, TV, Movies) glides from the type it was on.
export let kindAt = null;
export function placeKindPill() {
  const nav = $('kinds'), b = nav.querySelector('[aria-pressed=true]');
  if (!b || !b.offsetParent) { kindAt = null; return; }
  const to = { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
  const at = r => ({ transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.w}px`, height: `${r.h}px` });
  const pill = h('span', { className: 'kind-pill', 'aria-hidden': 'true' });
  Object.assign(pill.style, at(to));
  nav.prepend(pill);
  const moved = kindAt && (Math.abs(kindAt.x - to.x) > 0.5 || Math.abs(kindAt.y - to.y) > 0.5 || Math.abs(kindAt.w - to.w) > 0.5);
  if (moved && !reduced() && Math.abs(kindAt.y - to.y) < 4) pill.animate([at(kindAt), at(to)], { duration: SNAP_MS, easing: 'cubic-bezier(.2,.8,.2,1)' });
  kindAt = to;
}
addEventListener('resize', () => { kindAt = null; requestAnimationFrame(placeKindPill); });

export let renderLater = false;
export function render() {
  // While a finger is paging between lists nothing is rebuilt under it; the change shows when it lets go.
  if (swipe?.axis === 'x' && !swipe.card || pending) { renderLater = true; return; }
  renderLater = false;
  const gliding = glide;
  glide = false;
  const all = Object.values(state.entries);
  const inKind = all.filter(e => !filter.kind || e.kind === filter.kind);
  $('kinds').replaceChildren(...[['', 'All'], ...Object.entries(PLURAL)].map(([k, label]) =>
    h('button', { 'aria-pressed': String(filter.kind === k), onclick: () => slide(() => { filter.kind = k; shown = 60; render(); }) }, label)));
  placeKindPill();

  const listButton = (label, count, on, patch) => h('button', {
    'aria-pressed': String(on), role: 'tab', 'aria-selected': String(on), 'data-patch': JSON.stringify(patch), onclick: ev => {
      // A tapped list slides in from the side it sits on, like a swipe.
      // Tapping the list already open goes back to its top.
      if (on) { scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); return; }
      const all = tabs(), from = all.findIndex(b => b.getAttribute('aria-pressed') === 'true'), at = all.indexOf(ev?.currentTarget);
      if (at >= 0 && from >= 0 && at !== from) slideWay = at > from ? -1 : 1;
      // On a phone a tapped list pages across exactly as a swipe does: the whole page, the next list coming in beside it.
      if (phone.matches && !reduced() && !pending && !swipe && slideWay && ev?.currentTarget) {
        const way = slideWay, tab = ev.currentTarget;
        slideWay = 0;
        $('peek')?.remove();
        peek(tab, way);
        movePages(0, false);
        void $('results').offsetWidth;
        pageTo(tab, way);
        return;
      }
      centerList = true;
      slide(() => { Object.assign(filter, { status: '', list: '', favourite: false, upnext: false, friends: false, home: false }, patch); shown = 60; render(); });
    }
  }, h('span', {}, label), h('small', {}, count));
  // A list that is hidden, or was deleted since the last visit, is not left open: Watching takes its place.
  const shows = key => state.showLists.includes(key);
  // The home page is for a computer; on a phone, Watching opens in its place.
  if (filter.home && matchMedia('(max-width:700px)').matches) Object.assign(filter, { home: false, status: 'CURRENT' });
  const allOpen = !filter.status && !filter.list && !filter.favourite && !filter.upnext && !filter.friends && !filter.home;
  if (filter.list && !(state.customLists.includes(filter.list) && shows(`list:${filter.list}`)) || filter.upnext && !shows('upnext')
    || filter.favourite && !shows('favourites') || filter.friends && !shows('friends') || allOpen && !shows('all'))
    Object.assign(filter, { status: 'CURRENT', list: '', favourite: false, upnext: false, friends: false, home: false });
  // Empty statuses are left out, unless one is the list being shown.
  // Every list in the row always shows, empty or not, so the row never shifts while you swipe along it.
  const counted = (label, items, on, patch) => [listButton(label, items.length, on, patch)];
  // Rebuilding the row would scroll it back to the start for a moment, so its scroll is put back at once.
  const rowScroll = $('lists').scrollLeft;
  $('lists').replaceChildren(...[
    Object.assign(listButton('Home', '', filter.home, { home: true }), { className: 'home-tab' }),
    // Friends sits just before Watching, so a swipe right from Watching reaches it.
    shows('friends') && listButton('Friends', '', filter.friends, { friends: true }),
    ...STATUSES.flatMap(s => counted(statusLabel(s, filter.kind), inKind.filter(e => e.status === s && !e.hidden), filter.status === s, { status: s })),
    shows('upnext') && counted('Up next', inKind.filter(e => isUpNext(e)), filter.upnext, { upnext: true }),
    shows('favourites') && counted('Favourites', inKind.filter(e => e.favourite), filter.favourite, { favourite: true }),
    ...state.customLists.filter(name => shows(`list:${name}`)).map(name => listButton(name, inKind.filter(e => e.customLists.includes(name)).length, filter.list === name, { list: name })),
    shows('all') && listButton('All', inKind.length, allOpen, {})].flat().filter(Boolean));
  // The highlight slides from where it was to the list now open, and the row scrolls to keep it in view.
  $('lists').scrollLeft = rowScroll;
  $('lists').classList.remove('settling');
  const active = $('lists').querySelector('[aria-pressed=true]');
  const to = rectOf(active);
  if (to) {
    const moved = pillAt && (Math.abs(pillAt.x - to.x) > 0.5 || Math.abs(pillAt.y - to.y) > 0.5 || Math.abs(pillAt.w - to.w) > 0.5);
    if (moved) { placePill(pillAt, false); void $('lists').offsetWidth; }
    placePill(to, !!moved);
    pillAt = to;
    scrollRow(scrollFor(active), !!moved && centerList);
  }
  centerList = false;
  fadeLists();
  fitAside();

  // Genres, year and country live in the filter window; the button shows how many are on.
  const count = filter.genres.length + !!filter.year + !!filter.country;
  $('filterCount').hidden = !count;
  $('filterCount').textContent = count;
  $('filters').setAttribute('aria-pressed', String(!!count));

  // A list switched to brings back the sort it had last time.
  if (listKey() !== sortedList) { sortedList = listKey(); Object.assign(filter, sortFor(sortedList)); }
  visible = select(state.entries, filter, state.scoreFormat);
  $('count').textContent = `${visible.length} title${visible.length === 1 ? '' : 's'}`;
  const focused = document.activeElement?.closest('.card');
  const wasStep = document.activeElement?.classList.contains('step');
  // A tapped button keeps focus, and removing it with the old titles makes Chrome on a phone throw the page back to the
  // top. It lets go first; the same button on the new title takes focus back below.
  if ($('results').contains(document.activeElement)) document.activeElement.blur();
  if (filter.home) {
    $('count').textContent = 'Home';
    $('results').className = 'home';
    $('results').replaceChildren(...homeView());
    $('more').hidden = $('none').hidden = true;
    $('empty').hidden = all.length > 0;
    if (signedIn() && !feed.loading && (feed.kind !== filter.kind || !feed.error && (!feed.items.length && feed.more || Date.now() - feed.at > 2 * 60e3))) loadFeed(true);
  } else if (filter.friends) {
    // The Friends list shows the AniList feed of the people you follow instead of titles.
    $('count').textContent = 'Friends';
    $('results').className = 'feed';
    $('results').replaceChildren(...feedView());
    $('more').hidden = $('none').hidden = $('empty').hidden = true;
    if (signedIn() && !feed.loading && (feed.kind !== filter.kind || !feed.error && (!feed.items.length && feed.more || Date.now() - feed.at > 2 * 60e3))) loadFeed(true);
  } else {
  $('results').className = state.view === 'compact' ? 'grid compact' : state.view;
  const flip = gliding && !reduced() && !document.documentElement.dataset.slide ? cardRects() : null;
  $('results').replaceChildren(...visible.slice(0, shown).map(cardFor));
  if (flip) glideCards(flip);
  // The first screens of posters load at once rather than waiting to be scrolled to.
  for (const img of [...$('results').querySelectorAll('.card img')].slice(0, 12)) img.loading = 'eager';
  if (focused) $('results').querySelector(`[data-key="${CSS.escape(focused.dataset.key)}"] ${wasStep ? '.step' : '.open'}`)?.focus({ preventScroll: true });
  $('more').hidden = visible.length <= shown;
  $('empty').hidden = all.length > 0;
  $('none').hidden = !all.length || visible.length > 0;
  }
  // In Paused or Dropped, a note when some of those titles stay on this device because their Trakt list is off.
  const here = filter.status && !filter.home && !filter.friends ? visible.filter(e => staysHere(e)).length : 0;
  const which = filter.status === 'PAUSED' ? 'paused' : filter.status === 'DROPPED' ? 'dropped' : null;
  $('localNote').hidden = !here || !which;
  if (here && which) {
    $('localNote').className = `local-note ${which}`;
    $('localNote').textContent = `${here === visible.length ? (here === 1 ? 'This title stays' : 'These titles stay') : `${here} of these stay`} on this device: ${which === 'paused' ? 'Trakt has no Paused' : 'Trakt drops only whole shows'}. Turn on Sync ${statusLabel(filter.status, filter.kind)} in Settings → Trakt to see ${here === 1 ? 'it' : 'them'} on your other devices.`;
  }
  const plain = !filter.query.trim() && !filter.genres.length && !filter.year && !filter.country;
  $('none').textContent = !plain ? 'Nothing here matches. Try another search or filter.'
    : filter.status === 'CURRENT' ? `Nothing you're ${filter.kind === 'manga' ? 'reading' : 'watching'} right now. Swipe over to Planning to start something, or add a title.`
    : filter.status ? `Nothing in ${statusLabel(filter.status, filter.kind)} yet.`
    : 'No stars here yet. Try another list.';
  const query = filter.query.trim();
  $('online').hidden = !query || filter.friends;
  // Sorting and views do not apply to the feed. On Friends, the search line shows the feed's status and Refresh instead.
  $('tools').hidden = filter.friends || filter.home;
  $('query').hidden = $('filters').hidden = filter.friends;
  feedBar();
  $('online').textContent = `Search everywhere for “${query}”`;
  // The view button shows the view it switches to next: grid, then a smaller grid, then a list.
  const nextView = VIEWS[(VIEWS.indexOf(state.view) + 1) % VIEWS.length];
  $('view').innerHTML = VIEW_ICONS[nextView];
  $('view').append(h('span', { className: 'tool-label' }, VIEW_NAMES[nextView]));
  $('view').title = `Switch to ${VIEW_NAMES[nextView].toLowerCase()}`;
  $('view').setAttribute('aria-label', $('view').title);
  // Once an AniList account is known, the button syncs it; importing again is in Settings.
  const aniOn = state.username || signedIn();
  $('import').replaceChildren(...aniOn || traktOn() ? ['Sync', h('span', { className: 'long' }, aniOn && traktOn() ? '' : aniOn ? ' AniList' : ' Trakt')] : ['Import', h('span', { className: 'long' }, ' AniList')]);
  $('import').title = aniOn || traktOn() ? `Sync with ${[aniOn && `${state.username} on AniList`, traktOn() && 'Trakt'].filter(Boolean).join(' and ')}${Math.max(state.lastSync, state.traktLastSync) ? ` (last synced ${ago(Math.max(state.lastSync, state.traktLastSync))})` : ''}` : 'Import your AniList';
  $('sort').value = filter.sort;
  // Up next keeps its own order: what is out first, then what airs soonest.
  $('sort').disabled = $('reverse').disabled = filter.upnext;
  $('reverse').textContent = filter.reverse ? '↑' : '↓';
  $('reverse').setAttribute('aria-label', filter.reverse ? 'Order reversed. Show the usual order' : 'Reverse the order');
  $('reverse').setAttribute('aria-pressed', String(filter.reverse));
  try {
    const { kind, status, list, favourite, upnext, friends, home, sort, reverse } = filter;
    localStorage.setItem(VIEW, JSON.stringify({ kind, status, list, favourite, upnext, friends, home, sort, reverse, sorts }));
  } catch { /* the view is just not remembered */ }
  syncMark();
  trackView();
  warmLists();
}

// ---- Lists ready before you get there ----
// The first titles of the other lists are drawn ahead, with their posters loaded and decoded, the lists beside the
// open one first. A swipe or a tap then shows them filled in at once instead of blank for a moment.
export let warmTimer = 0;
export function warmLists() {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => (window.requestIdleCallback || (run => run()))(() => {
    const all = tabs(), at = all.findIndex(b => b.getAttribute('aria-pressed') === 'true');
    const order = [all[at + 1], all[at - 1], ...all.filter((_, i) => Math.abs(i - at) > 1)].filter(Boolean);
    order.forEach((tab, n) => {
      const patch = JSON.parse(tab.dataset.patch);
      if (patch.friends || patch.home) return;
      const f = { ...filter, status: '', list: '', favourite: false, upnext: false, friends: false, home: false, ...patch };
      Object.assign(f, sortFor(listKey(f)));
      for (const e of select(state.entries, f, state.scoreFormat).slice(0, n < 2 ? 24 : 8)) {
        const img = cardFor(e).querySelector('img');
        if (img && !img.dataset.warm) { img.dataset.warm = '1'; img.loading = 'eager'; img.decode?.().catch(() => {}); }
      }
    });
  }, { timeout: 1500 }), 300);
}

// ---- Sync you can see ----
// The Sync button, and on a phone the More button, turn while a sync runs and show how many changes wait to send.
export function syncWords() {
  const aniOn = state.username || signedIn(), waiting = Object.keys(state.outbox).length + Object.keys(state.traktOutbox).length;
  if (!aniOn && !traktOn()) return 'Not syncing. Import your AniList, or sign in to Trakt in Settings.';
  const last = Math.max(state.lastSync, state.traktLastSync);
  return [syncing || flushing || traktFlushing ? 'Syncing now.' : last ? `Last synced ${ago(last)}.` : 'Not synced yet.',
    waiting ? `${waiting} change${waiting === 1 ? '' : 's'} waiting to send${navigator.onLine === false ? ' when you are back online' : ''}.` : '',
    stuckChanges().length ? `AniList turned down ${stuckChanges().length}; see Settings.` : '',
    state.anilistLastError ? 'The last AniList sync failed; Settings says why.' : ''].filter(Boolean).join(' ');
}
export function syncMark() {
  const busy = syncing || flushing || traktFlushing;
  const waiting = Object.keys(state.outbox).length + Object.keys(state.traktOutbox).length;
  for (const b of [$('import'), $('menu')]) {
    b.classList.toggle('busy', busy);
    if (waiting) b.dataset.waiting = waiting > 99 ? '99+' : waiting; else delete b.dataset.waiting;
  }
  $('menu').setAttribute('aria-label', `More${busy ? ', syncing' : waiting ? `, ${waiting} change${waiting === 1 ? '' : 's'} waiting to send` : ''}`);
  if ($('syncLine')) $('syncLine').textContent = syncWords();
}
addEventListener('online', () => syncMark());
addEventListener('offline', () => syncMark());

// On a phone, Sync, Stats and Settings share one More button at the end of the bottom bar.
export function moreMenu() {
  const any = state.username || signedIn() || traktOn();
  sheet('Orrery',
    h('p', { id: 'syncLine', className: 'muted sync-line' }, syncWords()),
    h('div', { className: 'menu-list' },
      h('button', { className: 'primary', disabled: syncing, onclick: () => { if (!any) return importDialog(); closeDialog(); sync({ manual: true }); } }, any ? 'Sync now' : 'Import from AniList'),
      h('button', { onclick: statsDialog }, 'Stats'),
      h('button', { onclick: settings }, 'Settings')));
}

// ---- The back gesture ----
// Back closes an open window, or goes from a title back to the search results it came from. On the main screen it
// returns to the list Orrery opened on and clears the filter, and only then leaves Orrery.
export let startView = null, skipPop = 0, dialogBack = null;
export const viewOf = () => JSON.stringify([filter.kind, filter.status, filter.list, filter.favourite, filter.upnext, filter.friends, filter.home, !!filter.query.trim()]);
export function trackView() {
  if (!startView || history.state?.orrery === 'dialog' || $('dialog').open) return;
  const away = viewOf() !== startView.sig;
  if (away && history.state?.orrery !== 'away') history.pushState({ orrery: 'away' }, '');
  else if (!away && history.state?.orrery === 'away') { skipPop++; history.back(); }
}
addEventListener('popstate', e => {
  if (skipPop) { skipPop--; return; }
  if ($('ask').open) { closeAsk(); return; }
  if ($('dialog').open) {
    if (dialogBack && !$('dialog').classList.contains('closing')) { const back = dialogBack; history.pushState({ orrery: 'dialog' }, ''); back(); }
    else closeDialog();
    return;
  }
  if (!startView || e.state?.orrery === 'away') return;
  Object.assign(filter, startView.filter, { query: '' });
  $('query').value = '';
  shown = 60;
  slide(render);
});

export function showMore() {
  if (visible.length <= shown) return;
  $('results').append(...visible.slice(shown, shown + 60).map(cardFor));
  shown += 60;
  $('more').hidden = visible.length <= shown;
}

// Windows slide in and out. A window opened while another is closing takes its place at once.
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Where windows fill the screen (phones, and short screens held sideways).
export const SMALL = matchMedia('(max-width:700px), (max-height:500px)');
// A touch screen keeps windows in the middle; a mouse gets menus beside the pointer.
export const TOUCH = matchMedia('(pointer:coarse)');
export const EASE = 'cubic-bezier(.2,.8,.2,1)';
export let closeTimer;
export function closeDialog() {
  const d = $('dialog');
  if (!d.open || d.classList.contains('closing')) return;
  if (reduced()) return d.close();
  if (shrinkToCard(d)) return;
  d.classList.add('closing');
  const ms = d.classList.contains('popup') ? 120 : d.classList.contains('sheet') && SMALL.matches ? 200 : 170;
  closeTimer = setTimeout(() => { d.classList.remove('closing'); d.close(); }, ms);
}

// A small window that rises from the bottom of the phone, for a few quick choices.
export function sheet(title, ...body) {
  dialog(title, ...body);
  $('dialog').classList.add('sheet');
}

// Going back (the ‹ button or the back gesture) brings the earlier window in from the left instead of the right.
export let swapWay = 1;
export const backward = fn => () => { swapWay = -1; fn(); };
// The title tapped to open the editor: the editor grows out of it.
export let openFrom = null;
// Animations this script started on the window, which a new window ends at once.
const ours = d => d.getAnimations().filter(a => !(globalThis.CSSAnimation && a instanceof CSSAnimation) && !(globalThis.CSSTransition && a instanceof CSSTransition));

export function dialog(title, ...body) {
  const d = $('dialog');
  clearTimeout(closeTimer);
  const shown = d.open && !d.classList.contains('closing');
  const was = shown ? { rect: d.getBoundingClientRect(), title: d.querySelector(':scope > .head h2')?.textContent, sheet: d.classList.contains('sheet'), radius: parseFloat(getComputedStyle(d).borderTopLeftRadius) || 0 } : null;
  for (const a of ours(d)) a.cancel();
  d.classList.remove('closing', 'sheet', 'has-banner', 'popup', 'swapping', 'growing', 'shrinking');
  d.style.removeProperty('--at-x'); d.style.removeProperty('--at-y');
  searchRun++; // whatever replaces the search window must not be overwritten by a late answer
  d.replaceChildren(h('div', { className: 'head' }, h('h2', {}, title), h('button', { onclick: closeDialog, 'aria-label': 'Close' }, '✕')), ...body.flat().filter(Boolean));
  dialogBack = null;
  const way = swapWay, from = openFrom;
  swapWay = 1;
  openFrom = null;
  if (!d.open) {
    // A message left on the page would sit behind the window, dimmed, where it cannot be read or pressed.
    if (toastBox.parentNode === document.body) hideToast(true);
    d.showModal();
    // The back gesture closes the window rather than leaving Orrery.
    if (startView) history.pushState({ orrery: 'dialog' }, '');
    delete d.dataset.from;
    if (from?.isConnected && !reduced()) queueMicrotask(() => growIn(d, from));
  } else if (was) {
    // Decided once the new window is built: the hold menu and the editor share a title, but one is a sheet.
    queueMicrotask(() => {
      if (was.title === title && was.sheet === d.classList.contains('sheet')) return;
      delete d.dataset.from;
      if (!reduced()) swapIn(d, was, way);
    });
  }
  d.scrollTop = 0;
}

// One window giving way to the next. A bigger window (the hold menu becoming the editor, More becoming Settings)
// grows out of the smaller one's outline; a smaller one rises into place; one the same size slides in from the side
// it comes from, the right going forward and the left going back. The content fades in as it arrives.
export function swapIn(d, was, way) {
  if (!d.open) return;
  const now = d.getBoundingClientRect(), o = was.rect;
  const kids = [...d.children].filter(el => el !== toastBox);
  const fade = (from, ms = 240, delay = 60) => kids.forEach(el => el.animate([from, { opacity: 1, transform: 'none' }], { duration: ms, delay, easing: EASE, fill: 'backwards' }));
  if (now.height > o.height + 40 && now.width >= o.width - 2) {
    const r = parseFloat(getComputedStyle(d).borderTopLeftRadius) || 0;
    const start = `inset(${Math.max(0, o.top - now.top)}px ${Math.max(0, now.right - o.right)}px ${Math.max(0, now.bottom - o.bottom)}px ${Math.max(0, o.left - now.left)}px round ${was.radius}px)`;
    d.classList.add('swapping');
    const end = () => d.classList.remove('swapping');
    d.animate([{ clipPath: start }, { clipPath: `inset(0px 0px 0px 0px round ${r}px)` }], { duration: 320, easing: EASE }).finished.then(end, end);
    fade({ opacity: 0, transform: 'translateY(16px)' });
  } else if (now.height < o.height - 40) {
    d.animate([{ transform: d.classList.contains('sheet') && SMALL.matches ? 'translateY(100%)' : 'translateY(14px)', opacity: d.classList.contains('sheet') && SMALL.matches ? 1 : 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: EASE });
  } else {
    fade({ opacity: 0, transform: `translateX(${28 * way}px)` }, 240, 0);
  }
}

// The editor opened from a title grows out of that title: on a phone the window opens outward from the card's outline
// to the whole screen; on a computer it swells up from where the card sits. Closing it shrinks it back into the card
// while the card is still on the screen.
export function growIn(d, card) {
  if (!d.open || !card.isConnected) return;
  const r = card.getBoundingClientRect(), now = d.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) return;
  d.classList.add('growing');
  d.dataset.from = card.dataset.key || '';
  const end = () => d.classList.remove('growing');
  const kids = [...d.children].filter(el => el !== toastBox);
  if (SMALL.matches) {
    d.animate([{ clipPath: `inset(${r.top - now.top}px ${now.right - r.right}px ${now.bottom - r.bottom}px ${r.left - now.left}px round 14px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }],
      { duration: 340, easing: EASE }).finished.then(end, end);
  } else {
    const s = Math.min(1, Math.max(0.3, r.width / now.width));
    const dx = r.left + r.width / 2 - (now.left + now.width / 2), dy = r.top + r.height / 2 - (now.top + now.height / 2);
    d.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: EASE }).finished.then(end, end);
  }
  kids.forEach(el => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 90, easing: 'ease-out', fill: 'backwards' }));
}
export function shrinkToCard(d) {
  const key = d.dataset.from;
  if (!key || !SMALL.matches || d.classList.contains('sheet') || d.scrollTop > 40) return false;
  const card = $('results').querySelector(`.card[data-key="${CSS.escape(key)}"]`);
  const r = card?.getBoundingClientRect(), now = d.getBoundingClientRect();
  if (!r || r.bottom < 60 || r.top > innerHeight - 60) return false;
  delete d.dataset.from;
  d.classList.add('shrinking');
  for (const el of d.children) if (el !== toastBox) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
  const done = () => { d.classList.remove('shrinking'); if (d.open) d.close(); };
  d.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }, { opacity: 1, offset: 0.7 }, { clipPath: `inset(${r.top - now.top}px ${now.right - r.right}px ${now.bottom - r.bottom}px ${r.left - now.left}px round 14px)`, opacity: 0 }],
    { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished.then(done, done);
  closeTimer = setTimeout(done, 400);
  return true;
}

// On a computer, a menu from a right click or a button opens beside the mouse or the button, as a small menu rather
// than a window in the middle of the screen. It grows from the point it was opened at.
export function popupAt(d, at) {
  if (SMALL.matches || TOUCH.matches || !d.open) return;
  d.classList.add('popup');
  let x = at.x, y = at.y;
  if (at.el) { const r = at.el.getBoundingClientRect(); x = r.left; y = r.bottom + 6; at = { x: r.left + r.width / 2, y: r.bottom }; }
  const w = d.offsetWidth, hgt = d.offsetHeight;
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  if (y + hgt > innerHeight - 8) y = Math.max(8, (at.el ? y - 12 : at.y) - hgt);
  d.style.setProperty('--at-x', `${x}px`);
  d.style.setProperty('--at-y', `${y}px`);
  d.style.setProperty('--from-x', `${at.x - x}px`);
  d.style.setProperty('--from-y', `${at.y - y}px`);
}

// ---- Questions and pickers, in a second window ----
// Orrery's questions, and lists to pick a choice from, open in a window of their own over the one they were asked from,
// so Settings (say) stays where it was behind them, and Cancel just closes the question.
export const askBox = () => $('ask');
export let askTimer = 0;
export function openAsk(title, ...body) {
  const d = askBox();
  clearTimeout(askTimer);
  d.classList.remove('closing', 'popup', 'long-pick');
  d.classList.add('sheet');
  d.replaceChildren(h('div', { className: 'head' }, h('h2', {}, title), h('button', { type: 'button', onclick: () => closeAsk(), 'aria-label': 'Close' }, '✕')), ...body.flat().filter(Boolean));
  if (!d.open) {
    d.showModal();
    if (startView) history.pushState({ orrery: 'ask' }, '');
  }
  d.scrollTop = 0;
  return d;
}
export function closeAsk() {
  const d = askBox();
  if (!d.open || d.classList.contains('closing')) return;
  if (reduced()) return d.close();
  d.classList.add('closing');
  askTimer = setTimeout(() => { d.classList.remove('closing'); d.close(); }, d.classList.contains('popup') ? 120 : SMALL.matches ? 200 : 170);
}
export const quietFocus = el => el?.focus({ focusVisible: false });

// Orrery's own yes-or-no question, in place of the browser's pop-up. Answers true for yes, false for the second button
// and null when the window is closed some other way (✕, Escape or the back gesture). For a question that deletes or
// replaces something, the second button (Cancel) is the one a press of Enter would choose.
export function ask(title, text, yes, { danger = false, no = 'Cancel' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const d = askBox();
    const answer = value => { if (done) return; done = true; d.removeEventListener('close', onClose); resolve(value); closeAsk(); };
    const onClose = () => answer(null);
    const yesButton = h('button', { type: 'button', className: danger ? 'danger' : 'primary', onclick: () => answer(true) }, yes);
    const noButton = h('button', { type: 'button', onclick: () => answer(false) }, no);
    openAsk(title, text && h('p', { className: 'muted' }, text), h('div', { className: 'row wrap sheet-actions' }, yesButton, noButton));
    d.addEventListener('close', onClose);
    quietFocus(danger ? noButton : yesButton);
  });
}
// Asks for a line of text (a new name, say). Answers the text, '' for Cancel, or null when the window is closed.
export function askText(title, label, value, yes) {
  return new Promise(resolve => {
    let done = false;
    const d = askBox();
    const answer = v => { if (done) return; done = true; d.removeEventListener('close', onClose); resolve(v); closeAsk(); };
    const onClose = () => answer(null);
    const input = h('input', { value, 'aria-label': label, enterKeyHint: 'done', autocomplete: 'off' });
    openAsk(title, h('form', { className: 'ask-text', onsubmit: ev => { ev.preventDefault(); answer(input.value.trim()); } },
      h('label', { className: 'wide' }, h('span', {}, label), input),
      h('div', { className: 'row wrap sheet-actions' }, h('button', { className: 'primary' }, yes), h('button', { type: 'button', onclick: () => answer('') }, 'Cancel'))));
    d.addEventListener('close', onClose);
    input.focus();
    input.select();
    requestAnimationFrame(() => { if (document.activeElement !== input) { input.focus(); input.select(); } });
  });
}
// A list of choices to pick one from, in Orrery's look instead of the phone's own picker. On a computer it opens as a
// small menu beside the button it came from. Answers the value picked, or null when closed without picking.
export function pick(title, choices, current, anchor) {
  return new Promise(resolve => {
    let done = false;
    const d = askBox();
    const answer = v => { if (done) return; done = true; d.removeEventListener('close', onClose); resolve(v); closeAsk(); };
    const onClose = () => answer(null);
    const buttons = choices.map(([value, label]) => h('button', { type: 'button', 'aria-pressed': String(String(value) === String(current)), onclick: () => answer(String(value)) }, label));
    openAsk(title, h('div', { className: 'pick-list', role: 'group', 'aria-label': title }, buttons));
    d.classList.toggle('long-pick', choices.length > 8);
    d.addEventListener('close', onClose);
    if (anchor) popupAt(d, { el: anchor });
    const on = buttons.find(b => b.getAttribute('aria-pressed') === 'true');
    if (on) { on.scrollIntoView({ block: 'nearest' }); quietFocus(on); }
  });
}
// A native select shown Orrery's way: a few short choices as a row of buttons, more as a button that opens a list.
// The select itself stays (hidden) in its form, so reading and saving settings works as before.
export function enhanceSelect(sel, title) {
  if (!sel || sel.dataset.enhanced) return sel;
  sel.dataset.enhanced = '1';
  const opts = [...sel.options];
  const few = opts.length <= 4 && opts.every(o => o.textContent.length <= 18);
  const name = title || sel.getAttribute('aria-label') || sel.closest('label')?.querySelector('span')?.textContent || '';
  const set = v => { if (sel.value === v) return; sel.value = v; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); };
  let ui;
  const show = () => {
    if (few) ui.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.value === sel.value)));
    else ui.firstChild.textContent = sel.selectedOptions[0]?.textContent || '';
  };
  ui = few
    ? h('div', { className: 'choice', role: 'group', 'aria-label': name }, opts.map(o => h('button', { type: 'button', value: o.value, onclick: ev => { ev.preventDefault(); set(o.value); show(); } }, o.textContent)))
    : h('button', { type: 'button', className: 'picker', 'aria-label': name, onclick: async ev => {
      ev.preventDefault();
      const v = await pick(name, [...sel.options].map(o => [o.value, o.textContent]), sel.value, ev.currentTarget);
      if (v !== null) set(v);
      show();
    } }, h('span'));
  sel.hidden = true;
  sel.after(ui);
  sel.addEventListener('change', show);
  show();
  return sel;
}

export const field = (label, control, wide) => h('label', { className: wide ? 'wide' : '' }, h('span', {}, label), control);
export const number = (name, value, max, step = 1) => h('input', { name, type: 'number', inputMode: step === 1 ? 'numeric' : 'decimal', min: 0, max: max || '', step, value: value || 0 });
// − and + beside a count, since the phone's number keyboard has no arrows.
// The field comes first so that tapping its label focuses it rather than pressing −; CSS puts − back on the left.
// A dropdown steps to the option before or after; `by` sets a bigger step than the field's own.
export function bump(input, way, by) {
  if (input.tagName === 'SELECT') input.selectedIndex = Math.max(0, Math.min(input.options.length - 1, input.selectedIndex + way));
  else if (by) input.value = Math.max(0, Math.min(Number(input.max) || Infinity, Math.round(((Number(input.value) || 0) + way * by) * 10) / 10));
  else if (way > 0) input.stepUp(); else input.stepDown();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
export const stepper = (input, by, what = 'One') => h('div', { className: 'stepper' },
  input,
  h('button', { type: 'button', className: 'less', 'aria-label': `${what} less`, onclick: () => bump(input, -1, by) }, '−'),
  h('button', { type: 'button', 'aria-label': `${what} more`, onclick: () => bump(input, 1, by) }, '+'));
export const check = (name, label, on) => h('label', { className: 'check' }, h('input', { name, type: 'checkbox', checked: on }), label);
// The phone's date picker cannot hold AniList's partial dates (a year, or a year and month), so those stay as text.
// A date with a clear button beside it. The field comes first, so tapping the label opens the field.
// A date cleared this way is marked, so it stays empty when saving and is not filled in again by itself.
export function dateInput(name, value, label) {
  const input = h('input', /^(\d{4}-\d{2}-\d{2})?$/.test(value)
    ? { name, type: 'date', value }
    : { name, value, placeholder: 'YYYY-MM-DD', pattern: '\\d{4}(-\\d{2}(-\\d{2})?)?' });
  const clear = h('button', { type: 'button', className: 'clear-date', 'aria-label': `Clear ${label}`, hidden: !value, onclick: () => {
    input.value = '';
    input.dataset.cleared = '1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } }, '×');
  const box = h('div', { className: value ? 'date-field' : 'date-field empty' }, input, h('span', { className: 'unset', 'aria-hidden': 'true' }, 'Not set'), clear);
  input.addEventListener('input', () => { clear.hidden = !input.value; box.classList.toggle('empty', !input.value); if (input.value) delete input.dataset.cleared; });
  return box;
}

export function scoreInput(name, score) {
  const f = state.scoreFormat;
  if (f === 'POINT_5' || f === 'POINT_3')
    return h('select', { name }, options([[0, 'No score'], ...Array.from({ length: FORMATS[f].max }, (_, i) => [i + 1, showScore(i + 1, f)])], score));
  return number(name, score, FORMATS[f].max, FORMATS[f].step);
}

// The format adds nothing when it only repeats the kind (a manga that is a MANGA, a movie that is a MOVIE).
export const formatText = e => !e.format || e.format.toLowerCase() === e.kind ? '' : e.format === 'SERIES' ? 'Whole series'
  : e.format === 'SEASON' ? 'Season' : e.format.replace(/_/g, ' ');

// The editor's statuses from left to right, from given up on to finished and beyond.
export const SLIDER_ORDER = ['DROPPED', 'PAUSED', 'PLANNING', 'CURRENT', 'COMPLETED', 'REPEATING'];
export const TONE = { DROPPED: 'dropped', PAUSED: 'paused', PLANNING: 'planning', CURRENT: 'current', COMPLETED: 'completed', REPEATING: 'repeating' };

// Status as a slider: tap a stop or drag the dot along, and it settles on the nearest stop when let go.
// The choice lands in a hidden field, so auto-fill reacts to it as to any other change. A dropdown can be picked in Settings.
// A line under the status when the one picked stays on this device, kept up to date as you pick another.
export function stayNote(e, input) {
  const note = h('p', { className: 'local-note', hidden: true });
  const show = () => {
    const which = staysHere({ ...e, status: input.value });
    note.hidden = !which;
    if (which) { note.className = `local-note ${which}`; note.textContent = STAYS_WORDS[which]; }
  };
  input.addEventListener('input', show);
  input.addEventListener('change', show);
  show();
  return note;
}

export function statusPicker(e) {
  if (state.statusPicker === 'menu') {
    const select = h('select', { name: 'status' }, options(SLIDER_ORDER.map(st => [st, statusLabel(st, e.kind)]), e.status));
    return h('div', { className: 'wide status-field' }, field('Status', select, true), stayNote(e, select));
  }
  const input = h('input', { type: 'hidden', name: 'status', value: e.status });
  const last = SLIDER_ORDER.length - 1;
  // Rewatching and Rereading shorten on narrow phones, where six full names do not fit side by side.
  const short = { REPEATING: e.kind === 'manga' ? 'Reread' : 'Rewatch' };
  const ticks = SLIDER_ORDER.map((st, i) => h('span', { className: 'tick', 'data-stop': i },
    short[st] && h('span', { className: 'short', 'aria-hidden': 'true' }, short[st]), h('span', { className: 'full' }, statusLabel(st, e.kind))));
  const slider = h('div', { className: 'status-slider', role: 'slider', tabIndex: 0, 'aria-label': 'Status', 'aria-valuemin': 0, 'aria-valuemax': last },
    h('div', { className: 'track' }, SLIDER_ORDER.map((_, i) => h('em', { style: `--i:${i}` })), h('i', { className: 'thumb' })),
    h('div', { className: 'ticks' }, ticks));
  const at = () => Math.max(0, SLIDER_ORDER.indexOf(input.value));
  const light = i => ticks.forEach((t, j) => t.classList.toggle('on', i === j));
  slider.show = (i = at()) => {
    slider.style.setProperty('--pos', i / last);
    slider.style.setProperty('--tone', `var(--${TONE[SLIDER_ORDER[i]]})`);
    slider.setAttribute('aria-valuenow', i);
    slider.setAttribute('aria-valuetext', statusLabel(SLIDER_ORDER[i], e.kind));
    light(i);
  };
  const choose = i => {
    slider.show(i);
    if (SLIDER_ORDER[i] === input.value) return;
    input.value = SLIDER_ORDER[i];
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // Where a finger is along the track, from 0 at the first stop to 1 at the last.
  const along = x => { const r = slider.querySelector('.track').getBoundingClientRect(), pad = r.width / 12; return Math.max(0, Math.min(1, (x - r.left - pad) / (r.width - pad * 2))); };
  let drag = null;
  slider.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return;
    const tick = ev.target.closest('.tick');
    drag = { id: ev.pointerId, near: tick ? Number(tick.dataset.stop) : Math.round(along(ev.clientX) * last), moved: false, x: ev.clientX };
    slider.setPointerCapture(ev.pointerId);
    slider.classList.add('pressed');
    slider.show(drag.near);
  });
  slider.addEventListener('pointermove', ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(ev.clientX - drag.x) < 6) return;
    drag.moved = true;
    slider.classList.add('dragging');
    const p = along(ev.clientX), near = Math.round(p * last);
    slider.style.setProperty('--pos', p);
    if (near !== drag.near) { drag.near = near; light(near); navigator.vibrate?.(6); }
  });
  const end = ev => {
    if (!drag || ev.pointerId !== drag.id) return;
    const { near } = drag;
    drag = null;
    slider.classList.remove('dragging', 'pressed');
    if (ev.type === 'pointercancel') return slider.show();
    choose(near);
  };
  slider.addEventListener('pointerup', end);
  slider.addEventListener('pointercancel', end);
  slider.addEventListener('keydown', ev => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key];
    const to = ev.key === 'Home' ? 0 : ev.key === 'End' ? last : step === undefined ? null : Math.max(0, Math.min(last, at() + step));
    if (to === null) return;
    ev.preventDefault();
    choose(to);
  });
  slider.show();
  return h('div', { className: 'wide status-field' }, input, slider, stayNote(e, input));
}

// What the title is, set out in short labelled lines for the top of the editor.
export const RELEASE = { FINISHED: 'Finished', RELEASING: 'Airing', NOT_YET_RELEASED: 'Not out yet', CANCELLED: 'Cancelled', HIATUS: 'On hiatus',
  'Returning Series': 'Returning', Ended: 'Ended', Canceled: 'Cancelled', 'In Production': 'In production', Planned: 'Planned', Pilot: 'Pilot',
  'Post Production': 'Coming soon', Rumored: 'Rumoured' };
export const runtime = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
export function facts(e) {
  const manga = e.kind === 'manga';
  const length = e.kind === 'movie' ? e.duration && runtime(e.duration)
    : manga ? [e.total && `${e.total} chapters`, e.volumes && `${e.volumes} volumes`].filter(Boolean).join(', ')
    : e.total && (e.duration ? `${e.total} × ${e.duration} min` : `${e.total}`);
  const when = e.airSeason ? `${e.airSeason[0]}${e.airSeason.slice(1).toLowerCase()} ${e.year || ''}`.trim() : e.year;
  const release = manga && e.release === 'RELEASING' ? 'Publishing' : RELEASE[e.release];
  const at = nextAt(e);
  const next = at && e.next && `${e.seasons && e.next.season ? `S${e.next.season} E${e.next.seasonEpisode}` : `Ep ${e.next.episode}`}, ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  return [
    ['Type', e.kind === 'tv' ? `TV ${e.format === 'SEASON' ? 'season' : 'series'}` : [KINDS[e.kind], formatText(e)].filter(Boolean).join(', ')],
    [e.kind === 'movie' ? 'Runtime' : manga ? 'Length' : 'Episodes', length],
    e.seasons?.length > 1 && ['Seasons', e.seasons.length],
    [e.airSeason ? 'Season' : 'Year', when],
    e.kind !== 'movie' && ['Status', release],
    ['Next', next],
    ['Average', e.average && `${e.average}%`],
    ['Genres', e.genres.join(', ')],
    [e.kind === 'tv' ? 'Network' : 'Studio', e.studios.join(', '), 'span']
  ].filter(row => row && row[1]);
}

// The full description, cut to a few lines with More to open the rest when it is longer than that.
export function description(text) {
  if (!text) return null;
  // Empty lines stay where the description has them, each as tall as a line of text. Older saved descriptions
  // counted AniList's line break twice, which showed as two empty lines; one is kept.
  const p = h('p', { className: 'description clamped' }, text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
  const more = h('button', { type: 'button', className: 'more-text', hidden: true, 'aria-expanded': 'false', onclick: () => {
    const open = p.classList.toggle('clamped') === false;
    more.textContent = open ? 'Less ▴' : 'More ▾';
    more.setAttribute('aria-expanded', String(open));
  } }, 'More ▾');
  // A description short enough to show whole gets no fade and no More.
  requestAnimationFrame(() => { const fits = p.scrollHeight <= p.clientHeight + 1; more.hidden = fits; if (fits) p.classList.remove('clamped'); });
  return h('div', { className: 'blurb' }, p, more);
}

// A box to tick, drawn as a chip that lights up when on.
export const toggle = (name, label, on, value) => h('label', { className: name === 'favourite' ? 'toggle fav' : 'toggle' }, h('input', { name, type: 'checkbox', checked: on, ...value && { value } }), label);

// Fills in what follows from a change while the form is open, the way saving would: Completed brings
// the count to the end and today's finish date, a first episode starts it today, reaching the last episode
// completes it. Each field filled in this way glows for a moment, so the change is seen.
export function autoFill(form, e) {
  const get = name => form.elements[name];
  const read = () => ({ kind: e.kind, total: e.total, status: get('status').value, progress: Number(get('progress').value) || 0,
    repeat: Number(get('repeat').value) || 0, startedAt: get('startedAt').value, completedAt: get('completedAt').value });
  let prev = read();
  const sync = () => {
    form.querySelector('.status-slider')?.show();
    form.querySelectorAll('[data-status]').forEach(b => {
      const on = b.dataset.status === get('status').value;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-checked', String(on));
    });
  };
  form.addEventListener('input', event => {
    if (!['status', 'progress', 'repeat'].includes(event.target.name)) { prev = read(); return; }
    // Picking a status again is a fresh choice, so dates cleared earlier may be filled in again.
    if (event.target.name === 'status') for (const f of ['startedAt', 'completedAt']) delete get(f).dataset.cleared;
    const now = read(), next = applyRules(prev, now);
    for (const name of ['status', 'progress', 'repeat', 'startedAt', 'completedAt']) {
      if (String(next[name]) === String(now[name])) continue;
      const el = get(name);
      if (el.dataset.cleared) continue;
      el.value = next[name];
      if (el.closest('.date-field')) { el.closest('.date-field').classList.toggle('empty', !el.value); el.parentNode.querySelector('.clear-date').hidden = !el.value; }
      if (name === 'progress') el.dispatchEvent(new Event('input'));
      const shown = name === 'status' ? form.querySelector('.status-slider') || el : el.closest('label') || el;
      shown.classList.remove('filled');
      void shown.offsetWidth;
      shown.classList.add('filled');
    }
    prev = read();
    sync();
  });
}

// The notes box grows with what is written in it. Chrome does that by itself (field-sizing); Safari, on iPhone too,
// does not, and a phone has no handle to drag the box taller, so there it is sized as you type.
export const growsByItself = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
export function growNotes(box) {
  if (growsByItself || !box) return;
  const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };
  box.addEventListener('input', fit);
  requestAnimationFrame(fit);
}

// Edits a title, or one about to be added (a draft) that is saved only with "Add to my list".
export function editor(key, back, draft) {
  const e = draft || state.entries[key];
  const score = convertScore(e.score, e.scoreFormat, state.scoreFormat);
  const advanced = [...new Set([...state.advancedScoring, ...Object.keys(e.advancedScores).filter(n => e.advancedScores[n])])];
  const progressInput = number('progress', e.progress, e.total);
  // For a whole series, a season and an episode can be picked instead of counting episodes.
  const sePick = e.kind === 'tv' && e.seasons?.length ? (() => {
    const at = () => seasonEpisode(e.seasons, Number(progressInput.value) || 0) || { season: e.seasons[0].number, episode: 0 };
    const season = h('select', { 'aria-label': 'Season' }, options(e.seasons.map(x => [x.number, `Season ${x.number}`]), at().season));
    const episode = h('input', { type: 'number', inputMode: 'numeric', min: 0, value: at().episode, 'aria-label': 'Episode in that season' });
    const fromParts = () => {
      progressInput.value = Math.min(e.total || Infinity, absoluteEpisode(e.seasons, Number(season.value), Number(episode.value) || 0));
      progressInput.dispatchEvent(new Event('input', { bubbles: true }));
    };
    season.onchange = episode.oninput = fromParts;
    progressInput.addEventListener('input', () => { const p = at(); season.value = p.season; episode.value = p.episode; });
    return field('Last episode seen', h('div', { className: 'se' }, season, episode), true);
  })() : null;
  // Favourite is a heart beside ✕: an outline when off, filled when on. On a title already in your list it takes effect at once.
  const favInput = h('input', { type: 'checkbox', name: 'favourite', checked: e.favourite, hidden: true });
  const heart = h('button', { type: 'button', className: 'heart', onclick: () => {
    favInput.checked = !favInput.checked;
    showHeart();
    if (!draft && state.entries[key]) { change(key, { favourite: favInput.checked }); toast(favInput.checked ? `${e.title} is a favourite` : `${e.title} is no longer a favourite`); }
  } });
  const showHeart = () => {
    heart.innerHTML = HEART[favInput.checked ? 'on' : 'off'];
    heart.setAttribute('aria-pressed', String(favInput.checked));
    heart.setAttribute('aria-label', favInput.checked ? 'Favourite. Remove from favourites' : 'Add to favourites');
    heart.title = favInput.checked ? 'Favourite' : 'Add to favourites';
  };
  showHeart();
  const form = h('form', { className: 'fields', onsubmit: event => {
    event.preventDefault();
    const data = new FormData(form);
    const num = n => Number(data.get(n)) || 0;
    const patch = {
      status: data.get('status'), progress: num('progress'), repeat: num('repeat'),
      notes: data.get('notes'), startedAt: data.get('startedAt'), completedAt: data.get('completedAt'),
      private: data.has('private'), hidden: data.has('hidden'), favourite: data.has('favourite'),
      customLists: data.getAll('list')
    };
    if (e.kind === 'manga') patch.progressVolumes = num('progressVolumes');
    // Only rewrite ratings that were changed, so an untouched one keeps its original precision.
    if (num('score') !== score) Object.assign(patch, { score: num('score'), scoreFormat: state.scoreFormat });
    if (advanced.length) patch.advancedScores = { ...e.advancedScores, ...Object.fromEntries(advanced.map((n, i) => [n, num(`adv${i}`)])) };
    // The form already shows what auto-fill would add, so a date left empty there stays empty.
    const cleared = ['startedAt', 'completedAt'].filter(f => !form.elements[f].value);
    if (draft) add(draft, patch, cleared); else change(key, patch, cleared);
    if (back) back(); else closeDialog();
    if (draft) toast(`Added ${e.title}`, [['Undo', () => remove(e.key, { ask: false })]]);
  } },
    statusPicker(e),
    // The counts in one group (score, episodes, rewatches) and the dates with Private in another: side by side
    // on a phone, each on one line on a computer.
    h('div', { className: 'ed-nums' },
      field(`Score (${FORMATS[state.scoreFormat].label})`, stepper(scoreInput('score', score), { POINT_100: 5, POINT_10_DECIMAL: 0.5 }[state.scoreFormat], 'Score')),
      e.kind === 'movie'
        ? field('Watched', h('select', { name: 'progress' }, options([[0, 'Not yet'], [1, 'Yes']], e.progress ? 1 : 0)))
        : field(`${e.kind === 'manga' ? 'Chapters' : 'Episodes'}${e.total ? ` (of ${e.total})` : ''}`, stepper(progressInput)),
      e.kind === 'manga' && field(`Volumes${e.volumes ? ` (of ${e.volumes})` : ''}`, stepper(number('progressVolumes', e.progressVolumes, e.volumes))),
      field(e.kind === 'manga' ? 'Rereads' : 'Rewatches', stepper(number('repeat', e.repeat)))),
    h('div', { className: 'ed-side' },
      field('Start date', dateInput('startedAt', e.startedAt, 'start date')),
      field('Finish date', dateInput('completedAt', e.completedAt, 'finish date')),
      h('div', { className: 'toggles' },
        favInput, toggle('private', 'Private', e.private),
        // Hide from lists is no longer a button here; whatever AniList has for it is kept as it is.
        h('input', { type: 'checkbox', name: 'hidden', checked: e.hidden, hidden: true }),
        // Your own lists can be left out of the editor in Settings; a title keeps the lists it is in either way.
        state.hideListsInEditor ? e.customLists.map(n => h('input', { type: 'hidden', name: 'list', value: n }))
          : state.customLists.map(n => toggle('list', n, e.customLists.includes(n), n)))),
    sePick,
    advanced.map((n, i) => field(n, number(`adv${i}`, e.advancedScores[n], FORMATS[e.scoreFormat].max, 'any'))),
    h('textarea', { name: 'notes', rows: 1, value: e.notes, placeholder: 'Notes', 'aria-label': 'Notes', className: 'wide notes' }),
    h('div', { className: 'wide row save-bar' },
      h('button', { type: 'submit', className: 'primary' }, draft ? 'Add to my list' : 'Save'),
      !draft && h('button', { type: 'button', className: 'danger', onclick: () => {
        if (back) back(); else closeDialog();
        remove(key);
      } }, 'Remove')));
  autoFill(form, e);
  growNotes(form.elements.notes);
  const other = e.titles.find(t => t !== e.title);
  // Where to watch and More like this arrive a moment after the editor opens, so it never waits for them.
  const watchRow = h('div', { className: 'span watch', hidden: true });
  const similar = h('section', { className: 'similar', hidden: true });
  dialog(draft ? `Add ${e.title}` : e.title,
    h('div', { className: 'about' },
      cover(e),
      h('div', { className: 'facts' },
        other && h('p', { className: 'alt muted' }, other),
        h('dl', {},
          facts(e).map(([k, v, span]) => h('div', { className: span || '' }, h('dt', {}, k), h('dd', {}, v))),
          watchRow,
          e.url && h('div', {}, h('dt', {}, 'Link'), h('dd', {}, h('a', { href: e.url, target: '_blank', rel: 'noopener' }, `${e.source === 'tmdb' ? 'TMDB' : 'AniList'} ↗`))))),
      description(e.description)),
    form, similar);
  const reopen = () => editor(key, back, draft);
  extrasFor(e).then(x => { if (x && watchRow.isConnected) showExtras(x, e, watchRow, similar, reopen); });
  const head = $('dialog').querySelector('.head');
  // The title's banner, faded in behind the header once it has loaded, so the editor never waits for it.
  if (e.banner) {
    const img = h('img', { className: 'banner', src: e.banner, alt: '', decoding: 'async', fetchPriority: 'low',
      onload: () => img.classList.add('loaded'), onerror: () => { img.remove(); $('dialog').classList.remove('has-banner'); } });
    $('dialog').classList.add('has-banner');
    $('dialog').prepend(img);
  }
  const goBack = back && backward(back);
  if (back) head.prepend(h('button', { className: 'back', onclick: goBack, 'aria-label': 'Back to results' }, '‹'));
  // Back from a title opened from search results goes to the results, like the ‹ button.
  dialogBack = goBack || null;
  head.querySelector('[aria-label=Close]').before(heart);
}

// ---- Where to watch and More like this ----
export const REGIONS = ['AR', 'AT', 'AU', 'BE', 'BR', 'CA', 'CH', 'CL', 'CO', 'CZ', 'DE', 'DK', 'ES', 'FI', 'FR', 'GB', 'HK', 'IE', 'IN', 'IT', 'JP', 'KR', 'MX', 'MY',
  'NL', 'NO', 'NZ', 'PH', 'PL', 'PT', 'SE', 'SG', 'TH', 'TW', 'US', 'ZA'];
export const regionName = code => { try { return new Intl.DisplayNames([navigator.language, 'en'], { type: 'region' }).of(code); } catch { return code; } };
// Fetched when an editor opens and kept for the visit, so opening the same title again costs nothing.
export const extras = new Map();
export async function extrasFor(e) {
  const id = e.source === 'tmdb' ? `${e.kind}:${e.id}:${watchRegion(state.watchRegion, navigator.language)}` : `anilist:${e.id}`;
  if (extras.has(id)) return extras.get(id);
  let got = null;
  try {
    if (e.source === 'anilist') {
      const x = await aniListExtras(e.id);
      const seen = new Set();
      got = { links: x.links.filter(l => !seen.has(l.site) && seen.add(l.site)), similar: x.similar.map(mediaFromAniList) };
    } else if (state.tmdbKey) {
      const d = await tmdbExtras(state.tmdbKey, e.kind, e.id);
      got = { watch: watchOptions(d['watch/providers'], watchRegion(state.watchRegion, navigator.language)),
        similar: (d.recommendations?.results || []).filter(r => r.poster_path).slice(0, 12).map(r => ({ tmdb: r, type: e.kind,
          title: r.title || r.name, cover: `https://image.tmdb.org/t/p/w185${r.poster_path}`, key: `tmdb:${e.kind}:${r.id}` })) };
    }
  } catch { return null; }
  if (got) extras.set(id, got);
  return got;
}
export function showExtras(x, e, watchRow, similar, reopen) {
  // Streaming links from AniList open the service; TMDB names the services, with its own page for every option.
  const links = x.links?.length ? x.links.map((l, i) => [i ? ', ' : '', h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.site)])
    : x.watch ? [(x.watch.stream.length ? x.watch.stream : x.watch.other).slice(0, 5).join(', '),
      x.watch.link ? [' · ', h('a', { href: x.watch.link, target: '_blank', rel: 'noopener' }, 'All options ↗')] : '',
      h('span', { className: 'muted via' }, ' (JustWatch)')] : null;
  if (links) {
    watchRow.replaceChildren(h('dt', {}, x.watch && !x.watch.stream.length ? 'Rent or buy' : 'Watch on'), h('dd', {}, links));
    watchRow.hidden = false;
  }
  if (!x.similar?.length) return;
  const open = async (m, button) => {
    if (m.tmdb) {
      // A TMDB recommendation needs its full details before it can be added.
      if (state.entries[m.key]) return editor(m.key, reopen);
      button.disabled = true;
      try {
        const d = await tmdbDetails(state.tmdbKey, m.type, m.tmdb.id);
        const media = mediaFromTmdb(m.type, d);
        editor(media.key, reopen, newEntry({ ...media, scoreFormat: state.scoreFormat }));
      } catch (error) { button.disabled = false; toast(error.message); }
      return;
    }
    if (state.entries[m.key]) editor(m.key, reopen);
    else editor(m.key, reopen, newEntry({ ...m, scoreFormat: state.scoreFormat }));
  };
  const row = h('div', { className: 'similar-row' }, x.similar.map(m => {
    const mine = state.entries[m.key];
    const b = h('button', { type: 'button', className: 'similar-item', 'aria-label': `${mine ? 'Open' : 'Add'} ${m.title}`, onclick: () => open(m, b) },
      m.cover ? h('img', { src: m.cover, alt: '', loading: 'lazy', decoding: 'async', width: 92, height: 138 }) : h('span', { className: 'nocover' }, m.title),
      mine && h('b', { className: 'mine' }, statusLabel(mine.status, mine.kind)),
      h('span', { className: 'similar-title' }, m.title));
    return b;
  }));
  // With a mouse, the wheel scrolls the row sideways, and arrows at its ends move it a few posters at a time.
  row.addEventListener('wheel', ev => {
    if (Math.abs(ev.deltaY) <= Math.abs(ev.deltaX) || ev.ctrlKey) return;
    const max = row.scrollWidth - row.clientWidth;
    if (ev.deltaY < 0 ? row.scrollLeft <= 0 : row.scrollLeft >= max - 1) return;
    ev.preventDefault();
    row.scrollLeft += ev.deltaY * (ev.deltaMode === 1 ? 32 : 1);
  }, { passive: false });
  const arrow = way => h('button', { type: 'button', className: `similar-arrow ${way < 0 ? 'left' : 'right'}`, 'aria-label': way < 0 ? 'Earlier titles' : 'More titles',
    onclick: () => row.scrollBy({ left: way * row.clientWidth * .8, behavior: reduced() ? 'auto' : 'smooth' }) },
    h('span', { 'aria-hidden': 'true' }, way < 0 ? '‹' : '›'));
  const left = arrow(-1), right = arrow(1);
  const ends = () => { left.hidden = row.scrollLeft <= 2; right.hidden = row.scrollLeft >= row.scrollWidth - row.clientWidth - 2; };
  row.addEventListener('scroll', ends, { passive: true });
  similar.replaceChildren(h('h3', {}, 'More like this'), h('div', { className: 'similar-wrap' }, row, left, right));
  similar.hidden = false;
  requestAnimationFrame(ends);
}

// ---- Search and add ----
export let searchKind = 'all', searchRun = 0, lastQuery = '';

export function addDialog(query = lastQuery) {
  let timer;
  const input = h('input', { type: 'search', enterKeyHint: 'search', placeholder: 'Movie, show, anime or manga…', value: query, autocomplete: 'off', 'aria-label': 'Title to search for' });
  const out = h('div', { className: 'found', 'aria-live': 'polite' });
  // With nothing typed, the window offers your last few searches.
  const recent = () => {
    if (input.value.trim() || !state.recentSearches?.length) return;
    out.replaceChildren(h('h3', {}, 'Recent searches'), h('div', { className: 'chips recent' },
      state.recentSearches.map(q => h('button', { type: 'button', onclick: () => { input.value = q; go(); } }, q)),
      h('button', { type: 'button', className: 'quiet', onclick: () => { state.recentSearches = []; persist(); out.replaceChildren(); } }, 'Clear')));
  };
  const go = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length > 1) { state.recentSearches = [q, ...(state.recentSearches || []).filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 6); persist(); }
    search(q, out).then(() => { if (!q) recent(); });
  };
  input.oninput = () => { clearTimeout(timer); if (input.value.trim().length !== 1) timer = setTimeout(go, 500); };
  // Where to search, as chips under the box rather than a menu on a line of its own.
  const kinds = h('div', { className: 'chips kinds', role: 'radiogroup', 'aria-label': 'Where to search' },
    [['all', 'Everything'], ['screen', 'Movies & TV'], ['ANIME', 'Anime'], ['MANGA', 'Manga']].map(([k, label]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(searchKind === k), 'aria-pressed': String(searchKind === k), onclick: () => {
        searchKind = k;
        kinds.querySelectorAll('button').forEach(b => { const on = b === kinds.querySelector(`[data-kind="${k}"]`); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); });
        go();
      }, 'data-kind': k }, label)));
  const form = h('form', { className: 'row search-form', onsubmit: event => { event.preventDefault(); input.blur(); go(); } },
    input, h('button', { className: 'primary' }, 'Search'));
  // Browsing a season's anime, for when there is nothing to search for yet.
  const browse = h('div', { className: 'browse' }, h('span', { className: 'muted' }, 'Browse anime: '),
    [-1, 0, 1].map(shift => h('button', { type: 'button', onclick: () => seasonDialog(shift) }, animeSeason(new Date(), shift).label)));
  dialog('Add a title', form, kinds, browse, out);
  recent();
  input.focus();
  if (query) go();
}

export async function search(query, out) {
  const run = ++searchRun;
  lastQuery = query;
  if (!query) return out.replaceChildren();
  const noKey = () => h('p', { className: 'muted' }, 'Movie and TV search needs a free TMDB key. Add it in ', h('button', { onclick: settings }, 'Settings'), '.');
  if (searchKind === 'screen' && !state.tmdbKey) return out.replaceChildren(noKey());

  const screen = async () => (await searchTmdb(state.tmdbKey, query)).map(tmdbResult);
  const anime = async () => {
    const both = await searchAniListBoth(query);
    return [['Anime', both.anime], ['Manga', both.manga]].flatMap(([label, list]) => list.length ? [h('h3', {}, label), ...list.map(aniResult)] : []);
  };
  const jobs = searchKind === 'all'
    ? [...state.tmdbKey ? [['Movies & TV', async () => (await screen()).slice(0, 8)]] : [], ['', anime]]
    : [['', searchKind === 'screen' ? screen : async () => (await searchAniList(query, searchKind)).map(aniResult)]];

  // Each source fills its own section as soon as it answers, so a slow one holds up nothing.
  const sections = jobs.map(() => h('section', {}, h('p', { className: 'muted' }, 'Scanning the sky…')));
  out.replaceChildren(...sections, ...searchKind === 'all' && !state.tmdbKey ? [noKey()] : []);
  let empty = 0;
  jobs.forEach(async ([label, job], i) => {
    let found;
    try {
      found = await job();
      if (label && found.length) found.unshift(h('h3', {}, label));
      if (!found.length && ++empty === jobs.length) found = [h('p', {}, 'Nothing found.')];
    } catch (error) {
      found = [h('p', { className: 'danger' }, error.message)];
    }
    if (run === searchRun) sections[i].replaceChildren(...found);
  });
}

export const result = (image, title, sub, action) => h('div', { className: 'result' },
  image ? h('img', { src: image, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }),
  h('div', {}, h('h4', {}, title), h('p', { className: 'muted' }, sub)), action);

export function addButton(media) {
  const back = () => addDialog();
  // A title already on your list shows which list it is in, and opens it.
  const mine = state.entries[media.key];
  if (mine) return h('button', { 'aria-label': `Edit ${media.title}, in ${statusLabel(mine.status, mine.kind)}`, onclick: () => editor(media.key, back) }, statusLabel(mine.status, mine.kind));
  // Nothing is added until the details are confirmed, so status, score and progress can be set first.
  return h('button', { className: 'primary', onclick: () => editor(media.key, back, newEntry({ ...media, scoreFormat: state.scoreFormat })) }, 'Add');
}

export function aniResult(m) {
  const media = mediaFromAniList(m);
  return result(media.cover, media.title, [KINDS[media.kind], formatText(media), media.year].filter(Boolean).join(' · '), addButton(media));
}

export function tmdbResult(r) {
  const date = r.release_date || r.first_air_date || '';
  const anime = r.original_language === 'ja' && r.genre_ids?.includes(16);
  const actions = h('div', { className: 'actions' });
  // A movie or whole series already on your list opens straight away, with no need to choose it again.
  const key = `tmdb:${r.media_type}:${r.id}`, mine = state.entries[key];
  if (mine) {
    actions.append(h('button', { 'aria-label': `Edit ${mine.title}, in ${statusLabel(mine.status, mine.kind)}`, onclick: () => editor(key, () => addDialog()) }, statusLabel(mine.status, mine.kind)));
    return result(r.poster_path && `https://image.tmdb.org/t/p/w154${r.poster_path}`, r.title || r.name,
      [r.media_type === 'tv' ? 'TV' : 'Movie', (r.release_date || r.first_air_date || '').slice(0, 4)].filter(Boolean).join(' · '), actions);
  }
  const pick = h('button', { className: 'primary', onclick: async () => {
    pick.disabled = true;
    try {
      const d = await tmdbDetails(state.tmdbKey, r.media_type, r.id);
      const seasons = r.media_type === 'tv' ? d.seasons.filter(s => s.season_number > 0 && s.episode_count) : [];
      if (seasons.length < 2) return actions.replaceChildren(addButton(mediaFromTmdb(r.media_type, d)));
      actions.replaceChildren(...[[null, 'Whole series'], ...seasons.map(s => [s.season_number, `Season ${s.season_number}`])].map(([n, label]) => {
        const media = mediaFromTmdb('tv', d, n);
        return h('div', { className: 'row' }, h('span', {}, label), addButton(media));
      }));
    } catch (error) {
      pick.disabled = false;
      toast(error.message);
    }
  } }, 'Choose');
  actions.append(pick);
  return result(r.poster_path && `https://image.tmdb.org/t/p/w154${r.poster_path}`, r.title || r.name,
    [r.media_type === 'tv' ? 'TV' : 'Movie', date.slice(0, 4), anime && 'Anime: search under Anime to keep it with your AniList titles'].filter(Boolean).join(' · '), actions);
}

// ---- A season's anime ----
// Most popular first. Plan adds a title to Planning in one tap; tapping the title opens it to set more first.
export const seasonPages = new Map();
export async function seasonDialog(shift = 0) {
  const { season, year, label } = animeSeason(new Date(), shift);
  const id = `${season}:${year}`;
  const out = h('div', { className: 'found season-list', 'aria-live': 'polite' }, h('p', { className: 'muted' }, 'Scanning the sky…'));
  const more = h('button', { type: 'button', hidden: true }, 'Show more');
  const tabs = h('div', { className: 'chips kinds', role: 'radiogroup', 'aria-label': 'Season' }, [-1, 0, 1].map(n => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(n === shift), 'aria-pressed': String(n === shift), onclick: () => n !== shift && seasonDialog(n)
  }, animeSeason(new Date(), n).label)));
  dialog(`${label} anime`, tabs, out, more);
  const head = $('dialog').querySelector('.head');
  head.prepend(h('button', { className: 'back', onclick: () => addDialog(''), 'aria-label': 'Back to Add a title' }, '‹'));
  const back = () => seasonDialog(shift);
  const row = m => {
    const media = mediaFromAniList(m);
    const sub = [formatText(media) || 'Anime', media.total && `${media.total} episodes`, media.studios[0],
      media.next?.at && `Ep ${media.next.episode} ${day(media.next.at)}`].filter(Boolean).join(' · ');
    const actions = h('div', { className: 'actions row' });
    const fill = () => {
      const mine = state.entries[media.key];
      actions.replaceChildren(mine ? h('button', { onclick: () => editor(media.key, back) }, statusLabel(mine.status, mine.kind))
        : h('button', { className: 'primary', 'aria-label': `Add ${media.title} to Planning`, onclick: () => {
          const added = add(media, { status: 'PLANNING' });
          fill();
          toast(`Added ${media.title} to Planning`, [['Undo', () => { remove(added.key, { ask: false }); fill(); }]]);
        } }, 'Plan'));
    };
    fill();
    const open = () => state.entries[media.key] ? editor(media.key, back) : editor(media.key, back, newEntry({ ...media, scoreFormat: state.scoreFormat }));
    return h('div', { className: 'result' },
      media.cover ? h('img', { src: media.cover, alt: '', loading: 'lazy', onclick: open }) : h('div', { className: 'nocover' }),
      h('div', {}, h('h4', {}, h('button', { type: 'button', className: 'title-link', onclick: open }, media.title)), h('p', { className: 'muted' }, sub)), actions);
  };
  const got = seasonPages.get(id) || { media: [], page: 0, more: true };
  seasonPages.set(id, got);
  const show = () => {
    out.replaceChildren(...got.media.length ? got.media.map(row) : [h('p', { className: 'muted' }, 'Nothing listed for this season yet.')]);
    more.hidden = !got.more;
  };
  const load = async () => {
    more.disabled = true;
    try {
      const page = await seasonAnime(season, year, got.page + 1);
      got.page++;
      got.media.push(...page.media.filter(m => !got.media.some(x => x.id === m.id)));
      got.more = page.more;
      if (out.isConnected) show();
    } catch (error) {
      if (out.isConnected) out.replaceChildren(h('p', { className: 'danger' }, error.message));
    }
    more.disabled = false;
  };
  more.onclick = load;
  if (got.page) show(); else await load();
}

// ---- Settings, import, stats, lists ----
// Settings take effect as soon as they change; there is nothing to save and nothing lost by closing.
// Signing in to Trakt needs a Trakt app of your own, whose redirect address and JavaScript (CORS) origin are this page's.
export function traktSection(here) {
  const waiting = Object.keys(state.traktOutbox).length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const lineText = () => traktOn()
    ? `Signed in${state.traktUser ? ` as ${state.traktUser}` : ''}. TV and movies sync both ways${state.traktPush ? '' : ' (sending is off, so changes here stay here)'}. `
      + (state.traktLastSync ? `Last synced ${ago(state.traktLastSync)}.` : 'Not synced yet.') + (Object.keys(state.traktOutbox).length ? ` ${plural(Object.keys(state.traktOutbox).length, 'change')} waiting to go to Trakt.` : '')
      + (state.traktLastPull ? ` Last full read (${ago(state.traktLastPull.at)}): Trakt has ${plural(state.traktLastPull.shows, 'show')} and ${plural(state.traktLastPull.movies, 'movie')}; ${state.traktLastPull.here} already here, ${state.traktLastPull.added} added`
        + (state.traktLastPull.split ? `, ${plural(state.traktLastPull.split, 'show')} split into seasons` : '')
        + (state.traktLastPull.fromHistory ? `, ${plural(state.traktLastPull.fromHistory, 'show')} found only in your watch history` : '')
        + (state.traktLastPull.anime ? `, ${state.traktLastPull.anime} left out as anime` : '') + (state.traktLastPull.removedHere ? `, ${state.traktLastPull.removedHere} left out because you removed them here` : '') + '.' : '')
      + (state.traktLastSend ? ` Last send (${ago(state.traktLastSend.at)}): ${state.traktLastSend.sentEpisodes !== undefined ? `Orrery sent ${plural(state.traktLastSend.sentEpisodes, 'episode')} and ${plural(state.traktLastSend.sentMovies, 'movie')}; ` : ''}Trakt took ${plural(state.traktLastSend.episodes, 'episode')} and ${plural(state.traktLastSend.movies, 'movie')}${state.traktLastSend.already ? ` (it already had ${state.traktLastSend.already})` : ''}${state.traktLastSend.missing ? `, and could not find ${plural(state.traktLastSend.missing, 'title')}` : ''}.` : '')
      + (historyBehind(Object.values(state.entries)).length ? ` ${plural(historyBehind(Object.values(state.entries)).length, 'title')} here ${historyBehind(Object.values(state.entries)).length === 1 ? 'has' : 'have'} more watched than Trakt showed at the last full read.` : '')
      + (state.traktLastError ? ` The last sync failed (${ago(state.traktLastError.at)}): ${state.traktLastError.message}` : '')
    : 'Sync your TV shows and movies with Trakt: watched episodes, ratings, your watchlist and dropped shows.';
  const line = h('p', { className: 'muted' }, lineText());
  // A limit Trakt reported, until that part goes through: a free account holds 250 titles on its watchlist.
  const limit = traktOn() && state.traktLimit?.groups?.length > 0 && h('p', { className: 'danger' },
    `Trakt is turning down changes to your ${state.traktLimit.groups.map(g => TRAKT_GROUP_WORDS[g]).join(' and ')} because your Trakt account is at one of its limits (first seen ${ago(state.traktLimit.at)}). `
    + 'A free account’s watchlist holds 250 titles. Orrery keeps trying, and everything else still syncs.');
  if (traktOn()) {
    const unsent = unsentToTrakt().length;
    const behind = historyBehind(Object.values(state.entries)).length;
    // Outside the settings form, so it saves by itself.
    const sending = h('div', { className: 'wide', onchange: event => { state.traktPush = event.target.checked; persist(); } },
      check('traktPush', 'Send my TV and movie changes to Trakt', state.traktPush));
    const seasonsBox = h('div', { className: 'wide', onchange: event => { state.traktSeasons = event.target.checked; persist(); } },
      check('traktSeasons', 'Bring in shows from Trakt as one title per season', state.traktSeasons !== false));
    // Trakt has no Paused, and drops only whole shows, so these two each keep a private list on your Trakt account.
    const listBox = name => {
      const { label, name: listName } = STATUS_LISTS[name], on = statusListOn(name);
      const count = Object.values(state.entries).filter(e => staysHere(e) === name).length;
      const note = h('p', { className: on ? 'muted' : `local-note ${name}` }, on
        ? `On: ${label} titles sync through your private “${listName}” list on Trakt.`
        : `Off: ${count ? `${count} ${label} title${count === 1 ? '' : 's'} here stay${count === 1 ? 's' : ''} on this device` : `${label} titles stay on this device`}${name === 'dropped' ? ' (whole shows already sync through Trakt’s own drop)' : ''}. Turning it on keeps a private “${listName}” list on your Trakt account${state.traktListLimit ? `, which allows ${state.traktListLimit.count} lists` : ', and free accounts get only a few lists'}.`);
      return h('div', { className: 'wide', onchange: async event => {
        const box = event.target; box.disabled = true;
        const ok = await setStatusList(name, box.checked);
        box.disabled = false;
        if (!ok) box.checked = false;
        if ($('dialog').open) settings();
      } }, check(`traktList-${name}`, `Sync ${label} with my other devices`, on), note);
    };
    const twins = animeTwins(state.entries, state.twinsKept).length;
    const twinRow = twins > 0 && h('p', { className: 'wide' }, `${twins} TV title${twins === 1 ? ' looks' : 's look'} like anime you already have from AniList. `,
      h('button', { type: 'button', onclick: twinsDialog }, 'Review'));
    return h('div', {}, line, limit, twinRow, sending, seasonsBox, listBox('paused'), listBox('dropped'),
      h('p', { className: 'muted' }, 'Trakt has no Rewatching, so that stays in Orrery; while you rewatch, each episode goes to Trakt as one more play. Removing a title here takes it off your Trakt watchlist and ratings; for one you watched, Orrery asks whether to clear its Trakt watch history too. Anime on Trakt is left out, since anime comes from AniList.'),
      h('div', { className: 'row wrap' },
        h('button', { onclick: async () => { await sync({ manual: true }); line.textContent = lineText(); } }, 'Sync now'),
        unsent > 0 && h('button', { onclick: sendAllToTrakt }, `Send ${unsent} title${unsent === 1 ? '' : 's'} Trakt does not have`),
        behind > 0 && h('button', { onclick: resendHistory }, `Send watch history again for ${behind} title${behind === 1 ? '' : 's'}`),
        h('button', { onclick: () => { traktSignOut('Signed out of Trakt.', true); closeDialog(); } }, 'Sign out')),
      state.traktLastSend?.answer && h('details', {}, h('summary', {}, 'Trakt’s answer to the last send'),
        h('p', { className: 'muted' }, 'Trakt took less than Orrery sent. This is what Trakt answered; it holds only counts and TMDB numbers.'),
        h('pre', { className: 'trakt-answer' }, state.traktLastSend.answer)));
  }
  const clientId = h('input', { value: state.traktClientId, placeholder: 'Client ID', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Trakt app Client ID' });
  return h('details', {}, h('summary', {}, 'Sign in with Trakt'), line,
    h('p', { className: 'muted' }, 'Once, on trakt.tv: open Settings → Your API Apps → New Application. Give it any name, set the Redirect URI to exactly ',
      h('code', {}, here), ' and JavaScript (CORS) origins to ', h('code', {}, location.origin), ', and save. Copy its Client ID here. The Client ID is not secret; Orrery never needs the Client Secret, so leave that on Trakt. Then press Sign in and approve Orrery on Trakt.'),
    h('div', { className: 'row' }, clientId,
      h('button', { className: 'primary', onclick: () => {
        const id = traktClientIdFrom(clientId.value);
        if (!id) return toast(clientId.value.trim() ? 'That does not look like a Trakt Client ID. Copy the Client ID (not the Client Secret) from your app on trakt.tv.' : 'Paste the Client ID of your Trakt app first.');
        clientId.value = id;
        state.traktClientId = id;
        persist().then(() => traktSignIn(id)).catch(error => toast(`Could not start the Trakt sign-in: ${error.message}`));
      } }, 'Sign in')));
}

export function settings() {
  const apply = () => {
    const data = new FormData(form);
    const key = state.tmdbKey;
    state.scoreFormat = data.get('scoreFormat');
    state.autoSync = data.has('autoSync');
    document.documentElement.dataset.theme = data.get('theme');
    try { localStorage.setItem('shelf-theme', data.get('theme')); } catch { /* applies until reload */ }
    redrawSky();
    tint();
    state.tmdbKey = data.get('tmdbKey').trim();
    if (signedIn()) state.pushChanges = data.has('pushChanges');
    state.showLists = data.getAll('showList');
    state.swipeActions = data.has('swipeActions');
    state.swipeRight = data.get('swipeRight');
    state.swipeLeft = data.get('swipeLeft');
    state.statusPicker = data.get('statusPicker');
    state.hideListsInEditor = data.has('hideListsInEditor');
    state.watchRegion = data.get('watchRegion');
    // The pickers for title swipes only matter while swipe actions are on.
    for (const name of ['swipeRight', 'swipeLeft']) form.elements[name].closest('label').hidden = !state.swipeActions;
    persist();
    render();
    if (state.tmdbKey !== key) refreshTmdb();
  };
  let typing = 0;
  const section = title => h('h3', { className: 'wide settings-section' }, title);
  const tmdbInput = h('input', { name: 'tmdbKey', value: state.tmdbKey, className: state.tmdbKey ? 'masked' : '', autocomplete: 'off', spellcheck: false, autocapitalize: 'off',
    'aria-label': 'TMDB API key or read access token' });
  const form = h('form', { className: 'fields', onsubmit: event => { event.preventDefault(); apply(); },
    onchange: apply, oninput: event => { if (event.target.name === 'tmdbKey') { clearTimeout(typing); typing = setTimeout(apply, 600); } } },
    section('Look and the editor'),
    field('Score format', h('select', { name: 'scoreFormat' }, options(Object.entries(FORMATS).map(([k, f]) => [k, f.label]), state.scoreFormat)), true),
    field('Status in the editor', h('select', { name: 'statusPicker' }, options([['slider', 'Slider'], ['menu', 'Dropdown menu']], state.statusPicker || 'slider')), true),
    h('div', { className: 'wide' }, check('hideListsInEditor', 'Hide my own lists in the editor', state.hideListsInEditor)),
    field('Theme', h('select', { name: 'theme' }, options([['dark', 'Night sky'], ['light', 'Star atlas (light)'], ['auto', 'Match my device']], document.documentElement.dataset.theme)), true),
    section('Lists and swiping'),
    h('div', { className: 'wide' }, h('span', { className: 'label' }, 'More lists on the main screen'),
      h('p', { className: 'muted' }, 'Watching, Completed, Planning, Rewatching, Paused and Dropped always show, in that order. Turn on any of these too:'),
      h('div', { className: 'checks' }, [['all', 'All'], ['upnext', 'Up next'], ['favourites', 'Favourites'], ['friends', 'Friends (needs AniList sign-in)'], ...state.customLists.map(n => [`list:${n}`, n])]
        .map(([key, label]) => h('label', { className: 'check' }, h('input', { type: 'checkbox', name: 'showList', value: key, checked: state.showLists.includes(key) }), label)))),
    h('div', { className: 'wide' }, h('span', { className: 'label' }, 'Swiping'),
      h('p', { className: 'muted' }, 'Swiping left or right moves between your lists. Turn this on to make a swipe that starts on a title act on that title instead. Pressing and holding a title always opens its quick menu.'),
      check('swipeActions', 'Swipe on a title to act on it', state.swipeActions)),
    h('label', { hidden: !state.swipeActions }, h('span', {}, 'Swipe right on a title'), h('select', { name: 'swipeRight' }, options(Object.entries(TITLE_SWIPES).map(([k, a]) => [k, a.label]), state.swipeRight))),
    h('label', { hidden: !state.swipeActions }, h('span', {}, 'Swipe left on a title'), h('select', { name: 'swipeLeft' }, options(Object.entries(TITLE_SWIPES).map(([k, a]) => [k, a.label]), state.swipeLeft))),
    section('Movies and TV'),
    // The key shows as dots unless Show is pressed, so it is not on screen for anyone looking over your shoulder.
    h('label', { className: 'wide' }, h('span', {}, 'TMDB API key or read access token'),
      h('div', { className: 'key-row' }, tmdbInput, h('button', { type: 'button', className: 'key-show', 'aria-pressed': String(!state.tmdbKey), onclick: ev => {
        const on = tmdbInput.classList.toggle('masked');
        ev.currentTarget.textContent = on ? 'Show' : 'Hide';
        ev.currentTarget.setAttribute('aria-pressed', String(!on));
      } }, state.tmdbKey ? 'Show' : 'Hide'))),
    h('p', { className: 'wide muted' }, 'For movie and TV search. Make a free account at themoviedb.org, then open Settings → API. The key stays in this browser and is left out of backups.'),
    field('Where to watch: country', h('select', { name: 'watchRegion' }, options([['', `Automatic (${regionName(watchRegion('', navigator.language))})`],
      ...REGIONS.map(c => [c, regionName(c)]).sort((a, b) => a[1].localeCompare(b[1]))], state.watchRegion || '')), true),
    h('p', { className: 'wide muted' }, 'The editor shows where a movie or show streams in this country (from JustWatch, through TMDB). For anime it lists the streaming sites AniList knows.'),
    section('AniList'),
    h('div', { className: 'wide' }, check('autoSync', 'Sync with AniList and Trakt by itself, at most every 5 minutes, while Orrery is open', state.autoSync)),
    signedIn() && h('div', { className: 'wide' }, check('pushChanges', 'Send my anime and manga changes to AniList, removals included', state.pushChanges)));
  const syncLine = () => {
    const waiting = Object.keys(state.outbox).length;
    return (signedIn() ? `Signed in as ${state.username}, so private entries sync too${state.pushChanges ? ' and changes made here go back to AniList' : ''}. `
      : state.username ? `Following ${state.username}'s public list. ` : 'Not connected yet. ')
      + (state.lastSync ? `Last synced ${ago(state.lastSync)}.` : state.username ? 'Not synced yet.' : '')
      + (waiting ? ` ${waiting} change${waiting === 1 ? '' : 's'} waiting to go to AniList.` : '')
      + (state.anilistLastError ? ` The last sync failed (${ago(state.anilistLastError.at)}): ${state.anilistLastError.message}` : '');
  };
  const synced = h('p', { className: 'muted' }, syncLine());
  // Changes AniList keeps turning down, each with AniList's reason.
  const stuck = stuckChanges();
  const stuckBox = stuck.length > 0 && h('div', { className: 'stuck' },
    h('p', { className: 'danger' }, `AniList turned down ${stuck.length === 1 ? 'this change' : `these ${stuck.length} changes`} ${REFUSALS} times, so Orrery stopped trying ${stuck.length === 1 ? 'it' : 'them'} by itself:`),
    stuck.map(([key, job]) => {
      const e = state.entries[key];
      return h('div', { className: 'row' },
        h('span', { className: 'grow' }, h('b', {}, e?.title || `AniList #${job.mediaId || key.split(':')[1]}`), ` (${job.op === 'delete' ? 'removal' : 'changes'}): `, h('span', { className: 'muted' }, job.error || 'no reason given')),
        h('button', { type: 'button', onclick: async () => { state.outbox[key] = { ...job, stuck: false, tries: 0 }; await persist(); await flushOutbox({ retry: true }); settings(); } }, 'Try again'),
        h('button', { type: 'button', className: 'danger', onclick: async () => { delete state.outbox[key]; await persist(); toast('Dropped that change. The title stays as it is here; AniList keeps its own copy.'); settings(); } }, 'Drop'));
    }));
  // Signing in needs an AniList app of your own, whose redirect URL is this page.
  const clientId = h('input', { value: state.anilistClientId, inputMode: 'numeric', autocomplete: 'off', spellcheck: false, 'aria-label': 'AniList app ID' });
  const here = location.origin + location.pathname;
  dialog('Settings', form,
    synced,
    stuckBox,
    goneTitles().length > 0 && h('p', {}, `${goneTitles().length} title${goneTitles().length === 1 ? ' is' : 's are'} no longer on your AniList. `,
      h('button', { type: 'button', onclick: goneDialog }, 'Review')),
    h('div', { className: 'row wrap' },
      (state.username || signedIn()) && h('button', { onclick: async () => { await sync({ manual: true }); synced.textContent = syncLine(); } }, 'Sync now'),
      signedIn() && h('button', { onclick: () => { signOut('Signed out of AniList. Orrery now follows your public list.'); closeDialog(); } }, 'Sign out'),
      h('button', { onclick: importDialog }, state.username ? 'Import again or with a token' : 'Import from AniList')),
    !signedIn() && h('details', {},
      h('summary', {}, 'Sign in with AniList, for private entries and sending changes back'),
      h('p', { className: 'muted' }, 'Once, on anilist.co: open Settings → Developer → Create new client. Give it any name, set the redirect URL to exactly ',
        h('code', {}, here), ', save, and copy its ID here. The ID is not secret. Then press Sign in and approve Orrery on AniList.'),
      h('div', { className: 'row' }, clientId,
        h('button', { className: 'primary', onclick: () => {
          const id = clientId.value.trim();
          if (!/^\d+$/.test(id)) return toast('Paste the ID number of your AniList app first.');
          state.anilistClientId = id;
          persist().then(() => signIn(id));
        } }, 'Sign in'))),
    h('h3', {}, 'Trakt'),
    traktSection(here),
    h('h3', {}, 'Custom lists'),
    h('p', { className: 'muted' }, 'Make, rename or delete your own lists. A list you make shows on the main screen; others can be turned on above.'),
    h('div', { className: 'row wrap' }, h('button', { onclick: listsDialog }, state.customLists.length ? 'New list or edit lists' : 'New list')),
    h('h3', {}, 'On your phone'),
    h('p', { className: 'muted' }, 'Add Orrery to your home screen to open it like an app: in Safari use Share → Add to Home Screen, in Chrome use the menu → Add to Home screen. On iPhone and iPad the home screen app keeps its own library, separate from Safari, so add it before you import, or back up and restore. Safari may also erase a website’s data if you do not visit for a while.'),
    h('h3', {}, 'New-episode alerts'),
    alertsSection(),
    h('h3', {}, 'Backup'),
    h('p', { className: 'muted' }, 'Your library lives only in this browser. Back it up to keep a copy or move it to another device.'),
    h('div', { className: 'row wrap' },
      h('button', { onclick: backup }, 'Back up to a file'),
      h('button', { onclick: () => $('file').click() }, 'Restore from a file')),
    h('p', { className: 'muted' }, 'Backups hold only the TMDB number of each movie and show, plus what you entered. Restoring fetches the titles and posters again, which needs your TMDB key.'),
    // Kept apart from Backup, so it is never pressed by mistake next to it.
    h('h3', { className: 'danger-zone' }, 'Erase'),
    h('p', { className: 'muted' }, 'Removes your whole library from this browser. Nothing is removed from AniList or Trakt.'),
    h('div', { className: 'row wrap' },
      h('button', { className: 'danger', onclick: async () => {
        const ok = await ask('Erase your whole library from this browser?', 'This cannot be undone. Nothing is removed from AniList or Trakt.', 'Erase everything', { danger: true });
        if (!ok) return;
        // Keys and the AniList sign-in are settings, not part of the library.
        const { tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists } = state;
        setState({ ...blank(), tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists });
        filter.list = '';
        persist();
        render();
        closeDialog();
      } }, 'Erase everything')));
  for (const sel of $('dialog').querySelectorAll('select')) enhanceSelect(sel);
  settingsJump();
}

// Settings is long on a phone: a row of buttons at the top goes straight to each part.
export const JUMP_NAMES = { 'Look and the editor': 'Look', 'Lists and swiping': 'Lists', 'Movies and TV': 'TMDB', 'Custom lists': 'My lists', 'On your phone': 'Phone', 'New-episode alerts': 'Alerts' };
export function settingsJump() {
  const d = $('dialog'), head = d.querySelector('.head');
  const heads = [...d.querySelectorAll('.settings-section, dialog > h3')];
  if (heads.length < 3) return;
  const stuckHead = () => getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0;
  const nav = h('nav', { className: 'chips settings-jump', 'aria-label': 'Parts of Settings' }, heads.map(t => h('button', { type: 'button', onclick: () => {
    const top = d.scrollTop + t.getBoundingClientRect().top - d.getBoundingClientRect().top - stuckHead() - nav.offsetHeight - 8;
    d.scrollTo({ top, behavior: reduced() ? 'auto' : 'smooth' });
  } }, JUMP_NAMES[t.textContent] || t.textContent)));
  head.after(h('div', { className: 'jump-wrap' }, nav));
  // The row stays just under the window's title (on a phone the title stays too), marks the part in view, and fades
  // at an end that has more buttons past it.
  let current = null;
  const edges = () => {
    nav.classList.toggle('more-left', nav.scrollLeft > 2);
    nav.classList.toggle('more-right', nav.scrollLeft < nav.scrollWidth - nav.clientWidth - 2);
  };
  const mark = () => {
    if (!nav.isConnected) { d.removeEventListener('scroll', onScroll); return; }
    nav.parentNode.style.setProperty('--jump-top', `${stuckHead()}px`);
    const line = nav.getBoundingClientRect().bottom + 24;
    let at = 0;
    heads.forEach((t, i) => { if (t.getBoundingClientRect().top <= line) at = i; });
    // At the very bottom the last part is the one in view, however short it is.
    if (d.scrollTop + d.clientHeight >= d.scrollHeight - 4) at = heads.length - 1;
    const b = nav.children[at];
    if (b === current) return;
    current?.removeAttribute('aria-current');
    b.setAttribute('aria-current', 'true');
    current = b;
    const left = b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left), behavior: reduced() ? 'auto' : 'smooth' });
  };
  let frame = 0;
  const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; mark(); }); };
  d.addEventListener('scroll', onScroll, { passive: true });
  nav.addEventListener('scroll', edges, { passive: true });
  requestAnimationFrame(() => { mark(); edges(); });
}

// ---- New-episode alerts ----
// The service worker looks for new episodes when Chrome wakes it, which Chrome allows only for Orrery opened from its
// home screen icon, and at times Chrome chooses (at most about twice a day, more often for an app you use a lot).
export const ALERT_EVERY = 12 * 3600e3;
export async function alertsReady() {
  if (!('Notification' in window) || !navigator.serviceWorker) return 'This browser cannot show alerts.';
  const reg = await navigator.serviceWorker.ready;
  if (!reg.periodicSync) return 'This browser cannot check for episodes while Orrery is closed. Alerts work in Chrome on Android (and on a computer) with Orrery installed from Chrome’s menu.';
  const background = await navigator.permissions?.query({ name: 'periodic-background-sync' }).catch(() => null);
  if (background?.state !== 'granted') return 'Chrome checks in the background only for an installed Orrery. Add it to your home screen from Chrome’s menu, open it from that icon, and turn this on there.';
  return '';
}
export async function setAlerts(on) {
  if (!on) {
    state.episodeAlerts = false;
    persist();
    (await navigator.serviceWorker?.ready)?.periodicSync?.unregister('episodes').catch(() => {});
    return true;
  }
  const problem = await alertsReady();
  if (problem) { toast(problem); return false; }
  if (await Notification.requestPermission() !== 'granted') {
    toast('Notifications are blocked for Orrery. Allow them in Chrome’s site settings for Orrery, then try again.');
    return false;
  }
  const reg = await navigator.serviceWorker.ready;
  try { await reg.periodicSync.register('episodes', { minInterval: ALERT_EVERY }); }
  catch { toast('Chrome would not let Orrery check in the background. Open Orrery from its home screen icon and try again.'); return false; }
  // Only episodes out from now on count, so turning this on does not bring a pile of old ones.
  state.episodeAlerts = true;
  state.episodeAlertsSince = Date.now();
  await persist();
  toast('Alerts are on. Chrome decides when to check, so an alert can come some hours after an episode is out.');
  return true;
}
export function alertsSection() {
  const box = h('input', { type: 'checkbox', checked: !!state.episodeAlerts });
  box.onchange = async () => { box.disabled = true; box.checked = await setAlerts(box.checked) ? box.checked : !box.checked; box.disabled = false; test.hidden = !box.checked; };
  const test = h('button', { type: 'button', hidden: !state.episodeAlerts, onclick: async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Orrery', { body: 'This is how an alert for a new episode looks.', tag: 'orrery-test', icon: 'icon-512.png' })
      .catch(() => toast('The alert could not be shown. Check that notifications are allowed for Orrery.'));
    reg.active?.postMessage('check-episodes');
  } }, 'Send a test alert');
  return h('div', { className: 'alerts' },
    h('label', { className: 'check' }, box, 'Alert me when a new episode is out for something I’m watching'),
    h('p', { className: 'muted' }, 'For anime and TV in Watching or Rewatching. On Android, add Orrery to your home screen from Chrome first and open it from that icon. Chrome chooses when to look, at most about twice a day, so an alert can come some hours after the episode is out. TV needs your TMDB key.'),
    h('div', { className: 'row wrap' }, test));
}

// iPhone and iPad (an iPad can call itself a Mac), where a download from a home screen app has nowhere to go.
export const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
export async function backup() {
  const { tmdbKey, anilistToken, outbox, traktToken, traktOutbox, traktActivity, ...data } = state;
  data.entries = Object.fromEntries(Object.entries(data.entries).map(([k, e]) => [k, stripTmdb(e)]));
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  // On an iPhone the share menu offers Save to Files (or AirDrop, Mail…); elsewhere the file downloads as before.
  const file = typeof File === 'function' && new File([blob], 'orrery-backup.json', { type: 'application/json' });
  if (apple && file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Orrery backup' }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: 'orrery-backup.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.version !== 1 || typeof data.entries !== 'object') throw new Error();
    const ok = await ask(`Replace your library with the ${Object.keys(data.entries).length} titles in this file?`, 'Everything here now is replaced by what the backup holds. Your sign-ins and keys stay.', 'Replace', { danger: true });
    if (!ok) return;
    const entries = Object.fromEntries(Object.entries(data.entries).map(([k, e]) => [k, stripTmdb(newEntry(e))]));
    const { tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists } = state;
    setState({ ...blank(), ...data, entries, tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, outbox: {},
      traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists, traktOutbox: {}, traktActivity: '' });
    persist();
    render();
    closeDialog();
    closeDialog();
    refreshTmdb();
  } catch {
    toast('That file is not an Orrery backup.');
  }
}

export function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60e3);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hour${hours === 1 ? '' : 's'} ago` : new Date(time).toLocaleDateString();
}

export function bars(title, rows, shape = 'rows') {
  if (!rows.some(([, n]) => n)) return null;
  const top = Math.max(...rows.map(([, n]) => n)) || 1;
  if (shape === 'columns') return [h('h3', {}, title), h('div', { className: 'columns' }, rows.map(([label, n]) =>
    h('div', { title: `${label}: ${n}` }, h('span', { className: 'muted' }, n || ''), h('i', { style: `height:${n / top * 100}%` }), h('span', {}, label))))];
  return [h('h3', {}, title), h('div', { className: 'bars' }, rows.map(([label, n, tone]) => [h('span', {}, label), h('i', { style: `width:${n / top * 100}%${tone ? `;--bar:${tone}` : ''}` }), h('span', {}, n)]))];
}

export function statsDialog() {
  const s = stats(state.entries);
  const tile = (value, label) => h('div', {}, h('b', {}, value), h('span', { className: 'muted' }, label));
  dialog('Stats',
    h('div', { className: 'tiles' },
      tile(s.total, 'Titles'), ...Object.entries(s.kinds).map(([k, n]) => tile(n, PLURAL[k])),
      tile(s.episodes, 'Episodes'), tile(s.chapters, 'Chapters'), tile(s.days.toFixed(1), 'Days watched'),
      tile(s.mean ? (s.mean / 10).toFixed(1) : '–', 'Mean score (out of 10)')),
    h('h3', {}, 'Time spent'),
    h('div', { className: 'tiles' }, ...Object.entries(s.hoursByKind).map(([k, hrs]) => tile(hrs >= 48 ? `${(hrs / 24).toFixed(1)} d` : `${Math.round(hrs)} h`, PLURAL[k]))),
    bars('Scores (out of 10)', s.scores.map((n, i) => [String(i + 1), n]), 'columns'),
    bars('Finished each year', s.years),
    bars('By status', STATUSES.filter(x => s.statuses[x]).map(x => [statusLabel(x), s.statuses[x], `var(--${TONE[x]})`])),
    bars('Genres', s.genres),
    reviewYears(state.entries).length > 0 && [h('h3', {}, 'Year in review'), h('div', { className: 'row wrap' },
      reviewYears(state.entries).slice(0, 6).map(y => h('button', { type: 'button', onclick: () => reviewDialog(y) }, `${y} in review`)))]);
}

export function listsDialog() {
  const rename = (from, to) => {
    state.customLists = [...new Set(state.customLists.map(n => n === from ? to : n).filter(Boolean))];
    for (const e of Object.values(state.entries)) if (e.customLists.includes(from)) {
      e.customLists = [...new Set(e.customLists.map(n => n === from ? to : n).filter(Boolean))];
      e.updatedAt = e.editedAt = Date.now();
    }
    state.removedLists = [...new Set([...state.removedLists, from])].filter(n => n !== to);
    state.showLists = state.showLists.map(k => k === `list:${from}` && to ? `list:${to}` : k).filter(k => k !== `list:${from}`);
    if (filter.list === from) filter.list = to || '';
    persist();
    render();
    listsDialog();
  };
  const input = h('input', { placeholder: 'New list name', required: true, 'aria-label': 'New list name' });
  dialog('Custom lists',
    state.customLists.map(name => h('div', { className: 'row' }, h('span', { className: 'grow' }, name),
      h('button', { onclick: async () => {
        const to = await askText(`Rename “${name}”`, 'New name', name, 'Rename');
        if (to && to !== name) rename(name, to);
      } }, 'Rename'),
      h('button', { className: 'danger', onclick: async () => {
        const ok = await ask(`Delete the list “${name}”?`, 'Its titles stay in your library.', 'Delete list', { danger: true });
        if (ok) rename(name, null);
      } }, 'Delete'))),
    h('form', { className: 'row', onsubmit: event => {
      event.preventDefault();
      const name = input.value.trim();
      if (name && !state.customLists.includes(name)) state.customLists.push(name);
      // A list made here is one you want to see, so it shows on the main screen.
      if (name && !state.showLists.includes(`list:${name}`)) state.showLists.push(`list:${name}`);
      state.removedLists = state.removedLists.filter(n => n !== name);
      persist();
      render();
      listsDialog();
    } }, input, h('button', { className: 'primary' }, 'Create')));
}

// ---- Start ----
$('add').onclick = () => addDialog('');
$('import').onclick = () => state.username || traktOn() ? sync({ manual: true }) : importDialog();
$('emptyImport').onclick = importDialog;
$('emptyAdd').onclick = () => addDialog('');
$('online').onclick = () => { searchKind = 'all'; addDialog(filter.query.trim()); };
$('stats').onclick = statsDialog;
$('settings').onclick = settings;
$('filters').onclick = filtersSheet;
$('file').onchange = e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
// The list filters a moment after typing pauses, not on every letter.
export let queryTimer = 0;
$('query').oninput = e => { filter.query = e.target.value; shown = 60; clearTimeout(queryTimer); queryTimer = setTimeout(render, 120); };
export const keepSort = () => { sorts[listKey()] = { sort: filter.sort, reverse: filter.reverse }; };
$('reverse').onclick = () => { filter.reverse = !filter.reverse; keepSort(); shown = 60; render(); };
// The sort opens Orrery's own list of choices (a small menu beside it on a computer) instead of the phone's picker.
// The select behind it stays for the keyboard and keeps the value.
document.querySelector('.sort-pick').addEventListener('click', async ev => {
  ev.preventDefault();
  const sel = $('sort');
  const v = await pick('Sort by', [...sel.options].map(o => [o.value, o.textContent]), sel.value, ev.currentTarget);
  if (v !== null && v !== sel.value) { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); }
});
$('sort').onchange = e => { filter.sort = e.target.value; keepSort(); shown = 60; render(); };
$('view').onclick = () => slide(() => { state.view = VIEWS[(VIEWS.indexOf(state.view) + 1) % VIEWS.length]; persist(); render(); });
// On a phone the sort, order and view buttons join the search on one line, leaving more of the screen for titles.
export const phone = matchMedia('(max-width:700px)');
export const placeTools = () => (phone.matches ? document.querySelector('.search-row') : document.querySelector('.bar')).append($('tools'));
// On a phone the types (All, Anime, Manga, TV, Movies) sit in the bottom bar, in reach of a thumb.
export const placeNav = () => phone.matches ? $('add').after($('kinds')) : document.querySelector('header h1').after($('kinds'));
phone.addEventListener('change', () => { placeTools(); placeNav(); render(); });
placeTools();
placeNav();
$('menu').onclick = moreMenu;
$('more').onclick = showMore;
// Load the next titles before the end of the list is reached.
new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: '600px' }).observe($('more'));

// ---- Swipes, for fingers only ----
// By default a sideways swipe anywhere on the main screen pages to the next or previous list: the titles
// follow the finger with the next list coming in beside them, and it snaps over on letting go, or springs
// back if the swipe was short. With swipe actions turned on in Settings, a swipe that starts on a title
// acts on it instead. Touches that start at the very edge of the screen are left to Android's back
// gesture, and an up-and-down move is left to scrolling.
export const EDGE = 28, DECIDE = 10, FAR = 84;
export let swipe = null, swallowClick = 0;

// What a swipe on a title can do, when swipe actions are on.
export const nextStatus = { PLANNING: 'CURRENT', CURRENT: 'COMPLETED', REPEATING: 'COMPLETED', PAUSED: 'CURRENT', DROPPED: 'CURRENT', COMPLETED: 'REPEATING' };
export const TITLE_SWIPES = {
  next: { label: 'Next status', hint: e => statusLabel(nextStatus[e.status], e.kind), run: key => quick(key, { status: nextStatus[state.entries[key].status] }) },
  score: { label: 'Rate it', hint: () => 'Rate', run: key => scoreSheet(key) },
  favourite: { label: 'Favourite', hint: e => e.favourite ? 'Unfavourite' : '♥', run: key => quick(key, { favourite: !state.entries[key].favourite }) },
  pause: { label: 'Pause', hint: e => e.status === 'PAUSED' ? '' : 'Pause', run: key => state.entries[key].status !== 'PAUSED' && quick(key, { status: 'PAUSED' }) },
  drop: { label: 'Drop', hint: e => e.status === 'DROPPED' ? '' : 'Drop', run: key => state.entries[key].status !== 'DROPPED' && quick(key, { status: 'DROPPED' }) },
  plus: { label: '+1, Start or Watched', hint: e => cardAction(e)?.[0] || '', run: key => { const a = cardAction(state.entries[key]); if (a) quick(key, a[2]); } },
  menu: { label: 'Quick menu', hint: () => 'More', run: key => quickMenu(key) }
};
export const titleSwipe = dx => TITLE_SWIPES[dx > 0 ? state.swipeRight : state.swipeLeft] || TITLE_SWIPES.menu;

// Score buttons in your score format, for rating straight from a swipe.
export function scoreChips(key, className = '') {
  const e = state.entries[key], f = state.scoreFormat;
  const values = f === 'POINT_100' ? Array.from({ length: 10 }, (_, i) => (i + 1) * 10) : Array.from({ length: Math.ceil(FORMATS[f].max) }, (_, i) => i + 1);
  const now = convertScore(e.score, e.scoreFormat, f);
  return h('div', { className: `chips status-chips ${className}`, role: 'group', 'aria-label': 'Score' }, values.map(v => h('button', {
    'aria-pressed': String(Math.round(now) === v), onclick: () => { closeDialog(); quick(key, { score: v, scoreFormat: f }, `Rated ${e.title} ${showScore(v, f)}`); }
  }, showScore(v, f))));
}
export function scoreSheet(key) {
  sheet(`Rate ${state.entries[key].title}`, scoreChips(key));
}

export function hint(card, dx) {
  let tag = card.querySelector('.swipe-hint');
  if (!tag) card.append(tag = h('div', { className: 'swipe-hint', 'aria-hidden': 'true' }));
  const e = state.entries[card.dataset.key];
  tag.textContent = e ? titleSwipe(dx).hint(e) : '';
  tag.className = `swipe-hint ${dx > 0 ? 'right' : 'left'}${Math.abs(dx) >= FAR ? ' ready' : ''}`;
  tag.style.opacity = Math.min(1, Math.abs(dx) / FAR);
}

// The list buttons, in order, and the one beside the open list in a direction (-1 next, 1 previous).
export const tabs = () => [...$('lists').querySelectorAll('button')].filter(b => b.offsetParent !== null);
export function neighbour(way) {
  const all = tabs(), at = all.findIndex(b => b.getAttribute('aria-pressed') === 'true');
  return all[at - way] || null;
}
// A preview of the next list beside the open one, built from the same cards.
export function peek(tab, way) {
  const patch = JSON.parse(tab.dataset.patch);
  const f = { ...filter, status: '', list: '', favourite: false, upnext: false, friends: false, home: false, ...patch };
  // The next list waits in its own order (Completed by finish date, say), so its titles do not swap places on release.
  Object.assign(f, sortFor(listKey(f)));
  const results = $('results');
  const box = f.home ? h('div', { id: 'peek', 'aria-hidden': 'true' })
    : f.friends
    ? h('div', { id: 'peek', className: 'feed', 'aria-hidden': 'true' }, feedView(8))
    : h('div', { id: 'peek', className: state.view === 'compact' ? 'grid compact' : state.view, 'aria-hidden': 'true' },
      // The titles drawn ahead for this list are used here, and stay when the list opens, so they never redraw blank.
      select(state.entries, f, state.scoreFormat).slice(0, 24).map(e => { const el = cardFor(e); return el.isConnected ? card(e) : el; }));
  // A list scrolled down goes back to its top when the next list opens, so the next list waits where it will sit then:
  // nothing moves when the finger lets go.
  box.style.top = `${results.offsetTop + scrollY}px`;
  box.style.left = `${results.offsetLeft}px`;
  box.style.width = `${results.offsetWidth}px`;
  box.dataset.way = way;
  results.after(box);
  return box;
}
export function movePages(dx, animate) {
  const results = $('results'), box = $('peek'), gap = results.offsetWidth + 24;
  for (const el of [results, box]) if (el) el.style.transition = animate ? `transform ${SNAP}` : 'none';
  results.style.transform = dx ? `translateX(${dx}px)` : '';
  if (box) box.style.transform = `translateX(${dx - Number(box.dataset.way) * gap}px)`;
}
// Moves the highlight part of the way to the list being swiped to, `p` from 0 to 1, with the row following.
// Measured once when a swipe picks its direction, so the frames that follow only write, never read layout.
export function measure(tab) {
  const active = $('lists').querySelector('[aria-pressed=true]');
  return active && { active, tab, a: rectOf(active), b: tab && rectOf(tab), sa: scrollFor(active), sb: tab ? scrollFor(tab) : 0 };
}
export function pillToward(m, p) {
  if (!m) return;
  const r = m.tab ? mix(m.a, m.b, p) : m.a;
  placePill(r, false);
  pillAt = r;
  cancelAnimationFrame(scrollTween);
  $('lists').scrollLeft = m.sa + (m.tab ? (m.sb - m.sa) * p : 0);
  lightLabels([[m.active, 1 - (m.tab ? p : 0)], [m.tab, m.tab ? p : 0]], false);
}
export function pillBack(m) {
  if (!m) return;
  placePill(pillAt = m.a, true);
  scrollRow(m.sa, true);
  lightLabels([[m.active, 1], [m.tab, 0]], true);
  setTimeout(() => { if (!swipe) { $('lists').classList.remove('settling'); m.tab?.style.removeProperty('--lit'); m.active.style.removeProperty('--lit'); } }, SNAP_MS);
}

// A list change that is still sliding into place; a new swipe finishes it at once instead of waiting.
export let pending = null;
export const settle = () => { if (pending) { const run = pending; pending = null; run(); } };

export function pageTo(tab, way, m = measure(tab)) {
  const results = $('results');
  if (m) {
    placePill(pillAt = m.b, true);
    scrollRow(m.sb, true);
    lightLabels([[m.active, 0], [tab, 1]], true);
  }
  let timer;
  const finish = () => {
    clearTimeout(timer);
    pending = null;
    $('peek')?.remove();
    results.style.transition = 'none';
    results.style.transform = '';
    Object.assign(filter, { status: '', list: '', favourite: false, upnext: false, friends: false, home: false }, JSON.parse(tab.dataset.patch));
    shown = 60;
    render();
    // The next list starts at its top, with the search and lists above it in full (never half under them).
    if (scrollY > 0) scrollTo({ top: 0 });
  };
  if (reduced() || !$('peek')) return finish();
  movePages(way * (results.offsetWidth + 24), true);
  pending = finish;
  timer = setTimeout(finish, SNAP_MS);
}

// Press and hold a title for its quick menu. A right click does the same with a mouse.
export let holdTimer = 0, holdAt = null;
export const stopHold = () => clearTimeout(holdTimer);
// Any real movement means a scroll or a swipe, not a hold.
document.addEventListener('pointermove', e => { if (holdAt && Math.hypot(e.clientX - holdAt[0], e.clientY - holdAt[1]) > DECIDE) stopHold(); }, { passive: true });
document.addEventListener('pointerdown', e => {
  swipe = null;
  // A new touch is a new gesture: only the click that ends a swipe itself is dropped, never a fresh tap.
  swallowClick = 0;
  stopHold();
  const held = e.pointerType !== 'mouse' && e.isPrimary && !$('dialog').open && e.target.closest('#results .card');
  holdAt = [e.clientX, e.clientY];
  if (held) holdTimer = setTimeout(() => {
    swipe = null;
    swallowClick = Date.now();
    navigator.vibrate?.(15);
    quickMenu(held.dataset.key);
  }, 550);
  if (e.pointerType === 'mouse' || !e.isPrimary || $('dialog').open) return;
  // Never wait for the last change to finish sliding: it jumps into place and the new swipe starts.
  settle();
  if ($('peek') && !pending) { $('peek').remove(); movePages(0, false); }
  if (e.clientX < EDGE || e.clientX > innerWidth - EDGE) return;
  if (!e.target.closest('main, header') || e.target.closest('#lists, .list-more, input, select, textarea, details, #toast')) return;
  const card = state.swipeActions && e.target.closest('#results .card');
  swipe = { card, x: e.clientX, y: e.clientY, id: e.pointerId, axis: '', dx: 0, tab: null, way: 0 };
}, { passive: true });
document.addEventListener('pointermove', e => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (!swipe.axis) {
    if (Math.hypot(dx, dy) < DECIDE) return;
    stopHold();
    swipe.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
    if (swipe.axis === 'y') return (swipe = null);
  }
  swipe.dx = dx;
  if (swipe.card) {
    // The title follows the finger, slowing past the point where letting go acts.
    const pull = Math.abs(dx) <= FAR ? dx : Math.sign(dx) * (FAR + (Math.abs(dx) - FAR) * 0.35);
    swipe.card.classList.add('dragging');
    swipe.card.style.transform = `translateX(${pull}px)`;
    hint(swipe.card, dx);
    return;
  }
  if (reduced()) return;
  const way = dx < 0 ? -1 : 1;
  if (way !== swipe.way) {
    $('peek')?.remove();
    if (swipe.m) lightLabels([[swipe.m.active, 1], [swipe.m.tab, 0]], false);
    swipe.way = way;
    swipe.tab = neighbour(way);
    swipe.m = measure(swipe.tab);
    swipe.width = $('results').offsetWidth + 24;
    if (swipe.tab) peek(swipe.tab, way);
  }
  // Drawn once per frame, however many moves the finger reports.
  if (!swipe.frame) swipe.frame = requestAnimationFrame(() => {
    if (!swipe) return;
    swipe.frame = 0;
    // With no list on that side, the titles only give a little.
    movePages(swipe.tab ? swipe.dx : swipe.dx * 0.25, false);
    pillToward(swipe.m, swipe.tab ? Math.min(1, Math.abs(swipe.dx) / swipe.width) : 0);
  });
}, { passive: true });
export const endSwipe = cancelled => e => {
  stopHold();
  if (!swipe || e.pointerId !== swipe.id) return;
  const { card, dx, axis, m, frame } = swipe;
  let { tab } = swipe;
  cancelAnimationFrame(frame);
  swipe = null;
  if (axis !== 'x') return;
  swallowClick = Date.now();
  const done = !cancelled && Math.abs(dx) >= FAR;
  if (card) {
    card.classList.remove('dragging');
    card.style.transform = '';
    card.querySelector('.swipe-hint')?.remove();
    if (!done) return;
    navigator.vibrate?.(12);
    titleSwipe(dx).run(card.dataset.key);
    return;
  }
  const way = dx < 0 ? -1 : 1;
  tab ||= reduced() && done ? neighbour(way) : null;
  if (done && tab) {
    navigator.vibrate?.(8);
    pageTo(tab, way, m && m.tab === tab ? m : undefined);
  } else {
    movePages(0, true);
    pillBack(m);
    const box = $('peek');
    setTimeout(() => {
      if (box && box === $('peek') && !swipe) box.remove();
      if (renderLater && !swipe) render();
    }, SNAP_MS);
  }
};
// A sideways swipe is Orrery's alone: telling the browser so stops it from starting a fling of its own, which
// would otherwise swallow the next tap for a moment after a quick swipe.
document.addEventListener('touchmove', e => { if (swipe?.axis === 'x' && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('pointerup', endSwipe(false));
document.addEventListener('pointercancel', endSwipe(true));
// The tap that ends a swipe must not also open the card.
document.addEventListener('click', e => { if (Date.now() - swallowClick < 350) { e.preventDefault(); e.stopPropagation(); } }, true);

// A press and release outside the dialog closes it.
export const outside = e => { const r = $('dialog').getBoundingClientRect(); return e.target === $('dialog') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
export let pressedOutside = false;
$('dialog').addEventListener('cancel', e => { if (e.cancelable) { e.preventDefault(); if (dialogBack) dialogBack(); else closeDialog(); } });
// The braces matter: a handler that returns false cancels the press, and on a touch screen that stops a tapped field
// from taking focus or opening the keyboard.
$('dialog').onpointerdown = e => { pressedOutside = outside(e); };
$('dialog').onclick = e => { if (pressedOutside && outside(e)) closeDialog(); };

// On a phone, a window can be pulled down from its top to close: it follows the finger, closes once pulled past
// a quarter of the screen (or flicked), and springs back if let go before that.
// Touch events rather than pointer events, so that a drag up on the details still scrolls the window and only a drag
// down from its top is taken for a pull.
export let pull = null, pulled = 0;
export const DRAG_ZONE = '.head, .about, .banner';
$('dialog').addEventListener('touchstart', e => {
  const d = $('dialog'), t = e.touches[0];
  pull = null;
  if (e.touches.length > 1 || d.classList.contains('closing') || !matchMedia('(max-width:700px)').matches) return;
  if (!e.target.closest(DRAG_ZONE) || d.scrollTop > 2 && !e.target.closest('.head')) return;
  pull = { y: t.clientY, x: t.clientX, dy: 0, trail: [[performance.now(), 0]], on: false, head: !!e.target.closest('.head') };
}, { passive: true });
$('dialog').addEventListener('touchmove', e => {
  if (!pull) return;
  if (e.touches.length > 1) return (pull = null);
  const d = $('dialog'), t = e.touches[0], dy = t.clientY - pull.y, dx = Math.abs(t.clientX - pull.x);
  if (!pull.on) {
    if (dx > 10 && dx > dy) return (pull = null);
    // A drag up on the details scrolls the window as usual.
    if (dy < 0 && !pull.head) return (pull = null);
    if (e.cancelable) e.preventDefault();
    if (dy < 8) return;
    pull.on = true;
    d.classList.add('pulling');
  }
  if (e.cancelable) e.preventDefault();
  pull.dy = Math.max(0, dy);
  // The last tenth of a second of movement tells a flick from a slow drag.
  const now = performance.now();
  pull.trail.push([now, pull.dy]);
  while (pull.trail.length > 2 && now - pull.trail[1][0] > 100) pull.trail.shift();
  d.style.translate = `0 ${pull.dy}px`;
  d.style.setProperty('--pull', Math.min(1, pull.dy / innerHeight));
}, { passive: false });
export const endPull = e => {
  if (!pull) return;
  const d = $('dialog'), { on, dy, trail } = pull, [t0, y0] = trail[0], [t1, y1] = trail.at(-1);
  const v = (y1 - y0) / Math.max(1, t1 - t0);
  pull = null;
  if (!on) return;
  pulled = Date.now();
  d.classList.remove('pulling');
  if (e.type !== 'touchcancel' && (dy > innerHeight * 0.25 || v > 0.5 && dy > 40)) {
    // Carry on down from where the finger let go, then close.
    d.classList.add('dropping');
    d.style.translate = `0 ${innerHeight}px`;
    d.style.setProperty('--pull', 1);
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => d.close(), reduced() ? 0 : 200);
  } else {
    d.classList.add('springing');
    d.style.translate = '';
    d.style.removeProperty('--pull');
    setTimeout(() => d.classList.remove('springing'), 260);
  }
};
$('dialog').addEventListener('touchend', endPull);
$('dialog').addEventListener('touchcancel', endPull);
// While a window is open on a phone, a drag never moves the page behind it or pulls Chrome's refresh, unless it is
// scrolling something inside the window that has more to show.
$('dialog').addEventListener('touchmove', e => {
  if (!matchMedia('(max-width:700px)').matches || e.touches.length > 1) return;
  if (pull) return;
  const d = $('dialog');
  for (let el = e.target; el && el !== d.parentNode; el = el.parentNode) {
    if (el.nodeType !== 1) continue;
    const css = getComputedStyle(el);
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(css.overflowY)) return;
    // A row that scrolls sideways (More like this) keeps its own swipe.
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(css.overflowX)) return;
  }
  if (e.cancelable) e.preventDefault();
}, { passive: false });
// A pull that started on ✕, the heart or a link does not also press it.
$('dialog').addEventListener('click', e => { if (Date.now() - pulled < 350) { e.preventDefault(); e.stopPropagation(); } }, true);
// The question window closes with Escape, a press outside it, or the back gesture, taking its history entry with it.
$('ask').addEventListener('pointerdown', e => { $('ask').pressedOutside = e.target === $('ask') && !inside($('ask'), e); });
$('ask').addEventListener('click', e => { if ($('ask').pressedOutside && e.target === $('ask') && !inside($('ask'), e)) closeAsk(); });
$('ask').addEventListener('close', () => { if (history.state?.orrery === 'ask') { skipPop++; history.back(); } });
export const inside = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
$('dialog').addEventListener('close', () => {
  const d = $('dialog');
  d.classList.remove('pulling', 'dropping', 'springing');
  d.style.translate = '';
  d.style.removeProperty('--pull');
  // However the window closed, the history entry it added goes too, so the next back is not spent on nothing.
  if (history.state?.orrery === 'dialog') { skipPop++; history.back(); }
});

// Zooming is off. Android follows the viewport line in index.html and the touch-action rules in style.css; Safari on
// iPhone and iPad ignores both for pinches, so its pinch gesture is cancelled here, as is a trackpad pinch on a computer
// (which browsers send as a wheel with Ctrl held). Ctrl and + or − on a keyboard still zoom.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, e => { e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
addEventListener('wheel', e => { if (e.ctrlKey && e.cancelable) e.preventDefault(); }, { passive: false });
export const tick = () => refreshTmdb().then(() => sync()).then(refreshAnime);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
// While Orrery stays open, it checks once a minute whether five minutes have passed.
setInterval(() => { if (!document.hidden) { sync().then(refreshAnime); flushOutbox({ quiet: true }); flushTrakt({ quiet: true }); } }, 60e3);
export const redrawSky = startSky($('sky'));
// The phone's status bar follows the theme that is showing.
export const tint = () => document.querySelector('meta[name=theme-color]').content = (document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches ? '#fbf8f0' : '#10152b');
matchMedia('(prefers-color-scheme: light)').addEventListener('change', tint);
tint();
navigator.serviceWorker?.register('sw.js').catch(() => {});
// Tapping a new-episode alert while Orrery is open brings up that title, or Watching when the alert named several.
navigator.serviceWorker?.addEventListener('message', e => { if (e.data && 'open' in e.data) openFromAlert(e.data.open); });
export function openFromAlert(key) {
  if (key && state.entries[key]) return editor(key);
  if ($('dialog').open) closeDialog();
  Object.assign(filter, { status: 'CURRENT', list: '', favourite: false, upnext: false, friends: false, home: false });
  shown = 60;
  render();
}
// A new version of Orrery is saved in the background and used from the next start; this offers it now.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('Orrery has been updated.', [['Reload', () => location.reload()]]));
// An installed app is often brought back rather than opened again, so it looks for a new version on the way back too.
document.addEventListener('visibilitychange', () => { if (!document.hidden) navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}); });

try {
  await loadLibrary();
  // The Friends list is new: it shows once by itself, and can be turned off in Settings like the other extra lists.
  if (!state.friendsShown) { state.friendsShown = true; if (!state.showLists.includes('friends')) state.showLists = [...state.showLists, 'friends']; }
} catch {
  // Do not render an empty library that a later save would write over the real one.
  toast('Your library could not be read. Reload the page, and check that this browser allows storage.');
  throw new Error('storage unavailable');
}
render();
await finishSignIn();
await finishTraktSignIn();
// The back gesture starts from here: the list Orrery opened on.
{
  const { kind, status, list, favourite, upnext, friends, home } = filter;
  const left = new URLSearchParams(location.search);
  if (['do', 'list', 'open', 'share'].some(k => left.has(k))) history.replaceState(null, '', location.pathname + location.hash);
  // Orrery places the page itself. Left to the browser, stepping through these history entries (a swipe back to the
  // first list, a window closing) would also put the page back where it was scrolled then, so the titles jumped.
  history.scrollRestoration = 'manual';
  startView = { sig: viewOf(), filter: { kind, status, list, favourite, upnext, friends, home } };
  history.replaceState({ orrery: 'start' }, '');
  if (filter.query.trim()) trackView();
  if (launchAsk.get('do') === 'add') addDialog('');
  else if (launchAsk.get('do') === 'search') $('query').focus();
  else if (launchAsk.get('open')) openFromAlert(launchAsk.get('open'));
  // Shared from another app (Android's share menu, with Orrery installed from Chrome): search for what was shared.
  else if (launchAsk.has('share')) addDialog(sharedQuery({ title: launchAsk.get('title') || '', text: launchAsk.get('text') || '', url: launchAsk.get('url') || '' }));
}
// Once: Completed shows and seasons that an earlier Trakt sync set back to 0 episodes get their full count back, and
// go to Trakt dated the day you finished them.
if (!state.traktRepaired) {
  state.traktRepaired = true;
  for (const e of Object.values(state.entries)) if (e.source === 'tmdb' && e.kind === 'tv' && e.status === 'COMPLETED' && !e.progress && e.total) {
    state.entries[e.key] = { ...e, progress: e.total, editedAt: Date.now(), ...(e.trakt && { trakt: { ...e.trakt, fresh: true } }) };
    queueTrakt(e.key, 'save', state.entries[e.key]);
  }
  await persist();
  render();
}
// In January, last year's review is offered once.
{
  const last = new Date().getFullYear() - 1;
  if (new Date().getMonth() === 0 && state.reviewShown !== last && reviewYears(state.entries).includes(last)) {
    state.reviewShown = last;
    persist();
    setTimeout(() => toast(`Your ${last} in review is ready`, [['Open', () => reviewDialog(last)]]), 1500);
  }
}
tick();
