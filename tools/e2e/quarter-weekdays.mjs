// Compare weekday focus across a leap quarter and follow an individual day's link.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
const browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice('--shots='.length);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, weekStart: tr ? 1 : 0, schedule: [] });
    const rows = [
      ['2023-12-31', 600], ['2024-01-01', 120], ['2024-01-08', 75], ['2024-01-02', 60],
      ['2024-01-03', 30], ['2024-01-09', 90], ['2024-01-04', 45], ['2024-02-29', 150],
      ['2024-03-01', 120], ['2024-03-02', 30], ['2024-03-31', 0], ['2024-04-01', 600],
    ];
    for (const [date, minutes] of rows) {
      await api.put('day:' + date, {
        columns: [{ from: null, closedAt: null, blocks: [] }], notes: '', tasks: [],
        metrics: { deep: minutes / 60 }, shutdown: { done: minutes > 0, steps: {} },
        focus: { active: null, sessions: [] },
      });
    }
    const ctx = await browser.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await ctx.newPage();
    await page.goto(server.url + '/quarter/2024-Q1');
    await page.locator('.q-week-meta button').click();
    const summary = page.locator('dialog.q-summary[open]');
    await summary.locator('tfoot').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const capture = async name => {
      if (shots) await summary.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
    };
    const total = tr ? '12 sa' : '12 h';
    assert.equal(await summary.locator('tfoot td').first().innerText(), total);
    assert.equal(await summary.locator('tfoot td').last().innerText(), '9');
    await capture('months');
    const byDay = summary.getByRole('button', { name: tr ? 'Haftanın günleri' : 'By weekday' });
    assert.equal(await byDay.count(), 1);
    await byDay.click();
    const weekdays = summary.locator('tbody tr');
    assert.equal(await weekdays.count(), 7);
    assert.match(await weekdays.first().innerText(), tr ? /Pazartesi/ : /Sunday/);
    assert.equal(await summary.locator('tfoot td').first().innerText(), total);
    assert.equal(await summary.locator('tfoot td').last().innerText(), tr ? '8 dk' : '8 m');
    await capture('weekdays');
    const thursday = summary.getByRole('button', { name: tr ? /Perşembe/ : /Thursday/ });
    await thursday.press('Enter');
    const leap = summary.locator('a[href="/day/2024-02-29"]');
    await leap.waitFor();
    assert.equal(await summary.locator('a[href^="/day/"]').count(), 2);
    assert.match(await summary.locator('.q-records p').innerText(), tr ? /13 günün 2/ : /2 of 13/);
    assert.match(await thursday.locator('xpath=ancestor::tr').innerText(), tr ? /15 dk/ : /15 m/);
    assert.equal(await summary.locator('a[href^="/day/"]').first().getAttribute('href'), '/day/2024-02-29');
    await capture('records');
    await page.evaluate(axe.source);
    const issues = await summary.evaluate(async el => (await window.axe.run(el, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
    })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(issues, []);
    if (tr) {
      await page.setViewportSize({ width: 320, height: 640 });
      const fits = () => summary.locator('.overlay-body').evaluate(el => innerWidth === 320 && el.scrollWidth <= el.clientWidth + 1);
      for (let i = 0; i < 40 && !await fits(); i++) await page.waitForTimeout(50); // the new size is laid out a frame or two later
      assert(await fits(), 'the table fits a small phone');
    }
    await leap.click();
    await page.waitForURL('**/day/2024-02-29');
    console.log('PASS', lang, 'month totals, weekday order, elapsed-day averages, leap day, accessibility and drill-down');
    // Return to the same quarter two days in. Later records must not change either average.
    await page.clock.setFixedTime(new Date(2024, 0, 2, 12));
    await page.goto(server.url + '/quarter/2024-Q1');
    await page.locator('.q-week-meta button').click();
    await byDay.click();
    assert.equal(await summary.locator('tfoot td').first().innerText(), tr ? '3 sa' : '3 h');
    assert.equal(await summary.locator('tfoot td').last().innerText(), tr ? '1 sa 30 dk' : '1 h 30 m');
    assert.equal(await summary.locator('tbody tr').filter({ hasText: '—' }).count(), 5);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await capture('partial');
    console.log('PASS', lang, 'future dates excluded from totals and averages');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
