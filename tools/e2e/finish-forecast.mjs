import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const today = '2026-12-10';
const tomorrow = '2026-12-11';
const task = (id, estimate) => ({ id, text: id, done: false, estimate });
const block = (id, start, end, extra) => ({ id, label: id, start, end, kind: 'deep', note: '', ...extra });
const plan = (blocks, tasks) => ({
  columns: [{ from: null, closedAt: null, blocks }], tasks, notes: '', metrics: {},
  shutdown: { done: false, at: null, steps: {} },
});
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const settings = {
    ...(await api.get('settings')).value, startHour: 9, endHour: 18, wholeDay: true, timeFormat: '24h',
    schedule: [], dayStart: 0, calendars: [{ id: 'work', name: 'Work', url: 'https://example.test/work.ics' }],
  };
  await api.put('settings', settings);
  await api.put('day:' + today, plan(
    [block('Planned work', 980, 1010, { task: { id: 'Linked', list: 'day', day: today } })],
    [task('Linked', 60), task('Unplaced', 100), task('Unknown A'), task('Unknown B'), task('Unknown C')],
  ));
  await api.put('day:' + tomorrow, plan([block('Tomorrow plan', 570, 600)], [task('Tomorrow task', 60)]));

  browser = await launch();
  const context = await browser.newContext({ timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(today + 'T13:00:00Z'));
  await page.route('**/api/calendar?*', route => route.fulfill({ json: {
    days: { [today]: [{ title: 'Busy meeting', start: 1015, end: 1025, allDay: false, cal: 'work' }] }, errors: [],
  } }));
  await page.goto(server.url + '/day/' + today);
  await page.getByText('At this pace you finish around 18:20 — 50 min past your shutdown time · 3 tasks have no estimate', { exact: true }).waitFor();
  console.log('PASS Day uses the current time, calendar gaps, linked tasks and missing estimates');

  await page.goto(server.url + '/settings/day');
  const reserve = page.getByRole('combobox', { name: 'Keep a reserve for interruptions' });
  await reserve.waitFor();
  assert.deepEqual(await reserve.locator('option').allTextContents(), ['0%', '10%', '15%', '20%']);
  assert.equal(await reserve.inputValue(), '0');
  await reserve.selectOption('10');
  const [saved] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'PUT' &&
      new URL(response.url()).pathname === '/api/doc/settings'),
    saveSettings(page),
  ]);
  assert.ok(saved.ok(), `settings write returned ${saved.status()}`);
  assert.equal((await api.get('settings')).value.interruptionReserve, 10);
  await page.goto(server.url + '/day/' + today);
  await page.getByText(/At this pace you finish around 18:29 — 59 min past your shutdown time/).waitFor();
  console.log('PASS Reserve preference persists and adds slack to the forecast');

  await page.goto(server.url + '/shutdown/' + today);
  await page.locator('.tomorrow').getByText('Fits before 17:30', { exact: true }).waitFor();
  await api.put('day:' + tomorrow, plan([block('Tomorrow plan', 570, 600)], [task('Tomorrow task', 480)]));
  await api.put('settings', { ...(await api.get('settings')).value, lang: 'tr' });
  await page.reload();
  await page.locator('.tomorrow').getByText('Bu hızla 18:21 civarı bitirirsin — kapanış saatinin 51 dk ötesinde', { exact: true }).waitFor();
  console.log('PASS Shutdown preview uses tomorrow’s plan and estimates in both languages');
} finally {
  await browser?.close();
  server.stop();
}
