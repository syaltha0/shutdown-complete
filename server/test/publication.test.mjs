import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { plannerIcs } from '../src/publication.mjs';
const now = new Date('2026-11-12T23:00:00Z');
const day = (blocks) => ({ columns: [{ closedAt: null, blocks }], tasks: [] });
const block = { id: 'one', label: 'Türkçe,;\\\n' + 'ş'.repeat(100), start: 540, end: 600, kind: 'deep' };
test('RFC 5545 escaping, UTF-8 octet folding, CRLF and account timezone', () => {
  const s = plannerIcs([{ key: 'day:2026-11-13', value: day([block]) }], 'Europe/Istanbul', false, now);
  for (const line of s.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(!s.replaceAll('\r\n', '').includes('\n'));
  const unfolded = s.replaceAll('\r\n ', '');
  assert.ok(unfolded.includes('SUMMARY:Türkçe\\,\\;\\\\\\n' + 'ş'.repeat(100)));
  assert.ok(s.includes('DTSTART:20261113T060000Z'));
  assert.ok(s.includes('CATEGORIES:deep'));
});
test('what stood of a redrawn day, inclusive date bounds and optional top-level tasks', () => {
  const d = day([block]); d.columns.unshift({ closedAt: 540, blocks: [{ ...block, id: 'cut', label: 'morning', start: 480, end: 570 }, { ...block, id: 'gone', label: 'old', start: 600, end: 660 }] });
  d.tasks = [{ id: 't', text: 'task', due: '2026-11-13', steps: [{ id: 's', text: 'subtask', due: '2026-11-13' }] }];
  const docs = ['2026-11-05', '2026-11-06', '2026-12-13', '2026-12-14'].map((x) => ({ key: 'day:' + x, value: d }));
  const s = plannerIcs(docs, 'Europe/Istanbul', true, now);
  assert.equal((s.match(/BEGIN:VEVENT/g) ?? []).length, 5);
  assert.ok(s.includes('SUMMARY:morning')); assert.ok(s.includes('DTEND:20261106T060000Z'), 'up to where the day was redrawn');
  assert.ok(!s.includes('SUMMARY:old')); assert.ok(!s.includes('subtask'));
  assert.ok(s.includes('DTEND;VALUE=DATE:20261114'));
  assert.ok(!plannerIcs(docs, 'Europe/Istanbul', false, now).includes('SUMMARY:task'));
});

test('bare CR cannot inject calendar properties and next-midnight ends roll over', () => {
  const s = plannerIcs([{ key: 'day:2026-11-13', value: day([{ ...block, label: 'safe\rATTACH:bad', start: 1380, end: 1440 }]) }], 'UTC', false, now);
  assert.ok(s.includes('SUMMARY:safe\\nATTACH:bad'));
  assert.ok(s.includes('DTEND:20261114T000000Z'));
});
test('daylight saving conversion follows the selected account zone', () => {
  const s = plannerIcs(['2026-03-28', '2026-03-29'].map((d) => ({ key: 'day:' + d, value: day([block]) })), 'Europe/Berlin', false, new Date('2026-03-28T12:00:00Z'));
  assert.ok(s.includes('DTSTART:20260328T080000Z'));
  assert.ok(s.includes('DTSTART:20260329T070000Z'));
});
test('busy-only feed hides block details, sets private/opaque, localizes summary, and omits tasks', () => {
  const b1 = { id: 'b1', label: 'Secret therapy', start: 540, end: 600, kind: 'deep', note: 'Private note', subject: 'Health' };
  const b2 = { id: 'b2', label: 'Salary review', start: 600, end: 660, kind: 'shallow', note: 'Confidential' };
  const d = { columns: [{ closedAt: null, blocks: [b1, b2] }], tasks: [{ id: 't1', text: 'Secret task', due: '2026-11-13' }] };
  const docs = [{ key: 'day:2026-11-13', value: d }, { key: 'inbox', value: { items: [{ id: 't2', text: 'Inbox task', due: '2026-11-13' }] } }];
  const options = { busy: true, uidSecret: 'fixture-feed-one' };
  const en = plannerIcs(docs, 'Europe/Istanbul', true, now, options);
  assert.equal((en.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.ok(!en.includes('VTODO'));
  for (const leaked of ['Secret therapy', 'Salary review', 'Private note', 'Confidential', 'Health', 'deep', 'shallow', 'Secret task', 'Inbox task', 'DESCRIPTION:', 'CATEGORIES:']) {
    assert.ok(!en.includes(leaked), `should not leak ${leaked}`);
  }
  assert.ok(en.includes('SUMMARY:Busy'));
  assert.ok(en.includes('CLASS:PRIVATE'));
  assert.ok(en.includes('TRANSP:OPAQUE'));
  const uids = (ics) => [...ics.matchAll(/^UID:(.+)$/gm)].map(([, uid]) => uid);
  const detailedUids = uids(plannerIcs(docs, 'Europe/Istanbul', false, now));
  assert.deepEqual(detailedUids, ['day:2026-11-13-b1@shutdown-complete', 'day:2026-11-13-b2@shutdown-complete']);
  const expected = detailedUids.map((uid) => createHmac('sha256', options.uidSecret).update(uid).digest('base64url') + '@shutdown-complete');
  assert.deepEqual(uids(en), expected);
  assert.ok(!en.includes('day:2026-11-13'));
  assert.deepEqual(uids(plannerIcs(docs, 'Europe/Istanbul', true, now, options)), expected);
  b1.label = 'Edited title';
  assert.deepEqual(uids(plannerIcs(docs, 'Europe/Istanbul', true, now, options)), expected);
  const otherUids = uids(plannerIcs(docs, 'Europe/Istanbul', true, now, { ...options, uidSecret: 'fixture-feed-two' }));
  assert.equal(otherUids.length, expected.length);
  assert.ok(otherUids.every((uid) => !expected.includes(uid)));
  assert.ok(en.includes('DTSTART:20261113T060000Z'));
  assert.ok(en.includes('DTEND:20261113T070000Z'));
  const tr = plannerIcs(docs, 'Europe/Istanbul', true, now, { ...options, lang: 'tr' });
  assert.ok(tr.includes('SUMMARY:Meşgul'));
  assert.ok(!tr.includes('SUMMARY:Busy'));
});

test('detailed publication hides private and confidential tasks and their linked block details', () => {
  const due = '2026-11-13';
  const fixtures = ['PUBLIC', 'PRIVATE', 'CONFIDENTIAL', undefined].map((privacy, i) => ({
    id: `task-${i}`, text: `Dated title ${i}`, notes: `Task note ${i}`, location: `Task location ${i}`,
    url: `https://example.test/task-${i}`, due, privacy,
  }));
  const [publicTask, privateTask, confidentialTask, unclassifiedTask] = fixtures;
  const linkedBlock = (task, id) => ({
    ...block, id: `block-${id}`, label: `Block title ${id}`, note: `Block note ${id}`, task: { id: task.id },
  });
  const repeat = { id: 'repeat-copy', text: 'Repeat title', due, plannedRepeat: { id: privateTask.id } };
  const d = day([...fixtures.map(linkedBlock), linkedBlock(repeat, 'repeat')]);
  d.tasks = [confidentialTask, unclassifiedTask, repeat];
  const docs = [{ key: `day:${due}`, value: d }, { key: 'inbox', value: { items: [publicTask, privateTask] } }];
  const events = (ics) => ics.split('BEGIN:VEVENT\r\n').slice(1);
  const detailed = events(plannerIcs(docs, 'UTC', true, now));
  assert.equal(detailed.length, 7);
  for (const [i, task] of fixtures.entries()) {
    const blockEvent = detailed.find((e) => e.startsWith(`UID:day:${due}-block-${i}@`));
    const datedEvent = detailed.find((e) => e.startsWith(`UID:task-${task.id}@`));
    assert.ok(blockEvent);
    if (i === 1 || i === 2) {
      assert.ok(blockEvent.includes('SUMMARY:Busy\r\n'));
      assert.ok(blockEvent.includes('DTSTART:20261113T090000Z'));
      assert.doesNotMatch(blockEvent, /DESCRIPTION:|CATEGORIES:|Block title/);
      assert.equal(datedEvent, undefined);
    } else {
      assert.ok(blockEvent.includes(`SUMMARY:Block title ${i}\r\n`));
      assert.ok(blockEvent.includes(`DESCRIPTION:Block note ${i}\r\n`));
      assert.ok(datedEvent?.includes(`SUMMARY:${task.text}\r\n`));
    }
    assert.ok(detailed.every((e) => !e.includes(task.notes) && !e.includes(task.location) && !e.includes(task.url)));
  }
  assert.ok(detailed.find((e) => e.startsWith(`UID:day:${due}-block-repeat@`))?.includes('SUMMARY:Busy\r\n'));
  assert.ok(detailed.every((e) => !e.includes('Repeat title')));
  const blocksOnly = events(plannerIcs(docs, 'UTC', false, now));
  assert.equal(blocksOnly.length, 5);
  assert.equal(blocksOnly.filter((e) => e.includes('SUMMARY:Busy\r\n')).length, 3);
});

test('bills and assessments require independent feed opt-ins and never appear in busy-only feeds', async () => {
  const { plannerIcs } = await import('../src/publication.mjs');
  const now = new Date('2026-12-18T10:00:00Z');
  const data = (features) => [
    { key: 'settings', value: { features } },
    { key: 'bills', value: { currency: 'EUR', items: [
      { id: 'rent', name: 'Rent', amount: 650, cycle: 'monthly', anchor: '2026-12-20', kind: 'bill', paid: [] },
      { id: 'phone', name: 'Phone', amount: 20, cycle: 'monthly', anchor: '2026-12-22', kind: 'bill', paid: ['2026-12-22'] },
    ] } },
    { key: 'courses', value: { courses: [{ id: 'c', name: 'Calculus', parts: [
      { id: 'final', name: 'Final', weight: 60, date: '2026-12-28' }, { id: 'quiz', name: 'Quiz', weight: 40, date: '2026-12-21', score: 80 },
    ] }] } },
  ];
  const docs = data({ bills: true, grades: true });
  assert.doesNotMatch(plannerIcs(docs, 'UTC', false, now), /Rent|Calculus/);
  const billsOnly = plannerIcs(docs, 'UTC', false, now, { bills: true });
  assert.match(billsOnly, /Rent/);
  assert.doesNotMatch(billsOnly, /Calculus/);
  const assessmentsOnly = plannerIcs(docs, 'UTC', false, now, { assessments: true });
  assert.match(assessmentsOnly, /Calculus/);
  assert.doesNotMatch(assessmentsOnly, /Rent/);
  const on = plannerIcs(docs, 'Europe/Istanbul', false, now, { bills: true, assessments: true });
  assert.match(on, /UID:bill-rent-2026-12-20@shutdown-complete/);
  assert.match(on, /SUMMARY:Calculus · Final/);
  assert.doesNotMatch(on, /Phone/, 'a paid bill stays out');
  assert.doesNotMatch(on, /Quiz/, 'a scored assessment stays out');
  const off = plannerIcs(data({}), 'Europe/Istanbul', false, now, { lang: 'en' });
  assert.doesNotMatch(off, /Rent|Calculus/);
  const busy = plannerIcs(data({ bills: true, grades: true }), 'Europe/Istanbul', false, now, { busy: true, bills: true, assessments: true, uidSecret: 'x' });
  assert.doesNotMatch(busy, /Rent|Calculus/);
});

test('only what is still to do is published, a repeating task on a day once', () => {
  const due = '2026-11-13', repeat = { every: 1, unit: 'week' };
  const docs = [
    { key: 'day:2026-11-13', value: { ...day([]), tasks: [{ id: 'copy', text: 'Water', due, plannedRepeat: { id: 'water', due, doneCount: 0 } }, { id: 'ticked', text: 'Ticked', due, done: true }] } },
    { key: 'inbox', value: { items: [{ id: 'water', text: 'Water', due, repeat }, { id: 'open', text: 'Open', due }, { id: 'done', text: 'Done', due, done: true }, { id: 'off', text: 'Called off', due, cancelled: true }, { id: 'maybe', text: 'Maybe', due, someday: true }] } },
  ];
  const s = plannerIcs(docs, 'Europe/Istanbul', true, now);
  assert.deepEqual([...s.matchAll(/SUMMARY:(.*)\r/g)].map((m) => m[1]), ['Water', 'Open']);
});
