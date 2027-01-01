// Data rules with no DOM or network, so they can be tested in Node.

export const KINDS = { anime: 'Anime', manga: 'Manga', tv: 'TV', movie: 'Movie' };
// The order lists and status buttons appear in.
export const STATUSES = ['CURRENT', 'COMPLETED', 'PLANNING', 'REPEATING', 'PAUSED', 'DROPPED'];
export const statusLabel = (status, kind) => ({
  CURRENT: kind === 'manga' ? 'Reading' : 'Watching',
  REPEATING: kind === 'manga' ? 'Rereading' : 'Rewatching',
  COMPLETED: 'Completed', PAUSED: 'Paused', DROPPED: 'Dropped', PLANNING: 'Planning'
})[status];

export const FORMATS = {
  POINT_100: { label: '100 point', max: 100, step: 1, to100: 1 },
  POINT_10_DECIMAL: { label: '10 point decimal', max: 10, step: 0.1, to100: 10 },
  POINT_10: { label: '10 point', max: 10, step: 1, to100: 10 },
  POINT_5: { label: '5 star', max: 5, step: 1, to100: 20 },
  POINT_3: { label: '3 point smiley', max: 3, step: 1, to100: null }
};
const SMILEY = [0, 35, 60, 85];

// Scores keep the format they were given in and are converted only for display,
// so switching formats never loses the original number.
export function convertScore(score, from, to) {
  if (!score || from === to) return score || 0;
  const hundred = from === 'POINT_3' ? SMILEY[score] : score * FORMATS[from].to100;
  if (to === 'POINT_3') return hundred >= 73 ? 3 : hundred >= 48 ? 2 : 1;
  const n = hundred / FORMATS[to].to100;
  const step = FORMATS[to].step;
  return Number(Math.max(step, Math.round(n / step) * step).toFixed(1));
}

export function showScore(score, format) {
  if (!score) return '';
  if (format === 'POINT_5') return '★'.repeat(score) + '☆'.repeat(5 - score);
  if (format === 'POINT_3') return ['', '🙁', '😐', '🙂'][score];
  return format === 'POINT_10_DECIMAL' ? score.toFixed(1) : String(score);
}

export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function newEntry(media, now = Date.now()) {
  return {
    status: 'PLANNING', score: 0, scoreFormat: 'POINT_10', advancedScores: {}, progress: 0, progressVolumes: 0,
    repeat: 0, priority: 0, private: false, hidden: false, notes: '', customLists: [], startedAt: '', completedAt: '',
    favourite: false, addedAt: now, updatedAt: now, editedAt: null,
    titles: [], genres: [], tags: [], studios: [], ...media
  };
}

// The bookkeeping AniList does for you when progress or status changes.
export function applyRules(before, after, date = today()) {
  const e = { ...after };
  if (e.total && e.progress > e.total) e.progress = e.total;
  if (e.progress !== before.progress && e.status === before.status) {
    if (e.total && e.progress === e.total) e.status = 'COMPLETED';
    else if (e.progress > 0 && e.status === 'PLANNING') e.status = 'CURRENT';
  }
  if (e.status !== before.status) {
    // A start date is filled only when it is clear it started now: from Planning, or with nothing seen yet.
    if ((e.status === 'CURRENT' || e.status === 'COMPLETED') && !e.startedAt && (before.status === 'PLANNING' || !before.progress)) e.startedAt = date;
    if (e.status === 'COMPLETED') {
      if (!e.completedAt) e.completedAt = date;
      if (e.total) e.progress = e.total;
      if (e.kind === 'movie') e.progress = 1;
      if (before.status === 'REPEATING' && e.repeat === before.repeat) e.repeat++;
    }
    if (e.status === 'REPEATING' && before.status === 'COMPLETED' && e.progress === before.progress) e.progress = 0;
  }
  return e;
}

