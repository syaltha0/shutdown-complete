import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const date = '2026-12-23';
const s = await startServer();
let browser;
try {
  const api = await demoAccount(client(s.url), { lang: 'en', today: new Date(`${date}T12:00:00`), history: 0 });
  browser = await launch();
  const context = async (options = {}) => {
    const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1400, height: 950 }, ...options });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    return c;
  };
  const settings = p => p.locator('#group-general');

  const stale = await context({ serviceWorkers: 'block' });
  const p = await stale.newPage();
  let update = false;
  let reloaded = false;
  await p.route('**/settings', async route => {
    if (!update) return route.continue();
    const response = await route.fetch();
    const body = (await response.text()).replace(/(src="\/assets\/index-[^"]+\.js)"/, '$1?release=2"');
    if (route.request().isNavigationRequest()) reloaded = true;
    return route.fulfill({ response, body });
  });
  await p.route(/\/assets\/Settings-[^/]+\.js$/, route => update && !reloaded ? route.fulfill({ status: 404 }) : route.continue());
  await p.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await p.goto(`${s.url}/day/${date}`);
  await p.locator('.notes-area').waitFor();
  await p.locator('.notes-area').fill('Edit made before the upgrade');
  update = true;
  await p.locator('a[href="/settings"]').first().click();
  await settings(p).waitFor({ state: 'attached', timeout: 6000 }).catch(async error => {
    const body = (await p.locator('body').innerText()).slice(-600);
    throw new Error(`Update recovery failed at ${new URL(p.url()).pathname} (reloaded: ${reloaded}): ${body}`, { cause: error });
  });
  assert.ok(reloaded, 'a missing chunk reloaded the same route on the new release');
  await p.goto(`${s.url}/day/${date}`);
  await p.waitForFunction(() => document.querySelector('.notes-area')?.value === 'Edit made before the upgrade');
  await stale.close();
  console.log('PASS a stale tab loads the new app on the same route and retains the unsaved edit');

  const offline = await context();
  const warm = await offline.newPage();
  await warm.addInitScript(() => { window.requestIdleCallback = () => 0; });
  await warm.goto(`${s.url}/mark.svg`);
  await warm.evaluate(async () => {
    await Promise.all(['sc-v3-assets', 'sc-build-previous-shell', 'sc-v3-push', 'unrelated-cache'].map(name => caches.open(name)));
  });
  await warm.goto(`${s.url}/day/${date}`);
  await warm.locator('.notes-area').waitFor();
  await warm.waitForFunction(() => !!navigator.serviceWorker.controller);
  const names = await warm.evaluate(() => caches.keys());
  assert.ok(!names.includes('sc-v3-assets') && !names.includes('sc-build-previous-shell'));
  assert.ok(names.includes('sc-v3-push') && names.includes('unrelated-cache'));
  console.log('PASS worker activation removes obsolete build caches and preserves push words');
  await warm.waitForFunction(async () => !!await caches.match('/api/doc/settings'));
  await offline.setOffline(true);
  await warm.goto(`${s.url}/settings`);
  await settings(warm).waitFor({ timeout: 6000 });
  console.log('PASS a lazy deep link opens offline before idle prefetch has run');

  await offline.setOffline(false);
  const worker = offline.serviceWorkers()[0];
  await worker.evaluate(url => new Promise((resolve, reject) => {
    const event = Object.assign(new Event('notificationclick'), {
      notification: { close() {}, data: { url } },
      waitUntil: promise => promise.then(resolve, reject),
    });
    self.dispatchEvent(event);
  }), `/day/${date}`);
  await warm.waitForURL(`**/day/${date}`);
  await warm.locator('.notes-area').waitFor();
  console.log('PASS a notification click navigates the existing tab to its day');
} finally {
  await browser?.close();
  s.stop();
}
