// A long task fits around a meeting only if the user opts in to splitting it.
import assert from 'node:assert/strict';
import axe from 'axe-core';
import { mkdir } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const server = await startServer();
const browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice('--shots='.length);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang });
    const ctx = await browser.newContext({ viewport: tr ? { width: 375, height: 812 } : { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await ctx.newPage();
    const target = new Date();
    target.setDate(target.getDate() + 5);
    const date = iso(target);
    const key = 'day:' + date;
    await api.put('settings', { ...(await api.get('settings')).value, wholeDay: false, startHour: 9, endHour: 13,
      interruptionReserve: 0, appointmentBuffer: 0, schedule: [] });
    const label = tr ? 'Araştırma raporunu yaz' : 'Write the research report';
    const meeting = { id: 'sync', start: 630, end: 690, kind: 'meeting', note: '', label: tr ? 'Ekip toplantısı' : 'Team meeting' };
    await api.put(key, {
      ...(await api.get(key)).value,
      columns: [{ from: null, closedAt: null, blocks: [meeting] }],
      tasks: [
        { id: 'report', text: label, done: false, estimate: 135, priority: 1, due: date, dueTime: '11:45' },
        { id: 'send', text: tr ? 'Raporu paylaş' : 'Share the report', done: false, after: ['report'], estimate: 15, due: date, dueTime: '12:30' },
        { id: 'mail', text: tr ? 'E-postaları yanıtla' : 'Reply to emails', done: false },
      ],
    });
    await api.put('inbox', { ...(await api.get('inbox')).value, items: [] });
    await page.goto(server.url + '/day/' + date);
    const dialog = page.locator('dialog[open].draft-sheet');
    const open = async () => {
      await page.locator('.draft-btn').click();
      await dialog.locator('[data-reason="too-long"]').waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const capture = async state => {
      if (shots) await dialog.screenshot({ path: shots + '/' + lang + '-' + state + '.png' });
    };
    await open();
    await capture('initial');
    const capacity = dialog.locator('.draft-capacity');
    const summary = capacity.locator('summary');
    assert.match(await summary.innerText(), tr ? /3 sa boş/ : /3 h free/);
    await summary.click();
    assert.deepEqual(await capacity.locator('li > span:first-child').allTextContents(), ['09:00–10:30', '11:30–13:00']);
    await summary.click();
    const split = dialog.getByRole('button', { name: tr ? /2 bloğa böl/ : /Split into 2 blocks/ });
    const whole = dialog.getByRole('button', { name: tr ? /Tek blokta tut/ : /Keep together/ });
    const placed = dialog.locator('[data-draft-kind="placed"]');
    const apply = dialog.locator('button.btn.primary');
    assert.equal(await placed.count(), 0);
    assert(await apply.isDisabled());
    await split.press('Enter');
    await whole.waitFor();
    assert(await whole.evaluate(el => el === document.activeElement), 'the keyboard action keeps focus');
    await page.keyboard.press('Tab');
    assert.equal(await placed.count(), 3);
    assert.match(await dialog.locator('.draft-summary').innerText(), tr ? /2\/3 görev planlandı · 3 blok/ : /2 of 3 tasks scheduled · 3 blocks/);
    assert.match(await placed.nth(1).innerText(), tr ? /Bölüm 2\/2/ : /Part 2 of 2/);
    assert.match(await placed.last().innerText(), /12:15–12:30/);
    const late = dialog.locator('.draft-late');
    assert.equal(await late.count(), 1, 'only the final part determines lateness and exact deadlines are on time');
    assert.match(await late.innerText(), tr ? /11:45.*30 dk/ : /11:45.*30 m/);
    await capture('split');
    await summary.press('Enter');
    assert.match(await summary.innerText(), tr ? /30 dk boş/ : /30 m free/);
    assert.deepEqual(await capacity.locator('li > span:first-child').allTextContents(), ['12:30–13:00']);
    await capture('openings');
    await page.evaluate(axe.source);
    const audit = async () => {
      const issues = await dialog.evaluate(async el => (await window.axe.run(el, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
      })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
      assert.deepEqual(issues, [], 'dialog accessibility');
    };
    await audit();
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await capture('dark');
    await audit();
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await summary.press('Enter');
    const fits = () => dialog.evaluate(el => [el, ...el.querySelectorAll('.overlay-body, .draft-task-row, .draft-timeline li')]
      .every(node => node.scrollWidth <= node.clientWidth + 1));
    assert(await fits(), 'no horizontal scrolling');
    if (tr) {
      await page.setViewportSize({ width: 320, height: 640 });
      assert(await fits(), 'narrow layout fits');
      await page.setViewportSize({ width: 375, height: 812 });
    }
    await whole.click();
    assert.equal(await placed.count(), 0);
    assert.equal(await late.count(), 0);
    await split.click();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal((await api.get(key)).value.columns.length, 1);
    await open();
    assert.equal(await placed.count(), 0, 'split choices are local to a single draft');
    await split.click();
    if (!tr) {
      const moved = (await api.get(key)).value;
      moved.tasks[0].dueTime = '12:15';
      const remote = await api.put(key, moved);
      await apply.click();
      await dialog.getByText('The day changed — review the draft again', { exact: true }).waitFor({ timeout: 5000 });
      assert.equal((await api.get(key)).version, remote.version, 'changed deadlines need a fresh review even when the hours still fit');
      assert.equal(await late.count(), 0, 'new deadline matches the end of the last part');
      console.log('PASS recheck a changed deadline before saving');
    }
    await apply.click();
    const undo = page.getByRole('button', { name: tr ? 'Geri al' : 'Undo', exact: true });
    await undo.waitFor();
    const saved = (await api.get(key)).value;
    assert.equal(saved.columns.length, 2);
    assert.equal(saved.tasks.length, 3);
    const parts = saved.columns[1].blocks.filter(b => b.task?.id === 'report');
    assert.deepEqual(parts.map(b => [b.start, b.end, b.task.day]), [[540, 630, date], [690, 735, date]]);
    assert.notEqual(parts[0].id, parts[1].id);
    const restored = page.waitForResponse(r => r.request().method() === 'PUT'
      && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key);
    await undo.click();
    assert((await restored).ok());
    assert.equal((await api.get(key)).value.columns.length, 1);
    console.log('PASS', lang, 'preview, split, revert, cancel, save linked parts and undo');
    if (!tr) {
      await open();
      await split.click();
      await apply.click();
      await undo.waitFor();
      const edited = (await api.get(key)).value;
      edited.columns.at(-1).blocks[0].note = 'Updated from another device';
      const remote = await api.put(key, edited);
      await undo.click();
      await page.getByText('The draft revision is no longer available to undo.', { exact: true }).waitFor();
      assert.equal((await api.get(key)).version, remote.version, 'undo must not overwrite a block edited on another device');
      console.log('PASS undo preserves edits within the active revision');
      const rename = async text => {
        const saved = page.waitForResponse(r => r.request().method() === 'PUT'
          && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/' + key
          && r.request().postDataJSON().value.tasks.some(t => t.id === 'report' && t.text === text));
        await page.locator('.check-row.grabbable textarea').first().fill(text);
        assert((await saved).ok());
        return (await api.get(key)).value;
      };
      const linked = day => day.columns.at(-1).blocks.filter(b => b.task?.id === 'report');
      const renamed = await rename('Revise the report');
      assert.deepEqual(linked(renamed).map(b => b.label), ['Revise the report', 'Revise the report']);
      Object.assign(linked(renamed)[1], { label: 'Prepare charts', taskLabelCustom: true });
      await api.put(key, renamed);
      await page.reload();
      const next = await rename('Edit the report');
      assert.deepEqual(linked(next).map(b => b.label), ['Edit the report', 'Prepare charts']);
      console.log('PASS linked draft parts track task renames and preserve custom labels');
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