// Seasons of a whole series, so an episode count can read as S2 E5 and back.
export function seasonEpisode(seasons, n) {
  if (!seasons?.length || n < 1) return null;
  let left = n;
  for (const s of seasons) {
    if (left <= s.count) return { season: s.number, episode: left };
    left -= s.count;
  }
  const last = seasons.at(-1);
  return { season: last.number, episode: last.count + left };
}
export function absoluteEpisode(seasons, season, episode) {
  let n = 0;
  for (const s of seasons || []) {
    if (s.number === season) return n + episode;
    if (s.number < season) n += s.count;
  }
  return n + episode;
}
export const seLabel = p => p ? `S${p.season} E${p.episode}` : '';

const fuzzy = d => !d?.year ? '' : [d.year, d.month, d.day].slice(0, !d.month ? 1 : !d.day ? 2 : 3)
  .map(n => String(n).padStart(2, '0')).join('-');

// Each <br> is one line break; the newline AniList puts after it is the same break, not a second one.
const plain = html => (html || '').replace(/<br\s*\/?>[ \t]*\r?\n?/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

export function mediaFromAniList(m) {
  const kind = m.type === 'MANGA' ? 'manga' : 'anime';
  return {
    key: `anilist:${m.id}`, source: 'anilist', kind, id: m.id,
    title: m.title.userPreferred || m.title.romaji || m.title.english || m.title.native,
    titles: [...new Set([m.title.romaji, m.title.english, m.title.native].filter(Boolean))],
    cover: m.coverImage?.large || '', format: m.format || '', year: m.seasonYear || m.startDate?.year || null,
    country: m.countryOfOrigin || '', genres: m.genres || [],
    tags: (m.tags || []).filter(t => t.rank >= 50 && !t.isMediaSpoiler).map(t => t.name),
    studios: (m.studios?.nodes || []).map(s => s.name),
    total: (kind === 'manga' ? m.chapters : m.episodes) || null, volumes: m.volumes || null,
    duration: m.duration || null, average: m.averageScore || null,
    // Whether it is still coming out, and the season it began airing in (WINTER, SPRING…), for the editor's details.
    release: m.status || '', airSeason: m.season || '',
    // The wide picture across the top of the title's AniList page, shown behind the editor's header.
    banner: m.bannerImage || '', url: m.siteUrl || '', description: plain(m.description),
    ...anilistAiring(m)
  };
}

// What has aired and what airs next, for anime still coming out.
export function anilistAiring(m) {
  const airing = m.status === 'RELEASING' || m.status === 'NOT_YET_RELEASED';
  const next = m.nextAiringEpisode ? { episode: m.nextAiringEpisode.episode, at: m.nextAiringEpisode.airingAt * 1000 } : null;
  const aired = m.type === 'MANGA' ? null : next ? next.episode - 1 : m.status === 'FINISHED' ? m.episodes || null : null;
  return { airing, next, aired, ...(m.episodes && m.type !== 'MANGA' && { total: m.episodes }) };
}

export function entryFromAniList(row, scoreFormat, now = Date.now()) {
  const updatedAt = row.updatedAt ? row.updatedAt * 1000 : now;
  return newEntry({
    ...mediaFromAniList(row.media), listId: row.id || null,
    status: row.status, score: row.score || 0, scoreFormat,
    advancedScores: row.advancedScores || {}, progress: row.progress || 0, progressVolumes: row.progressVolumes || 0,
    repeat: row.repeat || 0, priority: row.priority || 0, private: !!row.private, hidden: !!row.hiddenFromStatusLists,
    notes: row.notes || '', customLists: (row.customLists || []).filter(l => l.enabled).map(l => l.name),
    startedAt: fuzzy(row.startedAt), completedAt: fuzzy(row.completedAt),
    addedAt: row.createdAt ? row.createdAt * 1000 : updatedAt, updatedAt
  }, now);
}

// TMDB genre names mapped onto AniList's, so one genre filter covers everything.
const GENRES = {
  'Science Fiction': ['Sci-Fi'], 'Action & Adventure': ['Action', 'Adventure'], 'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'],
  'War & Politics': ['War'], Animation: [], 'TV Movie': []
};
// AniList genres TMDB has no genre for, recovered from its keywords.
const KEYWORDS = [
  ['Supernatural', /supernatural|ghost|vampire|demon|paranormal/], ['Psychological', /psychological/],
  ['Slice of Life', /slice of life/], ['Sports', /\bsports?\b/], ['Mecha', /\bmecha\b|giant robot/],
  ['Thriller', /thriller/], ['Mahou Shoujo', /magical girl/]
];

