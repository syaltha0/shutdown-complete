import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const firefox = process.argv.includes('--firefox');
const server = await startServer(), browser = firefox ? await (await import('playwright-core')).firefox.launch({ executablePath: process.env.FIREFOX_PATH }) : await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  for (const fallback of firefox ? [true] : [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: fallback ? 390 : 1440, height: 900 } });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    if (fallback && !firefox) await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args) => args[1] !== 'base-select' && supports(...args);
    });
    await page.goto(server.url + '/personalize#s-hours');
    const input = page.locator('#s-start');
    const before = Number(await input.inputValue());
    await input.click();
    if (fallback) {
      const list = page.locator('.select-picker');
      await list.waitFor();
      const box = await list.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 900);
      await page.keyboard.press('Escape');
      await list.waitFor({ state: 'detached' });
      assert.equal(Number(await input.inputValue()), before);
      await input.click();
      await list.locator('[role=option]').nth(5).click();
      assert.equal(await input.inputValue(), '5');
      await input.click();
    } else {
      assert.equal(await input.evaluate(el => el.matches(':open') && getComputedStyle(el).appearance === 'base-select'), true);
    }
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(Number(await input.inputValue()), fallback ? 6 : before + 1);
    await ctx.close();
  }
  console.log('PASS styled select and fallback picker selection, dismissal and viewport fit');
} finally { await browser.close(); await server.stop(); }
