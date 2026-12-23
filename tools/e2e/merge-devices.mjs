// Two devices on one account: edits to different things are merged without a question, also after an offline reload.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 10, 26, 10); // a Thursday
const key = 'day:2026-11-26';
const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
const wait = async (test, label) => { for (const end = Date.now() + 40_000; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 80)); } throw new Error('Timed out: ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'en', today: now });
  const { body: { user } } = await api.call('/api/auth/state');
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: now });
  const day = async () => (await api.get(key)).value;
  const edit = async (change) => { const d = await day(); await api.put(key, { ...d, ...change(d) }); };
  const note = page.locator('.notes-area');
  const waiting = () => page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix) && localStorage.getItem(k) !== 'null').length, `sc-outbox:${user.id}:`);

  await page.goto(`${server.url}/day/2026-11-26`); await note.waitFor();
  await page.waitForTimeout(500);
  await edit((d) => ({ tasks: [...d.tasks, { id: 'elsewhere', text: 'From the phone', done: false }] }));
  await note.fill('Written on the laptop'); await page.clock.runFor(700);
  await wait(async () => (await day()).notes === 'Written on the laptop', 'merged save');
  check((await day()).tasks.some((t) => t.id === 'elsewhere'), 'a note here and a task there are both kept');
  await page.getByText('From the phone', { exact: true }).first().waitFor();
  check(await page.locator('.draft').count() === 0, 'the other device\'s task appears here and nothing is asked');

  // offline, reloaded, while the other device goes on
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload(); await note.waitFor();
  await context.setOffline(true);
  await note.fill('Written on the train'); await page.clock.runFor(700);
  await wait(async () => await waiting() > 0, 'journaled');
  await page.reload(); await note.waitFor();
  check(await note.inputValue() === 'Written on the train', 'the offline edit survives a reload');
  await edit((d) => ({ metrics: { ...d.metrics, phone: 3 } }));
  await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.clock.runFor(5000);
  await wait(async () => (await day()).notes === 'Written on the train', 'offline edit sent');
  check((await day()).metrics.phone === 3, 'after an offline reload the edit is merged with what came in between');
  check(await page.locator('.draft').count() === 0, 'still nothing is asked');
  await wait(async () => await waiting() === 0, 'journal emptied');
  check(true, 'the journal is empty once everything is saved');

  // the same note on both sides stays the person's decision
  await edit(() => ({ notes: 'Their note' }));
  await note.fill('My note'); await page.clock.runFor(700);
  await page.locator('.draft').waitFor();
  check((await day()).notes === 'Their note', 'the same note changed twice is a question, not a guess');
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.stop(); }
