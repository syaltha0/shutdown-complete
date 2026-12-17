import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { focusPlan } from '../src/push.mjs';

// Mirrors flowtimeBreakMin in client/src/lib/focus.ts
function flowtimeBreakMin(elapsedMin, f = {}) {
  const pct = f?.flowBreakPct ?? 20;
  const min = f?.flowBreakMin ?? 5;
  const max = Math.max(min, f?.flowBreakMax ?? 20);
  return Math.max(min, Math.min(max, Math.round((elapsedMin * pct) / 100)));
}

test('flowtimeBreakMin defaults: 20% rounded to whole minutes, clamped to 5..20', () => {
  assert.equal(flowtimeBreakMin(1), 5);    // 0.2 -> 0 -> clamped to 5
  assert.equal(flowtimeBreakMin(10), 5);   // 2 -> clamped to 5
  assert.equal(flowtimeBreakMin(25), 5);   // 5 -> 5
  assert.equal(flowtimeBreakMin(30), 6);   // 6 -> 6
  assert.equal(flowtimeBreakMin(45), 9);   // 9 -> 9
  assert.equal(flowtimeBreakMin(48), 10);  // 9.6 -> 10
  assert.equal(flowtimeBreakMin(60), 12);  // 12 -> 12
  assert.equal(flowtimeBreakMin(100), 20); // 20 -> 20
  assert.equal(flowtimeBreakMin(180), 20); // 36 -> clamped to 20
});

test('flowtimeBreakMin respects custom percentage and bounds', () => {
  assert.equal(flowtimeBreakMin(40, { flowBreakPct: 25, flowBreakMin: 3, flowBreakMax: 30 }), 10);
  assert.equal(flowtimeBreakMin(5, { flowBreakPct: 10, flowBreakMin: 3, flowBreakMax: 15 }), 3);
  assert.equal(flowtimeBreakMin(120, { flowBreakPct: 25, flowBreakMin: 5, flowBreakMax: 25 }), 25);
  // max < min safely clamps to min
  assert.equal(flowtimeBreakMin(50, { flowBreakPct: 20, flowBreakMin: 12, flowBreakMax: 8 }), 12);
});

test('auto-focus after Flowtime break preserves countUp and push scheduling handles both phases', () => {
  const focusSrc = readFileSync('client/src/lib/focus.ts', 'utf8');
  assert.match(focusSrc, /export function nextFocusAfterBreak[\s\S]*countUp/);
  assert.match(focusSrc, /phase: long \? 'long' : 'short'[\s\S]*countUp: true as const/);

  const startedAt = '2026-12-10T09:00:00.000Z';
  const settings = { focus: { autoFocus: true, autoBreak: true } };
  // Flowtime focus phase (countUp) must not schedule a focus-end push
  assert.equal(focusPlan({ phase: 'focus', startedAt, plannedMin: 240, pausedLeft: null, countUp: true }, settings), null);
  // Flowtime break phase (carries countUp: true) must still schedule break-end push
  const brk = focusPlan({ phase: 'short', startedAt, plannedMin: 5, pausedLeft: null, countUp: true }, settings);
  assert.ok(brk);
  assert.equal(brk.type, 'break-end');
  assert.equal(brk.act, false);
});

test('resume note matching uses task id when present and only falls back to label when neither block has a task id', () => {
  // Mirrors findResumeNote in client/src/lib/focus.ts
  const focusSrc = readFileSync('client/src/lib/focus.ts', 'utf8');
  assert.match(focusSrc, /if \(!taskId && !other\.task\?\.id && label && other\.label\.trim\(\)\.toLowerCase\(\) === label\) return note;/);

  function findResumeNote(block, day) {
    if (!block) return undefined;
    const own = block.resumeNote?.trim();
    if (own) return own;
    if (!day) return undefined;
    const label = block.label.trim().toLowerCase();
    const taskId = block.task?.id;
    if (!label && !taskId) return undefined;
    for (let ci = day.columns.length - 1; ci >= 0; ci--) {
      const blocks = day.columns[ci].blocks;
      for (let bi = blocks.length - 1; bi >= 0; bi--) {
        const other = blocks[bi];
        if (other.id === block.id) continue;
        const note = other.resumeNote?.trim();
        if (!note) continue;
        if (taskId && other.task?.id === taskId) return note;
        if (!taskId && !other.task?.id && label && other.label.trim().toLowerCase() === label) return note;
      }
    }
    return undefined;
  }

  const day = {
    columns: [{
      blocks: [
        { id: 'b1', label: 'Write spec', task: { id: 't1' }, resumeNote: 'Stopped at section 2' },
        { id: 'b2', label: 'Write spec', task: { id: 't2' } },
        { id: 'b3', label: 'Write spec', task: { id: 't1' } },
        { id: 'b4', label: 'Deep reading', resumeNote: 'Page 42' },
        { id: 'b5', label: 'deep reading' },
        { id: 'b6', label: 'Deep reading', task: { id: 't3' } },
      ],
    }],
  };

  // Same task id matches
  assert.equal(findResumeNote(day.columns[0].blocks[2], day), 'Stopped at section 2');
  // Different task id with identical label must NOT match via label fallback
  assert.equal(findResumeNote(day.columns[0].blocks[1], day), undefined);
  // Neither has task id -> label fallback matches
  assert.equal(findResumeNote(day.columns[0].blocks[4], day), 'Page 42');
  // Current block has task id, earlier block has no task id -> must NOT match via label fallback
  assert.equal(findResumeNote(day.columns[0].blocks[5], day), undefined);
});
