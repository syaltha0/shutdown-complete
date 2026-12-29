import test from 'node:test';
import assert from 'node:assert/strict';
import { rollOn, nextDate, onRuleDay } from '../src/recur.mjs';

test('rollOn skips past dates and resets progress while preserving start distance', () => {
  const patch = rollOn({ due: '2026-11-01', start: '2026-10-30', repeat: { unit: 'day', every: 2 }, percent: 75, steps: [{ id: 's', done: true }] }, '2026-11-06');
  assert.equal(patch.due, '2026-11-07');
  assert.equal(patch.start, '2026-11-05');
  assert.equal(patch.percent, undefined);
  assert.deepEqual(patch.steps, [{ id: 's', done: false }]);
  assert.equal(patch.doneCount, 1);
  assert.equal(patch.lastDone, '2026-11-06');
});
test('month end keeps the 31st through February, including leap years', () => {
  for (const [year, end] of [[2026, 28], [2028, 29]]) {
    const patch = rollOn({ due: `${year}-01-31`, repeat: { unit: 'month' } }, `${year}-01-31`);
    assert.equal(patch.due, `${year}-02-${end}`);
    assert.equal(nextDate(patch.repeat, patch.due), `${year}-03-31`);
  }
});
test('weekly weekdays stay in the week then advance by the interval', () => {
  const rule = { unit: 'week', every: 2, days: [4, 0, 4] };
  assert.equal(nextDate(rule, '2026-11-09'), '2026-11-13');
  assert.equal(nextDate(rule, '2026-11-13'), '2026-11-23');
  assert.equal(onRuleDay(rule, '2026-11-10'), '2026-11-13');
  assert.equal(onRuleDay(rule, '2026-11-13'), '2026-11-13');
});
test('after counts from completion rather than the old due date', () => {
  assert.equal(rollOn({ due: '2026-11-01', repeat: { unit: 'day', every: 3, after: true } }, '2026-11-12').due, '2026-11-15');
});
test('count and until end a repeating task, with until inclusive', () => {
  const t = { due: '2026-11-12', repeat: { unit: 'day', count: 2 }, doneCount: 1 };
  assert.equal(rollOn(t, t.due).done, true);
  assert.equal(rollOn({ ...t, repeat: { unit: 'day', until: '2026-11-12' } }, t.due).done, true);
  assert.equal(rollOn({ ...t, repeat: { unit: 'day', until: '2026-11-13' } }, t.due).due, '2026-11-13');
});

test('a late repeating task ticked today comes back today, and one due today moves past it', () => {
  const daily = { unit: 'day', every: 1 };
  assert.equal(rollOn({ due: '2026-12-27', repeat: daily }, '2026-12-28').due, '2026-12-28');
  assert.equal(rollOn({ due: '2026-12-24', repeat: daily }, '2026-12-28').due, '2026-12-28');
  assert.equal(rollOn({ due: '2026-12-28', repeat: daily }, '2026-12-28').due, '2026-12-29');
  assert.equal(rollOn({ due: '2026-12-27', repeat: { unit: 'week', every: 1 } }, '2026-12-28').due, '2027-01-03');
  assert.equal(rollOn({ due: '2026-12-21', repeat: { unit: 'week', every: 1 } }, '2026-12-28').due, '2026-12-28');
  assert.equal(rollOn({ due: '2026-12-27', repeat: { ...daily, after: true } }, '2026-12-28').due, '2026-12-29');
});

test('an old imported repeat skips all missed dates while counting one completion', () => {
  const now = '2027-01-13';
  const old = { due: '2010-01-01', start: '2009-12-29', doneCount: 4 };
  const daily = rollOn({ ...old, repeat: { unit: 'day', every: 1 } }, now);
  assert.deepEqual([daily.due, daily.start, daily.doneCount], [now, '2027-01-10', 5]);
  assert.equal(rollOn({ ...old, repeat: { unit: 'day', every: 1, until: '2022-12-31' } }, now).done, true);
  assert.equal(rollOn({ start: '2000-01-31', repeat: { unit: 'week', every: 1, days: [0, 2, 4] } }, now).start, now);
  assert.equal(rollOn({ due: '1900-01-31', repeat: { unit: 'month', every: 1 } }, '2028-02-28').due, '2028-02-29');
  assert.equal(rollOn({ due: '1996-02-29', repeat: { unit: 'year', every: 1 } }, '2028-02-29').due, '2028-02-29');
});

test('catching up keeps the phase of a rule with several weekdays', () => {
  const repeat = { unit: 'week', every: 2, days: [0, 2, 4] };
  const t = { due: '2000-01-07', repeat };
  for (const now of ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-15', '2027-01-17', '2027-01-18']) {
    let expected = nextDate(repeat, t.due);
    while (expected < now) expected = nextDate(repeat, expected);
    assert.equal(rollOn(t, now).due, expected, now);
  }
});

test('counted from when it is done, a monthly rule lets go of the day it once had', () => {
  const next = rollOn({ due: '2027-01-31', repeat: { unit: 'month', every: 1, monthDay: 31, after: true } }, '2027-02-10');
  assert.equal(next.due, '2027-03-10');
  assert.equal(next.repeat.monthDay, undefined);
});
