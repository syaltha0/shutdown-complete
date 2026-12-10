import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('client/src/lib/calibration.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { calibrateEstimates, calibrationStart, estimateCalibration } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);

const today = '2026-12-10';
const task = (i, patch = {}) => ({
  id: `task-${i}`, text: 'Essay', done: true, doneAt: today, estimate: 10, spent: 14,
  tags: ['Essay'], list: 'writing', ...patch,
});
const calibrate = (inbox, days = new Map()) => calibrateEstimates(inbox, days, today);

test('uses the median of per-task ratios and counts each task once per tag', () => {
  const items = [100, 20, 30, 10, 40, 50].map((spent, i) => task(i, { spent, estimate: i === 0 ? 1 : 10, tags: ['Essay', 'Essay', 'Writing'] }));
  assert.deepEqual(calibrate(items.slice(0, 5)).tags.get('Essay'), { ratio: 3, count: 5 });
  const { tags, lists } = calibrate(items);
  assert.deepEqual(tags.get('Essay'), { ratio: 3.5, count: 6 });
  assert.deepEqual(tags.get('Writing'), tags.get('Essay'));
  assert.deepEqual(lists.get('writing'), tags.get('Essay'));
});

test('requires five completed tasks with positive estimate and recorded focus time', () => {
  const items = Array.from({ length: 4 }, (_, i) => task(i));
  items.push(task(4, { done: false }), task(5, { cancelled: true }), task(6, { estimate: 0 }), task(7, { spent: undefined }), task(8, { spent: 0 }));
  assert.equal(calibrate(items).tags.size, 0);
  assert.equal(calibrate(items).lists.size, 0);
  assert.deepEqual(calibrate([...items, task(9)]).tags.get('Essay'), { ratio: 1.4, count: 5 });
});

test('includes 90 planning dates, using completion dates and falling back to the day checklist date', () => {
  assert.equal(calibrationStart(today), '2026-09-12');
  const inbox = [task(1, { doneAt: '2026-09-11' }), task(2, { doneAt: '2026-09-12' }), task(3),
    task(4, { doneAt: '2026-12-11' }), task(5, { doneAt: undefined })];
  const days = new Map([
    ['day:2026-09-11', { tasks: [task(6, { doneAt: undefined }), task(7)] }],
    ['day:2026-09-12', { tasks: [task(8, { doneAt: undefined })] }],
    ['day:2026-10-10', { tasks: [task(9, { doneAt: undefined }), task(10, { doneAt: '2026-09-11' })] }],
  ]);
  assert.deepEqual(calibrate(inbox, days).tags.get('Essay'), { ratio: 1.4, count: 5 });
});

test('prefers the first tag and otherwise uses the task list, including the default inbox', () => {
  const essays = Array.from({ length: 5 }, (_, i) => task(i, { list: 'other' }));
  const inbox = Array.from({ length: 5 }, (_, i) => task(i + 5, { list: i === 0 ? 'inbox' : undefined, tags: ['Sparse'], spent: 20 }));
  const samples = calibrate([...essays, ...inbox]);
  assert.deepEqual(estimateCalibration(samples, 'Essay', 'inbox'), { source: 'tag', key: 'Essay', ratio: 1.4, count: 5 });
  for (const firstTag of ['Unknown', undefined]) {
    assert.deepEqual(estimateCalibration(samples, firstTag, 'inbox'), { source: 'list', key: 'inbox', ratio: 2, count: 5 });
  }
  assert.equal(estimateCalibration(samples, 'Unknown', 'writing'), undefined);
});
