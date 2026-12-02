import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer(), browser = await launch({ args: ['--mute-audio', '--force-color-profile=srgb'] });
const dir = 'reports/shots/settings-scroll';
mkdirSync(dir, { recursive: true });
try {
  const api = await demoAccount(client(srv.url), { lang: 'tr' });
  for (const [width, height] of [[1920,1080],[1440,900],[1366,768],[390,844]]) {
    const desktop = width > 860;
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    const p = await ctx.newPage();
    await p.goto(srv.url + '/settings');
    await p.locator('#group-data').waitFor();
    const content = p.locator('.settings-layout > .settings');
    assert.equal(await p.locator('.settings > .settings-group').count() || await p.locator('[id^="group-"]').count(), 5);
    const fixedPositions = () => p.locator('.settings-frame > .title-row, .settings-tabs, .settings-index').evaluateAll(elements =>
      elements.map(el => el.getBoundingClientRect().top));
    const initialPositions = await fixedPositions();
    if (desktop) {
      assert(await content.evaluate(el => Math.abs(el.getBoundingClientRect().bottom - (innerHeight - 32)) <= 1));
      await content.focus();
      for (const key of ['PageDown', 'Space']) {
        const previous = await content.evaluate(el => el.scrollTop);
        await p.keyboard.press(key);
        await p.waitForFunction(top => {
          const el = document.querySelector('.settings-layout > .settings');
          return el.scrollTop > top + el.clientHeight / 2;
        }, previous);
      }
      await content.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await p.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.getAttribute('href') === '/settings/data');
      assert.deepEqual(await fixedPositions(), initialPositions);
    }
    const entries = await p.evaluate(() => history.length);
    await p.locator('#group-day').evaluate(e => e.scrollIntoView());
    await p.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.getAttribute('href') === '/settings/day');
    await p.locator('.settings-index a[href="/settings/calendars"]').click();
    await p.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.getAttribute('href') === '/settings/calendars');
    assert.equal(await p.evaluate(() => history.length), entries);
    await p.goto(srv.url + '/settings/day');
    const dayAligned = desktop => {
      const heading = document.getElementById('group-day');
      if (!heading) return false;
      const top = heading.getBoundingClientRect().top;
      return desktop
        ? Math.abs(top - heading.parentElement.getBoundingClientRect().top - parseFloat(getComputedStyle(heading).scrollMarginTop)) <= 1
        : Math.abs(top) < 160 && scrollY > 0;
    };
    await p.waitForFunction(dayAligned, desktop);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (desktop) {
      assert(await p.evaluate(() => scrollY === 0 && document.documentElement.scrollHeight <= innerHeight + 1));
      assert.deepEqual(await fixedPositions(), initialPositions);
      for (const theme of ['light', 'dark']) {
        await p.evaluate(theme => {
          sessionStorage.removeItem('sc-settings-preview');
          localStorage.setItem('sc-theme', theme);
        }, theme);
        await p.goto(srv.url + '/settings/day');
        await p.waitForFunction(dayAligned, desktop);
        assert.equal(await p.locator('html').getAttribute('data-theme'), theme);
        await p.screenshot({ path: `${dir}/${width}-${height}-${theme}.png` });
      }
    }
    await ctx.close();
  }
  console.log('Settings scroll: viewport fit, fixed header and index, keyboard scrolling, scrollspy, anchors and history passed.');
} finally { await browser.close(); srv.stop(); }

