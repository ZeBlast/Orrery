// Orrery in a real Chrome, on a phone-sized screen and a computer screen: the things that have gone wrong before.
// Run with `npm run test:browser` (needs Chrome and `npm install --no-save puppeteer-core`). GitHub runs them on every push.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, start, open, seed, sleep, stored, shownKeys, goToList } from './harness.mjs';

let env;
before(async () => { if (!skip) env = await start(); });
after(async () => { await env?.close(); });
const t = (name, fn) => test(name, { skip, timeout: 60e3 }, fn);

t('opens on Watching with titles and no errors', async () => {
  const page = await open(env);
  const keys = await shownKeys(page);
  assert.ok(keys.length > 2, 'titles show');
  assert.equal(await page.$eval('#lists [aria-pressed=true]', b => b.textContent.trim().replace(/\d+$/, '')), 'Watching');
  assert.deepEqual(page.errors, []);
  await page.close();
});

t('+1 deep in a list leaves the page where it was', async () => {
  const page = await open(env);
  await page.select('#sort', 'title');
  await goToList(page, 'Completed'); await goToList(page, 'Watching');
  await page.evaluate(() => scrollTo(0, 1400)); await sleep(500);
  const y0 = await page.evaluate(() => scrollY);
  const at = await page.evaluate(() => {
    const b = [...document.querySelectorAll('#results .card .step')].find(s => { const r = s.getBoundingClientRect(); return s.textContent === '+1' && r.top > 200 && r.bottom < innerHeight - 100; });
    const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(at.x, at.y); await sleep(800);
  const y1 = await page.evaluate(() => scrollY);
  assert.ok(Math.abs(y1 - y0) < 50, `moved from ${y0} to ${y1}`);
  assert.deepEqual(page.errors, []);
  await page.close();
});

t('swiping to the next list shows its titles at once, and they stay put', async () => {
  const page = await open(env);
  const before = await shownKeys(page);
  const y = 600;
  await page.touchscreen.touchStart(330, y);
  for (let x = 320; x >= 90; x -= 23) { await page.touchscreen.touchMove(x, y); await sleep(16); }
  // While the finger is down, the next list waits beside this one, in the order it will open in.
  const waiting = await page.$$eval('#peek .card', cs => cs.slice(0, 4).map(c => c.dataset.key));
  await page.touchscreen.touchEnd();
  // The slide takes about a quarter of a second; by then the next list's titles are in place.
  await sleep(350);
  const place = () => page.evaluate(() => [...document.querySelectorAll('#results .card')].filter(c => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })
    .slice(0, 4).map(c => { const r = c.getBoundingClientRect(); return `${c.dataset.key} ${c.querySelector('.status').textContent} ${Math.round(r.x)},${Math.round(r.y)}`; }));
  const early = await place();
  await sleep(900);
  const late = await place();
  assert.equal(await page.$eval('#lists [aria-pressed=true]', b => b.textContent.trim().replace(/\d+$/, '')), 'Completed');
  assert.ok(early.length > 0 && early.every(c => c.includes(' Completed ')), `Completed titles show straight after the swipe: ${early}`);
  assert.ok(!before.includes(early[0].split(' ')[0]));
  assert.deepEqual(early, late, 'no title moves after the swipe');
  assert.deepEqual(late.map(c => c.split(' ')[0]), waiting, 'the list opens in the order it waited in');
  assert.deepEqual(page.errors, []);
  await page.close();
});

t('a title opened deep in a list opens on screen', async () => {
  const page = await open(env);
  await goToList(page, 'Completed');
  await page.evaluate(() => scrollTo(0, 3000)); await sleep(500);
  const at = await page.evaluate(() => {
    const c = [...document.querySelectorAll('#results .card h3')].find(s => { const r = s.getBoundingClientRect(); return r.top > 150 && r.bottom < innerHeight - 150; });
    const r = c.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(at.x, at.y); await sleep(700);
  const box = await page.$eval('#dialog', d => { const r = d.getBoundingClientRect(); return { open: d.open, top: r.top, bottom: r.bottom, h: innerHeight }; });
  assert.ok(box.open, 'the editor opened');
  assert.ok(box.top >= -1 && box.bottom <= box.h + 1, `editor at ${box.top}..${box.bottom} of ${box.h}`);
  await page.close();
});

t('two open windows keep each other\'s changes', async () => {
  const a = await open(env, { width: 1280, height: 800 });
  const b = await open(env, { width: 1280, height: 800, data: null });
  await goToList(a, 'Watching'); await goToList(b, 'Watching');
  const plusOn = (page, key) => page.evaluate(k => document.querySelector(`#results .card[data-key="${k}"] .step`).click(), key);
  const keys = (await a.evaluate(() => [...document.querySelectorAll('#results .card')].filter(c => c.querySelector('.step')?.textContent === '+1').map(c => c.dataset.key))).slice(0, 2);
  const start = await stored(a);
  await plusOn(a, keys[0]); await sleep(900);
  await plusOn(b, keys[1]); await sleep(900);
  const end = await stored(a);
  assert.equal(end.entries[keys[0]].progress, start.entries[keys[0]].progress + 1, 'the first window\'s +1 survived');
  assert.equal(end.entries[keys[1]].progress, start.entries[keys[1]].progress + 1, 'the second window\'s +1 survived');
  // The other window shows the change too, without a reload.
  const shownInB = await b.$eval(`#results .card[data-key="${keys[0]}"] .foot span`, s => s.textContent);
  assert.ok(shownInB.startsWith(String(start.entries[keys[0]].progress + 1)), `second window shows ${shownInB}`);
  await a.close(); await b.close();
});

t('on a computer, arrow keys, Enter and + work', async () => {
  const page = await open(env, { width: 1280, height: 800 });
  await goToList(page, 'Watching');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const key = await page.evaluate(() => document.activeElement.closest('.card')?.dataset.key);
  assert.ok(key, 'a title has focus');
  const before = (await stored(page)).entries[key].progress;
  await page.keyboard.press('+'); await sleep(700);
  assert.equal((await stored(page)).entries[key].progress, before + 1);
  assert.equal(await page.evaluate(() => document.activeElement.closest('.card')?.dataset.key), key, 'focus stays on the title');
  await page.keyboard.press('Enter'); await sleep(600);
  assert.ok(await page.$eval('#dialog', d => d.open && !!d.querySelector('[name=progress]')), 'Enter opens the editor');
  const v0 = await page.$eval('#dialog [name=progress]', i => Number(i.value));
  await page.keyboard.press('+');
  assert.equal(await page.$eval('#dialog [name=progress]', i => Number(i.value)), v0 + 1);
  await page.close();
});

t('a link shared from another app opens Add with its name', async () => {
  const page = await open(env, { path: '?share=1&url=' + encodeURIComponent('https://anilist.co/anime/154587/Sousou-no-Frieren/') });
  assert.equal(await page.$eval('#dialog input[type=search]', i => i.value), 'Sousou no Frieren');
  assert.equal(await page.evaluate(() => location.search), '', 'the address is tidied');
  await page.close();
});

t('search ignores accents and punctuation', async () => {
  const data = seed();
  const one = Object.values(data.entries).find(e => e.status === 'CURRENT');
  one.title = 'Pokémon: Re:Journeys';
  one.titles = [one.title];
  const page = await open(env, { data });
  await page.type('#query', 'pokemon re journeys'); await sleep(500);
  assert.deepEqual(await shownKeys(page), [one.key]);
  await page.close();
});

t('renaming a list uses Orrery\'s own window', async () => {
  const page = await open(env, { width: 1280, height: 800, data: seed({ customLists: ['Old name'] }) });
  await page.click('#settings'); await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('#dialog button')].find(b => /New list/.test(b.textContent))?.click());
  await sleep(300);
  await page.evaluate(() => [...document.querySelectorAll('#dialog button')].find(b => b.textContent === 'Rename').click());
  await sleep(300);
  const input = await page.$('#ask .ask-text input');
  assert.ok(input, 'a rename box shows');
  await input.evaluate(i => i.select()); await page.keyboard.type('New name'); await page.keyboard.press('Enter'); await sleep(500);
  assert.deepEqual((await stored(page)).customLists, ['New name']);
  await page.close();
});

// ---- Motion and menus ----
const tapAt = async (page, sel, text) => {
  const at = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find(e => e.offsetParent && (!text || e.textContent.trim() === text));
    if (!el) return null;
    const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, sel, text);
  assert.ok(at, `${sel} ${text || ''} shows`);
  await page.touchscreen.tap(at.x, at.y);
};
const hold = async (page, i = 0) => {
  const box = await (await page.$$('#results .card'))[i].boundingBox();
  await page.touchscreen.touchStart(box.x + 30, box.y + 30); await sleep(700); await page.touchscreen.touchEnd(); await sleep(400);
};

