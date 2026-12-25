// Choose an estimated task in a specific opening without touching the original task.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), b = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice(8);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(s.url), { lang, history: 0 });
    const ctx = await b.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const page = await ctx.newPage();
    const target = new Date();
    target.setDate(target.getDate() + 4);
    const date = iso(target), key = 'day:' + date;
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, subjects: [], wholeDay: false, startHour: 9, endHour: 12, schedule: [], appointmentBuffer: 15,
      calendars: [{ id: 'work', name: 'Work', url: 'https://example.test/work.ics' }] });
    const report = tr ? 'Dosyaları incele' : 'Review the files';
    const call = tr ? 'Müşteriyi ara' : 'Call the client';
    const first = { id: 'first', label: tr ? 'Hazırlık' : 'Preparation', kind: 'deep', start: 615, end: 645, note: '',
      task: { id: 'pre', list: 'day', day: date } };
    const task = (id, text, estimate, extra = {}) => ({ id, text, done: false, estimate, ...extra });
    const tasks = [
      task('report', report, 20, { tags: ['Design'], priority: 1 }),
      task('pre', first.label, 30), task('after', tr ? 'Sunumu paylaş' : 'Share the slides', 30, { after: ['pre'] }),
      task('hold', 'On hold', 15, { waiting: true }), task('big', 'Too long', 90),
      task('blocked', 'Blocked', 15, { after: ['hold'] }), task('unknown', 'No estimate', undefined),
      task('complete', 'Already done', 15, { done: true }),
    ];
    await api.put(key, { columns: [{ from: null, closedAt: null, blocks: [first] }], tasks, notes: '', metrics: {},
      shutdown: { done: false, steps: {} }, focus: { active: null, sessions: [] } });
    await api.put('inbox', { items: [
      task('call', call, 15, { due: date, repeat: { every: 1, unit: 'day' } }),
      task('later', 'Due later', 15, { due: '2099-01-01' }),
    ] });
    const original = await api.get(key), inbox = await api.get('inbox');
    const event = { start: 585, end: 600, title: 'Standup', allDay: false, cal: 'work', uid: 'appointment' };
    let calendarDown = tr;
    await page.route('**/api/calendar?*', route => route.fulfill({ json: calendarDown
      ? { days: {}, errors: [{ id: 'work', error: 'temporary' }] }
      : { days: { [date]: [event] }, errors: [] } }));
    await page.goto(s.url + '/day/' + date);
    const button = page.locator('.day-free');
    const dialog = page.locator('dialog.day-gaps[open]');
    const shot = async name => {
      if (shots) {
        await page.evaluate(() => document.fonts.ready);
        await dialog.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
      }
    };
    await button.click();
    await dialog.waitFor();
    if (calendarDown) {
      const retry = dialog.getByRole('button', { name: 'Takvimi yeniden dene' });
      await retry.waitFor();
      assert.equal(await dialog.locator('.gap-row').count(), 0, 'never offer an unverified opening');
      calendarDown = false;
      await retry.click();
    }
    await dialog.locator('.gap-blank').first().waitFor();
    await shot('openings');
    const choices = dialog.locator('.gap-choices');
    assert.equal(await choices.count(), 2, 'both openings have task choices');
    await choices.first().press('Enter');
    const suggestions = dialog.locator('.gap-task');
    assert.equal(await suggestions.count(), 2, 'first opening excludes work that is still blocked or too long');
    assert((await suggestions.first().innerText()).includes(report));
    await shot('tasks');
    if (tr) {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await shot('narrow');
      assert(await dialog.locator('.overlay-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.setViewportSize({ width: 375, height: 812 });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    }
    await page.evaluate(axe.source);
    const violations = await dialog.evaluate(async el => (await window.axe.run(el, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
    })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(violations, []);
    await suggestions.first().click();
    const label = page.locator('#be-label');
    assert.equal(await label.inputValue(), report);
    assert.equal(await page.locator('dialog[open] .btn.danger').count(), 0, 'an unsaved block cannot be deleted');
    assert(await page.locator('dialog[open] .overlay-footer .right').evaluate(el => {
      const boxes = [...el.querySelectorAll('button')].map(b => b.getBoundingClientRect());
      return boxes[1].left - boxes[0].right >= 8;
    }), 'the save and cancel actions have separate touch targets');
    if (shots) await page.locator('dialog[open]').screenshot({ path: shots + '/' + lang + '-editor.png' });
    assert.equal(await page.locator('#be-subject').inputValue(), 'Design');
    assert.equal(await page.locator('#be-start').inputValue(), '540');
    assert.equal(await page.locator('#be-end').inputValue(), '570', 'round 20 minutes to 30 without touching the buffer');
    await page.keyboard.press('Escape');
    await label.waitFor({ state: 'hidden' });
    assert.equal((await api.get(key)).version, original.version, 'cancel writes nothing');
    assert(await button.evaluate(el => document.activeElement === el));
    await button.click();
    await choices.last().click();
    assert.equal(await suggestions.count(), 3, 'the second opening can follow the planned prerequisite');
    await suggestions.filter({ hasText: call }).click();
    assert.equal(await page.locator('#be-subjects option[value="Design"]').count(), 0, 'cancel does not remember the proposed subject');
    assert.equal(await page.locator('#be-start').inputValue(), '645');
    const saved = page.waitForResponse(r => r.request().method() === 'PUT' && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key);
    await page.locator('dialog[open] button[type=submit].primary').click();
    assert((await saved).ok());
    const applied = (await api.get(key)).value;
    const added = applied.columns[0].blocks.find(b => b.task?.id === 'call');
    assert.deepEqual([added.start, added.end, added.task.list], [645, 660, 'inbox']);
    assert.equal((await api.get('inbox')).version, inbox.version, 'an inbox link does not move or advance the repeating task');
    assert.deepEqual(applied.tasks, original.value.tasks);
    await button.click();
    await choices.last().click();
    assert.equal(await suggestions.filter({ hasText: call }).count(), 0, 'scheduled tasks are not offered again');
    await suggestions.filter({ hasText: report }).click();
    const remembered = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/settings')
      && r.request().postDataJSON().value.subjects?.includes('Design'));
    const stored = page.waitForResponse(r => r.request().method() === 'PUT' && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key);
    await page.locator('dialog[open] button[type=submit].primary').click();
    assert((await remembered).ok());
    assert((await stored).ok());
    const linked = (await api.get(key)).value.columns[0].blocks.find(b => b.task?.id === 'report');
    assert.deepEqual([linked.start, linked.end, linked.task.day, linked.subject], [660, 690, date, 'Design']);
    await page.clock.setFixedTime(new Date(date + 'T11:31:00'));
    await page.reload();
    await button.click();
    await dialog.locator('.gap-blank').first().waitFor();
    assert.equal(await choices.count(), 0, 'tasks never start in elapsed time or run beyond closing');
    await dialog.locator('.gap-blank').first().click();
    assert.equal(await label.inputValue(), '', 'manual blank blocks remain available for backfilling');
    await page.keyboard.press('Escape');
    console.log('PASS', lang, 'available tasks, appointment buffer, dependency, cancel, linked repeat and no duplicate');
    await ctx.close();
  }
} finally {
  await b.close();
  s.stop();
}