export function tmdbGenres(names, keywords = []) {
  let out = names.flatMap(n => GENRES[n] ?? [n]);
  // "Sci-Fi & Fantasy" covers both; keywords can say which one it is.
  if (names.includes('Sci-Fi & Fantasy')) {
    const scifi = keywords.some(k => /sci-?fi|science fiction|space|dystopia|alien|future|robot|time travel/.test(k));
    const fantasy = keywords.some(k => /fantasy|magic|dragon|witch|wizard|myth/.test(k));
    if (scifi !== fantasy) out = out.filter(g => g !== (scifi ? 'Fantasy' : 'Sci-Fi'));
  }
  for (const [genre, re] of KEYWORDS) if (keywords.some(k => re.test(k))) out.push(genre);
  return [...new Set(out)].sort();
}

// TMDB's terms allow its data to be cached for 6 months at most.
// Refresh from 5 months, and drop whatever is still unrefreshed at 6.
export const REFRESH_AFTER = 150 * 864e5;
export const EXPIRES_AFTER = 180 * 864e5;
export const tmdbAge = (e, now = Date.now()) => now - (e.fetchedAt ?? e.addedAt);
// A show still airing gains episodes and seasons, so one you follow is checked every two days.
export const AIRING_REFRESH = 2 * 864e5;
// A title brought in from Trakt has only a name until TMDB fills in its details.
export const needsRefresh = (e, now = Date.now()) => e.source === 'tmdb' && (e.needsDetails || tmdbAge(e, now) > REFRESH_AFTER ||
  e.kind === 'tv' && e.airing !== false && ['CURRENT', 'REPEATING', 'PLANNING'].includes(e.status) && tmdbAge(e, now) > AIRING_REFRESH);

// What is left is the TMDB ID and what you entered yourself.
export function stripTmdb(e) {
  if (e.source !== 'tmdb') return e;
  const season = e.season === null ? '' : `, season ${e.season}`;
  return {
    ...e, title: `${KINDS[e.kind]} #${e.id}${season}`, titles: [], cover: '', year: null, country: '',
    genres: e.genresEdited ? e.genres : [], tags: [], studios: [], total: null, duration: null, average: null,
    description: '', banner: '', fetchedAt: 0, seasons: null, aired: null, next: null
  };
}

