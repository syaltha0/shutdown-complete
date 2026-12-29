import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { review, reviewDayOf } from '../src/weekly.mjs';

test('the review day is the chosen one, else the day before the week starts', () => {
  assert.equal(reviewDayOf({}), 0);                          // Monday start -> Sunday
  assert.equal(reviewDayOf({ weekStart: 1 }), 0);
  assert.equal(reviewDayOf({ weekStart: 0 }), 6);            // Sunday start -> Saturday
  assert.equal(reviewDayOf({ weekStart: 6 }), 5);            // Saturday start -> Friday
  assert.equal(reviewDayOf({ weekStart: 1, reviewDay: 3 }), 3);
  assert.equal(reviewDayOf({ weekStart: 1, reviewDay: 9 }), 0);
});

test('a week counts a repeating task ticked on its day once, and leaves out called off tasks and habits put away', () => {
  const db = openDb(':memory:');
  const u = db.users.create({ email: 'week@example.test', name: 'W', password: 'unused' }).id;
  const repeat = { every: 1, unit: 'day' };
  db.docs.put(u, 'inbox', { items: [
    { id: 'water', text: 'Water', due: '2026-11-19', repeat, doneCount: 3, lastDone: '2026-11-18' }, // ticked on Wednesday's plan
    { id: 'read', text: 'Read', due: '2026-11-19', repeat, doneCount: 5, lastDone: '2026-11-18' }, // on Monday's plan, then again in the lists
    { id: 'once', text: 'Once', done: true, doneAt: '2026-11-17' },
  ] }, 0);
  const planned = (id, doneCount) => ({ id: `${id}-copy`, text: id, done: true, plannedRepeat: { id, due: '2026-11-16', doneCount } });
  db.docs.put(u, 'day:2026-11-16', { columns: [], tasks: [planned('read', 3)] }, 0);
  db.docs.put(u, 'day:2026-11-18', { columns: [], tasks: [planned('water', 2), { id: 'off', text: 'Called off', done: false, cancelled: true }], metrics: { gone: true } }, 0);
  const check = (id, more) => ({ id, name: id, kind: 'check', ...more });
  db.docs.put(u, 'settings', { metrics: [check('kept'), check('gone', { archived: true }), check('old', { archived: true })] }, 0);
  const r = review(db, u, '2026-W47');
  assert.deepEqual([r.totals.tasksDone, r.totals.tasksAll, r.totals.listDone], [2, 2, 2]);
  assert.deepEqual(r.habits, [{ name: 'kept', days: 0 }, { name: 'gone', days: 1 }]);
});
