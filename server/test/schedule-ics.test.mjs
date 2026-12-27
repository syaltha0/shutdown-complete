import assert from 'node:assert/strict';
import test from 'node:test';
import { client, startServer } from '../../tools/lib/server.mjs';

const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const stamp = (d, time) => `${d.replaceAll('-', '')}T${time}`;
const weekday = (d) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
const event = (uid, d, title, room, rule) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${stamp(d, '090000Z')}`, `DTEND:${stamp(d, '105000Z')}`, `RRULE:FREQ=WEEKLY${rule}`, `SUMMARY:${title}`, ...(room ? [`LOCATION:${room}`] : []), 'END:VEVENT'];

test('a timetable file gives each class its room, its first day and the day it ends', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const api = client(srv.url);
  await api.call('/api/auth/setup', { email: 'a@example.test', password: 'Example-Test-Password!', signupMode: 'open' });
  const first = at(20), other = at(22);
  const whole = ['BEGIN:VEVENT', 'UID:w', `DTSTART;VALUE=DATE:${at(1).replaceAll('-', '')}`, 'SUMMARY:Enrolment', 'END:VEVENT'];
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...whole,
    ...event('a', first, 'Dynamics', 'B-204', `;UNTIL=${stamp(at(20 + 28), '235959Z')}`),
    ...event('b', other, 'Dynamics', 'Lab 2', `;UNTIL=${stamp(at(22 + 21), '235959Z')}`),
    ...event('c', first, 'Choir', '', ''), ...event('d', first, 'Trial lesson', '', ';COUNT=1'), 'END:VCALENDAR'].join('\r\n');
  const { status, body } = await api.call('/api/schedule/ics', { ics, tz: 'UTC' });
  assert.equal(status, 200);
  const [dynamics, choir] = ['Dynamics', 'Choir'].map((x) => body.slots.find((s) => s.title === x));
  assert.deepEqual(dynamics, { title: 'Dynamics', days: [weekday(first), weekday(other)].sort(), start: 540, end: 650, note: 'B-204, Lab 2', since: first, until: at(48) });
  // one with no end in sight has none
  assert.equal(body.slots.find((s) => s.title === 'Trial lesson').until, undefined);
  assert.deepEqual(choir, { title: 'Choir', days: [weekday(first)], start: 540, end: 650, note: '', since: first });
});
