import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { openDb } from '../src/db.mjs';
import { review } from '../src/weekly.mjs';

const source = ts.createSourceFile('focus.ts', readFileSync('client/src/lib/focus.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const picked = source.statements.filter((n) => n.name?.text === 'cycleDone').map((n) => n.getText(source)).join('\n');
const { cycleDone } = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(picked, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText).toString('base64'));

test('time added afterwards does not advance the round cycle', () => {
  assert.equal(cycleDone({ sessions: [{ minutes: 25 }, { minutes: 30, source: 'manual' }, { minutes: 25 }] }), 2);
});

test('the week review counts focus added afterwards and the reasons plans changed', () => {
  const db = openDb(':memory:');
  const { id } = db.users.create({ email: 'l@example.org', name: 'L', password: 'x' });
  const s = (minutes, extra = {}) => ({ id: String(Math.random()), blockId: 'b', label: 'Write', kind: 'deep', start: '2026-12-08T09:00:00Z', end: '2026-12-08T09:25:00Z', minutes, ...extra });
  const day = { columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', metrics: {}, shutdown: { done: true, at: null, steps: {} },
    focus: { active: null, sessions: [s(25), s(30, { source: 'manual', reason: 'interrupted' }), s(15, { source: 'manual', reason: 'interrupted' }), s(10, { source: 'manual', reason: 'ranLong' })] } };
  db.docs.put(id, 'day:2026-12-08', day, 0);
  const r = review(db, id, '2026-W50');
  assert.equal(r.totals.focused, 80);
  assert.deepEqual(r.reasons, { interrupted: 2, ranLong: 1 });
});
