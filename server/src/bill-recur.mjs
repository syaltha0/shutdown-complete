// When a recurring bill falls due. Shared by the planner (client/src/lib/bills.ts) and the server's morning push,
// so both count the same dates. Dates are YYYY-MM-DD strings, reckoned in UTC so a time zone never shifts a day.

const dayMs = 86_400_000;
const monthSteps = { monthly: 1, quarterly: 3, yearly: 12 };
const asDate = (date) => new Date(`${date}T00:00:00Z`);
const asISO = (date) => date.toISOString().slice(0, 10);
const monthIndex = (date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

function onMonth(index, day) {
  const date = new Date(0);
  const year = Math.floor(index / 12);
  const month = index % 12;
  date.setUTCFullYear(year, month + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return asISO(date);
}

/** The same day `months` months on (or back), clamped to the end of a shorter month. */
export function addBillMonths(date, months) {
  const d = asDate(date);
  return onMonth(monthIndex(d) + months, d.getUTCDate());
}

export function addBillDays(date, days) {
  return asISO(new Date(asDate(date).getTime() + days * dayMs));
}

// The anchor is the first tracked due date. Clamp each month separately so a
// short month never changes the day used for the following occurrence.
export function occurrences(bill, from, to) {
  const start = from > bill.anchor ? from : bill.anchor;
  const end = bill.endsOn && bill.endsOn < to ? bill.endsOn : to;
  if (bill.archived || end < start) return [];

  const dates = [];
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

/** How many bills fall due on `date` and still need paying by hand (not paid yet, not on autopay). */
export function billsToPay(items, date) {
  return (Array.isArray(items) ? items : [])
    .filter((b) => b && typeof b.anchor === 'string' && !b.autopay && !(b.paid ?? []).includes(date) && occurrences(b, date, date).length > 0)
    .length;
}