// d is a /movie/{id} or /tv/{id} response with keywords (and credits for movies) appended.
export function mediaFromTmdb(type, d, season = null) {
  const s = season === null ? null : d.seasons.find(x => x.season_number === season);
  const words = (d.keywords?.keywords || d.keywords?.results || []).map(k => k.name.toLowerCase());
  const title = d.title || d.name;
  const poster = s?.poster_path || d.poster_path;
  const date = (s ? s.air_date : d.release_date || d.first_air_date) || '';
  const seasonName = s && (/^season \d+$/i.test(s.name) || !s.name ? `Season ${season}` : s.name);
  const seasons = (d.seasons || []).filter(x => x.season_number > 0 && x.episode_count).map(x => ({ number: x.season_number, count: x.episode_count }));
  // Where the show stands: episodes aired so far, and the next one, counted the way this entry counts.
  const place = ep => !ep ? null : s ? (ep.season_number === season ? ep.episode_number : ep.season_number > season ? s.episode_count : 0)
    : absoluteEpisode(seasons, ep.season_number, ep.episode_number);
  const nx = type === 'tv' && d.next_episode_to_air && (!s || d.next_episode_to_air.season_number === season) ? d.next_episode_to_air : null;
  return {
    key: `tmdb:${type}:${d.id}` + (s ? `:s${season}` : ''), source: 'tmdb', fetchedAt: Date.now(), kind: type, id: d.id, season,
    airing: type === 'tv' && ['Returning Series', 'In Production', 'Planned', 'Pilot'].includes(d.status),
    release: d.status || '',
    // TMDB's wide backdrop, shown behind the editor's header like an AniList banner.
    banner: d.backdrop_path ? `https://image.tmdb.org/t/p/w780${d.backdrop_path}` : '',
    title: s ? `${title}: ${seasonName}` : title,
    titles: [...new Set([d.original_title || d.original_name, title].filter(Boolean))],
    cover: poster ? `https://image.tmdb.org/t/p/w342${poster}` : '',
    format: type === 'movie' ? 'MOVIE' : s ? 'SEASON' : 'SERIES',
    year: Number(date.slice(0, 4)) || null,
    country: d.origin_country?.[0] || d.production_countries?.[0]?.iso_3166_1 || '',
    genres: tmdbGenres((d.genres || []).map(g => g.name), words),
    tags: words.slice(0, 12),
    // Whether TMDB files it under Animation, which helps tell an anime from a live-action show of the same name.
    animation: (d.genres || []).some(g => g.name === 'Animation'),
    studios: (type === 'tv' && d.networks?.length ? d.networks : d.production_companies || []).slice(0, 3).map(n => n.name),
    total: type === 'movie' ? 1 : (s ? s.episode_count : d.number_of_episodes) || null, volumes: null,
    duration: d.runtime || d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || null,
    average: d.vote_average ? Math.round((s?.vote_average || d.vote_average) * 10) : null,
    url: `https://www.themoviedb.org/${type}/${d.id}` + (s ? `/season/${season}` : ''),
    description: s?.overview || d.overview || '',
    seasons: type === 'tv' && !s ? seasons : null,
    aired: type === 'tv' ? place(d.last_episode_to_air) ?? (d.next_episode_to_air ? 0 : null) : null,
    next: nx ? { episode: place(nx), season: nx.season_number, seasonEpisode: nx.episode_number, date: nx.air_date || '' } : null
  };
}

const USER_FIELDS = ['status', 'score', 'scoreFormat', 'advancedScores', 'progress', 'progressVolumes', 'repeat', 'priority',
  'private', 'hidden', 'notes', 'customLists', 'startedAt', 'completedAt', 'favourite', 'addedAt', 'updatedAt', 'editedAt'];

// Re-importing takes AniList's changes but keeps anything edited or removed here more recently.
export function mergeImport(entries, deleted, incoming, overwrite = false) {
  const out = { ...entries }, gone = { ...deleted };
  const count = { added: 0, updated: 0, kept: 0, removed: 0, changed: 0 };
  const mine = e => JSON.stringify(['status', 'score', 'progress', 'progressVolumes', 'repeat', 'notes', 'customLists', 'startedAt', 'completedAt', 'favourite'].map(f => e[f]));
  for (const next of incoming) {
    const old = out[next.key];
    if (!old) {
      if (!overwrite && gone[next.key] >= next.updatedAt) { count.removed++; continue; }
      delete gone[next.key];
      out[next.key] = next;
      count.added++;
      continue;
    }
    const keep = !overwrite && old.editedAt > next.updatedAt;
    const merged = { ...next };
    if (keep) for (const f of USER_FIELDS) merged[f] = old[f];
    else merged.addedAt = Math.min(old.addedAt, next.addedAt);
    if (old.genresEdited && !overwrite) { merged.genres = old.genres; merged.genresEdited = true; }
    out[next.key] = merged;
    count[keep ? 'kept' : 'updated']++;
    if (mine(merged) !== mine(old)) count.changed++;
  }
  return { entries: out, deleted: gone, count };
}

