import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewDayOf } from '../src/weekly.mjs';

test('the review day is the chosen one, else the day before the week starts', () => {
  assert.equal(reviewDayOf({}), 0);                          // Monday start -> Sunday
  assert.equal(reviewDayOf({ weekStart: 1 }), 0);
  assert.equal(reviewDayOf({ weekStart: 0 }), 6);            // Sunday start -> Saturday
  assert.equal(reviewDayOf({ weekStart: 6 }), 5);            // Saturday start -> Friday
  assert.equal(reviewDayOf({ weekStart: 1, reviewDay: 3 }), 3);
  assert.equal(reviewDayOf({ weekStart: 1, reviewDay: 9 }), 0);
});
