import test from 'node:test';
import assert from 'node:assert/strict';
import { newEntry } from '../model.js';
import { traktClientIdFrom, traktNotFound, historyTaken, historyBehind, traktLibrary, traktView, localView, fromTrakt, entryFromTrakt, entriesFromTrakt, traktSeasons, statusListKeys, statusListPlan, withStatusList, statusListBody, onStatusList, traktChanges, traktRemoval, traktBody, traktRating, traktSignInUrl, EMPTY, traktLanded, traktGroupsOf, traktGroup, TRAKT_SENDS, TRAKT_GROUPS } from '../trakt.js';

const show = (tmdb, extra = {}) => ({ title: 'Show', year: 2020, ids: { trakt: tmdb + 1000, tmdb }, ...extra });
const movie = (tmdb, extra = {}) => ({ title: 'Film', year: 2021, ids: { trakt: tmdb + 2000, tmdb }, ...extra });
const tv = (patch = {}) => newEntry({ key: 'tmdb:tv:1', source: 'tmdb', kind: 'tv', id: 1, season: null, total: 10,
  seasons: [{ number: 1, count: 5 }, { number: 2, count: 5 }], scoreFormat: 'POINT_10', ...patch }, 0);
const film = (patch = {}) => newEntry({ key: 'tmdb:movie:7', source: 'tmdb', kind: 'movie', id: 7, season: null, total: 1, scoreFormat: 'POINT_10', ...patch }, 0);

const library = () => traktLibrary({
  shows: [{ plays: 7, last_watched_at: '2026-12-01T10:00:00.000Z', reset_at: null, show: show(1, { genres: ['drama'] }),
    seasons: [{ number: 0, episodes: [{ number: 1, last_watched_at: '2026-01-01T00:00:00.000Z' }] },
      { number: 1, episodes: [1, 2, 3, 4, 5].map(number => ({ number, last_watched_at: '2026-11-01T00:00:00.000Z' })) },
      { number: 2, episodes: [{ number: 1, last_watched_at: '2026-12-01T10:00:00.000Z' }] }] },
  { plays: 3, last_watched_at: '2026-10-01T00:00:00.000Z', reset_at: '2026-09-01T00:00:00.000Z', show: show(2, { genres: ['anime', 'animation'] }),
    seasons: [{ number: 1, episodes: [{ number: 1, last_watched_at: '2026-08-01T00:00:00.000Z' }, { number: 2, last_watched_at: '2026-10-01T00:00:00.000Z' }] }] }],
  movies: [{ plays: 2, last_watched_at: '2026-05-05T00:00:00.000Z', movie: movie(7) }],
  watchlist: [{ type: 'show', listed_at: '2026-06-01T00:00:00.000Z', show: show(3) }, { type: 'season', listed_at: '2026-06-01T00:00:00.000Z', show: show(1), season: { number: 3 } }],
  ratings: [{ type: 'show', rating: 8, rated_at: '2026-12-02T00:00:00.000Z', show: show(1) }, { type: 'season', rating: 6, rated_at: '2026-12-02T00:00:00.000Z', show: show(1), season: { number: 1 } }],
  dropped: [{ hidden_at: '2026-07-01T00:00:00.000Z', type: 'show', show: show(4) }]
});

test('Trakt library: episodes count without specials, resets and anime are known', () => {
  const items = library();
  const one = traktView(items.get('tv:1'), tv());
  assert.equal(one.ep, 6, 'five in season 1 and one in season 2; the special does not count');
  assert.equal(one.rating, 8);
  assert.equal(traktView(items.get('tv:1'), tv({ key: 'tmdb:tv:1:s1', season: 1 })).ep, 5);
  assert.equal(traktView(items.get('tv:1'), tv({ key: 'tmdb:tv:1:s1', season: 1 })).rating, 6);
  assert.equal(traktView(items.get('tv:1'), tv({ key: 'tmdb:tv:1:s3', season: 3 })).list, true);
  assert.equal(traktView(items.get('tv:2'), tv({ id: 2 })).ep, 1, 'an episode watched before the reset is not counted');
  assert.equal(items.get('tv:2').anime, true);
  assert.equal(items.get('tv:4').drop, true);
  assert.deepEqual(traktView(items.get('movie:7'), film()), { ep: 1, plays: 2, rating: 0, list: false, drop: false, at: Date.parse('2026-05-05T00:00:00.000Z') });
});

