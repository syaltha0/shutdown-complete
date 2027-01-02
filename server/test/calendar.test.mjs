import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, eventsBetween, feedProblem } from '../src/calendar.mjs';

test('private-host exception is exact and never permits credentials or other schemes', async () => {
  const prev = process.env.CALENDAR_PRIVATE_HOSTS;
  const all = process.env.CALENDAR_ALLOW_PRIVATE;
  delete process.env.CALENDAR_ALLOW_PRIVATE;
  process.env.CALENDAR_PRIVATE_HOSTS = 'cloud.internal';
  try {
    assert.equal(await feedProblem('https://cloud.internal/a.ics'), null);
    assert.equal(await feedProblem('https://other.internal/a.ics'), 'private');
    assert.equal(await feedProblem('https://cloud.internal.evil.internal/a.ics'), 'private');
    assert.equal(await feedProblem('https://user:pw@cloud.internal/a.ics'), 'url');
    assert.equal(await feedProblem('file://cloud.internal/a.ics'), 'url');
  } finally {
    if (prev === undefined) delete process.env.CALENDAR_PRIVATE_HOSTS; else process.env.CALENDAR_PRIVATE_HOSTS = prev;
    if (all === undefined) delete process.env.CALENDAR_ALLOW_PRIVATE; else process.env.CALENDAR_ALLOW_PRIVATE = all;
  }
});

