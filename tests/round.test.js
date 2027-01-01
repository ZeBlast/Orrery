import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, select, mergeStates, animeTwins, yearReview, reviewYears, sharedQuery, newEntry } from '../model.js';

test('search text ignores accents, capitals and punctuation', () => {
  assert.equal(fold('Pokémon: Re:Zero — Kaguya-sama!'), 'pokemon re zero kaguya sama');
  const entries = { a: newEntry({ key: 'a', kind: 'anime', title: 'Pokémon Journeys', titles: [] }), b: newEntry({ key: 'b', kind: 'anime', title: 'Other', titles: [] }) };
  assert.deepEqual(select(entries, { query: 'pokemon' }).map(e => e.key), ['a']);
  assert.deepEqual(select(entries, { query: 'POKÉMON journeys' }).map(e => e.key), ['a']);
});

test('two windows: the changes made in each survive', () => {
  const base = { rev: 1, entries: { a: { p: 1 }, b: { p: 1 }, c: { p: 1 } }, outbox: {}, view: 'grid', customLists: [] };
  // The other window saved first: +1 on a, and a change waiting to send for a.
  const stored = { rev: 2, entries: { a: { p: 2 }, b: { p: 1 }, c: { p: 1 } }, outbox: { a: { op: 'save' } }, view: 'grid', customLists: [] };
  // This window, still on the old copy: +1 on b, removed c, changed the view, and b waiting to send.
  const mine = { rev: 1, entries: { a: { p: 1 }, b: { p: 2 } }, outbox: { b: { op: 'save' } }, view: 'rows', customLists: [] };
  const out = mergeStates(stored, mine, base);
  assert.deepEqual(out.entries, { a: { p: 2 }, b: { p: 2 } });
  assert.deepEqual(out.outbox, { a: { op: 'save' }, b: { op: 'save' } });
  assert.equal(out.view, 'rows');
  assert.equal(out.rev, 2);
  // Nothing changed here: the other window's copy is taken as it is.
  assert.deepEqual(mergeStates(stored, base, base), stored);
});

test('TV titles that look like an anime from AniList are found, live action is not', () => {
  const ani = (id, title, titles) => newEntry({ key: `anilist:${id}`, source: 'anilist', kind: 'anime', id, title, titles });
  const tv = (id, title, extra = {}) => newEntry({ key: `tmdb:tv:${id}:s1`, source: 'tmdb', kind: 'tv', id, season: 1, title, titles: [], ...extra });
  const entries = Object.fromEntries([
    ani(1, 'Shingeki no Kyojin', ['Shingeki no Kyojin', 'Attack on Titan', '進撃の巨人']),
    ani(2, 'ONE PIECE', ['ONE PIECE', 'ワンピース']),
    tv(10, 'Attack on Titan: Season 1'),
    tv(11, 'One Piece: Season 1', { fetchedAt: 1, animation: false, country: 'US', tags: [] }),
    tv(12, 'Breaking Bad: Season 1'),
    tv(13, '進撃の巨人', { fetchedAt: 1, animation: true, country: 'JP' })
  ].map(e => [e.key, e]));
  assert.deepEqual(animeTwins(entries).map(p => [p.tv.id, p.anime.id]), [[10, 1], [13, 1]]);
  assert.deepEqual(animeTwins(entries, { 'tmdb:tv:10:s1': true }).map(p => p.tv.id), [13]);
});

test('a year in review counts what was finished that year', () => {
  const e = (key, kind, patch) => newEntry({ key, kind, title: key, titles: [], total: 12, duration: 24, genres: ['Drama'], ...patch });
  const entries = {
    a: e('a', 'anime', { status: 'COMPLETED', completedAt: '2026-03-02', score: 9, progress: 12 }),
    b: e('b', 'movie', { status: 'COMPLETED', completedAt: '2026-11', score: 7, total: 1, duration: 120, progress: 1 }),
    c: e('c', 'anime', { status: 'COMPLETED', completedAt: '2025-12-30', score: 10 }),
    d: e('d', 'manga', { status: 'CURRENT', startedAt: '2026-05-01', total: 100 })
  };
  const r = yearReview(entries, 2026);
  assert.equal(r.count, 2);
  assert.deepEqual(r.kinds, { anime: 1, manga: 0, tv: 0, movie: 1 });
  assert.equal(r.episodes, 12);
  assert.equal(r.hours, (12 * 24 + 120) / 60);
  assert.equal(r.months[2], 1);
  assert.equal(r.months[10], 1);
  assert.deepEqual(r.top.map(x => x.key), ['a', 'b']);
  assert.equal(r.started, 1);
  assert.deepEqual(reviewYears(entries), [2026, 2025]);
});

test('what a shared link or text searches for', () => {
  assert.equal(sharedQuery({ url: 'https://anilist.co/anime/154587/Sousou-no-Frieren/' }), 'Sousou no Frieren');
  assert.equal(sharedQuery({ url: 'https://www.themoviedb.org/tv/1399-game-of-thrones' }), 'game of thrones');
  assert.equal(sharedQuery({ url: 'https://trakt.tv/shows/the-bear-2022' }), 'the bear');
  assert.equal(sharedQuery({ title: 'Breaking Bad (TV Series 2008–2013) - IMDb', url: 'https://www.imdb.com/title/tt0903747/' }), 'Breaking Bad');
  assert.equal(sharedQuery({ text: "Check out Frieren: Beyond Journey's End on Crunchyroll! https://www.crunchyroll.com/series/GG5H5XQX4" }), "Frieren: Beyond Journey's End");
  assert.equal(sharedQuery({ title: 'Spider-Man: Across the Spider-Verse' }), 'Spider-Man: Across the Spider-Verse');
  assert.equal(sharedQuery({}), '');
});
