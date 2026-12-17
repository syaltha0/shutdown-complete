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

export interface BillsDoc {
  currency: string;
  items: Bill[];
}

export interface BillDue {
  bill: Bill;
  date: string;
}

const dayMs = 86_400_000;
const monthSteps = { monthly: 1, quarterly: 3, yearly: 12 };
const monthlyRates = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
const asISO = (date: Date) => date.toISOString().slice(0, 10);
const monthIndex = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

function onMonth(index: number, day: number) {
  const date = new Date(0);
  const year = Math.floor(index / 12);
  const month = index % 12;
  date.setUTCFullYear(year, month + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return asISO(date);
}

export function addBillDays(date: string, days: number) {
  return asISO(new Date(asDate(date).getTime() + days * dayMs));
}

// The anchor is the first tracked due date. Clamp each month separately so a
// short month never changes the day used for the following occurrence.
export function occurrences(bill: Bill, from: string, to: string): string[] {
  const start = from > bill.anchor ? from : bill.anchor;
  const end = bill.endsOn && bill.endsOn < to ? bill.endsOn : to;
  if (bill.archived || end < start) return [];

  const dates: string[] = [];
  const anchor = asDate(bill.anchor);
  if (bill.cycle === 'weekly') {
    const interval = 7 * dayMs;
    const first = anchor.getTime() + Math.ceil((asDate(start).getTime() - anchor.getTime()) / interval) * interval;
    const last = asDate(end).getTime();
    for (let day = first; day <= last; day += interval) dates.push(asISO(new Date(day)));
    return dates;
  }

  const step = monthSteps[bill.cycle];
  const base = monthIndex(anchor);
  const first = base + Math.ceil((monthIndex(asDate(start)) - base) / step) * step;
  const last = monthIndex(asDate(end));
  for (let month = first; month <= last; month += step) {
    const date = onMonth(month, anchor.getUTCDate());
    if (date >= start && date <= end) dates.push(date);
  }
  return dates;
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
  const date = asDate(today);
  return onMonth(monthIndex(date) - 18, date.getUTCDate());
}

export function trimPayments(items: Bill[], cutoff: string) {
  return items.map(bill => bill.paid.some(date => date < cutoff)
    ? { ...bill, paid: bill.paid.filter(date => date >= cutoff) }
    : bill);
}

export function parseBillAmount(input: string) {
  const value = input.trim();
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) return undefined;
  const amount = Number(value.replace(',', '.'));
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}

export const defaultBillCurrency = (locale: string) => new Intl.Locale(locale).language === 'tr' ? 'TRY' : 'EUR';

export const emptyBillsDoc = (locale: string): BillsDoc => ({ currency: defaultBillCurrency(locale), items: [] });