t('a question asked from Settings opens over it, and Cancel leaves Settings where it was', async () => {
  const page = await open(env);
  await tapAt(page, '#menu'); await sleep(400);
  await tapAt(page, '#dialog button', 'Settings'); await sleep(500);
  await page.evaluate(() => { const d = $dialog(); d.scrollTo(0, d.scrollHeight); function $dialog() { return document.getElementById('dialog'); } }); await sleep(300);
  const y = await page.$eval('#dialog', d => d.scrollTop);
  await tapAt(page, '#dialog button.danger', 'Erase everything'); await sleep(400);
  assert.equal(await page.$eval('#ask', d => d.open), true, 'the question has its own window');
  assert.equal(await page.$eval('#dialog', d => d.open), true, 'Settings stays open behind it');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel', 'Cancel is the button Enter would press');
  await tapAt(page, '#ask button', 'Cancel'); await sleep(400);
  assert.equal(await page.$eval('#ask', d => d.open), false);
  assert.equal(await page.$eval('#dialog', d => d.scrollTop), y, 'Settings is still scrolled to Erase');
  assert.ok(Object.keys((await stored(page)).entries).length > 0, 'nothing was erased');
  assert.deepEqual(page.errors, []);
  await page.close();
});

t('going from More to Settings moves, rather than swapping in one frame', async () => {
  const page = await open(env);
  await tapAt(page, '#menu'); await sleep(400);
  await tapAt(page, '#dialog button', 'Settings');
  const moving = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(document.getElementById('dialog').getAnimations().length))));
  assert.ok(moving > 0, 'the new window grows out of the sheet');
  await page.close();
});

