import { KINDS, aniListInput, animeTwins, compareTitles, mergeImport, missingFromAniList, statusLabel } from './model.js';
import { aniListSignInUrl, deleteFromAniList, importAniList, saveToAniList, setAniListFavourite, stillOnAniList, viewer } from './api.js';
import { $, h, toast } from './dom.js';
import { persist, state } from './library.js';
import { flushTrakt, pullTrakt, queueTrakt, traktOn, traktSignOut } from './trakt-sync.js';
import { twinsDialog } from './reviews.js';
import { check, closeDialog, cover, dialog, field, put, render, settings, syncMark } from './app.js';

// AniList: importing, sending changes made here, and syncing (Trakt first), by itself or from the Sync button.
// ---- Sending changes to AniList ----
// Changes wait in an outbox that survives a reload, and go a moment later, so a run of +1 taps sends once.
// A removal waits out its Undo first. Nothing goes without a sign-in, and only anime and manga from AniList go.
export const signedIn = () => !!state.anilistToken;
export let flushing = false, flushTimer;
export function queue(key, op, { entry, fav = false, history = false } = {}) {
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
export const REFUSALS = 3;
export const refused = error => error.status && error.status !== 429 && error.status < 500 && !error.signedOut;
export const stuckChanges = () => Object.entries(state.outbox).filter(([, job]) => job.stuck);
export async function flushOutbox({ quiet = false, retry = false } = {}) {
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

export function signIn(clientId = state.anilistClientId) {
  if (!clientId) return settings();
  location.href = aniListSignInUrl(clientId);
}

export function signOut(message) {
  state.anilistToken = '';
  persist();
  render();
  if (message) toast(message);
}

// AniList sends the sign-in back in the page address after #. It is read once, then taken out of the address.
export async function finishSignIn() {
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


export function applyImport(got, overwrite) {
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
export const SYNC_EVERY = 5 * 60e3;
export let syncing = false, lastTry = 0;
export async function sync({ manual = false } = {}) {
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
export async function checkGone(keys) {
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
export const goneTitles = () => Object.values(state.entries).filter(e => e.goneFromAniList && !e.keepHere).sort(compareTitles);
export function goneDialog() {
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


export function importDialog() {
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