const feed = (...events) => parseFeed(['BEGIN:VCALENDAR', ...events.flatMap(lines => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n'));
test('RRULE excludes EXDATE and replaces a moved RECURRENCE-ID occurrence', () => {
  const parsed = feed([
    'UID:series', 'SUMMARY:Original', 'DTSTART;TZID=Europe/Istanbul:20261109T090000', 'DURATION:PT1H',
    'RRULE:FREQ=DAILY;COUNT=4', 'EXDATE;TZID=Europe/Istanbul:20261110T090000',
  ], [
    'UID:series', 'SUMMARY:Moved', 'RECURRENCE-ID;TZID=Europe/Istanbul:20261111T090000',
    'DTSTART;TZID=Europe/Istanbul:20261111T110000', 'DURATION:PT1H',
  ]);
  const days = eventsBetween(parsed, '2026-11-09', '2026-11-12', 'Europe/Istanbul');
  assert.deepEqual(Object.keys(days).sort(), ['2026-11-09', '2026-11-11', '2026-11-12']);
  assert.deepEqual(days['2026-11-11'], [{ uid: 'series', location: undefined, description: undefined, title: 'Moved', start: 660, end: 720, allDay: false }]);
  assert.equal(days['2026-11-09'][0].start, 540);
});
test('Windows TZID maps to IANA and converts to the viewer zone', () => {
  const parsed = feed(['UID:windows', 'DTSTART;TZID="Turkey Standard Time":20261112T090000', 'DTEND;TZID="Turkey Standard Time":20261112T100000']);
  assert.equal(parsed[0].start.tz, 'Europe/Istanbul');
  assert.deepEqual(eventsBetween(parsed, '2026-11-12', '2026-11-12', 'UTC')['2026-11-12'], [{ uid: 'windows', location: undefined, description: undefined, title: '', start: 360, end: 420, allDay: false }]);
});
test('weekly RRULE respects BYDAY, interval and inclusive UNTIL', () => {
  const parsed = feed(['UID:weekly', 'DTSTART;VALUE=DATE:20261109', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;UNTIL=20261123']);
  assert.deepEqual(Object.keys(eventsBetween(parsed, '2026-11-09', '2026-11-30', 'UTC')).sort(), ['2026-11-09', '2026-11-13', '2026-11-23']);
});

test('timed VEVENT boundaries render accurately across spring and fall DST transitions', () => {
  // New York spring forward (2026-03-08 02:00 -> 03:00): 01:30 EST to 03:30 EDT is 1h (06:30Z..07:30Z)
  const nySpring = feed([
    'UID:ny-spring', 'SUMMARY:Spring',
    'DTSTART;TZID=America/New_York:20260308T013000',
    'DTEND;TZID=America/New_York:20260308T033000',
  ]);
  const nySpringUtc = eventsBetween(nySpring, '2026-03-08', '2026-03-08', 'UTC')['2026-03-08'];
  assert.equal(nySpringUtc.length, 1);
  assert.equal(nySpringUtc[0].start, 390); // 06:30
  assert.equal(nySpringUtc[0].end, 450);   // 07:30 (not 08:30)
  const nySpringLocal = eventsBetween(nySpring, '2026-03-08', '2026-03-08', 'America/New_York')['2026-03-08'];
  assert.equal(nySpringLocal.length, 1);
  assert.equal(nySpringLocal[0].start, 90);  // 01:30
  assert.equal(nySpringLocal[0].end, 210);   // 03:30

  // Europe/Berlin spring forward (2026-03-29 02:00 -> 03:00): 01:30 CET to 03:30 CEST is 1h (00:30Z..01:30Z)
  const berlinSpring = feed([
    'UID:de-spring', 'SUMMARY:Berlin Spring',
    'DTSTART;TZID=Europe/Berlin:20260329T013000',
    'DTEND;TZID=Europe/Berlin:20260329T033000',
  ]);
  const berlinSpringUtc = eventsBetween(berlinSpring, '2026-03-29', '2026-03-29', 'UTC')['2026-03-29'];
  assert.equal(berlinSpringUtc.length, 1);
  assert.equal(berlinSpringUtc[0].start, 30);
  assert.equal(berlinSpringUtc[0].end, 90);

  // New York fall back (2026-11-01 is 25 hours): 00:30 EDT to 23:30 EST must stay one segment for Nov 1
  const nyFall = feed([
    'UID:ny-fall', 'SUMMARY:Fall',
    'DTSTART;TZID=America/New_York:20261101T003000',
    'DTEND;TZID=America/New_York:20261101T233000',
  ]);
  const nyFallDays = eventsBetween(nyFall, '2026-11-01', '2026-11-02', 'America/New_York');
  assert.deepEqual(Object.keys(nyFallDays), ['2026-11-01']);
  assert.equal(nyFallDays['2026-11-01'].length, 1);
  assert.equal(nyFallDays['2026-11-01'][0].start, 30);
  assert.equal(nyFallDays['2026-11-01'][0].end, 1410);

  // Local midnight end on fall-back day does not spill an empty segment into the next day
  const midnight = feed([
    'UID:midnight', 'SUMMARY:Midnight',
    'DTSTART;TZID=America/New_York:20261101T230000',
    'DTEND;TZID=America/New_York:20261102T000000',
  ]);
  const midnightDays = eventsBetween(midnight, '2026-11-01', '2026-11-02', 'America/New_York');
  assert.deepEqual(Object.keys(midnightDays), ['2026-11-01']);
  assert.equal(midnightDays['2026-11-01'][0].start, 1380);
  assert.equal(midnightDays['2026-11-01'][0].end, 1440);

  // Differing valid endpoint zones (flight: NY 09:00 EDT = 13:00Z -> Berlin 17:00 CEST = 15:00Z -> 2h)
  const diffZones = feed([
    'UID:flight', 'SUMMARY:Flight',
    'DTSTART;TZID=America/New_York:20260601T090000',
    'DTEND;TZID=Europe/Berlin:20260601T170000',
  ]);
  const flightUtc = eventsBetween(diffZones, '2026-06-01', '2026-06-01', 'UTC')['2026-06-01'];
  assert.equal(flightUtc.length, 1);
  assert.equal(flightUtc[0].start, 780); // 13:00
  assert.equal(flightUtc[0].end, 900);   // 15:00

  // Two-day all-day event keeps its exclusive end in two viewer zones
  const allDay = feed([
    'UID:allday', 'SUMMARY:Offsite',
    'DTSTART;VALUE=DATE:20260308',
    'DTEND;VALUE=DATE:20260310',
  ]);
  assert.deepEqual(Object.keys(eventsBetween(allDay, '2026-03-07', '2026-03-11', 'UTC')).sort(), ['2026-03-08', '2026-03-09']);
  assert.deepEqual(Object.keys(eventsBetween(allDay, '2026-03-07', '2026-03-11', 'America/Los_Angeles')).sort(), ['2026-03-08', '2026-03-09']);
});

test('RECURRENCE-ID RANGE=THISANDFUTURE shifts all later occurrences across DST and handles cancellations', () => {
  const parsed = feed([
    'UID:weekly-sync', 'SUMMARY:Sync',
    'DTSTART;TZID=Europe/Berlin:20260301T090000',
    'DTEND;TZID=Europe/Berlin:20260301T100000',
    'RRULE:FREQ=WEEKLY;COUNT=6',
    'EXDATE;TZID=Europe/Berlin:20260308T090000',
  ], [
    // Cancelled detached occurrence lacking DTSTART (April 5)
    'UID:weekly-sync', 'STATUS:CANCELLED',
    'RECURRENCE-ID;TZID=Europe/Berlin:20260405T090000',
  ], [
    // THISANDFUTURE shifts March 15, March 22, and March 29 (after Berlin DST) from 09:00 to 11:00
    'UID:weekly-sync', 'SUMMARY:Sync (Later)',
    'RECURRENCE-ID;TZID=Europe/Berlin;RANGE=THISANDFUTURE:20260315T090000',
    'DTSTART;TZID=Europe/Berlin:20260315T110000',
    'DTEND;TZID=Europe/Berlin:20260315T120000',
  ]);
  const days = eventsBetween(parsed, '2026-03-01', '2026-04-10', 'Europe/Berlin');
  assert.deepEqual(Object.keys(days).sort(), ['2026-03-01', '2026-03-15', '2026-03-22', '2026-03-29']);
  assert.equal(days['2026-03-01'].length, 1);
  assert.equal(days['2026-03-01'][0].start, 540); // 09:00
  assert.equal(days['2026-03-01'][0].title, 'Sync');
  for (const d of ['2026-03-15', '2026-03-22', '2026-03-29']) {
    assert.equal(days[d].length, 1, `${d} should have exactly one occurrence`);
    assert.equal(days[d][0].start, 660, `${d} should start at 11:00 local`);
    assert.equal(days[d][0].end, 720, `${d} should end at 12:00 local`);
    assert.equal(days[d][0].title, 'Sync (Later)');
  }
  // Verify UTC instant shifted across Berlin DST on March 29 (11:00 CEST = 09:00Z vs 11:00 CET = 10:00Z on March 22)
  const utcDays = eventsBetween(parsed, '2026-03-22', '2026-03-29', 'UTC');
  assert.equal(utcDays['2026-03-22'][0].start, 600); // 10:00Z
  assert.equal(utcDays['2026-03-29'][0].start, 540); // 09:00Z
});

test('unsupported RECURRENCE-ID RANGE surfaces as incomplete data', () => {
  const parsed = feed([
    'UID:unsup', 'SUMMARY:Series',
    'DTSTART;TZID=UTC:20260301T090000', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;COUNT=3',
  ], [
    'UID:unsup', 'SUMMARY:Prior',
    'RECURRENCE-ID;TZID=UTC;RANGE=THISANDPRIOR:20260308T090000',
    'DTSTART;TZID=UTC:20260308T100000', 'DURATION:PT1H',
  ]);
  const days = eventsBetween(parsed, '2026-03-01', '2026-03-20', 'UTC');
  assert.equal(days.incomplete, true);
});


test('repeating events fall on the days RFC 5545 gives them', () => {
  // [start, rule, first day asked for, last day, the days], worked out with python-dateutil
  const cases = JSON.parse(readFileSync(new URL('./fixtures/rrules.json', import.meta.url), 'utf8'));
  for (const [start, rule, from, to, days] of cases) {
    assert.deepEqual(Object.keys(eventsBetween(feed(['UID:x', `DTSTART:${start}`, `RRULE:${rule}`]), from, to, 'UTC')).sort(), days, `${start} ${rule}`);
  }
});
test('an alarm inside an event leaves the event its own name, notes and length', () => {
  const [ev] = feed(['UID:x', 'SUMMARY:Talk', 'DESCRIPTION:Bring C:\\\\notes\\, please', 'DTSTART:20270104T090000', 'DURATION:PT1H', 'BEGIN:VALARM', 'SUMMARY:Alarm', 'DESCRIPTION:Reminder', 'DURATION:PT5M', 'END:VALARM']);
  assert.deepEqual([ev.title, ev.description, ev.duration], ['Talk', 'Bring C:\\notes, please', 'PT1H']);
});
test('a zone only the feed describes is read from there, also with a colon in its name', () => {
  const calendar = (id, parts) => parseFeed(['BEGIN:VCALENDAR', 'BEGIN:VTIMEZONE', `TZID:${id}`, ...parts, 'END:VTIMEZONE', 'BEGIN:VEVENT', 'UID:x',
    `DTSTART;TZID="${id}":20270614T090000`, `DTEND;TZID="${id}":20270614T100000`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
  const part = (kind, from, to, start, rule) => [`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${from}`, `TZOFFSETTO:${to}`, ...(rule ? [`RRULE:${rule}`] : []), `END:${kind}`];
  const at = (feed) => Object.entries(eventsBetween(feed, '2027-06-13', '2027-06-15', 'UTC')).map(([d, [e]]) => [d, e.start / 60]);
  const berlin = calendar('(UTC+01:00) Amsterdam, Berlin, Bern', [...part('STANDARD', '+0200', '+0100', '16010101T030000', 'FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10'), ...part('DAYLIGHT', '+0100', '+0200', '16010101T020000', 'FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3')]);
  assert.deepEqual(at(berlin), [['2027-06-14', 7]]);
  assert.deepEqual(at(calendar('Customized Time Zone', part('STANDARD', '+0530', '+0530', '16010101T000000'))), [['2027-06-14', 3.5]]);
  const south = calendar('Down under', [...part('STANDARD', '+1100', '+1000', '16010101T030000', 'FREQ=YEARLY;BYDAY=1SU;BYMONTH=4'), ...part('DAYLIGHT', '+1000', '+1100', '16010101T020000', 'FREQ=YEARLY;BYDAY=1SU;BYMONTH=10')]);
  assert.deepEqual(at(south), [['2027-06-13', 23]]);
  // clocks that no longer change: the last standard time counts
  const kept = calendar('Turkiye', [...part('DAYLIGHT', '+0200', '+0300', '20160327T030000'), ...part('STANDARD', '+0300', '+0200', '20151108T040000'), ...part('STANDARD', '+0300', '+0300', '20160907T000000')]);
  assert.deepEqual(at(kept), [['2027-06-14', 6]]);
});
test('an invitation the person declined is left out, for one date or all of them', () => {
  const event = (lines) => ['BEGIN:VEVENT', 'UID:x', 'DTEND:20270614T100000Z', ...lines, 'END:VEVENT'];
  const said = (who, answer) => `ATTENDEE;CN="Doe: J";PARTSTAT=${answer}:mailto:${who}`;
  const series = event(['DTSTART:20270614T090000Z', 'RRULE:FREQ=DAILY;COUNT=3', said('Me@example.test', 'ACCEPTED'), said('other@example.test', 'DECLINED')]);
  const once = event(['RECURRENCE-ID:20270615T090000Z', 'DTSTART:20270615T090000Z', said('Me@example.test', 'DECLINED')]);
  const days = (events, mine) => Object.keys(eventsBetween(parseFeed(['BEGIN:VCALENDAR', ...events, 'END:VCALENDAR'].join('\r\n')), '2027-06-14', '2027-06-16', 'UTC', undefined, mine));
  assert.deepEqual(days([...series, ...once], ['me@example.test']).sort(), ['2027-06-14', '2027-06-16']);
  assert.equal(days([...series, ...once], ['someone@example.test']).length, 3);
  assert.deepEqual(days(series, ['other@example.test']), []);
});

test('extra dates share the series clock, exclusions and overrides without consuming COUNT', () => {
  const events = feed([
    'UID:extra', 'DTSTART;TZID=Europe/Istanbul:20261201T100000', 'DURATION:PT1H',
    'RRULE:FREQ=DAILY;COUNT=2', 'RDATE:20261202T070000Z,20261203T070000Z,20261204T070000Z',
    'RDATE;TZID=Europe/Istanbul:20261205T100000', 'EXDATE:20261203T070000Z',
  ], ['UID:extra', 'RECURRENCE-ID:20261204T070000Z', 'DTSTART:20261204T090000Z', 'DURATION:PT1H']);
  const days = eventsBetween(events, '2026-12-01', '2026-12-05', 'UTC');
  assert.deepEqual(Object.keys(days).sort().map(d => [d, days[d].map(e => e.start)]), [
    ['2026-12-01', [420]], ['2026-12-02', [420]], ['2026-12-04', [540]], ['2026-12-05', [420]],
  ]);
});

test('all-day extra dates work without a rule, including a shift of this and future dates', () => {
  const events = feed(['UID:dates', 'DTSTART;VALUE=DATE:20261201', 'RDATE;VALUE=DATE:20261205,20261209'],
    ['UID:dates', 'RECURRENCE-ID;VALUE=DATE;RANGE=THISANDFUTURE:20261205', 'DTSTART;VALUE=DATE:20261206']);
  const days = eventsBetween(events, '2026-12-01', '2026-12-12', 'UTC');
  assert.deepEqual(Object.keys(days).sort(), ['2026-12-01', '2026-12-06', '2026-12-10']);
});

test('an explicit period supplies its own end or duration even on a regular occurrence', () => {
  const events = feed(['DTSTART:20261201T090000Z', 'DURATION:PT1H', 'RRULE:FREQ=DAILY;COUNT=2',
    'RDATE;VALUE=PERIOD:20261202T090000Z/PT30M,20261203T090000Z/20261203T110000Z']);
  const days = eventsBetween(events, '2026-12-01', '2026-12-03', 'UTC');
  assert.deepEqual(Object.values(days).map(list => list.map(e => e.end)), [[600], [570], [660]]);
});

test('one day of a long series agrees with the same day in a wider view', () => {
  const events = feed(['UID:trip', 'DTSTART;VALUE=DATE:20260101', 'DURATION:P10D', 'RRULE:FREQ=MONTHLY'],
    ['UID:shift', 'DTSTART:20260101T220000Z', 'DURATION:P8DT10H', 'RRULE:FREQ=MONTHLY;COUNT=12']);
  const month = eventsBetween(events, '2026-12-01', '2026-12-31', 'UTC');
  const day = eventsBetween(events, '2026-12-10', '2026-12-10', 'UTC');
  assert.deepEqual(day['2026-12-10'], month['2026-12-10']);
  assert.deepEqual(day['2026-12-10'].map(e => e.end), [1440, 480]);
  assert.deepEqual(eventsBetween(events, '2026-12-11', '2026-12-11', 'UTC'), {});
});

test('a range shift into the requested day can come from either side of the window', () => {
  for (const moved of ['20261203', '20261223']) {
    const events = feed(['UID:meeting', 'DTSTART:20261201T080000Z', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;COUNT=3'],
      ['UID:meeting', 'RECURRENCE-ID;RANGE=THISANDFUTURE:20261215T080000Z', 'DTSTART:' + moved + 'T110000Z']);
    const date = '2026-12-' + moved.slice(-2);
    const day = eventsBetween(events, date, date, 'UTC');
    assert.deepEqual(day[date]?.map(e => [e.start, e.end]), [[660, 720]]);
    assert.deepEqual(eventsBetween(events, '2026-12-15', '2026-12-15', 'UTC'), {});
  }
});

test('long counted series reach their last day without walking every earlier period', () => {
  const events = feed(['DTSTART:20000101T090000Z', 'RRULE:FREQ=DAILY;COUNT=10000']);
  assert.deepEqual(Object.keys(eventsBetween(events, '2027-05-18', '2027-05-20', 'UTC')), ['2027-05-18']);
  const weekdays = feed(['DTSTART:20000103T090000Z', 'RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=7000']);
  assert.deepEqual(Object.keys(eventsBetween(weekdays, '2026-10-30', '2026-11-03', 'UTC')), ['2026-10-30']);
});

test('the partial first week counts only weekdays on or after the original start', () => {
  const events = feed(['DTSTART:19691231T090000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=11']);
  const days = eventsBetween(events, '1970-03-01', '1970-03-31', 'UTC');
  assert.deepEqual(Object.keys(days), ['1970-03-09', '1970-03-11']);
  assert.equal(days['1970-03-11'][0].start, 540);
});

test('a narrow calendar query keeps long visits, date line crossings and moved dates', () => {
  const events = feed(
    ['UID:old', 'DTSTART:20210304T150000Z', 'DTEND:20210304T160000Z'],
    ['UID:visit', 'DTSTART:20261201T100000Z', 'DTEND;TZID=America/New_York:20270102T100000'],
    ['UID:long', 'DTSTART:20261201T100000Z', 'DURATION:P35D'],
    ['UID:east', 'DTSTART;TZID=Pacific/Pago_Pago:20261230T234500', 'DURATION:PT10M'],
    ['UID:west', 'DTSTART;TZID=Pacific/Kiritimati:20270103T001500', 'DURATION:PT10M'],
    ['UID:extra', 'DTSTART:20250201T090000', 'RDATE:20270101T100000', 'DURATION:PT30M'],
    ['UID:future', 'DTSTART:20340102T090000Z'],
  );
  const date = '2027-01-01';
  for (const [zone, crossing] of [['Pacific/Kiritimati', 'east'], ['Pacific/Pago_Pago', 'west']]) {
    const seen = [];
    const full = eventsBetween(events, date, date, zone, ms => seen.push(ms));
    assert.equal(seen.length, 8, 'preview observes out-of-window starts');
    const day = eventsBetween(events, date, date, zone);
    assert.deepEqual(day, full);
    assert.deepEqual(day[date].map(x => x.uid).sort(), [crossing, 'long', 'visit', 'extra'].sort());
  }
});
