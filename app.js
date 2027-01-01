import { sharedQuery, mergeStates, animeTwins, yearReview, reviewYears, fold, KINDS, STATUSES, FORMATS, statusLabel, convertScore, showScore, newEntry, applyRules, mergeImport, missingFromAniList, compareTitles, watchOptions, watchRegion, animeSeason, mediaFromAniList, mediaFromTmdb, select, stats, stripTmdb, tmdbAge, needsRefresh, REFRESH_AFTER, EXPIRES_AFTER,
  anilistAiring, aniListInput, seasonEpisode, absoluteEpisode, seLabel, behind, nextAt, isUpNext } from './model.js';
import { importAniList, searchAniList, searchAniListBoth, searchTmdb, tmdbDetails, viewer, aniListAiring, saveToAniList, deleteFromAniList,
  setAniListFavourite, aniListSignInUrl, friendsFeed, stillOnAniList, aniListExtras, tmdbExtras, seasonAnime } from './api.js';
import { traktClientIdFrom, traktNotFound, historyTaken, historyBehind, traktSignInUrl, traktExchange, traktRefresh, traktRevoke, trakt, readTrakt, traktLibrary, traktView, fromTrakt, entryFromTrakt, entriesFromTrakt, traktSeasons, STATUS_LISTS, statusListKeys, statusListPlan, withStatusList, statusListBody, listKey as traktListKey, readList,
  traktChanges, traktRemoval, traktBody, TRAKT_SENDS, traktGroup, traktGroupsOf, traktLanded } from './trakt.js';
import { startSky } from './sky.js';
import { load, saveIfUnchanged } from './store.js';

const $ = id => document.getElementById(id);
const blank = () => ({ version: 1, entries: {}, deleted: {}, customLists: [], advancedScoring: [], scoreFormat: 'POINT_10', removedLists: [], username: '', lastSync: 0, autoSync: true, tmdbKey: '', view: 'grid',
  anilistClientId: '', anilistToken: '', anilistUserId: 0, anilistLists: null, pushChanges: true, outbox: {},
  // Trakt, for TV and movies: the app ID, the sign-in, and changes waiting to go.
  traktClientId: '', traktToken: null, traktUser: '', traktPush: true, traktSeasons: true, traktSplitDone: false, traktLists: {}, traktListKeys: {}, traktListLimit: null,
  // Anime that reached Orrery from Trakt as a TV show: shows left out of Trakt syncs, and copies you chose to keep.
  traktSkip: {}, twinsKept: {}, twinsSeen: 0,
  traktOutbox: {}, traktLastSync: 0, traktActivity: '',
  // New-episode alerts, and from when they count.
  episodeAlerts: false, episodeAlertsSince: 0,
  // Lists beyond the six statuses (All, Up next, Favourites, custom lists) show only once turned on in Settings.
  showLists: [],
  // Swiping pages between lists unless swipe actions on titles are turned on.
  swipeActions: false, swipeRight: 'next', swipeLeft: 'menu',
  // The editor's status as a slider, or as a dropdown menu.
  statusPicker: 'slider',
  // The country for where to watch; empty follows the browser's language.
  watchRegion: '' });