test('Trakt changes come in field by field', () => {
  const snap = { ep: 4, plays: 0, rating: 7, list: false, drop: false };
  const e = tv({ status: 'CURRENT', progress: 4, score: 7, updatedAt: 1 });
  const view = { ep: 6, plays: 0, rating: 7, list: false, drop: false, at: Date.parse('2026-12-01T10:00:00Z') };
  const { entry, take } = fromTrakt(e, view, snap);
  assert.deepEqual(take, ['ep']);
  assert.equal(entry.progress, 6);
  assert.equal(entry.status, 'CURRENT');
  // Reaching the end on Trakt finishes it here, dated the day it was watched.
  const done = fromTrakt(e, { ...view, ep: 10 }, snap).entry;
  assert.equal(done.status, 'COMPLETED');
  assert.equal(done.completedAt, '2026-12-01');
  // A rating on Trakt is kept in your score format.
  assert.equal(fromTrakt(tv({ scoreFormat: 'POINT_100', score: 70 }), { ...snap, rating: 9, at: 5 }, { ...snap, rating: 7 }).entry.score, 90);
  // Dropped on Trakt drops it here; a finished season stays finished.
  assert.equal(fromTrakt(e, { ...snap, drop: true, at: 5 }, snap).entry.status, 'DROPPED');
  assert.equal(fromTrakt(tv({ status: 'COMPLETED', progress: 10 }), { ...snap, drop: true, at: 5 }, snap).entry.status, 'COMPLETED');
});

test('A change waiting here beats an older one on Trakt', () => {
  const snap = { ep: 4, plays: 0, rating: 7, list: false, drop: false };
  const e = tv({ status: 'CURRENT', progress: 5, editedAt: 2000, updatedAt: 2000 });
  assert.equal(fromTrakt(e, { ...snap, ep: 6, at: 1000 }, snap, { pending: true }).entry.progress, 5);
  assert.equal(fromTrakt(e, { ...snap, ep: 6, at: 3000 }, snap, { pending: true }).entry.progress, 6);
});

test('Paused and Rewatching stay here', () => {
  const snap = { ep: 10, plays: 0, rating: 0, list: false, drop: false };
  const paused = tv({ status: 'PAUSED', progress: 3 });
  assert.equal(fromTrakt(paused, { ...snap, ep: 5, at: 5 }, { ...snap, ep: 3 }).entry.status, 'PAUSED');
  const again = tv({ status: 'REPEATING', progress: 2 });
  assert.equal(localView(again, snap).ep, 10, 'while rewatching, Trakt keeps the show as watched');
  assert.deepEqual(fromTrakt(again, { ...snap, at: 5 }, snap).take, []);
});

test('First match: nothing watched is lost, and the newer side wins the rest', () => {
  const e = tv({ status: 'CURRENT', progress: 8, score: 9, updatedAt: Date.parse('2026-12-10T00:00:00Z') });
  const view = { ep: 6, plays: 0, rating: 8, list: false, drop: false, at: Date.parse('2026-12-01T00:00:00Z') };
  const r = fromTrakt(e, view, undefined);
  assert.deepEqual(r.take, []);
  assert.equal(r.push, true);
  const older = fromTrakt({ ...e, progress: 3, updatedAt: 1 }, view, undefined);
  assert.deepEqual(older.take, ['ep', 'rating']);
  assert.equal(older.entry.progress, 6);
  assert.equal(older.entry.score, 8);
});

