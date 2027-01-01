// New-episode alerts: which titles you are watching have an episode out since the last look. The service worker
// runs this in the background (Chrome, with Orrery added to the home screen); Node runs the same code in the tests.
// It is a plain script, not a module, because a service worker loads it with importScripts.
(() => {
  const WINDOW = 3 * 864e5; // an episode older than this is old news, not an alert
  const watching = e => ['CURRENT', 'REPEATING'].includes(e.status) && !e.hidden;

  // The titles to look at: anime from AniList and TV from TMDB that you are watching or rewatching.
  const followed = entries => Object.values(entries || {}).filter(e => watching(e)
    && (e.kind === 'anime' && e.source === 'anilist' || e.kind === 'tv' && e.source === 'tmdb'));

  // A TV episode counted the way the title counts: from the first episode of a whole series, or within its season.
  function place(e, season, episode) {
    if (e.season !== null && e.season !== undefined) return season === e.season ? episode : null;
    if (!e.seasons?.length) return null;
    let n = 0;
    for (const s of e.seasons) {
      if (s.number === season) return n + episode;
      if (s.number < season) n += s.count;
    }
    return null;
  }

  // Episodes out in the last three days, read from AniList (no sign-in needed) and TMDB (with your key).
  async function recent(entries, tmdbKey, now, get = fetch) {
    const list = followed(entries), events = [];
    const anime = [...new Set(list.filter(e => e.kind === 'anime').map(e => e.id))];
    const from = Math.floor((now - WINDOW) / 1000), to = Math.floor(now / 1000);
    for (let i = 0; i < anime.length; i += 50) {
      for (let page = 1; page <= 5; page++) {
        const res = await get('https://graphql.anilist.co', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: `query ($ids: [Int], $from: Int, $to: Int, $page: Int) { Page(page: $page, perPage: 50) {
            pageInfo { hasNextPage } airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) { mediaId episode airingAt } } }`,
          variables: { ids: anime.slice(i, i + 50), from, to, page } })
        }).catch(() => null);
        const data = res?.ok ? (await res.json().catch(() => null))?.data?.Page : null;
        if (!data) break;
        for (const s of data.airingSchedules || []) events.push({ key: `anilist:${s.mediaId}`, episode: s.episode, label: `Episode ${s.episode}`, at: s.airingAt * 1000 });
        if (!data.pageInfo?.hasNextPage) break;
      }
    }
    if (tmdbKey) {
      const bearer = tmdbKey.length > 40;
      for (const id of new Set(list.filter(e => e.kind === 'tv').map(e => e.id))) {
        const res = await get(`https://api.themoviedb.org/3/tv/${id}${bearer ? '' : `?api_key=${encodeURIComponent(tmdbKey)}`}`,
          { headers: bearer ? { Authorization: `Bearer ${tmdbKey}` } : {} }).catch(() => null);
        const d = res?.ok ? await res.json().catch(() => null) : null;
        const last = d?.last_episode_to_air;
        if (!last?.air_date) continue;
        const at = new Date(`${last.air_date}T00:00`).getTime();
        if (!(at > now - WINDOW && at <= now)) continue;
        for (const e of list) if (e.kind === 'tv' && e.id === id) {
          const episode = place(e, last.season_number, last.episode_number);
          if (episode) events.push({ key: e.key, episode, label: `S${last.season_number} E${last.episode_number}`, at });
        }
      }
    }
    return events;
  }

  // What to show: for each title, the newest episode out that you have not seen and have not been told about, and
  // only ones out after alerts were turned on. More than three at once come as one alert.
  function pick(entries, events, seen = {}, since = 0, now = Date.now()) {
    const best = new Map();
    for (const ev of events) {
      const e = entries?.[ev.key];
      if (!e || !watching(e) || ev.at <= since || ev.at > now || ev.at <= now - WINDOW) continue;
      if (ev.episode <= (e.progress || 0) || ev.episode <= (seen[ev.key] || 0)) continue;
      if (!best.has(ev.key) || best.get(ev.key).episode < ev.episode) best.set(ev.key, ev);
    }
    const next = Object.fromEntries(Object.entries(seen).filter(([k]) => entries?.[k]));
    for (const [key, ev] of best) next[key] = ev.episode;
    const found = [...best.values()].sort((a, b) => b.at - a.at).map(ev => ({ key: ev.key, title: entries[ev.key].title, label: ev.label }));
    const alerts = found.length > 3
      ? [{ title: `${found.length} new episodes`, body: found.map(f => `${f.title} (${f.label})`).join(', '), tag: 'orrery-episodes' }]
      : found.map(f => ({ title: f.title, body: `${f.label} is out`, tag: `orrery-${f.key}`, key: f.key }));
    return { alerts, seen: next };
  }

  globalThis.OrreryAlerts = { followed, recent, pick, place, WINDOW };
})();
