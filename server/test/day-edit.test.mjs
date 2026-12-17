import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function moduleUrl(source) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}

const modelSource = ts.createSourceFile('model.ts', readFileSync('client/src/lib/model.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const modelExports = modelSource.statements.filter(node => ts.isVariableStatement(node)
  && node.declarationList.declarations.some(d => ['activeColumn', 'emptyDay'].includes(d.name.getText(modelSource))));
const modelUrl = moduleUrl(modelExports.map(node => node.getText(modelSource)).join('\n'));
const { emptyDay } = await import(modelUrl);
const { addBlock } = await import(moduleUrl(readFileSync('client/src/lib/dayEdit.ts', 'utf8').replace("'./model'", JSON.stringify(modelUrl))));

const routine = { id: 'routine-block', label: 'Morning', kind: 'personal', note: '' };
const block = (day, opts) => addBlock(day, routine, opts);

test('uses a suggested time still ahead and preserves the duration and block fields', () => {
  const result = block(emptyDay(), { now: 600, minutes: 12, suggestedStart: 618 });
  assert.deepEqual(result.day.columns[0].blocks, [{ ...routine, start: 618, end: 630 }]);
  assert.equal(result.overlaps, false);
});

test('uses the next five-minute mark and a minimum five-minute duration', () => {
  for (const suggestedStart of [597, 600, undefined]) {
    const result = block(emptyDay(), { now: 600, minutes: 2, suggestedStart });
    assert.deepEqual(result.day.columns[0].blocks, [{ ...routine, start: 605, end: 610 }]);
  }
  const result = block(emptyDay(), { now: 602, minutes: 0, suggestedStart: 599 });
  assert.deepEqual(result.day.columns[0].blocks, [{ ...routine, start: 605, end: 610 }]);
});

test('creates the standard first column for a day without columns', () => {
  const day = { ...emptyDay(), columns: [], notes: 'Keep this' };
  const result = block(day, { now: 600, minutes: 5 });
  assert.deepEqual(result.day, {
    ...day, columns: [{ ...emptyDay().columns[0], blocks: [{ ...routine, start: 605, end: 610 }] }],
  });
  assert.deepEqual(day.columns, []);
});

test('inserts only in the active column and retains an overlapping block', () => {
  const previous = { from: null, closedAt: 590, blocks: [{ ...routine, id: 'old', start: 600, end: 630 }] };
  const existing = { ...routine, id: 'existing', start: 608, end: 623 };
  const active = { from: 590, closedAt: null, blocks: [existing] };
  const day = { ...emptyDay(), columns: [previous, active] };
  const result = block(day, { now: 600, minutes: 12 });
  assert.equal(result.overlaps, true);
  assert.equal(result.day.columns[0], previous);
  assert.deepEqual(result.day.columns[1], { ...active, blocks: [{ ...routine, start: 605, end: 617 }, existing] });
  assert.deepEqual(active.blocks, [existing]);
  assert.equal(block(day, { now: 600, minutes: 5, suggestedStart: 623 }).overlaps, false);
});
