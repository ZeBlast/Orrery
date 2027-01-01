import { STATUS_LISTS, TRAKT_SENDS, entriesFromTrakt, fromTrakt, historyBehind, historyTaken, readList, readTrakt, statusListBody, statusListKeys, statusListPlan, trakt, traktBody, traktChanges, traktExchange, traktGroup, traktGroupsOf, traktLanded, traktLibrary, listKey as traktListKey, traktNotFound, traktRefresh, traktRemoval, traktRevoke, traktSignInUrl, traktView, withStatusList } from './trakt.js';
import { $, toast } from './dom.js';
import { persist, state } from './library.js';
import { refused, sync } from './anilist-sync.js';
import { activity, ask, check, pending, refreshTmdb, render, settings, syncMark } from './app.js';

// Trakt, for TV shows and movies: signing in, sending changes, reading your account, and the Paused and Dropped lists.
// ---- Trakt, for TV and movies ----
// Changes to movies and shows wait in their own outbox, like AniList's, and go a moment later in a few requests.
export const traktOn = () => !!state.traktToken?.access;
export const traktRedirect = () => location.origin + location.pathname;
export let traktFlushing = false, traktTimer;
export const TRAKT_GROUP_WORDS = { history: 'watch history', rating: 'ratings', list: 'watchlist', drop: 'dropped shows' };
export function queueTrakt(key, op, e, history = false) {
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
export async function traktAccess() {
  const t = state.traktToken;
  if (!t?.access) throw Object.assign(new Error('Not signed in to Trakt.'), { signedOut: true });
  if (t.refresh && t.expiresAt - Date.now() < 864e5) {
    try { state.traktToken = await traktRefresh(state.traktClientId, traktRedirect(), t.refresh); await persist(); }
    catch (error) { if (error.signedOut || t.expiresAt < Date.now()) throw Object.assign(error, { signedOut: true }); }
  }
  return state.traktToken.access;
}
export const traktCall = async (method, path, body) => trakt(state.traktClientId, await traktAccess(), method, path, body);

// ---- Paused and Dropped through private Trakt lists, each turned on in Settings → Trakt ----
export const statusListOn = name => traktOn() && !!state.traktLists?.[name]?.on && !!state.traktLists[name].id;
// A title whose status stays on this device: Paused, or Dropped where Trakt's own drop (whole shows only) does not reach.
export function staysHere(e) {
  if (!traktOn() || e.source !== 'tmdb' || (e.kind !== 'tv' && e.kind !== 'movie')) return null;
  if (e.status === 'PAUSED' && !statusListOn('paused')) return 'paused';
  if (e.status === 'DROPPED' && !statusListOn('dropped') && (e.kind === 'movie' || (e.season !== null && e.season !== undefined))) return 'dropped';
  return null;
}
export const STAYS_WORDS = {
  paused: 'Paused stays on this device. Turn on Sync Paused in Settings → Trakt to see it on your other devices.',
  dropped: 'Dropped stays on this device for movies and single seasons. Turn on Sync Dropped in Settings → Trakt to see it on your other devices.'
};
export let listsBusy = false;
// Takes what changed on the lists into titles here and sends what changed here. `fresh` reads the lists from Trakt;
// otherwise what they held at the last read is used, since nothing on Trakt has changed since.
export async function syncStatusLists(fresh = false) {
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
export let listsTimer = null;
export const statusListsSoon = () => { clearTimeout(listsTimer); listsTimer = setTimeout(() => syncStatusLists().then(persist).catch(() => {}), 4e3); };

// Turning one on finds Orrery's list on your Trakt account, or makes it (private), then syncs it in full.
export async function setStatusList(name, on) {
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

export async function flushTrakt({ quiet = false } = {}) {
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
export async function pullTrakt({ full = false } = {}) {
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

export async function traktSignIn(clientId) {
  const { url, verifier, state: check } = await traktSignInUrl(clientId, traktRedirect());
  localStorage.setItem('orrery-trakt-signin', JSON.stringify({ verifier, check, clientId, redirect: traktRedirect() }));
  location.href = url;
}

export function traktSignOut(message, revoke = false) {
  if (revoke && state.traktToken?.access) traktRevoke(state.traktClientId, state.traktToken.access);
  Object.assign(state, { traktToken: null, traktOutbox: {}, traktActivity: '' });
  persist();
  render();
  if (message) toast(message);
}

// Trakt sends the sign-in back as ?code= in the page address, with the check Orrery sent. It is read once.
export async function finishTraktSignIn() {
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
export const unsentToTrakt = () => Object.values(state.entries).filter(e => e.source === 'tmdb' && !e.trakt
  && (e.progress || e.score || e.status === 'PLANNING' || e.status === 'COMPLETED' || e.status === 'DROPPED' && e.kind === 'tv'));
// Titles whose watch history did not reach Trakt go again, from what Trakt last showed, dated the day you finished them.
export async function resendHistory() {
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

export async function sendAllToTrakt() {
  const list = unsentToTrakt();
  if (!list.length) return toast('Every movie and show here is already on Trakt.');
  const ok = await ask(`Send ${list.length} movie${list.length === 1 ? '' : 's'} and show${list.length === 1 ? '' : 's'} to Trakt?`,
    'Watched episodes and movies go into your Trakt history, with the date you finished them where there is one, and Planning goes on your watchlist.', 'Send to Trakt');
  if (ok === false) settings();
  if (!ok) return;
  for (const e of list) queueTrakt(e.key, 'save', e);
  flushTrakt().then(ok => toast(ok ? `Sent ${list.length} title${list.length === 1 ? '' : 's'} to Trakt` : 'Some titles could not be sent to Trakt yet. Orrery will try again.'));
}

