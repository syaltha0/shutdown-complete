// The week's hours reach the blocks that lie outside the workday, and run on past midnight for a day that starts late.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
const block = (id, start, end) => ({ id, label: id, note: '', kind: 'deep', start, end });
const day = (...blocks) => ({ columns: [{ from: null, closedAt: null, blocks }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const settings = { ...(await api.get('settings')).value, templates: [], schedule: [], startHour: 9, endHour: 17, wholeDay: false };
  await api.put('settings', settings);
  await api.put('day:2027-01-12', day(block('Swim', 390, 450), block('Class', 1140, 1260)));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  await p.clock.setFixedTime(new Date('2027-01-11T10:00:00'));
  const open = async () => { await p.goto(`${server.url}/week/2027-W02`); await p.locator('[data-testid=week-block]').first().waitFor(); };
  const inside = (id) => p.locator(`[data-block-id="${id}"]`).evaluate((el) => {
    const b = el.getBoundingClientRect(), c = el.closest('.week-cal-col').getBoundingClientRect();
    return b.top >= c.top - 1 && b.bottom <= c.bottom + 1;
  });
  const ends = () => p.locator('.week-cal-hour').evaluateAll((els) => [els[0].textContent, els.at(-1).textContent]);

  await open();
  assert(await inside('Swim'), 'a block before the workday is in the table');
  assert(await inside('Class'), 'a block after the workday is in the table');
  assert.deepEqual(await ends(), ['06:00', '20:00'], 'the hours reach both, and no further');
  if (shots) await p.screenshot({ path: `${shots}/week-hours.png` });

  // moved into the workday, the hours close up behind it; undone, it goes back to its own hour
  await api.put('day:2027-01-12', day(block('Swim', 390, 450)));
  await api.put('day:2027-01-14', day(block('Busy', 360, 540)));
  await open();
  await p.locator('[data-block-id="Swim"]').click();
  await p.locator('[data-move-to="2027-01-14"]').click();
  await p.locator('[data-testid=week-cal-undo]').click();
  await p.getByText('Undone').or(p.locator('[data-testid=week-cal-notice]')).first().waitFor();
  await p.locator('[data-week-day="2027-01-12"] [data-block-id="Swim"]').waitFor();
  assert.deepEqual((await api.get('day:2027-01-12')).value.columns[0].blocks.map((b) => [b.start, b.end]), [[390, 450]]);
  await api.put('day:2027-01-14', day());

  await api.put('day:2027-01-12', day(block('Swim', 600, 660)));
  await open();
  assert.deepEqual(await ends(), ['09:00', '16:00'], 'a week inside the workday keeps its hours');

  await api.put('settings', { ...settings, wholeDay: true, dayStart: 240 });
  await api.put('day:2027-01-12', day(block('Late', 1470, 1560)));
  await open();
  assert(await inside('Late'), 'a block after midnight is in the table when the day starts at four');
  await p.getByRole('button', { name: 'Show 24 hours' }).click();
  assert.deepEqual(await ends(), ['04:00', '03:00'], 'all the hours run from the start of the day');
  assert(await inside('Late'));
  console.log('PASS week hours');
} finally { await browser.close(); server.stop(); }
