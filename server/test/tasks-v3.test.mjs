import test from 'node:test';
import assert from 'node:assert/strict';
import {taskIcs,stepIcs,parseTodo,upsert} from '../src/vtodo.mjs';
import {rollOn} from '../src/recur.mjs';
test('waiting fields round trip without changing due or status',()=>{const t={id:'waiting',text:'Wait',done:false,due:'2026-12-01',waiting:true,waitingNote:'Ali; reply\nsoon',review:'2026-11-18'};const ics=taskIcs(t),p=parseTodo(ics);for(const k of ['due','waiting','waitingNote','review'])assert.equal(p[k],t[k]);assert.ok(!ics.includes('STATUS:IN-PROCESS'));});
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source='const uid = () => "test-step"; const React = { createElement() {} }; const createRoot = null, OverlayDialog = null, useState = null;\n'+readFileSync(new URL('../../client/src/lib/taskDeferral.tsx',import.meta.url),'utf8').replace(/^import .*$/gm,'');
const code=ts.transpileModule(source,{fileName:'taskDeferral.tsx',compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
const {deferred,postponed,decideMoves}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('deferral counts three moves and preserves task and block identity',async()=>{let t={id:'stable',text:'Task',done:false};for(let i=1;i<=3;i++){const r=await decideMoves([t],{});t=r.moving[0];assert.equal(t.deferCount,i);assert.equal(t.id,'stable');}const due={...t,due:'2026-11-02'};assert.equal(postponed(due,{due:'2026-11-03'}),true);assert.equal(postponed(due,{due:'2026-11-01'}),false);assert.equal(postponed(due,null),false);assert.equal(postponed(due,{due:'2026-11-03',lastDone:'2026-11-02'}),false,'done, not put off');assert.equal(deferred(t).deferCount,4);});
test('deferral count survives CalDAV',()=>assert.equal(parseTodo(taskIcs({id:'d',text:'Task',done:false,deferCount:3})).deferCount,3));
test('waiting edits preserve foreign calendar properties',()=>{const original={id:'foreign',text:'Task',done:false};const raw=taskIcs(original).replace('END:VTODO','X-OTHER-APP:opaque\r\nEND:VTODO');const changed=taskIcs({...original,davRaw:raw,davBase:original,waiting:true,waitingNote:'Reply',review:'2026-11-18'});assert.ok(changed.includes('X-OTHER-APP:opaque'));assert.equal(parseTodo(changed).waiting,true);});
test('a pinned task round-trips as X-PINNED', async () => {
  const ics = taskIcs({ id: 'p', text: 'Pinned', done: false, pinned: true });
  assert.ok(ics.includes('X-PINNED:TRUE'));
  assert.equal(parseTodo(ics).pinned, true);
  assert.equal(parseTodo(taskIcs({ id: 'q', text: 'Plain', done: false })).pinned, undefined);
  assert.equal(parseTodo(ics.replace('X-PINNED:TRUE', 'X-PINNED:FALSE')).pinned, false);
});

test('Someday round-trips through CalDAV and preserves the original due date', () => {
  const due = '2026-12-10';
  const task = { id: 'someday', text: 'Later', done: false, due };
  const raw = taskIcs(task).replace('END:VTODO', 'X-OTHER-APP:opaque\r\nEND:VTODO');
  const importTask = (ics, items = []) => upsert({ items }, 'inbox', 'someday.ics', ics, due).doc.items[0];

  assert.equal(parseTodo(raw).someday, undefined);
  assert.match(taskIcs({ ...task, someday: true }), /\r\nX-SC-SOMEDAY:TRUE\r\n/);
  const shelved = taskIcs({ ...importTask(raw), someday: true });
  assert.match(shelved, /\r\nX-OTHER-APP:opaque\r\n/);
  assert.equal(parseTodo(shelved).someday, true);
  const imported = importTask(shelved);
  assert.equal(imported.someday, true);
  assert.equal(imported.due, due);

  const restored = taskIcs({ ...imported, someday: undefined });
  assert.match(restored, /\r\nX-SC-SOMEDAY:FALSE\r\n/);
  assert.equal(importTask(restored, [imported]).someday, undefined);
});

test('cancelled tasks round-trip and reopen with their original progress', () => {
  const due = '2026-12-10';
  for (const percent of [undefined, 35]) {
    const task = { id: 'cancel', text: 'Repeat', done: false, due, percent, repeat: { every: 1, unit: 'day' } };
    const ics = taskIcs(task).replace('END:VTODO', 'X-OTHER-APP:opaque\r\nEND:VTODO');
    const importTask = (raw, items = []) => upsert({ items }, 'inbox', 'cancel.ics', raw, due).doc.items[0];
    const cancelled = { ...importTask(ics), cancelled: true };
    const cancelledIcs = taskIcs(cancelled);
    assert.match(cancelledIcs, /\r\nSTATUS:CANCELLED\r\n/);
    assert.equal(parseTodo(taskIcs({ ...task, cancelled: true })).cancelled, true);
    assert.equal(parseTodo(taskIcs({ ...task, cancelled: true, done: true })).status, 'COMPLETED');

    const imported = importTask(cancelledIcs.replace('END:VTODO', 'COMPLETED:20261210T120000Z\r\nEND:VTODO'));
    assert.equal(imported.cancelled, true);
    assert.equal(imported.done, false);
    assert.equal(imported.doneAt, undefined);
    assert.equal(imported.due, due);
    assert.equal(imported.doneCount, undefined);
    assert.deepEqual(rollOn(imported, due), {});

    const restored = taskIcs({ ...imported, cancelled: undefined });
    assert.match(restored, /X-OTHER-APP:opaque/);
    assert.doesNotMatch(restored, /\r\nCOMPLETED:/);
    assert.equal(parseTodo(restored).status, percent ? 'IN-PROCESS' : 'NEEDS-ACTION');
    assert.equal(parseTodo(restored).percent, percent);
    assert.equal(importTask(restored, [imported]).cancelled, undefined);
  }
});

test('CLASS, LOCATION and URL round-trip with escaping and reject unsafe URLs', () => {
  const loc = 'Room 4, Floor 2; East\nWing';
  const url = 'https://example.com/tasks?a=1&b=2';
  const task = { id: 'f1', text: 'Fields', done: false, privacy: 'PRIVATE', location: loc, url };
  const ics = taskIcs(task);
  assert.match(ics, /\r\nCLASS:PRIVATE\r\n/);
  assert.match(ics, /\r\nLOCATION:Room 4\\, Floor 2\\; East\\nWing\r\n/);
  assert.match(ics, /\r\nURL:https:\/\/example\.com\/tasks\?a=1&b=2\r\n/);

  const parsed = parseTodo(ics);
  assert.equal(parsed.privacy, 'PRIVATE');
  assert.equal(parsed.location, loc);
  assert.equal(parsed.url, url);

  // CONFIDENTIAL and PUBLIC (default omitted)
  assert.equal(parseTodo(taskIcs({ id: 'f2', text: 'Conf', done: false, privacy: 'CONFIDENTIAL' })).privacy, 'CONFIDENTIAL');
  assert.equal(parseTodo(ics.replace('CLASS:PRIVATE', 'CLASS:PUBLIC')).privacy, undefined);

  // Reject javascript: and data: URLs on read and write
  assert.equal(parseTodo(ics.replace(url, 'javascript:alert(1)')).url, undefined);
  assert.equal(parseTodo(ics.replace(url, 'data:text/html,<h1>x</h1>')).url, undefined);
  assert.doesNotMatch(taskIcs({ id: 'f3', text: 'Bad', done: false, url: 'javascript:alert(1)' }), /\r\nURL:/);

  // Upsert + preserved: editing another field keeps CLASS/LOCATION/URL intact
  const imported = upsert({ items: [] }, 'inbox', 'f1.ics', ics, '2026-12-10').doc.items[0];
  assert.equal(imported.privacy, 'PRIVATE');
  assert.equal(imported.location, loc);
  assert.equal(imported.url, url);
  const titleEdited = taskIcs({ ...imported, text: 'Fields renamed' });
  assert.equal(parseTodo(titleEdited).privacy, 'PRIVATE');
  assert.equal(parseTodo(titleEdited).location, loc);
  assert.equal(parseTodo(titleEdited).url, url);
});

test('RELATED-TO;RELTYPE=DEPENDS-ON round-trips without breaking RELTYPE=PARENT', () => {
  const task = { id: 'dep1', text: 'Deploy', done: false, after: ['build-1', 'test-2'] };
  const ics = taskIcs(task);
  assert.match(ics, /\r\nRELATED-TO;RELTYPE=DEPENDS-ON:build-1\r\n/);
  assert.match(ics, /\r\nRELATED-TO;RELTYPE=DEPENDS-ON:test-2\r\n/);

  const parsed = parseTodo(ics);
  assert.deepEqual(parsed.after, ['build-1', 'test-2']);
  assert.equal(parsed.parent, undefined);

  // Upsert and preserved round-trip
  const rawWithOpaque = ics.replace('END:VTODO', 'RELATED-TO;RELTYPE=SIBLING:sib-1\r\nEND:VTODO');
  const imported = upsert({ items: [] }, 'inbox', 'dep1.ics', rawWithOpaque, '2026-12-10').doc.items[0];
  assert.deepEqual(imported.after, ['build-1', 'test-2']);

  const updated = taskIcs({ ...imported, after: ['test-2'] });
  assert.doesNotMatch(updated, /DEPENDS-ON:build-1/);
  assert.match(updated, /RELATED-TO;RELTYPE=DEPENDS-ON:test-2/);
  assert.match(updated, /RELATED-TO;RELTYPE=SIBLING:sib-1/);

  // Existing RELTYPE=PARENT for subtasks remains intact
  const subIcs = stepIcs({ id: 'sub1', text: 'Step', done: false }, { id: 'parent1', created: '2026-12-10T00:00:00Z' });
  const subParsed = parseTodo(subIcs);
  assert.equal(subParsed.parent, 'parent1');
  assert.equal(subParsed.after, undefined);
});

test('X-APPLE-SORT-ORDER round-trips, preserves foreign properties, and local order wins on write', () => {
  const task = { id: 'ord1', text: 'Ordered', done: false, sortOrder: 1500 };
  const ics = taskIcs(task);
  assert.match(ics, /\r\nX-APPLE-SORT-ORDER:1500\r\n/);
  assert.equal(parseTodo(ics).sortOrder, 1500);

  // Zero is a valid integer sortOrder; non-integers are ignored
  const zeroIcs = taskIcs({ id: 'ord0', text: 'Zero', done: false, sortOrder: 0 });
  assert.match(zeroIcs, /\r\nX-APPLE-SORT-ORDER:0\r\n/);
  assert.equal(parseTodo(zeroIcs).sortOrder, 0);
  assert.equal(parseTodo(ics.replace('X-APPLE-SORT-ORDER:1500', 'X-APPLE-SORT-ORDER:abc')).sortOrder, undefined);
  assert.equal(parseTodo(taskIcs({ id: 'plain', text: 'Plain', done: false })).sortOrder, undefined);

  // Upsert inbound X-APPLE-SORT-ORDER, then local reorder overwrites it while preserving opaque properties
  const raw = ics.replace('END:VTODO', 'X-OTHER-APP:opaque\r\nEND:VTODO');
  const imported = upsert({ items: [] }, 'inbox', 'ord1.ics', raw, '2026-12-10').doc.items[0];
  assert.equal(imported.sortOrder, 1500);

  const localMoved = taskIcs({ ...imported, sortOrder: 500 });
  assert.match(localMoved, /\r\nX-APPLE-SORT-ORDER:500\r\n/);
  assert.doesNotMatch(localMoved, /X-APPLE-SORT-ORDER:1500/);
  assert.match(localMoved, /\r\nX-OTHER-APP:opaque\r\n/);
  assert.equal(parseTodo(localMoved).sortOrder, 500);
});

test('title-only CalDAV edit omitting X-APPLE-SORT-ORDER keeps existing sortOrder', () => {
  const initial = { items: [{ id: 'ord2', text: 'Original', done: false, sortOrder: 1500 }] };
  const titleOnlyIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VTODO',
    'UID:ord2',
    'SUMMARY:Renamed',
    'STATUS:NEEDS-ACTION',
    'END:VTODO',
    'END:VCALENDAR',
    '',
  ].join('\r\n');

  const updated = upsert(initial, 'inbox', 'ord2.ics', titleOnlyIcs, '2026-12-10').doc.items[0];
  assert.equal(updated.text, 'Renamed');
  assert.equal(updated.sortOrder, 1500);
  assert.match(taskIcs(updated), /\r\nX-APPLE-SORT-ORDER:1500\r\n/);

  // Explicit X-APPLE-SORT-ORDER still updates the rank (including 0)
  const explicitZero = titleOnlyIcs.replace('END:VTODO', 'X-APPLE-SORT-ORDER:0\r\nEND:VTODO');
  const zeroed = upsert({ items: [updated] }, 'inbox', 'ord2.ics', explicitZero, '2026-12-10').doc.items[0];
  assert.equal(zeroed.sortOrder, 0);
});

test('CalDAV planner fields survive omission, support explicit clears and accept replacements', () => {
  const fields = {
    after: ['build', 'test'], someday: true, cancelled: true, pinned: true, sortOrder: 1500,
    waiting: true, waitingNote: 'Reply', review: '2026-12-11', deferCount: 3,
    estimate: 40, spent: 20, doneCount: 2, lastDone: '2026-12-09',
  };
  const original = { id: 'matrix', text: 'Original', done: false, ...fields };
  const ics = taskIcs({ id: original.id, text: 'Renamed', done: false }).replace('STATUS:NEEDS-ACTION\r\n', '');
  const apply = (old, body) => upsert({ items: [old] }, 'inbox', 'matrix.ics', body, '2026-12-10').doc.items[0];
  const pick = t => Object.fromEntries(Object.keys(fields).map(k => [k, t[k]]));

  const unchanged = apply(original, ics);
  assert.equal(unchanged.text, 'Renamed');
  assert.equal(unchanged.done, false);
  assert.deepEqual(pick(unchanged), fields);
  assert.deepEqual(pick(parseTodo(taskIcs(unchanged))), fields);

  const clear = [
    'STATUS:NEEDS-ACTION', 'RELATED-TO;RELTYPE=DEPENDS-ON:', 'X-SC-SOMEDAY:FALSE', 'X-PINNED:FALSE',
    'X-APPLE-SORT-ORDER:', 'X-SC-WAITING:0', 'X-SC-WAITING-NOTE:', 'X-SC-REVIEW:', 'X-SC-DEFER-COUNT:0',
    'X-SC-ESTIMATE:0', 'X-SC-SPENT:0', 'X-SC-DONE-COUNT:0', 'X-SC-LAST-DONE:',
  ];
  const cleared = apply(unchanged, ics.replace('END:VTODO', [...clear, 'END:VTODO'].join('\r\n')));
  assert.deepEqual(pick(cleared), Object.fromEntries(Object.keys(fields).map(k => [k, undefined])));

  const replacement = { ...fields, after: ['new-parent'], sortOrder: 0, deferCount: 1, waitingNote: 'New note' };
  const updated = apply(cleared, taskIcs({ ...original, ...replacement, text: 'Replacement' }));
  assert.deepEqual(pick(updated), replacement);
  assert.equal(updated.text, 'Replacement');
});

test('missing STATUS preserves a completed task and explicit STATUS can reopen it', () => {
  const original = { id: 'completed', text: 'Done', done: true, doneAt: '2026-12-08' };
  const renamed = taskIcs({ ...original, text: 'Renamed', done: false });
  const apply = ics => upsert({ items: [original] }, 'inbox', 'completed.ics', ics, '2026-12-10').doc.items[0];
  const preserved = apply(renamed.replace('STATUS:NEEDS-ACTION\r\n', ''));
  assert.equal(preserved.doneAt, original.doneAt);
  assert.equal(parseTodo(taskIcs(preserved)).done, true);
  assert.equal(apply(renamed).done, false);
});

test('a supplied recurrence preserves the omitted planner repeat timing flag', () => {
  const original = { id: 'repeat', text: 'Repeat', done: false, repeat: { every: 1, unit: 'day', after: true } };
  const ics = taskIcs(original);
  const apply = raw => upsert({ items: [original] }, 'inbox', 'repeat.ics', raw, '2026-12-10').doc.items[0];
  const kept = apply(ics.replace('X-SC-AFTER:1\r\n', ''));
  assert.deepEqual(kept.repeat, original.repeat);
  assert.match(taskIcs(kept), /X-SC-AFTER:1/);
  assert.equal(apply(ics.replace('X-SC-AFTER:1', 'X-SC-AFTER:0')).repeat.after, undefined);
});

test('VTODO UTC, TZID, floating and DATE times are independent of server process TZ', async () => {
  const { execFileSync } = await import('node:child_process');
  const script = `
    import { parseTodo, taskIcs } from './server/src/vtodo.mjs';
    const utcIcs = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO',
      'UID:utc-midnight', 'SUMMARY:Midnight',
      'DUE:20261212T003000Z',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER;RELATED=END:-PT15M', 'DESCRIPTION:Midnight', 'END:VALARM',
      'END:VTODO', 'END:VCALENDAR',
    ].join('\\r\\n');
    const tzidIcs = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO',
      'UID:tzid-task', 'SUMMARY:Zoned',
      'DUE;TZID=America/New_York:20261211T193000',
      'END:VTODO', 'END:VCALENDAR',
    ].join('\\r\\n');
    const dateIcs = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO',
      'UID:date-only', 'SUMMARY:DateOnly',
      'DUE;VALUE=DATE:20261212',
      'END:VTODO', 'END:VCALENDAR',
    ].join('\\r\\n');
    const floatIcs = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO',
      'UID:floating', 'SUMMARY:Float',
      'DUE:20261212T081500',
      'END:VTODO', 'END:VCALENDAR',
    ].join('\\r\\n');

    const acctTz = 'America/Los_Angeles';
    const u = parseTodo(utcIcs, acctTz);
    const rt = parseTodo(taskIcs({ id: u.uid, text: u.text, done: false, due: u.due, dueTime: u.dueTime, remind: u.remind }, acctTz), acctTz);
    console.log(JSON.stringify({
      utcInUtc: parseTodo(utcIcs, 'UTC'),
      utcInLa: u,
      roundTripLa: rt,
      tzidInLa: parseTodo(tzidIcs, acctTz),
      dateInLa: parseTodo(dateIcs, acctTz),
      floatInLa: parseTodo(floatIcs, acctTz),
    }));
  `;
  const runInTz = (tz) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: tz },
    encoding: 'utf8',
  }));
  const asUtc = runInTz('UTC');
  const asTokyo = runInTz('Asia/Tokyo');
  assert.deepEqual(asUtc, asTokyo);
  assert.equal(asUtc.utcInUtc.due, '2026-12-12');
  assert.equal(asUtc.utcInUtc.dueTime, '00:30');
  assert.equal(asUtc.utcInLa.due, '2026-12-11');
  assert.equal(asUtc.utcInLa.dueTime, '16:30');
  assert.equal(asUtc.utcInLa.remind, 15);
  assert.equal(asUtc.roundTripLa.due, '2026-12-11');
  assert.equal(asUtc.roundTripLa.dueTime, '16:30');
  assert.equal(asUtc.roundTripLa.remind, 15);
  assert.equal(asUtc.tzidInLa.due, '2026-12-11');
  assert.equal(asUtc.tzidInLa.dueTime, '16:30');
  assert.equal(asUtc.dateInLa.due, '2026-12-12');
  assert.equal(asUtc.dateInLa.dueTime, undefined);
  assert.equal(asUtc.floatInLa.due, '2026-12-12');
  assert.equal(asUtc.floatInLa.dueTime, '08:15');
});


