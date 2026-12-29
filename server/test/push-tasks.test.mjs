import test from 'node:test';
import assert from 'node:assert/strict';
import { pushService, tasksDue } from '../src/push.mjs';
import { openDb } from '../src/db.mjs';
import { fakeSubscription } from '../../tools/lib/push-receive.mjs';

const TZ = 'Europe/Istanbul', at = (hm, day = '2026-12-29') => Date.parse(`${day}T${hm}:00+03:00`);
const task = (id, extra = {}) => ({ id, text: `Task ${id}`, done: false, due: '2026-12-29', dueTime: '14:30', remind: 15, ...extra });
const ids = (list, planned, when, tz = TZ) => tasksDue(list, planned, when, tz).map((t) => t.id);

test('a task reminds from the chosen minutes before it is due', () => {
  assert.deepEqual(ids([task('a')], [], at('14:14')), []);
  assert.deepEqual(ids([task('a')], [], at('14:15')), ['a']);
  assert.deepEqual(ids([task('a')], [], at('14:44')), ['a'], 'a server that was down a while still says it');
  assert.deepEqual(ids([task('a')], [], at('14:45')), []);
  assert.deepEqual(ids([task('a', { remind: 0 })], [], at('14:29')), []);
  assert.deepEqual(ids([task('a', { remind: 0 })], [], at('14:30')), ['a']);
  assert.deepEqual(ids([task('a', { remind: 1440 })], [], at('14:30', '2026-12-28')), ['a'], 'a day before');
  assert.deepEqual(ids([task('a', { remind: 10080 })], [], at('14:31', '2026-12-22')), ['a'], 'a week before');
  assert.deepEqual(ids([task('a', { remind: 10080 })], [], at('15:00', '2026-12-24')), [], 'and not again in between');
  assert.deepEqual(ids([task('a')], [], Date.parse('2026-12-29T14:15:00Z'), 'Europe/London'), ['a'], 'in the zone of the device');
});

test('only open tasks with an hour and a reminder, and a repeating one on the day once', () => {
  const now = at('14:20');
  assert.deepEqual(ids([task('done', { done: true }), task('off', { cancelled: true }), task('shelf', { someday: true }), task('none', { remind: undefined }), task('null', { remind: null }), task('day', { dueTime: undefined }), task('bad', { due: 'soon' }), null, task('ok')], undefined, now), ['ok']);
  const daily = task('r', { repeat: { every: 1, unit: 'day' } });
  const copy = task('c', { plannedRepeat: { id: 'r', due: '2026-12-29', start: undefined } });
  assert.deepEqual(ids([daily], [copy], now), ['c']);
  assert.deepEqual(ids([daily], [{ ...copy, done: true }], now), [], 'ticked on the day');
  assert.deepEqual(ids([{ ...daily, due: '2026-12-28' }], [copy], now), ['c']);
});

function setup(settings = {}) {
  const db = openDb(':memory:'), user = db.users.create({ email: 'a@example.org', name: 'A', password: 'x' }).id;
  const sub = fakeSubscription(); sub.timeZone = TZ; db.push.put(user, sub.json());
  const put = (key, value) => assert.ok(!db.docs.put(user, key, value, db.docs.get(user, key)?.version ?? 0).conflict);
  put('settings', settings);
  const log = [], svc = pushService(db, { timers: false, send: async (_, init) => { log.push(JSON.parse(sub.open(init.body))); return new Response(null, { status: 201 }); } });
  return { db, user, put, log, svc, tick: (hm) => svc.tick(new Date(at(hm))) };
}

test('a reminder goes out once, without the name; a new hour is reminded of again', async () => {
  const s = setup();
  s.put('inbox', { items: [task('a')], lists: [] });
  await s.tick('14:14'); assert.equal(s.log.length, 0);
  await s.tick('14:15'); await s.tick('14:16');
  assert.deepEqual(s.log, [{ type: 'task', id: 'a', day: '2026-12-29' }]);
  s.put('inbox', { items: [task('a', { dueTime: '15:00' })], lists: [] });
  await s.tick('14:30'); assert.equal(s.log.length, 1);
  await s.tick('14:46'); assert.equal(s.log.length, 2);
  s.put('inbox', { items: [task('b', { dueTime: '15:10', done: true })], lists: [] });
  await s.tick('15:00'); assert.equal(s.log.length, 2);
});

test('quiet hours and a closed day hold it back', async () => {
  const s = setup({ quietHours: { enabled: true, from: '14:00', to: '15:00' } });
  s.put('inbox', { items: [task('a')], lists: [] });
  await s.tick('14:20'); assert.equal(s.log.length, 0);
  const t = setup({ quietAfterShutdown: true });
  t.put('inbox', { items: [task('a')], lists: [] });
  t.put('day:2026-12-29', { columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], shutdown: { done: true } });
  await t.tick('14:20'); assert.equal(t.log.length, 0);
});

test('the device asks its own account what a reminder is about', () => {
  const s = setup();
  s.put('inbox', { items: [task('a')], lists: [] });
  s.put('day:2026-12-29', { columns: [{ from: null, closedAt: null, blocks: [{ id: 'b', start: 600, end: 660, label: 'Statics', note: 'secret', kind: 'deep' }] }], tasks: [task('d')] });
  const about = (type, id, day = '2026-12-29', user = s.user) => s.svc.about(user, type, id, day);
  assert.deepEqual(about('task', 'a'), { name: 'Task a', due: '2026-12-29', time: '14:30', listed: true });
  assert.equal(about('task', 'd').listed, false);
  assert.deepEqual(about('block', 'b'), { name: 'Statics', start: 600, end: 660 });
  const other = s.db.users.create({ email: 'b@example.org', name: 'B', password: 'x' }).id;
  for (const x of [about('task', 'zz'), about('block', 'a'), about('note', 'a'), about('task', undefined), about('task', 'a', 'today'), about('task', 'a', '2026-12-29', other)]) assert.equal(x, null);
});
