// The templates dialog offers yesterday and the same day last week to copy: it previews them like a template (with
// revisions folded in and calendar events left out) and adds only the blocks that fit.
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const today = '2026-12-16'; // a Wednesday
const block = (id, label, start, end, extra = {}) => ({ id, label, start, end, kind: 'deep', note: '', ...extra });
const day = (columns) => ({ columns, tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  await api.put('settings', { ...(await api.get('settings')).value, timeFormat: '24h', dayStart: 0, schedule: [], startHour: 8, endHour: 18, templates: [] });
  // yesterday: planned Writing 09-11 and Email 11-12, redrawn at 10:00 into Writing 10-12; plus a calendar event
  await api.put('day:2026-12-15', day([
    { from: null, closedAt: 600, blocks: [block('a', 'Writing', 540, 660), block('b', 'Email', 660, 720)] },
    { from: 600, closedAt: null, blocks: [block('c', 'Writing', 600, 720), block('d', 'Dentist', 840, 900, { kind: 'meeting', source: { calendar: 'x', uid: 'u', date: '2026-12-15' } })] },
  ]));
  // last Wednesday: Reading 08-09 and Review 13-14
  await api.put('day:2026-12-09', day([{ from: null, closedAt: null, blocks: [block('e', 'Reading', 480, 540), block('f', 'Review', 780, 840)] }]));
  // today already has a block at 13:00-14:00, which last Wednesday's Review overlaps
  await api.put('day:' + today, day([{ from: null, closedAt: null, blocks: [block('g', 'Lunch talk', 780, 840, { kind: 'meeting' })] }]));

  browser = await launch();
  const context = await browser.newContext({ timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(today + 'T05:00:00Z'));
  await page.goto(server.url + '/day/' + today);
  await page.locator('.col.active .block').first().waitFor();
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  const section = page.locator('dialog[open] .tpl-from-day');
  await section.locator('.tpl-row').first().waitFor();
  const rows = await section.locator('.tpl-row').allInnerTexts();
  check('yesterday and last Wednesday are offered', rows.length === 2 && /Yesterday/.test(rows[0]) && /Last Wednesday/.test(rows[1]));
  check('yesterday counts the blocks as carried out, without the calendar event', /2 blocks/.test(rows[0]));

  await section.locator('.tpl-row').filter({ hasText: 'Yesterday' }).getByRole('button').click();
  const preview = page.locator('dialog[open] [data-testid=tpl-preview-list] .tpl-row');
  await preview.first().waitFor();
  const shown = await preview.allInnerTexts();
  check('the preview shows Writing as it really ran (09:00–10:00, then 10:00–12:00)', shown.some((t) => /Writing[\s\S]*09:00–10:00/.test(t)) && shown.some((t) => /Writing[\s\S]*10:00–12:00/.test(t)) && !shown.some((t) => /Dentist|Email/.test(t)));
  await page.locator('dialog[open] button.btn.primary').click();
  const blocks = async () => (await api.get('day:' + today)).value.columns[0].blocks;
  let labels = [];
  for (let i = 0; i < 30; i++) { labels = (await blocks()).map((b) => `${b.label}@${b.start}`).sort(); if (labels.length === 3) break; await page.waitForTimeout(200); }
  check('copying yesterday adds its two blocks next to the existing one', labels.join() === ['Lunch talk@780', 'Writing@540', 'Writing@600'].join());

  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await section.locator('.tpl-row').filter({ hasText: 'Last Wednesday' }).getByRole('button').click();
  await page.locator('dialog[open] [data-testid=tpl-preview-list] .tpl-row').first().waitFor();
  check('the overlapping block is marked, not added', await page.locator('dialog[open] [data-testid=tpl-preview-list] .tpl-row').filter({ hasText: 'Review' }).getAttribute('data-outcome') === 'overlap');
  await page.locator('dialog[open] button.btn.primary').click();
  for (let i = 0; i < 30; i++) { labels = (await blocks()).map((b) => b.label); if (labels.length === 4) break; await page.waitForTimeout(200); }
  check('only Reading is added from last Wednesday', labels.length === 4 && labels.includes('Reading') && !labels.includes('Review'));
  console.log(`${passed} passed`);
} finally {
  await browser?.close();
  server.stop();
}
