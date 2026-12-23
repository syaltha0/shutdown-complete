// The Markdown and CSV downloads (client/src/lib/export.ts): what a day leaves in them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportText } from '../../client/src/lib/export.ts';

const T = { publication: { date: 'Date', start: 'Start', end: 'End', kind: 'Kind', label: 'Label', subject: 'Subject', name: 'Name', value: 'Value', notes: 'Notes' }, nav: { values: 'Values' } };
const docs = (day) => [
  { key: 'day:2026-12-22', value: { columns: [{ closedAt: null, blocks: [{ start: 540, end: 600, label: 'Draft *one*', kind: 'deep', note: '' }] }], tasks: [{ text: 'Post', done: true }], notes: '', metrics: { read: true, gone: null }, ...day } },
  { key: 'settings', value: { metrics: [{ id: 'read', name: 'Read' }], values: [{ id: 'v1', name: 'I wasted nothing' }, { id: 'v2', name: 'Patience' }] } },
];

test('a day in Markdown: blocks, tasks, metrics and the values it was true to', () => {
  const text = exportText(docs({ values: ['v2', 'v1', 'deleted'] }), 'markdown', T);
  for (const line of ['- 09:00–10:00 Draft \\*one\\* (deep)', '- [x] Post', '- Read: true', '- Values: Patience, I wasted nothing']) assert.ok(text.includes(line), line);
  assert.ok(!text.includes('deleted') && !text.includes('gone'));
});
test('a day without marked values says nothing about them', () => {
  assert.ok(!exportText(docs({}), 'markdown', T).includes('Values'));
  assert.ok(!exportText(docs({ values: ['deleted'] }), 'markdown', T).includes('Values'));
});
test('CSV fields cannot start a spreadsheet formula', () => {
  const list = docs({}); list[0].value.columns[0].blocks[0].label = '=HYPERLINK("x")';
  assert.ok(exportText(list, 'blocks', T).includes('"\'=HYPERLINK(""x"")"'));
});
