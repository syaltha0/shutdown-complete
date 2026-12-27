// Tasks left on the days before, brought to today: what was cancelled stays where it is, and a week's item today
// already has a copy of does not come a second time.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const now = new Date(2027, 0, 13, 9), server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const up = { key: 'week:2027-W02', id: 'p' }, day = (tasks) => ({ columns: [{ from: null, closedAt: null, blocks: [] }], tasks, notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
  await api.put('week:2027-W02', { items: [], priorities: [{ id: 'p', text: 'Walk', done: false }], notes: '' });
  await api.put('day:2027-01-11', day([{ id: 'w1', text: 'Walk', done: false, up }]));
  await api.put('day:2027-01-12', day([{ id: 'w2', text: 'Walk', done: false, up }, { id: 'no', text: 'Dropped', done: false, cancelled: true }, { id: 'call', text: 'Call Ada', done: false }, { id: 'ok', text: 'Finished', done: true }]));
  await api.put('day:2027-01-13', day([{ id: 'w3', text: 'Walk', done: false, up }]));
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);
  await p.goto(server.url + '/day/2027-01-13');
  await p.getByRole('button', { name: 'Bring to today' }).click();
  await p.waitForTimeout(1500);
  const texts = async (d) => (await api.get('day:' + d)).value.tasks.map((t) => t.text);
  assert.deepEqual((await texts('2027-01-13')).sort(), ['Call Ada', 'Walk']);
  assert.deepEqual([await texts('2027-01-11'), await texts('2027-01-12')], [[], ['Dropped', 'Finished']]);
  await p.reload(); await p.locator('.grid-wrap .col.active').waitFor(); await p.waitForTimeout(500);
  assert.equal(await p.getByRole('button', { name: 'Bring to today' }).count(), 0, 'nothing is left to bring');
  console.log('PASS day carry');
} finally { await browser.close(); server.stop(); }
