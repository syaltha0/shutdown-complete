// node tools/habits-perf.mjs [baseline checkout]
// Measure repeated views of the same year. The optional baseline must return the same results.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as current from '../client/src/lib/habits.ts';

const versions = { current };
if (process.argv[2]) {
  versions.baseline = await import(pathToFileURL(resolve(process.argv[2], 'client/src/lib/habits.ts')));
}
const today = '2027-01-02';
const dates = Array.from({ length: 365 }, (_, i) => current.shift(today, i - 364));
const docs = new Map(dates.map((d, i) => [d, { metrics: { h: i % 6 }, skippedHabits: i % 8 ? [] : ['h'] }]));
const daily = { kind: 'number', trackAsHabit: true, id: 'h', target: 3, frequency: { mode: 'daily' } };
const weekly = { ...daily, frequency: { mode: 'weekly', count: 3 } };
const monthly = { ...daily, frequency: { mode: 'monthly', count: 10 } };
const changed = {
  ...weekly, pauseRanges: [{ from: dates[62], to: dates[93] }],
  ruleHistory: Array.from({ length: 12 }, (_, i) => ({
    from: dates[30 * i + 6], frequency: { mode: 'weekly', count: 2 + i % 3 }, target: 1 + i % 5,
  })).reverse(),
};
const habits = [weekly, daily, monthly, changed];
const cases = {
  weeklyHeatmap: (lib, get) => lib.habitHeatmap(weekly, get, today, 0),
  changedHeatmap: (lib, get) => lib.habitHeatmap(changed, get, today, 6),
  twentySummaries: (lib, get) => Array.from({ length: 20 }, (_, i) => lib.habitStats(habits[i % habits.length], dates, get, today)),
  longestRuns: (lib, get) => habits.map(h => lib.habitLongest(h, dates, get, today)),
  chains: (lib, get) => habits.map(h => lib.habitChain(h, dates, get, today)),
};

const median = values => Number(values.sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(3));
const results = {};
for (const [name, run] of Object.entries(cases)) {
  const order = Object.keys(versions);
  const samples = Object.fromEntries(order.map(key => [key, { wall: [], cpu: [] }]));
  let expected;
  // Alternate order to share machine load. Discard the first two pairs for warm-up.
  for (let i = 0; i < 13; i++) {
    for (const key of order.reverse()) {
      const cpu = process.cpuUsage(), start = performance.now();
      const result = run(versions[key], date => docs.get(date));
      const elapsed = performance.now() - start, cost = process.cpuUsage(cpu);
      expected ??= result;
      assert.deepEqual(result, expected, name);
      if (i >= 2) {
        samples[key].wall.push(elapsed);
        samples[key].cpu.push((cost.user + cost.system) / 1000);
      }
    }
  }
  results[name] = Object.fromEntries(Object.entries(samples).map(([key, s]) => [
    key, { medianMs: median(s.wall), medianCpuMs: median(s.cpu) },
  ]));
}
console.log(JSON.stringify(results, null, 2));
