// The planning steps of the day, month, quarter and year, and the parts every planning flow shares: jumping between
// steps, a plan left half-way, taking from the plan above, carrying over, dragging onto the board, and what is saved.
//   node tools/e2e/plan-flow.mjs [--shots=folder]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const now = new Date('2027-02-10T08:00:00'); // a Wednesday
const server = await startServer(), browser = await launch();
const pass = (label) => console.log('PASS ' + label);
try {
  const api = await demoAccount(client(server.url), { today: now, lang: 'en', history: 0 });
  const get = async (key) => (await api.get(key)).value;
  const until = async (key, ok) => { let v; for (let i = 0; i < 60; i++) { v = await get(key); if (v && ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); } assert.fail(`${key} was not saved as expected: ${JSON.stringify(v)?.slice(0, 600)}`); };
  const item = (id, text, more = {}) => ({ id, text, done: false, ...more });
  const settings = await get('settings');
  await api.put('settings', { ...settings, lang: 'en', startHour: 9, endHour: 17, wholeDay: false, schedule: [], templates: [], exceptions: [], calendars: [], exams: [], defaultBlockMinutes: 60,
    features: { ...settings.features, longTerm: true, inbox: true } });
  const quiet = { notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } };
  const blank = { ...quiet, columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [] };
  for (let d = 1; d <= 28; d++) await api.put(`day:2027-02-${String(d).padStart(2, '0')}`, blank);
  await api.put('day:2027-02-09', { ...blank, tasks: [item('y1', 'Call the bank', { estimate: 30 }), item('y2', 'Done already', { done: true }), item('y3', 'Leave here')] });
  await api.put('day:2027-02-10', { ...blank, tasks: [item('t1', 'Write the talk', { estimate: 120 })], columns: [{ from: null, closedAt: null, blocks: [{ id: 'b1', start: 660, end: 720, label: 'Class', note: '', kind: 'meeting' }] }] });
  await api.put('inbox', { items: [item('i1', 'Pay the rent', { due: '2027-02-10', estimate: 15 }), item('i2', 'Someday thing', { someday: true })] });
  await api.put('week:2027-W06', { items: [item('w1', 'Finish chapter two')], priorities: [], todos: [item('w2', 'Book the room')], notes: '' });
  for (const w of ['05', '07', '08']) await api.put(`week:2027-W${w}`, { items: [], notes: '' });
  await api.put('month:2027-01', { goals: [item('m1', 'Draft the thesis'), item('m2', 'Old idea'), item('m3', 'Closed', { done: true })], notes: '', dates: [] });
  await api.put('month:2027-02', { goals: [], notes: '', dates: [{ id: 'd1', date: '2027-02-20', text: 'Conference' }] });
  await api.put('month:2027-03', { goals: [], notes: '', dates: [] });
  await api.put('quarter:2027-Q1', { goals: [item('q1', 'Defend the proposal')], todos: [item('q2', 'Renew the passport')], notes: '' });
  await api.put('quarter:2027-Q2', { goals: [], notes: '' });
  await api.put('quarter:2026-Q4', { goals: [item('o1', 'Learn to swim'), item('o2', 'Finished', { done: true })], notes: '' });
  for (const q of [1, 2, 3]) await api.put(`quarter:2026-Q${q}`, { goals: [], notes: '' });
  await api.put('year:2027', { good: '', change: '', intention: 'Finish what I start' });

  const c = await browser.newContext({ reducedMotion: 'reduce', bypassCSP: true, viewport: { width: 1440, height: 900 }, locale: 'en-GB' });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png` }); };
  const next = p.locator('.welcome-foot .btn.primary'), step = (n) => p.locator('.plan-steps button').nth(n).click();
  const title = (words) => p.getByRole('heading', { level: 2, name: words }).waitFor();
  const column = (id) => p.locator(`[data-drop="${id}"]`);
  const dragTo = async (from, to) => {
    const a = await from.boundingBox(), b = await to.boundingBox();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    assert.equal(await p.locator('.drop-on').count(), 1, 'the place under the pointer is marked');
    await p.mouse.up();
  };
  const grip = (text) => p.locator('.pw-spread-row').filter({ hasText: text }).locator('.pw-grip');

  // ---------- the day ----------
  await p.goto(server.url + '/day/2027-02-10');
  await p.getByRole('link', { name: 'Plan the day' }).click();
  await p.waitForURL('**/plan/2027-02-10');
  await title('What is left open?');
  await p.locator('.pw-carry').waitFor();
  assert.equal(await p.locator('.pw-carry input:checked').count(), 2);
  await p.getByLabel('Leave here').uncheck();
  assert.deepEqual(await p.locator('.pw-sofar li').allInnerTexts(), ['Write the talk', 'Call the bank'], 'the plan grows beside the step');
  await shot('day-1');
  await next.click();
  await p.getByRole('button', { name: 'Take “Book the room” into this plan' }).click();
  await p.getByRole('button', { name: 'Take “Pay the rent” into this plan' }).click();
  assert.equal(await p.getByText('Someday thing').count(), 0);
  await shot('day-2');
  // leaving half-way: the plan waits
  await p.goto(server.url + '/week/2027-W06'); await p.goto(server.url + '/plan/2027-02-10');
  await p.getByText('You left this plan half-way').waitFor();
  await title('What does the day ask for?'); await p.locator('.pw-sofar li').first().waitFor();
  assert.equal(await p.locator('.pw-sofar li').count(), 4, 'nothing of it is lost');
  assert.equal((await get('day:2027-02-10')).tasks.length, 1, 'and nothing is saved before the last step');
  await next.click();
  await p.getByRole('group', { name: 'Today’s key task' }).getByRole('button', { name: 'Write the talk' }).click();
  await shot('day-3');
  await next.click();
  assert.deepEqual(await p.locator('[data-drop] > b').allInnerTexts(), ['09:00–11:00', '12:00–17:00'], 'the free stretches around the class');
  const chips = (text) => p.getByRole('group', { name: `Hours for ${text}` }).getByRole('button');
  await chips('Call the bank').nth(0).click();
  assert.equal(await chips('Write the talk').nth(0).isDisabled(), true, 'two hours no longer fit before the class');
  await dragTo(p.locator('.pw-here button'), column('1020'));
  assert.equal(await column('1020').locator('.pw-here button').count(), 1, 'a placed task can be dragged to another stretch');
  await p.getByRole('button', { name: 'Fill the free hours' }).click();
  await p.getByText('Everything has its place.').waitFor();
  await shot('day-4');
  await next.click(); await p.waitForURL('**/day/2027-02-10');
  const day = await until('day:2027-02-10', (v) => v.tasks.length === 4);
  const block = (label) => day.columns[0].blocks.find((b) => b.label === label), task = (text) => day.tasks.find((x) => x.text === text);
  assert.deepEqual([block('Write the talk').start, block('Write the talk').end, block('Write the talk').task.id, day.keyTaskId], [540, 660, 't1', 't1'], 'the key task gets the first stretch');
  assert.deepEqual([block('Call the bank').start >= 720, day.columns[0].blocks.length], [true, 5]);
  assert.deepEqual([task('Book the room').up, task('Book the room').same, task('Call the bank').since], [{ key: 'week:2027-W06', id: 'w2' }, true, '2027-02-09']);
  assert(day.columns[0].blocks.every((b, i, all) => !i || all[i - 1].end <= b.start), 'no two blocks overlap');
  assert.deepEqual((await until('day:2027-02-09', (v) => v.tasks.length === 2)).tasks.map((x) => x.text), ['Done already', 'Leave here'], 'carried tasks left their day');
  assert.deepEqual((await until('inbox', (v) => v.items.length === 1)).items.map((x) => x.id), ['i2']);
  await p.goto(server.url + '/plan/2027-02-10'); await title('What is left open?');
  assert.equal(await p.getByText('You left this plan half-way').count(), 0, 'a saved plan is not half-way');
  pass('the day');

  // ---------- the month ----------
  await p.goto(server.url + '/month/2027-02');
  await p.getByRole('link', { name: 'Plan the month' }).click();
  await p.locator('.pw-carry').waitFor();
  await p.getByLabel('Old idea').uncheck();
  await shot('month-1');
  await step(1);
  await p.getByText('Conference').waitFor();
  await p.getByRole('button', { name: 'Take “Renew the passport” into this plan' }).click();
  await shot('month-2');
  await step(3);
  await p.locator('[data-testid="plan-board"]').waitFor();
  await dragTo(grip('Draft the thesis'), column('2027-W07'));
  await p.getByRole('group', { name: 'Weeks for Draft the thesis' }).getByRole('button', { name: 'Week 8' }).click();
  await p.getByRole('group', { name: 'Weeks for Renew the passport' }).getByRole('button', { name: 'Week 6' }).click();
  await shot('month-4');
  await next.click(); await p.waitForURL('**/month/2027-02');
  const month = await until('month:2027-02', (v) => v.plannedAt);
  assert.deepEqual([month.goals.map((x) => x.text), month.todos.map((x) => [x.text, x.up.id, x.same]), month.dates.length], [['Draft the thesis'], [['Renew the passport', 'q2', true]], 1]);
  for (const w of ['07', '08']) assert.deepEqual((await until(`week:2027-W${w}`, (v) => v.items.length)).items.map((x) => x.up), [{ key: 'month:2027-02', id: month.goals[0].id }]);
  assert.equal((await until('week:2027-W06', (v) => v.todos.length === 2)).todos[1].same, true);
  assert.deepEqual((await until('month:2027-01', (v) => v.carried)).carried, { m1: '2027-02', m2: 'left' });
  await p.getByRole('link', { name: 'Plan again' }).click();
  await step(3);
  const again = p.getByRole('group', { name: 'Weeks for Draft the thesis' }).getByRole('button', { name: 'Week 7' });
  assert.deepEqual([await again.getAttribute('aria-pressed'), await again.isDisabled()], ['true', true], 'planning again shows where things already are');
  pass('the month');

  // ---------- the quarter ----------
  await p.goto(server.url + '/quarter/2027-Q1');
  await p.getByRole('link', { name: 'Plan the quarter' }).click();
  await p.locator('.pw-carry').waitFor();
  await step(1);
  await p.getByText('Finish what I start').waitFor();
  await p.getByRole('button', { name: 'Heavy' }).click();
  await shot('quarter-2');
  await step(3);
  await dragTo(grip('Learn to swim'), column('2027-03'));
  await shot('quarter-4');
  await next.click(); await p.waitForURL('**/quarter/2027-Q1');
  const quarter = await until('quarter:2027-Q1', (v) => v.plannedAt);
  assert.deepEqual([quarter.goals.map((x) => x.text), quarter.season, quarter.todos.length], [['Defend the proposal', 'Learn to swim'], 'heavy', 1]);
  assert.equal((await until('month:2027-03', (v) => v.goals.length)).goals[0].up.id, quarter.goals[1].id);
  assert.deepEqual((await until('quarter:2026-Q4', (v) => v.carried)).carried, { o1: '2027-Q1' });
  pass('the quarter');

  // ---------- the year ----------
  await p.goto(server.url + '/year/2027');
  await p.getByRole('link', { name: 'Plan the year' }).click();
  await title('Look back at last year');
  assert.equal(await p.locator('.pw-carry').count(), 0, 'what the quarter carried is not offered again');
  await step(1);
  await p.getByLabel('What will I do less of?').fill('Meetings');
  await shot('year-2');
  await next.click();
  for (const goal of ['Publish the paper', 'Run ten kilometres']) { await p.getByRole('textbox', { name: 'Add a goal' }).fill(goal); await p.keyboard.press('Enter'); }
  await next.click();
  await dragTo(column('2027-Q1').locator('.pw-here button').filter({ hasText: 'Publish the paper' }), column('2027-Q3'));
  await p.getByRole('group', { name: 'Quarter for Run ten kilometres' }).getByRole('button', { name: 'Q2' }).click();
  await p.getByLabel('Season intensity, 2027 Q3').selectOption('light');
  await shot('year-4');
  await next.click(); await p.waitForURL('**/year/2027');
  const year = await until('year:2027', (v) => v.plannedAt), third = await until('quarter:2027-Q3', (v) => v.goals.length);
  assert.deepEqual([year.intention, year.less], ['Finish what I start', 'Meetings']);
  assert.deepEqual([third.goals[0].text, third.goals[0].up, third.season], ['Publish the paper', { key: 'year:2027', id: 'intention' }, 'light']);
  assert.equal((await until('quarter:2027-Q2', (v) => v.goals.length)).goals[0].text, 'Run ten kilometres');
  pass('the year');

  // ---------- the week: spreading, and another device writing meanwhile ----------
  await p.goto(server.url + '/plan/2027-W07');
  await p.locator('.pw-carry').waitFor();
  await step(3);
  const meanwhile = await get('week:2027-W07');
  await api.put('week:2027-W07', { ...meanwhile, priorities: [item('else', 'Written elsewhere')] });
  await p.getByRole('button', { name: 'Spread over the free days' }).click();
  await p.getByText('Everything has its place.').waitFor();
  await shot('week-4');
  await next.click(); await p.waitForURL('**/week/2027-W07');
  const week = await until('week:2027-W07', (v) => v.plannedAt);
  assert(week.priorities.some((x) => x.text === 'Written elsewhere'), 'what another device wrote while planning stays');
  pass('the week');

  // ---------- addresses, phone, Turkish ----------
  await p.goto(server.url + '/plan/2027-13'); await p.waitForURL('**/plan/2027-02');
  await p.goto(server.url + '/plan/nonsense'); await p.waitForURL('**/plan/2027-W06');
  await api.put('settings', { ...(await get('settings')), lang: 'tr' });
  await Promise.all([[1440, 900], [390, 844]].map(async ([width, height]) => {
    const q = await c.newPage(); await q.clock.setFixedTime(now); await q.setViewportSize({ width, height });
    q.on('pageerror', (e) => errors.push(e.message));
    for (const id of ['2027-02-11', '2027-W08', '2027-03', '2027-Q2', '2027']) {
      await q.goto(`${server.url}/plan/${id}`);
      await q.locator('.plan-steps button:enabled').first().waitFor();
      await q.addScriptTag({ content: axe });
      for (let n = 0; n < 4; n++) {
        await q.locator('.plan-steps button').nth(n).click();
        await q.waitForFunction(() => !document.querySelector('.plan-week .skeleton'));
        assert(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${id} step ${n + 1} at ${width} stays within the screen`);
        const broken = await q.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations
          .flatMap((v) => v.nodes.map((x) => `${v.id}: ${x.html.slice(0, 160)}`)));
        assert.deepEqual(broken, [], `${id} step ${n + 1} at ${width} is accessible`);
        if (shots) await q.screenshot({ path: `${shots}/tr-${width}-${id}-${n + 1}.png` });
      }
    }
  }));
  await p.setViewportSize({ width: 390, height: 844 }); await p.goto(server.url + '/day/2027-02-10');
  await p.getByRole('button', { name: 'Gün seçenekleri' }).click();
  await p.getByText('Günü planla', { exact: true }).click(); await p.waitForURL('**/plan/2027-02-10');
  pass('addresses, phone and Turkish');
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.stop(); }
