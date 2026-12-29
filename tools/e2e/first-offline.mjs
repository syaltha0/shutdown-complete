// A browser that lost its connection before it had seen a document: what is written there meanwhile joins what the
// server turns out to have, instead of waiting behind a notice as a clash.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  await api.put('inbox', { items: [{ id: 'z', text: 'Written before', done: false }], lists: [{ id: 'w', name: 'Work' }] });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(server.url + '/personalize'); // the lists are not on this page
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
  await context.setOffline(true);
  await page.goto(server.url + '/tasks/all');
  const add = page.getByPlaceholder(/^Add a task/).first();
  await add.fill('Written offline'); await add.press('Enter');
  await page.getByText('Written offline', { exact: true }).first().waitFor();
  await context.setOffline(false);
  let inbox;
  for (let i = 0; i < 80 && (inbox = (await api.get('inbox')).value).items.length < 2; i++) await page.waitForTimeout(100);
  assert.deepEqual([inbox.items.map((t) => t.text).sort(), inbox.lists.map((l) => l.name)], [['Written before', 'Written offline'], ['Work']]);
  await page.getByText('Written before', { exact: true }).first().waitFor();
  assert.equal(await page.getByText('Your changes were kept').count(), 0, 'nothing to decide');
  console.log('PASS first offline');
} finally { await browser.close(); server.stop(); }
