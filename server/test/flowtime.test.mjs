import test from 'node:test';
import assert from 'node:assert/strict';

// Mirrors flowtimeBreakMin in client/src/lib/focus.ts
function flowtimeBreakMin(elapsedMin, f = {}) {
  const pct = f?.flowBreakPct ?? 20;
  const min = f?.flowBreakMin ?? 5;
  const max = Math.max(min, f?.flowBreakMax ?? 20);
  return Math.max(min, Math.min(max, Math.round((elapsedMin * pct) / 100)));
}

test('flowtimeBreakMin defaults: 20% rounded to whole minutes, clamped to 5..20', () => {
  assert.equal(flowtimeBreakMin(1), 5);    // 0.2 -> 0 -> clamped to 5
  assert.equal(flowtimeBreakMin(10), 5);   // 2 -> clamped to 5
  assert.equal(flowtimeBreakMin(25), 5);   // 5 -> 5
  assert.equal(flowtimeBreakMin(30), 6);   // 6 -> 6
  assert.equal(flowtimeBreakMin(45), 9);   // 9 -> 9
  assert.equal(flowtimeBreakMin(48), 10);  // 9.6 -> 10
  assert.equal(flowtimeBreakMin(60), 12);  // 12 -> 12
  assert.equal(flowtimeBreakMin(100), 20); // 20 -> 20
  assert.equal(flowtimeBreakMin(180), 20); // 36 -> clamped to 20
});

test('flowtimeBreakMin respects custom percentage and bounds', () => {
  assert.equal(flowtimeBreakMin(40, { flowBreakPct: 25, flowBreakMin: 3, flowBreakMax: 30 }), 10);
  assert.equal(flowtimeBreakMin(5, { flowBreakPct: 10, flowBreakMin: 3, flowBreakMax: 15 }), 3);
  assert.equal(flowtimeBreakMin(120, { flowBreakPct: 25, flowBreakMin: 5, flowBreakMax: 25 }), 25);
  // max < min safely clamps to min
  assert.equal(flowtimeBreakMin(50, { flowBreakPct: 20, flowBreakMin: 12, flowBreakMax: 8 }), 12);
});
