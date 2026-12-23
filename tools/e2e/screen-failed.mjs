// A screen that crashes on a document it cannot read fails alone: the menu stays, other screens open, coming back tries again.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 10, 26, 10);
const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now });
  for (const width of [1280, 360]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage(); await page.clock.install({ time: now });
    let broken = true;
    await page.route('**/api/doc/quarter%3A2026-Q4', async (r) => {
      if (!broken || r.request().method() !== 'GET') return r.continue();
      const doc = await (await r.fetch()).json();
      return r.fulfill({ json: { ...doc, value: { ...doc.value, goals: 5 } } });
    });
    await page.goto(server.url + '/quarter/2026-Q4');
    const failed = page.locator('.screen-failed'); await failed.waitFor();
    check(await failed.getByRole('heading').innerText() === 'Bu ekran açılamadı', `${width}: the failure is said in place`);
    check(await page.locator(width > 800 ? '.rail' : '.tabbar').first().isVisible(), `${width}: the menu is still there`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: it fits`);
    await failed.getByRole('link', { name: 'Genel bakışa git' }).click(); await page.locator('.home').waitFor();
    check(await failed.count() === 0, `${width}: another screen opens`);
    broken = false;
    await page.goto(server.url + '/quarter/2026-Q4'); await page.locator('#q-notes').waitFor();
    check(await failed.count() === 0, `${width}: the screen opens again once its document can be read`);
    await context.close();
  }
} finally { await browser.close(); server.stop(); }
