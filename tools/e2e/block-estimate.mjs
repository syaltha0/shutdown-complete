// The block editor's "blocks like this usually run long" hint. It reads eight weeks of days, which the Day page now
// fetches only once a block is opened: the hint still appears, and opening the day alone asks for no range.
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const today = '2026-12-19';
const block = (id, label, start, end) => ({ id, label, start, end, kind: 'deep', note: '' });
const day = (columns) => ({ columns, tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
// planned 09:00-10:00, the day broke at 09:30 and Writing went on until 11:00 in the redrawn column: it took twice as long
const ranLong = day([
  { from: null, closedAt: 570, blocks: [block('a', 'Writing', 540, 600)] },
  { from: 570, closedAt: null, blocks: [block('b', 'Writing', 570, 660)] },
]);
let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  await api.put('settings', { ...(await api.get('settings')).value, timeFormat: '24h', dayStart: 0, schedule: [], startHour: 8, endHour: 18 });
  for (const d of ['2026-12-15', '2026-12-16', '2026-12-17']) await api.put('day:' + d, ranLong);
  await api.put('day:' + today, day([{ from: null, closedAt: null, blocks: [block('t', 'Writing', 840, 900)] }]));

  browser = await launch();
  const context = await browser.newContext({ timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(today + 'T06:00:00Z'));
  const ranges = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname === '/api/docs' && u.searchParams.get('from') === 'day:2026-10-24') ranges.push(u.search); });

  await page.goto(server.url + '/day/' + today);
  const writing = page.locator('.col.active .block', { hasText: 'Writing' }).first();
  await writing.waitFor();
  await page.waitForTimeout(1200);
  check('opening the day does not fetch eight weeks of history', ranges.length === 0);

  await writing.click();
  const hint = page.locator('.est-hint');
  await hint.waitFor({ timeout: 5000 });
  check('opening the block fetches the history once', ranges.length === 1);
  check('the hint suggests the longer length', /2 h/.test(await hint.innerText()));
  await hint.getByRole('button').click();
  await page.waitForFunction(async () => true);
  const stored = async () => (await api.get('day:' + today)).value.columns[0].blocks[0];
  let end = 0;
  for (let i = 0; i < 30 && end !== 960; i++) { end = (await stored()).end; if (end !== 960) await page.waitForTimeout(200); }
  check('applying it lengthens the block to two hours', end === 960);
  console.log(`${passed} passed`);
} finally {
  await browser?.close();
  server.stop();
}
