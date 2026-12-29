import test from 'node:test';
import assert from 'node:assert/strict';
import { convertScore, showScore, newEntry, applyRules, entryFromAniList, mergeImport, missingFromAniList, compareTitles, watchOptions, watchRegion, animeSeason, tmdbGenres, mediaFromTmdb, select, stats, stripTmdb, tmdbAge, needsRefresh,
  seasonEpisode, absoluteEpisode, anilistAiring, behind, isUpNext, aniListInput, fuzzyInput, mediaFromAniList } from '../model.js';

const row = (patch = {}) => ({
  status: 'COMPLETED', score: 8.5, progress: 12, repeat: 1, updatedAt: 100, createdAt: 50, notes: 'n',
  customLists: [{ name: 'Best', enabled: true }, { name: 'Other', enabled: false }],
  startedAt: { year: 2020, month: 3, day: null }, completedAt: { year: 2020, month: 4, day: 2 },
  media: { id: 1, type: 'ANIME', format: 'TV', episodes: 12, duration: 24, genres: ['Drama'], title: { userPreferred: 'A', romaji: 'A', english: null, native: 'ア' }, description: 'x<br>&amp; <i>y</i>' },
  ...patch
});

test('import keeps scores, lists and partial dates exactly', () => {
  const e = entryFromAniList(row(), 'POINT_10_DECIMAL');
  assert.equal(e.score, 8.5);
  assert.deepEqual(e.customLists, ['Best']);
  assert.equal(e.startedAt, '2020-03');
  assert.equal(e.completedAt, '2020-04-02');
  assert.deepEqual(e.genres, ['Drama']);
  assert.equal(e.description, 'x\n& y');
  assert.equal(e.updatedAt, 100000);
});

test('score conversion', () => {
  assert.equal(convertScore(8.5, 'POINT_10_DECIMAL', 'POINT_100'), 85);
  assert.equal(convertScore(8.5, 'POINT_10_DECIMAL', 'POINT_10_DECIMAL'), 8.5);
  assert.equal(convertScore(85, 'POINT_100', 'POINT_5'), 4);
  assert.equal(convertScore(5, 'POINT_100', 'POINT_5'), 1, 'a scored title never becomes unscored');
  assert.equal(convertScore(3, 'POINT_3', 'POINT_10'), 9);
  assert.equal(convertScore(0, 'POINT_5', 'POINT_100'), 0);
  assert.equal(showScore(3, 'POINT_5'), '★★★☆☆');
});

test('progress and status bookkeeping', () => {
  const e = newEntry({ kind: 'tv', total: 3 });
  const started = applyRules(e, { ...e, progress: 1 }, '2026-01-01');
  assert.equal(started.status, 'CURRENT');
  assert.equal(started.startedAt, '2026-01-01');
  const done = applyRules(started, { ...started, progress: 9 }, '2026-01-05');
  assert.deepEqual([done.status, done.progress, done.completedAt], ['COMPLETED', 3, '2026-01-05']);
  const again = applyRules(done, { ...done, status: 'REPEATING' });
  assert.equal(again.progress, 0);
  assert.equal(applyRules(again, { ...again, progress: 3 }).repeat, 1);
});

test('re-import keeps newer local edits and removals', () => {
  const first = mergeImport({}, {}, [entryFromAniList(row(), 'POINT_10')]);
  assert.equal(first.count.added, 1);
  const edited = { 'anilist:1': { ...first.entries['anilist:1'], score: 3, editedAt: 200000 } };
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row(), 'POINT_10')]).entries['anilist:1'].score, 3);
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row({ updatedAt: 300, score: 9 }), 'POINT_10')]).entries['anilist:1'].score, 9);
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row(), 'POINT_10')], true).entries['anilist:1'].score, 8.5);
  const removed = mergeImport({}, { 'anilist:1': 200000 }, [entryFromAniList(row(), 'POINT_10')]);
  assert.deepEqual([removed.count.removed, Object.keys(removed.entries).length], [1, 0]);
});

