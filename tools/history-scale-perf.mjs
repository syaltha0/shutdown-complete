import { createHash } from 'node:crypto';
import { withHistoryFixture, range, history, queries } from '../server/test/history-scale-fixture.mjs';

// Optionally pass the path to another checkout with dependencies installed to measure that revision.
await withHistoryFixture(async (request, plans) => {
  const unrelated = '/api/doc/day:2025-12-31';
  const p95 = samples => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1].toFixed(2);
  const output = { plans, equivalence: {} };
  for (const path of [range, ...queries.flatMap(q => [history(q), history(q, 1), history(q, 100)])]) {
    const { body } = await request(path);
    output.equivalence[path] = { bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
  }
  for (const [name, path] of Object.entries({ idle: unrelated, range, search: history(queries[0]) })) {
    const main = [], other = [];
    let bytes;
    for (let i = 0; i < 70; i++) {
      const first = request(path, name === 'idle' ? 1 : 0);
      const second = name === 'idle' ? null : request(unrelated, 1);
      const [result, probe] = await Promise.all([first, second]);
      bytes = result.body.length;
      if (i >= 10) {
        main.push(result.ms);
        if (probe) other.push(probe.ms);
      }
    }
    output[name] = { bytes, p95Ms: p95(main), ...(other.length ? { concurrentP95Ms: p95(other) } : {}) };
  }
  console.log(JSON.stringify(output, null, 2));
}, process.argv[2]);
