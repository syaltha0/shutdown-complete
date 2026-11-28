import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer(), browser = await launch();
const dir = `${process.env.LOCALAPPDATA}/Temp/settings-review/scroll`;
mkdirSync(dir, { recursive: true });
try {
  const api = await demoAccount(client(srv.url), { lang: 'tr' });
  for (const [width, height] of [[1920,1080],[390,844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: 'light', reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    const p = await ctx.newPage();
    await p.goto(srv.url + '/settings');
    await p.locator('#group-data').waitFor();
    assert.equal(await p.locator('.settings > .settings-group').count() || await p.locator('[id^="group-"]').count(), 5);
    await p.screenshot({ path: `${dir}/${width}-top.png` });
    const entries = await p.evaluate(() => history.length);
    await p.locator('#group-day').evaluate(e => e.scrollIntoView());
    await p.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.getAttribute('href') === '/settings/day');
    await p.screenshot({ path: `${dir}/${width}-day.png` });
    await p.locator('.settings-index a[href="/settings/calendars"]').click();
    await p.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.getAttribute('href') === '/settings/calendars');
    assert.equal(await p.evaluate(() => history.length), entries);
    await p.screenshot({ path: `${dir}/${width}-calendars.png` });
    await p.goto(srv.url + '/settings/day');
    await p.waitForFunction(() => Math.abs((document.getElementById('group-day')?.getBoundingClientRect().top ?? 99999)) < 160);
    await ctx.close();
  }
  console.log('Settings scroll: five groups, scrollspy, calendar anchor, history and Day deep link passed at both widths.');
} finally { await browser.close(); srv.stop(); }

