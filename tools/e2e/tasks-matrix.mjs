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
  ], filters: [{ id: 'finished', name: 'Finished tasks', status: 'completed' }] });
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

  await page.locator('.tk-views').getByRole('button', { name: /^Completed/ }).click();
  await page.waitForURL('**/tasks/completed');
  check('Completed collection shows completed rows in List and hides the layout toggle',
    await page.getByText('Already done', { exact: true }).isVisible() && await layout.count() === 0 && await matrix.count() === 0);
  await page.getByRole('button', { name: /^Finished tasks/ }).click();
  await page.waitForURL('**/tasks/finished');
  check('Saved Completed filter shows completed rows in List and hides the layout toggle',
    await page.getByText('Already done', { exact: true }).isVisible() && await layout.count() === 0 && await matrix.count() === 0);
  await page.reload();
  await page.getByText('Already done', { exact: true }).waitFor();
  check('Reloading a Completed filter still shows List with the toggle hidden', await layout.count() === 0);
  await page.locator('.tk-views').getByRole('button', { name: /^Next 7 days/ }).click();
  await page.waitForURL('**/tasks/week');
  await matrix.getByRole('region', { name: 'Schedule' }).locator('.empty').waitFor();
  check('Returning to an open collection restores the stored Matrix layout', await matrixButton.getAttribute('aria-pressed') === 'true' &&
    await matrix.getByText('Undated task', { exact: true }).count() === 0);
  await page.goto(`${srv.url}/tasks/all`);
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  await search.fill('Quick task today');
  const quick = matrix.getByRole('region', { name: 'Quick wins' });
  await quick.getByRole('button', { name: /^Quick task today/ }).click();
  await page.locator('.tk-detail').waitFor();
  check('Matrix search and task details use the existing interactions', await matrix.locator('.tk-row').count() === 1);
  await page.locator('.tk-detail').getByRole('button', { name: 'Close', exact: true }).click();

  const noMatch = page.getByRole('status').filter({ hasText: 'No task matches the search.' });
  await search.fill('No matching task here');
  check('Matrix search shows one no-match status in place of all quadrants',
    await noMatch.count() === 1 && await noMatch.isVisible() && await sections.count() === 0);
  const clear = page.getByRole('button', { name: 'Clear search' });
  await clear.press('Enter');
  await sections.last().waitFor();
  check('Clearing Matrix search restores its rows and search focus',
    await search.inputValue() === '' && await search.evaluate((el) => el === document.activeElement) &&
    await matrix.getByText('Quick task today', { exact: true }).isVisible());

  await page.setViewportSize({ width: 390, height: 844 });
  check('390px Matrix uses one column with no horizontal scroll', await matrix.evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(' ').length === 1 && document.scrollingElement.scrollWidth <= 390));
  const help = page.getByRole('button', { name: 'Matrix help' });
  await help.press('Enter');
  const rules = page.getByRole('dialog', { name: 'Matrix help' });
  await rules.waitFor();
  check('Matrix help opens by keyboard and explains both rules on a phone',
    await rules.getByText(/important if it has high priority/i).isVisible() &&
    await rules.getByText(/due within 2 days or overdue/i).isVisible() &&
    await rules.evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
  await page.keyboard.press('Escape');
  await rules.waitFor({ state: 'hidden' });
  check('Closing Matrix help returns focus to its trigger', await help.evaluate((el) => el === document.activeElement));

  const overdue = quick.getByRole('checkbox', { name: /Overdue quick task/ });
  const dueToday = quick.getByRole('checkbox', { name: /Quick task today/ });
  const undo = page.locator('.undo-note').getByRole('button', { name: 'Undo' });
  await overdue.press('Space');
  await overdue.waitFor({ state: 'detached' });
  check('Completing a Matrix task by keyboard focuses the next checkbox',
    await dueToday.evaluate((el) => el === document.activeElement) && await quick.locator('header .num').textContent() === '1');
  await undo.click();
  await overdue.waitFor();
  await dueToday.press('Space');
  await dueToday.waitFor({ state: 'detached' });
  check('Completing the last Matrix row focuses the previous checkbox',
    await overdue.evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Space');
  await quick.locator('.empty').waitFor();
  check('Completing the only Matrix row focuses the quadrant heading',
    await quick.getByRole('heading').evaluate((el) => el === document.activeElement && el.tabIndex === -1) &&
    await quick.locator('header .num').textContent() === '0');
  await undo.click();
  await overdue.waitFor();
  check('Undo restores a completed Matrix task', await overdue.isVisible());

  await search.fill('Overdue quick task');
  await overdue.press('Space');
  await clear.waitFor();
  check('Completing the sole search result focuses Clear search',
    await clear.evaluate((el) => el === document.activeElement));
  await clear.click();
  await listButton.click();
  await matrix.waitFor({ state: 'detached' });
  await page.reload();
  await listButton.waitFor();
  check('Switching back to List also survives reload', await listButton.getAttribute('aria-pressed') === 'true');

  const trApi = await demoAccount(client(srv.url), { lang: 'tr' });
  await trApi.put('inbox', { items: [{ id: 'first', text: 'İlk görev', done: false, created: '2026-01-01T09:00:00.000Z' }] }); // the list's tools come with the first task
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  await phone.addCookies([{ name: 'sc_session', value: trApi.cookie.split('=')[1], url: srv.url }]);
  const trPage = await phone.newPage();
  await trPage.goto(`${srv.url}/tasks`);
  await trPage.getByRole('group', { name: 'Görev görünümü' }).getByRole('button', { name: 'Matris', exact: true }).tap();
  await trPage.getByRole('button', { name: 'Matris yardımı' }).tap();
  const trRules = trPage.getByRole('dialog', { name: 'Matris yardımı' });
  await trRules.waitFor();
  check('Matrix help opens by touch and explains both rules in Turkish',
    await trRules.getByText('Önceliği yüksek olan görevler önemlidir.').isVisible() &&
    await trRules.getByText(/Bitiş tarihi geçmiş veya iki gün içinde/).isVisible());
} finally {
  try { await browser?.close(); } finally { await srv.stop(); }
}
