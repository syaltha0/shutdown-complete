import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const server = await startServer();
const browser = await launch();
const sections = ['appearance', 'navigation', 'home', 'day-week', 'tasks', 'features'];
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
  const row = id => page.locator(`section[aria-labelledby="${id}"]`);
  const press = (id, name) => row(id).getByRole('button', { name, exact: true }).click();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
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

  await page.setViewportSize(phone);
  await row('s-phone-tabs').locator('.set-toggle').click();
  const slots = row('s-phone-tabs').locator('select');
  await slots.nth(0).selectOption('week');
  await slots.nth(1).selectOption('settings');
  await slots.nth(2).selectOption('focus');
  await saveSettings(page);
  const links = await page.locator('.tabbar a').evaluateAll(items => items.map(item => item.getAttribute('href')));
  assert.deepEqual(links, ['/', links[1], '/settings', '/focus']);
  assert(links[1].startsWith('/week/'));
  assert.equal(await page.locator('.tabbar > *').count(), 5);
  assert.equal(await page.locator('.tabbar button').last().innerText(), 'More');
  console.log('PASS rail visibility, keyboard reorder and phone slots');

  await press('s-start-screen', 'Today');
  await row('s-block-length').locator('select').selectOption('45');
  await page.locator('#s-end').selectOption('whole');
  await row('s-capture').getByRole('switch').uncheck();
  await saveSettings(page);
  const saved = (await api.get('settings')).value;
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
  assert.equal('home' in (await api.get('settings')).value, false);
  assert.equal(await row('s-overview-reset').count(), 0);
  console.log('PASS moved preferences, start screen and overview actions');

  await page.goto(server.url + '/settings');
  await page.locator('.settings-tabs').waitFor();
  await page.keyboard.press('/');
  const search = page.locator('.settings-search input');
  await search.fill('Start screen');
  await page.locator('#setting-result-s-start-screen').click();
  await page.waitForURL('**/personalize#s-start-screen');
  await row('s-start-screen').and(page.locator('.settings-search-highlight')).waitFor();
  console.log('PASS settings search opens the moved row');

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
        if (section === 'navigation') await row('s-phone-tabs').locator('.set-toggle').click();
        if (section === 'features') await row('s-features').locator('.set-toggle').click();
        const target = section === 'navigation' && viewport.width === phone.width ? row('s-phone-tabs') : page.locator(`#personalize-${section}`);
        await target.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
      }
      assert.equal(await overflow(), false, `${section} overflow at ${viewport.width}`);
      await page.screenshot({ path: join(report, `${section}-${theme}-${viewport.width}.png`) });
      if (section === 'navigation') await row('s-phone-tabs').locator('.set-toggle').click();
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
  console.log('PASS 360px, Turkish and 24 screenshots');
} finally {
  await browser.close();
  await server.stop();
}
