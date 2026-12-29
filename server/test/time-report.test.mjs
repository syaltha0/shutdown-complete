import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['client/src/lib/timeReport.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
globalThis.document = { documentElement: {} };
const { aggregate, csv } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));

const range = { from: '2026-12-14', to: '2026-12-20' };
const now = { day: '2026-12-17', minutes: 600 };
const block = (id, start, end, subject, label = id) => ({ id, start, end, subject, label, kind: 'deep' });
const day = (...revisions) => ({ columns: revisions.map((blocks) => ({ blocks })) });
const report = (days) => aggregate(new Map(days.map(([date, value]) => [`day:${date}`, value])), range, now);

test('counts what stood of each revision as actual time and the first as planned time', () => {
  const redrawn = { columns: [
    { from: null, closedAt: 600, blocks: [block('morning', 480, 540), block('plan', 570, 660), block('dropped', 660, 720)] },
    { from: 600, closedAt: null, blocks: [block('later', 600, 690, 'Design')] },
  ], focus: { sessions: [{ blockId: 'morning', minutes: 25 }] } };
  const kept = report([['2026-12-16', redrawn]]);
  assert.deepEqual(kept.rows.map((r) => [r.label, r.minutes, r.focusMinutes]), [['morning', 60, 25], ['plan', 30, 0], ['later', 90, 0]]);
  assert.deepEqual(kept.plan, { planned: 210, actual: 180, difference: -30 });
  const result = report([
    ['2026-12-16', { columns: [{ from: null, closedAt: 540, blocks: [block('plan', 540, 660)] }, { from: 540, closedAt: null, blocks: [block('revised', 540, 570)] }] }],
    ['2026-12-13', day([block('outside', 480, 600)])],
  ]);
  assert.equal(result.total, 30);
  assert.equal(result.byKind.get('deep'), 30);
  assert.deepEqual([...result.byDay], [['2026-12-16', 30]]);
  assert.deepEqual(result.plan, { planned: 120, actual: 30, difference: -90 });
  assert.deepEqual(result.rows.map((r) => r.label), ['revised']);
  assert.equal(report([['2026-12-16', day()]]).plan, null);
});

test('includes completed blocks, clips an ongoing block and skips future time', () => {
  const result = report([
    ['2026-12-17', day([block('done', 510, 540), block('ongoing', 540, 630), block('next', 600, 660)])],
    ['2026-12-18', day([block('tomorrow', 510, 600)])],
  ]);
  assert.equal(result.total, 90);
  assert.deepEqual(result.plan, { planned: 90, actual: 90, difference: 0 }, 'today is compared up to now');
  assert.deepEqual(result.rows.map(({ label, end, minutes }) => [label, end, minutes]), [
    ['done', 540, 30], ['ongoing', 600, 60],
  ]);
});

test('groups by project, including the empty project, and keeps equal labels in separate projects', () => {
  const result = report([['2026-12-16', day([
    block('a', 540, 570, ' Design ', 'Review'), block('b', 570, 600, 'Design', 'Sketch'),
    block('c', 600, 660, undefined, 'Review'), block('d', 660, 690, '  ', 'Write'),
  ])]]);
  assert.deepEqual([...result.bySubject].map(([key, row]) => [key, row.minutes]), [['Design', 60], ['', 90]]);
  assert.deepEqual(result.byLabel.top.map(({ subject, label }) => [subject, label]), [
    ['', 'Review'], ['Design', 'Review'], ['Design', 'Sketch'], ['', 'Write'],
  ]);
});

test('adds linked focus to the block, project and label and counts unlinked sessions in the focus total', () => {
  const value = day([block('one', 540, 600, 'Design'), block('two', 600, 660, 'Design')]);
  value.focus = { sessions: [
    { blockId: 'one', minutes: 20 }, { blockId: 'one', minutes: 15 },
    { blockId: 'two', minutes: 10 }, { blockId: null, minutes: 25 }, { blockId: 'missing', minutes: 5 },
  ] };
  const result = report([['2026-12-16', value]]);
  assert.equal(result.focusMinutes, 75);
  assert.equal(result.bySubject.get('Design').focusMinutes, 45);
  assert.equal(result.byLabel.top[0].focusMinutes, 35);
  assert.deepEqual(result.rows.map((r) => r.focusMinutes), [35, 10]);
});

test('keeps ten leading labels and groups the remaining time', () => {
  const result = report([['2026-12-16', day(Array.from({ length: 12 }, (_, i) => block(`label ${i}`, 480 + i * 10, 490 + i * 10)))]]);
  assert.equal(result.byLabel.top.length, 10);
  assert.deepEqual(result.byLabel.other, { minutes: 20, focusMinutes: 0 });
});

test('writes a BOM and escapes commas, quotes, newlines and formula prefixes without changing Turkish characters', () => {
  assert.equal(csv([['Öğle, çay', 'Dedi "evet"', 'satır\nsonu', ' =1+1', 25, '0.42']]),
    '\uFEFF"Öğle, çay","Dedi ""evet""","satır\nsonu",\' =1+1,25,0.42\r\n');
});
