import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('client/src/lib/goalProgress.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { computeGoalProgress } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('returns null when no items are linked to the goal', () => {
  const weekDocs = new Map([
    ['week:2026-W50', { items: [{ id: 'w1', done: true, up: { key: 'month:2026-12', id: 'other' } }] }],
  ]);
  const res = computeGoalProgress({
    goalKey: 'month:2026-12',
    goalId: 'g1',
    weeks: ['2026-W49', '2026-W50', '2026-W51', '2026-W52'],
    currentWeek: '2026-W51',
    weekDocs,
  });
  assert.equal(res, null);
});

test('aggregates direct week items and transitive day tasks for a month goal', () => {
  const weekDocs = new Map([
    ['week:2026-W49', { items: [
      { id: 'w1', done: true, up: { key: 'month:2026-12', id: 'g1' } },
      { id: 'w2', done: true, up: { key: 'month:2026-12', id: 'g1' } },
    ] }],
    ['week:2026-W50', { items: [
      { id: 'w3', done: false, up: { key: 'month:2026-12', id: 'g1' } },
      { id: 'w4', done: true, up: { key: 'month:2026-12', id: 'g2' } },
    ] }],
  ]);
  const dayDocs = new Map([
    ['day:2026-12-08', { tasks: [
      { id: 'd1', done: true, up: { key: 'week:2026-W50', id: 'w3' } },
      { id: 'd2', done: false, up: { key: 'week:2026-W50', id: 'w3' } },
      { id: 'd3', done: true, up: { key: 'month:2026-12', id: 'g1' } },
    ] }],
  ]);
  const res = computeGoalProgress({
    goalKey: 'month:2026-12',
    goalId: 'g1',
    weeks: ['2026-W49', '2026-W50', '2026-W51', '2026-W52'],
    currentWeek: '2026-W51',
    weekDocs,
    dayDocs,
  });
  assert.deepEqual(res, {
    done: 4,
    total: 6,
    donePct: 67,
    weekIndex: 3,
    totalWeeks: 4,
    elapsedPct: 75,
  });
});

test('aggregates month, week, and day items transitively for a quarter goal', () => {
  const monthDocs = new Map([
    ['month:2026-10', { goals: [{ id: 'm1', done: true, up: { key: 'quarter:2026-Q4', id: 'q1' } }] }],
  ]);
  const weekDocs = new Map([
    ['week:2026-W41', { items: [{ id: 'w1', done: true, up: { key: 'month:2026-10', id: 'm1' } }] }],
    ['week:2026-W42', { items: [{ id: 'w2', done: false, up: { key: 'quarter:2026-Q4', id: 'q1' } }] }],
  ]);
  const dayDocs = new Map([
    ['day:2026-10-12', { tasks: [{ id: 'd1', done: false, up: { key: 'week:2026-W42', id: 'w2' } }] }],
  ]);
  const res = computeGoalProgress({
    goalKey: 'quarter:2026-Q4',
    goalId: 'q1',
    weeks: ['2026-W40', '2026-W41', '2026-W42', '2026-W43'],
    currentWeek: '2026-W41',
    monthDocs,
    weekDocs,
    dayDocs,
  });
  assert.deepEqual(res, {
    done: 2,
    total: 4,
    donePct: 50,
    weekIndex: 2,
    totalWeeks: 4,
    elapsedPct: 50,
  });
});

test('handles past and future periods cleanly', () => {
  const weekDocs = new Map([
    ['week:2026-W49', { items: [{ id: 'w1', done: true, up: { key: 'month:2026-12', id: 'g1' } }] }],
  ]);
  const past = computeGoalProgress({
    goalKey: 'month:2026-12',
    goalId: 'g1',
    weeks: ['2026-W49', '2026-W50'],
    currentWeek: '2026-W52',
    weekDocs,
  });
  assert.equal(past.weekIndex, 2);
  assert.equal(past.elapsedPct, 100);

  const future = computeGoalProgress({
    goalKey: 'month:2026-12',
    goalId: 'g1',
    weeks: ['2026-W49', '2026-W50'],
    currentWeek: '2026-W40',
    weekDocs,
  });
  assert.equal(future.weekIndex, 0);
  assert.equal(future.elapsedPct, 0);
});

for (const goalKey of ['month:2026-12', 'quarter:2026-Q4']) {
  test(`excludes cancelled linked work and counts restored work for ${goalKey}`, () => {
    const tasks = [true, true, false].map((done, i) => ({
      id: `task-${i}`, done, cancelled: i === 2, up: { key: goalKey, id: 'g1' },
    }));
    const progress = () => computeGoalProgress({
      goalKey, goalId: 'g1', weeks: ['2026-W50'], currentWeek: '2026-W50',
      dayDocs: new Map([['day:2026-12-10', { tasks }]]),
    });
    assert.deepEqual([progress().done, progress().total], [2, 2]);
    tasks[2].done = true;
    assert.deepEqual([progress().done, progress().total], [2, 2]);
    Object.assign(tasks[2], { done: false, cancelled: undefined });
    assert.deepEqual([progress().done, progress().total], [2, 3]);
  });
}
