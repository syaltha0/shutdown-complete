import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { checkFeed, feedState } from '../src/calendar.mjs';

const date = '20261212';
const viewer = 'Europe/Istanbul';
const now = Date.parse('2026-12-11T23:00:00Z');
const event = (i, start, secret) => [
  'BEGIN:VEVENT', `UID:${i}-${secret}`, `SUMMARY:${secret}`, `LOCATION:${secret}`,
  `DTSTART${start}`, 'END:VEVENT',
];

test('feed check samples five local starts without exposing feed text or changing cache state', async (t) => {
  const token = 'example-preview-token';
  const feed = createServer((req, res) => {
    const address = `http://${req.headers.host}${req.url}`;
    const starts = [
      `;TZID=Asia/Tokyo:${date}T150000`, ':20261211T233000Z', `:${date}T120000`,
      `;TZID=${token}:${date}T130000`, `;VALUE=DATE:${date}`, `:${date}T150000`,
    ];
    res.end(['BEGIN:VCALENDAR', ...starts.flatMap((start, i) => event(i, start, address)), 'END:VCALENDAR'].join('\r\n'));
  });
  t.after(() => new Promise(resolve => feed.close(resolve)));
  feed.listen(0, '127.0.0.1');
  await once(feed, 'listening');
  const address = `http://127.0.0.1:${feed.address().port}/calendar.ics?token=${token}`;
  const allowPrivate = process.env.CALENDAR_ALLOW_PRIVATE;
  const allowlist = process.env.CALENDAR_PRIVATE_HOSTS;
  t.after(() => {
    if (allowPrivate === undefined) delete process.env.CALENDAR_ALLOW_PRIVATE;
    else process.env.CALENDAR_ALLOW_PRIVATE = allowPrivate;
    if (allowlist === undefined) delete process.env.CALENDAR_PRIVATE_HOSTS;
    else process.env.CALENDAR_PRIVATE_HOSTS = allowlist;
  });
  process.env.CALENDAR_ALLOW_PRIVATE = 'off';
  process.env.CALENDAR_PRIVATE_HOSTS = '';
  await assert.rejects(checkFeed(address, viewer, now), { code: 'private' });
  process.env.CALENDAR_PRIVATE_HOSTS = '127.0.0.1';
  await assert.rejects(checkFeed(address.replace('://', '://fixture-user:fixture-password@'), viewer, now), { code: 'url' });

  const state = feedState(address);
  const result = await checkFeed(address, viewer, now);
  assert.deepEqual(result, {
    ok: true,
    upcoming: 6,
    preview: [
      { date: '2026-12-12', minute: null, treatment: 'all-day' },
      { date: '2026-12-12', minute: 150, treatment: 'utc' },
      { date: '2026-12-12', minute: 540, treatment: 'named', zone: 'Asia/Tokyo' },
      { date: '2026-12-12', minute: 720, treatment: 'floating' },
      { date: '2026-12-12', minute: 780, treatment: 'unknown', zone: viewer },
    ],
  });
  assert.ok(!JSON.stringify(result).includes(token));
  assert.ok(!JSON.stringify(result).includes(address));
  assert.deepEqual(feedState(address), state);
});
