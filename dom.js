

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
export function toast(text, actions = []) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  ($('dialog').open && !$('dialog').classList.contains('closing') ? $('dialog') : document.body).append(toastBox);
  toastBox.replaceChildren(h('span', {}, text), ...actions.map(([label, run]) =>
    h('button', { type: 'button', onclick: () => { toastBox.hidden = true; run(); } }, label)));
  toastBox.hidden = !text;
  // Restart the slide-in, so each new message is noticed.
  toastBox.classList.remove('in');
  void toastBox.offsetWidth;
  toastBox.classList.add('in');
  clearTimeout(toast.timer);
  if (text) toast.timer = setTimeout(() => toastBox.hidden = true, actions.length ? 8000 : 5000);
}

