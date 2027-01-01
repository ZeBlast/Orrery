import { KINDS, animeTwins, convertScore, reviewYears, showScore, statusLabel, yearReview } from './model.js';
import { h, toast } from './dom.js';
import { persist, state } from './library.js';
import { PLURAL, bars, closeDialog, dialog, editor, render } from './app.js';

// Two windows that look back over the library: TV copies of anime you have from AniList, and a year in review.
// ---- Anime that came in from Trakt as a TV show ----
// Trakt marks anime with a genre in only some of what it sends, so an anime can arrive as a TV title beside the same
// show from AniList. Each likely copy is shown beside its AniList title. Removing the TV copy touches nothing on
// Trakt, and that show is left out of later Trakt syncs; keeping both stops Orrery asking about it.
export function twinsDialog() {
  const pairs = animeTwins(state.entries, state.twinsKept);
  const drop = pair => {
    delete state.entries[pair.tv.key];
    state.traktSkip = { ...state.traktSkip, [`tv:${pair.tv.id}`]: true };
  };
  const done = () => { state.twinsSeen = animeTwins(state.entries, state.twinsKept).length; persist(); render(); };
  if (!pairs.length) return dialog('TV copies of your anime', h('p', { className: 'muted' }, 'No TV title here looks like an anime you have from AniList.'));
  dialog('TV copies of your anime',
    h('p', { className: 'muted' }, `${pairs.length === 1 ? 'This TV title looks' : 'These TV titles look'} like anime you already have from AniList, usually because Trakt sent the show without saying it is anime. Removing a TV copy changes nothing on Trakt or AniList, and Orrery leaves that show out when it syncs with Trakt.`),
    pairs.map(pair => h('div', { className: 'row twin' },
      h('span', { className: 'grow' }, h('b', {}, pair.tv.title), h('span', { className: 'muted' }, ` TV · ${statusLabel(pair.tv.status, 'tv')}`), h('br'),
        h('span', { className: 'muted' }, `AniList: ${pair.anime.title} · ${statusLabel(pair.anime.status, 'anime')}`)),
      h('button', { className: 'danger', onclick: () => { drop(pair); done(); twinsDialog(); } }, 'Remove TV copy'),
      h('button', { onclick: () => { state.twinsKept = { ...state.twinsKept, [pair.tv.key]: true }; done(); twinsDialog(); } }, 'Keep both'))),
    pairs.length > 1 && h('div', { className: 'row' }, h('button', { className: 'danger', onclick: () => { pairs.forEach(drop); done(); closeDialog(); toast(`Removed ${pairs.length} TV copies`); } }, `Remove all ${pairs.length} TV copies`)));
}


// ---- A year in review ----
// What you finished in a year (by finish date): how many of each kind, the time it took, month by month, your
// best-scored titles and the genres you watched most. Titles with no finish date are not counted.
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function reviewDialog(year) {
  const r = yearReview(state.entries, year);
  const tile = (value, label) => h('div', {}, h('b', {}, value), h('span', { className: 'muted' }, label));
  const years = reviewYears(state.entries);
  const undated = Object.values(state.entries).filter(e => e.status === 'COMPLETED' && !e.completedAt).length;
  dialog(`${year} in review`,
    h('p', { className: 'review-lead' }, r.count
      ? `You finished ${r.count} title${r.count === 1 ? '' : 's'} in ${year}${r.hours >= 1 ? `, about ${r.hours >= 48 ? `${Math.round(r.hours / 24)} days` : `${Math.round(r.hours)} hours`} of watching` : ''}.`
      : `Nothing here has a finish date in ${year}.`),
    h('div', { className: 'tiles' },
      ...Object.entries(r.kinds).filter(([, n]) => n).map(([k, n]) => tile(n, PLURAL[k])),
      r.episodes > 0 && tile(r.episodes, 'Episodes'), r.chapters > 0 && tile(r.chapters, 'Chapters'),
      r.started > 0 && tile(r.started, 'Started'), r.mean > 0 && tile((r.mean / 10).toFixed(1), 'Mean score (out of 10)')),
    bars('Finished each month', r.months.map((n, i) => [MONTHS[i], n]), 'columns'),
    r.top.length > 0 && [h('h3', {}, 'Your highest scores'), h('ol', { className: 'review-top' }, r.top.map(e => h('li', {},
      h('button', { type: 'button', className: 'link', onclick: () => editor(e.key, () => reviewDialog(year)) }, e.title),
      h('span', { className: 'muted' }, ` ${KINDS[e.kind]} · ${showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat)}`))))],
    bars('Most watched genres', r.genres),
    undated > 0 && h('p', { className: 'muted' }, `${undated} completed title${undated === 1 ? ' has' : 's have'} no finish date, so ${undated === 1 ? 'it is' : 'they are'} not counted in any year.`),
    years.length > 1 && h('div', { className: 'row wrap' }, years.filter(y => y !== year).slice(0, 5).map(y => h('button', { type: 'button', onclick: () => reviewDialog(y) }, `${y} in review`))));
}

