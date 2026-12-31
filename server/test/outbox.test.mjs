import test from 'node:test';
import assert from 'node:assert/strict';
import { openOutbox } from '../../client/src/lib/outbox.ts';

test('a damaged offline entry does not hide later writes when IndexedDB is unavailable', async () => {
  const valid = JSON.stringify({ key: 'day:2026-12-30', version: 1, value: { notes: 'Offline' } });
  const entries = new Map([
    ['sc-outbox:a:write:1', '{'],
    ['sc-outbox:a:write:bad', '{}'],
    ['sc-outbox:a:write:deleted', 'null'],
    ['sc-outbox:b:write:2', valid],
    ['sc-outbox:a:write:3', valid],
  ]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    length: entries.size, key: i => [...entries.keys()][i], getItem: key => entries.get(key),
  } });
  try {
    assert.deepEqual(await openOutbox('a'), [{ ...JSON.parse(valid), owner: 'a', id: 'sc-outbox:a:write:3' }]);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
