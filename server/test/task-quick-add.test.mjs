import test from 'node:test';
import assert from 'node:assert/strict';
import { captureTask, listCompletions, parseTaskDraft, unknownTaskLists } from '../../client/src/lib/taskQuickAdd.ts';

test('timed capture defaults apply only with a due time and preserve explicit reminders', () => {
  const d = {items: [], lists: []};
  const s = {defaultTaskReminder: 10};
  const task = {id:'test', text:'Task', done:false, due:'2026-11-27'};
  assert.equal(captureTask(d, task, s).remind, undefined);
  assert.equal(captureTask(d, {...task, dueTime:'10:00'}, s).remind, 10);
  assert.equal(captureTask(d, {...task, dueTime:'10:00', remind:0}, s).remind, 0);
  assert.equal(captureTask(d, {...task, dueTime:'10:00'}, {}).remind, undefined);
});
import { taskIcs, parseTodo, upsert } from '../src/vtodo.mjs';

const lists = [{ id: 'work', name: 'İş' }, { id: 'en-work', name: 'Work' }];
test('quoted lists keep spaces and syntax inside the list name out of the title', () => {
  const names = [...lists, {id: 'team', name: 'İş ekibi'}, {id: 'special', name: 'Tomorrow @team !1 ~3h'}];
  const parse = text => parseTaskDraft(text, names, '2026-11-13');
  assert.deepEqual(parse('Not #"İş ekibi"'), { text: 'Not', list: 'team' });
  assert.deepEqual(parse('Not #“iş ekibi” !5'), { text: 'Not', list: 'team', priority: 5 });
  assert.deepEqual(parse('Write #"Tomorrow @team !1 ~3h"'), { text: 'Write', list: 'special' });
  assert.deepEqual(unknownTaskLists('Not #"Yeni liste" #"Yeni liste" #“İş ekibi”', names), ['Yeni liste']);
  assert.deepEqual(unknownTaskLists('Not #"Yeni', names), []);
  assert.deepEqual(parse('Not #"Yeni liste'), { text: 'Not #"Yeni liste' });
  assert.deepEqual(parse('Not #"Yeni liste"'), { text: 'Not' });
});
test('list lookup handles Turkish and English I and prefers an exact name', () => {
  const names = [...lists, {id: 'inbox', name: 'Inbox'}, {id: 'literal', name: 'work'}];
  assert.equal(parseTaskDraft('Read #inbox', names, '2026-11-13').list, 'inbox');
  assert.equal(parseTaskDraft('Read #work', names, '2026-11-13').list, 'literal');
  assert.deepEqual(unknownTaskLists('Read #inbox #iş', names), []);
});
test('suggestions complete only the last list token and can be read back', () => {
  const names = [...lists, { id: 'team', name: 'Work team' }, { id: 'quotes', name: 'Team "A"' }];
  for (const start of ['Read #w', 'Read #"Work ', 'Read #“Work ']) {
    const suggestion = listCompletions(start, names).find(l => l.id === 'team');
    assert.equal(suggestion.text, 'Read #"Work team" ');
    assert.equal(parseTaskDraft(suggestion.text, names, '2026-11-13').list, 'team');
  }
  const [quoted] = listCompletions('Write tomorrow @tag #T', names);
  assert.equal(quoted.text, 'Write tomorrow @tag #“Team "A"” ');
  assert.equal(parseTaskDraft(quoted.text, names, '2026-11-13').list, 'quotes');
  for (const text of ['FAQ#W', 'Read #Work already', 'Read #"Work team"', 'Read #Work ']) {
    assert.deepEqual(listCompletions(text, names), []);
  }
});
test('explicit estimates round trip as minutes without guessing ordinary quantities', () => {
  for (const [token, estimate] of [['~45m', 45], ['~25 dk', 25], ['~1h15m', 75], ['~1 sa 15 dk', 75], ['~2SA', 120], ['~24h', 1440]]) {
    const input = 'Read tomorrow at 1pm ' + token + ' #Work';
    const p = parseTaskDraft(input, lists, '2026-11-13');
    assert.deepEqual(p, {text: 'Read', due: '2026-11-14', dueTime: '13:00', estimate, list: 'en-work'});
    assert.equal(parseTodo(taskIcs({ id: 'est', done: false, ...p })).estimate, estimate);
    assert.deepEqual(parseTaskDraft(input, lists, '2026-11-13', false), {text: input});
  }
  for (const input of ['~45m', 'Run 30 minutes', 'Read ~30 pages', 'Read ~0m', 'Read ~1h70m', 'Read ~24h01m', 'Read ~2hours', 'Task~1h']) {
    assert.deepEqual(parseTaskDraft(input, lists, '2026-11-13'), {text: input});
  }
});
test('meridiem times are parsed only alongside a recognized date or recurrence', () => {
  const parse = text => parseTaskDraft(text, lists, '2026-11-13');
  assert.deepEqual(parse('Write tomorrow 10am'), { text: 'Write', due: '2026-11-14', dueTime: '10:00' });
  assert.equal(parse('Review today at 1:05 PM').dueTime, '13:05');
  assert.equal(parse('Call 2026-11-20 12am').dueTime, '00:00');
  assert.equal(parse('Lunch today 12 pm').dueTime, '12:00');
  assert.deepEqual(parse('Check 10am newsletter'), { text: 'Check 10am newsletter' });
  assert.deepEqual(parse('Call tomorrow 13pm'), { text: 'Call tomorrow 13pm' });
  assert.deepEqual(parse('Call today 0 AM'), { text: 'Call today 0 AM' });
  assert.deepEqual(parse('Office hours every Friday at 2pm'), {
    text: 'Office hours', due: '2026-11-13', dueTime: '14:00', repeat: { every: 1, unit: 'week', days: [4] },
  });
  assert.equal(parse('Su iç her gün saat 08:15').dueTime, '08:15');
  assert.equal(parse('Read every day 3 pages').text, 'Read 3 pages');
  assert.equal(parse('Run every day 07:00').dueTime, '07:00');
  assert.equal(parse('Kontrol 3 günde bir saat 18:15').dueTime, '18:15');
  assert.deepEqual(parse('Write every 2 weeks at 8 AM'), {
    text: 'Write', due: '2026-11-13', dueTime: '08:00', repeat: { every: 2, unit: 'week' },
  });
});
test('disabled smart syntax preserves every token as literal text', () => {
  const text = 'Read tomorrow 10:00 #Work @review !1';
  assert.deepEqual(parseTaskDraft(text, lists, '2026-11-27', false), {text});
  assert.equal(parseTaskDraft(text, lists, '2026-11-27').dueTime, '10:00');
});
for (const input of ['Rapor yarın 9 #iş !1 @inceleme', 'Rapor tomorrow at 9 #İş !1 @inceleme']) {
  test(`quick add and VTODO round trip: ${input}`, () => {
    const parsed = parseTaskDraft(input, lists, '2026-11-13');
    assert.deepEqual(parsed, { text: 'Rapor', due: '2026-11-14', dueTime: '09:00', list: 'work', priority: 1, tags: ['inceleme'] });
    const task = { id: 'quick', done: false, ...parsed };
    const ics = taskIcs(task);
    const read = parseTodo(ics);
    for (const key of ['text', 'due', 'dueTime', 'priority']) assert.deepEqual(read[key], task[key]);
    assert.deepEqual(read.categories, task.tags);
    const back = upsert({ items: [] }, 'work', 'quick.ics', ics, '2026-11-13');
    assert.equal(back.doc.items[0].list, 'work');
    assert.deepEqual(back.doc.items[0].tags, ['inceleme']);
  });
}
for (const input of ['Oku her pazartesi', 'Oku every monday']) test(`weekly rule: ${input}`, () => {
  const parsed = parseTaskDraft(input, lists, '2026-11-13');
  assert.equal(parsed.due, '2026-11-16');
  assert.deepEqual(parseTodo(taskIcs({ id: 'weekly', ...parsed })).repeat, { every: 1, unit: 'week', days: [0] });
});
test('unsupported and invalid input stays literal; metadata alone keeps a title', () => {
  for (const input of ['Read 9 pages', 'Rapor 2026-02-30', 'Rapor yarın 25', 'yarın 9 !1']) {
    assert.deepEqual(parseTaskDraft(input, lists, '2026-11-13'), { text: input });
  }
  assert.equal(parseTaskDraft('Read tomorrow', lists, '2026-12-31').due, '2027-01-01');
});
test('a date beside a weekly rule moves to the rule\'s next weekday', () => {
  // 2026-11-14 is a Saturday; the next Friday is 2026-11-20
  const p = parseTaskDraft('Review tomorrow every friday', lists, '2026-11-13');
  assert.equal(p.due, '2026-11-20');
  assert.deepEqual(p.repeat, { every: 1, unit: 'week', days: [4] });
  assert.equal(parseTaskDraft('Oku her pazartesi 2026-11-16', lists, '2026-11-13').due, '2026-11-16');
});

