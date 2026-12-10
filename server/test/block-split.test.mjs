import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('client/src/lib/blockSplit.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { SPLIT_STEP, splitOptions, canSplitBlock, defaultSplitAt, splitBlock } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);

const mk = (overrides = {}) => ({
  id: 'blk-1',
  start: 540,
  end: 660,
  label: 'Deep work',
  note: 'Chapter 4',
  kind: 'deep',
  subject: 'Research',
  ...overrides,
});

test('splits 09:00-11:00 at 10:00 keeping original id and task link on first, new id and no links on second', () => {
  const original = mk({
    task: { id: 'task-7', list: 'day', day: '2026-12-10' },
    taskLabel: 'Deep work',
    taskLabelCustom: false,
    examId: 'exam-1',
  });
  const snapshot = structuredClone(original);
  const res = splitBlock(original, 600, 'blk-2');
  assert.ok(res);
  const [first, second] = res;

  assert.deepEqual(original, snapshot, 'input block is not mutated');
  assert.equal(first.id, 'blk-1');
  assert.equal(first.start, 540);
  assert.equal(first.end, 600);
  assert.deepEqual(first.task, { id: 'task-7', list: 'day', day: '2026-12-10' });
  assert.equal(first.label, 'Deep work');
  assert.equal(first.note, 'Chapter 4');
  assert.equal(first.kind, 'deep');
  assert.equal(first.subject, 'Research');

  assert.equal(second.id, 'blk-2');
  assert.equal(second.start, 600);
  assert.equal(second.end, 660);
  assert.equal(second.label, 'Deep work');
  assert.equal(second.note, 'Chapter 4');
  assert.equal(second.kind, 'deep');
  assert.equal(second.subject, 'Research');
  assert.equal('task' in second, false);
  assert.equal('taskLabel' in second, false);
  assert.equal('source' in second, false);
  assert.equal('repeatId' in second, false);
  assert.equal('examId' in second, false);
});

test('defaultSplitAt snaps midpoint to grid step and splitOptions lists interior steps', () => {
  assert.equal(SPLIT_STEP, 15);
  assert.equal(defaultSplitAt({ start: 540, end: 660 }), 600);
  assert.deepEqual(splitOptions({ start: 540, end: 660 }), [555, 570, 585, 600, 615, 630, 645]);
  assert.equal(defaultSplitAt({ start: 540, end: 585 }), 570);
  assert.equal(defaultSplitAt({ start: 540, end: 570 }), 555);
  assert.deepEqual(splitOptions({ start: 540, end: 570 }), [555]);
});

test('split is unavailable for calendar-materialized, repeat-generated, and short blocks', () => {
  const cal = mk({ source: { calendar: 'work', uid: 'u1', date: '2026-12-10', start: 540, end: 660 } });
  const rep = mk({ repeatId: 'rep-1' });
  const short15 = mk({ start: 540, end: 555 });
  const short25 = mk({ start: 540, end: 565 });

  assert.equal(canSplitBlock(cal), false);
  assert.equal(splitBlock(cal, 600, 'new'), null);

  assert.equal(canSplitBlock(rep), false);
  assert.equal(splitBlock(rep, 600, 'new'), null);

  assert.equal(canSplitBlock(short15), false);
  assert.equal(splitBlock(short15, 545, 'new'), null);

  assert.equal(canSplitBlock(short25), false);
  assert.equal(splitBlock(short25, 555, 'new'), null);
});

test('rejects split times outside the open interior (start, end)', () => {
  const b = mk();
  assert.equal(splitBlock(b, 540, 'new'), null);
  assert.equal(splitBlock(b, 660, 'new'), null);
  assert.equal(splitBlock(b, 500, 'new'), null);
  assert.equal(splitBlock(b, 700, 'new'), null);
  assert.equal(splitBlock(b, Number.NaN, 'new'), null);
});
