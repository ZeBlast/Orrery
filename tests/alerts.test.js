import test from 'node:test';
import assert from 'node:assert/strict';
import '../alerts.js';

const { recent, pick, place } = globalThis.OrreryAlerts;
const now = Date.parse('2026-12-30T12:00:00Z');
const anime = (id, patch = {}) => ({ key: `anilist:${id}`, source: 'anilist', kind: 'anime', id, title: `Anime ${id}`, status: 'CURRENT', progress: 3, ...patch });
const show = (patch = {}) => ({ key: 'tmdb:tv:9', source: 'tmdb', kind: 'tv', id: 9, season: null, title: 'Show', status: 'CURRENT', progress: 6,
  seasons: [{ number: 1, count: 5 }, { number: 2, count: 8 }], ...patch });

test('Alerts: a new episode of something you watch, once', () => {
  const entries = { 'anilist:1': anime(1) };
  const events = [{ key: 'anilist:1', episode: 4, label: 'Episode 4', at: now - 3600e3 }];
  const first = pick(entries, events, {}, 0, now);
  assert.deepEqual(first.alerts, [{ title: 'Anime 1', body: 'Episode 4 is out', tag: 'orrery-anilist:1', key: 'anilist:1' }]);
  assert.deepEqual(pick(entries, events, first.seen, 0, now).alerts, [], 'not twice');
});

test('Alerts: nothing for episodes seen, titles not being watched, or before alerts were on', () => {
  const events = [{ key: 'anilist:1', episode: 4, label: 'Episode 4', at: now - 3600e3 }];
  assert.equal(pick({ 'anilist:1': anime(1, { progress: 4 }) }, events, {}, 0, now).alerts.length, 0);
  assert.equal(pick({ 'anilist:1': anime(1, { status: 'PLANNING' }) }, events, {}, 0, now).alerts.length, 0);
  assert.equal(pick({ 'anilist:1': anime(1) }, events, {}, now - 60e3, now).alerts.length, 0);
  assert.equal(pick({ 'anilist:1': anime(1) }, [{ ...events[0], at: now - 4 * 864e5 }], {}, 0, now).alerts.length, 0, 'old news');
});

test('Alerts: more than three at once come as one', () => {
  const entries = Object.fromEntries([1, 2, 3, 4].map(i => [`anilist:${i}`, anime(i)]));
  const events = [1, 2, 3, 4].map(i => ({ key: `anilist:${i}`, episode: 4, label: 'Episode 4', at: now - i * 60e3 }));
  const { alerts, seen } = pick(entries, events, {}, 0, now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].title, '4 new episodes');
  assert.equal(Object.keys(seen).length, 4);
});

test('Alerts: TV episodes counted the way the title counts', () => {
  assert.equal(place(show(), 2, 3), 8);
  assert.equal(place(show({ season: 2, seasons: null }), 2, 3), 3);
  assert.equal(place(show({ season: 1, seasons: null }), 2, 3), null);
  assert.equal(place(show(), 0, 1), null, 'specials are not counted');
});

test('Alerts: AniList and TMDB are asked what aired in the last three days', async () => {
  const entries = { 'anilist:1': anime(1), 'tmdb:tv:9': show(), 'anilist:5': anime(5, { status: 'COMPLETED' }) };
  const calls = [];
  const get = async (url, init) => {
    calls.push(url);
    if (url.includes('anilist')) {
      const { variables } = JSON.parse(init.body);
      assert.deepEqual(variables.ids, [1], 'only what you are watching');
      return { ok: true, json: async () => ({ data: { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [{ mediaId: 1, episode: 4, airingAt: (now - 3600e3) / 1000 }] } } }) };
    }
    return { ok: true, json: async () => ({ last_episode_to_air: { air_date: '2026-12-30', season_number: 2, episode_number: 2 } }) };
  };
  const events = await recent(entries, 'shortkey', now, get);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes('/tv/9?api_key=shortkey'));
  const { alerts } = pick(entries, events, {}, 0, now);
  assert.deepEqual(alerts.map(a => a.body).sort(), ['Episode 4 is out', 'S2 E2 is out']);
});

test('Alerts: without a TMDB key only anime is checked, and a failed call is skipped', async () => {
  const events = await recent({ 'anilist:1': anime(1), 'tmdb:tv:9': show() }, '', now, async () => { throw new Error('offline'); });
  assert.deepEqual(events, []);
});
