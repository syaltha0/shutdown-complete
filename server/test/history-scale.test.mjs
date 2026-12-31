import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { withHistoryFixture, range, history } from './history-scale-fixture.mjs';

test('large history preserves complete scoped ranges and ordered Turkish search results', async () => {
  // Exact HTTP response digests captured before the optimization, including snippets and tie order (tasks of the lists
  // have since got links of their own).
  const expected = [
    [range, 'c9937da307bec135be1f2bcfa02864ee66c2811c66eaa767080bdcf665efeb61'],
    [history('sisli calisma'), '7c69f91d87fc11ccf164ec0d9e3b35debcd34f0e2e9b8d1fd93c9fee31fc6d31'],
    [history('sisli calisma', 1), '7275e39610e417d783ac7a2e6349dec4503ffcbf774f5c44eead5f65a0edc9e9'],
    [history('sisli calisma', 100), 'c52cf641d06ad131155a1a137177edaddae35d0cb33d36b424ea2efbe9b18d77'],
    [history('Iİıi'), '3b18f98ef2d9140ee697ccd93ac617ffef821691ad359c58ee781543c81c467b'],
    [history('alışMA'), '7c69f91d87fc11ccf164ec0d9e3b35debcd34f0e2e9b8d1fd93c9fee31fc6d31'],
    [history('sisli absent'), '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
  ];
  await withHistoryFixture(async request => {
    for (const [path, digest] of expected) {
      const [{ body }, probe] = await Promise.all([request(path), request('/api/doc/day:2025-12-31', 1)]);
      assert.equal(JSON.parse(probe.body).value.notes, 'Foreign account sentinel');
      assert.equal(createHash('sha256').update(String(body).replace(/"\/tasks\/all\?task=[^"]+"/g, '"/tasks"')).digest('hex'), digest, path);
    }
    assert.deepEqual(JSON.parse((await request(history('Foreign account sentinel'))).body), []);
    assert.deepEqual(JSON.parse((await request('/api/docs?from=day:2026-01-01&to=day:2026-12-31')).body), []);
    const { docs } = JSON.parse((await request('/api/export')).body);
    assert.deepEqual(docs.filter(doc => doc.key.startsWith('day:')), JSON.parse((await request(range)).body));
    assert.equal(docs.find(doc => doc.key === 'inbox').value.items.length, 5000);
  });
});
