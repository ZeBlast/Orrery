import { entryFromAniList } from './model.js';

const MEDIA = `id type format status season episodes chapters volumes duration genres seasonYear countryOfOrigin averageScore siteUrl
  nextAiringEpisode { episode airingAt }
  description startDate { year } title { userPreferred romaji english native } coverImage { large } bannerImage
  tags { name rank isMediaSpoiler } studios(isMain: true) { nodes { name } }`;

async function anilist(query, variables, token) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ query, variables })
    }).catch(() => null);
    if (res?.status === 429 && attempt < 3) {
      await new Promise(r => setTimeout(r, (Number(res.headers.get('Retry-After')) || 30) * 1000));
      continue;
    }
    const body = await res?.json().catch(() => null);
    if (body?.data && !body.errors) return body.data;
    const error = new Error(body?.errors?.[0]?.message || (res ? `AniList returned an error (${res.status}).` : 'Could not reach AniList. Check your connection.'));
    error.status = res?.status;
    // AniList answers a sign-in that has expired or been revoked with 400 or 401 and "Invalid token".
    error.signedOut = !!token && (res?.status === 401 || /invalid token|unauthori[sz]ed/i.test(error.message));
    throw error;
  }
}

const OPTIONS = `id name mediaListOptions { scoreFormat
    animeList { customLists advancedScoring advancedScoringEnabled } mangaList { customLists advancedScoring advancedScoringEnabled } }`;

// The account a sign-in belongs to.
export const viewer = async token => (await anilist(`query { Viewer { id name } }`, {}, token)).Viewer;

// With a sign-in, the account is the signed-in one and private entries come too; without, a public list by name.
export async function importAniList(name, token, progress = () => {}) {
  progress('Reading your profile…');
  const user = token
    ? (await anilist(`query { Viewer { ${OPTIONS} } }`, {}, token)).Viewer
    : (await anilist(`query ($name: String) { User(name: $name) { ${OPTIONS} } }`, { name }, token)).User;
  const { scoreFormat, animeList, mangaList } = user.mediaListOptions;

  const rows = new Map();
  for (const type of ['ANIME', 'MANGA']) {
    for (let chunk = 1, more = true; more; chunk++) {
      progress(`Importing ${type.toLowerCase()}… ${rows.size} so far`);
      const data = await anilist(`query ($id: Int, $type: MediaType, $chunk: Int) {
        MediaListCollection(userId: $id, type: $type, chunk: $chunk, perChunk: 500) { hasNextChunk lists { entries {
          id status score progress progressVolumes repeat priority private hiddenFromStatusLists notes advancedScores
          customLists(asArray: true) updatedAt createdAt startedAt { year month day } completedAt { year month day }
          media { ${MEDIA} } } } } }`, { id: user.id, type, chunk }, token);
      // An entry is repeated in every list it belongs to.
      for (const list of data.MediaListCollection.lists) for (const row of list.entries) rows.set(row.media.id, row);
      more = data.MediaListCollection.hasNextChunk;
    }
  }

  const favourites = new Set();
  for (const kind of ['anime', 'manga']) {
    for (let page = 1, more = true; more; page++) {
      progress('Importing favourites…');
      const data = await anilist(`query ($id: Int, $page: Int) { User(id: $id) { favourites {
        ${kind}(page: $page, perPage: 25) { pageInfo { hasNextPage } nodes { id } } } } }`, { id: user.id, page }, token);
      const fav = data.User.favourites[kind];
      for (const node of fav.nodes) favourites.add(node.id);
      more = fav.pageInfo.hasNextPage;
    }
  }

  return {
    scoreFormat, userId: user.id, name: user.name,
    listsByType: { anime: animeList.customLists, manga: mangaList.customLists },
    customLists: [...new Set([...animeList.customLists, ...mangaList.customLists])],
    advancedScoring: [...new Set([animeList, mangaList].filter(l => l.advancedScoringEnabled).flatMap(l => l.advancedScoring))],
    entries: [...rows.values()].map(row => ({ ...entryFromAniList(row, scoreFormat), favourite: favourites.has(row.media.id) }))
  };
}

// Current airing details for anime tracked here, fifty at a time.
export async function aniListAiring(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await anilist(`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id type status episodes nextAiringEpisode { episode airingAt } } } }`,
      { ids: ids.slice(i, i + 50) });
    out.push(...data.Page.media);
  }
  return out;
}

// ---- Writing back to AniList, only with a sign-in ----
export async function saveToAniList(token, input) {
  const data = await anilist(`mutation ($mediaId: Int, $status: MediaListStatus, $scoreRaw: Int, $progress: Int, $progressVolumes: Int,
    $repeat: Int, $priority: Int, $private: Boolean, $hiddenFromStatusLists: Boolean, $notes: String, $customLists: [String],
    $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) {
    SaveMediaListEntry(mediaId: $mediaId, status: $status, scoreRaw: $scoreRaw, progress: $progress, progressVolumes: $progressVolumes,
      repeat: $repeat, priority: $priority, private: $private, hiddenFromStatusLists: $hiddenFromStatusLists, notes: $notes,
      customLists: $customLists, startedAt: $startedAt, completedAt: $completedAt) { id } }`, input, token);
  return data.SaveMediaListEntry.id;
}