// When the next episode airs, as a time; a TMDB date counts from the start of that day.
export const nextAt = e => !e.next ? null : e.next.at ?? (e.next.date ? new Date(`${e.next.date}T00:00`).getTime() : null);
// New episodes out that you have not seen yet, for a title you are watching while it is still airing. A show that
// has finished airing has no new episodes, only ones left; and on a whole series, episodes only count as new once
// you have reached the season that is airing, so catching up on old seasons is not "40 new".
export function behind(e) {
  if (!['CURRENT', 'REPEATING'].includes(e.status) || !e.airing || !(e.aired > e.progress)) return 0;
  if (e.seasons?.length) {
    const at = seasonEpisode(e.seasons, e.aired);
    if (at && e.progress < absoluteEpisode(e.seasons, at.season, 1) - 1) return 0;
  }
  return e.aired - e.progress;
}
const FOLLOWING = ['CURRENT', 'REPEATING', 'PLANNING', 'PAUSED'];
export const isUpNext = (e, now = Date.now()) => FOLLOWING.includes(e.status) && !e.hidden && (behind(e) > 0 || nextAt(e) > now - 864e5);

// Text as a search compares it: no accents (Pokemon finds Pokémon), no capitals, and punctuation and spacing that do
// not matter (Re:Zero finds Re: Zero, and Kaguya-sama finds Kaguya sama).
export const fold = text => String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Titles compare the way people read them: Season 2 before Season 10, and capitals do not matter.
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const compareTitles = (a, b) => byName.compare(a.title, b.title);

export function select(entries, f, format) {
  const q = fold(f.query || '');
  const list = Object.values(entries).filter(e =>
    (!f.kind || e.kind === f.kind) &&
    (!f.status || (e.status === f.status && !e.hidden)) &&
    (!f.list || e.customLists.includes(f.list)) &&
    (!f.favourite || e.favourite) &&
    (!f.upnext || isUpNext(e)) &&
    (!f.genres?.length || f.genres.every(g => e.genres.includes(g))) &&
    (!f.year || e.year === Number(f.year)) &&
    (!f.country || e.country === f.country) &&
    (!q || [e.title, ...e.titles, ...e.studios, ...e.tags, e.notes].some(t => fold(t).includes(q))));
  const value = {
    title: () => 0, score: e => convertScore(e.score, e.scoreFormat, 'POINT_100'), progress: e => e.progress,
    updated: e => e.updatedAt, added: e => e.addedAt, started: e => e.startedAt, completed: e => e.completedAt,
    year: e => e.year || 0, average: e => e.average || 0, priority: e => e.priority
  }[f.sort || 'title'];
  // Up next lists what is out already first, then what airs soonest.
  if (f.upnext) return list.sort((a, b) => (behind(b) > 0) - (behind(a) > 0) || (nextAt(a) ?? Infinity) - (nextAt(b) ?? Infinity) || compareTitles(a, b));
  // Reversed, the order flips, but titles with no value (no date, no score) stay at the end.
  const dir = f.reverse ? -1 : 1, empty = v => v === '' || v === 0 || v === null || v === undefined;
  return list.sort((a, b) => {
    const x = value(a), y = value(b);
    if (f.sort && f.sort !== 'title' && empty(x) !== empty(y)) return empty(x) ? 1 : -1;
    return dir * (x < y ? 1 : x > y ? -1 : compareTitles(a, b));
  });
}

