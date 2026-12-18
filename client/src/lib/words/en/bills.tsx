// Bills, payments, and due dates.

export const bills = {
  bills: {
    morningPush: { one: 'One bill to pay today.', many: '{n} bills to pay today.' },
    title: 'Bills & subscriptions', empty: 'Add a recurring bill or subscription to track what you owe.',
    add: 'Add', addFirst: 'Add your first bill', addBill: 'Add a bill', editBill: 'Edit bill',
    remaining: 'Still to pay this month', paidMonth: 'Paid this month',
    monthlySubscriptions: 'Monthly subscription cost', yearly: 'Estimated yearly total',
    thisMonth: 'This month', monthSchedule: 'Monthly schedule', previousMonth: 'Previous month', nextMonth: 'Next month',
    upcoming: 'Next 30 days', all: 'All bills', noMonth: 'No bills due this month.', noUpcoming: 'Nothing due in the next 30 days.',
    dueTotal: (amount: string) => `${amount} due in total`,
    monthSummary: (amount: string, paid: number, count: number) => `${amount} in total · ${paid} of ${count} paid`,
    paid: 'Paid', paidFor: (name: string, date: string) => `Paid: ${name}, ${date}`,
    markPaid: 'Mark paid', markPaidFor: (name: string, date: string) => `Mark paid: ${name}, ${date}`,
    autopay: 'Autopay', autopaid: 'Paid automatically', overdue: 'Overdue payments',
    historyLimit: 'Payment history is kept for 18 months.',
    name: 'Name', nameRequired: 'Enter a name.', amount: (code: string) => `Amount (${code})`,
    invalidAmount: 'Enter a valid amount using a dot or comma for decimals.',
    kind: 'Type', kinds: { bill: 'Bill', subscription: 'Subscription' },
    cycle: 'Frequency', cycles: { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' },
    nextDue: 'Next due date', endsOn: 'End date (optional)', note: 'Note (optional)',
    currency: 'Currency', currencyHelp: 'Changes the displayed currency for all amounts.',
    save: 'Save', edit: 'Edit', archive: 'Archive', restore: 'Restore', archived: 'Archived', ended: 'Ended',
    delete: 'Delete', deleteQuestion: 'Delete this bill?', deleteMessage: (name: string) => `${name} and its payment history will be removed.`,
    actionFor: (action: string, name: string) => `${action}: ${name}`,
    loadError: 'Could not load bills.',
  },
};
