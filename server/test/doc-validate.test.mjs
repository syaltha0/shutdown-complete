import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fillDemo } from '../../tools/lib/demo.mjs';
import { openDb } from '../src/db.mjs';
import { DocumentValidationError, validateDocument } from '../src/doc-validate.mjs';
import { upsert } from '../src/vtodo.mjs';

const dayKey = 'day:2026-12-10';
const teamKey = 'team:0123456789abcdef';
const task = { id: 'task', text: 'Read', done: false };
const day = {
  columns: [{ from: null, closedAt: null, blocks: [{ id: 'block', start: 540, end: 570, label: 'Read', note: '', kind: 'deep' }] }],
  tasks: [task], notes: '', metrics: { deep: 0.5 }, shutdown: { done: false, at: null, steps: {} },
};
const board = {
  id: 'board', name: 'Board', created: '', labels: [],
  lists: [{ id: 'todo', name: 'To do', cards: [{ id: 'card', title: 'Read', description: '', labels: [], checklist: [task], created: '' }] }],
};
const team = { name: 'Team', boards: [board], created: '' };
const withStatus = (status) => (error) => error instanceof DocumentValidationError && error.status === status;

test('weekly schedules accept an optional calendar end date and reject invalid ones', () => {
  const rule = { ...day.columns[0].blocks[0], days: [0], since: '2027-01-04' };
  for (const schedule of [[rule], [{ ...rule, until: '2028-02-29' }]]) {
    assert.deepEqual(validateDocument('settings', { schedule }).value.schedule, schedule);
  }
  for (const until of ['2027-02-29', '2027-04-31', 123, {}, '2027-1-2', '']) {
    assert.throws(() => validateDocument('settings', { schedule: [{ ...rule, until }] }), withStatus(400));
  }
});

test('daily values preserve complete definitions and string marks', () => {
  const definition = { id: 'purpose', name: 'Purpose', extra: true };
  assert.deepEqual(validateDocument('settings', { values: [definition] }).value.values, [definition]);
  assert.deepEqual(validateDocument(dayKey, { values: [definition.id] }).value.values, [definition.id]);
  for (const values of [[{ id: definition.id }], [{ name: definition.name }], [null], {}]) {
    assert.throws(() => validateDocument('settings', { values }), withStatus(400));
  }
  assert.throws(() => validateDocument(dayKey, { values: [definition] }), withStatus(400));
});

test('Home preserves hidden, empty, unknown and future layouts through settings validation', () => {
  const card = { id: 'future-card', size: 'future-size', hidden: true, options: { other: true }, extra: 42 };
  for (const settings of [
    {}, { home: { version: 1, cards: [card], extra: true } }, { home: { version: 1, cards: [] } },
    { home: { version: 2, columns: [] }, homeScratchpad: 'x'.repeat(8000) },
  ]) assert.deepEqual(validateDocument('settings', settings).value, settings);
});

test('Home validates v1 structure, UTF-8 options size and scratchpad bounds', () => {
  const card = { id: 'hello', size: 'medium', hidden: false, options: {} };
  for (const cards of [
    null, [null], [Object.fromEntries(Object.entries(card).filter(([key]) => key !== 'hidden'))],
    [{ ...card, id: 'x'.repeat(129) }], [{ ...card, options: { note: 'ğ'.repeat(2048) } }],
    Array(33).fill(card),
  ]) assert.throws(() => validateDocument('settings', { home: { version: 1, cards } }), withStatus(400));
  for (const homeScratchpad of [null, 42, 'x'.repeat(8001)]) {
    assert.throws(() => validateDocument('settings', { homeScratchpad }), withStatus(400));
  }
});

