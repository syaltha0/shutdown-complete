import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['client/src/lib/intoLists.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
globalThis.document ??= { documentElement: {} };
const { intoLists } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const today = new Date(), iso = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const own = { id: 'water', text: 'Water', done: false, due: iso(0), repeat: { every: 3, unit: 'day' }, doneCount: 2, lastDone: iso(-3), steps: [{ id: 's', text: 'Can', done: false }] };
const copy = { id: 'copy', text: 'Water', done: false, due: iso(0), steps: own.steps, plannedRepeat: { id: 'water', due: iso(0), doneCount: 2 } };
const inbox = { items: [own] };

test('a day\'s copy of a repeating task goes back without becoming a second task', () => {
  assert.deepEqual(intoLists(inbox, [copy], [], 'list').inbox.items, [own]);
  assert.deepEqual(intoLists(inbox, [copy], [], 'someday').inbox.items, [{ ...own, someday: true }]);
  // let go, it moves on, and is not counted as done
  const [next, ...more] = intoLists(inbox, [copy], [], 'drop').inbox.items;
  assert.equal(more.length, 0);
  assert.deepEqual([next.due, next.doneCount, next.lastDone, next.cancelled], [iso(3), 2, iso(-3), undefined]);
  const deleted = intoLists(inbox, [], [copy]).inbox;
  assert.deepEqual([deleted.items[0].due, deleted.trash], [iso(3), []]);
});

test('what was decided of one put off too often is written on the task itself', () => {
  assert.equal(intoLists(inbox, [{ ...copy, due: iso(5) }]).inbox.items[0].due, iso(5));
  assert.equal(intoLists(inbox, [{ ...copy, due: undefined }]).inbox.items[0].due, iso(0));
  assert.deepEqual(intoLists(inbox, [{ ...copy, steps: [...own.steps, { id: 'n', text: 'Hose', done: false }] }]).inbox.items[0].steps.map((s) => s.text), ['Can', 'Hose']);
});

test('one that moved on since, or whose task is gone, and a plain task', () => {
  const moved = { items: [{ ...own, due: iso(6) }] };
  assert.deepEqual(intoLists(moved, [copy], [], 'drop').inbox.items, moved.items);
  const alone = intoLists({ items: [] }, [copy], [], 'list').inbox.items;
  assert.deepEqual([alone.length, alone[0].id, alone[0].plannedRepeat, alone[0].due], [1, 'copy', undefined, undefined]);
  const plain = { id: 'p', text: 'Plain', done: false, due: iso(0) };
  assert.deepEqual(intoLists(inbox, [plain], [], 'drop').inbox.items[1], { ...plain, doneAt: undefined, cancelled: true });
  assert.equal(intoLists(inbox, [], [plain]).inbox.trash[0].item.id, 'p');
});
