import test from 'node:test';
import assert from 'node:assert/strict';
import { lastCountdownDate, nextCountdownDate } from '../../client/src/lib/countdown.ts';

const next = (date, t, yearly = true) => nextCountdownDate({ date, yearly }, t);

test('a yearly date rolls on to its next return, any other stays where it is', () => {
  assert.equal(next('2020-05-04', '2026-05-04'), '2026-05-04');
  assert.equal(next('2020-05-04', '2026-05-05'), '2027-05-04');
  assert.equal(next('2020-01-02', '2026-12-29'), '2027-01-02');
  assert.equal(next('2028-01-02', '2026-12-29'), '2028-01-02'); // not before its first time
  assert.equal(next('2020-05-04', '2026-05-05', false), '2020-05-04');
});

test('a 29 February comes back on the 28th when there is none', () => {
  assert.equal(next('2004-02-29', '2026-12-29'), '2027-02-28');
  assert.equal(next('2004-02-29', '2027-02-28'), '2027-02-28');
  assert.equal(next('2004-02-29', '2027-03-01'), '2028-02-29');
  assert.equal(next('2004-02-29', '2100-01-01'), '2100-02-28');
  assert.equal(lastCountdownDate('2004-02-29', '2028-02-29'), '2027-02-28');
  assert.equal(lastCountdownDate('2004-02-29', '2029-02-28'), '2028-02-29');
});
