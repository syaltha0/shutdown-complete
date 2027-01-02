import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTodo, resources, regainRepeats, upsert, taskIcs, stepIcs, leftOrigins, withOrigin, withoutOrigin } from '../src/vtodo.mjs';

// Real Tasks.org export (calendar envelope added): https://github.com/tasks/tasks/issues/2158
const fixture = readFileSync(new URL('./fixtures/tasks-org.ics', import.meta.url), 'utf8');
const unfold = s => s.replace(/\r\n /g, '').replace(/\r/g, '');
test('Tasks.org export preserves extensions, COUNT=0 and VALARM after title edit', () => {
  const t = upsert({ items: [] }, 'inbox', 'task.ics', fixture, '2026-11-13').doc.items[0];
  const out = unfold(taskIcs({ ...t, text: 'Changed' }));
  for (const l of fixture.split(/\r?\n/).filter(l => l && !l.startsWith('SUMMARY:'))) assert.ok(out.includes(l), l);
  assert.ok(out.includes('SUMMARY:Changed'));
  assert.ok(!out.includes('SUMMARY:Weekly'));
});
const wrap = body => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VTODO\nUID:opaque\nSUMMARY:Original\n${body}\nEND:VTODO\nEND:VCALENDAR\n`;
test('opaque properties, recurrence exceptions, attachments and multiple alarms survive edits', () => {
  const raw = wrap('RRULE:FREQ=MONTHLY;COUNT=10;BYDAY=MO;BYSETPOS=-1\nEXDATE;TZID=Europe/Berlin:20261130T140000\nDUE;TZID=Europe/Berlin:20261113T140000\nDTSTART;TZID=Europe/Berlin:20261113T130000\nGEO:48.1;11.5\nURL:https://example.org/task\nATTACH;FMTTYPE=text/plain:https://example.org/a\nCLASS:PRIVATE\nX-TASKS-TEST:opaque\nBEGIN:VALARM\nACTION:AUDIO\nTRIGGER:-PT5M\nEND:VALARM\nBEGIN:VALARM\nACTION:DISPLAY\nTRIGGER:-PT15M\nEND:VALARM');
  const t = upsert({ items: [] }, 'inbox', 'opaque.ics', raw, '2026-11-13').doc.items[0];
  const out = unfold(taskIcs({ ...t, text: 'Edited', notes: 'Note' }));
  for (const line of raw.split('\n').filter(l => l && !l.startsWith('SUMMARY:'))) assert.ok(out.includes(line), line);
  assert.equal((out.match(/BEGIN:VALARM/g) ?? []).length, 2);
});
test('TZID and UTC describe the same instant; new timed dates have a UTC suffix', () => {
  const a = parseTodo(wrap('DUE;TZID=America/Los_Angeles:20261113T090000'));
  const b = parseTodo(wrap('DUE:20261113T170000Z'));
  assert.equal(a.due, b.due); assert.equal(a.dueTime, b.dueTime);
  const out = taskIcs({ id: 'new', text: 'Timed', due: a.due, dueTime: a.dueTime });
  assert.match(out, /DUE:20261113T170000Z/);
});
test('subtask opaque data survives title edit', () => {
  const p = { id: 'parent', text: 'Parent' };
  const raw = wrap('RELATED-TO;RELTYPE=PARENT:parent\nX-APPLE-SORT-ORDER:42\nURL:https://example.org');
  const s = upsert({ items: [p] }, 'inbox', 'child.ics', raw, '2026-11-13').doc.items[0].steps[0];
  const out = stepIcs({ ...s, text: 'Edited' }, p);
  assert.match(out, /X-APPLE-SORT-ORDER:42/); assert.match(out, /RELATED-TO;RELTYPE=PARENT:parent/);
});
test('unsupported recurrence completion preserves its set instead of rolling to a wrong day', () => {
  const raw = wrap('DUE;VALUE=DATE:20261130\nRRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-1;COUNT=8\nEXDATE;VALUE=DATE:20261228\nSTATUS:COMPLETED');
  const t = upsert({ items: [] }, 'inbox', 'opaque.ics', raw, '2026-11-13').doc.items[0];
  assert.equal(t.done, true); assert.equal(t.due, '2026-11-30');
  assert.equal(t.repeat, undefined, 'the UI must not calculate a lossy recurrence approximation');
  assert.match(taskIcs(t), /BYSETPOS=-1;COUNT=8/);
});
test('editing representable recurrence fields retains opaque RRULE parts', () => {
  const raw = wrap('RRULE:FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO');
  const t = upsert({ items: [] }, 'inbox', 'opaque.ics', raw, '2026-11-13').doc.items[0];
  assert.match(taskIcs({ ...t, repeat: { ...parseTodo(raw).repeat, every: 2 } }), /BYSETPOS=-1/);
});
test('recurrence interval edit preserves timed UNTIL and ordinal BYDAY exactly', () => {
  const raw = wrap('RRULE:FREQ=MONTHLY;BYDAY=-1MO;UNTIL=20271231T230000Z');
  const t = upsert({ items: [] }, 'inbox', 'opaque.ics', raw, '2026-11-13').doc.items[0];
  const out = taskIcs({ ...t, repeat: { ...parseTodo(raw).repeat, every: 2 } });
  assert.match(out, /UNTIL=20271231T230000Z/); assert.match(out, /BYDAY=-1MO/); assert.match(out, /INTERVAL=2/);
});
test('editing a supported reminder changes its trigger without losing alarm extensions', () => {
  const raw = wrap('DUE:20261113T140000Z\nBEGIN:VALARM\nACTION:DISPLAY\nTRIGGER;RELATED=END:-PT15M\nX-ALARM-TEST:keep\nEND:VALARM');
  const t = upsert({ items: [] }, 'inbox', 'opaque.ics', raw, '2026-11-13').doc.items[0];
  const out = taskIcs({ ...t, remind: 30 });
  assert.match(out, /TRIGGER;RELATED=END:-PT30M/); assert.match(out, /X-ALARM-TEST:keep/);
  assert.equal((out.match(/BEGIN:VALARM/g) ?? []).length, 1);
});

// what Nextcloud Tasks and Tasks.org send with an hour: the zone, with rules of its own, beside the task
const zoned = (body) => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VTIMEZONE\nTZID:Europe/Berlin\nBEGIN:DAYLIGHT\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0200\nDTSTART:19700329T020000\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3\nEND:DAYLIGHT\nBEGIN:STANDARD\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100\nDTSTART:19701025T030000\nRDATE:19701025T030000\nEND:STANDARD\nEND:VTIMEZONE\nBEGIN:VTODO\nUID:zoned\nSUMMARY:Water the plants\nDUE;TZID=Europe/Berlin:20270104T090000\n${body}\nEND:VTODO\nEND:VCALENDAR\n`;
test('the rules of a time zone are not taken for those of the task beside it', () => {
  const take = (doc, body) => upsert(doc, 'inbox', 'zoned.ics', zoned(body), '2027-01-04', 'Europe/Berlin').doc;
  const doc = take({ items: [] }, 'RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=MO'), t = doc.items[0];
  assert.deepEqual(t.repeat, { every: 1, unit: 'week', days: [0] });
  const ticked = take(doc, 'RRULE:FREQ=WEEKLY;BYDAY=MO\nSTATUS:COMPLETED').items[0];
  assert.deepEqual([ticked.done, ticked.due], [false, '2027-01-11'], 'ticked in the other app, it comes back');
  const out = unfold(taskIcs({ ...t, repeat: { every: 2, unit: 'day' } }, 'Europe/Berlin'));
  assert.match(out.slice(out.indexOf('BEGIN:VTODO')), /RRULE:FREQ=DAILY;INTERVAL=2;WKST=SU\n/);
  assert.match(out, /RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3\n/, 'the zone keeps its own rule');
  assert.equal(take({ items: [] }, 'RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=MO').items[0].repeat, undefined);
});
test('a task that lost its repeat to the zone beside it gets it back, with nothing to send', () => {
  const t = upsert({ items: [] }, 'inbox', 'zoned.ics', zoned('RRULE:FREQ=WEEKLY;BYDAY=MO'), '2027-01-04').doc.items[0];
  const { repeat, ...lost } = { ...t, davBase: { ...t.davBase, repeat: undefined } };
  const doc = regainRepeats({ items: [lost] });
  assert.deepEqual(doc.items[0].repeat, repeat);
  assert.equal(taskIcs(doc.items[0]), taskIcs(lost));
  assert.equal(regainRepeats(doc), doc, 'once');
  const own = { items: [{ ...t, repeat: undefined }] };
  assert.equal(regainRepeats(own), own, 'a repeat taken away here stays away');
});

