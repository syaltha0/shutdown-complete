// Screens with nothing in them yet: each fills its window, and every way to begin does what it says.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const s = await startServer(), b = await launch();
try {
  const api = client(s.url);
  await api.call('/api/auth/setup', { email: 'sam@example.test', password: 'Demo-password-1', signupMode: 'closed', lang: 'en' });
  const doc = async (key) => (await api.get(key))?.value;
  const on = Object.fromEntries(['habits', 'metrics', 'routines', 'grades', 'countdown', 'boards', 'timeReport', 'bills', 'values', 'inbox'].map((f) => [f, true]));
  await api.put('settings', { ...(await doc('settings')), lang: 'en', metrics: [], setupDone: true, tourDone: true, features: on });
  const open = async (size) => {
    const c = await b.newContext({ viewport: size, reducedMotion: 'reduce', locale: 'en' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    return c.newPage();
  };
  const saved = async (key, test, what) => {
    let value;
    for (let i = 0; i < 50; i++) { value = await doc(key); if (value && test(value)) return value; await new Promise((r) => setTimeout(r, 100)); }
    assert.fail(`${what}: ${JSON.stringify(value)}`);
  };
  const screens = ['/bills', '/routines', '/grades', '/time', '/values', '/templates', '/countdown', '/habits', '/tasks', '/boards'];
  await Promise.all([{ width: 1920, height: 1100 }, { width: 1000, height: 760 }, { width: 360, height: 740 }].map(async (size) => {
    const p = await open(size);
    for (const at of screens) {
      await p.goto(s.url + at);
      await p.locator('.first-use').waitFor();
      const box = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, bottom: document.querySelector('.first-use').getBoundingClientRect().bottom,
        page: document.documentElement.scrollHeight }));
      assert.ok(box.over <= 0, `${at} at ${size.width} does not scroll sideways`);
      if (size.width === 1920) assert.ok(box.bottom > size.height - 70 && box.page <= size.height, `${at} ends at the foot of the window: ${JSON.stringify(box)}`);
      assert.equal(await p.locator('.grades-scale, .hv-toolbar, .tr-controls, .tk-head, .values-screen .stepper').filter({ visible: true }).count(), 0, `${at}: no controls for what is not there yet`);
      assert.equal(await p.locator('.fu-sample').evaluate((el) => el.inert && el.getAttribute('aria-hidden')), 'true', `${at}: the example is only to look at`);
      if (size.width === 1000) {
        await p.evaluate(axe);
        const bad = await p.evaluate(async () => (await window.axe.run('.first-use')).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`));
        assert.deepEqual(bad, [], `${at}: accessible`);
      }
    }
  }));
  console.log('PASS the first-use pages fill a wide window, fit narrow ones and pass axe');

  // the example shows the way to begin that is pointed at, or reached with the keyboard
  {
    const q = await open({ width: 1440, height: 900 });
    await q.goto(s.url + '/templates');
    const day = q.locator('.fu-figure b');
    assert.equal(await day.textContent(), 'School day');
    await q.locator('.fu-starters li').nth(1).hover();
    await q.waitForFunction(() => document.querySelector('.fu-figure b').textContent === 'Work day');
    await q.locator('.fu-starters button').first().focus();
    await q.waitForFunction(() => document.querySelector('.fu-figure b').textContent === 'School day');
    // with less motion a scene is over at once: the electricity bill is already paid
    await q.goto(s.url + '/bills'); await q.locator('.fu-sheet').waitFor();
    assert.equal(await q.locator('.fu-tick[data-on]').count(), 2);
    assert.equal(await q.evaluate(() => document.querySelector('.fu-stack').getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation).length), 0);
    // with motion it plays once and comes to rest
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', locale: 'en' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const m = await c.newPage();
    await m.goto(s.url + '/bills'); await m.locator('.fu-stack[data-seen]').waitFor();
    assert.equal(await m.locator('.fu-tick[data-on]').count(), 1);
    await m.waitForFunction(() => document.querySelectorAll('.fu-tick[data-on]').length === 2);
    await m.waitForFunction(() => !document.querySelector('.fu-stack').getAnimations({ subtree: true }).some((a) => a.playState === 'running'), null, { timeout: 6000 });
    // a template has its cards in the first list only, and its way to begin opens the template form
    await q.goto(s.url + '/boards'); await q.locator('.fu-starters li').nth(2).hover();
    await q.waitForFunction(() => document.querySelectorAll('.fu-board section:first-child .kb-card').length === 4);
    await q.locator('.fu-begin').getByRole('button', { name: 'Make a template', exact: true }).click();
    await q.locator('dialog[open]').waitFor();
    // on the boards page the finished card ends in the last list, its steps all ticked
    await m.goto(s.url + '/boards'); await m.locator('.fu-stack[data-seen]').waitFor();
    const last = m.locator('.fu-board section').last().locator('.kb-card');
    assert.equal(await last.count(), 2);
    await m.waitForFunction(() => document.querySelectorAll('.fu-board section:last-child .kb-card').length === 3);
    assert.match(await last.first().textContent(), /Collect sources.*4\/4/);
    await q.close(); await c.close();
    console.log('PASS the example answers to the ways to begin, plays once and keeps still with less motion');
  }

  const p = await open({ width: 1440, height: 900 });
  const press = (name) => p.locator('.fu-begin').getByRole('button', { name, exact: true }).click();
  await p.goto(s.url + '/bills'); await press('Music subscription');
  const sheet = p.getByRole('dialog');
  assert.equal(await sheet.locator('[name=name]').inputValue(), 'Music subscription');
  assert.equal(await sheet.getByRole('button', { name: 'Subscription' }).getAttribute('aria-pressed'), 'true');
  assert.ok(await sheet.locator('[name=amount]').evaluate((el) => el === document.activeElement), 'only the amount is left to type');
  await p.keyboard.type('11'); await p.keyboard.press('Enter');
  await saved('bills', (v) => v.items[0]?.name === 'Music subscription' && v.items[0].amount === 11 && v.items[0].kind === 'subscription', 'the bill');
  await p.locator('.first-use').waitFor({ state: 'detached' });

  await p.goto(s.url + '/grades'); await press('Midterm, project, final');
  const grades = await saved('courses', (v) => v.courses[0]?.parts.length === 3, 'the course');
  assert.deepEqual(grades.courses[0].parts.map((x) => x.weight), [30, 20, 50]);

  await p.goto(s.url + '/templates'); await press('Work day');
  const settings = await saved('settings', (v) => v.templates?.length === 1, 'the template');
  assert.equal(settings.templates[0].blocks.length, 5); assert.deepEqual(settings.templates[0].days, []);

  await p.goto(s.url + '/tasks'); await press('Call the dentist !1');
  assert.equal(await p.locator('#tk-new').inputValue(), 'Call the dentist !1');
  await p.keyboard.press('Enter');
  const inbox = await saved('inbox', (v) => v.items.length === 1, 'the task');
  assert.equal(inbox.items[0].text, 'Call the dentist'); assert.equal(inbox.items[0].priority, 1);

  await p.goto(s.url + '/habits'); await press('Read 20 pages');
  assert.equal(await p.locator('#habit-name').inputValue(), 'Read 20 pages');
  console.log('PASS every way to begin does what it says');

  // someone who plans sees one line for a period without blocks, not the first-use page again
  const past = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  await api.put(`day:${past}`, { columns: [{ from: 540, closedAt: null, blocks: [{ id: 'a', start: 540, end: 600, label: 'Work', note: '', kind: 'deep' }] }], tasks: [], notes: '' });
  await p.goto(s.url + '/time'); await p.locator('.tr-empty').waitFor();
  assert.equal(await p.locator('.first-use').count(), 0);
  console.log('PASS an empty period of a planner in use stays one line');
} finally { await b.close(); s.stop(); }
