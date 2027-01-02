import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { assignSortOrder, ORDER_STEP } from '../src/task-order.mjs';

// Load sortTasks from client/src/lib/tasks.ts without bundling the whole client
const tasksSource = readFileSync(new URL('../../client/src/lib/tasks.ts', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export \{ .* \} from .*$/gm, '')
  .replace(/^export const rollOn .*$/gm, '')
  .replace(/^export function recurWords[\s\S]*?^}/gm, '')
  .replace(/^export const dueShort .*$/gm, '')
  .replace(/^export \{ daysTo \};$/gm, '')
  .replace(/^export function matchesFilter[\s\S]*?^}/gm, '');
const stubs = 'const today = () => "2026-12-10", parseISODate = (s) => new Date(s), displayWeekOf = () => "", fmtDay = () => "", shortDate = () => "", weekDays = () => [], weekOf = () => "";\n';
const tasksJs = ts.transpileModule(stubs + tasksSource, {
  fileName: 'tasks.ts',
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { sortTasks } = await import('data:text/javascript;base64,' + Buffer.from(tasksJs).toString('base64'));

test('midpoint insert updates only the moved task', () => {
  const ordered = [
    { id: 'a', sortOrder: 1000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'b', sortOrder: 2000 },
  ];
  assert.deepEqual(assignSortOrder(ordered, 'c'), { c: 1500 });
});

test('moving to start or end updates only the moved task', () => {
  const toStart = [
    { id: 'c', sortOrder: 3000 },
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: 2000 },
  ];
  assert.deepEqual(assignSortOrder(toStart, 'c'), { c: 500 });

  const toEnd = [
    { id: 'b', sortOrder: 2000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'a', sortOrder: 1000 },
  ];
  assert.deepEqual(assignSortOrder(toEnd, 'a'), { a: 3000 + ORDER_STEP });
});

test('renumbers the list only when gaps are exhausted', () => {
  const exhausted = [
    { id: 'a', sortOrder: 100 },
    { id: 'c', sortOrder: 200 },
    { id: 'b', sortOrder: 101 },
  ];
  assert.deepEqual(assignSortOrder(exhausted, 'c'), {
    a: 1000,
    c: 2000,
    b: 3000,
  });

  const beforeOne = [
    { id: 'b', sortOrder: 500 },
    { id: 'a', sortOrder: 1 },
  ];
  assert.deepEqual(assignSortOrder(beforeOne, 'b'), {
    b: 1000,
    a: 2000,
  });
});

test('pinned and unpinned tasks are ordered independently', () => {
  const ordered = [
    { id: 'p', pinned: true, sortOrder: 5000 },
    { id: 'b', sortOrder: 2000 },
    { id: 'a', sortOrder: 1000 },
  ];
  // Moving unpinned b before a must not renumber pinned p
  assert.deepEqual(assignSortOrder(ordered, 'b'), { b: 500 });
});

test('manual sort respects inbound sortOrder, breaks ties by created, and keeps pinned first', () => {
  const items = [
    { id: 'u1', text: 'Unordered', done: false, created: '2026-12-01T00:00:00Z' },
    { id: 'b', text: 'Second', done: false, sortOrder: 200, created: '2026-12-02T00:00:00Z' },
    { id: 't2', text: 'Tie late', done: false, sortOrder: 100, created: '2026-12-05T00:00:00Z' },
    { id: 't1', text: 'Tie early', done: false, sortOrder: 100, created: '2026-12-03T00:00:00Z' },
    { id: 'p', text: 'Pinned', done: false, pinned: true, sortOrder: 900, created: '2026-12-04T00:00:00Z' },
  ];
  assert.deepEqual(
    sortTasks(items, 'manual').map((x) => x.id),
    ['p', 't1', 't2', 'b', 'u1'],
  );
});

test('filtered reorder against full list order never collides with hidden siblings', () => {
  // Hidden task sits at 1500 between visible a (1000) and b (2000); moving c after a must not collide with 1500
  const withGap = [
    { id: 'a', sortOrder: 1000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'hidden', sortOrder: 1500 },
    { id: 'b', sortOrder: 2000 },
  ];
  const gapChanges = assignSortOrder(withGap, 'c');
  assert.deepEqual(gapChanges, { c: 1250 });
  const gapRanks = withGap.map((t) => gapChanges[t.id] ?? t.sortOrder);
  assert.equal(new Set(gapRanks).size, withGap.length);

  // When hidden sibling leaves no integer gap, the full list renumbers cleanly with no duplicate ranks
  const noGap = [
    { id: 'a', sortOrder: 1000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'hidden', sortOrder: 1001 },
    { id: 'b', sortOrder: 2000 },
  ];
  const renumbered = assignSortOrder(noGap, 'c');
  assert.deepEqual(renumbered, { c: 2000, hidden: 3000, b: 4000 });
  const renumberedRanks = noGap.map((t) => renumbered[t.id] ?? t.sortOrder);
  assert.equal(new Set(renumberedRanks).size, noGap.length);

  // Even if another task already holds the computed midpoint, collision detection triggers a renumber
  const colliding = [
    { id: 'a', sortOrder: 1000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'b', sortOrder: 2000 },
    { id: 'stray', sortOrder: 1500 },
  ];
  const resolved = assignSortOrder(colliding, 'c');
  const resolvedRanks = colliding.map((t) => resolved[t.id] ?? t.sortOrder);
  assert.equal(new Set(resolvedRanks).size, colliding.length);
});


test('title sorting uses locale case folding, stable ties and independent pin groups', () => {
  const items = ['İş', 'Işık', 'çay', 'İş', 'Çay', 'ışık', 'Şubat', 'iş', 'çay', 'Çağrı']
    .map((text, id) => ({ id, text, pinned: id % 4 === 0, created: String(id % 2) }));
  const expected = [...items].sort((a, b) => a.text.toLocaleLowerCase().localeCompare(b.text.toLocaleLowerCase()) ||
    a.created.localeCompare(b.created));
  assert.deepEqual(sortTasks(items, 'title'), [...expected.filter(t => t.pinned), ...expected.filter(t => !t.pinned)]);
  assert.deepEqual(items.map(t => t.id), Array.from({ length: 10 }, (_, i) => i));
});

test('a low priority comes before none', () => {
  const items = [{ id: 'none', created: '1' }, { id: 'low', priority: 9, created: '2' }, { id: 'high', priority: 1, created: '3' }];
  assert.deepEqual(sortTasks(items, 'priority').map((x) => x.id), ['high', 'low', 'none']);
});