test('what came with a task from another app stays on the server and goes back with it', () => {
  const take = (doc, name, raw) => upsert(doc, 'inbox', name, raw, '2026-11-13').doc;
  let doc = take({ items: [] }, 'opaque.ics', wrap('X-OTHER:keep\nDUE;VALUE=DATE:20261130'));
  doc = take(doc, 'step.ics', wrap('RELATED-TO;RELTYPE=PARENT:opaque\nX-STEP:keep').replace('UID:opaque', 'UID:step'));
  doc = { ...doc, trash: [{ item: { ...doc.items[0], id: 'gone' }, deletedAt: '2026-11-12T00:00:00Z' }] };
  const page = withoutOrigin(doc);
  assert(!/davRaw|davBase/.test(JSON.stringify(page)));
  assert.deepEqual(withOrigin(page, doc), doc, 'saved as it was, nothing changes');
  const edited = { ...page, items: [{ ...page.items[0], text: 'Renamed' }, { id: 'new', text: 'New', done: false }, page.trash[0].item], trash: [] };
  const kept = withOrigin(edited, doc);
  assert.match(taskIcs(kept.items[0]), /SUMMARY:Renamed/); assert.match(taskIcs(kept.items[0]), /X-OTHER:keep/);
  assert.match(stepIcs(kept.items[0].steps[0], kept.items[0]), /X-STEP:keep/);
  assert.equal(kept.items[1].davRaw, undefined);
  assert.equal(kept.items[2].davRaw, doc.trash[0].item.davRaw, 'brought back from the trash');
  assert.deepEqual(withOrigin({ ...doc, items: [{ ...doc.items[0], davRaw: 'old' }] }, doc).items[0], doc.items[0], 'an app from before may still send it');
});
test('a task put on a day and back again keeps what it came with, for an hour', () => {
  const t = upsert({ items: [] }, 'inbox', 'task.ics', fixture, '2026-11-13').doc.items[0];
  const stored = { items: [t] }, page = withoutOrigin(stored), away = { items: [] };
  let clock = 0;
  const left = leftOrigins(() => clock);
  left.note('a', stored, withOrigin(away, stored, left.of('a')));
  clock = 50 * 60_000;
  assert.deepEqual(withOrigin(page, away, left.of('a')), stored);
  assert.deepEqual(withOrigin(page, away, left.of('b')), page, 'another account has nothing of it');
  left.note('a', away, withOrigin(page, away, left.of('a')));
  assert.equal(left.of('a').size, 0, 'back in the lists, it is no longer kept aside');
  left.note('a', stored, away); clock += 61 * 60_000;
  assert.equal(left.of('a').size, 0);
});

