import test from 'node:test';
import assert from 'node:assert/strict';
import { taskSearch } from '../../client/src/lib/taskSearch.ts';

const taskMatches = (item, query) => taskSearch(query)(item);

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
