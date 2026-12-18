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

  // habits: only the chosen ones; Today: parts can be left out (tasks stay)
  const habitIds = settings.metrics.filter((m) => m.kind === 'habit' || m.habit || m.type === 'habit').map((m) => m.id);
  const allHabits = await (async () => { await api.put('settings', { ...settings, home: { version: 1, cards: [entry('habits', 'wide'), entry('today', 'tall')] } }); await page.goto(server.url); await page.locator('.home-personal .b-habits').waitFor(); return page.locator('.b-habits .b-habit-row').count(); })();
  const firstHabit = await page.locator('.b-habits .b-habit-row').first().getAttribute('data-habit').catch(() => null);
  const pickId = firstHabit ?? settings.metrics.find((m) => m.kind !== 'number')?.id;
  await api.put('settings', { ...settings, home: { version: 1, cards: [entry('habits', 'wide', { only: [pickId] }), entry('today', 'tall', { hide: ['shutdown', 'metrics'] })] } });
  await page.goto(server.url); await page.locator('.home-personal .b-habits').waitFor();
  check('the habits card shows only the chosen habit', allHabits > 1 && await page.locator('.b-habits .b-habit-row').count() === 1);
  check('Today leaves out the hidden parts', await page.locator('.b-today a[href^="/shutdown/"]').count() === 0);

  // gallery cards: offered only with their feature on, added from the gallery, the note saves as you type
  await api.put('settings', { ...settings, features: { ...settings.features, bills: false, routines: true }, home: layout() });
  await open();
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  const gallery = page.locator('.home-gallery');
  check('a card whose feature is off says how to turn it on', /Enable Bills in Personalize/.test(await gallery.locator('[data-gallery-card="bills"]').innerText()));
  await gallery.locator('[data-gallery-card="note"]').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  await gallery.locator('[data-gallery-card="routines"]').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.locator('.home-personal [data-home-card="note"] textarea').waitFor();
  check('added gallery cards render', await page.locator('.home-personal .b-routines').count() === 1);
  await page.locator('.b-note textarea').fill('Proofs to the printer');
  await page.waitForTimeout(1500);
  check('the quick note saves to Settings', (await api.get('settings')).value.homeScratchpad === 'Proofs to the printer');
  await page.reload();
  check('the note is there after a reload', (await page.locator('.b-note textarea').inputValue()) === 'Proofs to the printer');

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
