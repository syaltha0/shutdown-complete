import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const shots = 'reports/shots/home-custom';
mkdirSync(shots, { recursive: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const tile = (page, id) => page.locator(`[data-home-card="${id}"]`);
const handle = (page, id) => tile(page, id).locator('[data-home-move]');
const timelineFits = page => tile(page, 'timeline').evaluate(card => {
  const body = card.querySelector('.home-card-body').getBoundingClientRect();
  const head = card.querySelector('.b-head').getBoundingClientRect();
  const ticks = card.querySelector('.b-ticks').getBoundingClientRect();
  return head.top >= body.top - 1 && ticks.bottom <= body.bottom + 1;
});
const menu = async (page, id) => {
  await tile(page, id).locator('.home-card-menu').click();
  const pop = page.locator('.home-card-pop:popover-open');
  await pop.waitFor();
  return pop;
};
// in the order they are seen: while a card is dragged only its CSS order moves, not its element
const ids = page => page.locator('[data-home-card]').evaluateAll(els => els.map((el, i) => [Number(getComputedStyle(el).order) || 0, i, el.dataset.homeCard]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]));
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
async function capture(page, state, width) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.screenshot({ path: `${shots}/${state}-${width}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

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
  await capture(page, 'default', 1440);
  const initialVersion = (await api.get('settings')).version;
  await enter(page);
  assert.ok(await page.locator('.home-default.home-editing').isVisible());
  assert.equal(await timelineFits(page), true);
  assert.equal(await page.locator('.home-card-body[inert]').count(), 9);
  await button(page, 'Done').click();
  await button(page, 'Customize').waitFor();
  assert.equal((await api.get('settings')).version, initialVersion);

  await enter(page);
  await capture(page, 'edit', 1440);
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

  // Only the handle starts a drag. While dragging, the cards make room live (the dragged card's slot moves); Escape puts them back.
  const greeting = await tile(page, 'hello').boundingBox();
  const habitsHandle = await handle(page, 'habits').boundingBox();
  const from = { x: habitsHandle.x + habitsHandle.width / 2, y: habitsHandle.y + habitsHandle.height / 2 };
  const to = { x: greeting.x + greeting.width * .22, y: greeting.y + greeting.height * .42 };
  const traded = ['habits', 'hello', ...first.slice(2)];
  const marker = tile(page, 'hello').locator('[data-home-drop]');
  await page.mouse.move(from.x, from.y + 46);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  assert.equal(await marker.count(), 0);
  await page.mouse.up();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await marker.waitFor({ state: 'attached' });
  assert.deepEqual(await ids(page), traded);
  assert.equal(await page.locator('.home-drag-ghost').count(), 1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await marker.count(), 0);
  assert.deepEqual(await ids(page), first);
  assert.equal(await button(page, 'Undo').isDisabled(), true);
  assert.match(await page.locator('.home-title ~ [aria-live="polite"]').innerText(), /Move cancelled/);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await marker.waitFor();
  const places = () => page.locator('[data-home-card]').evaluateAll(els => Object.fromEntries(els.map(el => { const r = el.getBoundingClientRect(); return [el.dataset.homeCard, [r.x, r.y, r.width, r.height].map(Math.round).join()]; })));
  await page.mouse.up();
  assert.deepEqual(await ids(page), traded);
  // a tall and a medium card trade sizes too, across the grid, and no other card moves by a pixel
  const was = await places(), todayBox = await tile(page, 'today').boundingBox(), grip = await handle(page, 'recent').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(todayBox.x + todayBox.width / 2, todayBox.y + todayBox.height / 2, { steps: 12 });
  assert.equal(await tile(page, 'streak').locator('[data-home-blocked]').count(), 1, 'a small card cannot take the chart: it steps back');
  await page.mouse.up();
  const now = await places();
  assert.deepEqual([now.recent.split(',').slice(0, 1), now.today.split(',').slice(0, 1)], [was.today.split(',').slice(0, 1), was.recent.split(',').slice(0, 1)]);
  for (const id of ['habits', 'hello', 'timeline', 'focus']) assert.equal(now[id].split(',').slice(0, 3).join(), was[id].split(',').slice(0, 3).join(), id + ' stays');
  await button(page, 'Undo').click();
  assert.equal(await tile(page, 'habits').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  await button(page, 'Undo').click();
  assert.deepEqual(await ids(page), first);

  const cdp = await page.context().newCDPSession(page);
  const pen = (type, point, buttons) => cdp.send('Input.dispatchMouseEvent', {
    type, ...point, pointerType: 'pen', buttons, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1,
  });
  await pen('mousePressed', from, 1);
  await pen('mouseMoved', to, 1);
  await marker.waitFor();
  await pen('mouseReleased', to, 0);
  assert.equal((await ids(page))[0], 'habits');
  await cdp.detach();
  await button(page, 'Undo').click();
  assert.deepEqual(await ids(page), first);

  await (await menu(page, 'hello')).getByRole('radio', { name: 'Wide' }).click();
  assert.equal(await tile(page, 'hello').getAttribute('data-home-size'), 'wide');
  await button(await menu(page, 'habits'), 'Hide card').click();
  assert.equal(await tile(page, 'habits').count(), 0);
  await button(page, 'Add cards').click();
  const gallery = page.getByRole('dialog', { name: 'Add cards' });
  await gallery.waitFor();
  await capture(page, 'gallery', 1440);
  await button(gallery.locator('[data-gallery-card="habits"]'), 'Show').click();
  assert.deepEqual(await ids(page), first);
  await done(page);
  await capture(page, 'personal', 1440);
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
  await capture(phone, 'personal', 390);
  const phoneMenu = id => tile(phone, id).locator('.home-card-menu');
  await enter(phone);
  assert.equal(await handle(phone, 'timeline').isVisible(), false);
  const editBounds = await phoneMenu('timeline').boundingBox();
  assert.ok(editBounds.width >= 44 && editBounds.height >= 44);
  await button(await menu(phone, 'timeline'), 'Move earlier').tap();
  assert.equal((await ids(phone))[1], 'timeline');
  await button(await menu(phone, 'focus'), 'Hide card').tap();
  await button(phone, 'Add cards').tap();
  const phoneGallery = phone.getByRole('dialog', { name: 'Add cards' });
  // the gallery ends with the cards only added from it (the quick note is always offered): Shift+Tab wraps to its button
  const showFocus = phoneGallery.locator('[data-gallery-card]').last().getByRole('button');
  await phoneGallery.getByRole('heading', { name: 'Add cards' }).focus();
  await phone.keyboard.press('Shift+Tab');
  assert.ok(await showFocus.evaluate(el => el === document.activeElement));
  await phone.keyboard.press('Tab');
  assert.ok(await button(phoneGallery, 'Close').evaluate(el => el === document.activeElement));
  await capture(phone, 'gallery', 390);
  await phone.keyboard.press('Escape');
  assert.ok(await button(phone, 'Add cards').evaluate(el => el === document.activeElement));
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

  // Force another device's Settings write, which took the same card away, to win while Done is in flight.
  // (A write that leaves the layout alone is merged: tools/e2e/merge-devices.mjs.)
  await page.reload();
  await enter(page);
  await button(await menu(page, 'hello'), 'Hide card').click();
  const intercept = async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    const { value } = await api.get('settings');
    await api.put('settings', { ...value, home: { ...value.home, cards: value.home.cards.filter(card => card.id !== 'hello') }, homeScratchpad: 'Another device', startHour: 8 });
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
  await phone.reload();
  await phone.locator('.home-default:not([aria-busy])').waitFor();
  await capture(phone, 'default', 390);
  await enter(phone);
  assert.equal(await timelineFits(phone), true);
  await capture(phone, 'edit', 390);

  // A pending Home write can survive reload as part of a batch with other Settings edits.
  await enter(page);
  await button(await menu(page, 'streak'), 'Hide card').click();
  const offline = async route => route.request().method() === 'PUT' ? route.abort() : route.continue();
  await page.route('**/api/doc/settings', offline);
  await button(page, 'Done').click();
  await page.locator('.home-edit-actions [role="status"]').filter({ hasText: 'Offline' }).waitFor();
  await page.evaluate(() => {
    // the journal keeps each write under its own id; find the Settings one
    const key = Object.keys(localStorage).find(key => key.startsWith('sc-outbox:') && JSON.parse(localStorage.getItem(key))?.key === 'settings');
    const write = JSON.parse(localStorage.getItem(key));
    if (!write.fields?.includes('home') || !write.value.home) throw new Error('The outbox lost the Home field');
    write.other = true;
    write.value.endHour = 20;
    localStorage.setItem(key, JSON.stringify(write));
  });
  const beforeReplay = (await api.get('settings')).value;
  await api.put('settings', { ...beforeReplay, endHour: 18 });
  await page.unroute('**/api/doc/settings', offline);
  await page.reload();
  await button(note, 'Show my changes').click();
  await button(note, 'Restore Home layout').click();
  const replayBatch = saved(page);
  await button(note, 'Yes, restore').click();
  await replayBatch;
  await button(note, 'Restore mine').waitFor();
  const afterReplay = (await api.get('settings')).value;
  assert.equal(afterReplay.home.cards.find(card => card.id === 'streak').hidden, true);
  assert.equal(afterReplay.endHour, 18);
  assert.equal(await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('sc-drafts:') && key.endsWith(':settings'));
    return JSON.parse(localStorage.getItem(key))[0].value.endHour;
  }), 20);

  await enter(page);
  await button(await menu(page, 'timeline'), 'Hide card').click();
  const focusLink = page.locator('.rail a[href="/focus"]');
  await focusLink.click();
  const discard = page.getByRole('dialog', { name: 'Discard Home changes?' });
  await button(discard, 'Keep editing').click();
  assert.ok(await page.locator('.home-editing').isVisible());
  await focusLink.click();
  await button(discard, 'Discard changes').click();
  await page.waitForURL('**/focus');
  console.log('PASS home-edit: pointer and keyboard, focus, sizes, visibility, undo, cancel, reset, phone, sync, feature gate and scoped conflict recovery');
} finally {
  await browser.close();
  server.stop();
}
