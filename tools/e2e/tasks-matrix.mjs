// Matrix layout, urgency boundaries, active task filtering and row actions.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const srv = await startServer();
let browser;
const due = (offset) => {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return iso(day);
};
const check = (name, ok) => { assert.ok(ok, name); console.log(`PASS ${name}`); };

try {
  const api = await demoAccount(client(srv.url), { lang: 'en' });
  await api.put('inbox', { items: [
    { id: 'today', text: 'Important today', done: false, priority: 1, due: due(0) },
    { id: 'soon', text: 'Priority two within two days', done: false, priority: 2, due: due(2) },
    { id: 'future', text: 'Important in ten days', done: false, priority: 1, due: due(10) },
    { id: 'quick', text: 'Quick task today', done: false, due: due(0) },
    { id: 'late', text: 'Overdue quick task', done: false, due: due(-1) },
    { id: 'later', text: 'Undated task', done: false },
    { id: 'three-days', text: 'Due in three days', done: false, due: due(3) },
    { id: 'done', text: 'Already done', done: true, due: due(0) },
    { id: 'cancelled', text: 'Cancelled task', done: false, cancelled: true, due: due(0) },
    { id: 'someday', text: 'Someday task', done: false, someday: true },
  ] });
  browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const page = await ctx.newPage();
  await page.goto(`${srv.url}/tasks`);
  const layout = page.getByRole('group', { name: 'Task layout' });
  const matrixButton = layout.getByRole('button', { name: 'Matrix', exact: true });
  const listButton = layout.getByRole('button', { name: 'List', exact: true });
  await listButton.waitFor();
  check('Tasks initially uses List', await listButton.getAttribute('aria-pressed') === 'true');
  await matrixButton.click();
  const matrix = page.locator('.tk-matrix');
  const sections = matrix.getByRole('region');
  await sections.last().waitFor();
  check('Matrix shows four sections in two columns', await sections.count() === 4 &&
    await matrix.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length) === 2);

  for (const [name, expected] of [
    ['Do now', ['Important today', 'Priority two within two days']],
    ['Schedule', ['Important in ten days']],
    ['Quick wins', ['Overdue quick task', 'Quick task today']],
    ['Later', ['Due in three days', 'Undated task']],
  ]) {
    const region = matrix.getByRole('region', { name, exact: true });
    const titles = await region.locator('.tk-title').allTextContents();
    check(`${name} has the expected tasks and count`, JSON.stringify(titles) === JSON.stringify(expected) &&
      await region.locator('header .num').textContent() === String(expected.length));
  }

  await page.reload();
  await sections.last().waitFor();
  check('Matrix survives reload', await matrixButton.getAttribute('aria-pressed') === 'true');
  await page.locator('.tk-views').getByRole('button', { name: /^Next 7 days/ }).click();
  await page.waitForURL('**/tasks/week');
  await matrix.getByRole('region', { name: 'Schedule' }).locator('.empty').waitFor();
  check('Changing collections keeps Matrix and applies the current filter', await matrixButton.getAttribute('aria-pressed') === 'true' &&
    await matrix.getByText('Undated task', { exact: true }).count() === 0);
  await page.goto(`${srv.url}/tasks/all`);
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  await search.fill('Quick task today');
  const quick = matrix.getByRole('region', { name: 'Quick wins' });
  await quick.getByRole('button', { name: /^Quick task today/ }).click();
  await page.locator('.tk-detail').waitFor();
  check('Matrix search and task details use the existing interactions', await matrix.locator('.tk-row').count() === 1);
  await quick.getByRole('checkbox').click();
  await quick.locator('.empty').waitFor();
  check('Completing a task removes it and updates the count', await quick.locator('header .num').textContent() === '0');
  await page.locator('.tk-detail').getByRole('button', { name: 'Close', exact: true }).click();
  await search.clear();

  await page.setViewportSize({ width: 390, height: 844 });
  check('390px Matrix uses one column with no horizontal scroll', await matrix.evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(' ').length === 1 && document.scrollingElement.scrollWidth <= 390));
  await listButton.click();
  await matrix.waitFor({ state: 'detached' });
  await page.reload();
  await listButton.waitFor();
  check('Switching back to List also survives reload', await listButton.getAttribute('aria-pressed') === 'true');
} finally {
  try { await browser?.close(); } finally { await srv.stop(); }
}