test('A title on Trakt that is not here is added with its status', () => {
  const items = library();
  const e = entryFromTrakt(items.get('tv:1'), 'POINT_10');
  assert.equal(e.key, 'tmdb:tv:1');
  assert.equal(e.status, 'CURRENT');
  assert.equal(e.progress, 6);
  assert.equal(e.score, 8);
  assert.equal(e.needsDetails, true);
  assert.equal(entryFromTrakt(items.get('tv:3'), 'POINT_10').status, 'PLANNING');
  assert.equal(entryFromTrakt(items.get('tv:4'), 'POINT_10').status, 'DROPPED');
  const m = entryFromTrakt(items.get('movie:7'), 'POINT_5');
  assert.equal(m.status, 'COMPLETED');
  assert.equal(m.repeat, 1);
  assert.equal(m.completedAt, '2026-05-05');
});

test('What goes to Trakt: new episodes, ratings, watchlist and drops', () => {
  const snap = { ep: 4, plays: 0, rating: 7, list: false, drop: false };
  const { out, next } = traktChanges(tv({ status: 'CURRENT', progress: 6, score: 8 }), snap, Date.parse('2026-12-28T00:00:00Z'));
  assert.deepEqual(out.history.map(p => [p.season, p.episode]), [[1, 5], [2, 1]]);
  assert.equal(out.history[0].watched_at, '2026-12-28T00:00:00.000Z');
  assert.deepEqual(out.rate, [{ type: 'show', ids: { tmdb: 1 }, rating: 8, rated_at: '2026-12-28T00:00:00.000Z' }]);
  assert.equal(next.ep, 6);
  // Going back takes the episodes off Trakt's history.
  assert.deepEqual(traktChanges(tv({ status: 'CURRENT', progress: 3, score: 7 }), snap).out.unhistory.map(p => [p.season, p.episode]), [[1, 4]]);
  // Planning is the watchlist; dropped is Trakt's drop.
  assert.deepEqual(traktChanges(tv({ status: 'PLANNING' }), EMPTY).out.list, [{ type: 'show', ids: { tmdb: 1 } }]);
  const dropped = traktChanges(tv({ status: 'DROPPED', progress: 4, score: 7 }), snap).out;
  assert.deepEqual(dropped.drop, [{ type: 'show', ids: { tmdb: 1 } }]);
  assert.equal(dropped.unhistory.length, 0);
  // A season on its own is rated and listed as that season.
  assert.deepEqual(traktChanges(tv({ key: 'tmdb:tv:1:s2', season: 2, status: 'PLANNING', score: 5 }), EMPTY).out.list, [{ type: 'season', ids: { tmdb: 1 }, season: 2 }]);
});

test('A whole series waits for its seasons before episodes go', () => {
  const r = traktChanges(tv({ seasons: null, status: 'CURRENT', progress: 2 }), { ...EMPTY });
  assert.equal(r.wait, true);
  assert.equal(r.out.history.length, 0);
  assert.equal(r.next.ep, 0);
});

test('Rewatching sends plays, never takes history away', () => {
  const snap = { ep: 10, plays: 0, rating: 0, list: false, drop: false };
  const start = traktChanges(tv({ status: 'REPEATING', progress: 0, repeat: 0 }), snap);
  assert.equal(start.out.unhistory.length, 0);
  assert.equal(start.next.rep, 0);
  const two = traktChanges(tv({ status: 'REPEATING', progress: 2 }), { ...snap, rep: 0 });
  assert.deepEqual(two.out.history.map(p => [p.season, p.episode]), [[1, 1], [1, 2]]);
  assert.equal(two.next.rep, 2);
  const done = traktChanges(tv({ status: 'COMPLETED', progress: 10, repeat: 1 }), { ...snap, rep: 8 });
  assert.deepEqual(done.out.history.map(p => [p.season, p.episode]), [[2, 4], [2, 5]]);
  assert.equal(done.next.rep, undefined);
  // A movie watched again is one more play.
  const film2 = traktChanges(film({ status: 'COMPLETED', progress: 1, repeat: 1 }), { ...EMPTY, ep: 1, plays: 1 });
  assert.equal(film2.out.history.length, 1);
});

test('A title never on Trakt goes with the date it was finished', () => {
  const { out } = traktChanges(film({ status: 'COMPLETED', progress: 1, completedAt: '2019-04-02' }), undefined);
  assert.equal(out.history[0].watched_at, '2019-04-02T12:00:00.000Z');
});