// Whether a title is still on the signed-in list: AniList answers 404 for one that is not.
export async function stillOnAniList(token, userId, mediaId) {
  const found = await anilist(`query ($userId: Int, $mediaId: Int) { MediaList(userId: $userId, mediaId: $mediaId) { id } }`,
    { userId, mediaId }, token).catch(error => { if (error.status === 404) return null; throw error; });
  return !!found?.MediaList?.id;
}

export async function deleteFromAniList(token, userId, mediaId, listId) {
  if (!listId) {
    const found = await anilist(`query ($userId: Int, $mediaId: Int) { MediaList(userId: $userId, mediaId: $mediaId) { id } }`,
      { userId, mediaId }, token).catch(error => { if (error.status === 404) return null; throw error; });
    listId = found?.MediaList?.id;
    if (!listId) return; // already gone from AniList
  }
  await anilist(`mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }`, { id: listId }, token);
}

// AniList's favourite button is a toggle, so it is pressed only when AniList disagrees.
export async function setAniListFavourite(token, kind, mediaId, on) {
  const { Media: m } = await anilist(`query ($id: Int) { Media(id: $id) { isFavourite } }`, { id: mediaId }, token);
  if (m.isFavourite === on) return;
  await anilist(`mutation ($id: Int) { ToggleFavourite(${kind === 'manga' ? 'mangaId' : 'animeId'}: $id) { anime { pageInfo { total } } } }`,
    { id: mediaId }, token);
}

// What the people you follow have watched, read and posted, newest first, a page at a time. Reading only.
export async function friendsFeed(token, page, types) {
  const query = `query ($page: Int, $types: [ActivityType]) { Page(page: $page, perPage: 25) { pageInfo { hasNextPage }
    activities(isFollowing: true, type_in: $types, sort: ID_DESC) {
      ... on ListActivity { id type status progress createdAt user { id name avatar { medium } } media { ${MEDIA} } }
      ... on TextActivity { id type text createdAt user { id name avatar { medium } } } } } }`;
  const { Page } = await anilist(query, { page, types }, token);
  return { items: Page.activities.filter(a => a && a.user), more: Page.pageInfo.hasNextPage };
}

// A season's anime, most popular first, a page at a time.
export async function seasonAnime(season, year, page = 1) {
  const data = await anilist(`query ($season: MediaSeason, $year: Int, $page: Int) { Page(page: $page, perPage: 30) { pageInfo { hasNextPage }
    media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA} } } }`, { season, year, page });
  return { media: data.Page.media, more: data.Page.pageInfo.hasNextPage };
}

// Where an anime streams, and titles AniList's users recommend alongside it, for the editor.
export async function aniListExtras(id) {
  const { Media: m } = await anilist(`query ($id: Int) { Media(id: $id) { externalLinks { site url type language }
    recommendations(perPage: 12, sort: RATING_DESC) { nodes { rating mediaRecommendation { ${MEDIA} } } } } }`, { id });
  return {
    links: (m.externalLinks || []).filter(l => l.type === 'STREAMING' && /^https:\/\//.test(l.url || '')),
    similar: (m.recommendations?.nodes || []).filter(n => n.mediaRecommendation && n.rating > 0).map(n => n.mediaRecommendation)
  };
}

export const aniListSignInUrl = clientId => `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId)}&response_type=token`;

export async function searchAniList(search, type) {
  const data = await anilist(`query ($search: String, $type: MediaType) {
    Page(perPage: 24) { media(search: $search, type: $type, sort: SEARCH_MATCH) { ${MEDIA} } } }`, { search, type });
  return data.Page.media;
}

export async function searchAniListBoth(search) {
  const data = await anilist(`query ($search: String) {
    anime: Page(perPage: 8) { media(search: $search, type: ANIME, sort: SEARCH_MATCH) { ${MEDIA} } }
    manga: Page(perPage: 8) { media(search: $search, type: MANGA, sort: SEARCH_MATCH) { ${MEDIA} } } }`, { search });
  return { anime: data.anime.media, manga: data.manga.media };
}

// Accepts either TMDB credential: the short API key or the long read access token.
export async function tmdb(key, path, params = {}) {
  const bearer = key.length > 40;
  const query = new URLSearchParams({ ...params, ...(!bearer && { api_key: key }) });
  const res = await fetch(`https://api.themoviedb.org/3/${path}?${query}`,
    { headers: bearer ? { Authorization: `Bearer ${key}` } : {} }).catch(() => null);
  if (res?.ok) return res.json();
  const error = new Error(res?.status === 401 ? 'TMDB rejected the key. Check it in Settings.'
    : res ? `TMDB returned an error (${res.status}).` : 'Could not reach TMDB. Check your connection.');
  error.status = res?.status;
  throw error;
}

export const searchTmdb = async (key, query) => (await tmdb(key, 'search/multi', { query, include_adult: false }))
  .results.filter(r => r.media_type === 'movie' || r.media_type === 'tv');

// Where a movie or show streams (TMDB's data comes from JustWatch) and what TMDB recommends alongside it.
export const tmdbExtras = (key, type, id) => tmdb(key, `${type}/${id}`, { append_to_response: 'watch/providers,recommendations' });

export const tmdbDetails = (key, type, id) => tmdb(key, `${type}/${id}`, { append_to_response: 'keywords' });