test('unknown list is removed and a date with a bare hour is parsed', () => {
 assert.deepEqual(parseTaskDraft('QA görevi yarın 9 #?? !1 @inceleme', [], '2026-11-17'), {text:'QA görevi', due:'2026-11-18', dueTime:'09:00', priority:1, tags:['inceleme']});
});

test('unknown Turkish lists are previewed and resolve after creation', () => {
  const text = 'QA deneme yarın 9 #İş !1';
  assert.deepEqual(unknownTaskLists(text, []), ['İş']);
  const lists = [{id:'work', name:'İş'}];
  assert.deepEqual(unknownTaskLists(text, lists), []);
  assert.equal(parseTaskDraft(text, lists, '2026-11-20').list, 'work');
});

for (const [input, every, unit] of [
  ['Sula 4 günde bir', 4, 'day'], ['Sula her 4 günde', 4, 'day'], ['Water every 4 days', 4, 'day'],
  ['Rapor 2 haftada bir', 2, 'week'], ['Invoice every 3 months', 3, 'month'], ['Koş her 2 gün', 2, 'day'],
]) {
  test(`quick add reads an interval: ${input}`, () => {
    const parsed = parseTaskDraft(input, lists, '2026-12-10');
    assert.deepEqual(parsed.repeat, { every, unit });
    assert.equal(parsed.due, '2026-12-10');
    assert.ok(!/\d/.test(parsed.text), parsed.text);
    const read = parseTodo(taskIcs({ id: 'r', done: false, ...parsed }));
    assert.equal(read.repeat.every, every);
    assert.equal(read.repeat.unit, unit);
  });
}
test('an interval keeps an explicit date and leaves odd numbers as text', () => {
  assert.equal(parseTaskDraft('Sula 4 günde bir yarın', lists, '2026-12-10').due, '2026-12-11');
  assert.equal(parseTaskDraft('Read 0 days', lists, '2026-12-10').repeat, undefined);
  assert.equal(parseTaskDraft('Sula her 900 gün', lists, '2026-12-10').repeat, undefined);
});

