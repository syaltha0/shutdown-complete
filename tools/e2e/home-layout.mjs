import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url));
  const { value: settings } = await api.get('settings');
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  const entry = (id, size, hidden = false) => ({ id, size, hidden, options: {} });
  const cards = [
    entry('streak', 'small'), entry('today', 'tall'), entry('future-card', 'wide'),
    entry('timeline', 'wide'), entry('hello', 'wide', true), entry('focus', 'invalid'),
    entry('focus', 'medium'), entry('recent', 'medium'),
  ];
  await api.put('settings', { ...settings, home: { version: 1, cards } });
  const expected = ['streak', 'today', 'timeline', 'focus', 'recent'];
  for (const width of [360, 390, 601, 860, 861, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(server.url);
    const grid = page.locator('.home-personal');
    const tiles = grid.locator(':scope > [data-home-card]');
    await grid.locator('.b-head').first().waitFor();
    assert.deepEqual(await tiles.evaluateAll(es => es.map(e => e.dataset.homeCard)), expected);
    assert.deepEqual(await tiles.evaluateAll(es => es.map(e => e.dataset.homeSize)), ['small', 'tall', 'wide', 'small', 'medium']);
    const { heights, columns, over, widthOver } = await grid.evaluate(el => ({
      heights: [...el.children].map(child => child.getBoundingClientRect().height),
      columns: getComputedStyle(el).gridTemplateColumns.split(' ').length,
      over: document.documentElement.scrollHeight > innerHeight,
      widthOver: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.equal(columns, width <= 600 ? 1 : width <= 860 ? 6 : 12);
    assert.equal(widthOver, false, `No horizontal overflow at ${width}`);
    // rows size to their cards (at least 96 px); a tall card spans two rows, so it is as high as two of them
    if (width > 600) assert.ok(heights.every(h => h >= 96) && heights[1] >= 2 * 96, `heights ${heights}`);
    else {
      assert.ok(heights[0] >= 144 && heights[1] >= 320 && heights[2] >= 180);
      assert.equal(over, true);
    }
  }
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const range = url => url.pathname === '/api/docs' || url.pathname.includes('/range');
  await page.route(range, async route => { await waiting; await route.continue(); });
  try {
    await page.goto(server.url);
    const loading = page.locator('.home-personal[aria-busy="true"]');
    await loading.waitFor();
    assert.deepEqual(await loading.locator('[data-home-card]').evaluateAll(es => es.map(e => e.dataset.homeCard)), expected);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await api.put('settings', { ...settings, home: { version: 1, cards: [] } });
  await page.reload();
  await page.locator('.home-personal:not([aria-busy])').waitFor({ state: 'attached' });
  assert.equal(await page.locator('[data-home-card]').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), false);
  await api.put('settings', { ...settings, home: { version: 2, other: [] } });
  await page.reload();
  await page.locator('.home-default > .b-hello .b-head').waitFor();
  console.log('PASS home-layout: responsive sizing, saved order, loading placement, empty and future versions');
} finally {
  await browser.close();
  server.stop();
}
