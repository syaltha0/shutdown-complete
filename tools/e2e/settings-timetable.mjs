import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const srv = await startServer();
let browser;
try {
  const api = await demoAccount(client(srv.url), { lang: 'en', history: 0 });
  const original = (await api.get('settings')).value.schedule;
  browser = await launch();
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(srv.url + '/settings/day');
  const importer = page.getByRole('button', { name: 'Import a timetable', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Import a timetable', exact: true });
  await importer.click();
  await dialog.getByRole('button', { name: 'Calendar file', exact: true }).click();
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'broken.ics', mimeType: 'text/calendar', buffer: Buffer.from('invalid calendar'),
  });
  await dialog.getByRole('alert').getByText('That is not a calendar file.', { exact: true }).waitFor();
  console.log('PASS invalid timetable file shows an error');

  await dialog.getByRole('button', { name: 'Paste a table', exact: true }).click();
  await dialog.getByRole('alert').waitFor({ state: 'hidden', timeout: 3000 });
  console.log('PASS switching to pasted text clears the calendar-file error');
  const text = dialog.getByRole('textbox');
  await text.fill('No times here');
  await dialog.getByRole('alert').getByText('No classes were found in it.', { exact: true }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Add', exact: true }).isEnabled(), false);
  console.log('PASS unparseable timetable cannot be submitted');

  const timetable = 'Mon Tue Wed Thu Fri Sat Sun 16:00-17:00 Selected lesson\nMon Tue Wed Thu Fri Sat Sun 17:00-18:00 Unselected lesson';
  await text.fill(timetable);
  await dialog.getByRole('button', { name: 'Calendar file', exact: true }).click();
  await dialog.getByRole('button', { name: 'Paste a table', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add 2 to the weekly schedule', exact: true }).waitFor();
  console.log('PASS returning to pasted text restores its timetable preview');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await importer.waitFor();
  assert.deepEqual((await api.get('settings')).value.schedule, original);
  console.log('PASS cancelling timetable import leaves schedule unchanged');

  await importer.click();
  await dialog.getByRole('button', { name: 'Paste a table', exact: true }).click();
  await text.fill(timetable);
  await dialog.getByRole('checkbox', { name: /^Unselected lesson/ }).uncheck();
  await dialog.getByRole('combobox', { name: 'Blocks of the kind' }).selectOption('personal');
  await dialog.getByRole('button', { name: 'Add 1 to the weekly schedule', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await saveSettings(page);
  await page.reload();
  await importer.waitFor();
  const schedule = (await api.get('settings')).value.schedule;
  assert.equal(schedule.find(row => row.label === 'Selected lesson')?.kind, 'personal');
  assert.ok(!schedule.some(row => row.label === 'Unselected lesson'));
  console.log('PASS timetable preview selection and block kind survive reload');

  const future = new Date();
  future.setDate(future.getDate() + 7);
  await page.goto(srv.url + '/day/' + iso(future));
  await page.locator('.block.k-personal').getByText('Selected lesson', { exact: true }).first().waitFor();
  await page.getByText('Unselected lesson', { exact: true }).first().waitFor({ state: 'detached' });
  console.log('PASS only the selected lesson appears on Day with the chosen kind');
} finally {
  await browser?.close();
  srv.stop();
  await srv.exited;
}