test('TMDB genres use AniList names', () => {
  assert.deepEqual(tmdbGenres(['Science Fiction', 'Animation']), ['Sci-Fi']);
  assert.deepEqual(tmdbGenres(['Sci-Fi & Fantasy'], ['dragon']), ['Fantasy']);
  assert.deepEqual(tmdbGenres(['Sci-Fi & Fantasy']), ['Fantasy', 'Sci-Fi']);
  assert.deepEqual(tmdbGenres(['Drama'], ['psychological thriller']), ['Drama', 'Psychological', 'Thriller']);
});

test('TMDB seasons are separate titles', () => {
  const d = { id: 7, name: 'Show', first_air_date: '2010-01-01', number_of_episodes: 20, genres: [], seasons: [{ season_number: 2, name: 'Season 2', episode_count: 10, air_date: '2011-05-05' }] };
  const s = mediaFromTmdb('tv', d, 2);
  assert.deepEqual([s.key, s.title, s.total, s.year], ['tmdb:tv:7:s2', 'Show: Season 2', 10, 2011]);
  assert.equal(mediaFromTmdb('tv', d).total, 20);
});

test('filtering, sorting and stats across kinds', () => {
  const a = entryFromAniList(row(), 'POINT_10_DECIMAL');
  const b = newEntry({ key: 'tmdb:movie:2', kind: 'movie', title: 'B', genres: ['Drama'], status: 'COMPLETED', score: 90, scoreFormat: 'POINT_100', progress: 1, total: 1, duration: 120 });
  const all = { [a.key]: a, [b.key]: b };
  assert.deepEqual(select(all, { sort: 'score' }).map(e => e.title), ['B', 'A']);
  assert.deepEqual(select(all, { genres: ['Drama'], kind: 'movie' }).map(e => e.title), ['B']);
  assert.deepEqual(select(all, { list: 'Best' }).map(e => e.title), ['A']);
  const s = stats(all);
  assert.deepEqual([s.total, s.episodes, s.mean], [2, 24, 87.5]);
});

test('expired TMDB data is dropped and your own entries stay', () => {
  const media = mediaFromTmdb('movie', { id: 9, title: 'Film', overview: 'o', poster_path: '/p.jpg', genres: [{ name: 'Drama' }] });
  const e = newEntry({ ...media, score: 8, notes: 'mine', status: 'COMPLETED', progress: 1 });
  const s = stripTmdb(e);
  assert.deepEqual([s.title, s.cover, s.description, s.genres], ['Movie #9', '', '', []]);
  assert.deepEqual([s.id, s.score, s.notes, s.status, s.progress], [9, 8, 'mine', 'COMPLETED', 1]);
  assert.deepEqual(stripTmdb({ ...e, genres: ['Mine'], genresEdited: true }).genres, ['Mine']);
  assert.ok(tmdbAge(s) > 180 * 864e5, 'stripped entries are refetched');
  const anime = entryFromAniList(row(), 'POINT_10');
  assert.equal(stripTmdb(anime), anime);
});

test('shows still airing are checked often, everything else every five months', () => {
  const day = 864e5, now = 1000 * day;
  const d = { id: 3, name: 'Airing', status: 'Returning Series', number_of_episodes: 8, genres: [], seasons: [] };
  const show = newEntry({ ...mediaFromTmdb('tv', d), status: 'CURRENT', fetchedAt: now - 3 * day });
  assert.equal(show.airing, true);
  assert.equal(needsRefresh(show, now), true);
  assert.equal(needsRefresh({ ...show, fetchedAt: now - day }, now), false);
  assert.equal(needsRefresh({ ...show, status: 'COMPLETED' }, now), false, 'a finished one waits for the five-month refresh');
  assert.equal(needsRefresh({ ...show, airing: false }, now), false);
  assert.equal(mediaFromTmdb('tv', { ...d, status: 'Ended' }).airing, false);
  assert.equal(needsRefresh({ ...show, airing: false, fetchedAt: now - 151 * day }, now), true);
  assert.equal(needsRefresh(entryFromAniList(row(), 'POINT_10'), now), false);
});

