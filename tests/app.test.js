import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A pointer, touch or mouse handler written as `e => x = y` returns its value, and a false return cancels the
// press: on a phone the tapped field then never takes focus or opens the keyboard.
test('press handlers never return a value', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const bad = src.match(/\.on(pointer|touch|mouse)\w*\s*=\s*\(?\w*\)?\s*=>\s*[^{\s][^\n]*/g) || [];
  assert.deepEqual(bad, []);
});
