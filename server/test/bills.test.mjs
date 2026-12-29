import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultBillCurrency, dueIn, dueTotals, isOverdue, isPaid, monthlyEquivalent, occurrences,
  parseBillAmount, paymentCutoff, paymentPreview, recurringTotals, trimPayments,
} from '../../client/src/lib/bills.ts';

const bill = (fields = {}) => ({
  id: 'rent', name: 'Rent', amount: 120, cycle: 'monthly', anchor: '2026-01-31', kind: 'bill', paid: [], ...fields,
});

test('monthly dates clamp shorter months and return to the original day', () => {
  assert.deepEqual(occurrences(bill(), '2026-01-01', '2026-04-30'),
    ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepEqual(occurrences(bill({ anchor: '2024-01-31' }), '2024-02-01', '2024-02-29'), ['2024-02-29']);
  assert.deepEqual(occurrences(bill(), '2026-02-01', '2026-02-27'), []);
});

test('quarterly and yearly dates stay aligned with the original month', () => {
  assert.deepEqual(occurrences(bill({ cycle: 'quarterly' }), '2026-02-01', '2027-01-31'),
    ['2026-04-30', '2026-07-31', '2026-10-31', '2027-01-31']);
  assert.deepEqual(occurrences(bill({ cycle: 'yearly', anchor: '2024-02-29' }), '2026-01-01', '2028-12-31'),
    ['2026-02-28', '2027-02-28', '2028-02-29']);
});

test('weekly dates are seven calendar days apart and respect inclusive bounds and end dates', () => {
  const weekly = bill({ cycle: 'weekly', anchor: '2026-03-01', endsOn: '2026-03-29' });
  assert.deepEqual(occurrences(weekly, '2026-03-19', '2026-04-30'), ['2026-03-22', '2026-03-29']);
  assert.deepEqual(occurrences(weekly, '2026-02-01', '2026-03-01'), ['2026-03-01']);
  assert.deepEqual(occurrences({ ...weekly, archived: true }, '2026-03-01', '2026-03-29'), []);
});

test('overdue requires a past due date and no manual or automatic payment', () => {
  const today = '2026-02-28';
  const past = { bill: bill(), date: '2026-01-31' };
  assert.equal(isOverdue(past, today), true);
  assert.equal(isOverdue({ ...past, date: today }, today), false);
  const auto = { ...past, bill: bill({ autopay: true }) };
  assert.equal(isPaid(auto, today), true);
  assert.equal(isPaid({ ...auto, date: today }, today), false);
  assert.equal(isOverdue(auto, today), false);
  assert.equal(isOverdue({ ...past, bill: bill({ paid: [past.date] }) }, today), false);
});

test('sums each occurrence in the month separately and includes manual and automatic payments', () => {
  const items = [
    bill({ amount: 10, cycle: 'weekly', anchor: '2026-02-01', paid: ['2026-02-08'] }),
    bill({ amount: 20, anchor: '2026-02-14', autopay: true }),
    bill({ amount: 15, anchor: '2026-02-20' }),
    bill({ anchor: '2026-02-01', archived: true }),
  ];
  const rows = dueIn(items, '2026-02-01', '2026-02-28');
  assert.deepEqual(rows.map(row => row.date),
    ['2026-02-01', '2026-02-08', '2026-02-14', '2026-02-15', '2026-02-20', '2026-02-22']);
  assert.deepEqual(dueTotals(rows, '2026-02-15'), { due: 75, paid: 30, remaining: 45 });
});

test('normalizes costs across cycles and excludes archived and ended bills from recurring totals', () => {
  assert.equal(monthlyEquivalent(bill({ amount: 12, cycle: 'weekly' })), 52);
  assert.equal(monthlyEquivalent(bill()), 120);
  assert.equal(monthlyEquivalent(bill({ cycle: 'quarterly' })), 40);
  assert.equal(monthlyEquivalent(bill({ cycle: 'yearly' })), 10);
  assert.deepEqual(recurringTotals([
    bill(), bill({ cycle: 'yearly', kind: 'subscription' }),
    bill({ archived: true }), bill({ endsOn: '2026-02-10', kind: 'subscription' }),
  ], '2026-02-15'), { yearly: 1560, monthlySubscriptions: 10 });
});

test('keeps due dates from the most recent 18 months', () => {
  const cutoff = paymentCutoff('2026-08-31');
  assert.equal(cutoff, '2025-02-28');
  const item = bill({ paid: ['2025-02-27', cutoff, '2026-07-31'] });
  assert.deepEqual(trimPayments([item], cutoff)[0].paid, [cutoff, '2026-07-31']);
  assert.equal(item.paid.length, 3);
});

test('accepts decimal comma and decimal point and defaults currency from the app locale', () => {
  for (const input of ['100,50', ' 100.50 ']) assert.equal(parseBillAmount(input), 100.5);
  for (const input of ['1.250', '1,250', '1 250', '1250']) assert.equal(parseBillAmount(input), 1250, input);
  for (const input of ['1.250,50', '1,250.50', '1\u00a0250,5']) assert.equal(parseBillAmount(input), 1250.5, input);
  assert.deepEqual(['1.234.567', '0.500', '0,125', '12,5', '1250.125', '.5'].map(parseBillAmount), [1234567, 0.5, 0.125, 12.5, 1250.125, 0.5]);
  for (const input of ['1.25.0', '1.250.5', '1,250,50', '1.250,', '', '-1', '1,2.3', '1e2', 'NaN']) assert.equal(parseBillAmount(input), undefined);
  assert.equal(defaultBillCurrency('tr-TR'), 'TRY');
  assert.equal(defaultBillCurrency('en-GB'), 'EUR');
});

test('preview covers three upcoming annual dates and respects the end date', () => {
  const annual = bill({ anchor: '2024-02-29', cycle: 'yearly' });
  assert.deepEqual(paymentPreview(annual, '2026-05-15'), ['2027-02-28', '2028-02-29', '2029-02-28']);
  assert.deepEqual(paymentPreview({ ...annual, endsOn: '2028-02-29' }, '2026-05-15'), ['2027-02-28', '2028-02-29']);
  assert.deepEqual(paymentPreview(bill({ anchor: '9999-12-31' }), '2026-05-15'), ['9999-12-31']);
});