test('accepts current documents by key and preserves additive fields', () => {
  for (const [key, value] of Object.entries({
    [dayKey]: day,
    'week:2026-W50': { items: [task], notes: '' },
    'month:2026-12': { goals: [task], notes: '', dates: [{ id: 'date', date: '2026-12-11', text: 'Due' }] },
    'quarter:2026-Q4': { goals: [task], notes: '' },
    'year:2026': { good: '', change: '', less: '', intention: 'Read more' },
    settings: { weekStart: 1, startHour: 9, endHour: 17, metrics: [], ritual: [] },
    inbox: { items: [task], lists: [{ id: 'list', name: 'Reading' }] },
    boards: { projects: [{ id: 'project', ...team }] },
    [teamKey]: team,
  })) {
    const extended = { ...value, extra: { nested: [true, null] } };
    const checked = validateDocument(key, extended, 1);
    assert.deepEqual(checked.value, extended, key);
    assert.equal(checked.fmt, 1);
  }
});

test('imports unversioned demo, legacy boards and Tasks.org fixture documents', async () => {
  const db = openDb(':memory:');
  const { id: user } = db.users.create({ email: 'demo@example.test', name: 'Demo', password: 'unused-test-hash' });
  const docs = [];
  await fillDemo({ put: (key, value) => docs.push({ key, value }) }, { today: new Date(2026, 11, 10), lang: 'tr' });
  const fixture = readFileSync(new URL('./fixtures/tasks-org.ics', import.meta.url), 'utf8');
  const inbox = JSON.parse(JSON.stringify(upsert({ items: [] }, 'inbox', 'task.ics', fixture, '2026-11-13').doc));
  const sparseDay = { columns: [], tasks: [task] };
  docs.push({ key: 'inbox', value: inbox }, { key: 'boards', value: { boards: [board] } }, { key: 'day:2026-12-11', value: sparseDay });
  db.docs.importAll(user, docs);
  assert.equal(db.docs.all(user).length, docs.length);
  for (const { key, value } of docs) {
    const saved = db.docs.get(user, key);
    assert.equal(saved.fmt, 1, key);
    assert.deepEqual(saved.value, value === sparseDay ? { ...day, columns: [{ from: null, closedAt: null, blocks: [] }], metrics: {} } : value, key);
  }
});

test('round-trips valid goal checkpoints and rejects malformed entries', () => {
  const checkpoint = { date: '2026-12-11', text: 'Narrowed scope to chapters 1–3' };
  const withProgress = { ...checkpoint, progress: { done: 2, total: 3 } };
  for (const key of ['month:2026-12', 'quarter:2026-Q4']) {
    const value = { goals: [task, { ...task, id: 'goal', checkpoints: [withProgress, checkpoint] }], notes: '' };
    for (const fmt of [undefined, 1]) {
      assert.deepEqual(validateDocument(key, value, fmt).value, value);
    }
    for (const invalid of [null, {}, [{}], [{ date: checkpoint.date }], [{ ...checkpoint, date: '2026-02-30' }],
      [{ ...checkpoint, text: ' ' }], [{ ...checkpoint, text: 'Two\nlines' }], [{ ...withProgress, progress: { done: 4, total: 3 } }]]) {
      assert.throws(() => validateDocument(key, { ...value, goals: [{ ...task, checkpoints: invalid }] }), withStatus(400));
    }
  }
});

test('rejects invalid root, fields and formats with 400', () => {
  for (const [key, value, fmt] of [
    ['settings', []], ['settings', null], ['settings', { ritual: {} }], ['settings', { templates: [{ days: {} }] }],
    [dayKey, { ...day, columns: [{ blocks: {} }] }], [dayKey, { ...day, shutdown: null }],
    [dayKey, { ...day, shutdown: { ...day.shutdown, steps: [] } }], [dayKey, { ...day, focus: { sessions: {} } }],
    ['week:2026-W50', { items: {}, notes: '' }], ['month:2026-12', { goals: [], dates: {}, notes: '' }],
    ['quarter:2026-Q4', { goals: [], notes: [] }], ['year:2026', { good: '', change: '', intention: 42 }],
    ['inbox', { items: [null] }], ['boards', { boards: [{ ...board, lists: {} }] }], [teamKey, { ...team, boards: {} }],
    ['settings', {}, 2], ['settings', {}, null],
  ]) assert.throws(() => validateDocument(key, value, fmt), withStatus(400), key);
});

