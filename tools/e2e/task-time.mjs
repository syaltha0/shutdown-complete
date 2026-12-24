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
    await page.addInitScript({ content: axe.source });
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
    if (tr) {
      await search.fill('makbuzu ARSIVLE');
      assert.deepEqual(await ids(), ['receipt'], 'ASCII spelling finds Turkish letters in a filtered list');
    }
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
    await search.fill(tr ? 'rapor' : 'report');
    await trigger.click();
    await popup.getByRole('spinbutton').fill('20');
    await popup.getByRole('spinbutton').press('Enter');
    await page.locator('.tk-tools summary').click();
    await page.locator('.tk-tools-body').getByRole('button', { name: tr ? 'Yeni filtre' : 'New filter', exact: true }).click();
    const form = page.locator('.tk-filter-form');
    await form.waitFor();
    await shot('editor');
    const filterName = tr ? 'Kısa rapor işleri' : 'Quick report tasks';
    assert.equal(await form.locator('input[name=query]').count(), 1, 'saved filters include the active search');
    assert.equal(await form.locator('input[name=query]').inputValue(), tr ? 'rapor' : 'report');
    assert.equal(await form.locator('input[name=minutes]').inputValue(), '20');
    assert.match(await form.locator('.tk-filter-preview').innerText(), tr ? /2 görev.*35 dk/ : /2 matching tasks.*35 m/);
    await form.locator('input[name=name]').fill(filterName);
    await audit(form);
    const submit = async () => {
      const request = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox'));
      await form.getByRole('button', { name: tr ? 'Filtreyi kaydet' : 'Save filter', exact: true }).click();
      assert((await request).ok());
      return (await api.get('inbox')).value.filters.find(f => f.name === filterName);
    };
    const saved = await submit();
    assert.equal(saved.estimate, 20);
    assert.equal(saved.query, tr ? 'rapor' : 'report');
    assert.equal(saved.list, 'work');
    assert.equal(await search.inputValue(), '', 'saving transfers the query out of the temporary search');
    await page.reload();
    await page.locator('.tk-row[data-id=check]').waitFor();
    assert.deepEqual(await ids(), ['check', 'send']);
    await shot('saved');
    const bar = page.locator('.tk-filter-bar');
    const up = bar.getByRole('button', { name: tr ? 'Yukarı taşı' : 'Move up', exact: true });
    const down = bar.getByRole('button', { name: tr ? 'Aşağı taşı' : 'Move down', exact: true });
    assert.equal(await bar.count(), 1, 'show saved criteria alongside the management controls');
    assert.match(await bar.innerText(), tr ? /İş.*rapor.*20 dk/ : /Work.*report.*20 m/);
    assert.equal(await up.count() + await down.count(), 0, 'a single filter has nowhere to move');
    await audit(bar);
    if (!tr) assert.match(await page.locator('.tk-side .tk-views button').filter({ hasText: filterName }).innerText(), /2/);
    const edit = page.getByRole('button', { name: tr ? 'Filtreyi düzenle' : 'Edit filter', exact: true });
    await edit.click();
    await form.locator('select[name=date]').selectOption('range');
    const dates = form.locator('input[type=date]');
    await dates.first().fill('2026-12-21');
    await dates.last().fill('2026-12-19');
    assert(!(await dates.first().evaluate(el => el.form.checkValidity())), 'reversed ranges cannot be saved');
    await dates.last().fill('2026-12-25');
    assert(await dates.first().evaluate(el => el.form.checkValidity()));
    if (tr) {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await shot('range');
      assert(await form.locator('.overlay-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert(await form.locator('button[type=submit]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
      await page.setViewportSize({ width: 375, height: 812 });
    }
    await form.locator('select[name=date]').selectOption('');
    await form.locator('input[name=query]').fill('');
    await form.locator('select[name=estimate]').selectOption('none');
    await shot('edit');
    const changed = await submit();
    assert.equal(changed.id, saved.id);
    assert.equal(changed.query, undefined);
    assert.equal(changed.estimate, 'none');
    assert.equal(changed.from, undefined);
    assert.equal(changed.to, undefined);
    assert.deepEqual(await ids(), ['call']);
    await edit.click();
    await form.locator('select[name=estimate]').selectOption('');
    await page.keyboard.press('Escape');
    assert.deepEqual(await ids(), ['call'], 'Escape discards changes');
    await edit.click();
    await form.locator('select[name=estimate]').selectOption('');
    assert.equal((await submit()).estimate, undefined);
    assert.equal((await ids()).length, 5);
    console.log('PASS', lang, 'save search and estimate, reload, sidebar counts, edit, cancel and remove criteria');
    const doc = (await api.get('inbox')).value;
    await api.put('inbox', { ...doc, filters: [...doc.filters, { id: 'another', name: 'Another', tag: 'other' }] });
    await page.reload();
    await down.waitFor();
    assert.equal(await up.count(), 0);
    const savedOrder = async action => {
      const written = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox'));
      await action.click();
      assert((await written).ok());
      return (await api.get('inbox')).value.filters.map(f => f.id);
    };
    assert.deepEqual(await savedOrder(down), ['another', saved.id]);
    assert.equal(await down.count(), 0);
    assert(await up.evaluate(el => el === document.activeElement), 'moving to the edge preserves keyboard focus');
    await shot('reordered');
    assert.deepEqual(await savedOrder(bar.getByRole('button', { name: tr ? 'Sil' : 'Delete', exact: true })), ['another']);
    const undo = page.locator('.undo-note').getByRole('button', { name: tr ? 'Geri al' : 'Undo', exact: true });
    assert.deepEqual(await savedOrder(undo), ['another', saved.id]);
    assert.equal((await api.get('inbox')).value.items.length, items.length);
    console.log('PASS', lang, 'boundary-aware filter order, deletion and undo without touching tasks');
    await ctx.close();
  }
} finally {
  await b.close();
  s.stop();
}