export function stats(entries) {
  const list = Object.values(entries);
  const scored = list.filter(e => e.score);
  const genres = {};
  let minutes = 0, episodes = 0, chapters = 0;
  const minutesByKind = { anime: 0, tv: 0, movie: 0 }, scores = Array(10).fill(0), years = {}, statuses = {};
  for (const e of list) {
    const n = e.progress + (e.repeat * (e.total || 0));
    if (e.kind === 'manga') chapters += n;
    else {
      if (e.kind !== 'movie') episodes += n;
      minutes += n * (e.duration || 0);
      minutesByKind[e.kind] += n * (e.duration || 0);
    }
    if (e.status !== 'PLANNING') for (const g of e.genres) genres[g] = (genres[g] || 0) + 1;
    // Scores in tenths of 100: 1 to 10 points is the first band, 91 to 100 the last.
    if (e.score) scores[Math.min(9, Math.max(0, Math.ceil(convertScore(e.score, e.scoreFormat, 'POINT_100') / 10) - 1))]++;
    const year = e.status === 'COMPLETED' && /^\d{4}/.test(e.completedAt) ? e.completedAt.slice(0, 4) : null;
    if (year) years[year] = (years[year] || 0) + 1;
    statuses[e.status] = (statuses[e.status] || 0) + 1;
  }
  return {
    total: list.length, episodes, chapters, days: minutes / 1440,
    hoursByKind: Object.fromEntries(Object.entries(minutesByKind).map(([k, m]) => [k, m / 60])),
    scores, statuses, years: Object.entries(years).sort((a, b) => b[0] - a[0]),
    mean: scored.length ? scored.reduce((s, e) => s + convertScore(e.score, e.scoreFormat, 'POINT_100'), 0) / scored.length : 0,
    kinds: Object.fromEntries(Object.keys(KINDS).map(k => [k, list.filter(e => e.kind === k).length])),
    genres: Object.entries(genres).sort((a, b) => b[1] - a[1])
  };
}

// AniList's partial dates: '2020-03' is March 2020 with no day; an empty date clears it.
export const fuzzyInput = date => {
  const [year, month, day] = (date || '').split('-').map(Number);
  return { year: year || null, month: month || null, day: day || null };
};

// What is sent to AniList when an anime or manga changes here. Custom lists go only when AniList's lists
// for that type are known, so a list AniList has never heard of is not sent and none is cleared by accident.
export function aniListInput(e, lists) {
  return {
    mediaId: e.id, status: e.status, scoreRaw: Math.round(convertScore(e.score, e.scoreFormat, 'POINT_100')),
    progress: e.progress, progressVolumes: e.progressVolumes || 0, repeat: e.repeat, priority: e.priority,
    private: !!e.private, hiddenFromStatusLists: !!e.hidden, notes: e.notes || '',
    startedAt: fuzzyInput(e.startedAt), completedAt: fuzzyInput(e.completedAt),
    ...(lists && { customLists: e.customLists.filter(l => lists.includes(l)) })
  };
}

// Titles that were on your AniList list and are not there any more: removed on the AniList site or in another app.
// Only a signed-in sync sees the whole list (private entries included), so only then can a missing title be trusted.
// A title added here that has not reached AniList yet has no AniList entry number, or still waits to be sent, so it
// is never counted. One you chose to keep here is not asked about again.
export function missingFromAniList(entries, incoming, outbox = {}) {
  const there = new Set(incoming.map(e => e.key));
  return Object.values(entries).filter(e => e.source === 'anilist' && e.listId && !there.has(e.key)
    && !outbox[e.key] && !e.keepHere).map(e => e.key);
}

// TMDB's where-to-watch answer for one country: streaming (with a subscription, free or with ads) first, and rent or
// buy only when it streams nowhere. Each provider is named once, in TMDB's order.
export function watchOptions(providers, region) {
  const here = providers?.results?.[region];
  if (!here) return null;
  const names = kinds => [...new Set(kinds.flatMap(k => (here[k] || []).sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99)).map(p => p.provider_name)))];
  const stream = names(['flatrate', 'free', 'ads']);
  const other = stream.length ? [] : names(['rent', 'buy']);
  return stream.length || other.length ? { stream, other, link: /^https:\/\/www\.themoviedb\.org\//.test(here.link || '') ? here.link : '' } : null;
}

// The country used for where to watch: chosen in Settings, or the one the browser's language names, or the US.
export function watchRegion(chosen, language = 'en-US') {
  if (chosen) return chosen;
  try { return new Intl.Locale(language).maximize().region || 'US'; } catch { return 'US'; }
}