test('retrying a completed PUT does not consume another occurrence or undo local progress', () => {
  const body = wrap('DUE;VALUE=DATE:20261230\nRRULE:FREQ=DAILY;COUNT=2\nSTATUS:COMPLETED');
  const put = (doc, ics, today) => upsert(doc, 'inbox', 'opaque.ics', ics, today).doc;
  const first = put({ items: [] }, body, '2026-12-30');
  assert.equal(first.items[0].due, '2026-12-31');
  first.items[0].percent = 25;
  const retry = put(first, body, '2026-12-31');
  assert.deepEqual(retry, first);
  const next = taskIcs(retry.items[0]).replace('STATUS:IN-PROCESS', 'STATUS:COMPLETED').replace('STATUS:NEEDS-ACTION', 'STATUS:COMPLETED');
  const last = put(retry, next, '2026-12-31');
  assert.equal(last.items[0].done, true);
  assert.equal(last.items[0].doneCount, 2);
  const edit = put(last, taskIcs(last.items[0]).replace('SUMMARY:Original', 'SUMMARY:Edited'), '2027-01-01').items[0];
  assert.equal(edit.text, 'Edited');
  assert.equal(edit.doneCount, 2);
  assert.equal(edit.lastDone, '2026-12-31');
});

test('a partial calendar read preserves exact bodies, ETags and custom names without serializing siblings', () => {
  const doc = { items: [
    { id: 'one', text: 'First', href: 'custom.ics', steps: [{ id: 's', text: 'Call', href: 'call.ics' }] },
    { id: 'two', text: 'Second' },
    { id: 'other', text: 'Private', list: 'private' },
  ] };
  const all = resources(doc, 'inbox');
  Object.defineProperty(doc.items[1], 'text', { get() { assert.fail('unrequested task was serialized'); } });
  for (const names of [[], ['call.ics'], ['custom.ics', 'call.ics', 'other.ics', 'missing.ics']]) {
    const selected = resources(doc, 'inbox', undefined, new Set(names));
    assert.deepEqual(selected, new Map([...all].filter(([name]) => names.includes(name))));
  }
});

test('alternating task zones keep seasonal offsets and unknown-zone fallbacks separate', () => {
  for (const [tz, winter, summer] of [
    ['Europe/Berlin', '08:00', '07:00'],
    ['America/New_York', '14:00', '13:00'],
    ['Custom/Office', '09:00', '09:00'],
    ['Europe/Berlin', '08:00', '07:00'],
  ]) {
    const raw = wrap(`DTSTART;TZID=${tz}:20260114T090000\nDUE;TZID=${tz}:20260714T090000`);
    const parsed = parseTodo(raw, 'UTC');
    assert.deepEqual([parsed.startTime, parsed.dueTime], [winter, summer]);
    const emitted = taskIcs({ id: 'x', text: 'Task', start: '2026-01-14', startTime: '09:00', due: '2026-07-14', dueTime: '09:00' }, tz);
    const roundTrip = parseTodo(emitted, 'UTC');
    assert.deepEqual([roundTrip.startTime, roundTrip.dueTime], [winter, summer]);
  }
});
