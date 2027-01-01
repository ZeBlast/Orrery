import { mergeStates } from './model.js';
import { load, saveIfUnchanged } from './store.js';
import { toast } from './dom.js';
import { render, syncMark } from './app.js';

// The library: what it starts as, the one copy of it in memory, and saving it, with more than one window open too.
export const blank = () => ({ version: 1, entries: {}, deleted: {}, customLists: [], advancedScoring: [], scoreFormat: 'POINT_10', removedLists: [], username: '', lastSync: 0, autoSync: true, tmdbKey: '', view: 'grid',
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
export let state = blank();
// Replaces the whole library in memory (a backup restored, everything erased). Saving it is up to the caller.
export const setState = next => { state = next; };
// Reads the library when Orrery starts.
export async function loadLibrary() {
  state = { ...blank(), ...await load() };
  rev = state.rev || 0;
  base = snapshot();
}

// Asks the browser not to clear the library when it is short of space.
export const keepStorage = () => navigator.storage?.persist?.().catch(() => {});

// ---- Saving, with more than one window open ----
// Orrery open in two windows (an installed app and a browser tab, say) used to undo one window's changes when the
// other saved. Now each save checks whether another window saved first; if so, this window's own changes are laid
// over that one's. Windows also tell each other when they save, so one left open catches up straight away.
export let rev = 0, base = null, saving = Promise.resolve();
export const windows = typeof BroadcastChannel === 'function' ? new BroadcastChannel('orrery-library') : null;
export const snapshot = () => structuredClone(state);
// Takes in what another window saved, keeping anything here that is not saved yet. Returns whether anything here was.
export function takeStored(stored) {
  const theirs = { ...blank(), ...stored };
  state = mergeStates(theirs, state, base);
  rev = stored?.rev || 0;
  base = structuredClone(theirs);
  return !sameState(state, base);
}
export const sameState = (a, b) => JSON.stringify({ ...a, rev: 0 }) === JSON.stringify({ ...b, rev: 0 });
export async function saveNow() {
  for (let tries = 0; tries < 5; tries++) {
    const got = await saveIfUnchanged(state, rev);
    if (got.rev !== undefined) { rev = state.rev = got.rev; base = snapshot(); windows?.postMessage(rev); return; }
    takeStored(got.stored);
    render();
  }
  throw new Error('Could not save');
}
export const persist = () => (saving = saving.catch(() => {}).then(saveNow)).then(keepStorage)
  .catch(() => toast('Could not save. Your browser is blocking or has run out of storage. Back up to a file now.')).finally(syncMark);
// Another window saved: read what it saved and show it here.
export async function catchUp() {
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

