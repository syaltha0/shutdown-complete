import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer();
let browser;
try {
  const api = await demoAccount(client(s.url), { lang: 'en' });
  const date = new Intl.DateTimeFormat('sv-SE').format(new Date());
  const title = 'A repeating task';
  const task = { id: 'repeat', text: title, done: false, due: date, start: date, priority: 1, repeat: { every: 1, unit: 'day' } };
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [task, { id: 'active', text: 'Active task', done: false, due: date }] });
  browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  const page = await context.newPage();
  const row = page.locator('.tk-row[data-id="repeat"]');
  const mark = row.getByText('Cancelled', { exact: true });
  const toggle = page.getByLabel('Cancelled', { exact: true });
  const saved = async () => (await api.get('inbox')).value.items.find((t) => t.id === task.id);
  const saveToggle = (checked) => Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/inbox') && r.ok()),
    toggle.setChecked(checked),
  ]);
  const openEditor = async () => {
    await row.locator('.tk-open').click();
    await page.locator('.tk-advanced summary').click();
    await toggle.waitFor();
  };

  await page.goto(`${s.url}/tasks/inbox`);
  await openEditor();
  await saveToggle(true);
  await mark.waitFor();
  assert.equal(await row.locator('.tk-title').evaluate((el) => getComputedStyle(el).textDecorationLine), 'line-through');
  assert.ok(await row.getByRole('checkbox').isDisabled());
  const cancelled = await saved();
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.done, false);
  assert.equal(cancelled.due, date);
  assert.equal(cancelled.doneCount, undefined);
  console.log('PASS cancellation is visible and preserves the repeating occurrence');

  await page.reload();
  await mark.waitFor();
  for (const [view, label] of [['today', 'Today'], ['week', 'Next 7 days'], ['important', 'Important'], ['current', 'In progress'], ['completed', 'Completed']]) {
    await page.locator('.tk-views').first().getByRole('button', { name: new RegExp('^' + label + '(?: |$)') }).click();
    await page.waitForURL(`**/tasks/${view}`);
    assert.equal(await row.count(), 0, `cancelled task in ${view}`);
  }
  await page.goto(`${s.url}/day/${date}`);
  const suggestions = page.locator('.from-lists');
  await suggestions.getByText('Active task', { exact: true }).waitFor();
  assert.equal(await suggestions.getByText(title, { exact: true }).count(), 0);
  console.log('PASS cancellation survives reload and stays out of active collections, completion and day suggestions');

  await page.goto(`${s.url}/tasks/inbox`);
  await openEditor();
  assert.ok(await toggle.isChecked());
  await saveToggle(false);
  await mark.waitFor({ state: 'hidden' });
  assert.equal((await saved()).cancelled, undefined);
  await page.locator('.tk-views').first().getByRole('button', { name: /^Today(?: |$)/ }).click();
  await row.waitFor();
  assert.ok(await row.getByRole('checkbox').isEnabled());
  console.log('PASS un-cancelling restores the task to Today');
} finally {
  await browser?.close();
  s.stop();
}
