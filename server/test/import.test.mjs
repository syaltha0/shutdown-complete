import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {csv,parseImport,mergeImport,fileIdentity} from '../../client/src/lib/import/tasks.ts';
import { tasksCsv } from '../../client/src/lib/export.ts';
const fixture=n=>readFileSync(`tools/fixtures/import/${n}.csv`,'utf8');
test('Todoist BOM, quotes, multiline, dates, priorities, steps, notes and recurrence',()=>{
 const p=parseImport(fixture('todoist'),'todoist','Project.csv');assert.equal(p.tasks.length,2);const t=p.tasks[0];assert.equal(t.text,'Read, then "write"');assert.equal(t.due,'2026-12-01');assert.equal(t.dueTime,'14:30');assert.equal(t.priority,1);assert.equal(t.steps[0].priority,5);assert.match(t.notes,/First line\nSecond line\nKeep sources/);assert.deepEqual(t.tags,['Research']);assert.equal(p.tasks[1].priority,undefined);assert.deepEqual(p.tasks[1].repeat,{every:1,unit:'week',days:[4]});assert.equal(p.skipped[0].reason,'completed');assert.equal(parseImport(fixture('todoist'),'todoist','Project',true).tasks.length,3);
});
test('TickTick meta rows, priority, completion and list',()=>{const p=parseImport(fixture('ticktick'),'ticktick','Backup');assert.equal(p.tasks.length,1);assert.equal(p.tasks[0].listName,'Reading');assert.equal(p.tasks[0].priority,1);assert.equal(p.tasks[0].dueTime,'14:30');assert.deepEqual(p.tasks[0].repeat,{every:1,unit:'week'});assert.equal(parseImport(fixture('ticktick'),'ticktick','Backup',true).tasks[1].done,true);});
test('semicolon and malformed CSV',()=>{assert.equal(csv('\uFEFFa;b\r\n"a;b";"c""d"')[1][1],'c"d');assert.throws(()=>csv('"unclosed'));assert.throws(()=>parseImport('random','todoist','x'));assert.equal(parseImport(fixture('todoist-semicolon'),'todoist','x').tasks[1].notes,'A; B');});
test('same file twice is idempotent; reuse list and preserve existing tasks',async()=>{const p=parseImport(fixture('todoist'),'todoist','Project');const id=await fileIdentity(fixture('todoist'),'todoist');const doc={items:[{id:'existing',text:'Keep',done:false}],lists:[{id:'list',name:'Project'}]};const once=mergeImport(doc,p,id),twice=mergeImport(once,p,id);assert.deepEqual(twice,once);assert.equal(once.lists.length,1);assert.equal(once.items[1].list,'list');assert.ok(once.items[1].steps[0].id);assert.equal(await fileIdentity(fixture('todoist').replace(/\r\n/g,'\n'),'todoist'),id);});

test('completion option preserves identity and invalid dates remain in notes',async()=>{const text='TYPE,CONTENT,DATE,COMPLETED\ntask,Done,,1\ntask,Open,2026-99-32,0';const id=await fileIdentity(text,'todoist');const first=mergeImport({items:[]},parseImport(text,'todoist','x'),id);const second=mergeImport(first,parseImport(text,'todoist','x',true),id);assert.equal(second.items.length,2);assert.equal(first.items[0].due,undefined);assert.match(first.items[0].notes,/2026-99-32/);});

test('skipped parents never attach children to the previous task',()=>{const p=parseImport('TYPE,CONTENT,INDENT,COMPLETED\ntask,First,1,0\ntask,Completed,1,1\ntask,Child,2,0','todoist','x');assert.equal(p.tasks.length,2);assert.equal(p.tasks[0].steps,undefined);});
test('a task without a priority there has none here', () => {
  const ticktick = parseImport('"List Name","Title","Priority","Status"\n"A","none","0","0"\n"A","low","1","0"\n"A","high","5","0"\n', 'ticktick', 'x');
  assert.deepEqual(ticktick.tasks.map((t) => t.priority), [undefined, 9, 1]);
  const todoist = parseImport('TYPE,CONTENT,PRIORITY\ntask,none,4\ntask,blank,\ntask,low,3\ntask,high,1\n', 'todoist', 'x');
  assert.deepEqual(todoist.tasks.map((t) => t.priority), [undefined, undefined, 9, 1]);
});