let state = blank();
const filter = { kind: '', status: '', list: '', favourite: false, upnext: false, friends: false, home: false, genres: [], year: '', country: '', query: '', sort: 'title', reverse: false };
let shown = 60, visible = [];
const VIEW = 'shelf-view';
const VIEWS = ['grid', 'compact', 'rows'];
const VIEW_NAMES = { grid: 'Grid', compact: 'Small grid', rows: 'List' };
const svg = d => `<svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${d}</svg>`;
const HEART = { off: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>', on: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' };
const VIEW_ICONS = {
  grid: svg('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  compact: svg([4, 10, 16].flatMap(y => [4, 10, 16].map(x => `<rect x="${x}" y="${y}" width="4.5" height="4.5" rx="1"/>`)).join('')),
  rows: svg('<rect x="4" y="5" width="16" height="3" rx="1.5"/><rect x="4" y="10.5" width="16" height="3" rx="1.5"/><rect x="4" y="16" width="16" height="3" rx="1.5"/>')
};
const PLURAL = { anime: 'Anime', manga: 'Manga', tv: 'TV', movie: 'Movies' };
// Each list keeps its own sort: what you are watching by what you touched last, what you finished by when, and the
// rest by the sort that was in use before lists had their own.
const SORT_DEFAULTS = { CURRENT: 'updated', REPEATING: 'updated', COMPLETED: 'completed' };
let sorts = {}, sortFallback = 'title', sortedList = null;
const listKey = (f = filter) => f.status || (f.list && `list:${f.list}`) || (f.favourite && 'favourites') || (f.upnext && 'upnext') || 'all';
const sortFor = key => sorts[key] || { sort: SORT_DEFAULTS[key] || sortFallback, reverse: false };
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
const launchAsk = new URLSearchParams(location.search);
if (launchAsk.get('list') === 'CURRENT') Object.assign(filter, { kind: '', status: 'CURRENT', list: '', favourite: false, upnext: false, friends: false, home: false, query: '' });

// Re-fetches ageing movie and TV details, and drops any that cannot be renewed in time.
let refreshing = false;
async function refreshTmdb() {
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

// All text from AniList and TMDB goes in as text nodes, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') || k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const toastBox = $('toast');
function toast(text, actions = []) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  ($('dialog').open && !$('dialog').classList.contains('closing') ? $('dialog') : document.body).append(toastBox);
  toastBox.replaceChildren(h('span', {}, text), ...actions.map(([label, run]) =>
    h('button', { type: 'button', onclick: () => { toastBox.hidden = true; run(); } }, label)));
  toastBox.hidden = !text;
  // Restart the slide-in, so each new message is noticed.
  toastBox.classList.remove('in');
  void toastBox.offsetWidth;
  toastBox.classList.add('in');
  clearTimeout(toast.timer);
  if (text) toast.timer = setTimeout(() => toastBox.hidden = true, actions.length ? 8000 : 5000);
}

// Asks the browser not to clear the library when it is short of space.
const keepStorage = () => navigator.storage?.persist?.().catch(() => {});

// ---- Saving, with more than one window open ----
// Orrery open in two windows (an installed app and a browser tab, say) used to undo one window's changes when the
// other saved. Now each save checks whether another window saved first; if so, this window's own changes are laid
// over that one's. Windows also tell each other when they save, so one left open catches up straight away.
let rev = 0, base = null, saving = Promise.resolve();
const windows = typeof BroadcastChannel === 'function' ? new BroadcastChannel('orrery-library') : null;
const snapshot = () => structuredClone(state);
// Takes in what another window saved, keeping anything here that is not saved yet. Returns whether anything here was.
function takeStored(stored) {
  const theirs = { ...blank(), ...stored };
  state = mergeStates(theirs, state, base);
  rev = stored?.rev || 0;
  base = structuredClone(theirs);
  return !sameState(state, base);
}
const sameState = (a, b) => JSON.stringify({ ...a, rev: 0 }) === JSON.stringify({ ...b, rev: 0 });
async function saveNow() {
  for (let tries = 0; tries < 5; tries++) {
    const got = await saveIfUnchanged(state, rev);
    if (got.rev !== undefined) { rev = state.rev = got.rev; base = snapshot(); windows?.postMessage(rev); return; }
    takeStored(got.stored);
    render();
  }
  throw new Error('Could not save');
}
const persist = () => (saving = saving.catch(() => {}).then(saveNow)).then(keepStorage)
  .catch(() => toast('Could not save. Your browser is blocking or has run out of storage. Back up to a file now.')).finally(syncMark);
// Another window saved: read what it saved and show it here.
async function catchUp() {
  if (!base) return;
  const stored = await load().catch(() => null);
  if (!stored || (stored.rev || 0) <= rev) return;
  const unsaved = takeStored(stored);
  render();
  syncMark();
  if (unsaved) persist();
}
windows?.addEventListener('message', ({ data }) => { if (typeof data === 'number' && data > rev) saving = saving.catch(() => {}).then(catchUp); });
// A window brought back to the front checks too, in case a message was missed while it slept.
document.addEventListener('visibilitychange', () => { if (!document.hidden && base) saving = saving.catch(() => {}).then(catchUp); });

// `keep` names dates you cleared on purpose, which stay empty instead of being filled in with today.
const keepEmpty = (entry, keep = []) => { for (const f of keep) entry[f] = ''; return entry; };
function change(key, patch, keep) {
  const before = state.entries[key];
  const after = keepEmpty(applyRules(before, { ...before, ...patch }), keep);
  after.updatedAt = after.editedAt = Date.now();
  state.entries[key] = after;
  queue(key, 'save', { fav: after.favourite !== before.favourite });
  persist();
  render();
}

function put(entry) {
  const was = state.entries[entry.key];
  state.entries[entry.key] = entry;
  delete state.deleted[entry.key];
  // Undoing a removal that has not reached AniList yet simply cancels it.
  if (state.traktOutbox[entry.key]?.op === 'delete') delete state.traktOutbox[entry.key];
  if (state.outbox[entry.key]?.op === 'delete') delete state.outbox[entry.key];
  else queue(entry.key, 'save', { fav: !!was && was.favourite !== entry.favourite || !was && entry.favourite });
  persist();
  render();
}

// A change made straight from a card, which can be taken back.
// What a +1 reached, in words: Episode 8 of 13, Chapter 40, or S2 E5 on a whole series.
function progressWords(e) {
  if (e.seasons && e.progress) {
    const p = seasonEpisode(e.seasons, e.progress), count = e.seasons.find(x => x.number === p.season)?.count;
    return `Season ${p.season}, episode ${p.episode}${count ? ` of ${count}` : ''}`;
  }
  return `${e.kind === 'manga' ? 'Chapter' : 'Episode'} ${e.progress}${e.total ? ` of ${e.total}` : ''}`;
}
function quick(key, patch, message) {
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
function quickMenu(key) {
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
}

// A movie or show you watched on Trakt asks first whether its Trakt watch history goes too, since Trakt cannot bring
// history back. Undoing an add (ask: false) removes it straight away.
function remove(key, { ask = true } = {}) {
  const e = state.entries[key];
  if (!e) return;
  const watched = traktOn() && state.traktPush && e.source === 'tmdb' && e.trakt && (e.trakt.ep || e.trakt.plays);
  if (ask && watched) return removeDialog(key);
  removeNow(key, false);
}

function removeDialog(key) {
  const e = state.entries[key];
  const what = e.kind === 'movie' ? 'this movie' : e.season !== null && e.season !== undefined ? `season ${e.season}` : 'every episode of this show';
  sheet(`Remove ${e.title}?`,
    h('p', { className: 'muted' }, `It is in your Trakt watch history. Clearing that history deletes your Trakt plays of ${what}, and Trakt cannot bring them back.`),
    h('div', { className: 'row wrap sheet-actions' },
      h('button', { className: 'danger', onclick: () => { closeDialog(); removeNow(key, true); } }, 'Remove and clear Trakt history'),
      h('button', { onclick: () => { closeDialog(); removeNow(key, false); } }, 'Remove, keep Trakt history'),
      h('button', { onclick: closeDialog }, 'Cancel')));
}

function removeNow(key, history) {
  const before = state.entries[key];
  delete state.entries[key];
  state.deleted[key] = Date.now();
  queue(key, 'delete', { entry: before, history });
  persist();
  render();
  // The removal waits ten seconds before it goes, so Undo stops it, history included.
  toast(signedIn() && state.pushChanges && before.source === 'anilist' ? `Removed ${before.title} here and from AniList`
    : history ? `Removed ${before.title} here and its watch history from Trakt`
    : traktOn() && before.trakt && (before.trakt.list || before.trakt.rating) ? `Removed ${before.title} here and from your Trakt watchlist and ratings` : `Removed ${before.title}`,
    [['Undo', () => put(before)]]);
}

function add(media, patch = {}, keep) {
  const base = newEntry({ ...media, scoreFormat: state.scoreFormat });
  const entry = keepEmpty(applyRules(base, { ...base, ...patch }), keep);
  entry.editedAt = Date.now();
  put(entry);
  return entry;
}

// ---- Sending changes to AniList ----
// Changes wait in an outbox that survives a reload, and go a moment later, so a run of +1 taps sends once.
// A removal waits out its Undo first. Nothing goes without a sign-in, and only anime and manga from AniList go.
const signedIn = () => !!state.anilistToken;
let flushing = false, flushTimer;
function queue(key, op, { entry, fav = false, history = false } = {}) {
  const e = op === 'delete' ? entry : state.entries[key];
  if (e?.source === 'tmdb') return queueTrakt(key, op, e, history);
  // A title removed on AniList is never sent back, or it would quietly reappear there.
  if (!signedIn() || !state.pushChanges || e?.source !== 'anilist' || e.goneFromAniList) return;
  state.outbox[key] = op === 'delete' ? { op, kind: e.kind, mediaId: e.id, listId: e.listId || null, at: Date.now() }
    : { op, fav: !!(state.outbox[key]?.fav || fav) };
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flushOutbox(), op === 'delete' ? 10e3 : 2e3);
}

// A change AniList turns down three times (it answered, and the answer was not about the connection, the sign-in or
// sending too fast) is set aside: it stops being tried every minute, and Settings shows it with AniList's reason, to
// try again or drop. Sync now tries set-aside changes once more. Editing the title again gives it a fresh start.
const REFUSALS = 3;
const refused = error => error.status && error.status !== 429 && error.status < 500 && !error.signedOut;
const stuckChanges = () => Object.entries(state.outbox).filter(([, job]) => job.stuck);
async function flushOutbox({ quiet = false, retry = false } = {}) {
  if (flushing || !signedIn() || !Object.keys(state.outbox).length) return true;
  flushing = true;
  syncMark();
  let failed = 0, later = false;
  for (const [key, job] of Object.entries(state.outbox)) {
    if (job.op === 'delete' && Date.now() - job.at < 9e3) { later = true; continue; }
    if (job.stuck && !retry) continue;
    try {
      if (job.op === 'delete') await deleteFromAniList(state.anilistToken, state.anilistUserId, job.mediaId, job.listId);
      else if (state.entries[key]) {
        const e = state.entries[key];
        const listId = await saveToAniList(state.anilistToken, aniListInput(e, state.anilistLists?.[e.kind]));
        if (state.entries[key]) state.entries[key].listId = listId;
        if (job.fav) await setAniListFavourite(state.anilistToken, e.kind, e.id, e.favourite);
      }
      if (state.outbox[key] === job) delete state.outbox[key];
    } catch (error) {
      failed++;
      if (error.signedOut) { flushing = false; signOut('Your AniList sign-in has ended. Sign in again in Settings to keep sending changes.'); return false; }
      // What went wrong stays with the change, for Settings.
      if (state.outbox[key] === job) {
        const tries = refused(error) ? (job.tries || 0) + 1 : job.tries || 0;
        state.outbox[key] = { ...job, error: error.message, failedAt: Date.now(), tries, stuck: tries >= REFUSALS };
      }
    }
  }
  flushing = false;
  if (later) { clearTimeout(flushTimer); flushTimer = setTimeout(() => flushOutbox(), 10e3); }
  await persist();
  if (failed && !quiet) toast(`Could not send ${failed} change${failed === 1 ? '' : 's'} to AniList. Orrery will try again.`);
  return !failed;
}

function signIn(clientId = state.anilistClientId) {
  if (!clientId) return settings();
  location.href = aniListSignInUrl(clientId);
}

function signOut(message) {
  state.anilistToken = '';
  persist();
  render();
  if (message) toast(message);
}

// AniList sends the sign-in back in the page address after #. It is read once, then taken out of the address.
async function finishSignIn() {
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get('access_token'), refused = params.get('error');
  if (!token && !refused) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (refused) return toast('AniList sign-in was cancelled.');
  try {
    const me = await viewer(token);
    Object.assign(state, { anilistToken: token, anilistUserId: me.id, username: me.name });
    await persist();
    toast(`Signed in to AniList as ${me.name}`);
    await sync({ manual: true });
  } catch (error) {
    toast(`AniList sign-in did not work: ${error.message}`);
  }
}

// ---- Trakt, for TV and movies ----
// Changes to movies and shows wait in their own outbox, like AniList's, and go a moment later in a few requests.
const traktOn = () => !!state.traktToken?.access;
const traktRedirect = () => location.origin + location.pathname;
let traktFlushing = false, traktTimer;
const TRAKT_GROUP_WORDS = { history: 'watch history', rating: 'ratings', list: 'watchlist', drop: 'dropped shows' };
function queueTrakt(key, op, e, history = false) {
  if (!traktOn() || !state.traktPush) return;
  // A removal takes the title off Trakt's watchlist and ratings; what you watched stays in your Trakt history.
  if (op === 'delete') {
    if (!e.trakt || !(e.trakt.list || e.trakt.rating || history)) { delete state.traktOutbox[key]; return; }
    // Watch history goes only when you chose it in the removal window.
    state.traktOutbox[key] = { op, kind: e.kind, id: e.id, season: e.season ?? null, snap: e.trakt, history: history === true, at: Date.now() };
  } else state.traktOutbox[key] = { op };
  if (Object.keys(STATUS_LISTS).some(statusListOn)) statusListsSoon();
  clearTimeout(traktTimer);
  traktTimer = setTimeout(() => flushTrakt(), op === 'delete' ? 10e3 : 2e3);
}

// The sign-in lasts a week; it is renewed a day before it ends. A refused renewal ends the sign-in.
async function traktAccess() {
  const t = state.traktToken;
  if (!t?.access) throw Object.assign(new Error('Not signed in to Trakt.'), { signedOut: true });
  if (t.refresh && t.expiresAt - Date.now() < 864e5) {
    try { state.traktToken = await traktRefresh(state.traktClientId, traktRedirect(), t.refresh); await persist(); }
    catch (error) { if (error.signedOut || t.expiresAt < Date.now()) throw Object.assign(error, { signedOut: true }); }
  }
  return state.traktToken.access;
}
const traktCall = async (method, path, body) => trakt(state.traktClientId, await traktAccess(), method, path, body);

// ---- Paused and Dropped through private Trakt lists, each turned on in Settings → Trakt ----
const statusListOn = name => traktOn() && !!state.traktLists?.[name]?.on && !!state.traktLists[name].id;
// A title whose status stays on this device: Paused, or Dropped where Trakt's own drop (whole shows only) does not reach.
function staysHere(e) {
  if (!traktOn() || e.source !== 'tmdb' || (e.kind !== 'tv' && e.kind !== 'movie')) return null;
  if (e.status === 'PAUSED' && !statusListOn('paused')) return 'paused';
  if (e.status === 'DROPPED' && !statusListOn('dropped') && (e.kind === 'movie' || (e.season !== null && e.season !== undefined))) return 'dropped';
  return null;
}
const STAYS_WORDS = {
  paused: 'Paused stays on this device. Turn on Sync Paused in Settings → Trakt to see it on your other devices.',
  dropped: 'Dropped stays on this device for movies and single seasons. Turn on Sync Dropped in Settings → Trakt to see it on your other devices.'
};
let listsBusy = false;
// Takes what changed on the lists into titles here and sends what changed here. `fresh` reads the lists from Trakt;
// otherwise what they held at the last read is used, since nothing on Trakt has changed since.
async function syncStatusLists(fresh = false) {
  if (listsBusy || !traktOn()) return;
  listsBusy = true;
  try {
    for (const name of Object.keys(STATUS_LISTS)) {
      if (!statusListOn(name)) continue;
      const { id } = state.traktLists[name], { label } = STATUS_LISTS[name];
      let keys;
      if (fresh || !state.traktListKeys?.[name]) {
        try { keys = statusListKeys(await readList(path => traktCall('GET', path), id)); }
        catch (error) {
          if (error.status !== 404) throw error;
          state.traktLists = { ...state.traktLists, [name]: { on: false, id: null } };
          state.traktLastError = { at: Date.now(), message: `Your “${STATUS_LISTS[name].name}” list is gone from Trakt, so Sync ${label} is off.` };
          continue;
        }
      } else keys = new Set(state.traktListKeys[name]);
      const entries = Object.values(state.entries).filter(e => e.source === 'tmdb' && (e.kind === 'tv' || e.kind === 'movie'));
      const plan = statusListPlan(entries, name, keys);
      for (const [key, on] of plan.take) state.entries[key] = withStatusList(state.entries[key], name, on);
      const sent = new Set();
      for (const [list, path] of [[plan.add, `/users/me/lists/${id}/items`], [plan.remove, `/users/me/lists/${id}/items/remove`]]) {
        if (!list.length) continue;
        try {
          await traktCall('POST', path, statusListBody(list));
          for (const e of list) { list === plan.add ? keys.add(traktListKey(e)) : keys.delete(traktListKey(e)); sent.add(e.key); }
        } catch (error) {
          if (error.status !== 420) throw error;
          state.traktLastError = { at: Date.now(), message: `Your “${STATUS_LISTS[name].name}” list on Trakt is full, so some ${label} titles were not added. Trakt VIP raises the limit.` };
        }
      }
      const unsent = new Set([...plan.add, ...plan.remove].map(e => e.key).filter(k => !sent.has(k)));
      for (const [key, final] of plan.snap) if (!unsent.has(key) && state.entries[key])
        state.entries[key] = { ...state.entries[key], traktLists: { ...state.entries[key].traktLists, [name]: final } };
      state.traktListKeys = { ...state.traktListKeys, [name]: [...keys] };
    }
  } finally { listsBusy = false; }
}
let listsTimer = null;
const statusListsSoon = () => { clearTimeout(listsTimer); listsTimer = setTimeout(() => syncStatusLists().then(persist).catch(() => {}), 4e3); };

// Turning one on finds Orrery's list on your Trakt account, or makes it (private), then syncs it in full.
async function setStatusList(name, on) {
  const { label } = STATUS_LISTS[name];
  for (const e of Object.values(state.entries)) if (e.traktLists && name in e.traktLists) {
    const { [name]: _, ...rest } = e.traktLists;
    state.entries[e.key] = { ...e, traktLists: rest };
  }
  const { [name]: __, ...cache } = state.traktListKeys || {};
  state.traktListKeys = cache;
  if (!on) { state.traktLists = { ...state.traktLists, [name]: { ...state.traktLists?.[name], on: false } }; await persist(); render(); return true; }
  try {
    const settings = await traktCall('GET', '/users/settings').catch(() => null);
    if (settings?.limits?.list) state.traktListLimit = settings.limits.list;
    const lists = await traktCall('GET', '/users/me/lists') || [];
    let list = lists.find(l => l.name === STATUS_LISTS[name].name);
    if (!list) list = await traktCall('POST', '/users/me/lists', { name: STATUS_LISTS[name].name, privacy: 'private', allow_comments: false,
      description: `Kept by Orrery so your ${label} titles show up on all your devices. Orrery adds and removes titles here.` });
    if (!list?.ids?.trakt) throw new Error('Trakt did not say which list it made.');
    state.traktLists = { ...state.traktLists, [name]: { on: true, id: list.ids.trakt } };
    await syncStatusLists(true);
    await persist();
    render();
    toast(`${label} now syncs through your private “${STATUS_LISTS[name].name}” list on Trakt.`);
    return true;
  } catch (error) {
    state.traktLists = { ...state.traktLists, [name]: { ...state.traktLists?.[name], on: false } };
    await persist();
    toast(error.status === 420 ? `Trakt has no room for another list on your account${state.traktListLimit ? ` (it allows ${state.traktListLimit.count})` : ''}, so ${label} was not turned on. Removing a list on Trakt or Trakt VIP makes room.`
      : `Could not turn on Sync ${label}: ${error.message}`);
    return false;
  }
}

async function flushTrakt({ quiet = false } = {}) {
  if (traktFlushing || !traktOn() || !Object.keys(state.traktOutbox).length) return true;
  traktFlushing = true;
  syncMark();
  const jobs = [], parts = Object.fromEntries(TRAKT_SENDS.map(([k]) => [k, []]));
  let later = false;
  for (const [key, job] of Object.entries(state.traktOutbox)) {
    if (job.op === 'delete' && Date.now() - job.at < 9e3) { later = true; continue; }
    const e = state.entries[key];
    let out, next = null, wait = false;
    if (job.op === 'delete') out = traktRemoval(job);
    else if (e?.source === 'tmdb') ({ out, next, wait } = traktChanges(e, e.trakt));
    else { delete state.traktOutbox[key]; continue; }
    for (const k in out) parts[k].push(...out[k]);
    jobs.push({ key, job, next, wait, groups: traktGroupsOf(out) });
  }
  let ok = true;
  // Each group (watch history, ratings, watchlist, dropped) goes on its own. One Trakt turns down, for example a
  // watchlist at a free account's limit, is tried again on the next sync, while the others still go and are kept as
  // sent. Without a connection, or without a sign-in, nothing more is tried this time.
  const failed = new Map();
  let stop = null;
  try {
    let first = true;
    const answers = [];
    let historyAnswer, answerText = '';
    for (const [part, path] of TRAKT_SENDS) {
      const group = traktGroup(part);
      if (!parts[part].length || failed.has(group)) continue;
      if (stop) { failed.set(group, stop); continue; }
      // Trakt takes about one change a second.
      if (!first) await new Promise(r => setTimeout(r, 1100));
      first = false;
      try {
        const answer = await traktCall('POST', path, traktBody(parts[part]));
        answers.push(answer);
        if (part === 'history') { historyAnswer = answer; answerText = JSON.stringify(answer ?? null).slice(0, 1500); }
      } catch (error) {
        failed.set(group, error);
        if (error.signedOut || !error.status) stop = error;
      }
    }
    // A title Trakt could not find keeps its old record, so nothing here is changed to match a send that went nowhere.
    const missing = traktNotFound(answers);
    // Plays of titles Trakt could not find are not expected to be added.
    const taken = parts.history.length && !failed.has('history') ? historyTaken(parts.history.filter(p => !missing.has(`${p.type === 'movie' ? 'movie' : 'tv'}:${p.ids.tmdb}`)), historyAnswer) : null;
    const gaveUp = new Set(failed.keys());
    // Watch history Trakt did not add all of is not counted as sent: the record keeps Trakt's old count, so Settings
    // can offer to send it again, and Trakt's answer is kept to show why.
    const notLanded = new Set(gaveUp);
    if (taken?.short) notLanded.add('history');
    let lost = 0;
    for (const { key, job, next, wait, groups } of jobs) {
      const e = state.entries[key];
      const gone = e && missing.has(`${e.kind}:${e.id}`);
      const stuck = [...groups].some(g => gaveUp.has(g));
      if (gone) { lost++; state.entries[key] = { ...e, traktNotFound: Date.now() }; }
      // The record keeps what reached Trakt, and only that, so the next send repeats only what failed.
      else if (next && e) { const { traktNotFound: _, ...rest } = e; state.entries[key] = { ...rest, trakt: { ...traktLanded(e.trakt, next, notLanded), at: Date.now() } }; }
      // A whole series waits for its seasons; TMDB is asked for them so its episodes can go on the next try.
      if (wait && e && !e.seasons && !gone) state.entries[key] = { ...state.entries[key], needsDetails: true };
      if (state.traktOutbox[key] === job && (!wait || gone) && !stuck) delete state.traktOutbox[key];
    }
    if (parts.history.length && !gaveUp.has('history')) state.traktLastSend = { at: Date.now(), ...taken, missing: lost, answer: taken?.short ? answerText : '' };
    // A limit Trakt reported stays in Settings until that group goes through.
    const limited = [...failed].filter(([, error]) => error.status === 420).map(([g]) => g);
    const newLimit = limited.filter(g => !(state.traktLimit?.groups || []).includes(g));
    const cleared = Object.keys(parts).filter(p => parts[p].length && !gaveUp.has(traktGroup(p))).map(traktGroup);
    const still = (state.traktLimit?.groups || []).filter(g => !cleared.includes(g));
    state.traktLimit = limited.length || still.length ? { at: limited.length ? Date.now() : state.traktLimit.at, groups: [...new Set([...still, ...limited])] } : null;
    if (jobs.some(j => j.wait)) refreshTmdb();
    if (lost && !quiet) toast(`Trakt could not find ${lost} title${lost === 1 ? '' : 's'} by TMDB number, so ${lost === 1 ? 'it was' : 'they were'} not changed on Trakt.`);
    if (stop?.signedOut) { traktFlushing = false; await persist(); traktSignOut('Your Trakt sign-in has ended. Sign in again in Settings to keep syncing.'); return false; }
    if (failed.size) {
      ok = false;
      const error = stop || [...failed.values()][0];
      if (newLimit.length && !stop) toast(`Trakt turned down changes to your ${limited.map(g => TRAKT_GROUP_WORDS[g]).join(' and ')}: ${error.message} Everything else went through.`);
      else if (!quiet) toast(`Could not send ${stop ? 'changes' : `changes to your ${[...failed.keys()].map(g => TRAKT_GROUP_WORDS[g]).join(' and ')}`} to Trakt: ${error.message} Orrery will try again.`);
    }
  } catch (error) {
    ok = false;
    if (!quiet) toast(`Could not send changes to Trakt: ${error.message} Orrery will try again.`);
  }
  traktFlushing = false;
  if (later) { clearTimeout(traktTimer); traktTimer = setTimeout(() => flushTrakt(), 10e3); }
  await persist();
  return ok;
}

// Reads your Trakt account and takes in what changed there since the last sync. Titles on Trakt that are not here
// are added, except anime, which comes from AniList. Returns how many titles were added and changed.
async function pullTrakt({ full = false } = {}) {
  const activity = await traktCall('GET', '/sync/last_activities');
  const mark = JSON.stringify(activity?.all ?? activity);
  // Trakt says when anything in your account last changed, so an unchanged account needs no full read by itself.
  // Sync now always reads everything, so a device that missed something catches up.
  if (!full && mark === state.traktActivity && state.traktLastSync) { await syncStatusLists(); state.traktLastSync = Date.now(); return { added: 0, changed: 0 }; }
  const items = traktLibrary(await readTrakt(path => traktCall('GET', path)));
  const count = { added: 0, changed: 0 };
  const matched = new Set();
  const linked = Object.values(state.entries).filter(e => e.source === 'tmdb' && (e.kind === 'tv' || e.kind === 'movie'));
  // An empty answer while titles here were on Trakt is more likely a fault on Trakt's side than a cleared account.
  if (!items.size && linked.some(e => e.trakt && (e.trakt.ep || e.trakt.list || e.trakt.rating))) throw new Error('Trakt sent back an empty library, so nothing was changed here.');
  for (let e of linked) {
    const it = items.get(`${e.kind}:${e.id}`);
    if (it) matched.add(`${e.kind}:${e.id}`);
    // What this full read showed of the title's watch history, so Settings can tell when it did not reach Trakt.
    const seen = traktView(it, e);
    state.entries[e.key] = { ...state.entries[e.key], traktSeen: { ep: seen.ep, plays: seen.plays, at: Date.now() } };
    // A title Trakt sent nothing about is left as it is: a short or late answer must never undo what is here.
    if (!it) continue;
    const view = seen;
    e = state.entries[e.key];
    const pending = !!state.traktOutbox[e.key];
    const { entry, take, push } = fromTrakt(e, view, e.trakt, { pending });
    const { at, ...snap } = view;
    // A first match that leaves Trakt behind sends the rest dated by when you finished, not today.
    const fresh = e.trakt ? e.trakt.fresh : push || undefined;
    state.entries[e.key] = { ...entry, trakt: { ...snap, rep: e.trakt?.rep, ...(fresh && { fresh }), at: Date.now() } };
    if (take.length) count.changed++;
    if (push && !pending) queueTrakt(e.key, 'save', state.entries[e.key]);
  }
  // What this read found, kept for Settings, so a title missing on one device can be explained there.
  const report = { at: Date.now(), shows: 0, movies: 0, added: 0, anime: 0, removedHere: 0, here: matched.size, fromHistory: 0 };
  for (const it of items.values()) if (it.plays || it.seasons.size || it.list || it.drop) report[it.kind === 'movie' ? 'movies' : 'shows']++;
  for (const it of items.values()) if (it.fromHistory) report.fromHistory++;
  for (const [id, it] of items) {
    if (matched.has(id)) continue;
    // Only what you watched, have on your watchlist or dropped; a rating alone does not add a title.
    if (!it.plays && !it.seasons.size && !it.list && !it.drop) continue;
    if (it.anime || state.traktSkip?.[id]) { report.anime++; continue; }
    const made = entriesFromTrakt(it, state.scoreFormat, { perSeason: state.traktSeasons !== false });
    if (made.every(e => state.deleted[e.key] >= it.at) || state.deleted[`tmdb:${it.kind}:${it.id}`] >= it.at) { report.removedHere++; continue; }
    for (const e of made) if (!(state.deleted[e.key] >= it.at)) state.entries[e.key] = e;
    count.added++;
  }
  // Once: shows an earlier read brought in from Trakt as one title, and not touched here since, are split into
  // seasons the same way, so this device matches one where each season was added on its own.
  let details = false;
  if (state.traktSeasons !== false && !state.traktSplitDone) {
    for (const e of Object.values(state.entries)) {
      if (e.source !== 'tmdb' || e.kind !== 'tv' || e.season !== null || e.editedAt || state.traktOutbox[e.key]) continue;
      const it = items.get(`tv:${e.id}`);
      if (!it || !(e.fromTrakt || e.addedAt === it.at || e.addedAt === e.updatedAt)) continue;
      const made = entriesFromTrakt(it, state.scoreFormat);
      // One title still: look at it again once TMDB answers, so a show you finished between seasons is Completed.
      if (made.length < 2) { if (e.status === 'CURRENT') { state.entries[e.key] = { ...state.entries[e.key], needsDetails: true }; details = true; } continue; }
      if (made.some(m => state.entries[m.key])) continue;
      delete state.entries[e.key];
      for (const m of made) state.entries[m.key] = m;
      report.split = (report.split || 0) + 1;
      details = true;
    }
    state.traktSplitDone = true;
  }
  report.added = count.added;
  Object.assign(state, { traktActivity: mark, traktLastSync: Date.now(), traktLastPull: report, traktLastError: null });
  await syncStatusLists(true);
  if (count.added || details) refreshTmdb();
  return count;
}

async function traktSignIn(clientId) {
  const { url, verifier, state: check } = await traktSignInUrl(clientId, traktRedirect());
  localStorage.setItem('orrery-trakt-signin', JSON.stringify({ verifier, check, clientId, redirect: traktRedirect() }));
  location.href = url;
}

function traktSignOut(message, revoke = false) {
  if (revoke && state.traktToken?.access) traktRevoke(state.traktClientId, state.traktToken.access);
  Object.assign(state, { traktToken: null, traktOutbox: {}, traktActivity: '' });
  persist();
  render();
  if (message) toast(message);
}

// Trakt sends the sign-in back as ?code= in the page address, with the check Orrery sent. It is read once.
async function finishTraktSignIn() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code'), refused = params.get('error');
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('orrery-trakt-signin')); } catch { /* no sign-in started here */ }
  if (!saved || !code && !refused) return;
  localStorage.removeItem('orrery-trakt-signin');
  history.replaceState(null, '', location.pathname + location.hash);
  if (refused) return toast('Trakt sign-in was cancelled.');
  if (params.get('state') !== saved.check) return toast('That Trakt sign-in did not come from this page. Try again from Settings.');
  try {
    state.traktToken = await traktExchange(saved.clientId, saved.redirect, code, saved.verifier);
    state.traktClientId = saved.clientId;
    const me = await traktCall('GET', '/users/settings');
    state.traktUser = me?.user?.username || me?.user?.name || '';
    Object.assign(state, { traktActivity: '', traktLastSync: 0 });
    await persist();
    toast(`Signed in to Trakt${state.traktUser ? ` as ${state.traktUser}` : ''}`);
    await sync({ manual: true });
  } catch (error) {
    state.traktToken = null;
    await persist();
    toast(`Trakt sign-in did not work: ${error.message}`);
  }
}

