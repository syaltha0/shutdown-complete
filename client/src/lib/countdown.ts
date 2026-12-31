/** `date` in another year; a 29 February comes back on the 28th when there is none. */
function inYear(date: string, y: number) {
  const day = `${String(y).padStart(4, '0')}${date.slice(4)}`;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return day.endsWith('-02-29') && !leap ? `${day.slice(0, -2)}28` : day;
}

/** The date a countdown is next at from `t` on: itself, or, for one that comes every year, its next return. */
export function nextCountdownDate(c: { date: string; yearly?: boolean }, t: string) {
  if (!c.yearly || c.date >= t) return c.date;
  const y = Number(t.slice(0, 4)), thisYear = inYear(c.date, y);
  return thisYear >= t ? thisYear : inYear(c.date, y + 1);
}

/** When a yearly countdown came last before its next return. */
export const lastCountdownDate = (date: string, next: string) => inYear(date, Number(next.slice(0, 4)) - 1);