const tick = (rows) => parseImport('"List Name","Title","Start Date","Due Date","Reminder","Repeat","Priority","Status","Timezone","Is All Day"\n' + rows.map((r) => ['L', 'x', r.start ?? '', r.due ?? '', r.reminder ?? '', r.repeat ?? '', '0', r.status ?? '0', r.zone ?? 'Europe/Istanbul', r.allDay ?? 'false'].map((v) => `"${v}"`).join(',')).join('\n'), 'ticktick', 'x', true).tasks;
test('TickTick times are read in the zone of the task', () => {
  const [timed, allDay, west, floating] = tick([
    { due: '2026-12-01T06:00:00+0000' }, { due: '2026-11-30T21:00:00+0000', allDay: 'true' },
    { due: '2026-12-01T02:30:00+0000', zone: 'America/New_York' }, { due: '2026-12-01T14:30' },
  ]);
  assert.deepEqual([timed.due, timed.dueTime], ['2026-12-01', '09:00']);
  assert.deepEqual([allDay.due, allDay.dueTime], ['2026-12-01', undefined], 'a whole day stays that day');
  assert.deepEqual([west.due, west.dueTime], ['2026-11-30', '21:30']);
  assert.deepEqual([floating.due, floating.dueTime], ['2026-12-01', '14:30']);
});
test('TickTick repeats, starts and reminders', () => {
  const due = '2026-12-01T06:00:00+0000';
  const rule = (repeat, extra) => { const [t] = tick([{ due, repeat, ...extra }]); return t.repeat ?? t.notes; };
  assert.deepEqual(rule('RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=MO;BYDAY=WE,MO'), { every: 2, unit: 'week', days: [0, 2] });
  assert.deepEqual(rule('FREQ=MONTHLY;BYMONTHDAY=31;COUNT=5'), { every: 1, unit: 'month', monthDay: 31, count: 5 });
  assert.deepEqual(rule('RRULE:FREQ=DAILY;INTERVAL=1;UNTIL=20270101'), { every: 1, unit: 'day', until: '2027-01-01' });
  for (const odd of ['RRULE:FREQ=MONTHLY;BYDAY=1MO', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'RRULE:FREQ=DAILY;TT_SKIP=WEEKEND', 'ERULE:NAME=CUSTOM', 'RRULE:FREQ=HOURLY']) assert.equal(rule(odd), odd, 'kept to read');
  assert.equal(rule('RRULE:FREQ=DAILY', { due: '' }), 'RRULE:FREQ=DAILY', 'nothing to count from');
  assert.equal(tick([{ due, repeat: 'FREQ=DAILY', status: '2' }])[0].repeat, undefined);
  const [t, same] = tick([{ start: '2026-11-28T21:00:00+0000', due, reminder: 'TRIGGER:-PT15M\nTRIGGER:PT0S' }, { start: due, due, reminder: 'TRIGGER:P0DT9H0M0S' }]);
  assert.deepEqual([t.start, t.remind, same.start, same.remind], ['2026-11-29', 15, undefined, undefined]);
  assert.equal(tick([{ due, reminder: 'TRIGGER:PT0S' }])[0].remind, 0);
  assert.equal(tick([{ due, reminder: 'TRIGGER:-P1DT2H0M0S' }])[0].remind, 1560);
});
test('Todoist dates as they were typed', () => {
  const read = (date) => { const [t] = parseImport(`TYPE,CONTENT,DATE\ntask,Task,"${date}"`, 'todoist', 'x', false, '2026-12-29').tasks; return [t.due, t.dueTime, t.repeat, t.notes]; };
  assert.deepEqual(read('every monday at 9am'), ['2027-01-04', '09:00', { every: 1, unit: 'week', days: [0] }, '']);
  assert.deepEqual(read('every! 3 days'), ['2026-12-29', undefined, { every: 3, unit: 'day', after: true }, '']);
  assert.deepEqual(read('5 Jan 14:00'), ['2027-01-05', '14:00', undefined, '']);
  assert.deepEqual(read('her hafta içi'), ['2026-12-29', undefined, { every: 1, unit: 'week', days: [0, 1, 2, 3, 4] }, '']);
  assert.deepEqual(read('every last friday of the month'), [undefined, undefined, undefined, 'every last friday of the month']);
});

