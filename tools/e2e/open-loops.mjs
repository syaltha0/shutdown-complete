import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const day = '2026-12-08';
const tomorrow = '2026-12-09';
const friday = '2026-12-11';
const blankDay = tasks => ({
  columns: [{ from: null, closedAt: null, blocks: [] }],
  tasks, notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} },
});
const task = (id, text, fields = {}) => ({ id, text, done: false, ...fields });
const server = await startServer();
let browser;

try {
  browser = await launch();
  const api = await demoAccount(client(server.url));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Istanbul' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.install({ time: new Date(`${day}T09:00:00Z`) });

  const dated = { due: day, start: day, priority: 1, percent: 25 };
  const waiting = { waiting: true, waitingNote: 'Reply', review: tomorrow };
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, lists: [{ id: 'work', name: 'Work' }], items: [task('control', 'Active task', dated)] });
  await api.put(`day:${day}`, blankDay([
    task('tomorrow', 'Move tomorrow', { due: day, ...waiting }),
    task('week', 'Move to Friday', { waiting: true, review: '2026-12-07' }),
    task('list', 'Return to Work', { list: 'work', due: day, start: day, dueTime: '13:00', startTime: '12:00', remind: 5, deferCount: 3, ...waiting }),
    task('someday', 'Read someday', { ...dated, ...waiting, estimate: 1440 }),
    task('drop', 'Drop this task', waiting),
  ]));
  await api.put(`day:${tomorrow}`, blankDay([]));
  await api.put(`day:${friday}`, blankDay([]));

  await page.goto(`${server.url}/day/${day}`);
  await page.locator('.overload.over').waitFor();
  await page.goto(`${server.url}/shutdown/${day}`);
  const panel = page.locator('section[aria-labelledby="open-h"]');
  const row = title => panel.locator('.open-loop', { has: page.getByRole('group', { name: title, exact: true }) });
  const counter = panel.getByRole('status');
  const announced = text => panel.locator('[aria-live="polite"]').filter({ hasText: text }).waitFor();
  await counter.filter({ hasText: '5 remaining' }).waitFor();
  assert.match(await panel.locator('.open-loop').nth(0).innerText(), /Return to Work.*Postponed repeatedly/s);
  assert.match(await panel.locator('.open-loop').nth(1).innerText(), /Move to Friday.*Review overdue/s);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '390px overflow');

  await row('Return to Work').getByRole('button', { name: 'Tomorrow', exact: true }).click();
  const decision = page.locator('.task-deferral-dialog[open]');
  await decision.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await counter.innerText(), '5 remaining');

  async function apply(action, remaining) {
    const saved = page.waitForResponse(response => response.ok() && response.request().method() === 'PUT'
      && decodeURIComponent(new URL(response.url()).pathname) === `/api/doc/day:${day}`);
    await action();
    await saved;
    assert.equal(await counter.innerText(), `${remaining} remaining`);
  }

  await apply(() => row('Move tomorrow').getByRole('button', { name: 'Tomorrow', exact: true }).click(), 4);
  await announced(/Move tomorrow: .*9.*Waiting/);
  const laterRow = row('Move to Friday');
  await laterRow.getByRole('button', { name: 'Later this week' }).click();
  const picker = laterRow.getByRole('combobox', { name: 'Planning day' });
  const days = await picker.locator('option:not([disabled])').evaluateAll(options => options.map(option => option.value));
  assert(days.includes(friday) && days.every(date => date >= tomorrow && date <= '2026-12-13'));
  await apply(() => picker.selectOption(friday), 3);
  await announced(/Move to Friday: .*11.*Waiting/);

  let failed = false;
  await page.route('**/api/doc/day*', async route => {
    const request = route.request();
    if (!failed && request.method() === 'PUT' && decodeURIComponent(new URL(request.url()).pathname) === `/api/doc/day:${day}`) {
      failed = true;
      return route.fulfill({ status: 500, json: { error: 'test write failure' } });
    }
    return route.continue();
  });
  await row('Return to Work').getByRole('button', { name: 'Task list' }).click();
  const retry = panel.getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor();
  assert(failed);
  const destinationVersion = (await api.get('inbox')).version;
  assert((await api.get(`day:${day}`)).value.tasks.some(item => item.id === 'list'));
  await apply(() => retry.press('Enter'), 2);
  await announced('Return to Work: Work · Open');
  assert.equal((await api.get('inbox')).version, destinationVersion);
  await page.waitForFunction(() => document.activeElement?.closest('[data-loop-id]')?.getAttribute('data-loop-id') === 'someday');
  await apply(() => row('Read someday').getByRole('button', { name: 'Someday' }).click(), 1);
  await announced('Read someday: Someday · Waiting');
  await apply(() => row('Drop this task').getByRole('button', { name: 'Drop', exact: true }).click(), 0);
  await announced('Drop this task: Inbox · Cancelled');
  await panel.getByText('No open loops', { exact: true }).waitFor();
  await page.reload();
  await panel.getByText('No open loops', { exact: true }).waitFor();

  assert.deepEqual((await api.get(`day:${day}`)).value.tasks, []);
  const [nextTask] = (await api.get(`day:${tomorrow}`)).value.tasks;
  assert.deepEqual(nextTask, task('tomorrow', 'Move tomorrow', { due: day, since: day, deferCount: 1, ...waiting }));
  const [weekTask] = (await api.get(`day:${friday}`)).value.tasks;
  assert.equal(weekTask.id, 'week');
  assert.equal(weekTask.deferCount, 1);
  assert.equal(weekTask.review, '2026-12-07');
  const { items } = (await api.get('inbox')).value;
  const byId = id => items.find(item => item.id === id);
  for (const id of ['list', 'someday', 'drop']) assert.equal(items.filter(item => item.id === id).length, 1);
  assert.deepEqual(byId('list'), task('list', 'Return to Work', { list: 'work', deferCount: 3 }));
  assert.equal(byId('someday').someday, true);
  assert.equal(byId('someday').due, day);
  assert.equal(byId('someday').waitingNote, waiting.waitingNote);
  assert.equal(byId('someday').review, waiting.review);
  assert.deepEqual(byId('drop'), task('drop', 'Drop this task', { ...waiting, cancelled: true }));
  console.log('PASS all five destinations, priorities, deferral dialog and zero open loops');

  await page.goto(`${server.url}/day/${day}`);
  await page.locator('.from-lists').getByText('Active task', { exact: true }).waitFor();
  assert.equal(await page.locator('.overload').count(), 0);
  assert.equal(await page.getByText('Read someday', { exact: true }).count(), 0);
  for (const view of ['today', 'week', 'important', 'current']) {
    await page.goto(`${server.url}/tasks/${view}`);
    await page.locator('.tk-row[data-id="control"]').waitFor();
    assert.equal(await page.locator('.tk-row[data-id="someday"]').count(), 0, view);
  }
  await page.goto(`${server.url}/tasks/someday`);
  await page.locator('.tk-row[data-id="someday"]').waitFor();
  assert.deepEqual(await page.locator('.tk-row').evaluateAll(rows => rows.map(row => row.dataset.id)), ['someday']);
  console.log('PASS Someday view, active view exclusions and day workload');
} finally {
  await browser?.close();
  server.stop();
}