// Anime seasons as AniList counts them: winter from December (named for the year it mostly airs in), then spring
// from March, summer from June and fall from September. `shift` moves a season back (-1) or on (1).
const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
export function animeSeason(date = new Date(), shift = 0) {
  const m = date.getMonth();
  let i = m === 11 ? 0 : Math.floor((m + 1) / 3), year = date.getFullYear() + (m === 11 ? 1 : 0);
  i += shift;
  year += Math.floor(i / 4);
  i = ((i % 4) + 4) % 4;
  const name = SEASONS[i];
  return { season: name, year, label: `${name[0]}${name.slice(1).toLowerCase()} ${year}` };
}


// ---- Two windows of Orrery at once ----
// Each window saves the whole library. When another window has saved since this one last read it, the two are
// combined: what this window changed (compared with the copy it last read) is laid over what the other one saved.
// Titles and the maps of waiting changes are combined key by key, so both windows' edits survive.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plainObject = v => v && typeof v === 'object' && !Array.isArray(v);
function overlay(stored = {}, mine = {}, base = {}) {
  const out = { ...stored };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (same(mine[k], base[k])) continue;
    if (mine[k] === undefined) delete out[k];
    else out[k] = mine[k];
  }
  return out;
}
export function mergeStates(stored, mine, base) {
  const out = { ...stored };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(base)])) {
    if (k === 'rev' || same(mine[k], base[k])) continue;
    if (plainObject(mine[k]) && plainObject(base[k]) && plainObject(stored[k]) && ['entries', 'deleted', 'outbox', 'traktOutbox', 'traktLists', 'traktListKeys', 'twinsKept', 'traktSkip'].includes(k))
      out[k] = overlay(stored[k], mine[k], base[k]);
    else if (mine[k] === undefined) delete out[k];
    else out[k] = mine[k];
  }
  return out;
}

// ---- Anime that came in from Trakt as a TV show ----
// Trakt marks anime with a genre, but only in some of what it sends, so an anime can arrive as a TV title beside the
// same show from AniList. A TV title counts as a likely copy when one of its names matches one of an AniList anime's
// (seasons and parts left off), and TMDB does not say it is live action.
const baseName = t => fold(t).replace(/\b(season|part|cour)\s*\d+\b.*$/, '').replace(/\b(\d+)(st|nd|rd|th) season\b.*$/, '').replace(/\s+\d+$/, '').trim();
export function animeTwins(entries, kept = {}) {
  const anime = new Map();
  for (const e of Object.values(entries)) if (e.source === 'anilist' && e.kind === 'anime')
    for (const t of [e.title, ...e.titles]) { const n = baseName(t); if (n.length > 1 && !anime.has(n)) anime.set(n, e); }
  const out = [];
  for (const e of Object.values(entries)) {
    if (e.source !== 'tmdb' || e.kind !== 'tv' || kept[e.key]) continue;
    // Known to be live action: animation is not ticked on TMDB and it is not from Japan, nor tagged anime.
    if (e.fetchedAt && e.animation === false && e.country !== 'JP' && !e.tags?.includes('anime')) continue;
    const names = [e.title, ...(e.titles || [])].map(baseName).filter(n => n.length > 1);
    const twin = names.map(n => anime.get(n)).find(Boolean);
    if (twin) out.push({ tv: e, anime: twin });
  }
  return out.sort((a, b) => compareTitles(a.tv, b.tv));
}