test('a whole series reads as season and episode, and back', () => {
  const seasons = [{ number: 1, count: 10 }, { number: 2, count: 8 }];
  assert.deepEqual(seasonEpisode(seasons, 1), { season: 1, episode: 1 });
  assert.deepEqual(seasonEpisode(seasons, 10), { season: 1, episode: 10 });
  assert.deepEqual(seasonEpisode(seasons, 15), { season: 2, episode: 5 });
  assert.equal(seasonEpisode(seasons, 0), null);
  assert.equal(absoluteEpisode(seasons, 2, 5), 15);
  assert.equal(absoluteEpisode(seasons, 1, 3), 3);
});

test('TMDB shows know what aired and what airs next', () => {
  const d = { id: 4, name: 'S', status: 'Returning Series', number_of_episodes: 18, genres: [],
    seasons: [{ season_number: 0, episode_count: 3 }, { season_number: 1, episode_count: 10 }, { season_number: 2, episode_count: 8 }],
    last_episode_to_air: { season_number: 2, episode_number: 4 }, next_episode_to_air: { season_number: 2, episode_number: 5, air_date: '2027-01-08' } };
  const whole = mediaFromTmdb('tv', d);
  assert.deepEqual(whole.seasons, [{ number: 1, count: 10 }, { number: 2, count: 8 }], 'specials are left out');
  assert.equal(whole.aired, 14);
  assert.deepEqual(whole.next, { episode: 15, season: 2, seasonEpisode: 5, date: '2027-01-08' });
  const s1 = mediaFromTmdb('tv', d, 1), s2 = mediaFromTmdb('tv', d, 2);
  assert.deepEqual([s1.aired, s1.next, s1.seasons], [10, null, null]);
  assert.deepEqual([s2.aired, s2.next.episode], [4, 5]);
  assert.equal(mediaFromTmdb('movie', { id: 1, title: 'M', genres: [] }).next, null);
});

test('airing anime and what is up next', () => {
  const m = { id: 5, type: 'ANIME', status: 'RELEASING', episodes: 12, nextAiringEpisode: { episode: 6, airingAt: 2000 }, title: { romaji: 'X' } };
  assert.deepEqual(anilistAiring(m), { airing: true, next: { episode: 6, at: 2000000 }, aired: 5, total: 12 });
  assert.equal(anilistAiring({ ...m, status: 'FINISHED', nextAiringEpisode: null }).aired, 12);
  const e = newEntry({ ...mediaFromAniList(m), key: 'anilist:5', status: 'CURRENT', progress: 3 });
  assert.equal(behind(e), 2);
  assert.equal(behind({ ...e, status: 'PAUSED' }), 0);
  // A finished show has episodes left, not new ones.
  assert.equal(behind({ ...e, airing: false, aired: 12 }), 0);
  // A whole series counts new episodes only once you have reached the season that is airing.
  const show = { status: 'CURRENT', airing: true, aired: 14, seasons: [{ number: 1, count: 10 }, { number: 2, count: 8 }] };
  assert.equal(behind({ ...show, progress: 3 }), 0);
  assert.equal(behind({ ...show, progress: 10 }), 4);
  assert.equal(behind({ ...show, progress: 12 }), 2);
  const later = newEntry({ key: 'b', title: 'B', kind: 'tv', status: 'PLANNING', next: { episode: 1, date: '2099-01-01' } });
  const done = newEntry({ key: 'c', title: 'C', kind: 'anime', status: 'COMPLETED', aired: 12, progress: 12 });
  assert.equal(isUpNext(done), false);
  assert.deepEqual(select({ a: { ...e, key: 'a' }, b: later, c: done }, { upnext: true }).map(x => x.title), ['X', 'B']);
});

test('reverse order keeps titles with no value at the end', () => {
  const mk = (title, startedAt) => newEntry({ key: title, title, startedAt });
  const all = { a: mk('A', '2020-01-01'), b: mk('B', '2022-05'), c: mk('C', '') };
  assert.deepEqual(select(all, { sort: 'started' }).map(e => e.title), ['B', 'A', 'C']);
  assert.deepEqual(select(all, { sort: 'started', reverse: true }).map(e => e.title), ['A', 'B', 'C']);
  assert.deepEqual(select(all, { reverse: true }).map(e => e.title), ['C', 'B', 'A']);
});

