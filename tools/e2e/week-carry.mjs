// What a week left open goes on in the next: goals, priorities and to-dos alike, each into its own list, with what it
// holds. The weekly plan, the shutdown, the review and the export count all three lists.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const now = new Date(2027, 0, 11, 9), server = await startServer(), browser = await launch();
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const up = { key: 'month:2027-01', id: 'm' };
  await api.put('month:2027-01', { goals: [], todos: [{ id: 'm', text: 'Renew the passport', done: false }], notes: '', dates: [] });
  await api.put('week:2027-W01', { notes: '',
    items: [{ id: 'g', text: 'Finish the draft', done: false, estimate: 90 }, { id: 'x', text: 'Done already', done: true }],
    priorities: [{ id: 'p', text: 'Sleep by eleven', done: false }],
    todos: [{ id: 't', text: 'Renew the passport', done: false, up, same: true, steps: [{ id: 's', text: 'Photo', done: true }, { id: 'r', text: 'Form', done: false }] }, { id: 'l', text: 'Leave me', done: false }] });
  await api.put('week:2027-W02', { items: [], notes: '' });
  // a week in two months, for the planner's look at the plans above
  await api.put('month:2027-02', { goals: [], notes: '', dates: [] });
  await api.put('month:2027-03', { goals: [], notes: '', dates: [] });
  await api.put('month:2027-04', { goals: [{ id: 'ag', text: 'Garden ready', done: false }], priorities: [{ id: 'ap', text: 'Be outside', done: false }, { id: 'ao', text: 'Already there', done: true }], notes: '', dates: [] });
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);
  const shot = async (name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

  await p.goto(server.url + '/plan/2027-W02');
  await p.locator('.pw-carry').waitFor();
  assert.equal(await p.locator('.pw-carry input:checked').count(), 4, 'every open item of the three lists is offered');
  assert.match(await p.locator('.pw-stats').innerText(), /1\/5/);
  await p.getByLabel('Leave me').uncheck();
  await shot('carry-back');
  const next = p.locator('.welcome-foot .btn.primary');
  await next.click(); await next.click();
  const words = (label) => p.getByRole('list', { name: label, exact: true }).locator('textarea').evaluateAll((els) => els.map((e) => e.value));
  assert.deepEqual([await words('Weekly plan'), await words('Priorities'), await words('To-do')], [['Finish the draft'], ['Sleep by eleven'], ['Renew the passport']]);
  await shot('carry-write');
  await next.click();
  const row = p.locator('.pw-spread-row').filter({ hasText: 'Renew the passport' });
  await row.getByRole('button').filter({ hasText: /^(W|We|Wed)$/ }).first().click();
  await shot('carry-spread');
  await next.click(); await p.waitForURL('**/week/2027-W02');
  await p.waitForTimeout(1200);
  const week = (await api.get('week:2027-W02')).value, day = (await api.get('day:2027-01-13')).value;
  assert.deepEqual([week.items[0].estimate, week.todos[0].up, week.todos[0].same, week.todos[0].steps.map((s) => s.text)], [90, up, true, ['Form']]);
  assert(!week.todos.some((t) => t.text === 'Leave me'));
  assert.deepEqual([day.tasks[0].up, day.tasks[0].same], [{ key: 'week:2027-W02', id: week.todos[0].id }, true]);

  // ticked on the day, it is ticked in the week, the month and the week it came from
  await api.put('day:2027-01-13', { ...day, tasks: [{ ...day.tasks[0], done: true }] });
  assert.deepEqual([(await api.get('month:2027-01')).value.todos[0].done, (await api.get('week:2027-W01')).value.todos[0].done], [true, true]);
  const review = (await api.call('/api/review/2027-W02')).body;
  assert.deepEqual(review.plan, { done: 1, total: 3 });

  await p.goto(server.url + '/shutdown');
  const left = p.locator('section[aria-labelledby=wk-h]');
  await left.getByText('Sleep by eleven').waitFor();
  assert.equal(await left.locator('.carry').count(), 2, 'what is left in the week counts the three lists');

  // the planner shows the lists of both months and takes from them, as the week itself does
  await p.goto(server.url + '/plan/2027-W13'); // 29 March to 4 April
  await p.locator('.pw-stats').waitFor();
  await next.click();
  const looked = p.locator('.pw-goals').first();
  await looked.getByText('Garden ready').waitFor();
  assert.deepEqual(await looked.locator('li').allInnerTexts(), ['Garden ready April', 'Be outside April', 'Already there April']);
  await next.click();
  assert.equal(await p.locator('.from-above').count(), 2, 'open goals and priorities are offered, what is done is not');
  await p.locator('.from-above button', { hasText: 'Be outside' }).click();
  assert.equal(await p.locator('.from-above').count(), 1, 'taken once');
  await shot('take-from-month');
  await next.click(); await next.click(); await p.waitForURL('**/week/2027-W13');
  let taken;
  for (let i = 0; i < 40 && !(taken = (await api.get('week:2027-W13')).value?.priorities?.[0]); i++) await p.waitForTimeout(100);
  assert.deepEqual([taken.text, taken.up], ['Be outside', { key: 'month:2027-04', id: 'ap' }]);
  console.log('PASS week carry');
} finally { await browser.close(); server.stop(); }