// ---- A year in review ----
// What you finished in a year (by finish date), the time it took, your best-scored titles and the genres you watched most.
export function yearReview(entries, year) {
  const y = String(year);
  const done = Object.values(entries).filter(e => e.status === 'COMPLETED' || e.status === 'REPEATING' ? String(e.completedAt || '').startsWith(y) : false);
  const kinds = { anime: 0, manga: 0, tv: 0, movie: 0 };
  let minutes = 0, episodes = 0, chapters = 0;
  const genres = {}, months = Array(12).fill(0);
  for (const e of done) {
    kinds[e.kind]++;
    const n = e.kind === 'movie' ? 1 : e.total || e.progress || 0;
    if (e.kind === 'manga') chapters += n;
    else { if (e.kind !== 'movie') episodes += n; minutes += n * (e.duration || 0); }
    for (const g of e.genres || []) genres[g] = (genres[g] || 0) + 1;
    const m = Number(String(e.completedAt).slice(5, 7));
    if (m >= 1 && m <= 12) months[m - 1]++;
  }
  const scored = done.filter(e => e.score).sort((a, b) => convertScore(b.score, b.scoreFormat, 'POINT_100') - convertScore(a.score, a.scoreFormat, 'POINT_100') || compareTitles(a, b));
  const started = Object.values(entries).filter(e => String(e.startedAt || '').startsWith(y)).length;
  return {
    year: Number(y), count: done.length, kinds, episodes, chapters, hours: minutes / 60, started, months,
    top: scored.slice(0, 5), genres: Object.entries(genres).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5),
    mean: scored.length ? scored.reduce((s, e) => s + convertScore(e.score, e.scoreFormat, 'POINT_100'), 0) / scored.length : 0
  };
}
// The years that have something finished in them, newest first.
export const reviewYears = entries => [...new Set(Object.values(entries).map(e => /^\d{4}/.test(e.completedAt || '') && (e.status === 'COMPLETED' || e.status === 'REPEATING') ? Number(e.completedAt.slice(0, 4)) : null).filter(Boolean))].sort((a, b) => b - a);

// ---- Shared to Orrery from another app ----
// What to search for when a page or an app shares something with Orrery: the name in a link from a site Orrery knows
// (AniList, MyAnimeList, TMDB, Trakt, Letterboxd), else the shared title or text with the site's name and "Check out"
// wording taken off. Whatever it finds is only put in the search box, where it can be changed.
const SITES = 'IMDb|Crunchyroll|Netflix|Letterboxd|Trakt|AniList|MyAnimeList|TMDB|The Movie Database(?: \\(TMDB\\))?|JustWatch|Prime Video|Amazon|Disney\\+|HBO Max|Max|Hulu|HIDIVE|YouTube|Apple TV\\+?|Paramount\\+|Peacock|Google';
const siteTail = new RegExp(`(?:\\s+[-–—|·]\\s+|\\s*[|·]\\s*)(?:${SITES})\\b.*$`, 'i');
function slugFrom(link) {
  try {
    const u = new URL(link), parts = u.pathname.split('/').filter(Boolean), host = u.hostname.replace(/^www\./, '');
    let slug = '';
    if (/(^|\.)anilist\.co$|(^|\.)myanimelist\.net$/.test(host) && /^(anime|manga)$/.test(parts[0])) slug = parts[2] || '';
    else if (/(^|\.)themoviedb\.org$/.test(host) && /^(tv|movie)$/.test(parts[0])) slug = (parts[1] || '').replace(/^\d+-?/, '');
    else if (/(^|\.)trakt\.tv$/.test(host) && /^(shows|movies)$/.test(parts[0])) slug = (parts[1] || '').replace(/-\d{4}$/, '');
    else if (/(^|\.)letterboxd\.com$/.test(host) && parts[0] === 'film') slug = parts[1] || '';
    return decodeURIComponent(slug).replace(/[-_]+/g, ' ').trim();
  } catch { return ''; }
}
const cleanShared = t => String(t || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:check out|watch|watching|i'm watching|i am watching)\s+(.+?)(?:\s+on\s+[\w+. ]+)?[!.]*$/i, '$1')
  .replace(siteTail, '').replace(/\s*\((?:TV (?:Series|Mini Series|Movie)[^)]*|\d{4}[^)]*)\)\s*/gi, ' ').replace(/^["“]|["”]$/g, '').trim();
export function sharedQuery({ title = '', text = '', url = '' } = {}) {
  const links = [url, ...(String(text).match(/https?:\/\/\S+/g) || [])].filter(Boolean);
  return links.map(slugFrom).find(Boolean) || cleanShared(title) || cleanShared(text) || '';
}
