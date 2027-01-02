

// Shortcuts for building the page: finding an element, making one, and the message that slides in at the bottom.
export const $ = id => document.getElementById(id);

// All text from AniList and TMDB goes in as text nodes, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') || k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

export const toastBox = $('toast');
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// The message leaves the way it came in, unless it is being replaced or motion is turned down.
export function hideToast(now = false) {
  clearTimeout(toast.timer);
  if (toastBox.hidden) return;
  if (now || still()) { toastBox.hidden = true; toastBox.classList.remove('out', 'away'); return; }
  toastBox.classList.remove('in');
  toastBox.classList.add('out');
  toast.timer = setTimeout(() => { toastBox.hidden = true; toastBox.classList.remove('out'); }, 200);
}
export function toast(text, actions = []) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  const d = $('dialog');
  (d.open && !d.classList.contains('closing') ? d : document.body).append(toastBox);
  toastBox.replaceChildren(h('span', {}, text), ...actions.map(([label, run]) =>
    h('button', { type: 'button', onclick: () => { hideToast(); run(); } }, label)));
  toastBox.hidden = !text;
  toastBox.classList.remove('out', 'away', 'dragging', 'settle', 'timed');
  toastBox.style.removeProperty('--toast-x');
  toastBox.style.opacity = '';
  // Restart the slide-in, so each new message is noticed.
  toastBox.classList.remove('in');
  void toastBox.offsetWidth;
  toastBox.classList.add('in');
  clearTimeout(toast.timer);
  if (!text) return;
  const ms = actions.length ? 8000 : 5000;
  // A message with a button shows a thin line running down, so you can see how long the button stays.
  if (actions.length) { toastBox.style.setProperty('--toast-ms', `${ms}ms`); toastBox.classList.add('timed'); }
  toast.timer = setTimeout(() => hideToast(), ms);
}
// A sideways swipe on the message sends it off that way.
let drag = null;
toastBox.addEventListener('pointerdown', e => {
  if (e.button > 0 || e.target.closest('button')) return;
  drag = { x: e.clientX, id: e.pointerId, dx: 0, t: performance.now() };
});
toastBox.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.dx = e.clientX - drag.x;
  if (!toastBox.classList.contains('dragging')) {
    if (Math.abs(drag.dx) < 8) return;
    toastBox.classList.add('dragging');
    toastBox.classList.remove('in', 'settle');
    try { toastBox.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  }
  toastBox.style.setProperty('--toast-x', `${drag.dx}px`);
  toastBox.style.opacity = String(Math.max(0.2, 1 - Math.abs(drag.dx) / 200));
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const { dx, t } = drag;
  drag = null;
  if (!toastBox.classList.contains('dragging')) return;
  toastBox.classList.remove('dragging');
  const fast = Math.abs(dx) / Math.max(1, performance.now() - t) > 0.6;
  if (Math.abs(dx) > 80 || fast && Math.abs(dx) > 30) {
    clearTimeout(toast.timer);
    toastBox.classList.add('away');
    toastBox.style.opacity = '0';
    toastBox.style.setProperty('--toast-x', `${Math.sign(dx) * (innerWidth / 2 + 200)}px`);
    toast.timer = setTimeout(() => { toastBox.hidden = true; toastBox.classList.remove('away'); toastBox.style.removeProperty('--toast-x'); toastBox.style.opacity = ''; }, 200);
  } else {
    toastBox.classList.add('settle');
    toastBox.style.removeProperty('--toast-x');
    toastBox.style.opacity = '';
  }
};
toastBox.addEventListener('pointerup', endDrag);
toastBox.addEventListener('pointercancel', endDrag);
