import assert from 'node:assert/strict';
import test from 'node:test';
import { openDb } from '../src/db.mjs';
import { validateDocument } from '../src/doc-validate.mjs';

const start = () => {
  const db = openDb(':memory:'), u = db.users.create({ email: 'chain@example.test', name: 'A', password: 'test' }).id;
  const get = (key) => db.docs.get(u, key)?.value;
  const put = (key, value) => { const r = db.docs.put(u, key, value, db.docs.get(u, key)?.version ?? 0); assert.ok(r.doc); return r.doc; };
  const tick = (key, list, id, done) => put(key, { ...get(key), [list]: get(key)[list].map((x) => (x.id === id ? { ...x, done } : x)) });
  const day = (tasks) => ({ columns: [{ from: null, closedAt: null, blocks: [] }], tasks, notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
  return { db, u, get, put, tick, day };
};
const todo = (id, up, more = {}) => ({ id, text: 'Call the dentist', done: false, ...(up ? { up: { key: up[0], id: up[1] }, same: true } : {}), ...more });

test('a to-do handed down from the quarter to a day is ticked everywhere at once, and unticked', () => {
  const { get, put, tick, day } = start();
  const Q = 'quarter:2026-Q4', M = 'month:2026-12', W = 'week:2026-W52', D = 'day:2026-12-23';
  put(Q, { goals: [], notes: '', todos: [todo('q1')] });
  put(M, { goals: [], notes: '', dates: [], todos: [todo('m1', [Q, 'q1']), todo('m2')] });
  put(W, { items: [], notes: '', todos: [todo('w1', [M, 'm1'])] });
  put(D, day([todo('d1', [W, 'w1'])]));
  const state = () => [get(Q).todos[0].done, get(M).todos[0].done, get(W).todos[0].done, get(D).tasks[0].done];
  tick(D, 'tasks', 'd1', true);
  assert.deepEqual(state(), [true, true, true, true]);
  assert.equal(get(M).todos[1].done, false);
  tick(M, 'todos', 'm1', false);
  assert.deepEqual(state(), [false, false, false, false]);
  tick(Q, 'todos', 'q1', true);
  assert.deepEqual(state(), [true, true, true, true]);
});

test('goals and priorities are tied without finishing what they serve', () => {
  const { get, put, tick } = start();
  const M = 'month:2026-12', W = 'week:2026-W52';
  put(M, { goals: [{ id: 'g', text: 'Read more', done: false }], priorities: [{ id: 'p', text: 'Sleep', done: false }], notes: '', dates: [] });
  put(W, { items: [{ id: 'a', text: 'One book', done: false, up: { key: M, id: 'g' } }], priorities: [{ id: 'b', text: 'Sleep', done: false, up: { key: M, id: 'p' } }], notes: '' });
  tick(W, 'items', 'a', true); tick(W, 'priorities', 'b', true);
  assert.equal(get(M).goals[0].done, false);
  assert.equal(get(M).priorities[0].done, false);
});

test('a missing, cancelled or circular copy does no harm', () => {
  const { get, put, tick, day } = start();
  const W = 'week:2026-W52', D = 'day:2026-12-23';
  put(W, { items: [], notes: '', todos: [todo('w1', ['month:2026-12', 'gone']), todo('w2', [D, 'd2']), todo('w3', null, { cancelled: true })] });
  put(D, day([todo('d1', [W, 'w1']), todo('d2', [W, 'w2']), todo('d3', [W, 'w3'])]));
  for (const id of ['d1', 'd2', 'd3']) tick(D, 'tasks', id, true);
  assert.deepEqual(get(W).todos.map((x) => x.done), [true, true, false]);
  assert.throws(() => validateDocument(W, { items: [], notes: '', todos: [{ id: 1 }] }, 1));
});

test('batch ticks follow exact links even when an imported id needs JSON escaping', () => {
  const { get, put, day } = start();
  const week = 'week:2026-W52', date = 'day:2026-12-23';
  const ids = ['a"b', 'c\\d', 'normal'];
  const todos = ids.map(id => todo(id));
  put(week, { todos });
  put(date, day([...ids.map((id, i) => todo(String(i), [week, id])), todo('other', ['week:2026-W51', ids[0]])]));
  put(week, { todos: todos.map(t => ({ ...t, done: true })) });
  assert.deepEqual(get(date).tasks.map(t => t.done), [true, true, true, false]);
  put(week, { todos });
  assert.deepEqual(get(date).tasks.map(t => t.done), [false, false, false, false]);
});

test('a save reports only the siblings it changed, including days outside the current week', () => {
  const { get, put, tick, day } = start();
  const week = 'week:2026-W52', first = 'day:2026-12-23', second = 'day:2027-01-04';
  put(week, { todos: [todo('a')] });
  for (const date of [first, second]) put(date, day([todo('copy', [week, 'a'])]));
  assert.deepEqual(tick(first, 'tasks', 'copy', true).related.sort(), [second, week]);
  assert.equal(tick(first, 'tasks', 'copy', true).related, undefined);
  assert.equal(get(second).tasks[0].done, true);
});

test('a batch can check and uncheck links in different lists of the same destination', () => {
  const { get, put, day } = start();
  const week = 'week:2026-W52', date = 'day:2026-12-23';
  put(week, { todos: [todo('a')], priorities: [todo('b', null, { done: true })] });
  const a = todo('first', [week, 'a']);
  const b = todo('second', [week, 'b'], { done: true });
  put(date, day([a, b]));
  const result = put(date, day([{ ...a, done: true }, { ...b, done: false }]));
  assert.deepEqual(result.related, [week]);
  assert.equal(get(week).todos[0].done, true);
  assert.equal(get(week).priorities[0].done, false);
});