test('a date named in words counts where the entry ends, and stays a word anywhere else', () => {
  const parse = (text, base = '2026-12-29') => parseTaskDraft(text, lists, base); // a Tuesday
  assert.deepEqual(parse('Rapor cuma 14.30 #iş ~45m'), { text: 'Rapor', list: 'work', estimate: 45, due: '2027-01-01', dueTime: '14:30' });
  assert.deepEqual(parse('Report by FRIDAY 5pm'), { text: 'Report', due: '2027-01-01', dueTime: '17:00' });
  assert.deepEqual(parse('Toplantı salı'), { text: 'Toplantı', due: '2027-01-05' }); // today is one: the next
  assert.deepEqual(parse('Toplantı bu salı'), { text: 'Toplantı', due: '2026-12-29' });
  assert.deepEqual(parse('Toplantı haftaya cuma'), { text: 'Toplantı', due: '2027-01-08' });
  assert.deepEqual(parse('Ödev cumaya kadar'), { text: 'Ödev', due: '2027-01-01' });
  assert.deepEqual(parse("Ödev 5 Ocak'a kadar"), { text: 'Ödev', due: '2027-01-05' });
  assert.deepEqual(parse('Ödev 5 ocağa kadar'), { text: 'Ödev', due: '2027-01-05' });
  assert.deepEqual(parse('Rent Jan 5, 2028 at 9'), { text: 'Rent', due: '2028-01-05', dueTime: '09:00' });
  assert.deepEqual(parse('Yaş günü 29 Şubat'), { text: 'Yaş günü', due: '2028-02-29' });
  assert.deepEqual(parse('Kira 1 ay sonra', '2027-01-31'), { text: 'Kira', due: '2027-02-28' });
  assert.deepEqual(parse('Call in 3 days'), { text: 'Call', due: '2027-01-01' });
  assert.deepEqual(parse('Doktor 05.01.2027 14.30'), { text: 'Doktor', due: '2027-01-05', dueTime: '14:30' });
  for (const title of ['Cuma namazı', '29 Ekim yazısı', 'cuma', '5 Ocak', 'Temizlik 30 şubat', 'Doktor 31.02.2027', 'Oku 5 ara', 'Gez 2 şube', 'Al 3 maya', 'Read chapter 5', 'Call Marta']) assert.deepEqual(parse(title), { text: title });
  assert.deepEqual(parse('Rapor yarın cuma'), { text: 'Rapor cuma', due: '2026-12-30' });
  assert.deepEqual(parse('her salı 14.30 ders'), { text: 'ders', repeat: { every: 1, unit: 'week', days: [1] }, due: '2026-12-29', dueTime: '14:30' });
  assert.deepEqual(parse('her gün 3.50 lira'), { text: '3.50 lira', repeat: { every: 1, unit: 'day' }, due: '2026-12-29' });
});

