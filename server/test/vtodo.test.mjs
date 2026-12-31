import test from 'node:test';
import assert from 'node:assert/strict';
import { taskIcs, stepIcs, parseTodo, resources, upsert } from '../src/vtodo.mjs';

for (const repeat of [
  { unit: 'day', every: 3, after: true },
  { unit: 'week', every: 2, days: [0, 2, 4], count: 8 },
  { unit: 'month', every: 1, monthDay: 31, until: '2027-12-31' },
  { unit: 'year', every: 2, monthDay: 29 },
]) test(`VTODO RRULE round trip: ${repeat.unit}`, () => {
  const original = { id: 'task-1', text: 'Read, review; then\\finish\n' + 'ş'.repeat(80), notes: 'Line one\nLine two', due: '2026-11-12', repeat };
  const ics = taskIcs(original);
  const parsed = parseTodo(ics);
  assert.deepEqual(parsed.repeat, repeat);
  assert.equal(parsed.uid, original.id);
  assert.equal(parsed.text, original.text);
  assert.equal(parsed.notes, original.notes);
  assert.equal(parsed.due, original.due);
  assert.ok(ics.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
});
test('RELATED-TO round trip attaches a subtask to its parent', () => {
  const parent = { id: 'parent', text: 'Parent', steps: [] };
  const ics = stepIcs({ id: 'child', text: 'Child', done: true }, parent);
  assert.equal(parseTodo(ics).parent, parent.id);
  const result = upsert({ items: [parent] }, 'inbox', 'child.ics', ics, '2026-11-12');
  const { davRaw, davBase, ...step } = result.doc.items[0].steps[0];
  assert.deepEqual(step, { id: 'child', text: 'Child', done: true });
  assert.equal(davRaw, ics);
  assert.equal(davBase.text, 'Child');
  assert.equal(parent.steps.length, 0);
});
test('non-VTODO data is rejected', () => {
  assert.equal(parseTodo('BEGIN:VCALENDAR\r\nEND:VCALENDAR'), null);
});

const plain = (doc) => doc.items.map((t) => [t.id, (t.steps ?? []).map((s) => s.id)]);
const related = (ics, id) => ics.replace(/RELATED-TO[^\r]*\r\n/g, '').replace('END:VTODO', `${id ? `RELATED-TO:${id}\r\n` : ''}END:VTODO`);
const put = (doc, id, ics) => upsert(doc, 'inbox', `${id}.ics`, ics, '2026-12-29').doc;
test('a task put under another in a task app is that one\'s step, once, and can move on or come out again', () => {
  const start = { items: ['p', 'q', 'c'].map((id) => ({ id, text: id.toUpperCase(), done: id === 'c' })) };
  const object = (doc, id) => resources(doc, 'inbox').get(`${id}.ics`).ics;
  let doc = put(start, 'c', related(object(start, 'c'), 'p'));
  assert.deepEqual(plain(doc), [['p', ['c']], ['q', []]]);
  assert.equal(doc.items[0].steps[0].done, true);
  assert.match(object(doc, 'c'), /RELATED-TO[^\r]*:p\r/);
  doc = put(doc, 'c', related(object(doc, 'c'), 'q'));
  assert.deepEqual(plain(doc), [['p', []], ['q', ['c']]]);
  // its task is in no list here (yet): it stays
  assert.deepEqual(plain(put(doc, 'c', related(object(doc, 'c'), 'elsewhere'))), [['p', []], ['q', ['c']]]);
  doc = put(doc, 'c', related(object(doc, 'c'), null));
  assert.deepEqual(plain(doc), [['p', []], ['q', []], ['c', []]]);
  assert.equal(doc.items[2].text, 'C');
  assert.equal(doc.items[2].done, true);
  assert.deepEqual(plain(put(doc, 'c', related(object(doc, 'c'), 'c'))), [['p', []], ['q', []], ['c', []]], 'under itself is nowhere');
});

test('a task with a date or steps of its own stays a task here when it is put under another', () => {
  for (const extra of [{ due: '2026-12-31' }, { notes: 'Two litres' }, { steps: [{ id: 's', text: 'S', done: false }] }]) {
    const start = { items: [{ id: 'p', text: 'P', done: false }, { id: 'c', text: 'C', done: false, ...extra }] };
    const doc = put(start, 'c', related(resources(start, 'inbox').get('c.ics').ics, 'p'));
    assert.deepEqual(plain(doc), [['p', []], ['c', extra.steps ? ['s'] : []]]);
    assert.equal(doc.items[1].due, extra.due);
    assert.match(resources(doc, 'inbox').get('c.ics').ics, /RELATED-TO:p/, 'and is still under it there');
  }
});
