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
