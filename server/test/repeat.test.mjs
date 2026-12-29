// The weekly schedule on the server: days nobody opened yet count for reminders and the published feed (the linked
// calendar: plansync.test.mjs). The rule itself is tested through the planner in schedule-exceptions.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { pushService } from '../src/push.mjs';
import { plannerIcs } from '../src/publication.mjs';
import { blankDay, plannedDay, withPlannedDays } from '../src/repeat.mjs';
import { fakeSubscription } from '../../tools/lib/push-receive.mjs';

// 2026-11-12 is a Thursday (Monday = 0)
const lecture = { id: 'lec', label: 'Lecture', note: '', kind: 'meeting', start: 600, end: 690, days: [3], since: '2026-11-01' };

test('a reminder and the morning count know the weekly blocks of a day not opened yet', async () => {
  const db = openDb(':memory:'), user = db.users.create({ email: 'a@example.org', name: 'A', password: 'x' }).id;
  const sub = fakeSubscription(); sub.timeZone = 'Europe/Istanbul'; db.push.put(user, sub.json());
  db.docs.put(user, 'settings', { schedule: [lecture], reminders: { before: 10 }, notify: { morning: true, morningAt: '08:30' } }, 0);
  const log = [], svc = pushService(db, { timers: false, send: async (_, init) => { log.push(JSON.parse(sub.open(init.body))); return new Response(null, { status: 201 }); } });
  await svc.tick(new Date('2026-11-12T05:31:00Z'));
  await svc.tick(new Date('2026-11-12T06:51:00Z'));
  assert.deepEqual(log, [{ type: 'morning', n: 1 }, { type: 'block', id: 'lec-2026-11-12', day: '2026-11-12' }]);
  assert.deepEqual(svc.about(user, 'block', 'lec-2026-11-12', '2026-11-12'), { name: 'Lecture', start: 600, end: 690 });
  assert.equal(db.docs.get(user, 'day:2026-11-12'), null, 'looking at a day does not make it');
  // the day opened and the block taken off it: silence
  db.push.prune(Date.parse('2027-01-01'));
  db.docs.put(user, 'day:2026-11-12', { ...blankDay(), repeats: ['lec'] }, 0);
  await svc.tick(new Date('2026-11-12T06:52:00Z'));
  assert.equal(log.length, 2);
});

test('the published feed has the weekly blocks of the days ahead, without the days off', () => {
  const settings = { schedule: [lecture], exceptions: [{ id: 'x', from: '2026-11-19', to: '2026-11-19', label: 'Off', applies: 'all' }] };
  const ics = plannerIcs([{ key: 'settings', value: settings }], 'Europe/Istanbul', false, new Date('2026-11-12T06:00:00Z'));
  assert.deepEqual(ics.match(/DTSTART:\d{8}/g), ['20261112', '20261126', '20261203', '20261210'].map((d) => `DTSTART:${d}`));
});

test('a schedule or a day that cannot be read is left as it is', () => {
  const day = blankDay();
  for (const schedule of [undefined, 'x', [], [{ id: 'a' }], [null]]) assert.equal(plannedDay(day, '2026-11-12', { schedule }, '2026-11-12'), day);
  assert.equal(plannedDay(undefined, '2026-11-13', { schedule: [lecture] }, '2026-11-12'), undefined, 'nothing comes that day');
  assert.equal(plannedDay(undefined, '2026-11-05', { schedule: [lecture] }, '2026-11-12'), undefined, 'a past day is not filled');
  const docs = [{ key: 'inbox', value: {} }];
  assert.equal(withPlannedDays(docs, {}, '2026-11-12', '2026-12-12'), docs);
});
