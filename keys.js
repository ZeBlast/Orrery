import { $, h, toast } from './dom.js';
import { state } from './library.js';
import { addDialog, bump, cardAction, change, dialog, quick, reduced, showMore, tabs } from './app.js';

// ---- Keys, for a computer ----
// / filters the list, N adds a title, the arrow keys move between titles, Enter opens one, + counts one more, F makes
// it a favourite, [ and ] go to the previous or next list, and ? lists these. In a title's editor, + and − change the
// episode or chapter count, and Ctrl+Enter (⌘+Enter on a Mac) saves.
export const KEYS = [['/', 'Filter your list'], ['N', 'Add a title'], ['← ↑ → ↓', 'Move between titles'], ['Enter', 'Open the title'],
  ['+', 'One more episode or chapter (or Watched, or Start)'], ['F', 'Favourite or not'], ['[  ]', 'Previous or next list'],
  ['+  −', 'In the editor: one more or one less'], ['Ctrl+Enter', 'In the editor: save'], ['Esc', 'Close a window'], ['?', 'These keys']];
export const keysDialog = () => dialog('Keys', h('dl', { className: 'keys' }, KEYS.map(([k, what]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, what)])));
export const cardButtons = () => [...document.querySelectorAll('#results .card .open')].filter(b => b.offsetParent !== null);
// The title in the given direction from the one with focus: the nearest one whose middle lies that way.
export function nextCard(from, key) {
  const all = cardButtons();
  if (!from || !all.includes(from)) return all[0];
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const b of all) {
    if (b === from) continue;
    const q = b.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    const along = { ArrowRight: dx, ArrowLeft: -dx, ArrowDown: dy, ArrowUp: -dy }[key];
    const across = key === 'ArrowRight' || key === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);
    if (along < 4) continue;
    // In a row, the next one along; between rows, the one most nearly above or below.
    const score = along + across * (key === 'ArrowRight' || key === 'ArrowLeft' ? 4 : 1);
    if (score < bestScore) { bestScore = score; best = b; }
  }
  // Right from the end of a row goes on to the start of the next one, and left goes back.
  if (!best && (key === 'ArrowRight' || key === 'ArrowLeft')) best = all[all.indexOf(from) + (key === 'ArrowRight' ? 1 : -1)] || null;
  return best;
}
export const focusCard = key => requestAnimationFrame(() => document.querySelector(`#results .card[data-key="${CSS.escape(key)}"] .open`)?.focus({ preventScroll: false }));
document.onkeydown = e => {
  // A question or a picker over the window answers its own keys.
  if (e.altKey || $('ask')?.open) return;
  const d = $('dialog');
  // In an open editor: + and − count, Ctrl+Enter saves.
  if (d.open) {
    const count = d.querySelector('form [name=progress]'), form = count?.form;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && form) { e.preventDefault(); form.requestSubmit(); return; }
    if (e.ctrlKey || e.metaKey || !count || e.target.closest?.('input, textarea, select')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); bump(count, 1); }
    else if (e.key === '-' || e.key === '−' || e.key === '_') { e.preventDefault(); bump(count, -1); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea, select')) return;
  const here = e.target.closest?.('#results .card');
  if (e.key === '/') { e.preventDefault(); $('query').focus(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); addDialog(''); }
  else if (e.key === '?') { e.preventDefault(); keysDialog(); }
  else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    const next = nextCard(here?.querySelector('.open'), e.key);
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    // Near the end of what is drawn, draw more.
    if (cardButtons().indexOf(next) > cardButtons().length - 8) showMore();
  } else if ((e.key === '+' || e.key === '=') && here) {
    const entry = state.entries[here.dataset.key], action = entry && cardAction(entry);
    if (!action) return toast(`Nothing to count up on ${entry?.title || 'this title'}`);
    e.preventDefault();
    quick(entry.key, action[2]);
    focusCard(entry.key);
  } else if ((e.key === 'f' || e.key === 'F') && here) {
    const entry = state.entries[here.dataset.key];
    if (!entry) return;
    e.preventDefault();
    change(entry.key, { favourite: !entry.favourite });
    focusCard(entry.key);
  } else if (e.key === '[' || e.key === ']') {
    const all = tabs(), at = all.findIndex(b => b.getAttribute('aria-pressed') === 'true');
    const to = all[at + (e.key === ']' ? 1 : -1)];
    if (to) { e.preventDefault(); to.click(); }
  }
};
