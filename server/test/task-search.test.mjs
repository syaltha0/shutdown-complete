import test from 'node:test';
import assert from 'node:assert/strict';
import { searchTaskList, taskSearch } from '../../client/src/lib/taskSearch.ts';

const taskMatches = (item, query) => taskSearch(query)(item);

test('incremental results preserve order on refinements, edits, backspace and estimate changes', () => {
  const items = [
    { text: 'İŞ PLANI', estimate: 25 }, { text: 'Işık', notes: 'plan', estimate: 10 },
    { text: 'Plan', tags: ['iş'] }, { text: 'Görüşme', estimate: 10 },
  ];
  const find = searchTaskList(items);
  for (const [query, limit] of [
    [''], ['i'], ['İŞ'], ['is  '], ['iş p'], ['is plani'], ['is plani!'], ['iş plan'],
    ['is plan', 10], ['is plan', 25], ['is plan', 'none'], ['is plan'], ['plan iş'],
    ['gorusme'], ['IŞI'], ['Işık'], ['i'], [''], ['', 'none'], [''],
  ]) {
    const search = taskSearch(query, limit);
    assert.deepEqual(find(search), items.filter(search), JSON.stringify([query, limit]));
  }
});

test('a narrower search skips rows already rejected in this view', () => {
  let reads = 0;
  const find = searchTaskList([{ text: 'İŞ PLANI' }, { get text() { reads++; return 'other'; } }]);
  assert.equal(find(taskSearch('iş')).length, 1);
  const initial = reads;
  assert.equal(find(taskSearch('is p')).length, 1);
  assert.equal(reads, initial);
  assert.equal(find(taskSearch('other')).length, 1);
  assert.ok(reads > initial);
});

const task = { id: 'a', text: 'Pay the rent', notes: 'bank transfer on friday', tags: ['home'], done: false, steps: [{ id: 'b', text: 'Check the balance', done: false }] };
test('every word must match, in any order and any field', () => {
  assert.ok(taskMatches(task, ''));
  assert.ok(taskMatches(task, '  rent '));
  assert.ok(taskMatches(task, 'friday rent'));
  assert.ok(taskMatches(task, 'home bank'));
  assert.ok(!taskMatches(task, 'rent garden'));
});
test('a subtask title finds its task', () => {
  assert.ok(taskMatches(task, 'balance'));
  assert.ok(taskMatches(task, 'balance rent'));
  assert.ok(!taskMatches({ ...task, steps: undefined }, 'balance'));
});
test('task search handles Turkish casing and plain keyboard equivalents across fields', () => {
  const item = { ...task, text: 'İŞ PLANI', notes: 'Çarşamba öğleden sonra', tags: ['Sağlık'],
    steps: [{ id: 'step', text: 'Görüşmeyi hazırlayıp ilet', done: false }], estimate: 15 };
  for (const q of ['iş planı', 'is plani', 'İş ÇARŞAMBA', 'saglik gorusme', 'OGLEDEN', 'I\u0307S\u0327']) {
    assert(taskSearch(q, 15)(item), q);
  }
  assert(!taskSearch('iş pazartesi')(item));
  assert(!taskSearch('iş', 10)(item));
});

test('time limits are inclusive, combine with words, and do not count a missing estimate as zero', () => {
  const matches = taskSearch('balance bank', 20);
  assert(matches({ ...task, estimate: 20 }));
  assert(matches({ ...task, estimate: 5 }));
  assert(!matches({ ...task, estimate: 21 }));
  assert(!matches({ ...task, steps: [], estimate: 10 }));
  for (const estimate of [undefined, null, 0, -1, NaN, Infinity]) {
    assert(!matches({ ...task, estimate }));
    assert(taskSearch('', 'none')({ ...task, estimate }));
  }
  assert(!taskSearch('', 'none')({ ...task, estimate: 5 }));
  assert(taskSearch('friday', 'none')(task));
  assert(!taskSearch('sunday', 'none')(task));
  assert(taskSearch('')(task));
});

test('cached searches reflect edits, deletions and other tasks with the same id', () => {
  const item = structuredClone(task);
  const original = taskSearch('rent bank home balance');
  assert.ok(original(item));
  item.text = 'İş planı';
  item.notes = 'Çarşamba';
  item.tags[0] = 'Sağlık';
  item.steps[0].text = 'Görüşme';
  assert.ok(!original(item));
  assert.ok(original(task));
  const updated = taskSearch('is carsamba saglik gorusme');
  assert.ok(updated(item));
  item.steps[0].text = 'Call';
  assert.ok(!updated(item));
  assert.ok(taskMatches(item, 'call'));
  item.tags[0] = 'work';
  assert.ok(!taskMatches(item, 'saglik'));
  item.tags.push('new');
  assert.ok(taskMatches(item, 'new'));
  item.steps.length = 0;
  delete item.notes;
  assert.ok(!taskMatches(item, 'call'));
  assert.ok(!taskMatches(item, 'carsamba'));
});
