// Daily values: opt-in page, starter sets, week grid, weekly turn, rename, order, delete with undo, and the shutdown's list.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const now = new Date(2026, 10, 26, 20); // a Thursday evening
const t = iso(now), before = iso(new Date(2026, 10, 25)), after = iso(new Date(2026, 10, 27));
const shots = process.env.VALUES_SHOTS ?? `${process.env.TEMP ?? '/tmp'}/values`; mkdirSync(shots, { recursive: true });
const s = await startServer(), b = await launch();
try {
  const api = await demoAccount(client(s.url), { lang: 'tr', today: now });
  const c = await b.newContext({ locale: 'tr', reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  const p = await c.newPage(); await p.clock.setFixedTime(now); const errors = []; p.on('pageerror', e => errors.push(e.message));
  const doc = async key => (await api.get(key)).value;
  const until = async (read, want, what) => { let got; for (let i = 0; i < 40; i++) { got = await read(); try { assert.deepEqual(got, want); return; } catch { await new Promise(r => setTimeout(r, 100)); } } assert.deepEqual(got, want, what); };
  const names = async () => ((await doc('settings')).values ?? []).map(v => v.name);

  await p.goto(s.url + '/values'); await p.waitForURL(s.url + '/');
  const settings = await doc('settings');
  await api.put('settings', { ...settings, features: { ...settings.features, values: true } });
  await p.goto(s.url + '/values'); await p.locator('.vl-empty').waitFor();
  assert.equal(await p.locator('.rail a[href="/values"]').count(), 1);
  console.log('PASS values: off by default, in the menu once turned on');

  await p.getByRole('button', { name: 'Bu dördüyle başla' }).click();
  await p.locator('.vl-row[data-focus]').waitFor();
  const starters = ['İsraf etmedim', 'Ahlaklı davrandım', 'Sabırlı oldum', 'Sözümü tuttum'];
  await until(names, starters, 'the starters are saved');
  const [waste, moral] = (await doc('settings')).values;
  const cell = (v, d) => p.locator('.vl-list li').filter({ hasText: v.name }).locator('.vl-cell').nth((new Date(d + 'T12:00').getDay() + 6) % 7);
  await cell(waste, t).click(); await cell(moral, t).click(); await cell(waste, before).click(); await cell(moral, t).click();
  await until(async () => (await doc('day:' + t)).values, [waste.id], 'marks are stored on the day and can be taken back');
  await until(async () => (await doc('day:' + before)).values, [waste.id]);
  assert.equal(await cell(waste, t).getAttribute('aria-pressed'), 'true');
  assert.equal(await cell(waste, after).isDisabled(), true, 'the future is locked');
  await p.getByText('2 gün işaretli').waitFor({ state: 'attached' });
  const weekAddress = p.url();
  // Monday to Thursday, two of them marked: half a bar, not two sevenths
  const bars = p.locator('.vl-list li').first().locator('.vl-trend i');
  assert.equal(await bars.last().evaluate(el => el.style.height), '50%', 'this week is measured by the days there have been'); assert.equal(await bars.first().getAttribute('data-empty'), 'true');
  const todayCell = cell(waste, t);
  await todayCell.focus();
  await p.keyboard.press('ArrowRight');
  assert.equal(p.url(), weekAddress, 'an arrow into a locked day does not jump to another week');
  assert.equal(await todayCell.evaluate(el => el === document.activeElement), true, 'the last unlocked day keeps focus');
  await p.keyboard.press('ArrowDown');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.cell), '1:3', 'arrow keys move between cells');
  await p.reload(); await p.locator('.vl-cell[aria-pressed=true]').first().waitFor();
  assert.equal(await p.locator('.vl-cell[aria-pressed=true]').count(), 2, 'marks survive a reload');
  console.log('PASS values: marks are kept per day, past days open, future locked, keys');

  const focus = await p.locator('.vl-focus strong').textContent();
  await p.locator('.stepper a').last().click(); await p.waitForURL('**/values/2026-W49');
  assert.notEqual(await p.locator('.vl-focus strong').textContent(), focus, 'the next week takes the next value');
  await p.locator('.stepper a').nth(1).click(); await p.waitForURL('**/values/2026-W48');

  const open = async v => { await p.locator('li .vl-name').filter({ hasText: v }).click(); await p.locator('.vl-dialog[open]').waitFor(); };
  const dialog = p.locator('.vl-dialog'), button = name => dialog.getByRole('button', { name, exact: true });
  await p.locator('.vl-add input').fill('Dinledim'); await p.locator('.vl-add button').click();
  await until(names, [...starters, 'Dinledim']);
  assert.equal(await p.locator('.vl-focus strong').textContent(), focus, 'a longer list leaves this week its value');
  await open('Dinledim'); await dialog.getByLabel('Değer', { exact: true }).fill('Sözünü kesmeden dinledim'); await dialog.getByLabel('Senin için anlamı').fill('Karşımdaki bitirmeden konuşmadım'); await button('Kaydet').click();
  await until(async () => (await doc('settings')).values.at(-1).note, 'Karşımdaki bitirmeden konuşmadım', 'what it means is kept');
  await p.locator('.vl-name').filter({ hasText: 'Karşımdaki bitirmeden konuşmadım' }).waitFor();
  // the nine dots: dragged or with the arrow keys, and only once it is agreed to
  const shown = () => p.locator('.vl-list .vl-name b').allTextContents(), sure = p.locator('.confirm-dialog[open]');
  const drag = async (from, to, drop = true) => {
    const a = await p.locator('.vl-grip').nth(from).boundingBox(), z = await p.locator('.vl-grip').nth(to).boundingBox(), x = a.x + a.width / 2;
    await p.mouse.move(x, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(x, a.y + a.height / 2 + 8); await p.mouse.move(x, z.y + z.height / 2 + Math.sign(to - from) * 6, { steps: 6 });
    if (drop) await p.mouse.up();
  };
  const five = [...starters, 'Sözünü kesmeden dinledim'], moved = [...starters.slice(0, 3), five[4], starters[3]];
  await drag(4, 3, false); await p.screenshot({ path: `${shots}/drag-1440.png` }); await p.mouse.up();
  await sure.waitFor(); assert.ok((await sure.innerText()).includes('“Sözünü kesmeden dinledim” 4. sıraya taşınsın mı?'));
  assert.ok((await sure.innerText()).includes(`yine “${focus}”`), 'it says what happens to the week'); await p.screenshot({ path: `${shots}/sure-1440.png` });
  await sure.getByRole('button', { name: 'Vazgeç' }).click(); await sure.waitFor({ state: 'detached' }); await p.locator('ul[data-sorting]').waitFor({ state: 'detached' });
  assert.deepEqual(await names(), five, 'not agreed to, not moved'); assert.deepEqual(await shown(), five);
  await drag(4, 3); await sure.getByRole('button', { name: 'Taşı' }).click(); await until(names, moved); assert.deepEqual(await shown(), moved);
  await drag(0, 2); await p.keyboard.press('Escape'); await until(names, moved);
  await p.locator('.vl-grip').first().focus(); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  assert.ok((await p.locator('.vl-list [role=status]').innerText()).endsWith('3/5')); await p.keyboard.press('Escape'); await p.locator('ul[data-sorting]').waitFor({ state: 'detached' });
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await sure.getByRole('button', { name: 'Taşı' }).click(); await until(names, [moved[1], moved[0], ...moved.slice(2)]);
  await p.locator('.vl-grip').nth(1).focus(); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await sure.getByRole('button', { name: 'Taşı' }).click(); await until(names, moved);
  assert.equal(await p.locator('.vl-focus strong').textContent(), focus, 'the week keeps its value through it all');
  // another value for the week
  const pick = p.locator('.vl-pick[open]');
  await p.getByRole('button', { name: 'Değiştir', exact: true }).click(); await pick.waitFor(); assert.equal(await pick.locator('[aria-current]').innerText(), focus);
  await p.waitForTimeout(250); await p.screenshot({ path: `${shots}/pick-1440.png` });
  await pick.getByRole('button', { name: 'Sabırlı oldum' }).click(); await p.locator('.vl-focus strong').filter({ hasText: 'Sabırlı oldum' }).waitFor();
  assert.equal(await p.locator('.vl-focus small').innerText(), 'Gelecek hafta: Sözünü kesmeden dinledim', 'the turn goes on from it');
  await p.getByRole('button', { name: 'Geri al' }).click(); await p.locator('.vl-focus strong').filter({ hasText: focus }).waitFor();
  await open('Sabırlı oldum'); await dialog.getByLabel('Bu haftanın değeri olsun').check(); await button('Kaydet').click(); await p.locator('.vl-focus strong').filter({ hasText: 'Sabırlı oldum' }).waitFor();
  await open('Sabırlı oldum'); await dialog.getByText('Bu haftanın değeri bu.').waitFor(); await button('Vazgeç').click();
  await p.getByRole('button', { name: 'Değiştir', exact: true }).click(); await pick.getByRole('button', { name: focus }).click(); await p.locator('.vl-focus strong').filter({ hasText: focus }).waitFor();
  console.log('PASS values: order by the nine dots, asked first; the week given another value');
  await open('İsraf etmedim'); assert.equal(await dialog.locator('i[data-on]').count(), 2, 'its last weeks'); await button('Sil').click(); await until(async () => (await names()).length, 4);
  await p.getByRole('button', { name: 'Geri al' }).click(); await until(async () => (await names())[0], 'İsraf etmedim', 'undo puts it back in place');
  assert.equal(await p.locator('.vl-cell[aria-pressed=true]').count(), 2, 'with its marks');
  console.log('PASS values: weekly turn, add, rename, meaning, move, delete and undo');

  // archived: out of the list with its marks kept, and back in its place
  const order = await names();
  await open(focus); await button('Arşivle').click();
  await p.locator('.vl-list .vl-name').filter({ hasText: focus }).waitFor({ state: 'detached' });
  assert.notEqual(await p.locator('.vl-focus strong').textContent(), focus, 'the week goes to the next one');
  await p.getByRole('button', { name: 'Geri al' }).click(); await p.locator('.vl-focus strong').filter({ hasText: focus }).waitFor();
  await open('İsraf etmedim'); await button('Arşivle').click(); await p.locator('.vl-archive summary').click();
  await p.locator('.vl-archive .vl-name').click(); assert.equal(await dialog.locator('i[data-on]').count(), 2, 'its history stays');
  assert.equal(await button('Arşivle').count(), 0); await button('Vazgeç').click();
  await p.screenshot({ path: `${shots}/archive-1440.png`, fullPage: true });
  for (const [w, h, v] of [[1440, 900, 'İsraf etmedim'], [1440, 900, 'Sabırlı oldum'], [390, 844, 'İsraf etmedim'], [360, 740, 'Sabırlı oldum']]) {
    await p.setViewportSize({ width: w, height: h }); await p.locator('.vl-name').filter({ hasText: v }).click(); await p.locator('.vl-dialog[open]').waitFor(); await p.waitForTimeout(300);
    assert.equal(await dialog.locator('.vl-history-map').count(), v === 'İsraf etmedim' ? 1 : 0, 'the days are drawn once there is one');
    const row = await dialog.locator('.overlay-footer .btn').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().top + x.offsetHeight / 2))); assert.ok(Math.max(...row) - Math.min(...row) <= 2, 'one row of buttons at ' + w + ': ' + row);
    await p.screenshot({ path: `${shots}/dialog-${w}.png` });
    if (w === 1440) await p.screenshot({ path: `${shots}/dialog-${v.slice(0, 2)}.png` });
    await button('Vazgeç').click(); await dialog.waitFor({ state: 'detached' });
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.getByRole('button', { name: 'Arşivden çıkar' }).click(); await p.locator('.vl-archive').waitFor({ state: 'detached' });
  assert.deepEqual(await names(), order); assert.equal(await p.locator('.vl-cell[aria-pressed=true]').count(), 2);
  console.log('PASS values: archive, undo, restore');

  // Franklin's virtues carry his words until the owner writes their own, or none
  const own = (await doc('settings')).values, all = await doc('settings');
  await api.put('settings', { ...all, values: [{ id: 'f', name: 'Düzen' }, { id: 'g', name: 'İtidal', note: '' }, ...own] });
  await p.goto(s.url + '/values'); await p.locator('.vl-name').filter({ hasText: 'Her eşyanın bir yeri' }).waitFor();
  assert.equal(await p.locator('li').filter({ hasText: 'İtidal' }).locator('.vl-name > span').count(), 0, 'a cleared meaning stays cleared');
  await open('Düzen'); await button('Kaydet').click(); await dialog.waitFor({ state: 'detached' });
  assert.equal((await doc('settings')).values[0].note, undefined, 'saved as it came, it stays his');
  await api.put('settings', { ...(await doc('settings')), values: own });
  console.log('PASS values: the virtues explain themselves');

  await p.goto(s.url + '/values'); await p.locator('.vl-cell[aria-pressed=true]').first().waitFor();
  for (const [w, h, theme] of [[1440, 900, 'light'], [390, 844, 'dark']]) {
    await p.setViewportSize({ width: w, height: h }); await p.evaluate(x => { document.documentElement.dataset.theme = x; }, theme); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no overflow at ' + w);
    const box = await p.locator('.vl-cell').first().boundingBox(); assert.ok(box.width >= 40 && box.height >= 44, 'touch size ' + JSON.stringify(box));
    if (w === 390) {
      await drag(0, 1); await sure.waitFor(); await p.waitForTimeout(300); await p.screenshot({ path: `${shots}/sure-390.png` }); { const q = await sure.boundingBox(); assert.ok(Math.abs(q.x - (390 - q.x - q.width)) <= 1, 'the question stands in the middle ' + JSON.stringify(q)); } await sure.getByRole('button', { name: 'Vazgeç' }).click(); await sure.waitFor({ state: 'detached' });
      await p.getByRole('button', { name: 'Değiştir', exact: true }).click(); await pick.waitFor(); await p.waitForTimeout(250); await p.screenshot({ path: `${shots}/pick-390.png` }); await p.keyboard.press('Escape'); await pick.waitFor({ state: 'detached' });
      assert.equal(await p.locator('.vl-cell').count(), 5, 'a phone marks one day at a time');
      const day = p.locator('.vl-days button'); assert.equal(await day.nth(3).getAttribute('aria-pressed'), 'true', 'today first'); assert.equal(await day.nth(4).isDisabled(), true);
      await day.nth(2).click(); assert.equal(await p.locator('.vl-cell[aria-pressed=true]').count(), 1, 'yesterday shows its own marks'); await day.nth(3).click();
    }
    await p.screenshot({ path: `${shots}/values-${w}-${theme}.png`, fullPage: true });
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  const d = await doc('day:' + t); await api.put('day:' + t, { ...d, metrics: { ...d.metrics, deep: 1.5 } });
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    await p.setViewportSize({ width: w, height: h }); await p.goto(s.url + '/day'); await p.locator('.vl-line').filter({ hasText: focus }).waitFor();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the day fits at ' + w);
    if (w === 390) for (const width of [390, 360]) {
      await p.setViewportSize({ width, height: h });
      const tops = await p.locator('.day-title .title-actions').evaluate(el => [...el.querySelectorAll('.btn')].filter(x => x.offsetParent).map(x => Math.round(x.getBoundingClientRect().top + x.offsetHeight / 2)));
      assert.ok(tops.length >= 5 && Math.max(...tops) - Math.min(...tops) <= 2, `the day's actions are on one row at ${width}: ${tops}`);
    }
    await p.screenshot({ path: `${shots}/day-${w}.png` });
  }
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    await p.setViewportSize({ width: w, height: h }); await p.goto(s.url + '/review/2026-W48'); await p.locator('.wr-value').filter({ hasText: '0 gün işaretli' }).waitFor(); await p.locator('.wr-stats').waitFor();
    assert.ok((await p.locator('.wr-value').innerText()).includes(focus)); assert.ok((await p.locator('.wr-value').innerText()).includes('Gelecek hafta: '));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the review fits at ' + w);
    await p.screenshot({ path: `${shots}/review-${w}.png` });
  }
  await p.goto(s.url + '/day/' + before); await p.locator('.day-title').waitFor(); assert.equal(await p.locator('.vl-line').count(), 0, 'only on today');
  await p.goto(s.url + '/shutdown'); const list = p.locator('.vl-today'); await list.waitFor();
  assert.equal(await list.locator('input:checked').count(), 1, 'the shutdown shows today');
  assert.ok((await list.locator('label').first().innerText()).startsWith(focus), 'the week’s value comes first');
  assert.ok((await p.locator('.shutdown-summary').innerText()).includes('1,5'), 'amounts are written the Turkish way');
  await list.getByLabel('Ahlaklı davrandım').click();
  await until(async () => (await doc('day:' + t)).values, [waste.id, moral.id], 'and marks it');
  await p.screenshot({ path: `${shots}/shutdown-1440.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS values: the shutdown asks for today; screenshots in ' + shots);
} finally { await b.close(); s.stop(); }
