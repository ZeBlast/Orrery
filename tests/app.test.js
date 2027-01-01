import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A pointer, touch or mouse handler written as `e => x = y` returns its value, and a false return cancels the
// press: on a phone the tapped field then never takes focus or opens the keyboard.
test('press handlers never return a value', () => {
  const src = ['app.js', 'dom.js', 'library.js', 'anilist-sync.js', 'trakt-sync.js', 'reviews.js', 'keys.js'].map(f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  const bad = src.match(/\.on(pointer|touch|mouse)\w*\s*=\s*\(?\w*\)?\s*=>\s*[^{\s][^\n]*/g) || [];
  assert.deepEqual(bad, []);
});

// The app's own files are saved for offline use, so each one has to be on the list of files sw.js saves.
test('every file the app imports is saved for offline use', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const seen = new Set(), todo = ['app.js'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/(?:from|import) '\.\/([\w-]+\.js)'/g)) todo.push(m[1]);
  }
  for (const f of seen) assert.ok(sw.includes(`'${f}'`), `${f} is missing from SHELL in sw.js`);
});