test('stats by kind, score and year', () => {
  const all = {
    a: newEntry({ key: 'a', kind: 'anime', status: 'COMPLETED', progress: 12, total: 12, duration: 25, score: 9, scoreFormat: 'POINT_10', completedAt: '2025-03-01' }),
    b: newEntry({ key: 'b', kind: 'movie', status: 'COMPLETED', progress: 1, total: 1, duration: 120, score: 72, scoreFormat: 'POINT_100', completedAt: '2026' }),
    c: newEntry({ key: 'c', kind: 'tv', status: 'CURRENT', progress: 2, total: 8, duration: 60 })
  };
  const s = stats(all);
  assert.deepEqual(s.hoursByKind, { anime: 5, tv: 2, movie: 2 });
  assert.equal(s.scores[8], 1);
  assert.equal(s.scores[7], 1);
  assert.deepEqual(s.years, [['2026', 1], ['2025', 1]]);
  assert.deepEqual(s.statuses, { COMPLETED: 2, CURRENT: 1 });
});

test('what goes to AniList', () => {
  assert.deepEqual(fuzzyInput('2020-03'), { year: 2020, month: 3, day: null });
  assert.deepEqual(fuzzyInput(''), { year: null, month: null, day: null });
  const e = newEntry({ key: 'anilist:7', source: 'anilist', kind: 'anime', id: 7, status: 'CURRENT', score: 8.5, scoreFormat: 'POINT_10_DECIMAL',
    progress: 4, customLists: ['Best', 'Mine only'], startedAt: '2026-12-01', hidden: true });
  const input = aniListInput(e, ['Best']);
  assert.deepEqual([input.mediaId, input.scoreRaw, input.progress, input.hiddenFromStatusLists], [7, 85, 4, true]);
  assert.deepEqual(input.customLists, ['Best']);
  assert.deepEqual(input.startedAt, { year: 2026, month: 12, day: 1 });
  assert.equal('customLists' in aniListInput(e, null), false, 'unknown lists are not sent, so none are cleared');
});

test('starting or finishing fills in dates only when it is clear', () => {
  const paused = newEntry({ kind: 'tv', total: 8, status: 'PAUSED', progress: 0 });
  assert.equal(applyRules(paused, { ...paused, status: 'CURRENT' }, '2026-12-27').startedAt, '2026-12-27');
  const halfway = { ...paused, progress: 4 };
  assert.equal(applyRules(halfway, { ...halfway, status: 'CURRENT' }, '2026-12-27').startedAt, '', 'started some time before');
  const planned = newEntry({ kind: 'anime', total: 12 });
  const done = applyRules(planned, { ...planned, status: 'COMPLETED' }, '2026-12-27');
  assert.deepEqual([done.progress, done.startedAt, done.completedAt], [12, '2026-12-27', '2026-12-27']);
});

test('lists and status buttons follow your order', async () => {
  const { STATUSES } = await import('../model.js');
  assert.deepEqual(STATUSES, ['CURRENT', 'COMPLETED', 'PLANNING', 'REPEATING', 'PAUSED', 'DROPPED']);
});

test('a cleared date goes to AniList as an empty date, which clears it there', () => {
  const e = newEntry({ key: 'anilist:8', source: 'anilist', kind: 'anime', id: 8, status: 'COMPLETED', progress: 12, total: 12, startedAt: '', completedAt: '' });
  const input = aniListInput(e, null);
  assert.deepEqual([input.startedAt, input.completedAt], [{ year: null, month: null, day: null }, { year: null, month: null, day: null }]);
});

test('a date cleared here is not put back by a sync with an older AniList copy', () => {
  const old = newEntry({ key: 'anilist:8', source: 'anilist', kind: 'anime', id: 8, status: 'COMPLETED', startedAt: '', completedAt: '', updatedAt: 2000, editedAt: 2000 });
  const fromAniList = newEntry({ key: 'anilist:8', source: 'anilist', kind: 'anime', id: 8, status: 'COMPLETED', startedAt: '2020-01-05', completedAt: '2020-02-01', updatedAt: 1000 });
  const { entries } = mergeImport({ 'anilist:8': old }, {}, [fromAniList]);
  assert.deepEqual([entries['anilist:8'].startedAt, entries['anilist:8'].completedAt], ['', '']);
});

