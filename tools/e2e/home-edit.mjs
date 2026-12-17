import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const tile = (page, id) => page.locator(`[data-home-card="${id}"]`);
const handle = (page, id) => tile(page, id).locator('[data-home-move]');
const menu = async (page, id) => {
  await tile(page, id).locator('.home-card-menu').click();
  const pop = page.locator('.home-card-pop:popover-open');
  await pop.waitFor();
  return pop;
};
const ids = page => page.locator('[data-home-card]').evaluateAll(es => es.map(e => e.dataset.homeCard));
const saved = (page, status = 200) => page.waitForResponse(response => response.url().endsWith('/api/doc/settings')
  && response.request().method() === 'PUT' && response.status() === status);
const enter = async page => {
  await button(page, 'Customize').click();
  await page.locator('.home-editing').waitFor();
};
const done = async page => {
  const response = saved(page);
  await button(page, 'Done').click();
  await response;
};
try {
  const api = await demoAccount(client(server.url));
  const { value: base } = await api.get('settings');
  await api.put('settings', { ...base, features: { ...base.features, habits: true }, homeScratchpad: 'Keep this note' });
  const open = async options => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...options,
    });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    await page.goto(server.url);
    await page.locator('.home:not([aria-busy]) .b-head').first().waitFor();
    return page;
  };
  const page = await open();
  const initialVersion = (await api.get('settings')).version;
  await enter(page);
  assert.ok(await page.locator('.home-default.home-editing').isVisible());
  assert.equal(await page.locator('.home-card-body[inert]').count(), 9);
  await button(page, 'Done').click();
  await button(page, 'Customize').waitFor();
  assert.equal((await api.get('settings')).version, initialVersion);

  await enter(page);
  const first = ['hello', 'habits', 'timeline', 'today', 'focus', 'streak', 'ahead', 'recent', 'weeks'];
  assert.deepEqual(await ids(page), first);
  await handle(page, 'habits').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  assert.deepEqual(await ids(page), first);
  await handle(page, 'habits').press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  assert.equal((await ids(page))[0], 'habits');
  assert.ok(await handle(page, 'habits').evaluate(el => el === document.activeElement));
  assert.match(await page.locator('.home-title ~ [aria-live="polite"]').innerText(), /Habits, 1 of 9, Medium/);
  await button(page, 'Undo').click();
  assert.deepEqual(await ids(page), first);

  await (await menu(page, 'hello')).getByRole('radio', { name: 'Wide' }).click();
  assert.equal(await tile(page, 'hello').getAttribute('data-home-size'), 'wide');
  await button(await menu(page, 'habits'), 'Hide card').click();
  assert.equal(await tile(page, 'habits').count(), 0);
  await button(page, 'Add cards').click();
  const gallery = page.getByRole('dialog', { name: 'Add cards' });
  await gallery.waitFor();
  await button(gallery.locator('[data-gallery-card="habits"]'), 'Show').click();
  assert.deepEqual(await ids(page), first);
  await done(page);
  const second = await open();
  assert.equal(await tile(second, 'hello').getAttribute('data-home-size'), 'wide');
  assert.deepEqual(await ids(second), first);

  await enter(page);
  await button(page, 'Reset').click();
  assert.ok(await page.locator('.home-default.home-editing').isVisible());
  await button(page, 'Undo').click();
  assert.ok(await page.locator('.home-personal.home-editing').isVisible());
  await button(page, 'Reset').click();
  await button(page, 'Cancel').click();
  assert.equal(await tile(page, 'hello').getAttribute('data-home-size'), 'wide');

  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await enter(phone);
  await button(await menu(phone, 'timeline'), 'Move earlier').tap();
  assert.equal((await ids(phone))[1], 'timeline');
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await button(phone, 'Cancel').tap();

  const current = (await api.get('settings')).value;
  await api.put('settings', { ...current, features: { ...current.features, habits: false } });
  await second.reload();
  await enter(second);
  assert.equal(await tile(second, 'habits').count(), 0);
  await button(second, 'Add cards').click();
  const disabled = second.locator('[data-gallery-card="habits"]');
  assert.match(await disabled.innerText(), /Enable Habits/);
  await second.keyboard.press('Escape');
  await button(second, 'Cancel').click();
  await api.put('settings', current);
  await second.reload();
  await tile(second, 'habits').waitFor();
  assert.equal((await ids(second))[1], 'habits');

  // Force an unrelated Settings write to win while Done is in flight.
  await page.reload();
  await enter(page);
  await button(await menu(page, 'hello'), 'Hide card').click();
  const intercept = async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    const { value } = await api.get('settings');
    await api.put('settings', { ...value, homeScratchpad: 'Another device', startHour: 8 });
    await route.continue();
  };
  await page.route('**/api/doc/settings', intercept);
  const rejected = saved(page, 409);
  await button(page, 'Done').click();
  await rejected;
  await page.unroute('**/api/doc/settings', intercept);
  await page.reload();
  const note = page.locator('.draft');
  await button(note, 'Show my changes').click();
  assert.equal(await button(note, 'Restore mine').count(), 0);
  await button(note, 'Restore Home layout').click();
  const replay = saved(page);
  await button(note, 'Yes, restore').click();
  await replay;
  await note.waitFor({ state: 'detached' });
  const restored = (await api.get('settings')).value;
  assert.equal(restored.home.cards.find(card => card.id === 'hello').hidden, true);
  assert.equal(restored.homeScratchpad, 'Another device');
  assert.equal(restored.startHour, 8);

  await enter(page);
  await button(page, 'Reset').click();
  await done(page);
  assert.equal((await api.get('settings')).value.home, undefined);
  assert.equal((await api.get('settings')).value.homeScratchpad, 'Another device');
  console.log('PASS home-edit: keyboard, focus, sizes, hide and show, undo, cancel, reset, phone, cross-device sync, feature gate and scoped conflict recovery');
} finally {
  await browser.close();
  server.stop();
}
