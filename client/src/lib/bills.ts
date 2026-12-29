import { addBillDays, addBillMonths, occurrences } from '../../../server/src/bill-recur.mjs';

export type BillCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type BillKind = 'bill' | 'subscription';

export interface Bill {
  id: string;
  name: string;
  amount: number;
  cycle: BillCycle;
  anchor: string;
  kind: BillKind;
  autopay?: boolean;
  note?: string;
  endsOn?: string;
  paid: string[];
  archived?: boolean;
}

export { addBillDays, occurrences };

export interface BillsDoc {
  currency: string;
  items: Bill[];
}

export interface BillDue {
  bill: Bill;
  date: string;
}

const monthlyRates = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

/** Allow three complete cycles even if the next due date is nearly a full cycle away. */
export function paymentPreview(bill: Pick<Bill, 'anchor' | 'cycle' | 'endsOn'>, today: string) {
  const from = bill.anchor > today ? bill.anchor : today;
  const months = { weekly: 1, monthly: 3, quarterly: 9, yearly: 36 }[bill.cycle];
  const until = from >= '9997-01-01' ? '9999-12-31' : addBillMonths(from, months);
  return occurrences(bill, from, until).slice(0, 3);
}

export function dueIn(items: Bill[], from: string, to: string): BillDue[] {
  return items.flatMap(bill => occurrences(bill, from, to).map(date => ({ bill, date })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.bill.name.localeCompare(b.bill.name));
}

export const isAutopaid = ({ bill, date }: BillDue, today: string) => !!bill.autopay && date < today;
export const isPaid = (due: BillDue, today: string) => due.bill.paid.includes(due.date) || isAutopaid(due, today);
export const isOverdue = (due: BillDue, today: string) => due.date < today && !isPaid(due, today);
export const monthlyEquivalent = (bill: Bill) => bill.amount * monthlyRates[bill.cycle];

export function dueTotals(due: BillDue[], today: string) {
  const totals = { due: 0, paid: 0, remaining: 0 };
  for (const item of due) {
    totals.due += item.bill.amount;
    totals[isPaid(item, today) ? 'paid' : 'remaining'] += item.bill.amount;
  }
  return totals;
}

export function recurringTotals(items: Bill[], today: string) {
  let yearly = 0;
  let monthlySubscriptions = 0;
  for (const bill of items) {
    if (bill.archived || (bill.endsOn && bill.endsOn < today)) continue;
    const monthly = monthlyEquivalent(bill);
    yearly += monthly * 12;
    if (bill.kind === 'subscription') monthlySubscriptions += monthly;
  }
  return { yearly, monthlySubscriptions };
}

export function paymentCutoff(today: string) {
  return addBillMonths(today, -18);
}

export function trimPayments(items: Bill[], cutoff: string) {
  return items.map(bill => bill.paid.some(date => date < cutoff)
    ? { ...bill, paid: bill.paid.filter(date => date >= cutoff) }
    : bill);
}

/** An amount as it is typed: "1250,50", "1250.5", and with its thousands apart "1.250", "1,250.50", "1 250". Money has no
 *  three decimals, so a mark before exactly three digits sets thousands apart, whichever mark a language uses. */
export function parseBillAmount(input: string) {
  let value = input.trim().replace(/(?<=\d)[ \u00a0\u202f](?=\d{3})/g, '');
  const grouped = /^([1-9]\d{0,2}(?:([.,])\d{3})(?:\2\d{3})*)((?!\2)[.,]\d+)?$/.exec(value);
  if (grouped) value = grouped[1].replaceAll(grouped[2], '') + (grouped[3] ?? '');
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) return undefined;
  const amount = Number(value.replace(',', '.'));
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}

export const defaultBillCurrency = (locale: string) => new Intl.Locale(locale).language === 'tr' ? 'TRY' : 'EUR';

export const emptyBillsDoc = (locale: string): BillsDoc => ({ currency: defaultBillCurrency(locale), items: [] });
