// Goals a month left open are offered to the next one, once, and can be left behind or undone.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 11, 2, 10), server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now });
  const goals = [{ id: 'a', text: 'Tezi bitir', done: false, up: { key: 'quarter:2026-Q4', id: 'q' }, steps: [{ id: 's1', text: 'Giriş', done: true }, { id: 's2', text: 'Sonuç', done: false }] }, { id: 'b', text: 'Koşuya başla', done: false }, { id: 'c', text: 'Bitti bile', done: true }];
  await api.put('month:2026-11', { goals, todos: [{ id: 'd', text: 'Kitapları iade et', done: false, estimate: 30 }], notes: '', dates: [] }); await api.put('month:2026-12', { goals: [], notes: '', dates: [] });
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); await p.clock.install({ time: now });
  const month = async (id) => (await api.get('month:' + id)).value;
  const wait = async (test, label) => { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 80)); } throw new Error('Timed out: ' + label); };
  await p.goto(server.url + '/month/2026-12');
  const offer = p.getByRole('button', { name: 'Kasım ayından 3 madde' }); await offer.waitFor();
  await offer.click(); const dialog = p.locator('dialog[open]');
  check(await dialog.locator('input:checked').count() === 3, 'open goals are offered, picked; done ones are not');
  await dialog.getByLabel('Koşuya başla').uncheck();
  await dialog.getByRole('button', { name: '2 maddeyi devral' }).click(); await p.clock.runFor(900);
  await wait(async () => (await month('2026-12')).goals.length === 1, 'carried');
  const [g] = (await month('2026-12')).goals;
  check(g.text === 'Tezi bitir' && g.up.id === 'q' && g.steps.map((s) => s.text).join() === 'Sonuç', 'it keeps what it serves and its open steps');
  const todos = (await month('2026-12')).todos;
  check(todos.length === 1 && todos[0].text === 'Kitapları iade et' && todos[0].estimate === 30, 'a to-do goes among the to-dos');
  await wait(async () => (await month('2026-11')).carried?.b === 'left', 'origin remembers');
  check((await month('2026-11')).carried.a === '2026-12' && await offer.count() === 0, 'each goal is offered once');
  await p.locator('.undo-note').getByRole('button', { name: 'Geri al' }).click(); await p.clock.runFor(900);
  await wait(async () => (await month('2026-12')).goals.length + (await month('2026-12')).todos.length === 0 && !Object.keys((await month('2026-11')).carried ?? {}).length, 'undone');
  await offer.waitFor(); check(true, 'undo offers them again');
  await p.setViewportSize({ width: 360, height: 740 }); await offer.click();
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it fits a phone');
  await p.goto(server.url + '/month/2026-11'); await p.locator('#plan-goals').waitFor();
  check(await p.getByRole('button', { name: /ayından/ }).count() === 0, 'a month gone by asks nothing');
} finally { await browser.close(); server.stop(); }
