// Overview cards' views and parts: each card's own choices change what it shows, sizes change how much, and the
// menu applies a view at once.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
let passed = 0;
const check = (name, ok) => { assert.ok(ok, name); passed++; console.log('PASS ' + name); };
try {
  const api = await demoAccount(client(server.url));
  const { value: settings } = await api.get('settings');
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  // noon on the page: near midnight the now marker sits on 00:00 and hides that tick, which the timeline checks read
  const noon = new Date(); noon.setHours(12, 0, 0, 0); await page.clock.setSystemTime(noon);
  const entry = (id, size, options = {}) => ({ id, size, hidden: false, options });
  const put = cards => api.put('settings', { ...settings, features: { ...settings.features, grades: true, bills: true }, home: { version: 1, cards } });
  const open = async () => { await page.goto(server.url); await page.locator('.home-personal .home-card').first().waitFor(); await page.waitForTimeout(300); };
  const count = selector => page.locator(selector).count();

  // stock: every part shows
  await put([entry('hello', 'wide'), entry('focus', 'medium'), entry('streak', 'medium'), entry('habits', 'medium'), entry('recent', 'wide'), entry('weeks', 'wide'), entry('timeline', 'wide')]);
  await open();
  check('stock parts show', await count('.b-hello-week') === 1 && await count('.b-streak-stats') === 1 && await count('.b-habit-week') > 0
    && await count('.b-recent .b-bars > a') === 7 && await count('.b-heatmap > a') === 84);
  const stockTicks = await page.locator('.b-timeline .b-ticks span').allInnerTexts();

  // chosen views and hidden parts
  await put([
    entry('hello', 'wide', { hide: ['week', 'summary'] }),
    entry('focus', 'medium', { look: 'number' }),
    entry('streak', 'small'),
    entry('habits', 'medium', { hide: ['week', 'run'] }),
    entry('recent', 'wide', { measure: 'tasks', look: 'list' }),
    entry('weeks', 'wide', { look: 'bars', weeks: 8 }),
    entry('timeline', 'wide', { range: 'day' }),
  ]);
  await open();
  check('hello leaves out this week and the summary', await count('.b-hello-week') === 0 && await count('.b-hello-summary') === 0);
  check('focus can show the number without its ring', await count('.b-focus .b-ring') === 0);
  check('a small streak shows a week of squares and no month figures', await count('.b-streak-days > a') === 7 && await count('.b-streak-stats') === 0);
  check('habits without the week and the runs', await page.locator('.b-habit-week').first().evaluate(el => getComputedStyle(el).display === 'none')
    && await page.locator('.b-habit-run').first().evaluate(el => getComputedStyle(el).display === 'none'));
  check('hidden habit history leaves no day cells or streak text', await count('.b-habit-week > span') === 0
    && (await page.locator('.b-habit-run').allTextContents()).every(text => text === ''));
  check('last days as a list of tasks', await count('.b-recent-list li') === 7 && await count('.b-recent .b-bars') === 0);
  check('weeks as one bar a week', await count('.b-weekbars > a') === 8 && await count('.b-heatmap') === 0);
  const dayTicks = await page.locator('.b-timeline .b-ticks span').allInnerTexts();
  check('the timeline can span the whole day', dayTicks[0] === '00:00' && dayTicks.join() !== stockTicks.join());
  check('no horizontal overflow with the views', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // the menu applies a view at once, and Done keeps it
  await put([entry('recent', 'wide'), entry('weeks', 'wide')]);
  await open();
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Last 7 days', exact: true }).click();
  const menu = page.locator('.home-card-pop:popover-open');
  await menu.getByRole('button', { name: 'List', exact: true }).click();
  check('the menu shows the list at once and stays open', await count('.b-recent-list li') === 7 && await menu.isVisible());
  await page.keyboard.press('Escape');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/doc/settings') && r.request().method() === 'PUT' && r.ok());
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await saved;
  const recent = (await api.get('settings')).value.home.cards.find(card => card.id === 'recent');
  check('Done saves the view', recent.options.look === 'list');
  console.log(`home-card-views: ${passed} checks passed`);
} finally {
  await browser.close();
  await server.stop();
}
