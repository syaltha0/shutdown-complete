// Ctrl+Z steps back through the last changes, also after the note has gone and from another screen; and the weekly
// schedule placed by two devices at once is one block, not a conflict.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 10, 26, 10), server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'en', today: now });
  await api.put('inbox', { items: ['One', 'Two', 'Three'].map((text) => ({ id: text, text, done: false })) });
  const open = async () => {
    const c = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await c.newPage(); await p.clock.install({ time: now }); return p;
  };
  const texts = async () => (await api.get('inbox')).value.items.filter((t) => !t.done).map((t) => t.text).sort().join();
  const wait = async (test, label) => { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 80)); } throw new Error('Timed out: ' + label); };
  const p = await open(); await p.goto(server.url + '/tasks');
  const tick = async (name) => { await p.locator('.tk-row').filter({ hasText: name }).locator('input[type=checkbox]').first().click(); await p.clock.runFor(700); };
  await tick('One'); await tick('Two');
  await wait(async () => await texts() === 'Three', 'two ticked');
  await p.clock.runFor(9000);
  check(await p.locator('.undo-note:not(.is-leaving)').count() === 0, 'the note has gone');
  await p.locator('.rail a[href="/habits"]').click(); await p.locator('.habits-v2').waitFor();
  await p.keyboard.press('Control+z'); await p.clock.runFor(700);
  await wait(async () => await texts() === 'Three,Two', 'latest first');
  check((await p.locator('.undo-note').innerText()).startsWith('Put back:') && await p.locator('.undo-note').getByRole('button', { name: 'Undo' }).count() === 0, 'it says what came back, from another screen too');
  await p.keyboard.press('Control+z'); await p.clock.runFor(700);
  await wait(async () => await texts() === 'One,Three,Two', 'then the one before');
  await p.keyboard.press('Control+z'); await p.clock.runFor(700);
  check(await texts() === 'One,Three,Two', 'nothing left: nothing happens');
  await p.goto(server.url + '/tasks'); await p.locator('.tk-row').first().waitFor();
  await tick('One'); await p.locator('.undo-note').getByRole('button', { name: 'Undo' }).click(); await p.clock.runFor(700);
  await wait(async () => await texts() === 'One,Three,Two', 'button');
  await p.keyboard.press('Control+z'); await p.clock.runFor(700);
  check(await texts() === 'One,Three,Two', 'what the button put back is not undone a second time');

  // the weekly schedule, first opened on two devices that do not know of each other
  const s = (await api.get('settings')).value;
  await api.put('settings', { ...s, schedule: [{ id: 'gym', label: 'Training', note: '', kind: 'personal', start: 1080, end: 1140, days: [4], since: '2026-11-01' }] });
  const [a, b] = [await open(), await open()];
  // both have read the day before either writes it
  let read = 0; for (const q of [a, b]) await q.route('**/api/doc/day%3A2026-11-27', async (r) => { if (r.request().method() === 'GET') { read++; return r.continue(); } while (read < 2) await new Promise((ok) => setTimeout(ok, 50)); return r.continue(); });
  await Promise.all([a, b].map((q) => q.goto(server.url + '/day/2026-11-27')));
  await Promise.all([a, b].map((q) => q.getByText('Training').first().waitFor()));
  await Promise.all([a, b].map((q) => q.clock.runFor(3000))); await a.waitForTimeout(800);
  const placed = (await api.get('day:2026-11-27')).value.columns.at(-1).blocks.filter((x) => x.repeatId === 'gym');
  check(placed.length === 1, 'a scheduled block is placed once');
  check(await a.locator('.draft').count() + await b.locator('.draft').count() === 0, 'and neither device sees a conflict');
} finally { await browser.close(); server.stop(); }
