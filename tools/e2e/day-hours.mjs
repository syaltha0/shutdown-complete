import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
try {
  for (const phone of [false, true]) {
    const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
    await api.put('settings', { ...(await api.get('settings')).value, wholeDay: phone, startHour: 9, endHour: 17, schedule: [], timeFormat: '24h' });
    const ctx = await browser.newContext({ viewport: { width: phone ? 390 : 1440, height: 900 } });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const visit = async (date, whole) => {
      await page.goto(server.url + '/day/' + date);
      await page.locator('.hours .end').waitFor();
      assert.equal(await page.locator('.hours span').count(), whole ? 25 : 9);
    };
    const choose = async name => {
      await page.getByRole('button', { name: 'Day options', exact: true }).click();
      const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('2029-01-05'));
      await page.getByRole('button', { name, exact: true }).click();
      assert.ok((await saved).ok());
    };
    await visit('2029-01-05', phone);
    await choose(phone ? 'Use work hours for this day' : 'Show all 24 hours for this day');
    await visit('2029-01-06', phone);
    await visit('2029-01-05', !phone);
    await choose('Restore default hours');
    await visit('2029-01-05', phone);
    assert.equal((await api.get('settings')).value.wholeDay, phone);
    await ctx.close();
  }
  console.log('PASS date-specific hours persist, leave adjacent dates alone and reset to either default');
} finally { await browser.close(); await server.stop(); }
