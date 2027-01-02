// The quarter: goals against its weeks, goals no plan holds, dates to plan around, the weeks shared with the quarters
// beside it, and the look at the goals on the day chosen for it. Run `npm run build` first.
// --shots=<folder> also writes screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) await mkdir(shots, { recursive: true });
const server = await startServer(), browser = await launch();
const Q = 'quarter:2027-Q1', item = (id, text, more = {}) => ({ id, text, done: false, ...more });
const until = async (read, message) => {
  for (let i = 0; i < 60; i++) { if (await read()) return; await new Promise((ok) => setTimeout(ok, 100)); }
  assert.fail('timed out: ' + message);
};
try {
  const api = await demoAccount(client(server.url), { lang: 'tr', history: 0 });
  const read = async (key) => (await api.get(key)).value;
  const write = async (key, value) => { await api.get(key); await api.put(key, value); };
  const settings = await read('settings');
  await write('settings', { ...settings, weekStart: 1,
    exams: [{ id: 'e', name: 'Fizik sınavı', date: '2027-02-25', subject: '', topics: [], daily: 60, session: 30, days: [0], from: 540, to: 1020, review: 1 }],
    exceptions: [{ id: 'x', from: '2027-02-01', to: '2027-02-07', label: 'Ara tatil', applies: 'all' }],
    countdowns: [{ id: 'c', name: 'Annemin doğum günü', date: '1970-03-12', time: null, yearly: true }] });
  const goals = [item('a', 'Kitap taslağını bitir'), item('b', 'Makaleyi gönder'), item('c', 'Haftada üç gün koş'), item('d', 'Sunumu hazırla')];
  await write(Q, { goals, notes: '', nextReview: '2027-02-15' });
  const up = (key, id) => ({ up: { key, id } });
  for (const m of ['01', '02', '03']) await write(`month:2027-${m}`, { goals: [], notes: '', dates: [] });
  await write('month:2027-01', { goals: [item('ma', 'İlk üç bölüm', up(Q, 'a')), item('mb', 'Kaynak taraması', up(Q, 'b'))], notes: '', dates: [] });
  await write('month:2027-02', { goals: [item('md', 'Sunum planı', up(Q, 'd'))], notes: '', dates: [] });
  await write('week:2027-W02', { items: [item('w1', 'Birinci bölüm', { done: true, ...up('month:2027-01', 'ma') }), item('w2', 'İkinci bölüm', up('month:2027-01', 'ma'))], todos: [item('w3', 'Kütüphane', up('month:2027-01', 'mb'))], notes: '' });
  await write('week:2027-W07', { items: [item('w4', 'Üçüncü bölüm', { done: true, ...up('month:2027-01', 'ma') })], notes: '' });
  await write('week:2026-W53', { items: [item('w5', 'Masayı topla')], notes: '' });
  // the same to-do taken into a day counts once
  const day = await read('day:2027-01-12') ?? { columns: [{ from: null, closedAt: null, blocks: [] }], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } };
  await write('day:2027-01-12', { ...day, tasks: [item('t', 'Kütüphane', { same: true, ...up('week:2027-W02', 'w3') })] });

  const open = async (width, height, date) => {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await ctx.newPage();
    await page.clock.setFixedTime(new Date(date + 'T12:00:00'));
    await page.goto(server.url + '/quarter/2027-Q1');
    await page.locator('.q-map li').first().waitFor();
    return page;
  };
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
  const page = await open(1600, 900, '2027-02-17');
  const row = (text) => page.locator('button.q-map-row', { hasText: text });
  await shot(page, 'desktop');
  assert.equal(await page.locator('.q-map-head .num > span').count(), 14, '12 weeks of its own and the two it shares');
  assert.match(await row('Haftada üç gün koş').innerText(), /Henüz plana girmedi/);
  assert.match(await row('Sunumu hazırla').innerText(), /haftaya girmedi/);
  assert.match(await row('Makaleyi gönder').innerText(), /5 haftadır iş yok/);
  assert.match(await row('Kitap taslağını bitir').innerText(), /4 işin 2 tanesi/);
  assert.equal(await row('Kitap taslağını bitir').locator('i.has-work').count(), 2);
  await row('Makaleyi gönder').press('Enter');
  assert.equal(await page.locator('.q-map-work a[href^="/week/"]').count(), 1);
  assert.equal(await page.locator('.q-map-work li').filter({ hasText: 'Kütüphane' }).count(), 1, 'a to-do on a day is the one of its week');
  console.log('PASS the map shows the weeks of each goal and names the ones left behind');

  for (const text of ['Fizik sınavı', 'Ara tatil', 'Annemin doğum günü']) await page.locator('.q-dates-list', { hasText: text }).waitFor();
  const scan = async (theme) => {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.evaluate(axe.source);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ include: '.quarter-screen', exclude: '.link-chip' }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] }))
      .violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])), [], theme);
  };
  await scan('light'); await scan('dark'); await shot(page, 'desktop-dark'); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.getByRole('button', { name: 'Hafta listesi' }).click();
  await until(async () => (await read('settings')).views?.quarter?.weeks === 'table', 'the view is kept with the account');
  await shot(page, 'table'); await scan('light');
  assert.equal(await page.locator('.quarter-weeks tbody tr').count(), 14);
  assert.equal(await page.locator('.quarter-weeks .is-edge').count(), 2);
  assert.match(await page.locator('.quarter-weeks .is-edge').first().innerText(), /3 günü bu çeyrekte/);
  assert.match(await page.locator('.quarter-weeks tr', { has: page.locator('a[href="/week/2027-W08"]') }).innerText(), /Fizik sınavı/);
  await page.getByRole('button', { name: 'Hedeflere göre' }).click();
  console.log('PASS the list keeps the shared weeks and the dates; both views pass the accessibility checks');

  await page.getByRole('button', { name: /Şubat.*Haftada üç gün koş/ }).click();
  await until(async () => (await read('month:2027-02')).goals.some((g) => g.up?.id === 'c'), 'the goal is put into the month');
  await page.locator('.goal-unplanned').waitFor({ state: 'detached' });
  console.log('PASS a goal no plan holds goes into the month with one press');

  const due = page.locator('.quarter-due');
  await due.getByRole('button').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('fieldset').nth(1).locator('input[value=change]').check();
  await dialog.locator('fieldset').nth(1).locator('input.input').fill('Makaleyi dergiye gönder');
  await dialog.locator('fieldset').nth(3).locator('input[value=drop]').check();
  await shot(page, 'review');
  assert.equal((await read(Q)).goals.length, 4, 'nothing changes before saving');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await until(async () => (await read(Q)).reviewed === '2027-02-17', 'the review is kept');
  let doc = await read(Q);
  assert.deepEqual(doc.goals.map((g) => g.text), ['Kitap taslağını bitir', 'Makaleyi dergiye gönder', 'Haftada üç gün koş']);
  assert.equal(doc.nextReview, undefined);
  await due.waitFor({ state: 'detached' });
  await page.keyboard.press('Control+z');
  await until(async () => (await read(Q)).goals.length === 4, 'undo');
  doc = await read(Q);
  assert.deepEqual([doc.goals[1].text, doc.goals[3].id, doc.nextReview, doc.reviewed], ['Makaleyi gönder', 'd', '2027-02-15', undefined]);
  console.log('PASS the goals are looked over on their day, and undo puts them back');

  const settingsButton = page.locator('.quarter-settings-open');
  await settingsButton.click();
  await shot(page, 'settings');
  await page.locator('.quarter-settings-pop .season-select').selectOption('heavy');
  await page.keyboard.press('Escape');
  await until(async () => /Yoğun/.test(await settingsButton.innerText()), 'the button names the season');
  const early = await open(390, 844, '2027-01-02');
  assert.equal(await early.locator('.quarter-due').count(), 0, 'not before its day');
  await early.locator('.quarter-settings-open').click();
  await early.getByRole('button', { name: /Dönem ortası/ }).waitFor({ state: 'detached' });
  await early.keyboard.press('Escape');
  await shot(early, 'phone');
  for (const view of ['Hedeflere göre', 'Hafta listesi']) {
    await early.getByRole('button', { name: view }).click();
    for (const width of [320, 390]) {
      await early.setViewportSize({ width, height: 844 });
      await early.waitForTimeout(200);
      assert.equal(await early.evaluate(() => document.documentElement.scrollWidth), width, `${view}: no sideways scrolling`);
      assert.ok(await early.locator('.quarter-agenda').evaluate((el) => el.scrollWidth <= el.clientWidth), `${view} fits its card at ${width}`);
    }
  }
  await shot(early, 'phone-list');
  await early.getByRole('button', { name: 'Hedeflere göre' }).click();
  await until(async () => (await read('settings')).views?.quarter?.weeks === 'goals', 'back to the goals');
  // work planned for a later week: nothing to warn about
  await write('week:2027-W10', { items: [item('w6', 'Dergi şablonu', up('month:2027-01', 'mb'))], notes: '' });
  // a goal already taken into the next quarter is not asked about again
  await write(Q, { ...await read(Q), carried: { d: '2027-Q2' } });
  const later = await open(1280, 720, '2027-02-17');
  assert.doesNotMatch(await later.locator('button.q-map-row', { hasText: 'Makaleyi gönder' }).innerText(), /iş yok/);
  const last = await open(1280, 720, '2027-03-31');
  await last.locator('.quarter-due button').click();
  await last.locator('dialog[open] input[value=keep]').first().waitFor();
  assert.equal(await last.locator('dialog[open] fieldset').count(), 3, 'the carried goal is settled');
  console.log('PASS season and review date in one menu, phone width, and the check-in on the last day');
} finally {
  await browser.close();
  server.stop();
}
