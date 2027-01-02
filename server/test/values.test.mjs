import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { resolveDir: 'client/src/lib', contents: "export * from './values'; export { addWeeks } from './dates';" },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
globalThis.document = { documentElement: {} };
const { activeValues, addWeeks, changeValues, orderValues, setWeekValue, valueOfWeek } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const now = '2026-W48', weeks = Array.from({ length: 12 }, (_, i) => addWeeks(now, i - 11));
const start = { values: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })) };
const turn = (s, week) => valueOfWeek(s, week, now)?.id;
const turns = (s) => weeks.map((w) => turn(s, w));

test('adding or moving a value leaves this week and the weeks before it as they were', () => {
  const had = turns(start);
  const added = changeValues(start, (l) => [{ id: 'x', name: 'x' }, ...l], now);
  assert.deepEqual(turns(added), had);
  const moved = changeValues(added, (l) => orderValues(l, ['a', 'x', 'd', 'b', 'c']), now);
  assert.deepEqual(turns(moved), had);
  const order = activeValues(moved).map((v) => v.id), at = order.indexOf(had.at(-1));
  for (let n = 1; n < 8; n++) assert.equal(turn(moved, addWeeks(now, n)), order[(at + n) % order.length], 'the turn goes on from this week');
});

test('a value leaving the list hands its week to the one after it', () => {
  const mine = turn(start, now), after = turn(start, addWeeks(now, 1)), had = turns(start);
  const archived = changeValues(start, (l) => l.map((v) => v.id === mine ? { ...v, archived: true } : v), now);
  assert.equal(turn(archived, now), after);
  assert.deepEqual(turns(archived).slice(0, -1), had.slice(0, -1), 'an archived value keeps the weeks it had');
  const gone = changeValues(start, (l) => l.filter((v) => v.id !== mine), now);
  assert.equal(turn(gone, now), after);
  assert.deepEqual(turns(gone).slice(0, -1), had.slice(0, -1).map((id) => id === mine ? undefined : id), 'a deleted one is not replaced by a guess');
});

test('the weeks between two changes are written down with the list they had', () => {
  const first = changeValues(start, (l) => [...l, { id: 'x', name: 'x' }], now), later = addWeeks(now, 6);
  const had = Array.from({ length: 7 }, (_, i) => valueOfWeek(first, addWeeks(now, i), later)?.id);
  const second = changeValues(first, (l) => [...l].reverse(), later);
  assert.deepEqual(had.map((_, i) => valueOfWeek(second, addWeeks(now, i), later)?.id), had);
});

test('a week given another value: the ones before stay, the ones after go on from it', () => {
  const had = turns(start), other = start.values.find((v) => v.id !== had.at(-1)).id, order = ['a', 'b', 'c', 'd'];
  const chosen = setWeekValue(start, now, other, now);
  assert.deepEqual(turns(chosen), [...had.slice(0, -1), other]);
  assert.equal(turn(chosen, addWeeks(now, 1)), order[(order.indexOf(other) + 1) % 4]);
  const ahead = setWeekValue(start, addWeeks(now, 2), other, now);
  assert.deepEqual(turns(ahead), had, 'a week to come changes nothing before it');
  assert.equal(turn(ahead, addWeeks(now, 1)), turn(start, addWeeks(now, 1)));
  assert.equal(turn(ahead, addWeeks(now, 2)), other);
});

test('a list of one has no turn, and archived values keep their place in a new order', () => {
  assert.equal(turn({ values: start.values.slice(0, 1) }, now), undefined);
  const list = [{ id: 'a', name: 'a' }, { id: 'b', name: 'b', archived: true }, { id: 'c', name: 'c' }];
  assert.deepEqual(orderValues(list, ['c', 'a']).map((v) => v.id), ['c', 'b', 'a']);
});