test('Removing here clears Trakt watchlist and rating, never history', () => {
  const out = traktRemoval({ kind: 'tv', id: 1, season: null, snap: { ep: 5, rating: 8, list: true } });
  assert.deepEqual(out.unrate, [{ type: 'show', ids: { tmdb: 1 } }]);
  assert.deepEqual(out.unlist, [{ type: 'show', ids: { tmdb: 1 } }]);
  assert.equal(out.unhistory.length, 0);
});

test('Request bodies group episodes by show and season', () => {
  const body = traktBody([
    { type: 'episode', ids: { tmdb: 1 }, season: 1, episode: 5, watched_at: 'x' },
    { type: 'episode', ids: { tmdb: 1 }, season: 2, episode: 1, watched_at: 'x' },
    { type: 'movie', ids: { tmdb: 7 }, watched_at: 'y' },
    { type: 'show', ids: { tmdb: 3 }, rating: 9, rated_at: 'z' },
    { type: 'season', ids: { tmdb: 1 }, season: 2, rating: 6 }
  ]);
  assert.deepEqual(body.movies, [{ ids: { tmdb: 7 }, watched_at: 'y' }]);
  assert.deepEqual(body.shows, [{ ids: { tmdb: 3 }, rating: 9, rated_at: 'z' },
    { ids: { tmdb: 1 }, seasons: [{ number: 1, episodes: [{ number: 5, watched_at: 'x' }] }, { number: 2, episodes: [{ number: 1, watched_at: 'x' }], rating: 6 }] }]);
});

test('Scores become Trakt’s 1 to 10', () => {
  assert.equal(traktRating({ score: 85, scoreFormat: 'POINT_100' }), 9);
  assert.equal(traktRating({ score: 3, scoreFormat: 'POINT_5' }), 6);
  assert.equal(traktRating({ score: 2, scoreFormat: 'POINT_100' }), 1);
  assert.equal(traktRating({ score: 0, scoreFormat: 'POINT_10' }), 0);
});

test('Sign-in address carries a PKCE challenge and no secret', async () => {
  const { url, verifier, state } = await traktSignInUrl('abc123', 'https://example.github.io/Orrery/');
  const u = new URL(url);
  assert.equal(u.origin, 'https://auth.trakt.tv');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('state'), state);
  assert.ok(verifier.length >= 43 && verifier.length <= 128);
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
  assert.equal(u.searchParams.get('code_challenge'), digest);
  assert.equal(u.searchParams.get('client_secret'), null);
});

test('First match: a score beats no score on either side', () => {
  const view = { ep: 6, plays: 0, rating: 8, list: false, drop: false, at: Date.parse('2025-01-01T00:00:00Z') };
  // Never scored here but edited recently: Trakt's older 8 still comes in, and nothing clears it on Trakt.
  const unscored = fromTrakt(tv({ status: 'CURRENT', progress: 6, score: 0, updatedAt: Date.parse('2026-12-27T00:00:00Z') }), view, undefined);
  assert.deepEqual(unscored.take, ['rating']);
  assert.equal(unscored.entry.score, 8);
  assert.equal(unscored.push, false);
  // Scored here, not on Trakt, and Trakt is newer: the score here stays and goes to Trakt.
  const scored = fromTrakt(tv({ status: 'CURRENT', progress: 6, score: 7, updatedAt: 1 }), { ...view, rating: 0, at: Date.parse('2026-12-27T00:00:00Z') }, undefined);
  assert.deepEqual(scored.take, []);
  assert.equal(scored.push, true);
  assert.equal(scored.entry.score, 7);
  // Both scored: the newer one wins.
  assert.equal(fromTrakt(tv({ progress: 6, status: 'CURRENT', score: 7, updatedAt: 1 }), view, undefined).entry.score, 8);
  assert.equal(fromTrakt(tv({ progress: 6, status: 'CURRENT', score: 7, updatedAt: Date.parse('2026-12-27T00:00:00Z') }), view, undefined).entry.score, 7);
});