// Movies and shows here that Trakt has never had, sent once on request with the dates you finished them.
const unsentToTrakt = () => Object.values(state.entries).filter(e => e.source === 'tmdb' && !e.trakt
  && (e.progress || e.score || e.status === 'PLANNING' || e.status === 'COMPLETED' || e.status === 'DROPPED' && e.kind === 'tv'));
// Titles whose watch history did not reach Trakt go again, from what Trakt last showed, dated the day you finished them.
async function resendHistory() {
  const list = historyBehind(Object.values(state.entries));
  if (!list.length) return toast('Trakt already shows everything watched here.');
  const ok = await ask(`Send the watch history of ${list.length} title${list.length === 1 ? '' : 's'} to Trakt again?`, 'Episodes and movies Trakt does not show go into your Trakt history, dated the day you finished each title where there is one.', 'Send again');
  if (ok === false) settings();
  if (!ok) return;
  for (const e of list) {
    state.entries[e.key] = { ...e, trakt: { ...e.trakt, ep: e.traktSeen.ep, plays: e.traktSeen.plays, fresh: true } };
    queueTrakt(e.key, 'save', state.entries[e.key]);
  }
  flushTrakt().then(() => {
    const last = state.traktLastSend;
    toast(last && !last.short ? `Trakt has ${last.episodes} episode${last.episodes === 1 ? '' : 's'} and ${last.movies} movie${last.movies === 1 ? '' : 's'}` : 'Trakt did not add all of it. Settings → Trakt shows Trakt’s answer.');
    if ($('dialog').open) settings();
  });
}

