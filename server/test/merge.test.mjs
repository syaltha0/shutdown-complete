// Three-way merge of a document edited on two devices at once (client/src/lib/merge.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDocs } from '../../client/src/lib/merge.ts';

const block = (id, start, end, label = id) => ({ id, start, end, label, note: '', kind: 'deep' });
const task = (id, extra = {}) => ({ id, text: id, done: false, ...extra });
const day = (extra = {}) => ({
  columns: [{ from: null, closedAt: null, blocks: [block('a', 540, 600), block('b', 600, 660)] }],
  tasks: [task('t1'), task('t2')], notes: '', metrics: { read: false }, shutdown: { done: false, at: null, steps: {} }, ...extra,
});
const blocks = (...list) => ({ columns: [{ from: null, closedAt: null, blocks: list }] });
const merged = (base, mine, theirs) => { const r = mergeDocs(base, mine, theirs); assert.ok(r, 'expected a merge'); return r.value; };
const conflict = (base, mine, theirs) => assert.equal(mergeDocs(base, mine, theirs), null);
const ids = (list) => list.map((x) => x.id).join();

test('edits to different fields are both kept', () => {
  const v = merged(day(), day({ notes: 'mine' }), day({ metrics: { read: true, walk: true } }));
  assert.equal(v.notes, 'mine'); assert.deepEqual(v.metrics, { read: true, walk: true });
});
test('the same field changed differently is a conflict, changed alike is not', () => {
  conflict(day(), day({ notes: 'mine' }), day({ notes: 'theirs' }));
  assert.equal(merged(day(), day({ notes: 'x' }), day({ notes: 'x', values: ['v'] })).notes, 'x');
});
test('two metrics and two shutdown steps merge by key', () => {
  const v = merged(day(), day({ metrics: { read: true } }), day({ metrics: { read: false, water: 3 }, shutdown: { done: false, at: null, steps: { mail: true } } }));
  assert.deepEqual(v.metrics, { read: true, water: 3 }); assert.deepEqual(v.shutdown.steps, { mail: true });
});
test('lists of rows: edits to different rows, additions on both sides, deletion', () => {
  const mine = day({ tasks: [task('t1', { done: true }), task('t2'), task('m')] }), theirs = day({ tasks: [task('t1'), task('x')] });
  const v = merged(day(), mine, theirs);
  assert.equal(ids(v.tasks), 't1,x,m'); assert.equal(v.tasks[0].done, true);
});
test('a row edited here and deleted there is a conflict', () => {
  conflict(day(), day({ tasks: [task('t1', { text: 'new' }), task('t2')] }), day({ tasks: [task('t2')] }));
  conflict(day(), day({ tasks: [task('t2')] }), day({ tasks: [task('t1', { text: 'new' }), task('t2')] }));
});
test('order: one side reorders, the other adds; both reorder differently is a conflict', () => {
  const base = { items: [task('a'), task('b'), task('c')] };
  assert.equal(ids(merged(base, { items: [task('c'), task('a'), task('b')] }, { items: [task('a'), task('n'), task('b'), task('c')] }).items), 'c,a,n,b');
  conflict(base, { items: [task('c'), task('a'), task('b')] }, { items: [task('b'), task('a'), task('c')] });
});
test('blocks: different blocks merge, a clash over the same hour does not', () => {
  const base = day(), at = (v) => v.columns[0].blocks;
  const v = merged(base, day(blocks(block('a', 540, 600, 'Draft'), block('b', 600, 660))), day(blocks(block('a', 540, 600), block('b', 600, 660), block('n', 700, 760))));
  assert.equal(ids(at(v)), 'a,b,n'); assert.equal(at(v)[0].label, 'Draft');
  conflict(base, day(blocks(...at(base), block('m', 700, 760))), day(blocks(...at(base), block('n', 720, 780))));
});
test('one block moved by one device and renamed by the other keeps both', () => {
  const b = merged(day(), day(blocks(block('a', 540, 600), block('b', 660, 720))), day(blocks(block('a', 540, 600), block('b', 600, 660, 'Call')))).columns[0].blocks[1];
  assert.deepEqual([b.start, b.end, b.label], [660, 720, 'Call']);
});
test('a block stretched from both ends never ends before it starts', () => {
  conflict(day(blocks(block('a', 540, 600))), day(blocks(block('a', 580, 600))), day(blocks(block('a', 540, 570))));
});
test('a new plan version on one side only is kept; on both sides it is a conflict', () => {
  const again = (from) => day({ columns: [...day().columns, { from, closedAt: null, blocks: [block('a', 540, 600)] }] });
  assert.equal(merged(day(), again(600), day({ notes: 'n' })).columns.length, 2);
  conflict(day(), again(600), again(630));
});
test('marks kept as names: skipped habits and values', () => {
  const v = merged(day({ values: ['a', 'b'] }), day({ values: ['b', 'c'] }), day({ values: ['a', 'b', 'd'] }));
  assert.deepEqual([...v.values].sort(), ['b', 'c', 'd']);
  assert.deepEqual(merged(day(), day({ values: ['a'] }), day({ values: ['b'] })).values.sort(), ['a', 'b']);
});
test('a timer is never put together from two devices', () => {
  const run = (label, startedAt) => day({ focus: { active: { label, startedAt, pausedLeft: null }, sessions: [] } });
  conflict(run('x', 'T0'), day({ focus: { active: { label: 'x', startedAt: 'T0', pausedLeft: 5 }, sessions: [] } }), run('y', 'T0'));
  assert.equal(merged(day({ focus: { active: null, sessions: [] } }), run('x', 'T1'), day({ focus: { active: null, sessions: [] }, notes: 'n' })).focus.active.label, 'x');
});
test('a card moved to two different lists is a conflict, moved once it follows', () => {
  const board = (...lists) => ({ lists: lists.map((cards, i) => ({ id: 'l' + i, name: 'l' + i, cards: cards.map((c) => ({ id: c, title: c })) })) });
  conflict(board(['c'], [], []), board([], ['c'], []), board([], [], ['c']));
  assert.equal(ids(merged(board(['c'], ['k'], []), board([], ['k', 'c'], []), board(['c'], ['k'], ['n'])).lists[1].cards), 'k,c');
});
test('a workday that would end before it starts is a conflict', () => {
  conflict({ startHour: 8, endHour: 18 }, { startHour: 14, endHour: 18 }, { startHour: 8, endHour: 13 });
  assert.deepEqual(merged({ startHour: 8, endHour: 18 }, { startHour: 9, endHour: 18 }, { startHour: 8, endHour: 17 }), { startHour: 9, endHour: 17 });
});
test('inputs are not changed', () => {
  const base = day(), mine = day({ notes: 'm' }), theirs = day({ tasks: [] }), copy = structuredClone([base, mine, theirs]);
  merged(base, mine, theirs); assert.deepEqual([base, mine, theirs], copy);
});
