import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('client/src/lib/layout.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { moveBlockAcrossDays, findNearestFreeSlot } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);

const sampleBlock = {
  id: 'blk-1',
  start: 540,
  end: 630,
  label: 'Write spec',
  kind: 'deep',
  note: 'Section 3',
  subject: 'Core',
  task: { id: 't-1', list: 'inbox' },
};

test('moveBlockAcrossDays keeps identity and moves between future days', () => {
  const res = moveBlockAcrossDays({
    sourceDate: '2026-12-15',
    targetDate: '2026-12-17',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock],
    targetBlocks: [{ id: 'other', start: 720, end: 780, label: 'Lunch', kind: 'personal', note: '' }],
    blockId: 'blk-1',
    desiredStart: 600,
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.equal(res.ok, true);
  assert.equal(res.snapped, false);
  assert.equal(res.start, 600);
  assert.equal(res.end, 690);
  assert.equal(res.sourceBlocks.length, 0);
  assert.equal(res.targetBlocks.length, 2);
  assert.deepEqual(res.block, { ...sampleBlock, start: 600, end: 690 });
  assert.equal(res.targetBlocks[0].id, 'blk-1');
});

test('moveBlockAcrossDays snaps to nearest free slot on overlap', () => {
  const res = moveBlockAcrossDays({
    sourceDate: '2026-12-15',
    targetDate: '2026-12-16',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock], // 90 min
    targetBlocks: [
      { id: 't1', start: 600, end: 690, label: 'Busy', kind: 'meeting', note: '' },
    ],
    blockId: 'blk-1',
    desiredStart: 630, // overlaps 600-690; free slots: 540-600 (60m, too short) and 690-1020 (fits 90m at 690)
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.equal(res.ok, true);
  assert.equal(res.snapped, true);
  assert.equal(res.start, 690);
  assert.equal(res.end, 780);
});

test('moveBlockAcrossDays refuses when no free slot of same length fits', () => {
  const res = moveBlockAcrossDays({
    sourceDate: '2026-12-15',
    targetDate: '2026-12-16',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock], // 90 min
    targetBlocks: [
      { id: 'a', start: 540, end: 720, label: 'A', kind: 'deep', note: '' },
      { id: 'b', start: 780, end: 1020, label: 'B', kind: 'deep', note: '' }, // only 60m gap at 720-780
    ],
    blockId: 'blk-1',
    desiredStart: 600,
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.deepEqual(res, { ok: false, reason: 'no-slot' });
});

test('moveBlockAcrossDays refuses today and past days as source or target', () => {
  const fromToday = moveBlockAcrossDays({
    sourceDate: '2026-12-10',
    targetDate: '2026-12-12',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock],
    targetBlocks: [],
    blockId: 'blk-1',
    desiredStart: 600,
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.deepEqual(fromToday, { ok: false, reason: 'not-future' });

  const fromPast = moveBlockAcrossDays({
    sourceDate: '2026-12-09',
    targetDate: '2026-12-12',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock],
    targetBlocks: [],
    blockId: 'blk-1',
    desiredStart: 600,
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.deepEqual(fromPast, { ok: false, reason: 'not-future' });

  const toToday = moveBlockAcrossDays({
    sourceDate: '2026-12-12',
    targetDate: '2026-12-10',
    todayDate: '2026-12-10',
    sourceBlocks: [sampleBlock],
    targetBlocks: [],
    blockId: 'blk-1',
    desiredStart: 600,
    dayStart: 540,
    dayEnd: 1020,
  });
  assert.deepEqual(toToday, { ok: false, reason: 'not-future' });
});

test('findNearestFreeSlot picks closest gap before or after', () => {
  const slot = findNearestFreeSlot([{ start: 660, end: 720 }], 670, 60, 540, 1020);
  // Before gap ends at 660 -> start 600 (dist 70); after gap starts at 720 -> start 720 (dist 50)
  assert.deepEqual(slot, { start: 720, end: 780, snapped: true });
});
