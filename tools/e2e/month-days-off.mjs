import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'tr', history: 0 });
const browser = await launch();
const output = process.env.EXCEPTION_SCREENSHOTS;
if (output) mkdirSync(output, { recursive: true });
try {
  for (const mobile of [false, true]) for (const theme of ['light', 'dark']) {
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, exceptions: [] });
    const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    await ctx.addInitScript(t => { localStorage.setItem('sc-theme', t); localStorage.setItem('sc-motion', 'reduce'); }, theme);
    const page = await ctx.newPage();
    await page.goto(srv.url + '/month/2026-11');
    const cell = d => page.locator(`.cal-day[href="/day/2026-11-${d}"]`);
    const select = async () => {
      await page.getByRole('button', { name: 'Günleri seç', exact: true }).click();
      await cell('28').click();
      if (mobile) await page.locator('.exception-pop .kb-pop-head button').click();
      await cell('30').click();
      await page.locator('#ex-label').fill('Holiday');
    };
    const shot = async name => {
      await page.waitForTimeout(350);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
      const pop = page.locator('.exception-pop');
      if (await pop.count()) {
        const box = await pop.boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= (mobile ? 390 : 1440) && box.y + box.height <= (mobile ? 844 : 900), 'popover stays in viewport');
      }
      if (output) await page.screenshot({ path: `${output}/${mobile ? 'mobile' : 'desktop'}-${theme}-${name}.png` });
    };
    await select();
    assert.equal(await page.locator('.day-off-selected').count(), 3);
    await shot('range');
    await page.getByRole('button', { name: 'İzinli olarak işaretle', exact: true }).click();
    await page.waitForTimeout(1000);
    for (const d of ['28', '29', '30']) assert.equal(await cell(d).locator('.day-off-mark').count(), 1);
    await shot('marked');
    await page.getByRole('button', { name: 'Günleri seç', exact: true }).click();
    await select();
    await page.getByRole('button', { name: 'İzinli olarak işaretle', exact: true }).click();
    await page.waitForTimeout(1000);
    assert.equal((await api.get('settings')).value.exceptions.length, 1, 'exact duplicate is not saved');
    await page.getByRole('button', { name: 'Bu ayki izin günleri: 1', exact: true }).click();
    await page.locator('.exception-pop .exception-edit').waitFor();
    await shot('list');
    await page.locator('.exception-pop .set-item .card-link').click();
    assert.equal(await page.locator('#ex-label').inputValue(), 'Holiday');
    await ctx.close();
    console.log(`PASS ${mobile ? 'mobile' : 'desktop'} ${theme}: range, single markers, duplicate prevention, list editing, viewport`);
  }
} finally { await browser.close(); srv.stop(); }
