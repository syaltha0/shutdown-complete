import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice(8);
const date = '2027-01-04';
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, schedule: [], templates: [], startHour: 9, endHour: 17, wholeDay: false,
      exceptions: [{ id: 'off', label: tr ? 'Yarıyıl tatili' : 'Winter break', from: '2027-01-18', to: '2027-01-24', applies: 'all' }] });
    const ctx = await browser.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await ctx.newPage();
    await p.addInitScript({ content: axe.source });
    await p.clock.setFixedTime(new Date('2026-12-25T12:00:00'));
    const editor = p.locator('dialog.block-editor-sheet[open]');
    const days = editor.locator('.day-chips button');
    const alternate = editor.getByRole('button', { name: tr ? 'İki haftada bir' : 'Every other week', exact: true });
    const dates = () => editor.locator('.repeat-preview time').evaluateAll(els => els.map(el => el.dateTime));
    const label = tr ? 'Proje görüşmesi' : 'Project review';
    const shot = async name => {
      if (shots) {
        await p.evaluate(() => document.fonts.ready);
        await editor.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
      }
    };
    const go = async d => {
      await p.goto(server.url + '/day/' + d);
      await p.locator('.grid-wrap .col.active').waitFor();
    };
    const create = async () => {
      await p.keyboard.press('n');
      await editor.locator('#be-label').fill(label);
      await days.first().click();
    };
    await go(date);
    await create();
    await shot('weekly');
    assert.equal(await alternate.count(), 1, 'the frequency can be set before saving a new block');
    assert.deepEqual(await dates(), ['2027-01-11', '2027-01-25', '2027-02-01']);
    await alternate.click();
    assert.deepEqual(await dates(), ['2027-02-01', '2027-02-15', '2027-03-01']);
    assert.match(await editor.locator('.repeat-preview').innerText(), tr ? /18 Oca.*Yarıyıl tatili/ : /18 Jan.*Winter break/);
    await shot('alternate');
    assert(await editor.evaluate(el => el.querySelector('.repeat-preview').getBoundingClientRect().bottom
      <= el.querySelector('.overlay-footer').getBoundingClientRect().top + 1), 'the footer does not cover the exception notice after choosing a frequency');
    const rows = () => days.evaluateAll(buttons => {
      const positions = new Map();
      for (const el of buttons) {
        const box = el.getBoundingClientRect();
        if (innerWidth <= 600 && Math.min(box.width, box.height) < 44) return [];
        positions.set(box.top, 1 + (positions.get(box.top) ?? 0));
      }
      return [...positions.values()];
    });
    assert.deepEqual(await rows(), [7]);
    if (tr) {
      await p.setViewportSize({ width: 320, height: 640 });
      await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await editor.getByRole('button', { name: 'Her hafta', exact: true }).click();
      await alternate.click();
      assert(await editor.evaluate(el => el.querySelector('.repeat-preview').getBoundingClientRect().bottom
        <= el.querySelector('.overlay-footer').getBoundingClientRect().top + 1), 'preview follows a selection on a short phone');
      assert.deepEqual(await rows(), [4, 3]);
      assert(await editor.locator('.overlay-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await shot('narrow');
    }
    const issues = await editor.locator('.be-repeat').evaluate(async el => (await window.axe.run(el, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
    })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(issues, []);
    await days.nth(2).click();
    assert.deepEqual(await dates(), ['2027-01-06', '2027-02-01', '2027-02-03']);
    await p.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    assert.deepEqual((await api.get('settings')).value.schedule, []);
    await create();
    assert.equal(await alternate.getAttribute('aria-pressed'), 'false', 'a discarded cadence does not leak');
    await alternate.click();
    const saved = key => p.waitForResponse(r => r.request().method() === 'PUT' && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key);
    const writes = Promise.all([saved('settings'), saved('day:' + date)]);
    await editor.locator('button[type=submit]').click();
    assert((await writes).every(r => r.ok()));
    const rules = (await api.get('settings')).value.schedule;
    assert.equal(rules.length, 1);
    assert.deepEqual([rules[0].every, rules[0].days, rules[0].since], [2, [0], date]);
    const blocks = p.locator('.col.active .block').filter({ hasText: label });
    assert.equal(await blocks.count(), 1);
    for (const skipped of ['2027-01-11', '2027-01-18', '2027-01-25']) {
      await go(skipped);
      assert.equal(await blocks.count(), 0, skipped + ' stays free');
    }
    await go('2027-02-01');
    await blocks.first().click();
    assert.equal(await alternate.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await dates(), ['2027-02-15', '2027-03-01', '2027-03-15']);
    const changed = saved('settings');
    await editor.getByRole('button', { name: tr ? 'Her hafta' : 'Every week', exact: true }).press('Enter');
    assert.deepEqual(await dates(), ['2027-02-08', '2027-02-15', '2027-02-22']);
    assert((await changed).ok());
    await go('2027-02-08');
    await blocks.first().waitFor();
    assert.equal(await blocks.count(), 1);
    console.log('PASS', lang, 'new repeat, cancellation, exceptions, alternating weeks and reopening');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
