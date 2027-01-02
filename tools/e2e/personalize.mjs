import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const server = await startServer();
const browser = await launch();
const sections = ['appearance', 'navigation', 'home', 'day-week', 'tasks', 'pages', 'features'];
const report = 'reports/shots/personalize';
const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const account = (await api.get('settings')).value;
  await api.put('settings', { ...account, home: { version: 1, cards: [] } }); // a saved (empty) overview layout, so the reset action shows
  const context = await browser.newContext({ viewport: desktop, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  const open = async hash => {
    await page.goto(server.url + '/personalize' + (hash ? '#' + hash : ''));
    await page.getByRole('heading', { level: 1, name: 'Personalize' }).waitFor();
  };
  // The save bar closes before its request is done, so read until the change has arrived.
  const savedWhen = async ready => {
    let value;
    for (let i = 0; i < 50; i++) {
      value = (await api.get('settings')).value;
      if (ready(value)) break;
      await page.waitForTimeout(100);
    }
    return value;
  };
  const row = id => page.locator(`section[aria-labelledby="${id}"]`);
  const press = (id, name) => row(id).getByRole('button', { name, exact: true }).click();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  const sortLabelsFit = () => row('s-view-tasks-sort').getByRole('button')
    .evaluateAll(buttons => buttons.every(button => button.scrollWidth <= button.clientWidth));
  const attrs = () => page.evaluate(() => {
    const root = document.documentElement;
    return [root.dataset.text, root.dataset.density, getComputedStyle(root).fontSize];
  });

  await page.goto(server.url + '/settings');
  await page.locator('.settings-tabs').getByRole('link', { name: 'Personalize' }).click();
  await page.waitForURL('**/personalize');
  await page.locator('.settings-tabs [aria-current=page]').getByText('Personalize', { exact: true }).waitFor();
  await page.goto(server.url + '/');
  await page.locator('.home.overview').waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Command palette' }).fill('personalize');
  await page.getByRole('option', { name: 'Personalize', exact: true }).click();
  await page.waitForURL('**/personalize');
  console.log('PASS Settings tab and command palette');

  await press('s-text-size', 'Large');
  await press('s-density', 'Compact');
  assert.deepEqual(await attrs(), ['large', 'compact', '17px']);
  await saveSettings(page);
  await page.reload();
  await row('s-density').waitFor();
  assert.deepEqual(await attrs(), ['large', 'compact', '17px']);
  await press('s-text-size', 'Small');
  assert.deepEqual(await attrs(), ['small', 'compact', '15px']);
  await page.locator('.settings-draft-bar button').first().click();
  assert.deepEqual(await attrs(), ['large', 'compact', '17px']);
  console.log('PASS appearance previews, persists and can be discarded');

  // accent colour: one swatch radio group; the data colour follows it at once, persists, and blue is the default
  const hue = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--hue').trim());
  assert.equal(await hue(), '#1d5fbf');
  const swatch = name => row('s-accent').getByRole('radio', { name });
  assert.equal(await swatch('Blue').getAttribute('aria-checked'), 'true');
  await swatch('Teal').click();
  assert.equal(await hue(), '#0b7373');
  assert.equal(await swatch('Teal').getAttribute('aria-checked'), 'true');
  await saveSettings(page);
  await page.reload();
  await row('s-accent').waitFor();
  assert.equal(await hue(), '#0b7373');
  // arrow keys move the choice inside the group (one tab stop)
  await swatch('Teal').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await swatch('Violet').getAttribute('aria-checked'), 'true');
  assert.equal(await swatch('Violet').evaluate(el => el === document.activeElement), true);
  assert.equal(await row('s-accent').locator('[role=radio][tabindex="0"]').count(), 1);
  // Reset appearance brings the default colour back
  await row('s-appearance-reset').getByRole('button').click();
  assert.equal(await hue(), '#1d5fbf');
  await saveSettings(page);
  // the bar closes before the save reaches the server
  for (let i = 0; i < 40 && (await api.get('settings')).value.accent !== undefined; i++) await page.waitForTimeout(100);
  assert.equal((await api.get('settings')).value.accent, undefined);
  assert.equal(await row('s-appearance-reset').count(), 0);
  console.log('PASS accent colour previews and persists');

  await row('s-rail').locator('.set-toggle').click();
  const rail = page.locator('.rail a.rail-item');
  const railRow = id => page.locator(`[data-rail-item="${id}"]`);
  for (const fixed of ['home', 'settings']) assert.equal(await railRow(fixed).getByRole('switch').count(), 0);
  await railRow('week').getByRole('switch').uncheck();
  const up = railRow('day').getByRole('button', { name: 'Move Today up' });
  await up.focus();
  await up.press('Enter');
  assert.equal(await up.evaluate(button => button === document.activeElement), true);
  await saveSettings(page);
  const hrefs = await rail.evaluateAll(items => items.map(item => item.getAttribute('href')));
  assert(hrefs[1].startsWith('/day/'));
  assert(!hrefs.some(href => href.startsWith('/week/')));
  assert.equal(hrefs.at(-1), '/settings');

  assert.equal(await row('s-phone-tabs').count(), 0);
  await page.setViewportSize(phone);
  await row('s-phone-tabs').locator('.set-toggle').click();
  const slots = row('s-phone-tabs').locator('select');
  assert.equal(await slots.nth(1).inputValue(), 'capture');
  assert.equal(await page.locator('.tabbar.capsule').count(), 0);
  const plain = await page.locator('.tabbar .tab-add').boundingBox();
  assert.ok(Math.abs(plain.x + plain.width / 2 - phone.width / 2) < 1, 'add is centered in the flat bar');
  await row('s-phone-tabs').getByRole('button', { name: 'Capsule' }).click();
  await saveSettings(page);
  const bar = page.locator('.tabbar.capsule');
  await bar.waitFor();
  const center = await bar.locator('.tab-add').boundingBox();
  assert.ok(Math.abs(center.x + center.width / 2 - phone.width / 2) < 1, 'add is centered');
  assert.equal(await bar.locator(':scope > *').count(), 5);
  await page.screenshot({ path: join(report, 'capsule-390.png') });
  await slots.nth(0).selectOption('week');
  await slots.nth(1).selectOption('settings');
  await slots.nth(2).selectOption('focus');
  await saveSettings(page);
  assert.equal((await api.get('settings')).value.nav.capsule, true);
  const links = await page.locator('.tabbar a').evaluateAll(items => items.map(item => item.getAttribute('href')));
  assert.deepEqual(links, ['/', links[1], '/settings', '/focus']);
  assert(links[1].startsWith('/week/'));
  assert.equal(await page.locator('.tabbar > *').count(), 5);
  assert.equal(await page.locator('.tabbar button').last().innerText(), 'More');
  console.log('PASS rail visibility, keyboard reorder and phone slots');

  // the sidebar: collapsed by default; its toggle (or [) opens it and pushes the page, the choice is saved;
  // "on hover" opens it over the page without moving it
  await page.setViewportSize(desktop);
  const railWidth = () => page.locator('nav.rail').evaluate(el => Math.round(el.getBoundingClientRect().width));
  const mainLeft = () => page.locator('main.canvas').evaluate(el => Math.round(el.getBoundingClientRect().left));
  const settled = width => page.waitForFunction(w => Math.round(document.querySelector('nav.rail').getBoundingClientRect().width) === w, width);
  const homeName = page.locator('nav.rail a.rail-item[href="/"] .label');
  assert.equal(await row('s-rail-mode').getByRole('button', { name: 'Collapsed' }).getAttribute('aria-pressed'), 'true');
  await page.locator('.app.app-rail-icons').waitFor();
  assert.equal(await railWidth(), 56);
  const left = await mainLeft();
  const toggle = page.locator('nav.rail .rail-toggle');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.click();
  await page.locator('.app.app-rail-labels').waitFor();
  await settled(220);
  assert.equal(await homeName.isVisible(), true);
  assert.ok(await mainLeft() > left + 150, 'the open sidebar pushes the page');
  assert.equal(await page.locator('nav.rail a.rail-item .label').evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1)), true);
  await page.waitForFunction(() => document.querySelector('nav.rail .rail-toggle').getAttribute('aria-expanded') === 'true');
  await page.waitForFunction(async () => (await (await fetch('/api/doc/settings')).json()).value.nav?.rail === 'open');
  await page.locator('main h1').first().click();
  await page.keyboard.press('[');
  await page.locator('.app.app-rail-icons').waitFor();
  await settled(56);
  await press('s-rail-mode', 'On hover');
  await saveSettings(page);
  await page.locator('.app.app-rail-hover').waitFor();
  assert.equal(await page.locator('nav.rail .rail-toggle').count(), 0, 'no toggle when the rail opens on hover');
  await page.locator('nav.rail a.rail-item[href="/"]').hover();
  await settled(220);
  assert.equal(await mainLeft(), left, 'on hover the page does not move');
  await page.mouse.move(900, 500);
  await settled(56);
  await press('s-rail-mode', 'Collapsed');
  await saveSettings(page);
  assert.equal((await savedWhen(value => value.nav?.rail === 'icons')).nav.rail, 'icons');
  await page.setViewportSize(phone);
  console.log('PASS sidebar modes');

  await press('s-start-screen', 'Today');
  await row('s-block-length').locator('select').selectOption('45');
  await page.locator('#s-end').selectOption('whole');
  await row('s-capture').getByRole('switch').uncheck();
  await saveSettings(page);
  const saved = await savedWhen(value => value.phoneQuickCapture === false);
  assert.equal(saved.phoneQuickCapture, false);
  assert.equal(saved.defaultBlockMinutes, 45);
  assert.equal(saved.wholeDay, true);
  await page.goto(server.url + '/');
  await page.waitForURL('**/day/*');
  await open('personalize-home');
  await row('s-overview-layout').getByRole('link').click();
  // the link opens the overview editor straight away; the query leaves the address
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
  await page.waitForURL(url => !url.search.includes('customize'));
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await open('personalize-home');
  await row('s-overview-reset').getByRole('button').click();
  await page.getByRole('dialog').locator('button').last().click();
  await saveSettings(page);
  assert.equal('home' in await savedWhen(value => !('home' in value)), false);
  assert.equal(await row('s-overview-reset').count(), 0);
  console.log('PASS moved preferences, start screen and overview actions');

  const date = iso(new Date()), month = date.slice(0, 7);
  const monthDoc = (await api.get(`month:${month}`)).value;
  await api.put(`month:${month}`, { ...monthDoc, dates: Array.from({ length: 6 }, (_, i) => ({
    id: `date-${i}`, date: `${month}-0${i + 1}`, text: `Remember date ${i + 1}`,
  })) });
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'z', text: 'Zebra task', due: `${month}-01`, done: false },
    { id: 'a', text: 'Apple task', done: false },
    { id: 'd', text: 'Finished task', done: true },
  ] });
  const visit = async (path, ready) => {
    await page.goto(server.url + path);
    await page.locator(ready).first().waitFor({ state: 'attached' });
  };
  const taskTitles = () => page.locator('.tk-main .tk-row .tk-title').allTextContents();
  const dayPath = `/day/${date}`, weekPath = `/week/${weekOf(date)}`, monthPath = `/month/${month}`;
  const has = async (selector, expected = true) => {
    if (expected) await page.locator(selector).first().waitFor({ state: 'attached' }); // the heading can come before the document
    else assert.equal(await page.locator(selector).count(), 0, selector);
  };

  await visit(dayPath, '#notes-h');
  await has('#metrics-h');
  await visit(weekPath, '#wk-notes');
  await has('#qg-h');
  await visit(monthPath, '#plan-goals');
  await has('#m-notes');
  await visit('/tasks', '.tk-main .tk-row');
  assert.equal(await page.locator('#tk-h').innerText(), 'All');
  assert.deepEqual(await taskTitles(), ['Zebra task', 'Apple task']);
  await visit('/tasks/inbox', '.tk-main .tk-row');
  assert.deepEqual(await taskTitles(), ['Zebra task', 'Apple task']);
  await visit('/focus', '.focus-mode');
  await has('.focus-history');
  await has('.focus-mode button:first-child[aria-pressed="true"]');
  await visit('/habits', '.hv-layout-grid.hv-view-recent');
  assert.equal((await api.get('settings')).value.views, undefined);
  console.log('PASS legacy accounts keep existing screen defaults');

  await page.evaluate(() => localStorage.setItem('sc:focus:mode', 'flowtime'));
  await visit('/focus', '.focus-mode');
  assert.equal((await page.getByRole('timer').innerText()).trim(), '00:00');
  await open('s-view-focus-mode');
  assert.equal(await row('s-view-focus-mode').getByRole('button', { name: 'Flowtime' }).getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => localStorage.removeItem('sc:focus:mode'));
  console.log('PASS Focus keeps the device preference as a fallback');

  const switches = {
    's-view-day-notes': false, 's-view-day-metrics': false,
    's-view-week-notes': false, 's-view-week-goals': false,
    's-view-month-notes': false,
    's-view-tasks-done': true, 's-view-focus-history': false,
  };
  await open('personalize-pages');
  for (const [id, checked] of Object.entries(switches)) await row(id).getByRole('switch').setChecked(checked);
  for (const [id, choice] of [
    ['s-view-month-layout', 'Bottom strip'], ['s-view-quarter-weeks', 'Week list'], ['s-view-tasks-start', 'Inbox'], ['s-view-tasks-sort', 'Title'], ['s-view-focus-mode', 'Flowtime'],
    ['s-view-habits-layout', 'List'], ['s-view-habits-period', 'Month'], ['s-view-projects-sort', 'Name'],
  ]) await press(id, choice);
  await saveSettings(page);

  await visit(dayPath, '#tasks-h');
  await has('#notes-h', false);
  await has('#metrics-h', false);
  await visit(weekPath, '#plan-goals');
  await has('#wk-notes', false);
  await has('#qg-h', false);
  await visit(monthPath, '#plan-goals');
  await has('#m-notes', false);
  assert.equal(await page.locator('.month-picker').inputValue(), 'bottom');
  await visit('/tasks', '.tk-main .tk-row');
  assert.equal(await page.locator('#tk-h').innerText(), 'Inbox');
  assert.deepEqual(await taskTitles(), ['Apple task', 'Zebra task', 'Finished task']);
  await visit('/tasks/all', '.tk-main .tk-row');
  assert.equal(await page.locator('#tk-h').innerText(), 'All');
  await visit('/focus', '.focus-mode');
  await has('.focus-history', false);
  assert.equal((await page.getByRole('timer').innerText()).trim(), '00:00');
  await visit('/habits', '.hv-layout-list.hv-view-month');
  // the order of projects comes with the first one
  await api.put('boards', { projects: [{ id: 'first', name: 'First project', boards: [], created: '2026-01-01' }] });
  await visit('/boards', '.kb-sort select');
  assert.equal(await page.locator('.kb-sort select').inputValue(), 'name');
  await visit('/habits', '.hv-layout-list.hv-view-month');
  console.log('PASS every saved page option changes its screen');

  async function saveOnScreen(action) {
    const response = page.waitForResponse(r => r.url().endsWith('/api/doc/settings') && r.request().method() === 'PUT' && r.ok());
    await action();
    await response;
  }
  await saveOnScreen(() => page.locator('.hv-layout-toggle').getByRole('button', { name: 'Grid' }).click());
  await saveOnScreen(() => page.locator('.hv-toolbar').getByRole('button', { name: 'This week' }).click());
  await visit('/habits?view=month', '.hv-layout-grid.hv-view-month');
  await visit('/focus', '.focus-mode');
  await saveOnScreen(() => page.locator('.focus-mode').getByRole('button', { name: 'Fixed' }).click());
  await visit('/boards', '.kb-sort select');
  await saveOnScreen(() => page.locator('.kb-sort select').selectOption('created'));
  await open('personalize-pages');
  for (const [id, choice] of [['s-view-focus-mode', 'Fixed'], ['s-view-habits-layout', 'Grid'], ['s-view-habits-period', 'This week'], ['s-view-projects-sort', 'Newest']]) {
    assert.equal(await row(id).getByRole('button', { name: choice }).getAttribute('aria-pressed'), 'true');
  }
  console.log('PASS existing screen controls update the corresponding preferences');

  await page.goto(server.url + '/settings');
  await page.locator('.settings-tabs').waitFor();
  await page.keyboard.press('/');
  const search = page.locator('.settings-search input');
  await search.fill('Start screen');
  await page.locator('#setting-result-s-start-screen').click();
  await page.waitForURL('**/personalize#s-start-screen');
  await row('s-start-screen').and(page.locator('.settings-search-highlight')).waitFor();
  console.log('PASS settings search opens the moved row');

  for (const [id, label] of [
    ['day-notes', 'Day notes'], ['week-notes', 'Week notes'], ['month-notes', 'Month notes'], ['month-layout', 'Month layout'],
    ['tasks-start', 'Task starting view'], ['focus-history', 'Four-week focus chart'], ['habits-layout', 'Habit layout'],
  ]) {
    await page.goto(server.url + '/settings');
    await page.locator('.settings-tabs').waitFor();
    await page.keyboard.press('/');
    await search.fill(label);
    await page.locator(`#setting-result-s-view-${id}`).click();
    await page.waitForURL(`**/personalize#s-view-${id}`);
    await row(`s-view-${id}`).and(page.locator('.settings-search-highlight')).waitFor();
  }
  console.log('PASS settings search jumps to an option for each page');

  for (const theme of ['light', 'dark']) for (const viewport of [desktop, phone]) {
    await page.setViewportSize(viewport);
    await page.goto(server.url + '/settings');
    await open();
    await press('s-colour', theme === 'dark' ? 'Dark' : 'Light');
    await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme);
    await press('s-density', 'Comfortable');
    await press('s-text-size', 'Default');
    await saveSettings(page);
    for (const section of sections) {
      if (section === 'appearance') {
        await page.locator('.personalize-layout > .settings').evaluate(content => {
          window.scrollTo(0, 0);
          content.scrollTop = 0;
        });
      } else {
        await page.locator(`.settings-index a[href="#personalize-${section}"]`).click();
        if (section === 'navigation' && viewport.width === phone.width) await row('s-phone-tabs').locator('.set-toggle').click();
        if (section === 'features') await row('s-features').locator('.set-toggle').click();
        const target = section === 'navigation' && viewport.width === phone.width ? row('s-phone-tabs') : page.locator(`#personalize-${section}`);
        await target.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
      }
      assert.equal(await overflow(), false, `${section} overflow at ${viewport.width}`);
      await page.screenshot({ path: join(report, `${section}-${theme}-${viewport.width}.png`) });
      if (section === 'navigation' && viewport.width === phone.width) await row('s-phone-tabs').locator('.set-toggle').click();
      if (section === 'pages') {
        assert.equal(await sortLabelsFit(), true, `task sort labels at ${viewport.width}`);
        for (const pageName of ['tasks', 'focus']) {
          await page.locator(`#page-view-${pageName}`).evaluate(element => {
            const top = element.getBoundingClientRect().top;
            const scroller = element.closest('.settings');
            if (getComputedStyle(scroller).overflowY === 'auto') {
              scroller.scrollTop += top - scroller.getBoundingClientRect().top - 24;
            } else {
              window.scrollBy(0, top - 64);
            }
          });
          await page.screenshot({ path: join(report, `pages-${pageName}-${theme}-${viewport.width}.png`) });
        }
      }
    }
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await open();
  await press('s-text-size', 'Large');
  await row('s-rail').locator('.set-toggle').click();
  await row('s-phone-tabs').locator('.set-toggle').click();
  await row('s-features').locator('.set-toggle').click();
  assert.equal(await overflow(), false);
  await row('s-lang').getByRole('button', { name: 'Türkçe' }).click();
  await page.getByRole('heading', { level: 1, name: 'Kişiselleştir' }).waitFor();
  await saveSettings(page);
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Kişiselleştir' }).waitFor();
  assert.equal(await overflow(), false);
  assert.equal(await page.locator('html').getAttribute('lang'), 'tr-TR');
  assert.equal(await sortLabelsFit(), true, 'Turkish task sort labels at 360px');
  console.log('PASS 360px, Turkish and 36 screenshots');
} finally {
  await browser.close();
  await server.stop();
}
