// A task list downloads as a TickTick-style CSV (from the list's menu) and that file imports back through
// Settings → Your data → Import → From another app → TickTick, keeping titles, due dates and times, priorities and
// notes. Formula-looking titles are neutralised in the file.
import { readFileSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

let passed = 0;
const check = (name, ok, detail = '') => { if (!ok) throw Error(name + (detail ? ' — ' + detail : '')); passed++; console.log('PASS ' + name); };
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  await api.put('inbox', {
    lists: [{ id: 'work', name: 'Work / Q1' }],
    items: [
      { id: 't1', text: 'Write the report', done: false, list: 'work', priority: 1, due: '2026-12-21', dueTime: '09:30', notes: 'Two pages', steps: [{ id: 's1', text: 'Outline', done: true }] },
      { id: 't2', text: '=SUM(A1)', done: false, list: 'work', priority: 9, tags: ['admin'] },
      { id: 't3', text: 'Old thing', done: true, list: 'work' },
      { id: 't4', text: 'Elsewhere', done: false },
    ],
  });
  browser = await launch();
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.goto(server.url + '/tasks');
  await page.getByRole('button', { name: /Work \/ Q1/ }).first().waitFor();
  await page.locator('.tk-list-menu').first().click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as CSV (TickTick format)' }).click()]);
  check('the file is named after the list', download.suggestedFilename() === 'Work - Q1.csv', download.suggestedFilename());
  const text = readFileSync(await download.path(), 'utf8');
  check('it has the TickTick header', /"Title"/.test(text) && /"Status"/.test(text) && /"List Name"/.test(text));
  check('only this list is in it', /Write the report/.test(text) && /Old thing/.test(text) && !/Elsewhere/.test(text));
  check('a formula-looking title is neutralised', text.includes(`"'=SUM(A1)"`));
  check('due date, time, priority and steps are written', text.includes('"2026-12-21T09:30:00"') && text.includes('"5"') && text.includes('[x] Outline'));

  // back in, on a fresh account, as TickTick
  const other = await demoAccount(client(server.url), { lang: 'en', email: 'roundtrip@example.test', history: 0 });
  await other.put('inbox', { items: [], lists: [] });
  const c2 = await browser.newContext({ serviceWorkers: 'block' });
  await c2.addCookies([{ name: 'sc_session', value: other.cookie.split('=')[1], url: server.url }]);
  const p2 = await c2.newPage();
  await p2.goto(server.url + '/settings/data');
  await p2.locator('section[aria-labelledby=s-import]').getByRole('button', { name: 'Import', exact: true }).click();
  await p2.getByRole('button', { name: 'From another app', exact: true }).click();
  const panel = p2.getByTestId('task-import');
  await panel.locator('select').selectOption('ticktick');
  await panel.locator('input[type=file]').setInputFiles({ name: 'Work - Q1.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  await panel.getByRole('button', { name: 'Import tasks', exact: true }).click();
  let items = [];
  for (let i = 0; i < 50 && items.length < 2; i++) { items = (await other.get('inbox')).value.items; if (items.length < 2) await p2.waitForTimeout(200); }
  const report = items.find((t) => t.text === 'Write the report');
  check('the open tasks come back (the finished one is left out by default)', items.length === 2 && !items.some((t) => t.text === 'Old thing'), items.map((t) => t.text).join(','));
  check('due date, time, priority and notes survive the round trip', report?.due === '2026-12-21' && report?.dueTime === '09:30' && report?.priority === 1 && /Two pages/.test(report?.notes ?? '') && /\[x\] Outline/.test(report?.notes ?? ''), JSON.stringify(report));
  check('the neutralised title comes back as the text that was written', items.some((t) => t.text === '=SUM(A1)'));
  console.log(`${passed} passed`);
} finally {
  await browser?.close();
  server.stop();
}
