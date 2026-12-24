// Estimated time combines with ordinary search, the active list and the priority matrix.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), b = await launch();
const shots = process.argv.find(a => a.startsWith('--shots='))?.slice(8);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(s.url), { lang, history: 0 });
    const items = [
      ['receipt', tr ? 'Makbuzu arşivle' : 'File the receipt', 5, 'work'],
      ['send', tr ? 'Raporu gönder' : 'Send the report', 20, 'work'],
      ['read', tr ? 'Raporu incele' : 'Review the report', 30, 'work'],
      ['check', tr ? 'Tabloyu kontrol et' : 'Check the spreadsheet', 15, 'work'],
      ['call', tr ? 'Kargoyu ara' : 'Call the courier', null, 'work'],
      ['other', tr ? 'Banka raporunu indir' : 'Download bank report', 10, 'home'],
      ['done', tr ? 'Raporu hazırla' : 'Prepare the report', 15, 'work'],
    ].map(([id, text, estimate, list]) => ({
      id, text, list, ...(estimate ? { estimate } : {}), done: id === 'done',
      ...(id === 'check' ? { notes: tr ? 'Rapor verileri' : 'Report data' } : {}),
    }));
    await api.put('inbox', { items, lists: [{ id: 'work', name: tr ? 'İş' : 'Work' }, { id: 'home', name: tr ? 'Ev' : 'Home' }] });
    const ctx = await b.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const page = await ctx.newPage();
    const shot = async name => {
      if (shots) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
      }
    };
    const ids = () => page.locator('.tk-main .tk-row:not(.done)').evaluateAll(rows => rows.map(row => row.dataset.id).sort());
    await page.goto(s.url + '/tasks/work');
    await page.locator('.tk-row[data-id=send]').waitFor();
    await shot('before');
    const trigger = page.locator('.tk-time-trigger');
    assert.equal(await trigger.count(), 1);
    const popup = page.locator('.tk-time-pop');
    await trigger.click();
    await shot('choose');
    await page.evaluate(axe.source);
    const audit = async surface => {
      const issues = await surface.evaluate(async el => (await window.axe.run(el, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
      })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
      assert.deepEqual(issues, []);
    };
    await audit(popup);
    await popup.getByRole('spinbutton').fill('0');
    await popup.getByRole('spinbutton').press('Enter');
    assert(await popup.isVisible(), 'zero is not a duration');
    await popup.getByRole('spinbutton').fill('20');
    await popup.getByRole('spinbutton').press('Enter');
    assert.deepEqual(await ids(), ['check', 'receipt', 'send']);
    assert(await trigger.evaluate(el => el === document.activeElement), 'the trigger regains focus');
    const search = page.locator('.tk-search input');
    await search.fill(tr ? 'rapor' : 'report');
    assert.deepEqual(await ids(), ['check', 'send']);
    await shot('results');
    await audit(page.locator('.tk-search'));
    const layout = page.locator('.tk-layout-controls button');
    await layout.nth(1).click();
    assert.deepEqual(await ids(), ['check', 'send']);
    await search.fill('xxxxx');
    await page.locator('.tk-matrix-no-match button').click();
    assert.deepEqual(await ids(), ['call', 'check', 'read', 'receipt', 'send']);
    await layout.first().click();
    await trigger.click();
    await popup.getByRole('button', { name: tr ? 'Süresi belirsiz' : 'No estimate', exact: true }).click();
    assert.deepEqual(await ids(), ['call']);
    if (tr) {
      await page.setViewportSize({ width: 320, height: 640 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.setViewportSize({ width: 375, height: 812 });
    }
    await search.fill('not-found');
    await page.locator('.tk-empty button').click();
    assert.equal((await ids()).length, 5);
    await trigger.click();
    await popup.getByRole('button', { name: tr ? '15 dk' : '15 m', exact: true }).click();
    assert.deepEqual(await ids(), ['check', 'receipt']);
    await search.press('Escape');
    assert.equal((await ids()).length, 5);
    console.log('PASS', lang, 'custom minutes, inclusive matching, text, notes, clearing, matrix, missing estimates and presets');
    await ctx.close();
  }
} finally {
  await b.close();
  s.stop();
}
