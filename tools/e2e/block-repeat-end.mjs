import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { saveSettings } from '../lib/settings.mjs';

const server = await startServer(), browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice(8);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    await api.put('settings', { ...(await api.get('settings')).value, schedule: [], exceptions: [], templates: [] });
    const ctx = await browser.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await p.addInitScript({ content: axe.source });
    await p.clock.setFixedTime(new Date('2026-12-25T12:00:00'));
    const shot = async (el, name) => {
      if (shots) {
        await p.evaluate(() => document.fonts.ready);
        await el.screenshot({ path: shots + '/' + lang + '-' + name + '.png' });
      }
    };
    const go = async d => {
      await p.goto(server.url + '/day/' + d);
      await p.locator('.grid-wrap .col.active').waitFor();
    };
    const saved = key => p.waitForResponse(r => r.request().method() === 'PUT' && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key);
    const date = '2027-01-04', end = '2027-01-18';
    const name = tr ? 'Atölye' : 'Workshop';
    const editor = p.locator('.block-editor-sheet[open]');
    const limit = root => root.locator('.repeat-end input[type=date]');
    const block = p.locator('.col.active .block').filter({ hasText: name });
    const dates = () => editor.locator('.repeat-preview time').evaluateAll(els => els.map(el => el.dateTime));
    await go(date);
    await p.keyboard.press('n');
    await editor.locator('#be-label').fill(name);
    await editor.locator('.day-chips button').first().click();
    assert.equal(await editor.locator('.repeat-end button').count(), 1, 'a new rule offers an optional end');
    await shot(editor, 'open');
    await editor.locator('.repeat-end button').click();
    await limit(editor).fill('2027-01-03');
    assert(!(await limit(editor).evaluate(el => el.checkValidity())), 'cannot end before creation');
    await limit(editor).fill(end);
    assert.deepEqual(await dates(), ['2027-01-11', end]);
    await editor.locator('.repeat-preview').scrollIntoViewIfNeeded();
    await shot(editor, 'until');
    const audit = async root => {
      const problems = await root.evaluate(async el => (await window.axe.run(el, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
      })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
      assert.deepEqual(problems, []);
    };
    await audit(editor.locator('.repeat-end'));
    const writes = Promise.all([saved('settings'), saved('day:' + date)]);
    await editor.locator('button[type=submit]').click();
    assert((await writes).every(r => r.ok()));
    const rules = async () => (await api.get('settings')).value.schedule;
    assert.equal((await rules())[0].until, end);
    await go('2027-01-25');
    assert.equal(await block.count(), 0, 'a later Monday is free');
    await go(end);
    await block.click();
    assert.deepEqual(await dates(), [], 'there is no further occurrence on the final day');
    assert.equal(await limit(editor).inputValue(), end);
    const resumed = saved('settings');
    await editor.locator('.repeat-end button').click();
    assert((await resumed).ok());
    assert.deepEqual(await dates(), ['2027-01-25', '2027-02-01', '2027-02-08']);
    await p.keyboard.press('Escape');
    const placed = saved('day:2027-01-25');
    await go('2027-01-25');
    await block.waitFor();
    assert((await placed).ok());
    await p.goto(server.url + '/settings/day');
    const schedule = p.locator('section[aria-labelledby="s-sched"]');
    await schedule.locator('.set-toggle').click();
    const row = schedule.locator('.repeat-item').first();
    await shot(row, 'settings-open');
    await row.locator('.repeat-end button').click();
    await limit(row).fill(end);
    const [field, clear] = await Promise.all([limit(row).boundingBox(), row.locator('.repeat-end button').boundingBox()]);
    assert(clear.y < field.y + field.height && clear.x >= field.x + field.width, 'the clear button stays beside the date');
    await shot(row, 'settings');
    assert.equal((await rules())[0].until, undefined, 'editing Settings is a draft');
    const edited = saved('settings');
    await saveSettings(p);
    assert((await edited).ok());
    assert.equal((await rules())[0].until, end);
    await schedule.getByRole('button', { name: tr ? 'Ders programı içe aktar' : 'Import a timetable', exact: true }).click();
    const dialog = p.locator('dialog.sched-import[open]');
    await dialog.getByRole('button', { name: tr ? 'Tablo yapıştır' : 'Paste a table', exact: true }).click();
    await dialog.locator('textarea').fill('Mon 12:00-13:00 Algebra\nTue 14:00-15:00 Studio');
    await dialog.locator('.repeat-end button').click();
    await limit(dialog).fill('2027-05-31');
    await shot(dialog, 'import');
    await dialog.locator('button[type=submit]').click();
    const imported = saved('settings');
    await saveSettings(p);
    assert((await imported).ok());
    assert.deepEqual((await rules()).map(r => r.until), [end, '2027-05-31', '2027-05-31']);
    const retired = saved('day:2027-01-25');
    await go('2027-01-25');
    assert((await retired).ok());
    assert.equal(await block.count(), 0, 'an untouched copy on a previously opened day respects the shorter schedule');
    const ended = { ...(await rules())[0], since: '2026-11-02', until: '2026-12-21' };
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, schedule: [ended, { ...ended, id: 'today', until: '2026-12-25' }] });
    await p.goto(server.url + '/settings/day');
    await schedule.locator('.set-toggle').click();
    const marks = await schedule.locator('.repeat-item > span').allTextContents();
    assert.deepEqual(marks.map(text => text.endsWith(tr ? 'Bitti' : 'Ended')), [true, false], 'only a repeat past its last day is marked');
    await shot(schedule, 'ended');
    console.log('PASS', lang, 'end boundary, clear, settings draft, import and previously opened days');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
