import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['client/src/lib/undo.ts'], bundle: true, platform: 'node', format: 'esm', write: false, external: ['react'] });
const code = outputFiles[0].text.replace(/import .*?from "react";/, 'const useSyncExternalStore = () => {};');
const { backInPlace } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const rows = (s) => [...s].map((id) => ({ id }));
const put = (now, before, ids) => backInPlace(rows(now), rows(before), new Set(ids)).map((x) => x.id).join('');

test('what is put back stands where it stood, among what is there now', () => {
  assert.equal(put('bd', 'abcd', 'ac'), 'abcd');
  assert.equal(put('dbN', 'abcd', 'ac'), 'adbcN', 'reordered and added to meanwhile');
  assert.equal(put('', 'ab', 'ab'), 'ab');
  assert.equal(put('abcd', 'abcd', 'c'), 'abcd', 'already back');
});
