// Neighbours make room for a block moved onto them (client/src/lib/layout.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoom } from '../../client/src/lib/layout.ts';

const b = (id, start, end, extra = {}) => ({ id, start, end, kind: 'deep', ...extra });
const mail = b('mail', 540, 570), draft = b('draft', 570, 690), over = b('over', 690, 720), lunch = b('lunch', 720, 780), call = b('call', 780, 840, { kind: 'meeting' });
const day = [mail, draft, over, lunch, call];
const move = (blocks, id, start, end, dayEnd = 1020) => Object.fromEntries([...makeRoom(blocks, { id, start, end }, dayEnd)].map(([k, v]) => [k, `${v.start}-${v.end}`]));

test('a small overlap shortens the neighbour and touches nothing else', () => {
  assert.deepEqual(move(day, 'mail', 550, 580), { draft: '580-690' });
  assert.deepEqual(move(day, 'lunch', 710, 770), { over: '690-710' });
});
test('a block that would be mostly covered moves into free time, taking along only what is in its way', () => {
  const free = [b('a', 540, 600), b('c', 600, 630), b('d', 640, 670), b('e', 800, 860)];
  assert.deepEqual(move(free, 'a', 595, 655), { c: '655-685', d: '685-715' });
});
test('appointments and calendar events keep their hour', () => {
  assert.deepEqual(move(day, 'lunch', 770, 830), {});
  assert.deepEqual(move([mail, b('ev', 570, 600, { source: {} })], 'mail', 560, 590), {});
  assert.deepEqual(move([b('a', 540, 570), b('c', 600, 630), b('m', 640, 700, { kind: 'meeting' })], 'a', 595, 625), {}, 'nor can one be pushed over an appointment');
});
test('no room before the day ends: they stay side by side', () => {
  assert.deepEqual(move([b('a', 540, 600), b('z', 960, 1020)], 'a', 940, 1000), {});
});
test('a pair that already overlapped is left alone; a block is never cut in two', () => {
  assert.deepEqual(move([b('a', 540, 600), b('c', 570, 660)], 'a', 545, 605), {});
  const split = move([b('a', 540, 555), b('long', 600, 780)], 'a', 660, 675);
  assert.deepEqual(split, { long: '675-855' });
});
test('whatever the move, nobody is lost, inverted, out of the day or newly on top of another', () => {
  let seed = 7; const rnd = (n) => (seed = seed * 1103515245 + 12345 & 0x7fffffff) % n;
  for (let i = 0; i < 4000; i++) {
    const blocks = []; let at = 480;
    for (let k = 0; at < 1080 && k < 9; k++) { at += rnd(4) * 15; const end = Math.min(1080, at + 15 + rnd(8) * 15); if (end > at) blocks.push(b('b' + k, at, end, rnd(5) ? {} : { kind: 'meeting' })); at = end; }
    const held = blocks[rnd(blocks.length)], length = held.end - held.start, start = 480 + rnd(Math.floor((1080 - 480 - length) / 5) + 1) * 5;
    const changes = makeRoom(blocks, { id: held.id, start, end: start + length }, 1080);
    const after = blocks.map((x) => (x.id === held.id ? { ...x, start, end: start + length } : { ...x, ...changes.get(x.id) }));
    for (const x of after) assert.ok(x.end - x.start >= 15 && x.start >= 480 && x.end <= 1080, JSON.stringify({ blocks, held, start, x }));
    for (const [id] of changes) assert.notEqual(blocks.find((x) => x.id === id).kind, 'meeting');
    for (const x of after) for (const y of after) if (x.id < y.id && x.id !== held.id && y.id !== held.id) assert.ok(x.end <= y.start || y.end <= x.start, 'neighbours clash ' + JSON.stringify({ blocks, held, start, after }));
  }
});
