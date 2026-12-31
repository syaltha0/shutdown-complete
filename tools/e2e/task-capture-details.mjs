import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer();
const browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice('--shots='.length);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const list = tr ? 'Editör ekibi' : 'Editorial team';
    await api.put('inbox', { lists: [{ id: 'edit', name: list }], items: [] });
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await ctx.newPage();
    const shot = async (el, name) => {
      if (shots) {
        await p.evaluate(() => document.fonts.ready);
        await el.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
      }
    };
    await p.goto(server.url + '/tasks/all');
    const add = p.locator('.tabbar').getByRole('button', { name: tr ? 'Görev ekle' : 'Add task', exact: true });
    await add.click();
    const dialog = p.locator('dialog.quick-capture[open]');
    const input = dialog.getByRole('textbox');
    const title = tr ? 'Taslağı gözden geçir' : 'Review the draft';
    const details = tr ? 'yarın 14:30 ~1sa15dk' : 'tomorrow 2:30pm ~1h15m';
    const text = `${title} ${details} #"${list}" @review !1`;
    const span = tr ? '1 sa 15 dk' : '1 h 15 m';
    const expectPreview = async el => {
      const preview = await el.innerText();
      for (const part of [title, '14:30', span, list, '@review']) assert(preview.includes(part), part + ' missing in ' + preview);
    };
    const save = async (field, expected) => {
      const written = p.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox')
        && r.request().postDataJSON().value.items.some(t => t.text === expected));
      await field.press('Enter');
      assert((await written).ok());
      const item = (await api.get('inbox')).value.items.find(t => t.text === expected);
      assert.deepEqual([item.dueTime, item.estimate, item.list, item.priority, item.tags], ['14:30', 75, 'edit', 1, ['review']]);
    };
    const emptyHeight = await input.evaluate(el => el.clientHeight);
    await input.fill(text);
    assert(await input.evaluate((el, height) => el.clientHeight > height && el.scrollWidth <= el.clientWidth + 1, emptyHeight),
      'a long task wraps without hiding the beginning');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
    assert(await dialog.isVisible(), 'an IME confirmation does not save the task');
    await input.fill(title.repeat(40));
    assert(await input.evaluate(el => el.offsetHeight < 200 && el.scrollHeight > el.clientHeight), 'very long titles scroll in a bounded field');
    await input.fill(title);
    assert.equal(await input.evaluate(el => el.clientHeight), emptyHeight, 'the field shrinks when text is removed');
    await input.fill(text);
    await shot(dialog, 'quick');
    await expectPreview(dialog);
    const literal = dialog.getByRole('button', { name: tr ? 'Düz metin olarak bırak' : 'Keep as plain text' });
    await literal.click();
    assert.equal(await dialog.locator('.capture-preview').innerText(), text);
    assert(await input.evaluate(el => el === document.activeElement));
    await dialog.getByRole('button', { name: tr ? 'Ayrıntıları algıla' : 'Recognize details' }).click();
    await expectPreview(dialog);
    await p.setViewportSize({ width: 320, height: 640 });
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot(dialog, 'narrow');
    await p.setViewportSize({ width: 320, height: 340 });
    const submit = dialog.locator('button[type=submit]');
    assert(await submit.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.height >= 44;
    }), 'save stays reachable in a short viewport');
    await shot(dialog, 'short');
    await p.setViewportSize({ width: 320, height: 640 });
    assert(await dialog.locator('.overlay-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await p.evaluate(axe.source);
    const issues = await dialog.evaluate(async el => (await window.axe.run(el, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
    })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(issues, []);
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await save(input, title);
    await dialog.waitFor({ state: 'hidden' });
    await p.setViewportSize({ width: 1280, height: 880 });
    const field = p.locator('#tk-new');
    await field.fill('A ' + text);
    await shot(p.locator('#tk-add-help'), 'tasks');
    await expectPreview(p.locator('#tk-add-help'));
    await p.locator('#tk-add-help').getByRole('button', { name: tr ? 'Düz metin olarak bırak' : 'Keep as plain text' }).click();
    assert.equal(await p.locator('#tk-add-help [role=status]').innerText(), 'A ' + text);
    await p.locator('#tk-add-help').getByRole('button', { name: tr ? 'Ayrıntıları algıla' : 'Recognize details' }).click();
    await save(field, 'A ' + title);
    await p.locator('.tk-row').filter({ hasText: 'A ' + title }).locator('.tk-open').click();
    const estimate = p.locator('.tk-detail select').filter({ has: p.locator('option[value="75"]') });
    assert.equal(await estimate.inputValue(), '75');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+k');
    const command = p.locator('.command-palette input');
    await command.fill((tr ? 'Görev ekle: B ' : 'Task: B ') + text);
    await expectPreview(p.locator('.palette-preview'));
    await save(command, 'B ' + title);
    await p.locator('.command-palette').waitFor({ state: 'detached' });
    await p.keyboard.press('Control+k');
    await command.fill((tr ? 'görev C ' : 'task C ') + text);
    await expectPreview(p.locator('.command-palette [role=option]').first());
    await save(command, 'C ' + title);
    console.log('PASS', lang, 'estimates, time, spaced lists and tags in quick capture, Tasks and both palette forms');
    await p.locator('.command-palette').waitFor({ state: 'detached' });
    for (const [line, name, due, repeat] of [
      [tr ? "Kira her ayın 31'inde 09:00 2028-02-01" : 'Rent every month on the 31st at 9am 2028-02-01',
        tr ? 'Kira' : 'Rent', '2028-02-29', { unit: 'month', every: 1, monthDay: 31 }],
      [tr ? 'Sigorta her yıl 5 Ocak 2028 09:00' : 'Insurance every year on Jan 5, 2028 at 9am',
        tr ? 'Sigorta' : 'Insurance', '2028-01-05', { unit: 'year', every: 1 }],
    ]) {
      await field.fill(line);
      if (repeat.monthDay) assert((await p.locator('#tk-add-help').innerText()).includes(tr ? 'her ayın 31. günü' : 'day 31 of every month'));
      const written = p.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox')
        && r.request().postDataJSON().value.items.some(t => t.text === name));
      await field.press('Enter');
      assert((await written).ok());
      const saved = (await api.get('inbox')).value.items.find(t => t.text === name);
      assert.deepEqual([saved.due, saved.dueTime, saved.repeat], [due, '09:00', repeat]);
    }
    console.log('PASS', lang, 'monthly and yearly quick entry keeps the first date, time and recurrence');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