test('First match: episodes that catch Trakt up carry the finish date', () => {
  const e = tv({ status: 'COMPLETED', progress: 10, completedAt: '2021-03-04' });
  const { out } = traktChanges(e, { ep: 8, plays: 0, rating: 0, list: false, drop: false, fresh: true });
  assert.deepEqual(out.history.map(p => [p.season, p.episode, p.watched_at]), [[2, 4, '2021-03-04T12:00:00.000Z'], [2, 5, '2021-03-04T12:00:00.000Z']]);
  // After that first send, later episodes are watched now.
  const later = traktChanges(tv({ status: 'CURRENT', progress: 9, completedAt: '2021-03-04' }), { ep: 8, plays: 0, rating: 0, list: false, drop: false }, Date.parse('2026-12-28T00:00:00Z'));
  assert.equal(later.out.history[0].watched_at, '2026-12-28T00:00:00.000Z');
});

test('A pasted Client ID is cleaned up', () => {
  const hex = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2';
  assert.equal(traktClientIdFrom(hex), hex);
  assert.equal(traktClientIdFrom(` ${hex}\n`), hex);
  assert.equal(traktClientIdFrom(`Client ID: ${hex}`), hex);
  assert.equal(traktClientIdFrom(`\u200b${hex.slice(0, 32)}\u00a0${hex.slice(32)}`), hex);
  assert.equal(traktClientIdFrom('Ab-12_cdEFgh34ijKL56'), 'Ab-12_cdEFgh34ijKL56', 'a newer ID format is taken too');
  assert.equal(traktClientIdFrom(''), '');
  assert.equal(traktClientIdFrom('Orrery'), '');
  assert.equal(traktClientIdFrom('https://trakt.tv/oauth/applications/123'), '');
});

test('Removing clears Trakt history only when chosen', () => {
  const show = { kind: 'tv', id: 1, season: null, snap: { ep: 5, plays: 0, rating: 0, list: false } };
  assert.deepEqual(traktRemoval(show).unhistory, []);
  assert.deepEqual(traktRemoval({ ...show, history: 'yes' }).unhistory, [], 'only a real yes from the window counts');
  assert.deepEqual(traktBody(traktRemoval({ ...show, history: true }).unhistory), { shows: [{ ids: { tmdb: 1 } }] });
  assert.deepEqual(traktBody(traktRemoval({ ...show, season: 2, history: true }).unhistory), { shows: [{ ids: { tmdb: 1 }, seasons: [{ number: 2 }] }] });
  assert.deepEqual(traktBody(traktRemoval({ kind: 'movie', id: 7, season: null, snap: { ep: 1, plays: 2 }, history: true }).unhistory), { movies: [{ ids: { tmdb: 7 } }] });
});

test('Episodes sent are never taken back by an answer that does not show them yet', () => {
  const e = tv({ status: 'COMPLETED', progress: 10 });
  const sentAt = Date.parse('2026-12-30T04:00:00Z');
  const snap = { ep: 10, plays: 0, rating: 0, list: false, drop: false, at: sentAt };
  // Trakt's answer has none of them, and nothing on Trakt changed since: progress stays.
  const stale = fromTrakt(e, { ep: 0, plays: 0, rating: 0, list: false, drop: false, at: Date.parse('2026-12-01T00:00:00Z') }, snap);
  assert.deepEqual(stale.take, []);
  assert.equal(stale.entry.progress, 10);
  // History removed on Trakt after the last sync does come back as fewer episodes.
  const removed = fromTrakt(tv({ status: 'CURRENT', progress: 6 }), { ep: 4, plays: 0, rating: 0, list: false, drop: false, at: sentAt + 60e3 }, { ...snap, ep: 6 });
  assert.equal(removed.entry.progress, 4);
  // A movie's plays are kept the same way.
  const m = fromTrakt(film({ status: 'COMPLETED', progress: 1, repeat: 1 }), { ep: 0, plays: 0, rating: 0, list: false, drop: false, at: 0 }, { ep: 1, plays: 2, rating: 0, list: false, drop: false, at: sentAt });
  assert.equal(m.entry.status, 'COMPLETED');
  assert.equal(m.entry.repeat, 1);
});