test('a list downloaded here comes back with its repeats, starts and reminders', () => {
  const tasks = [
    { id: '1', text: 'Gym', done: false, due: '2026-12-29', dueTime: '18:30', remind: 90, start: '2026-12-28', repeat: { every: 2, unit: 'week', days: [1, 3], until: '2027-03-01' } },
    { id: '2', text: 'Rent', done: false, due: '2027-01-31', repeat: { every: 1, unit: 'month', monthDay: 31, count: 4 } },
    { id: '3', text: 'Call', done: false, due: '2026-12-30', dueTime: '09:00', remind: 0, priority: 1 },
    { id: '4', text: 'Someday', done: false },
    { id: '5', text: 'Prepare', done: false, start: '2027-03-01', repeat: { every: 2, unit: 'day' } },
    { id: '6', text: 'Trip', done: false, cancelled: true, due: '2027-01-01', dueTime: '09:00', remind: 15 },
  ];
  const back = parseImport(tasksCsv(tasks, 'Home'), 'ticktick', 'x').tasks;
  assert.equal(back.length, tasks.length);
  for (const [i, t] of tasks.entries()) for (const k of ['text', 'cancelled', 'due', 'dueTime', 'remind', 'start', 'repeat', 'priority']) assert.deepEqual(back[i][k], t[k], `${t.text} ${k}`);
});

test('TickTick tags from a phone have no leading spaces or empty entries', () => {
  const [t] = parseImport('Title,Status,Tags\nTrip,0,"family, travel, , plans"', 'ticktick', 'x').tasks;
  assert.deepEqual(t.tags, ['family', 'travel', 'plans']);
});

test('the first list of the other apps is the inbox here, unless a list has that name', () => {
  const file = '"List Name","Title","Status"\n"Inbox","a","0"\n"Gelen kutusu","b","0"\n"Work","c","0"\n';
  const merged = mergeImport({ items: [] }, parseImport(file, 'ticktick', 'x'), 'id');
  assert.deepEqual(merged.items.map((t) => t.list), [undefined, undefined, 'id:list:0']);
  assert.deepEqual(merged.lists.map((l) => l.name), ['Work']);
  const own = mergeImport({ items: [], lists: [{ id: 'mine', name: 'Inbox' }] }, parseImport(file, 'ticktick', 'x'), 'id');
  assert.equal(own.items[0].list, 'mine');
});
test('steps written under the notes come back as steps', () => {
  const read = (content) => parseImport(`"Title","Content","Status"\n"x","${content}","0"\n`, 'ticktick', 'x').tasks[0];
  const t = read("Two shops\n- [x] Milk\n- [ ] Bread");
  assert.equal(t.notes, 'Two shops');
  assert.deepEqual(t.steps.map((s) => [s.text, s.done]), [['Milk', true], ['Bread', false]]);
  assert.deepEqual(read("'- [ ] Only").steps.map((s) => s.text), ['Only']);
  const list = read('- [x] Milk\nthen home');
  assert.equal(list.steps, undefined);
  assert.equal(list.notes, '- [x] Milk\nthen home', 'a list inside the notes stays there');
  const merged = mergeImport({ items: [] }, { tasks: [t], skipped: [] }, 'id');
  assert.equal(new Set([merged.items[0].id, ...merged.items[0].steps.map((s) => s.id)]).size, 3);
});
