// A task put on a day leaves the lists, so everything written on it has to go along: notes, tags, priority, link, place.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const now = new Date(2027, 0, 13, 9), server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const kept = { notes: 'Ask for Ada\nRoom 12', tags: ['bank'], priority: 5, url: 'https://example.org/form', location: 'Main street', estimate: 30, steps: [{ id: 's', text: 'Papers', done: false }] };
  const task = (id, text) => ({ id, text, done: false, due: '2027-01-13', someday: undefined, ...kept });
  await api.put('inbox', { items: [task('a', 'Visit the bank'), task('b', 'Sign the form')] });
  await api.put('day:2027-01-13', { columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);
  const onDay = async (text) => (await api.get('day:2027-01-13')).value.tasks.find((t) => t.text === text);
  const same = (t) => assert.deepEqual(Object.fromEntries(Object.keys(kept).map((k) => [k, t[k]])), kept);

  await p.goto(server.url + '/day/2027-01-13');
  await p.locator('.from-lists li', { hasText: 'Visit the bank' }).locator('button').last().click();
  await p.waitForTimeout(1500);
  same(await onDay('Visit the bank'));
  assert.deepEqual((await api.get('inbox')).value.items.map((t) => t.text), ['Sign the form'], 'it left the lists');
  await p.goto(server.url + '/tasks/all');
  await p.locator('.tk-row', { hasText: 'Sign the form' }).locator('.tk-open').click({ modifiers: ['Control'] });
  await p.getByRole('button', { name: 'Plan today', exact: true }).click();
  await p.waitForTimeout(1500);
  same(await onDay('Sign the form'));
  console.log('PASS task to day');
} finally { await browser.close(); server.stop(); }
