// Ticking a repeating task moves its date on because it was done: that is no postponing, one at a time or several at once.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const now = new Date(2027, 0, 13, 9), server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const repeat = { every: 1, unit: 'day' };
  await api.put('inbox', { items: [{ id: 'a', text: 'Water plants', done: false, due: '2027-01-13', repeat }, { id: 'b', text: 'Stretch', done: false, due: '2027-01-13', repeat, deferCount: 3 }, { id: 'c', text: 'Plain', done: false, due: '2027-01-13' }] });
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);
  const task = async (id) => (await api.get('inbox')).value.items.find((t) => t.id === id);
  await p.goto(server.url + '/tasks/all');
  const tick = (name) => p.locator('.tk-row', { hasText: name }).locator('input.check').click();
  for (let n = 1; n <= 4; n++) {
    await tick('Water plants'); await p.waitForTimeout(900);
    assert.equal(await p.locator('dialog[open]').count(), 0, `no question about postponing after ${n} times`);
    const t = await task('a');
    assert.deepEqual([t.due, t.doneCount, t.deferCount ?? 0], [`2027-01-${13 + n}`, n, 0]);
  }
  await p.keyboard.press('Control+z'); await p.waitForTimeout(900);
  assert.deepEqual([(await task('a')).due, (await task('a')).doneCount], ['2027-01-16', 3], 'undone, it is back a day');
  // several at once
  await p.locator('.tk-row', { hasText: 'Stretch' }).locator('.tk-open').click({ modifiers: ['Control'] });
  await p.locator('.tk-row', { hasText: 'Plain' }).locator('.tk-open').click({ modifiers: ['Control'] });
  await p.locator('.tk-bulk, .bulk, [class*=bulk]').first().getByRole('button', { name: /^(Done|Complete|Mark done)/ }).click();
  await p.waitForTimeout(900);
  assert.equal(await p.locator('dialog[open]').count(), 0, 'several at once ask nothing either');
  assert.deepEqual([(await task('b')).due, (await task('b')).deferCount ?? 0, (await task('c')).done], ['2027-01-14', 0, true]);
  console.log('PASS repeating tasks ticked');
} finally { await browser.close(); server.stop(); }
