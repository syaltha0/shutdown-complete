import test from 'node:test';
import assert from 'node:assert/strict';
import { pushService } from '../src/push.mjs';
import { openDb } from '../src/db.mjs';
import { fakeSubscription } from '../../tools/lib/push-receive.mjs';

// 2026-11-12 is a Thursday; 21:00 in Istanbul is 18:00Z
const at = (hhmmZ, date = '2026-11-12') => new Date(`${date}T${hhmmZ}:00Z`);
const iso = (d) => d.toISOString();
const habit = { id: 'read', name: 'Read', kind: 'check', unit: '', target: null, remindAt: '21:00' };
const day = (done, focus = null) => ({ columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', metrics: {}, shutdown: { done, at: done ? iso(at('17:00')) : null, steps: {} }, focus: { sessions: [], active: focus } });

function setup(settings) {
  const db = openDb(':memory:');
  const user = db.users.create({ email: 'q@example.org', name: 'Q', password: 'x' });
  const sub = fakeSubscription(); sub.timeZone = 'Europe/Istanbul';
  db.push.put(user.id, sub.json());
  const put = (key, value) => { const cur = db.docs.get(user.id, key); db.docs.put(user.id, key, value, cur?.version ?? 0); };
  put('settings', { metrics: [habit], ...settings });
  const log = [];
  const send = async (endpoint, init) => { log.push(JSON.parse(sub.open(init.body)).type); return new Response(null, { status: 201 }); };
  return { put, log, svc: pushService(db, { send, timers: false }) };
}

test('a closed day with quiet on holds habit reminders back', async () => {
  const s = setup({ quietAfterShutdown: true });
  s.put('day:2026-11-12', day(true));
  await s.svc.tick(at('18:05'));
  assert.deepEqual(s.log, []);
});

test('quiet off, or the day still open, keeps reminders as before', async () => {
  const off = setup({});
  off.put('day:2026-11-12', day(true));
  await off.svc.tick(at('18:05'));
  assert.deepEqual(off.log, ['habit']);
  const open = setup({ quietAfterShutdown: true });
  open.put('day:2026-11-12', day(false));
  await open.svc.tick(at('18:05'));
  assert.deepEqual(open.log, ['habit']);
});

test('reopening the day lifts the quiet at once', async () => {
  const s = setup({ quietAfterShutdown: true });
  s.put('day:2026-11-12', day(true));
  await s.svc.tick(at('18:05'));
  s.put('day:2026-11-12', day(false));
  await s.svc.tick(at('18:06'));
  assert.deepEqual(s.log, ['habit']);
});

test('a focus phase that ends after closing still announces itself', async () => {
  const s = setup({ quietAfterShutdown: true });
  s.put('day:2026-11-12', day(true, { phase: 'focus', startedAt: iso(at('17:30')), plannedMin: 25, pausedLeft: null, blockId: null, label: 'x' }));
  await s.svc.tick(at('17:56'));
  assert.deepEqual(s.log, ['focus-end']);
});

test('the next planning day is not quiet', async () => {
  const s = setup({ quietAfterShutdown: true });
  s.put('day:2026-11-12', day(true));
  s.put('day:2026-11-13', day(false));
  await s.svc.tick(at('18:05', '2026-11-13'));
  assert.deepEqual(s.log, ['habit']);
});