async function sendAllToTrakt() {
  const list = unsentToTrakt();
  if (!list.length) return toast('Every movie and show here is already on Trakt.');
  const ok = await ask(`Send ${list.length} movie${list.length === 1 ? '' : 's'} and show${list.length === 1 ? '' : 's'} to Trakt?`,
    'Watched episodes and movies go into your Trakt history, with the date you finished them where there is one, and Planning goes on your watchlist.', 'Send to Trakt');
  if (ok === false) settings();
  if (!ok) return;
  for (const e of list) queueTrakt(e.key, 'save', e);
  flushTrakt().then(ok => toast(ok ? `Sent ${list.length} title${list.length === 1 ? '' : 's'} to Trakt` : 'Some titles could not be sent to Trakt yet. Orrery will try again.'));
}

// Air dates for anime still coming out, including ones added here that are not on your AniList.
let airingChecked = 0;
async function refreshAnime() {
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
const POSTER_SIZES = { grid: '(max-width:700px) 50vw, 200px', compact: '(max-width:700px) 33vw, 130px' };
function posterSet(url) {
  const ani = url.match(/\/cover\/(medium|large)\//);
  if (ani) return `${url} ${ani[1] === 'large' ? 230 : 100}w, ${url.replace(ani[0], '/cover/extraLarge/')} 460w`;
  const tmdb = url.match(/\/t\/p\/w(\d+)\//);
  if (tmdb && Number(tmdb[1]) < 500) return `${url} ${tmdb[1]}w, ${url.replace(tmdb[0], '/t/p/w500/')} 500w`;
  return '';
}
const cover = (e, sizes) => {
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
const scoreText = e => showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat);
// A whole series reads as the last episode seen, S2 E5; the bar under it shows how far through the series that is.
const progressText = e => e.kind === 'movie' ? '' : e.seasons && e.progress ? seLabel(seasonEpisode(e.seasons, e.progress)) : `${e.progress} / ${e.total || '?'}`;
const day = (time, withTime) => new Date(time).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...withTime && { hour: 'numeric', minute: '2-digit' } });
// The next episode, or how many are out that you have not seen.
// The next episode's date, wherever the title shows, for anything not finished.
function nextText(e) {
  const at = nextAt(e);
  if (!at || at < Date.now() - 864e5 || e.status === 'COMPLETED') return '';
  const which = e.seasons && e.next.season ? `S${e.next.season} E${e.next.seasonEpisode}` : `Ep ${e.next.episode}`;
  return `${which} · ${day(at, e.next.at)}`;
}

// The card's own button: +1 while watching, Start when planned, Watched for a movie.
function cardAction(e) {
  const going = ['CURRENT', 'REPEATING'].includes(e.status);
  // A movie is one sitting, so it is marked watched rather than counted up.
  return e.kind === 'movie' ? (e.status !== 'COMPLETED' && e.status !== 'DROPPED' ? ['Watched', `Mark ${e.title} watched`, { status: 'COMPLETED' }] : null)
    : going && (!e.total || e.progress < e.total) ? ['+1', `Add one to ${e.title}`, { progress: e.progress + 1 }]
    : e.status === 'PLANNING' ? ['Start', `Start ${e.title}`, { status: 'CURRENT' }] : null;
}
// Swiping right does the card's action, or picks a finished or paused title back up.
const swipeAction = e => cardAction(e)
  || (e.status === 'COMPLETED' ? ['Rewatch', `Start ${e.title} again`, { status: 'REPEATING' }]
  : ['PAUSED', 'DROPPED'].includes(e.status) ? ['Resume', `Resume ${e.title}`, { status: 'CURRENT' }] : null);

let bumped = '';
// A card already drawn is reused while its title, the score format and the day stay the same, so a +1, a sync or
// a list switch builds only the cards that changed instead of every card on the screen.
const drawn = new Map();
function cardFor(e) {
  const stamp = `${e.updatedAt}|${state.scoreFormat}|${state.view}|${new Date().toDateString()}`;
  const had = drawn.get(e.key);
  if (had && had.e === e && had.stamp === stamp && bumped !== e.key) { had.el.classList.remove('bump'); return had.el; }
  const el = card(e);
  drawn.set(e.key, { e, stamp, el });
  return el;
}
function card(e) {
  const action = cardAction(e);
  const score = scoreText(e);
  const bump = bumped === e.key;
  if (bump) bumped = '';
  // A tap anywhere on the card opens the editor, except on its own +1 button. Swipes and holds never count as taps.
  return h('article', { className: `card ${e.status.toLowerCase()}${bump ? ' bump' : ''}`, 'data-key': e.key,
    onclick: ev => { if (!ev.target.closest('.step, .heart-btn')) editor(e.key); },
    oncontextmenu: ev => { ev.preventDefault(); if (!$('dialog').open) quickMenu(e.key); } },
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

const options = (values, current) => values.map(([value, label]) => h('option', { value, selected: String(value) === String(current) }, label));
const distinct = field => [...new Set(Object.values(state.entries).map(e => e[field]).filter(Boolean))].sort();

// Switching lists, kinds or views slides the titles across instead of jumping. `way` is the direction
// of a swipe: -1 brings the next list in from the right, 1 the previous one from the left.
let slideWay = 0, centerList = false;

// ---- The list highlight ----
// One highlight sits behind the list buttons and glides between them, so during a swipe it can sit part
// of the way between two lists, exactly as far as the page has moved.
let pillAt = null;
const rectOf = b => b && { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
const mix = (a, b, p) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p });
const scrollFor = b => {
  if (!b) return 0;
  const row = $('lists');
  return Math.max(0, Math.min(row.scrollWidth - row.clientWidth, b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2));
};
// Page, highlight, label colours and the row's scroll all settle with this one curve and duration.
const SNAP_MS = 260, SNAP = `${SNAP_MS}ms cubic-bezier(.2,.8,.2,1)`;
const ease = (() => {
  // cubic-bezier(.2,.8,.2,1), solved for x by Newton's method, so scripted motion matches the CSS.
  const [x1, y1, x2, y2] = [.2, .8, .2, 1];
  const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  const slope = (a, b, t) => 3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t;
  return x => { let t = x; for (let i = 0; i < 6; i++) t -= (at(x1, x2, t) - x) / (slope(x1, x2, t) || 1); return at(y1, y2, Math.min(1, Math.max(0, t))); };
})();
// Scrolls the list row along the same curve as everything else, instead of the browser's own smooth scroll.
let scrollTween = 0;
function scrollRow(to, animate) {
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
function placePill(r, animate) {
  const row = $('lists');
  let el = row.querySelector('.pill');
  if (!el) row.prepend(el = h('span', { className: 'pill', 'aria-hidden': 'true' }));
  const W = row.scrollWidth, H = row.scrollHeight;
  if (el.dataset.size !== `${W}x${H}`) { el.style.width = `${W}px`; el.style.height = `${H}px`; el.dataset.size = `${W}x${H}`; }
  el.style.transition = animate && !reduced() ? `clip-path ${SNAP}` : 'none';
  el.style.clipPath = `inset(${r.y}px ${W - r.x - r.w}px ${H - r.y - r.h}px ${r.x}px round 99px)`;
}
// Label colours run from plain (0) to lit (1) through --lit, so they can sit part of the way during a swipe.
const lightLabels = (pairs, animate) => {
  $('lists').classList.toggle('settling', !!animate && !reduced());
  for (const [b, v] of pairs) if (b) b.style.setProperty('--lit', v);
};

// Genres, year and country in one window, opened from the button beside the search.
function filtersSheet() {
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
  sheet('Genres and filters',
    genres.length ? chips : h('p', { className: 'muted' }, 'Genres appear here once your list has titles.'),
    h('div', { className: 'filter-selects' }, year, country),
    h('div', { className: 'row sheet-actions' },
      h('button', { onclick: () => { Object.assign(filter, { genres: [], year: '', country: '' }); apply(); filtersSheet(); } }, 'Clear filters'),
      h('button', { className: 'primary', onclick: closeDialog }, 'Done')));
}
function slide(update, way = slideWay) {
  slideWay = 0;
  if (!document.startViewTransition || reduced()) return update();
  document.documentElement.dataset.slide = way < 0 ? 'left' : way > 0 ? 'right' : 'fade';
  document.startViewTransition(update).finished.finally(() => delete document.documentElement.dataset.slide);
}

// ---- Friends: the AniList feed of the people you follow, read only ----
const feed = { items: [], page: 0, more: true, loading: false, at: 0, error: '', kind: null };
const FEED_TYPES = { anime: ['ANIME_LIST', 'TEXT'], manga: ['MANGA_LIST', 'TEXT'], '': ['ANIME_LIST', 'MANGA_LIST', 'TEXT'] };
async function loadFeed(reset) {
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
function feedBar() {
  $('feedBar').hidden = !filter.friends;
  if (!filter.friends) return;
  $('feedStatus').textContent = !signedIn() ? '' : feed.loading ? 'Updating…' : feed.at ? `Updated ${ago(feed.at)}` : '';
  $('feedRefresh').hidden = !signedIn() || !FEED_TYPES[filter.kind];
  $('feedRefresh').disabled = feed.loading;
}
$('feedRefresh').onclick = () => loadFeed(true);
const showFeed = () => {
  feedBar();
  if (pending) return;
  if (filter.friends && $('results').classList.contains('feed')) $('results').replaceChildren(...feedView());
  else if (filter.home && $('results').classList.contains('home')) $('results').querySelector('.home-feed')?.replaceChildren(...feedView());
};
// The computer home page: your friends on the left; on the right what you are watching, then the next episodes
// of titles you plan to watch, soonest first.
const HOME_ROWS = 5;
const homeOpen = { watching: false, soon: false };
function homeView() {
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
const postText = text => (text || '').replace(/img\d*%?\(([^)]*)\)/gi, '').replace(/(youtube|webm)\(([^)]*)\)/gi, '').replace(/~!([\s\S]*?)!~/g, '[spoiler]')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/[_*~#>`]{1,3}/g, '')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim();
// A title in the feed opens in the editor: to change it if it is on your list, or to add it.
function openFeedMedia(m) {
  const media = mediaFromAniList(m);
  if (state.entries[media.key]) editor(media.key);
  else editor(media.key, null, newEntry({ ...media, scoreFormat: state.scoreFormat }));
}
function activity(a) {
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
function feedView(limit) {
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
function fitAside() {
  const aside = document.querySelector('aside');
  aside.classList.toggle('pinned', aside.scrollHeight + 100 < innerHeight);
}
addEventListener('resize', fitAside);
function fadeLists() {
  const row = $('lists');
  row.classList.toggle('more-left', row.scrollLeft > 4);
  row.classList.toggle('more-right', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  $('moreLeft').hidden = !row.classList.contains('more-left');
  $('moreRight').hidden = !row.classList.contains('more-right');
}
$('lists').addEventListener('scroll', fadeLists, { passive: true });

// On a phone the header, search and lists scroll away with the titles, and come back as soon as you scroll up a
// little, so another list or the search is always one short flick away.
const barsQuery = matchMedia('(max-width:700px)');
let lastY = scrollY, upBy = 0;
function placeBars() {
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

let renderLater = false;
function render() {
  // While a finger is paging between lists nothing is rebuilt under it; the change shows when it lets go.
  if (swipe?.axis === 'x' && !swipe.card || pending) { renderLater = true; return; }
  renderLater = false;
  const all = Object.values(state.entries);
  const inKind = all.filter(e => !filter.kind || e.kind === filter.kind);
  $('kinds').replaceChildren(...[['', 'All'], ...Object.entries(PLURAL)].map(([k, label]) =>
    h('button', { 'aria-pressed': String(filter.kind === k), onclick: () => slide(() => { filter.kind = k; shown = 60; render(); }) }, label)));

  const listButton = (label, count, on, patch) => h('button', {
    'aria-pressed': String(on), role: 'tab', 'aria-selected': String(on), 'data-patch': JSON.stringify(patch), onclick: ev => {
      // A tapped list slides in from the side it sits on, like a swipe.
      // Tapping the list already open goes back to its top.
      if (on) { scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); return; }
      const all = tabs(), from = all.findIndex(b => b.getAttribute('aria-pressed') === 'true'), at = all.indexOf(ev?.currentTarget);
      if (at >= 0 && from >= 0 && at !== from) slideWay = at > from ? -1 : 1;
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
  $('results').replaceChildren(...visible.slice(0, shown).map(cardFor));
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
let warmTimer = 0;
function warmLists() {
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
function syncWords() {
  const aniOn = state.username || signedIn(), waiting = Object.keys(state.outbox).length + Object.keys(state.traktOutbox).length;
  if (!aniOn && !traktOn()) return 'Not syncing. Import your AniList, or sign in to Trakt in Settings.';
  const last = Math.max(state.lastSync, state.traktLastSync);
  return [syncing || flushing || traktFlushing ? 'Syncing now.' : last ? `Last synced ${ago(last)}.` : 'Not synced yet.',
    waiting ? `${waiting} change${waiting === 1 ? '' : 's'} waiting to send${navigator.onLine === false ? ' when you are back online' : ''}.` : '',
    stuckChanges().length ? `AniList turned down ${stuckChanges().length}; see Settings.` : '',
    state.anilistLastError ? 'The last AniList sync failed; Settings says why.' : ''].filter(Boolean).join(' ');
}
function syncMark() {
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
function moreMenu() {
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
let startView = null, skipPop = 0, dialogBack = null;
const viewOf = () => JSON.stringify([filter.kind, filter.status, filter.list, filter.favourite, filter.upnext, filter.friends, filter.home, !!filter.query.trim()]);
function trackView() {
  if (!startView || history.state?.orrery === 'dialog' || $('dialog').open) return;
  const away = viewOf() !== startView.sig;
  if (away && history.state?.orrery !== 'away') history.pushState({ orrery: 'away' }, '');
  else if (!away && history.state?.orrery === 'away') { skipPop++; history.back(); }
}
addEventListener('popstate', e => {
  if (skipPop) { skipPop--; return; }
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

function showMore() {
  if (visible.length <= shown) return;
  $('results').append(...visible.slice(shown, shown + 60).map(cardFor));
  shown += 60;
  $('more').hidden = visible.length <= shown;
}

// Windows slide in and out. A window opened while another is closing takes its place at once.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let closeTimer;
function closeDialog() {
  const d = $('dialog');
  if (!d.open || d.classList.contains('closing')) return;
  if (reduced()) return d.close();
  d.classList.add('closing');
  closeTimer = setTimeout(() => { d.classList.remove('closing'); d.close(); }, 170);
}

// A small window that rises from the bottom of the phone, for a few quick choices.
function sheet(title, ...body) {
  dialog(title, ...body);
  $('dialog').classList.add('sheet');
}

function dialog(title, ...body) {
  const d = $('dialog');
  clearTimeout(closeTimer);
  d.classList.remove('closing', 'sheet', 'has-banner');
  searchRun++; // whatever replaces the search window must not be overwritten by a late answer
  d.replaceChildren(h('div', { className: 'head' }, h('h2', {}, title), h('button', { onclick: closeDialog, 'aria-label': 'Close' }, '✕')), ...body.flat().filter(Boolean));
  dialogBack = null;
  if (!d.open) {
    d.showModal();
    // The back gesture closes the window rather than leaving Orrery.
    if (startView) history.pushState({ orrery: 'dialog' }, '');
  }
  d.scrollTop = 0;
}

// Orrery's own yes-or-no question, in place of the browser's pop-up. Answers true for yes, false for the second button
// and null when the window is closed some other way (✕, Escape or the back gesture).
function ask(title, text, yes, { danger = false, no = 'Cancel' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const d = $('dialog');
    const answer = value => { if (done) return; done = true; d.removeEventListener('close', onClose); resolve(value); };
    const onClose = () => answer(null);
    sheet(title, text && h('p', { className: 'muted' }, text),
      h('div', { className: 'row wrap sheet-actions' },
        h('button', { className: danger ? 'danger' : 'primary', onclick: () => { answer(true); closeDialog(); } }, yes),
        h('button', { onclick: () => answer(false) }, no)));
    d.addEventListener('close', onClose);
    d.querySelector('.sheet-actions button')?.focus();
  });
}
// Asks for a line of text (a new name, say). Answers the text, '' for Cancel, or null when the window is closed.
function askText(title, label, value, yes) {
  return new Promise(resolve => {
    let done = false;
    const d = $('dialog');
    const answer = v => { if (done) return; done = true; d.removeEventListener('close', onClose); resolve(v); };
    const onClose = () => answer(null);
    const input = h('input', { value, 'aria-label': label, enterKeyHint: 'done', autocomplete: 'off' });
    sheet(title, h('form', { className: 'ask-text', onsubmit: ev => { ev.preventDefault(); answer(input.value.trim()); closeDialog(); } },
      h('label', { className: 'wide' }, h('span', {}, label), input),
      h('div', { className: 'row wrap sheet-actions' }, h('button', { className: 'primary' }, yes), h('button', { type: 'button', onclick: () => answer('') }, 'Cancel'))));
    d.addEventListener('close', onClose);
    input.focus();
    input.select();
    requestAnimationFrame(() => { if (document.activeElement !== input) { input.focus(); input.select(); } });
  });
}

const field = (label, control, wide) => h('label', { className: wide ? 'wide' : '' }, h('span', {}, label), control);
const number = (name, value, max, step = 1) => h('input', { name, type: 'number', inputMode: step === 1 ? 'numeric' : 'decimal', min: 0, max: max || '', step, value: value || 0 });
// − and + beside a count, since the phone's number keyboard has no arrows.
// The field comes first so that tapping its label focuses it rather than pressing −; CSS puts − back on the left.
// A dropdown steps to the option before or after; `by` sets a bigger step than the field's own.
function bump(input, way, by) {
  if (input.tagName === 'SELECT') input.selectedIndex = Math.max(0, Math.min(input.options.length - 1, input.selectedIndex + way));
  else if (by) input.value = Math.max(0, Math.min(Number(input.max) || Infinity, Math.round(((Number(input.value) || 0) + way * by) * 10) / 10));
  else if (way > 0) input.stepUp(); else input.stepDown();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const stepper = (input, by, what = 'One') => h('div', { className: 'stepper' },
  input,
  h('button', { type: 'button', className: 'less', 'aria-label': `${what} less`, onclick: () => bump(input, -1, by) }, '−'),
  h('button', { type: 'button', 'aria-label': `${what} more`, onclick: () => bump(input, 1, by) }, '+'));
const check = (name, label, on) => h('label', { className: 'check' }, h('input', { name, type: 'checkbox', checked: on }), label);
// The phone's date picker cannot hold AniList's partial dates (a year, or a year and month), so those stay as text.
// A date with a clear button beside it. The field comes first, so tapping the label opens the field.
// A date cleared this way is marked, so it stays empty when saving and is not filled in again by itself.
function dateInput(name, value, label) {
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

function scoreInput(name, score) {
  const f = state.scoreFormat;
  if (f === 'POINT_5' || f === 'POINT_3')
    return h('select', { name }, options([[0, 'No score'], ...Array.from({ length: FORMATS[f].max }, (_, i) => [i + 1, showScore(i + 1, f)])], score));
  return number(name, score, FORMATS[f].max, FORMATS[f].step);
}

// The format adds nothing when it only repeats the kind (a manga that is a MANGA, a movie that is a MOVIE).
const formatText = e => !e.format || e.format.toLowerCase() === e.kind ? '' : e.format === 'SERIES' ? 'Whole series'
  : e.format === 'SEASON' ? 'Season' : e.format.replace(/_/g, ' ');

// The editor's statuses from left to right, from given up on to finished and beyond.
const SLIDER_ORDER = ['DROPPED', 'PAUSED', 'PLANNING', 'CURRENT', 'COMPLETED', 'REPEATING'];
const TONE = { DROPPED: 'dropped', PAUSED: 'paused', PLANNING: 'planning', CURRENT: 'current', COMPLETED: 'completed', REPEATING: 'repeating' };

// Status as a slider: tap a stop or drag the dot along, and it settles on the nearest stop when let go.
// The choice lands in a hidden field, so auto-fill reacts to it as to any other change. A dropdown can be picked in Settings.
// A line under the status when the one picked stays on this device, kept up to date as you pick another.
function stayNote(e, input) {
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

function statusPicker(e) {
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
const RELEASE = { FINISHED: 'Finished', RELEASING: 'Airing', NOT_YET_RELEASED: 'Not out yet', CANCELLED: 'Cancelled', HIATUS: 'On hiatus',
  'Returning Series': 'Returning', Ended: 'Ended', Canceled: 'Cancelled', 'In Production': 'In production', Planned: 'Planned', Pilot: 'Pilot',
  'Post Production': 'Coming soon', Rumored: 'Rumoured' };
const runtime = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
function facts(e) {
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
function description(text) {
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
const toggle = (name, label, on, value) => h('label', { className: name === 'favourite' ? 'toggle fav' : 'toggle' }, h('input', { name, type: 'checkbox', checked: on, ...value && { value } }), label);

// Fills in what follows from a change while the form is open, the way saving would: Completed brings
// the count to the end and today's finish date, a first episode starts it today, reaching the last episode
// completes it. Each field filled in this way glows for a moment, so the change is seen.
function autoFill(form, e) {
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
const growsByItself = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
function growNotes(box) {
  if (growsByItself || !box) return;
  const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };
  box.addEventListener('input', fit);
  requestAnimationFrame(fit);
}

// Edits a title, or one about to be added (a draft) that is saved only with "Add to my list".
function editor(key, back, draft) {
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
  if (back) head.prepend(h('button', { className: 'back', onclick: back, 'aria-label': 'Back to results' }, '‹'));
  // Back from a title opened from search results goes to the results, like the ‹ button.
  dialogBack = back || null;
  head.querySelector('[aria-label=Close]').before(heart);
}

// ---- Where to watch and More like this ----
const REGIONS = ['AR', 'AT', 'AU', 'BE', 'BR', 'CA', 'CH', 'CL', 'CO', 'CZ', 'DE', 'DK', 'ES', 'FI', 'FR', 'GB', 'HK', 'IE', 'IN', 'IT', 'JP', 'KR', 'MX', 'MY',
  'NL', 'NO', 'NZ', 'PH', 'PL', 'PT', 'SE', 'SG', 'TH', 'TW', 'US', 'ZA'];
const regionName = code => { try { return new Intl.DisplayNames([navigator.language, 'en'], { type: 'region' }).of(code); } catch { return code; } };
// Fetched when an editor opens and kept for the visit, so opening the same title again costs nothing.
const extras = new Map();
async function extrasFor(e) {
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
function showExtras(x, e, watchRow, similar, reopen) {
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
let searchKind = 'all', searchRun = 0, lastQuery = '';

function addDialog(query = lastQuery) {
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

async function search(query, out) {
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

const result = (image, title, sub, action) => h('div', { className: 'result' },
  image ? h('img', { src: image, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }),
  h('div', {}, h('h4', {}, title), h('p', { className: 'muted' }, sub)), action);

function addButton(media) {
  const back = () => addDialog();
  // A title already on your list shows which list it is in, and opens it.
  const mine = state.entries[media.key];
  if (mine) return h('button', { 'aria-label': `Edit ${media.title}, in ${statusLabel(mine.status, mine.kind)}`, onclick: () => editor(media.key, back) }, statusLabel(mine.status, mine.kind));
  // Nothing is added until the details are confirmed, so status, score and progress can be set first.
  return h('button', { className: 'primary', onclick: () => editor(media.key, back, newEntry({ ...media, scoreFormat: state.scoreFormat })) }, 'Add');
}

function aniResult(m) {
  const media = mediaFromAniList(m);
  return result(media.cover, media.title, [KINDS[media.kind], formatText(media), media.year].filter(Boolean).join(' · '), addButton(media));
}

function tmdbResult(r) {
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
const seasonPages = new Map();
async function seasonDialog(shift = 0) {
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
function traktSection(here) {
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

function settings() {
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
        if (ok === false) settings();
        if (!ok) return;
        // Keys and the AniList sign-in are settings, not part of the library.
        const { tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists } = state;
        state = { ...blank(), tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists };
        filter.list = '';
        persist();
        render();
        closeDialog();
      } }, 'Erase everything')));
  settingsJump();
}

// Settings is long on a phone: a row of buttons at the top goes straight to each part.
const JUMP_NAMES = { 'Look and the editor': 'Look', 'Lists and swiping': 'Lists', 'Movies and TV': 'TMDB', 'Custom lists': 'My lists', 'On your phone': 'Phone', 'New-episode alerts': 'Alerts' };
function settingsJump() {
  const d = $('dialog'), head = d.querySelector('.head');
  const heads = [...d.querySelectorAll('.settings-section, dialog > h3')];
  if (heads.length < 3) return;
  head.after(h('nav', { className: 'chips settings-jump', 'aria-label': 'Parts of Settings' }, heads.map(t => h('button', { type: 'button', onclick: () => {
    const top = d.scrollTop + t.getBoundingClientRect().top - d.getBoundingClientRect().top - (getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0) - 8;
    d.scrollTo({ top, behavior: reduced() ? 'auto' : 'smooth' });
  } }, JUMP_NAMES[t.textContent] || t.textContent))));
}

// ---- New-episode alerts ----
// The service worker looks for new episodes when Chrome wakes it, which Chrome allows only for Orrery opened from its
// home screen icon, and at times Chrome chooses (at most about twice a day, more often for an app you use a lot).
const ALERT_EVERY = 12 * 3600e3;
async function alertsReady() {
  if (!('Notification' in window) || !navigator.serviceWorker) return 'This browser cannot show alerts.';
  const reg = await navigator.serviceWorker.ready;
  if (!reg.periodicSync) return 'This browser cannot check for episodes while Orrery is closed. Alerts work in Chrome on Android (and on a computer) with Orrery installed from Chrome’s menu.';
  const background = await navigator.permissions?.query({ name: 'periodic-background-sync' }).catch(() => null);
  if (background?.state !== 'granted') return 'Chrome checks in the background only for an installed Orrery. Add it to your home screen from Chrome’s menu, open it from that icon, and turn this on there.';
  return '';
}
async function setAlerts(on) {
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
function alertsSection() {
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
const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
async function backup() {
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

async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.version !== 1 || typeof data.entries !== 'object') throw new Error();
    const ok = await ask(`Replace your library with the ${Object.keys(data.entries).length} titles in this file?`, 'Everything here now is replaced by what the backup holds. Your sign-ins and keys stay.', 'Replace', { danger: true });
    if (ok === false) settings();
    if (!ok) return;
    const entries = Object.fromEntries(Object.entries(data.entries).map(([k, e]) => [k, stripTmdb(newEntry(e))]));
    const { tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists } = state;
    state = { ...blank(), ...data, entries, tmdbKey, anilistClientId, anilistToken, anilistUserId, pushChanges, outbox: {},
      traktClientId, traktToken, traktUser, traktPush, traktSeasons, traktLists, traktOutbox: {}, traktActivity: '' };
    persist();
    render();
    closeDialog();
    refreshTmdb();
  } catch {
    toast('That file is not an Orrery backup.');
  }
}

function applyImport(got, overwrite) {
  const first = !Object.keys(state.entries).length;
  const merged = mergeImport(state.entries, state.deleted, got.entries, overwrite);
  Object.assign(state, { entries: merged.entries, deleted: merged.deleted, advancedScoring: got.advancedScoring, lastSync: Date.now() });
  // A list renamed or deleted here stays gone unless something is still in it.
  const used = name => overwrite || !state.removedLists.includes(name) || Object.values(state.entries).some(e => e.customLists.includes(name));
  state.customLists = [...new Set([...state.customLists, ...got.customLists.filter(used)])];
  if (first || overwrite) state.scoreFormat = got.scoreFormat;
  state.anilistLists = got.listsByType;
  if (!state.anilistUserId || !signedIn()) state.anilistUserId = got.userId;
  return merged.count;
}

// Picks up changes made on AniList, by itself at most every five minutes, or at once from the Sync button.
// A failed sync by itself stays quiet and waits five minutes too; the Sync button reports the reason.
const SYNC_EVERY = 5 * 60e3;
let syncing = false, lastTry = 0;
async function sync({ manual = false } = {}) {
  const ani = !!(state.username || signedIn());
  if (syncing || !ani && !traktOn()) return;
  if (!manual && (!state.autoSync || Date.now() - Math.max(state.lastSync, state.traktLastSync, lastTry) < SYNC_EVERY)) return;
  syncing = true;
  syncMark();
  lastTry = Date.now();
  $('import').disabled = manual;
  if (manual) toast(`Syncing with ${ani && traktOn() ? 'AniList and Trakt' : ani ? 'AniList' : 'Trakt'}…`);
  // Trakt goes first and on its own, so a fault on one side never stops the other.
  if (traktOn()) {
    try {
      const sent = await flushTrakt({ quiet: !manual });
      const count = await pullTrakt({ full: manual });
      await persist();
      render();
      const twins = animeTwins(state.entries, state.twinsKept).length;
      if (twins > (state.twinsSeen || 0)) toast(`${twins} TV title${twins === 1 ? ' looks' : 's look'} like anime you already have from AniList`, [['Review', twinsDialog]]);
      else if (count.added || count.changed) toast(`Synced with Trakt: ${count.added} new, ${count.changed} changed`);
      else if (manual && sent && !ani) toast('Up to date with Trakt');
      if (twins !== state.twinsSeen) { state.twinsSeen = twins; persist(); }
    } catch (error) {
      // A sync that fails by itself stays quiet, so its reason is kept for Settings.
      state.traktLastError = { at: Date.now(), message: error.message };
      persist();
      if (error.signedOut) traktSignOut('Your Trakt sign-in has ended. Sign in again in Settings to keep syncing.');
      else if (manual) toast(`Trakt: ${error.message}`);
    }
    if (!ani) { $('import').disabled = syncing = false; syncMark(); return; }
  }
  try {
    // Changes made here go first, so the pull that follows already has them.
    const sent = await flushOutbox({ quiet: !manual, retry: manual });
    const got = await importAniList(state.username, state.anilistToken);
    state.anilistLastError = null;
    if (signedIn()) state.username = got.name;
    const missing = signedIn() ? missingFromAniList(state.entries, got.entries, state.outbox) : [];
    const count = applyImport(got, false);
    const fresh = await checkGone(missing);
    await persist();
    render();
    if (fresh) toast(`${count.added || count.changed ? `Synced: ${count.added} new, ${count.changed} changed. ` : ''}${fresh} title${fresh === 1 ? ' is' : 's are'} no longer on your AniList`, [['Review', goneDialog]]);
    else if (count.added || count.changed) toast(`Synced with AniList: ${count.added} new, ${count.changed} changed`);
    else if (manual && sent) toast('Up to date with AniList');
  } catch (error) {
    // A sync that fails by itself stays quiet, so its reason is kept for Settings, as for Trakt.
    state.anilistLastError = { at: Date.now(), message: error.message };
    persist();
    if (error.signedOut) signOut('Your AniList sign-in has ended. Sign in again in Settings; until then Orrery follows your public list.');
    else if (manual) toast(error.message, [['Import options', importDialog]]);
  }
  $('import').disabled = syncing = false;
  syncMark();
}

// ---- Titles removed on AniList ----
// A title missing from the whole signed-in list is asked about once more, one by one, before it counts as gone.
// Gone titles stay until you choose: removing them here, or keeping them in Orrery only. Either way nothing about
// them goes back to AniList. Returns how many are newly gone.
async function checkGone(keys) {
  let fresh = 0;
  for (const key of keys.slice(0, 20)) {
    const e = state.entries[key];
    if (!e || e.goneFromAniList) continue;
    try { if (await stillOnAniList(state.anilistToken, state.anilistUserId, e.id)) continue; } catch { continue; }
    state.entries[key] = { ...e, goneFromAniList: Date.now() };
    fresh++;
  }
  return fresh;
}
const goneTitles = () => Object.values(state.entries).filter(e => e.goneFromAniList && !e.keepHere).sort(compareTitles);
function goneDialog() {
  const list = goneTitles();
  if (!list.length) return closeDialog();
  const drop = keys => {
    const before = keys.map(k => state.entries[k]).filter(Boolean);
    for (const e of before) { delete state.entries[e.key]; state.deleted[e.key] = Date.now(); }
    persist();
    render();
    goneDialog();
    toast(before.length === 1 ? `Removed ${before[0].title}` : `Removed ${before.length} titles`, [['Undo', () => { before.forEach(put); if ($('dialog').open) goneDialog(); }]]);
  };
  const keep = keys => {
    for (const k of keys) if (state.entries[k]) state.entries[k] = { ...state.entries[k], keepHere: true };
    persist();
    goneDialog();
  };
  dialog('Removed on AniList',
    h('p', { className: 'muted' }, list.length === 1
      ? 'This title was on your AniList list and is not there any more, perhaps removed on the AniList site or in another app. Orrery will not add it back to AniList.'
      : `These ${list.length} titles were on your AniList list and are not there any more, perhaps removed on the AniList site or in another app. Orrery will not add them back to AniList.`),
    h('div', { className: 'gone-list' }, list.map(e => h('div', { className: 'result' }, cover(e),
      h('div', {}, h('h4', {}, e.title), h('p', { className: 'muted' }, [KINDS[e.kind], statusLabel(e.status, e.kind)].join(' · '))),
      h('div', { className: 'row' },
        h('button', { onclick: () => keep([e.key]) }, 'Keep'),
        h('button', { className: 'danger', onclick: () => drop([e.key]) }, 'Remove'))))),
    h('p', { className: 'muted' }, 'A title you keep stays in Orrery only, and changes to it are not sent to AniList. If it is added on AniList again, it syncs as usual.'),
    list.length > 1 && h('div', { className: 'row wrap' },
      h('button', { onclick: () => keep(list.map(e => e.key)) }, 'Keep all here'),
      h('button', { className: 'danger', onclick: () => drop(list.map(e => e.key)) }, 'Remove all here')));
}

// ---- Anime that came in from Trakt as a TV show ----
// Trakt marks anime with a genre in only some of what it sends, so an anime can arrive as a TV title beside the same
// show from AniList. Each likely copy is shown beside its AniList title. Removing the TV copy touches nothing on
// Trakt, and that show is left out of later Trakt syncs; keeping both stops Orrery asking about it.
function twinsDialog() {
  const pairs = animeTwins(state.entries, state.twinsKept);
  const drop = pair => {
    delete state.entries[pair.tv.key];
    state.traktSkip = { ...state.traktSkip, [`tv:${pair.tv.id}`]: true };
  };
  const done = () => { state.twinsSeen = animeTwins(state.entries, state.twinsKept).length; persist(); render(); };
  if (!pairs.length) return dialog('TV copies of your anime', h('p', { className: 'muted' }, 'No TV title here looks like an anime you have from AniList.'));
  dialog('TV copies of your anime',
    h('p', { className: 'muted' }, `${pairs.length === 1 ? 'This TV title looks' : 'These TV titles look'} like anime you already have from AniList, usually because Trakt sent the show without saying it is anime. Removing a TV copy changes nothing on Trakt or AniList, and Orrery leaves that show out when it syncs with Trakt.`),
    pairs.map(pair => h('div', { className: 'row twin' },
      h('span', { className: 'grow' }, h('b', {}, pair.tv.title), h('span', { className: 'muted' }, ` TV · ${statusLabel(pair.tv.status, 'tv')}`), h('br'),
        h('span', { className: 'muted' }, `AniList: ${pair.anime.title} · ${statusLabel(pair.anime.status, 'anime')}`)),
      h('button', { className: 'danger', onclick: () => { drop(pair); done(); twinsDialog(); } }, 'Remove TV copy'),
      h('button', { onclick: () => { state.twinsKept = { ...state.twinsKept, [pair.tv.key]: true }; done(); twinsDialog(); } }, 'Keep both'))),
    pairs.length > 1 && h('div', { className: 'row' }, h('button', { className: 'danger', onclick: () => { pairs.forEach(drop); done(); closeDialog(); toast(`Removed ${pairs.length} TV copies`); } }, `Remove all ${pairs.length} TV copies`)));
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60e3);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hour${hours === 1 ? '' : 's'} ago` : new Date(time).toLocaleDateString();
}

function importDialog() {
  const status = h('p', { className: 'wide', 'aria-live': 'polite' });
  const form = h('form', { className: 'fields', onsubmit: async event => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector('button');
    button.disabled = syncing = true;
    try {
      const got = await importAniList(data.get('username').trim(), data.get('token').trim(), text => status.textContent = text);
      state.username = data.get('username').trim();
      const c = applyImport(got, data.has('overwrite'));
      await persist();
      render();
      status.textContent = `Done. ${c.added} added, ${c.updated} updated` +
        (c.kept ? `, ${c.kept} kept as you edited them here` : '') + (c.removed ? `, ${c.removed} left out because you removed them here` : '') + '.';
    } catch (error) {
      status.textContent = error.message;
    }
    button.disabled = syncing = false;
  } },
    field('AniList username', h('input', { name: 'username', value: state.username, required: true, autocomplete: 'off', autocapitalize: 'off' }), true),
    h('details', { className: 'wide' },
      h('summary', {}, 'My list is private, or has private entries'),
      h('p', { className: 'muted' }, 'On anilist.co open Settings → Developer → Create new client, set the redirect URL to https://anilist.co/api/v2/oauth/pin, then open ',
        h('code', {}, 'https://anilist.co/api/v2/oauth/authorize?client_id=YOUR_ID&response_type=token'), ' and paste the token it shows. It is used for this import only and is not saved, so automatic syncing sees only your public list.'),
      h('input', { name: 'token', type: 'password', placeholder: 'Access token (optional)', autocomplete: 'off' })),
    h('div', { className: 'wide' }, check('overwrite', 'Replace changes I made here with what is on AniList', false)),
    h('button', { className: 'primary wide' }, 'Import'),
    status);
  dialog('Import from AniList', h('p', { className: 'muted' }, 'Brings in your anime and manga with scores, statuses, progress, dates, notes, custom lists and favourites. Importing only reads from AniList. Afterwards Orrery syncs by itself when you open it (you can turn that off in Settings). Changes made here go back to AniList only once you sign in with AniList in Settings.'), form);
}

// A labelled bar for each row; scores read better as columns, low to high.
function bars(title, rows, shape = 'rows') {
  if (!rows.some(([, n]) => n)) return null;
  const top = Math.max(...rows.map(([, n]) => n)) || 1;
  if (shape === 'columns') return [h('h3', {}, title), h('div', { className: 'columns' }, rows.map(([label, n]) =>
    h('div', { title: `${label}: ${n}` }, h('span', { className: 'muted' }, n || ''), h('i', { style: `height:${n / top * 100}%` }), h('span', {}, label))))];
  return [h('h3', {}, title), h('div', { className: 'bars' }, rows.map(([label, n, tone]) => [h('span', {}, label), h('i', { style: `width:${n / top * 100}%${tone ? `;--bar:${tone}` : ''}` }), h('span', {}, n)]))];
}

function statsDialog() {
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

// ---- A year in review ----
// What you finished in a year (by finish date): how many of each kind, the time it took, month by month, your
// best-scored titles and the genres you watched most. Titles with no finish date are not counted.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function reviewDialog(year) {
  const r = yearReview(state.entries, year);
  const tile = (value, label) => h('div', {}, h('b', {}, value), h('span', { className: 'muted' }, label));
  const years = reviewYears(state.entries);
  const undated = Object.values(state.entries).filter(e => e.status === 'COMPLETED' && !e.completedAt).length;
  dialog(`${year} in review`,
    h('p', { className: 'review-lead' }, r.count
      ? `You finished ${r.count} title${r.count === 1 ? '' : 's'} in ${year}${r.hours >= 1 ? `, about ${r.hours >= 48 ? `${Math.round(r.hours / 24)} days` : `${Math.round(r.hours)} hours`} of watching` : ''}.`
      : `Nothing here has a finish date in ${year}.`),
    h('div', { className: 'tiles' },
      ...Object.entries(r.kinds).filter(([, n]) => n).map(([k, n]) => tile(n, PLURAL[k])),
      r.episodes > 0 && tile(r.episodes, 'Episodes'), r.chapters > 0 && tile(r.chapters, 'Chapters'),
      r.started > 0 && tile(r.started, 'Started'), r.mean > 0 && tile((r.mean / 10).toFixed(1), 'Mean score (out of 10)')),
    bars('Finished each month', r.months.map((n, i) => [MONTHS[i], n]), 'columns'),
    r.top.length > 0 && [h('h3', {}, 'Your highest scores'), h('ol', { className: 'review-top' }, r.top.map(e => h('li', {},
      h('button', { type: 'button', className: 'link', onclick: () => editor(e.key, () => reviewDialog(year)) }, e.title),
      h('span', { className: 'muted' }, ` ${KINDS[e.kind]} · ${showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat)}`))))],
    bars('Most watched genres', r.genres),
    undated > 0 && h('p', { className: 'muted' }, `${undated} completed title${undated === 1 ? ' has' : 's have'} no finish date, so ${undated === 1 ? 'it is' : 'they are'} not counted in any year.`),
    years.length > 1 && h('div', { className: 'row wrap' }, years.filter(y => y !== year).slice(0, 5).map(y => h('button', { type: 'button', onclick: () => reviewDialog(y) }, `${y} in review`))));
}

function listsDialog() {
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
        if (to && to !== name) rename(name, to); else if (to !== null) listsDialog();
      } }, 'Rename'),
      h('button', { className: 'danger', onclick: async () => {
        const ok = await ask(`Delete the list “${name}”?`, 'Its titles stay in your library.', 'Delete list', { danger: true });
        if (ok) rename(name, null); else if (ok === false) listsDialog();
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
let queryTimer = 0;
$('query').oninput = e => { filter.query = e.target.value; shown = 60; clearTimeout(queryTimer); queryTimer = setTimeout(render, 120); };
const keepSort = () => { sorts[listKey()] = { sort: filter.sort, reverse: filter.reverse }; };
$('reverse').onclick = () => { filter.reverse = !filter.reverse; keepSort(); shown = 60; render(); };
$('sort').onchange = e => { filter.sort = e.target.value; keepSort(); shown = 60; render(); };
$('view').onclick = () => slide(() => { state.view = VIEWS[(VIEWS.indexOf(state.view) + 1) % VIEWS.length]; persist(); render(); });
// On a phone the sort, order and view buttons join the search on one line, leaving more of the screen for titles.
const phone = matchMedia('(max-width:700px)');
const placeTools = () => (phone.matches ? document.querySelector('.search-row') : document.querySelector('.bar')).append($('tools'));
// On a phone the types (All, Anime, Manga, TV, Movies) sit in the bottom bar, in reach of a thumb.
const placeNav = () => phone.matches ? $('add').after($('kinds')) : document.querySelector('header h1').after($('kinds'));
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
const EDGE = 28, DECIDE = 10, FAR = 84;
let swipe = null, swallowClick = 0;

// What a swipe on a title can do, when swipe actions are on.
const nextStatus = { PLANNING: 'CURRENT', CURRENT: 'COMPLETED', REPEATING: 'COMPLETED', PAUSED: 'CURRENT', DROPPED: 'CURRENT', COMPLETED: 'REPEATING' };
const TITLE_SWIPES = {
  next: { label: 'Next status', hint: e => statusLabel(nextStatus[e.status], e.kind), run: key => quick(key, { status: nextStatus[state.entries[key].status] }) },
  score: { label: 'Rate it', hint: () => 'Rate', run: key => scoreSheet(key) },
  favourite: { label: 'Favourite', hint: e => e.favourite ? 'Unfavourite' : '♥', run: key => quick(key, { favourite: !state.entries[key].favourite }) },
  pause: { label: 'Pause', hint: e => e.status === 'PAUSED' ? '' : 'Pause', run: key => state.entries[key].status !== 'PAUSED' && quick(key, { status: 'PAUSED' }) },
  drop: { label: 'Drop', hint: e => e.status === 'DROPPED' ? '' : 'Drop', run: key => state.entries[key].status !== 'DROPPED' && quick(key, { status: 'DROPPED' }) },
  plus: { label: '+1, Start or Watched', hint: e => cardAction(e)?.[0] || '', run: key => { const a = cardAction(state.entries[key]); if (a) quick(key, a[2]); } },
  menu: { label: 'Quick menu', hint: () => 'More', run: key => quickMenu(key) }
};
const titleSwipe = dx => TITLE_SWIPES[dx > 0 ? state.swipeRight : state.swipeLeft] || TITLE_SWIPES.menu;

// Score buttons in your score format, for rating straight from a swipe.
function scoreChips(key, className = '') {
  const e = state.entries[key], f = state.scoreFormat;
  const values = f === 'POINT_100' ? Array.from({ length: 10 }, (_, i) => (i + 1) * 10) : Array.from({ length: Math.ceil(FORMATS[f].max) }, (_, i) => i + 1);
  const now = convertScore(e.score, e.scoreFormat, f);
  return h('div', { className: `chips status-chips ${className}`, role: 'group', 'aria-label': 'Score' }, values.map(v => h('button', {
    'aria-pressed': String(Math.round(now) === v), onclick: () => { closeDialog(); quick(key, { score: v, scoreFormat: f }, `Rated ${e.title} ${showScore(v, f)}`); }
  }, showScore(v, f))));
}
function scoreSheet(key) {
  sheet(`Rate ${state.entries[key].title}`, scoreChips(key));
}

function hint(card, dx) {
  let tag = card.querySelector('.swipe-hint');
  if (!tag) card.append(tag = h('div', { className: 'swipe-hint', 'aria-hidden': 'true' }));
  const e = state.entries[card.dataset.key];
  tag.textContent = e ? titleSwipe(dx).hint(e) : '';
  tag.className = `swipe-hint ${dx > 0 ? 'right' : 'left'}${Math.abs(dx) >= FAR ? ' ready' : ''}`;
  tag.style.opacity = Math.min(1, Math.abs(dx) / FAR);
}

// The list buttons, in order, and the one beside the open list in a direction (-1 next, 1 previous).
const tabs = () => [...$('lists').querySelectorAll('button')].filter(b => b.offsetParent !== null);
function neighbour(way) {
  const all = tabs(), at = all.findIndex(b => b.getAttribute('aria-pressed') === 'true');
  return all[at - way] || null;
}
// A preview of the next list beside the open one, built from the same cards.
function peek(tab, way) {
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
function movePages(dx, animate) {
  const results = $('results'), box = $('peek'), gap = results.offsetWidth + 24;
  for (const el of [results, box]) if (el) el.style.transition = animate ? `transform ${SNAP}` : 'none';
  results.style.transform = dx ? `translateX(${dx}px)` : '';
  if (box) box.style.transform = `translateX(${dx - Number(box.dataset.way) * gap}px)`;
}
// Moves the highlight part of the way to the list being swiped to, `p` from 0 to 1, with the row following.
// Measured once when a swipe picks its direction, so the frames that follow only write, never read layout.
function measure(tab) {
  const active = $('lists').querySelector('[aria-pressed=true]');
  return active && { active, tab, a: rectOf(active), b: tab && rectOf(tab), sa: scrollFor(active), sb: tab ? scrollFor(tab) : 0 };
}
function pillToward(m, p) {
  if (!m) return;
  const r = m.tab ? mix(m.a, m.b, p) : m.a;
  placePill(r, false);
  pillAt = r;
  cancelAnimationFrame(scrollTween);
  $('lists').scrollLeft = m.sa + (m.tab ? (m.sb - m.sa) * p : 0);
  lightLabels([[m.active, 1 - (m.tab ? p : 0)], [m.tab, m.tab ? p : 0]], false);
}
function pillBack(m) {
  if (!m) return;
  placePill(pillAt = m.a, true);
  scrollRow(m.sa, true);
  lightLabels([[m.active, 1], [m.tab, 0]], true);
  setTimeout(() => { if (!swipe) { $('lists').classList.remove('settling'); m.tab?.style.removeProperty('--lit'); m.active.style.removeProperty('--lit'); } }, SNAP_MS);
}

// A list change that is still sliding into place; a new swipe finishes it at once instead of waiting.
let pending = null;
const settle = () => { if (pending) { const run = pending; pending = null; run(); } };

function pageTo(tab, way, m = measure(tab)) {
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
let holdTimer = 0, holdAt = null;
const stopHold = () => clearTimeout(holdTimer);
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
const endSwipe = cancelled => e => {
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
const outside = e => { const r = $('dialog').getBoundingClientRect(); return e.target === $('dialog') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
let pressedOutside = false;
$('dialog').addEventListener('cancel', e => { if (e.cancelable) { e.preventDefault(); if (dialogBack) dialogBack(); else closeDialog(); } });
// The braces matter: a handler that returns false cancels the press, and on a touch screen that stops a tapped field
// from taking focus or opening the keyboard.
$('dialog').onpointerdown = e => { pressedOutside = outside(e); };
$('dialog').onclick = e => { if (pressedOutside && outside(e)) closeDialog(); };

// On a phone, a window can be pulled down from its top to close: it follows the finger, closes once pulled past
// a quarter of the screen (or flicked), and springs back if let go before that.
// Touch events rather than pointer events, so that a drag up on the details still scrolls the window and only a drag
// down from its top is taken for a pull.
let pull = null, pulled = 0;
const DRAG_ZONE = '.head, .about, .banner';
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
const endPull = e => {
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
$('dialog').addEventListener('close', () => {
  const d = $('dialog');
  d.classList.remove('pulling', 'dropping', 'springing');
  d.style.translate = '';
  d.style.removeProperty('--pull');
  // However the window closed, the history entry it added goes too, so the next back is not spent on nothing.
  if (history.state?.orrery === 'dialog') { skipPop++; history.back(); }
});

// ---- Keys, for a computer ----
// / filters the list, N adds a title, the arrow keys move between titles, Enter opens one, + counts one more, F makes
// it a favourite, [ and ] go to the previous or next list, and ? lists these. In a title's editor, + and − change the
// episode or chapter count, and Ctrl+Enter (⌘+Enter on a Mac) saves.
const KEYS = [['/', 'Filter your list'], ['N', 'Add a title'], ['← ↑ → ↓', 'Move between titles'], ['Enter', 'Open the title'],
  ['+', 'One more episode or chapter (or Watched, or Start)'], ['F', 'Favourite or not'], ['[  ]', 'Previous or next list'],
  ['+  −', 'In the editor: one more or one less'], ['Ctrl+Enter', 'In the editor: save'], ['Esc', 'Close a window'], ['?', 'These keys']];
const keysDialog = () => dialog('Keys', h('dl', { className: 'keys' }, KEYS.map(([k, what]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, what)])));
const cardButtons = () => [...document.querySelectorAll('#results .card .open')].filter(b => b.offsetParent !== null);
// The title in the given direction from the one with focus: the nearest one whose middle lies that way.
function nextCard(from, key) {
  const all = cardButtons();
  if (!from || !all.includes(from)) return all[0];
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const b of all) {
    if (b === from) continue;
    const q = b.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    const along = { ArrowRight: dx, ArrowLeft: -dx, ArrowDown: dy, ArrowUp: -dy }[key];
    const across = key === 'ArrowRight' || key === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);
    if (along < 4) continue;
    // In a row, the next one along; between rows, the one most nearly above or below.
    const score = along + across * (key === 'ArrowRight' || key === 'ArrowLeft' ? 4 : 1);
    if (score < bestScore) { bestScore = score; best = b; }
  }
  // Right from the end of a row goes on to the start of the next one, and left goes back.
  if (!best && (key === 'ArrowRight' || key === 'ArrowLeft')) best = all[all.indexOf(from) + (key === 'ArrowRight' ? 1 : -1)] || null;
  return best;
}
const focusCard = key => requestAnimationFrame(() => document.querySelector(`#results .card[data-key="${CSS.escape(key)}"] .open`)?.focus({ preventScroll: false }));
document.onkeydown = e => {
  if (e.altKey) return;
  const d = $('dialog');
  // In an open editor: + and − count, Ctrl+Enter saves.
  if (d.open) {
    const count = d.querySelector('form [name=progress]'), form = count?.form;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && form) { e.preventDefault(); form.requestSubmit(); return; }
    if (e.ctrlKey || e.metaKey || !count || e.target.closest?.('input, textarea, select')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); bump(count, 1); }
    else if (e.key === '-' || e.key === '−' || e.key === '_') { e.preventDefault(); bump(count, -1); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea, select')) return;
  const here = e.target.closest?.('#results .card');
  if (e.key === '/') { e.preventDefault(); $('query').focus(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); addDialog(''); }
  else if (e.key === '?') { e.preventDefault(); keysDialog(); }
  else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    const next = nextCard(here?.querySelector('.open'), e.key);
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    // Near the end of what is drawn, draw more.
    if (cardButtons().indexOf(next) > cardButtons().length - 8) showMore();
  } else if ((e.key === '+' || e.key === '=') && here) {
    const entry = state.entries[here.dataset.key], action = entry && cardAction(entry);
    if (!action) return toast(`Nothing to count up on ${entry?.title || 'this title'}`);
    e.preventDefault();
    quick(entry.key, action[2]);
    focusCard(entry.key);
  } else if ((e.key === 'f' || e.key === 'F') && here) {
    const entry = state.entries[here.dataset.key];
    if (!entry) return;
    e.preventDefault();
    change(entry.key, { favourite: !entry.favourite });
    focusCard(entry.key);
  } else if (e.key === '[' || e.key === ']') {
    const all = tabs(), at = all.findIndex(b => b.getAttribute('aria-pressed') === 'true');
    const to = all[at + (e.key === ']' ? 1 : -1)];
    if (to) { e.preventDefault(); to.click(); }
  }
};
// Zooming is off. Android follows the viewport line in index.html and the touch-action rules in style.css; Safari on
// iPhone and iPad ignores both for pinches, so its pinch gesture is cancelled here, as is a trackpad pinch on a computer
// (which browsers send as a wheel with Ctrl held). Ctrl and + or − on a keyboard still zoom.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, e => { e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
addEventListener('wheel', e => { if (e.ctrlKey && e.cancelable) e.preventDefault(); }, { passive: false });
const tick = () => refreshTmdb().then(() => sync()).then(refreshAnime);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
// While Orrery stays open, it checks once a minute whether five minutes have passed.
setInterval(() => { if (!document.hidden) { sync().then(refreshAnime); flushOutbox({ quiet: true }); flushTrakt({ quiet: true }); } }, 60e3);
const redrawSky = startSky($('sky'));
// The phone's status bar follows the theme that is showing.
const tint = () => document.querySelector('meta[name=theme-color]').content = (document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches ? '#fbf8f0' : '#10152b');
matchMedia('(prefers-color-scheme: light)').addEventListener('change', tint);
tint();
navigator.serviceWorker?.register('sw.js').catch(() => {});
// Tapping a new-episode alert while Orrery is open brings up that title, or Watching when the alert named several.
navigator.serviceWorker?.addEventListener('message', e => { if (e.data && 'open' in e.data) openFromAlert(e.data.open); });
function openFromAlert(key) {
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
  state = { ...blank(), ...await load() };
  rev = state.rev || 0;
  base = snapshot();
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
