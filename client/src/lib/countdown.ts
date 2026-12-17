import { today } from './dates';

/** The date a countdown is next at: itself, or, for one that comes every year, its next return. */
export function nextCountdownDate(c: { date: string; yearly?: boolean }, t = today()) {
  if (!c.yearly || c.date >= t) return c.date;
  const [, m, d] = c.date.split('-');
  const y = Number(t.slice(0, 4));
  const thisYear = `${y}-${m}-${d}`;
  return thisYear >= t ? thisYear : `${y + 1}-${m}-${d}`;
}
