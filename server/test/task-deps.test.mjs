import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * from './client/src/lib/tasks';
    export * from './client/src/lib/taskFilters';
    export { addDays, displayWeekOf, setWeekStart } from './client/src/lib/dates';
  ` },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
globalThis.document ??= { documentElement: {} };
const { blockedBy, isBlocked, cyclicPrerequisites, inView, taskCounts, COLLECTIONS, countSavedTasks,
  savedTaskSearch, setWeekStart, displayWeekOf, addDays } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('blockedBy and isBlocked derive from open prerequisites only', () => {
  const a = { id: 'a', text: 'Prereq A', done: false };
  const b = { id: 'b', text: 'Prereq B', done: false };
  const c = { id: 'c', text: 'Dependent', done: false, due: '2026-12-10', after: ['a', 'b', 'missing'] };

  assert.deepEqual(blockedBy(c, [a, b, c]).map((x) => x.id), ['a', 'b']);
  assert.equal(isBlocked(c, [a, b, c]), true);

  // Completing A leaves B blocking
  const aDone = { ...a, done: true };
  assert.deepEqual(blockedBy(c, [aDone, b, c]).map((x) => x.id), ['b']);
  assert.equal(isBlocked(c, [aDone, b, c]), true);

  // Cancelling B clears blocked state automatically
  const bCancelled = { ...b, cancelled: true };
  assert.deepEqual(blockedBy(c, [aDone, bCancelled, c]), []);
  assert.equal(isBlocked(c, [aDone, bCancelled, c]), false);

  // Deleting all prerequisites clears blocked state automatically
  assert.deepEqual(blockedBy(c, [c]), []);
  assert.equal(isBlocked(c, [c]), false);
});

test('the picker refuses self, direct, and transitive cycles', () => {
  const a = { id: 'a', text: 'A', done: false };
  const b = { id: 'b', text: 'B', done: false, after: ['a'] };
  const c = { id: 'c', text: 'C', done: false, after: ['b'] };
  const d = { id: 'd', text: 'D', done: false };
  const items = [a, b, c, d];

  assert.deepEqual(cyclicPrerequisites('a', items), new Set(['a', 'b', 'c']));
  assert.deepEqual(cyclicPrerequisites('b', items), new Set(['b', 'c']));
  assert.deepEqual(cyclicPrerequisites('c', items), new Set(['c']));
});

test('the picker follows closed intermediates, tolerates cycles and uses the last duplicate ID', () => {
  const items = [
    { id: 'a', after: ['b'], done: true },
    { id: 'b', after: ['a', 'root', 'root'], cancelled: true },
    { id: 'c', after: ['a', 'missing'] },
    { id: 'd', after: ['root'] }, { id: 'd', after: ['e'] }, { id: 'e', after: ['d'] },
  ];
  assert.deepEqual(cyclicPrerequisites('root', items), new Set(['root', 'a', 'b', 'c']));
});

test('long prerequisite chains do not need recursion', () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ id: String(i + 1), after: [String(i)] }));
  assert.equal(cyclicPrerequisites('0', items.reverse()).size, 5001);
});

test('blocked tasks are excluded from today/week and included in blocked collection', () => {
  const prereq = { id: 'p', text: 'Prereq', done: false, due: '2026-12-10' };
  const dep = { id: 'd', text: 'Dependent', done: false, due: '2026-12-10', after: ['p'] };
  const items = [prereq, dep];

  assert.equal(inView(dep, 'blocked', items, '2026-12-10'), true);
  assert.equal(inView(dep, 'today', items, '2026-12-10'), false);
  assert.equal(inView(dep, 'week', items, '2026-12-10'), false);
  assert.equal(inView(dep, 'all', items, '2026-12-10'), true);

  const itemsDone = [{ ...prereq, done: true }, dep];
  assert.equal(inView(dep, 'blocked', itemsDone, '2026-12-10'), false);
  assert.equal(inView(dep, 'today', itemsDone, '2026-12-10'), true);
  assert.equal(inView(dep, 'week', itemsDone, '2026-12-10'), true);
});

test('sidebar counts match collection, list and tag membership, including duplicate tags', () => {
  const date = '2026-12-30';
  const items = [
    { id: 'a', list: 'work', tags: ['İş', 'İş'], due: '2027-01-06', priority: 1 },
    { id: 'b', tags: ['İş'], due: date, after: ['a'] },
    { id: 'c', tags: ['İş', 'Bitti'], done: true },
    { id: 'd', tags: ['Çay'], cancelled: true },
    { id: 'e', due: '2027-01-07', steps: [{ done: true }] },
    { id: 'f', waiting: true, review: date },
    { id: 'g', someday: true, list: 'work' },
  ];
  const byId = new Map(items.map(t => [t.id, t]));
  const { counts, openCount, allTags } = taskCounts(items, byId, date);
  assert.equal(openCount, 5);
  assert.equal(counts.get('week'), 1);
  assert.deepEqual(allTags, ['İş', 'Bitti', 'Çay'].sort((a, b) => a.localeCompare(b)));
  for (const view of [...COLLECTIONS, 'inbox', 'work', ...allTags.map(tag => 'tag:' + tag)]) {
    assert.equal(counts.get(view) ?? 0, items.filter(t => inView(t, view, byId, date)).length, view);
  }
});

test('saved weeks use the selected first weekday across year and DST boundaries', () => {
  try {
    for (const first of [0, 1, 6]) {
      setWeekStart(first);
      for (const date of ['2026-12-31', '2027-01-03', '2026-03-29', '2026-10-25']) {
        const items = Array.from({ length: 21 }, (_, i) => ({ text: 'İŞ PLANI', due: addDays(date, i - 10) }));
        const filter = { date: 'week', query: 'is plani' };
        assert.deepEqual(items.filter(savedTaskSearch(filter, date)),
          items.filter(t => displayWeekOf(t.due) === displayWeekOf(date)));
        assert.equal(countSavedTasks(items, filter, date), 7);
      }
    }
  } finally { setWeekStart(1); }
});