test('Titles Trakt could not find are named from its answers', () => {
  const missing = traktNotFound([{ added: { episodes: 3 }, not_found: { shows: [{ ids: { tmdb: 5 } }], movies: [{ ids: { tmdb: 7 } }], episodes: [] } }, null, {}]);
  assert.deepEqual([...missing].sort(), ['movie:7', 'tv:5']);
});

test('A send that partly fails keeps what went, so episodes are never sent twice', () => {
  // Watching, 4 episodes, rated 8, while Trakt had 2 episodes and the title on its watchlist.
  const e = tv({ status: 'CURRENT', progress: 4, score: 8 });
  const snap = { ep: 2, plays: 0, rating: 0, list: true, drop: false, at: 1 };
  const { out, next } = traktChanges(e, snap, Date.parse('2026-12-30T12:00:00Z'));
  assert.equal(out.history.length, 2, 'episodes 3 and 4');
  assert.deepEqual([...traktGroupsOf(out)].sort(), ['history', 'list', 'rating']);
  // The watchlist removal is turned down (say, a Trakt limit); history and ratings went.
  const landed = traktLanded(snap, next, new Set(['list']));
  assert.equal(landed.ep, 4);
  assert.equal(landed.rating, 8);
  assert.equal(landed.list, true, 'the watchlist still has it as far as Trakt knows');
  // The next try sends only the watchlist change.
  const again = traktChanges(e, landed, Date.parse('2026-12-30T12:10:00Z')).out;
  assert.equal(again.history.length, 0, 'no episode goes twice');
  assert.equal(again.rate.length, 0);
  assert.equal(again.unlist.length, 1);
  // With nothing failed, the record is simply the new one.
  assert.deepEqual(traktLanded(snap, next, new Set()), next);
});

test('A failed watch history send keeps the first-match dating; one that went drops it', () => {
  const snap = { ep: 0, plays: 0, rating: 0, list: false, drop: false, fresh: true };
  const next = { ep: 5, plays: 0, rating: 7, list: false, drop: false };
  assert.equal(traktLanded(snap, next, new Set(['history'])).fresh, true);
  assert.equal(traktLanded(snap, next, new Set(['history'])).ep, 0);
  assert.equal(traktLanded(snap, next, new Set(['rating'])).fresh, undefined);
  assert.equal(traktLanded(snap, next, new Set(['rating'])).ep, 5);
});

test('Every part Trakt is sent belongs to one group', () => {
  for (const [part] of TRAKT_SENDS) assert.ok(traktGroup(part), part);
  assert.equal(Object.values(TRAKT_GROUPS).flat().length, TRAKT_SENDS.length);
});

test('A history send counts only what Trakt says it added', () => {
  const parts = [{ type: 'episode' }, { type: 'episode' }, { type: 'movie' }];
  assert.equal(historyTaken(parts, { added: { episodes: 2, movies: 1 } }).short, false);
  assert.equal(historyTaken(parts, { added: { episodes: 0, movies: 0 } }).short, true);
  assert.equal(historyTaken(parts, null).short, true);
  assert.deepEqual(historyTaken(parts, { added: { episodes: 1, movies: 1 } }), { sentEpisodes: 2, sentMovies: 1, episodes: 1, movies: 1, already: 0, short: true });
});

test('Plays Trakt already had (updated) count as on Trakt', () => {
  const parts = [{ type: 'episode' }, { type: 'episode' }, { type: 'movie' }];
  const taken = historyTaken(parts, { added: { episodes: 0, movies: 0 }, updated: { episodes: 2, movies: 1 } });
  assert.equal(taken.short, false);
  assert.equal(taken.already, 3);
  assert.equal(historyTaken(parts, { added: { episodes: 1, movies: 0 }, updated: { episodes: 0, movies: 1 } }).short, true);
});