test('a description keeps its empty lines, with each AniList line break counted once', () => {
  const m = { id: 1, type: 'ANIME', title: { romaji: 'X' }, description: 'First.<br><br>\nSecond.<br>\nThird.' };
  assert.equal(mediaFromAniList(m).description, 'First.\n\nSecond.\nThird.');
});

test('titles sort with numbers in number order', () => {
  const t = title => newEntry({ key: title, kind: 'tv', title });
  const all = Object.fromEntries(['Show Season 10', 'Show Season 2', 'show Season 1', 'Title 108', 'Title 12'].map(n => [n, t(n)]));
  assert.deepEqual(select(all, {}).map(e => e.title), ['show Season 1', 'Show Season 2', 'Show Season 10', 'Title 12', 'Title 108']);
  assert.deepEqual(select(all, { reverse: true }).map(e => e.title)[0], 'Title 108');
  assert.equal(compareTitles({ title: 'A 2' }, { title: 'a 10' }) < 0, true);
});

test('titles gone from a signed-in AniList list are found, and nothing added here is', () => {
  const on = entryFromAniList({ ...row(), id: 77 }, 'POINT_10');
  const gone = { ...on, key: 'anilist:5', id: 5, listId: 88 };
  const addedHere = { ...on, key: 'anilist:6', id: 6, listId: null };
  const waiting = { ...on, key: 'anilist:7', id: 7, listId: 90 };
  const kept = { ...on, key: 'anilist:8', id: 8, listId: 91, keepHere: true };
  const film = newEntry({ key: 'tmdb:movie:1', source: 'tmdb', kind: 'movie', title: 'F' });
  const entries = Object.fromEntries([on, gone, addedHere, waiting, kept, film].map(e => [e.key, e]));
  assert.deepEqual(missingFromAniList(entries, [on], { 'anilist:7': { op: 'save' } }), ['anilist:5']);
});

test('where to watch: streaming first, rent or buy only when nothing streams', () => {
  const p = { results: { US: { link: 'https://www.themoviedb.org/tv/1/watch?locale=US',
    flatrate: [{ provider_name: 'Hulu', display_priority: 2 }, { provider_name: 'Netflix', display_priority: 1 }],
    ads: [{ provider_name: 'Netflix', display_priority: 1 }, { provider_name: 'Tubi', display_priority: 9 }],
    buy: [{ provider_name: 'Apple TV' }] }, GB: { buy: [{ provider_name: 'Apple TV' }], rent: [{ provider_name: 'Amazon' }], link: 'https://evil.example/' } } };
  assert.deepEqual(watchOptions(p, 'US'), { stream: ['Netflix', 'Hulu', 'Tubi'], other: [], link: 'https://www.themoviedb.org/tv/1/watch?locale=US' });
  assert.deepEqual(watchOptions(p, 'GB'), { stream: [], other: ['Amazon', 'Apple TV'], link: '' });
  assert.equal(watchOptions(p, 'FR'), null);
  assert.equal(watchRegion('', 'en-GB'), 'GB');
  assert.equal(watchRegion('CA', 'en-GB'), 'CA');
  assert.equal(watchRegion('', 'en'), 'US');
});

test('anime seasons follow AniList: winter starts in December', () => {
  const at = (y, m) => new Date(y, m, 15);
  assert.equal(animeSeason(at(2026, 11)).label, 'Winter 2027');
  assert.equal(animeSeason(at(2027, 0)).label, 'Winter 2027');
  assert.equal(animeSeason(at(2027, 2)).label, 'Spring 2027');
  assert.equal(animeSeason(at(2026, 8)).label, 'Fall 2026');
  assert.equal(animeSeason(at(2026, 11), -1).label, 'Fall 2026');
  assert.equal(animeSeason(at(2026, 9), 1).label, 'Winter 2027');
  assert.deepEqual(animeSeason(at(2027, 1), -1), { season: 'FALL', year: 2026, label: 'Fall 2026' });
});
