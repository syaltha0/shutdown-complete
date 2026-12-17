// Types for bill-recur.mjs, which the planner imports too.
interface RecurringBill { anchor: string; cycle: 'weekly' | 'monthly' | 'quarterly' | 'yearly'; endsOn?: string; archived?: boolean; autopay?: boolean; paid?: string[] }
export function addBillMonths(date: string, months: number): string;
export function addBillDays(date: string, days: number): string;
export function occurrences(bill: RecurringBill, from: string, to: string): string[];
export function billsToPay(items: RecurringBill[] | undefined, date: string): number;
