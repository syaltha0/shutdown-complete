// Overview cards' own options: ranges and sources apply, defaults reproduce the stock cards, the editor changes them.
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
  const entry = (id, size, options = {}) => ({ id, size, hidden: false, options });
  const layout = (o = {}) => ({ version: 1, cards: [
    entry('ahead', 'wide', o.ahead), entry('recent', 'wide', o.recent), entry('weeks', 'wide', o.weeks), entry('streak', 'medium', o.streak),
  ] });
  const counts = () => page.evaluate(() => ({
    ahead: document.querySelectorAll('.b-ahead .b-calendar > a').length,
    aheadTitle: document.querySelector('.b-ahead .b-head h2, .b-ahead h2')?.textContent?.trim(),
    recent: document.querySelectorAll('.b-recent .b-bars > a').length,
    weeks: document.querySelectorAll('.b-heatmap > a').length,
    streak: document.querySelectorAll('.b-streak-days > a').length,
  }));
  const open = async () => { await page.goto(server.url); await page.locator('.home-personal [data-home-card="ahead"] .b-calendar').waitFor(); };

  // options absent: every card shows its stock range
  await api.put('settings', { ...settings, home: layout() });
  await open();
  let c = await counts();
  check('defaults reproduce the stock ranges', c.ahead === 14 && c.recent === 7 && c.weeks === 84 && c.streak === 14 && c.aheadTitle === 'Next 14 days');

  // saved options apply
  await api.put('settings', { ...settings, home: layout({ ahead: { days: 28 }, recent: { days: 14 }, weeks: { weeks: 4 }, streak: { days: 28 } }) });
  await open();
  c = await counts();
  check('saved ranges apply to all four cards', c.ahead === 28 && c.recent === 14 && c.weeks === 28 && c.streak === 28);
  check('the title follows the range', c.aheadTitle === 'Next 28 days' && (await page.locator('.b-recent h2').innerText()).trim() === 'Last 14 days');
  check('no horizontal overflow with the longer ranges', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // invalid values fall back to the stock card
  await api.put('settings', { ...settings, home: layout({ ahead: { days: 99, hide: 'bills' }, weeks: { weeks: 'x' } }) });
  await open();
  c = await counts();
  check('invalid options fall back to defaults', c.ahead === 14 && c.weeks === 84);

  // the editor changes a range and a source, Done saves it, a reload keeps it
  await api.put('settings', { ...settings, features: { ...settings.features, countdown: true }, home: layout() });
  await open();
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Next 14 days', exact: true }).click();
  const menu = page.locator('.home-card-pop');
  await menu.getByRole('button', { name: '7', exact: true }).click();
  await menu.getByRole('checkbox', { name: 'Countdowns' }).uncheck();
  check('the menu previews the new range at once', (await counts()).ahead === 7);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForFunction(async () => true);
  await page.waitForTimeout(800);
  const saved = (await api.get('settings')).value.home.cards.find((x) => x.id === 'ahead').options;
  check('Done saves the card options', saved.days === 7 && Array.isArray(saved.hide) && saved.hide.includes('countdown'));
  await open();
  check('a reload keeps them', (await counts()).ahead === 7);

  // phone: the longer ranges still fit
  await api.put('settings', { ...settings, home: layout({ ahead: { days: 28 }, recent: { days: 14 }, weeks: { weeks: 12 }, streak: { days: 28 } }) });
  await page.setViewportSize({ width: 360, height: 800 });
  await open();
  check('360px has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log(`home-card-options: ${passed} checks passed`);
} finally {
  await browser.close();
  server.stop();
}