test('a repeat on several weekdays', () => {
  const parse = (text) => { const { text: title, repeat, due, dueTime } = parseTaskDraft(text, lists, '2026-12-29'); return [title, repeat?.days, due, dueTime]; }; // a Tuesday
  assert.deepEqual(parse('her salı ve perşembe spor'), ['spor', [1, 3], '2026-12-29', undefined]);
  assert.deepEqual(parse('every monday, friday at 9 gym'), ['gym', [0, 4], '2027-01-01', '09:00']);
  assert.deepEqual(parse('her pazartesi, çarşamba ve cuma 08.30 ders'), ['ders', [0, 2, 4], '2026-12-30', '08:30']);
  assert.deepEqual(parse('her hafta içi 07:00 spor'), ['spor', [0, 1, 2, 3, 4], '2026-12-29', '07:00']);
  assert.deepEqual(parse('spor hafta içi her gün'), ['spor', [0, 1, 2, 3, 4], '2026-12-29', undefined]);
  assert.deepEqual(parse('every weekend rest'), ['rest', [5, 6], '2027-01-02', undefined]);
  assert.deepEqual(parse('her hafta rapor'), ['rapor', undefined, '2026-12-29', undefined]);
  assert.deepEqual(parse('hafta içi işleri'), ['hafta içi işleri', undefined, undefined, undefined]);
});

test('a yearly repeat can start on the next named date or leap day', () => {
  const read = text => parseTaskDraft(text, [], '2026-12-29');
  const annually = { unit: 'year', every: 1 };
  assert.deepEqual(read('Sigorta her yıl 5 Ocak 09:00'), { text: 'Sigorta', repeat: annually, due: '2027-01-05', dueTime: '09:00' });
  assert.deepEqual(read('Birthday every year on Feb 29'), { text: 'Birthday', repeat: annually, due: '2028-02-29' });
  assert.deepEqual(read('Yenile 2 yılda bir'), { text: 'Yenile', repeat: { unit: 'year', every: 2 }, due: '2026-12-29' });
  assert.deepEqual(read('Inspect every 3 years'), { text: 'Inspect', repeat: { unit: 'year', every: 3 }, due: '2026-12-29' });
  assert.deepEqual(read('Bir yıl sonra neler değişti'), { text: 'Bir yıl sonra neler değişti' });
});

test('an explicit monthly day survives short months without taking quantities out of titles', () => {
  const read = (s, base = '2027-02-16') => parseTaskDraft(s, [], base);
  const repeat = { unit: 'month', every: 1, monthDay: 31 };
  assert.deepEqual(read("Kira her ayın 31'inde 09:00"), { text: 'Kira', due: '2027-02-28', dueTime: '09:00', repeat });
  assert.deepEqual(read('Rent every month on the 31st at 5pm', '2028-02-29'), { text: 'Rent', due: '2028-02-29', dueTime: '17:00', repeat });
  assert.deepEqual(read('Kira her ayın 15’inde'), { text: 'Kira', due: '2027-03-15', repeat: { ...repeat, monthDay: 15 } });
  assert.equal(read('Kira her ayın 1. günü', '2027-12-15').due, '2028-01-01');
  assert.equal(read('Rent every month on 1', '2027-12-01').due, '2027-12-01');
  assert.equal(read('Her ay 3 kitap oku').text, '3 kitap oku');
  for (const text of ['Rent every month on the 32nd', 'Kira her ayın 0 günü']) assert.deepEqual(read(text), { text });
});
