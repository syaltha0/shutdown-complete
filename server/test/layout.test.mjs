import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const code = ts.transpileModule(readFileSync('client/src/lib/layout.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { freeIntervals, layoutBlocks, suggestBlockStart: slot, busyCalendarIntervals, shiftTouchingBlocks } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const b = (id, start, end) => ({ id, start, end });
test('touching blocks and isolated groups use full width without mutating input', () => {
  const blocks = [b('b', 60, 90), b('a', 0, 60)];
  assert.deepEqual([...layoutBlocks(blocks).values()], [{ lane: 0, lanes: 1 }, { lane: 0, lanes: 1 }]);
  assert.equal(blocks[0].id, 'b'); assert.equal(layoutBlocks([]).size, 0);
});
test('nested and chained overlaps reuse first free lane and share peak group width', () => {
  const result = layoutBlocks([b('a', 0, 100), b('b', 10, 30), b('c', 20, 40), b('d', 30, 110), b('e', 110, 140)]);
  assert.deepEqual([...result.values()], [{ lane: 0, lanes: 3 }, { lane: 1, lanes: 3 }, { lane: 2, lanes: 3 }, { lane: 1, lanes: 3 }, { lane: 0, lanes: 1 }]);
});
test('equal starts are deterministic and every intersecting pair has different lanes', () => {
  const blocks = [b('c', 0, 90), b('a', 0, 60), b('b', 0, 60), b('d', 60, 120)];
  const result = layoutBlocks(blocks);
  assert.deepEqual(result, layoutBlocks([...blocks].reverse()));
  for (const a of blocks) for (const b of blocks) if (a.id !== b.id && a.start < b.end && a.end > b.start) assert.notEqual(result.get(a.id).lane, result.get(b.id).lane);
});
test('empty day starts at configured start or next quarter hour today', () => {
  assert.deepEqual(slot([], 480, 1080), { start: 480, end: 540 });
  assert.deepEqual(slot([], 480, 1080, 601), { start: 615, end: 675 });
});
test('now inside nested blocks advances past their union and shortens to the free gap', () => {
  assert.deepEqual(slot([b('a', 600, 660), b('b', 630, 690), b('c', 735, 800)], 480, 1080, 640), { start: 690, end: 735 });
  assert.deepEqual(slot([b('a', 510, 600)], 480, 1080), { start: 480, end: 510 });
});
test('full day and end of day fallback stay in day, including planning minutes beyond midnight', () => {
  assert.deepEqual(slot([b('a', 480, 1080)], 480, 1080, 600), { start: 1050, end: 1080, noGap: true });
  assert.deepEqual(slot([], 480, 1080, 1050), { start: 1050, end: 1080 });
  assert.deepEqual(slot([b('a', 480, 1080)], 480, 1080, 1090), { start: 1050, end: 1080, noGap: true });
  assert.deepEqual(slot([b('a', 480, 600)], 480, 1080, 1070), { start: 600, end: 660, noGap: true });
  assert.deepEqual(slot([], 240, 1680, 1560), { start: 1560, end: 1620 });
});
test('calendar busy intervals are avoided when suggesting task slots', () => {
  // 10:00-11:00 busy with a 45-min task: fits before from floor 540, or right after when before is too short / at floor 600
  assert.deepEqual(slot([], 540, 1080, undefined, 45, [{ start: 600, end: 660 }]), { start: 540, end: 585 });
  assert.deepEqual(slot([], 540, 1080, 580, 45, [{ start: 600, end: 660 }]), { start: 660, end: 705 });
  assert.deepEqual(slot([], 600, 1080, undefined, 45, [{ start: 600, end: 660 }]), { start: 660, end: 705 });
  // Half-open: appointment ending at 600 does not overlap [600, 645)
  assert.deepEqual(slot([], 540, 1080, undefined, 45, [{ start: 540, end: 600 }]), { start: 600, end: 645 });
  // Busy covering the whole day reports noGap
  assert.deepEqual(slot([], 540, 1080, undefined, 45, [{ start: 540, end: 1080 }]), { start: 1050, end: 1080, noGap: true });
});
test('busyCalendarIntervals ignores all-day, declined, cancelled, free and already-materialized events and clips to bounds', () => {
  const events = [
    { cal: 'work', uid: 'allday', title: 'Conf', start: 0, end: 1440, allDay: true },
    { cal: 'work', uid: 'dec1', title: 'Declined', start: 600, end: 660, allDay: false, declined: true },
    { cal: 'work', uid: 'dec2', title: 'Declined 2', start: 660, end: 720, allDay: false, partstat: 'DECLINED' },
    { cal: 'work', uid: 'can', title: 'Cancelled', start: 720, end: 780, allDay: false, status: 'CANCELLED' },
    { cal: 'work', uid: 'free', title: 'FYI', start: 780, end: 840, allDay: false, free: true },
    { cal: 'work', uid: 'mat', title: 'Already block', start: 600, end: 660, allDay: false },
    { cal: 'work', uid: 'keep', title: 'Real meeting', start: 500, end: 660, allDay: false },
    { cal: 'work', uid: 'late', title: 'After day', start: 1100, end: 1200, allDay: false },
  ];
  const busy = busyCalendarIntervals(events, 540, 1080, [{ calendar: 'work', uid: 'mat', date: '2026-12-10' }], '2026-12-10');
  assert.deepEqual(busy, [{ start: 540, end: 660 }]);
  assert.deepEqual(slot([], 540, 1080, undefined, 45, busy), { start: 660, end: 705 });
});
test('busyCalendarIntervals widens intervals by buffer, clips to day bounds, and leaves zero buffer unchanged', () => {
  const events = [
    { cal: 'work', uid: 'mid', title: 'Mid', start: 600, end: 660, allDay: false },
    { cal: 'work', uid: 'edge', title: 'Edge', start: 545, end: 570, allDay: false },
    { cal: 'work', uid: 'late', title: 'Late', start: 1070, end: 1100, allDay: false },
  ];
  assert.deepEqual(busyCalendarIntervals(events, 540, 1080, [], '2026-12-10', 0), [
    { start: 600, end: 660 },
    { start: 545, end: 570 },
    { start: 1070, end: 1080 },
  ]);
  assert.deepEqual(busyCalendarIntervals(events, 540, 1080, [], '2026-12-10', 15), [
    { start: 585, end: 675 },
    { start: 540, end: 585 },
    { start: 1055, end: 1080 },
  ]);
  const midBusy = busyCalendarIntervals([events[0]], 540, 1080, [], '2026-12-10', 15);
  assert.deepEqual(slot([], 630, 1080, undefined, 45, midBusy), { start: 675, end: 720 });
});
test('shiftTouchingBlocks shifts a block and following touching chain when it fits before dayEnd', () => {
  const blocks = [b('a', 540, 600), b('b', 600, 660), b('c', 660, 720), b('d', 780, 840)];
  const ok = shiftTouchingBlocks(blocks, 'b', 15, 1080);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.shiftedIds.sort(), ['b', 'c']);
  assert.deepEqual(ok.blocks, [b('a', 540, 600), b('b', 615, 675), b('c', 675, 735), b('d', 780, 840)]);
  // Does not fit before dayEnd
  const noRoom = shiftTouchingBlocks([b('a', 960, 1020), b('b', 1020, 1080)], 'b', 15, 1080);
  assert.equal(noRoom.ok, false);
});

test('free time merges overlaps and rounds inward within the active revision', () => {
  const blocks = [b('later', 700, 735), b('earlier', 600, 650), b('overlap', 630, 664)];
  assert.deepEqual(freeIntervals(blocks, 557, 779, 15), [
    { start: 570, end: 600 }, { start: 675, end: 690 }, { start: 735, end: 765 },
  ]);
  assert.equal(blocks[0].id, 'later');
  assert.deepEqual(freeIntervals(blocks, 604, 665, 15), []);
});
