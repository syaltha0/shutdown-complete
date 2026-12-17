import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['client/src/lib/forecast.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
globalThis.document = { documentElement: {} };
const { finishForecast } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const from = 16 * 60;
const shutdown = 17 * 60 + 30;
const task = (id, estimate, extra) => ({ id, text: id, estimate, done: false, ...extra });
const block = (label, start, end, extra) => ({ label, start, end, ...extra });
const forecast = overrides => finishForecast({
  date: '2026-12-10', from, settings: { endHour: 18, wholeDay: true, setupDone: true }, blocks: [], tasks: [], ...overrides,
});

test('fits at shutdown and uses the latest remaining block when tasks finish earlier', () => {
  assert.deepEqual(forecast({ tasks: [task('work', 15)], blocks: [block('fixed', 1030, shutdown)] }), {
    finish: shutdown, shutdown, overrun: 0, unestimated: 0,
  });
  assert.equal(forecast({ settings: { endHour: 18, setupDone: true } }).shutdown, 1080);
});

test('flows through short gaps and overlapping busy calendar events beyond shutdown', () => {
  const result = forecast({
    tasks: [task('work', 100)],
    blocks: [block('past', 900, from), block('fixed', 980, 1010)],
    events: [
      { start: 1000, end: 1015 },
      { start: 1020, end: 1035 },
      { start: 1025, end: 1040 },
      { start: 1040, end: 1100, declined: true },
      { start: 1040, end: 1100, free: true },
      { start: 0, end: 1440, allDay: true },
    ],
  });
  assert.deepEqual(result, { finish: 1115, shutdown, overrun: 65, unestimated: 0 });
});

test('counts open tasks without estimates and skips estimates already on the plan', () => {
  const result = forecast({
    tasks: [
      task('linked', 120), task(' legacy ', 120), task('one', 15),
      task('unknown'), task('blocked with no estimate'), task('done', undefined, { done: true }),
      task('cancelled', undefined, { cancelled: true }), task('someday', 120, { someday: true }),
    ],
    blocks: [
      block('Renamed', from, from + 15, { task: { id: 'linked', list: 'day', day: '2026-12-10' } }),
      block('LEGACY', from + 15, from + 30),
      block('blocked with no estimate', from + 15, from + 30),
    ],
  });
  assert.deepEqual(result, { finish: from + 45, shutdown, overrun: 0, unestimated: 2 });
  assert.deepEqual(forecast({ from: 1100, tasks: [task('unknown')] }), { finish: null, shutdown, overrun: 0, unestimated: 1 });
});

test('uses a moved calendar block once and ignores time already elapsed', () => {
  const result = forecast({
    from: 990,
    blocks: [block('moved', 980, 1000, { source: { calendar: 'work', uid: 'meeting', date: '2026-12-10' } })],
    events: [{ cal: 'work', uid: 'meeting', start: 1000, end: 1030 }],
    tasks: [task('work', 30)],
  });
  assert.equal(result.finish, 1030);
});

test('reserves a whole-minute percentage of time left before closing', () => {
  const tasks = [task('work', 80)];
  const settings = { endHour: 18, wholeDay: true, setupDone: true };
  assert.equal(forecast({ tasks, settings }).finish, 1040);
  assert.equal(forecast({ tasks, settings: { ...settings, interruptionReserve: 10 } }).finish, 1049);
  assert.equal(forecast({ tasks, settings: { ...settings, interruptionReserve: 15 } }).finish, 1054);
  assert.equal(forecast({ tasks, settings: { ...settings, interruptionReserve: 20 } }).finish, 1058);
  assert.equal(forecast({ from: 1080, tasks, settings: { ...settings, interruptionReserve: 20 } }).finish, 1160);
});

test('a free-form block counts for a same-titled task only when the title is unique', () => {
  // two open "Review" tasks; one block titled "Review" stands for neither, so both estimates count
  const two = forecast({ tasks: [task('a', 30, { text: 'Review' }), task('b', 30, { text: 'Review' })], blocks: [block('Review', 960, 990)] });
  const one = forecast({ tasks: [task('a', 30, { text: 'Review' })], blocks: [block('Review', 960, 990)] });
  assert.ok(two.finish > one.finish, `${two.finish} > ${one.finish}`);
});

test('the appointment buffer keeps work away from calendar events like day placement does', () => {
  const events = [{ start: 990, end: 1020, allDay: false, status: 'confirmed', uid: 'e' }];
  const plain = forecast({ tasks: [task('w', 30)], events });
  const buffered = forecast({ tasks: [task('w', 30)], events, settings: { endHour: 18, wholeDay: true, setupDone: true, appointmentBuffer: 15 } });
  assert.ok(buffered.finish > plain.finish, `${buffered.finish} > ${plain.finish}`);
});