t('a title that leaves the list fades out and the others glide up', async () => {
  const page = await open(env);
  const first = (await shownKeys(page))[0];
  await hold(page, 0);
  await tapAt(page, '#dialog .status-chips button', 'Completed');
  const seen = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r({
    ghosts: document.querySelectorAll('body > .card[aria-hidden=true]').length,
    gliding: [...document.querySelectorAll('#results .card')].filter(c => c.getAnimations().length).length }))));
  assert.ok(seen.ghosts >= 1, 'the title that left fades out where it was');
  assert.ok(seen.gliding >= 1, 'the titles after it glide into place');
  await sleep(600);
  assert.equal(await page.evaluate(() => document.querySelectorAll('body > .card').length), 0, 'nothing is left behind');
  assert.ok(!(await shownKeys(page)).includes(first));
  await page.close();
});

t('a message at the bottom can be swiped away', async () => {
  const page = await open(env);
  await tapAt(page, '#results .card .step', '+1'); await sleep(400);
  assert.equal(await page.$eval('#toast', t => t.hidden), false);
  const box = await (await page.$('#toast span')).boundingBox();
  const y = box.y + box.height / 2;
  await page.touchscreen.touchStart(box.x + 10, y);
  for (let i = 1; i <= 8; i++) { await page.touchscreen.touchMove(box.x + 10 + i * 20, y); await sleep(16); }
  await page.touchscreen.touchEnd(); await sleep(400);
  assert.equal(await page.$eval('#toast', t => t.hidden), true);
  await page.close();
});

t('tapping a list on a phone pages across like a swipe', async () => {
  const page = await open(env);
  await tapAt(page, '#lists button', (await page.evaluate(() => [...document.querySelectorAll('#lists button')].find(b => /^Completed/.test(b.textContent.trim())).textContent.trim())));
  assert.ok(await page.evaluate(() => !!document.getElementById('peek')), 'the next list comes in beside the open one');
  await sleep(600);
  assert.match(await page.$eval('#lists [aria-pressed=true]', b => b.textContent.trim()), /^Completed/);
  assert.equal(await page.evaluate(() => !!document.getElementById('peek')), false);
  await page.close();
});

t('the sort opens Orrery\'s own list of choices', async () => {
  const page = await open(env);
  await tapAt(page, '.sort-pick'); await sleep(400);
  assert.equal(await page.$eval('#ask', d => d.open && !!d.querySelector('.pick-list')), true);
  await tapAt(page, '#ask .pick-list button', 'Title'); await sleep(400);
  assert.equal(await page.$eval('#sort', s => s.value), 'title');
  assert.equal(await page.$eval('#ask', d => d.open), false);
  await page.close();
});

t('a right click on a computer opens a small menu at the mouse', async () => {
  const page = await open(env, { width: 1280, height: 800 });
  await goToList(page, 'Watching');
  const box = await (await page.$$('#results .card'))[1].boundingBox();
  const x = box.x + 40, y = box.y + 60;
  await page.mouse.click(x, y, { button: 'right' }); await sleep(300);
  const r = await page.$eval('#dialog', d => { const b = d.getBoundingClientRect(); return { popup: d.classList.contains('popup'), x: b.x, y: b.y, w: b.width }; });
  assert.ok(r.popup, 'a menu, not a window');
  assert.ok(Math.abs(r.x - x) < 2 && Math.abs(r.y - y) < 2, `at the mouse (${r.x}, ${r.y} for ${x}, ${y})`);
  assert.ok(r.w <= 360);
  await page.close();
});

t('Settings keeps its row of parts in view and marks the part you are in', async () => {
  const page = await open(env);
  await tapAt(page, '#menu'); await sleep(400);
  await tapAt(page, '#dialog button', 'Settings'); await sleep(500);
  await page.evaluate(() => { const d = document.getElementById('dialog'); d.scrollTo(0, d.scrollHeight); }); await sleep(400);
  const row = await page.$eval('#dialog .settings-jump', n => ({ top: n.getBoundingClientRect().top, on: n.querySelector('[aria-current=true]')?.textContent }));
  assert.ok(row.top < 160, `the row stays near the top (${row.top})`);
  assert.equal(row.on, 'Erase');
  await page.close();
});