test('Episodes in the watch history count when the watched list leaves the show out', () => {
  const show = id => ({ title: 'S' + id, ids: { tmdb: id, trakt: id } });
  const ep = (id, season, number, at = '2026-01-01T00:00:00Z') => ({ id: id * 1000 + season * 100 + number, type: 'episode', watched_at: at, show: show(id), episode: { season, number, ids: { trakt: id * 1000 + season * 100 + number } } });
  const items = traktLibrary({
    shows: [{ last_watched_at: '2026-01-01T00:00:00Z', show: show(1), seasons: [{ number: 1, episodes: [{ number: 1, last_watched_at: '2026-01-01T00:00:00Z' }] }] }],
    history: [ep(1, 1, 1), ep(1, 1, 2), ep(2, 1, 1), ep(2, 1, 2), ep(2, 1, 2), ep(2, 2, 1)]
  });
  assert.equal(traktView(items.get('tv:1'), { kind: 'tv', season: null }).ep, 2);
  assert.equal(traktView(items.get('tv:2'), { kind: 'tv', season: null }).ep, 3);
  assert.equal(traktView(items.get('tv:2'), { kind: 'tv', season: 2 }).ep, 1);
  assert.ok(items.get('tv:2').fromHistory);
});

test('Episodes in the watch history from before a reset on Trakt do not count', () => {
  const show = { title: 'S', ids: { tmdb: 3 } };
  const items = traktLibrary({
    shows: [{ last_watched_at: '2026-03-01T00:00:00Z', reset_at: '2026-02-01T00:00:00Z', show, seasons: [{ number: 1, episodes: [{ number: 1, last_watched_at: '2026-03-01T00:00:00Z' }] }] }],
    history: [{ id: 1, type: 'episode', watched_at: '2026-01-01T00:00:00Z', show, episode: { season: 1, number: 2 } }]
  });
  assert.equal(traktView(items.get('tv:3'), { kind: 'tv', season: null }).ep, 1);
});

test('Titles with more watched here than Trakt showed are found', () => {
  const snap = { ep: 10, plays: 0, rating: 0, list: false, drop: false };
  const behind = tv({ status: 'COMPLETED', progress: 10, trakt: snap, traktSeen: { ep: 0, plays: 0 } });
  const even = tv({ key: 'tmdb:tv:2', id: 2, status: 'COMPLETED', progress: 10, trakt: snap, traktSeen: { ep: 10, plays: 0 } });
  const unread = tv({ key: 'tmdb:tv:3', id: 3, status: 'COMPLETED', progress: 10, trakt: snap });
  const again = tv({ key: 'tmdb:tv:4', id: 4, status: 'REPEATING', progress: 2, trakt: snap, traktSeen: { ep: 0, plays: 0 } });
  const movie = film({ status: 'COMPLETED', progress: 1, trakt: { ...snap, ep: 1, plays: 1 }, traktSeen: { ep: 0, plays: 0 } });
  assert.deepEqual(historyBehind([behind, even, unread, again, movie]).map(e => e.key), ['tmdb:tv:1', 'tmdb:movie:7']);
});

test('A show on Trakt with more than one season comes in as one title per season', () => {
  const show = { title: 'Long Show', year: 2020, ids: { tmdb: 8 } };
  const ep = (season, number) => ({ id: season * 100 + number, type: 'episode', watched_at: '2026-01-01T00:00:00Z', show, episode: { season, number } });
  const items = traktLibrary({
    history: [ep(1, 1), ep(1, 2), ep(2, 1), ep(0, 1)],
    watchlist: [{ type: 'season', listed_at: '2026-01-02T00:00:00Z', show, season: { number: 3 } }],
    ratings: [{ type: 'season', rating: 9, rated_at: '2026-01-01T00:00:00Z', show, season: { number: 1 } }]
  });
  const it = items.get('tv:8');
  assert.deepEqual(traktSeasons(it), [1, 2, 3]);
  const made = entriesFromTrakt(it, 'POINT_10');
  assert.deepEqual(made.map(e => e.key), ['tmdb:tv:8:s1', 'tmdb:tv:8:s2', 'tmdb:tv:8:s3']);
  assert.deepEqual(made.map(e => [e.season, e.progress, e.status, e.title]), [
    [1, 2, 'CURRENT', 'Long Show: Season 1'], [2, 1, 'CURRENT', 'Long Show: Season 2'], [3, 0, 'PLANNING', 'Long Show: Season 3']]);
  assert.equal(made[0].score, 9);
  assert.ok(made.every(e => e.fromTrakt && e.needsDetails && e.format === 'SEASON'));
  assert.equal(entriesFromTrakt(it, 'POINT_10', { perSeason: false })[0].key, 'tmdb:tv:8');
  const one = traktLibrary({ history: [ep(1, 1)] }).get('tv:8');
  assert.deepEqual(entriesFromTrakt(one, 'POINT_10').map(e => e.key), ['tmdb:tv:8']);
});

