import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const withTasks = (...tasks) => ({ columns: [{ from: null, closedAt: null, blocks: [] }], tasks, shutdown: { done: false } });

test('a task on a plan reminds at its own time and opens the plan that holds it', async () => {
  const s = setup();
  s.put('day:2026-12-22', withTasks(task('past')));
  s.put('day:2026-12-30', withTasks(task('tomorrow', { due: '2026-12-30', remind: 1440 })));
  s.put('day:2027-01-05', withTasks(task('next', { due: '2027-01-05', remind: 10080 })));
  await s.tick('14:14');
  assert.equal(s.log.length, 0);
  await s.tick('14:15');
  await s.tick('14:30');
  assert.deepEqual(s.log, [
    { type: 'task', id: 'past', day: '2026-12-22' },
    { type: 'task', id: 'tomorrow', day: '2026-12-30' },
    { type: 'task', id: 'next', day: '2027-01-05' },
  ]);
  for (const { type, id, day } of s.log) assert.equal(s.svc.about(s.user, type, id, day).name, 'Task ' + id);
});

test('edits to plans add and remove reminders, including the copy of a repeat', async () => {
  const s = setup();
  const day = 'day:2026-12-28';
  s.put('inbox', { items: [task('list', { repeat: { unit: 'day', every: 1 } })] });
  s.put(day, withTasks(task('deleted'), task('finished'), task('off')));
  await s.tick('14:10');
  const copy = task('copy', { plannedRepeat: { id: 'list', due: '2026-12-29', doneCount: 0 } });
  s.put(day, withTasks(task('finished', { done: true }), task('off', { remind: undefined }), copy));
  await s.tick('14:15');
  assert.deepEqual(s.log, [{ type: 'task', id: 'copy', day: '2026-12-28' }]);
  s.put(day, withTasks(copy, task('new')));
  await s.tick('14:16');
  assert.deepEqual(s.log.at(-1), { type: 'task', id: 'new', day: '2026-12-28' });
  assert.equal(s.log.length, 2);
});

test('an announced repeat does not ring again when copied to a plan', async () => {
  const s = setup();
  s.put('inbox', { items: [task('list', { repeat: { unit: 'day', every: 1 } })] });
  await s.tick('14:15');
  s.put('day:2026-12-30', withTasks(task('copy', { plannedRepeat: { id: 'list', due: '2026-12-29', doneCount: 0 } })));
  await s.tick('14:16');
  assert.deepEqual(s.log, [{ type: 'task', id: 'list', day: '2026-12-29' }]);
});

test('a reminder follows a document edited, made again or written by another process between two minutes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-push-')), file = join(dir, 'a.db');
  const db = openDb(file), other = openDb(file);
  try {
    const user = db.users.create({ email: 'a@example.org', name: 'A', password: 'x' }).id;
    const log = [];
    for (let i = 0; i < 2; i++) {
      const sub = fakeSubscription(); sub.timeZone = TZ; db.push.put(user, sub.json());
      sub.log = []; log.push(sub);
    }
    const svc = pushService(db, { timers: false, send: async (url, init) => { const s = log.find((x) => x.endpoint === url); s.log.push(JSON.parse(s.open(init.body))); return new Response(null, { status: 201 }); } });
    const tick = (hm) => svc.tick(new Date(at(hm)));
    const plan = (start, ...tasks) => ({ columns: [{ from: null, closedAt: null, blocks: [{ id: 'b', start, end: start + 30, label: 'B', kind: 'deep' }] }], tasks, shutdown: { done: false } });
    const write = (to, key, value) => assert.ok(!to.docs.put(user, key, value, to.docs.version(user, key)).conflict);
    const key = 'day:2026-12-29';
    write(db, 'settings', { reminders: { before: 0 } });
    write(db, key, plan(900));
    await tick('14:00');
    assert.deepEqual(log.map((s) => s.log.length), [0, 0]);

    // another connection moves the block and adds a task
    write(other, key, plan(841, task('x', { dueTime: '14:02', remind: 0 })));
    await tick('14:01');
    await tick('14:02');
    for (const s of log) assert.deepEqual(s.log.splice(0).map((p) => [p.type, p.id]), [['block', 'b'], ['task', 'x']]);

    // reminders turned off and on again in the settings
    write(db, key, plan(843));
    write(db, 'settings', { reminders: {} });
    await tick('14:03');
    for (const s of log) assert.equal(s.log.length, 0);
    write(other, 'settings', { reminders: { before: 0 } });
    await tick('14:04');
    for (const s of log) assert.deepEqual(s.log.splice(0).map((p) => p.type), ['block']);

    // deleted and made again: the version starts over at one, the contents differ
    const fresh = '2026-12-30';
    write(db, `day:${fresh}`, plan(600));
    assert.equal(svc.about(user, 'block', 'b', fresh).start, 600);
    const raw = new DatabaseSync(file);
    raw.prepare('DELETE FROM user_docs WHERE user_id = ? AND key = ?').run(user, `day:${fresh}`);
    raw.close();
    assert.equal(svc.about(user, 'block', 'b', fresh), null);
    write(db, `day:${fresh}`, plan(660));
    assert.equal(svc.about(user, 'block', 'b', fresh).start, 660);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
