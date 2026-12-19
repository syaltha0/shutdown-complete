import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const today = '2026-12-19';
const yesterday = '2026-12-18';
const tomorrow = '2026-12-20';
const block = (id, start, end, kind = 'deep') => ({ id, label: id, start, end, kind, note: '' });
const plan = (blocks, closed = false) => ({
  columns: [{ from: null, closedAt: null, blocks }], tasks: [], notes: '', metrics: {},
  shutdown: { done: closed, at: closed ? today + 'T15:00:00Z' : null, steps: {} },
});
const blocks = [block('Reading', 540, 630), block('Writing', 630, 750)];
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const settings = {
    ...(await api.get('settings')).value, timeFormat: '24h', dayStart: 0, schedule: [],
    startHour: 9, endHour: 18, wholeDay: false,
  };
  delete settings.suggestBreakAfter;
  await api.put('settings', settings);
  await api.put('day:' + today, plan(blocks));
  await api.put('day:' + yesterday, plan(blocks));
  await api.put('day:' + tomorrow, plan(blocks, true));

  browser = await launch();
  const context = await browser.newContext({ timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(today + 'T05:00:00Z'));
  const showDay = date => page.goto(server.url + '/day/' + date);
  const action = page.getByRole('button', { name: 'Add a 10-min break' });
  const note = page.locator('.day-break-note');
  const runLabel = page.getByText('3 h 30 m without a break, 09:00–12:30', { exact: true });
  const saved = key => page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/doc/' + encodeURIComponent(key));
  const storedBlocks = async () => (await api.get('day:' + today)).value.columns[0].blocks;
  const addBreak = async () => {
    const [response] = await Promise.all([saved('day:' + today), action.click()]);
    assert.ok(response.ok(), `day write returned ${response.status()}`);
  };

  await showDay(today);
  await runLabel.waitFor();
  console.log('PASS existing settings default to a 120-minute threshold');
  await addBreak();
  await note.waitFor({ state: 'hidden' });
  assert.deepEqual(await storedBlocks(), [blocks[0], { ...blocks[1], start: 640, end: 760 }]);
  console.log('PASS adding a break shifts only the trailing focus block and hides the note');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const [restored] = await Promise.all([saved('day:' + today), undo.click()]);
  assert.ok(restored.ok());
  await runLabel.waitFor();
  assert.deepEqual(await storedBlocks(), blocks);
  console.log('PASS Undo restores the original plan and its suggestion');

  for (const date of [yesterday, tomorrow]) {
    await showDay(date);
    await page.locator('.block', { hasText: 'Reading' }).waitFor();
    assert.equal(await note.count(), 0);
  }
  console.log('PASS past and shutdown-closed days hide the suggestion');

  const appointment = block('Appointment', 750, 800, 'meeting');
  await api.put('day:' + today, plan([...blocks, appointment]));
  await showDay(today);
  await runLabel.waitFor();
  await addBreak();
  assert.deepEqual(await storedBlocks(), [{ ...blocks[0], end: 620 }, blocks[1], appointment]);
  await note.waitFor({ state: 'hidden' });
  console.log('PASS a following appointment forces trimming and stays in place');

  const crowded = [block('Reading', 540, 602), block('Writing', 600, 661), block('Review', 663, 735)];
  await api.put('day:' + today, plan(crowded));
  await showDay(today);
  await page.getByText('3 h 15 m without a break, 09:00–12:15', { exact: true }).waitFor();
  await addBreak();
  assert.deepEqual(await storedBlocks(), [crowded[0], crowded[1], { ...crowded[2], start: 673, end: 745 }]);
  console.log('PASS overlapping blocks and sub-five-minute gaps join one run and use the nearest boundary');

  await page.goto(server.url + '/settings/day');
  const control = page.getByRole('group', { name: 'Suggest a break after' });
  await control.waitFor();
  assert.deepEqual(await control.getByRole('button').allTextContents(), ['Off', '90 min', '120 min', '150 min']);
  assert.equal(await control.getByRole('button', { name: '120 min' }).getAttribute('aria-pressed'), 'true');
  await control.getByRole('button', { name: 'Off' }).click();
  const [disabled] = await Promise.all([saved('settings'), saveSettings(page)]);
  assert.ok(disabled.ok());
  assert.equal((await api.get('settings')).value.suggestBreakAfter, 0);
  await api.put('day:' + today, plan(blocks));
  await showDay(today);
  await page.locator('.block', { hasText: 'Reading' }).waitFor();
  assert.equal(await note.count(), 0);
  console.log('PASS setting Off persists and suppresses a suggestion on an otherwise eligible day');
} finally {
  await browser?.close();
  await server.stop();
}