test('A Paused or Dropped list on Trakt is read as movies, whole shows and seasons', () => {
  const keys = statusListKeys([
    { type: 'movie', movie: { ids: { tmdb: 7 } } }, { type: 'show', show: { ids: { tmdb: 8 } } },
    { type: 'season', show: { ids: { tmdb: 9 } }, season: { number: 2 } }, { type: 'episode', show: { ids: { tmdb: 10 } } }]);
  assert.deepEqual([...keys].sort(), ['movie:7', 'tv:8', 'tv:9:s2']);
  assert.ok(onStatusList(keys, { kind: 'tv', id: 8, season: 3 }), 'a season of a whole show on the list');
  assert.ok(onStatusList(keys, { kind: 'tv', id: 9, season: 2 }));
  assert.ok(!onStatusList(keys, { kind: 'tv', id: 9, season: 1 }));
  assert.ok(!onStatusList(keys, { kind: 'tv', id: 9, season: null }));
});

test('Paused syncs through the list: a change on one side is taken, and this device wins a clash', () => {
  const e = (key, status, was, extra = {}) => ({ key, kind: 'tv', id: Number(key.split(':')[2]), season: null, status, progress: 3, total: 10, ...(was !== undefined && { traktLists: { paused: was } }), ...extra });
  const keys = new Set(['tv:1', 'tv:3', 'tv:5']);
  const plan = statusListPlan([
    e('tmdb:tv:1', 'CURRENT'),          // first sync, paused on another device: take it
    e('tmdb:tv:2', 'PAUSED'),           // first sync, paused here only: add
    e('tmdb:tv:3', 'CURRENT', false),   // added on Trakt since: take it
    e('tmdb:tv:4', 'CURRENT', true),    // taken off Trakt since, still Paused here? no: here was resumed
    e('tmdb:tv:5', 'CURRENT', true),    // resumed here: take it off the list
    e('tmdb:tv:6', 'PAUSED', true)      // taken off Trakt (resumed elsewhere), not changed here: resume here
  ], 'paused', keys);
  assert.deepEqual(plan.take, [['tmdb:tv:1', true], ['tmdb:tv:3', true], ['tmdb:tv:6', false]]);
  assert.deepEqual(plan.add.map(x => x.key), ['tmdb:tv:2']);
  assert.deepEqual(plan.remove.map(x => x.key), ['tmdb:tv:4', 'tmdb:tv:5']);
  assert.equal(withStatusList({ status: 'CURRENT', progress: 2 }, 'paused', true).status, 'PAUSED');
  assert.equal(withStatusList({ status: 'PAUSED', progress: 2, total: 5 }, 'paused', false).status, 'CURRENT');
  assert.equal(withStatusList({ status: 'PAUSED', progress: 0 }, 'paused', false).status, 'PLANNING');
  assert.equal(withStatusList({ status: 'DROPPED', progress: 5, total: 5 }, 'dropped', false).status, 'COMPLETED');
  assert.equal(withStatusList({ status: 'COMPLETED', progress: 5 }, 'paused', false).status, 'COMPLETED');
});

test('Titles go to a list as movies, whole shows and seasons under their show', () => {
  assert.deepEqual(statusListBody([
    { kind: 'movie', id: 7 }, { kind: 'tv', id: 8, season: null }, { kind: 'tv', id: 9, season: 1 }, { kind: 'tv', id: 9, season: 2 }]),
    { movies: [{ ids: { tmdb: 7 } }], shows: [{ ids: { tmdb: 8 } }, { ids: { tmdb: 9 }, seasons: [{ number: 1 }, { number: 2 }] }] });
});
