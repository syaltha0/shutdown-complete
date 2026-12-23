// The example day offered on the first days of a new planner (client/src/lib/starterDay.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['client/src/lib/starterDay.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const { starterBlocks, starterOffered } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const words = { study: 'Study', focus: 'Focus', project: 'Project', home: 'Home', small: 'Small', meal: 'Meal' };
const plan = (uses, from, to) => starterBlocks({ uses, from, to, words });
const line = (blocks) => blocks.map((b) => `${b.start}-${b.end} ${b.label}`).join(', ');

test('a morning start: hard first, a pause, something smaller, a meal, once more', () => {
  assert.equal(line(plan(['school'], 540, 1020)), '540-630 Study, 645-705 Small, 720-765 Meal, 765-825 Study');
  assert.equal(line(plan(['work', 'projects'], 560, 1020)), '570-660 Focus, 675-735 Project, 750-795 Meal, 795-855 Focus');
});
test('it keeps to the hours that are left and never overlaps', () => {
  for (const uses of [[], ['personal'], ['school', 'work', 'personal', 'projects']]) for (let from = 0; from < 1440; from += 7) for (const to of [600, 1020, 1320, 1440]) {
    const blocks = plan(uses, from, to);
    blocks.forEach((b, i) => { assert.ok(b.start >= from && b.end <= to && b.label && b.start % 15 === 0, `${from}-${to}: ${line(blocks)}`); if (i) assert.ok(b.start >= blocks[i - 1].end); });
    assert.ok(blocks.filter((b) => b.label === 'Meal').length <= 1);
  }
  assert.deepEqual(plan(['work'], 1000, 1020), []);
});
test('offered only in the first days, never to an account without a setup date or with templates', () => {
  assert.equal(starterOffered({ setupAt: '2026-12-20' }, '2026-12-22', '2026-12-22'), true);
  assert.equal(starterOffered({ setupAt: '2026-12-20' }, '2026-12-24', '2026-12-24'), false);
  assert.equal(starterOffered({ setupAt: '2026-12-20' }, '2026-12-21', '2026-12-22'), false);
  assert.equal(starterOffered({}, '2026-12-22', '2026-12-22'), false);
  assert.equal(starterOffered({ setupAt: '2026-12-22', templates: [{ id: 't' }] }, '2026-12-22', '2026-12-22'), false);
});