test('enforces 512 Ki characters of document JSON, as before validation existed', () => {
  const overhead = JSON.stringify({ extra: '' }).length;
  const extra = 'é'.repeat(512 * 1024 - overhead);
  assert.equal(validateDocument('settings', { extra }).json.length, 512 * 1024);
  assert.throws(() => validateDocument('settings', { extra: extra + 'é' }), withStatus(413));
});

test('older documents missing later fields are still accepted', () => {
  for (const [key, value] of [
    [dayKey, { columns: [{ blocks: [{ id: 'b', start: 540, end: 600, label: 'Write' }] }] }],
    ['week:2026-W50', { items: [{ id: 'w', text: 'Plan' }] }],
    ['boards', { boards: [{ id: 'b', name: 'Board', lists: [{ id: 'l', name: 'List', cards: [{ id: 'c', title: 'Card' }] }] }] }],
    ['settings', { profile: { uses: ['work'] } }],
  ]) assert.doesNotThrow(() => validateDocument(key, value), key);
});

test('mixed imports roll back updates, inserts and optimistic versions', () => {
  const db = openDb(':memory:');
  const { id: user } = db.users.create({ email: 'test@example.test', name: 'Test', password: 'unused-test-hash' });
  db.docs.importAll(user, [{ key: 'settings', value: { ritual: [] } }, { key: 'inbox', value: { items: [task] } }]);
  const before = db.docs.all(user);
  for (const [rejected, status] of [
    [{ key: 'inbox', value: { items: {} } }, 400],
    [{ key: 'inbox', value: { items: [] }, fmt: 2 }, 400],
    [{ key: 'inbox', value: { items: [], extra: 'é'.repeat(4_200_000) } }, 413],
    [{ key: 'month:2026-11', value: { goals: [], notes: 'é'.repeat(530_000) } }, 413],
  ]) {
    assert.throws(() => db.docs.importAll(user, [
      { key: 'settings', value: { ritual: [], extra: true } }, { key: dayKey, value: day }, rejected,
    ]), withStatus(status));
    assert.deepEqual(db.docs.all(user), before);
  }
});

test('a stored day always gets the fields readers dereference', () => {
  const { value } = validateDocument(dayKey, { columns: [{ blocks: [] }] });
  assert.deepEqual(value.tasks, []);
  assert.equal(value.notes, '');
  assert.deepEqual(value.metrics, {});
  assert.deepEqual(value.shutdown, { done: false, at: null, steps: {} });
  assert.deepEqual(validateDocument(dayKey, {}).value.columns, [{ from: null, closedAt: null, blocks: [] }]);
  assert.throws(() => validateDocument(dayKey, { columns: 'x' }), withStatus(400));
});

test('nested day defaults: a column without blocks and a shutdown without steps', () => {
  const { value } = validateDocument(dayKey, { columns: [{}], shutdown: { done: true } });
  assert.deepEqual(value.columns, [{ from: null, closedAt: null, blocks: [] }]);
  assert.deepEqual(value.shutdown, { done: true, at: null, steps: {} });
  assert.deepEqual(validateDocument(dayKey, value).value, value);
  assert.throws(() => validateDocument(dayKey, { shutdown: { steps: [] } }), withStatus(400));
});

test('a value may say what it means, in words', () => {
  const value = { id: 'v', name: 'Order', note: 'Everything has its place' };
  assert.deepEqual(validateDocument('settings', { values: [value] }).value.values, [value]);
  assert.throws(() => validateDocument('settings', { values: [{ ...value, note: 3 }] }), withStatus(400));
  const settings = { values: [{ ...value, archived: true }], valueWeeks: { '2026-W48': value.id } };
  assert.deepEqual(validateDocument('settings', settings).value, { ...validateDocument('settings', {}).value, ...settings });
  assert.throws(() => validateDocument('settings', { values: [{ ...value, archived: 1 }] }), withStatus(400));
  assert.throws(() => validateDocument('settings', { valueWeeks: { '2026-W48': 1 } }), withStatus(400));
});
