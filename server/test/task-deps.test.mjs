import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Transpile client/src/lib/tasks.ts with lightweight stubs for dates/recur imports
const raw = readFileSync('client/src/lib/tasks.ts', 'utf8')
  .replace(/import \{[^}]+\} from '\.\/dates';/, `
    const today = () => '2026-12-10';
    const parseISODate = (d) => new Date(d + 'T00:00:00Z');
    const displayWeekOf = (d) => d;
    const fmtDay = (d) => d;
    const shortDate = (d) => d;
    const weekDays = () => [];
    const weekOf = (d) => d;
  `)
  .replace(/export \{ nextDate, onRuleDay \} from '\.\.\/\.\.\/\.\.\/server\/src\/recur\.mjs';/, '')
  .replace(/import \{ rollOn as roll \} from '\.\.\/\.\.\/\.\.\/server\/src\/recur\.mjs';/, 'const roll = () => ({});');

const code = ts.transpileModule(raw, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { blockedBy, isBlocked, cyclicPrerequisites, inView } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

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

  assert.equal(inView(dep, 'blocked', items), true);
  assert.equal(inView(dep, 'today', items), false);
  assert.equal(inView(dep, 'week', items), false);
  assert.equal(inView(dep, 'all', items), true);

  const itemsDone = [{ ...prereq, done: true }, dep];
  assert.equal(inView(dep, 'blocked', itemsDone), false);
  assert.equal(inView(dep, 'today', itemsDone), true);
  assert.equal(inView(dep, 'week', itemsDone), true);
});
