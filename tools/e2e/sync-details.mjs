import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
let browser;
const pass = label => console.log('PASS ' + label);
const day = '2026-12-11';
const dayKey = 'day:' + day;
const putEndpoint = /\/api\/doc\/(?:day%3A2026-12-11|inbox)$/i;

try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const other = await demoAccount(client(server.url), { lang: 'en', email: 'other@sync-details.test' });
  const { body: { user: otherUser } } = await other.call('/api/auth/state');
  browser = await launch();
  const context = await browser.newContext({ locale: 'en-GB', reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.slice('sc_session='.length), url: server.url }]);
  await context.addInitScript(otherId => {
    localStorage.setItem(`sc-outbox:${otherId}:write:fixture:1`, JSON.stringify({
      key: 'settings', value: { lang: 'tr' }, version: 0,
    }));
    localStorage.setItem(`sc-drafts:${otherId}:boards`, JSON.stringify([
      { key: 'boards', at: Date.now(), value: {}, serverVersion: 1 },
    ]));
  }, otherUser.id);
  const page = await context.newPage();
  const detailsButton = page.locator('.sync-details-trigger');
  const dialog = page.getByRole('dialog', { name: 'Sync details' });
  const rows = dialog.getByRole('listitem');
  const dayRow = rows.filter({ hasText: /^Day · / });
  const taskRow = rows.filter({ hasText: /^Tasks/ });
  const note = page.locator('.notes-area');
  await page.goto(server.url + '/day/' + day);
  await note.waitFor();

  // Hold an ordinary PUT open so silence is checked while a write is actually pending.
  let releaseSave;
  const holdSave = new Promise(resolve => { releaseSave = resolve; });
  const holdDayPut = async route => {
    if (route.request().method() === 'PUT') await holdSave;
    await route.continue();
  };
  await page.route(putEndpoint, holdDayPut);
  const routineRequest = page.waitForRequest(req => req.method() === 'PUT' && putEndpoint.test(req.url()));
  const routineResponse = page.waitForResponse(res => res.request().method() === 'PUT' && putEndpoint.test(res.url()));
  await note.fill('Routine save');
  await routineRequest;
  assert.equal(await detailsButton.count(), 0, 'routine PUT exposes a Details control');
  releaseSave();
  assert.equal((await routineResponse).status(), 200);
  await page.unroute(putEndpoint, holdDayPut);
  pass('routine online saves stay silent');

  // Load Tasks before taking the connection down so its screen chunk is available.
  const tasksLink = page.locator('.rail a[href="/tasks"]');
  const taskInput = page.locator('#tk-new');
  await tasksLink.click();
  await taskInput.waitFor();
  await page.goBack();
  await note.waitFor();

  await context.setOffline(true);
  await note.fill('Offline day note');
  await tasksLink.click();
  await taskInput.fill('Offline task');
  await taskInput.press('Enter');
  await page.locator('.offline-queue .sync-details-trigger').click();
  await dayRow.getByText('Waiting to sync').waitFor();
  await taskRow.getByText('Waiting to sync').waitFor();
  assert.match(await dayRow.textContent(), /Fri.*(?:Dec.*11|11.*Dec).*2026/);
  assert.equal(await rows.count(), 2, 'other-account pending writes and drafts should be hidden');
  pass('the offline notice distinguishes the two documents and hides other accounts');

  // Reconnecting starts an automatic retry. Reject those attempts to exercise the manual retry.
  const rejectPut = route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 422, json: { error: 'Temporarily rejected' } })
    : route.continue();
  await page.route(putEndpoint, rejectPut);
  await context.setOffline(false);
  await dayRow.getByText('Save failed · Temporarily rejected').waitFor();
  await taskRow.getByText('Save failed · Temporarily rejected').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.notice.error .sync-details-trigger').click();
  await taskRow.getByText('Save failed · Temporarily rejected').waitFor();
  pass('the failed-save notice opens details with a reason for each failed write');

  await page.unroute(putEndpoint, rejectPut);
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await dialog.getByText('No changes waiting to sync.').waitFor();
  assert.equal(await rows.count(), 0);
  assert.equal((await api.get(dayKey)).value.notes, 'Offline day note');
  assert((await api.get('inbox')).value.items.some(item => item.text === 'Offline task'));
  pass('manual retry stores both values on the server and clears both entries');

  await page.keyboard.press('Escape');
  await page.goBack();
  await note.waitFor();
  await context.setOffline(true);
  await note.fill('Keep as a conflict draft');
  await page.locator('.offline-queue .sync-details-trigger').click();
  await dayRow.getByText('Waiting to sync').waitFor();
  await api.put(dayKey, { ...(await api.get(dayKey)).value, notes: 'Newer server note' });
  await context.setOffline(false);
  await dayRow.getByText('Conflict draft available').waitFor();
  assert.equal((await api.get(dayKey)).value.notes, 'Newer server note');
  assert.equal(await dialog.getByRole('button', { name: 'Retry' }).getAttribute('aria-disabled'), 'true');
  pass('a conflict is listed as a draft and keeps the newer server version');
  console.log('ALL PASS');
} finally {
  await browser?.close();
  server.stop();
}
