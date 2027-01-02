import { T } from './i18n';
import { dayStartOf, planningDay, planningNow } from '../../../server/src/planday.mjs';

// Dates are local calendar days written as YYYY-MM-DD. Weeks are ISO weeks (Monday first), quarters are calendar quarters.

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// The planning day can begin after midnight (Settings: the day starts at …): until then "today" is still the day before,
// and the clock reads past 24:00 on it. Set from the settings once they are loaded; 0 is midnight.
let dayStart = 0;
export const setDayStart = (m: number) => { dayStart = dayStartOf({ dayStart: m }); };
export const getDayStart = () => dayStart;

export const today = () => planningDay(new Date(), dayStart);

export function addDays(s: string, n: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** ISO week id, e.g. 2026-W43 */
type WeekStart = 1 | 0 | 6;
let firstWeekday: WeekStart = 1;
export const setWeekStart = (value: unknown) => { firstWeekday = value === 0 || value === 6 ? value : 1; };

export function weekOf(s: string, start: WeekStart = 1): string {
  if (start !== 1) {
    const offset = (parseISODate(s).getDay() - start + 7) % 7;
    return weekOf(addDays(s, -offset + (1 - start + 7) % 7));
  }
  const d = parseISODate(s);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day + 3); // Thursday of this week decides the year
  const year = d.getFullYear();
  const firstThursday = new Date(year, 0, 4);
  const fday = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - fday + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 864e5));
  return `${year}-W${pad(week)}`;
}

/** The Monday of an ISO week id */
export function weekStart(id: string, start: WeekStart = 1): string {
  const [y, w] = id.split('-W').map(Number);
  const jan4 = new Date(y, 0, 4);
  const day = (jan4.getDay() + 6) % 7;
  jan4.setDate(jan4.getDate() - day + (w - 1) * 7 - (1 - start + 7) % 7);
  return toISODate(jan4);
}

export const weekDays = (id: string, start: WeekStart = 1) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(id, start), i));
export const weekNumber = (id: string) => Number(id.split('-W')[1]);

export function addWeeks(id: string, n: number): string {
  return weekOf(addDays(weekStart(id), n * 7));
}

/** Quarter id, e.g. 2026-Q4 */
export function quarterOf(s: string): string {
  const d = parseISODate(s);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

export function quarterRange(id: string): [string, string] {
  const [y, q] = id.split('-Q').map(Number);
  const start = new Date(y, (q - 1) * 3, 1);
  const end = new Date(y, q * 3, 0);
  return [toISODate(start), toISODate(end)];
}

export function addQuarters(id: string, n: number): string {
  const [y, q] = id.split('-Q').map(Number);
  const idx = y * 4 + (q - 1) + n;
  return `${Math.floor(idx / 4)}-Q${(idx % 4) + 1}`;
}

/** The ISO weeks whose Thursday falls inside the quarter (a week belongs to one quarter). */
export function quarterWeeks(id: string): string[] {
  const [from, to] = quarterRange(id);
  const out: string[] = [];
  let w = weekOf(from);
  if (addDays(weekStart(w), 3) < from) w = addWeeks(w, 1);
  while (addDays(weekStart(w), 3) <= to) {
    out.push(w);
    w = addWeeks(w, 1);
  }
  return out;
}

// A formatter costs far more to make than to use, and a year of days asks for hundreds: one is kept per language and shape.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(o: Intl.DateTimeFormatOptions) {
  const { locale } = T(), key = locale + JSON.stringify(o);
  let f = formatters.get(key);
  if (!f) formatters.set(key, f = new Intl.DateTimeFormat(locale, o));
  return f;
}
export const fmtDay = (s: string, o: Intl.DateTimeFormatOptions) => o.day && (o.month === 'numeric' || o.month === '2-digit') ? numericDate(s) : written(parseISODate(s), o);
// format() throws on a date that is none; the text around it should still show
const written = (d: Date, o: Intl.DateTimeFormatOptions) => (Number.isNaN(d.getTime()) ? '—' : formatter(o).format(d));
export const longDate = (s: string) => fmtDay(s, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (s: string) => fmtDay(s, { day: 'numeric', month: 'short' });
export const weekdayShort = (s: string) => fmtDay(s, { weekday: 'short' });
export const weekdayLong = (s: string) => fmtDay(s, { weekday: 'long' });

export function rangeLabel(from: string, to: string): string {
  const a = parseISODate(from), b = parseISODate(to);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  const sameYear = a.getFullYear() === b.getFullYear();
  const left = a.toLocaleDateString(T().locale, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
  const right = b.toLocaleDateString(T().locale, { day: 'numeric', month: 'long', year: 'numeric' });
  return `${left}–${right}`;
}

type DateFormat = 'language' | 'dmy' | 'mdy' | 'iso';
let dateFormat: DateFormat = 'language';
export const setDateFormat = (value?: DateFormat) => { dateFormat = value ?? 'language'; };
/** Display only: document identifiers and input values remain ISO dates. */
export function numericDate(s: string): string {
  const [y,m,d] = s.split('-');
  if (dateFormat === 'dmy') return d+'.'+m+'.'+y;
  if (dateFormat === 'mdy') return m+'/'+d+'/'+y;
  if (dateFormat === 'iso') return s;
  return parseISODate(s).toLocaleDateString(T().locale);
}
type TimeFormat = '24h' | '12h';
let timeFormat: TimeFormat = '24h';
/** The clock every time in the app is shown on (Settings → Time format); stored times stay "HH:MM". */
export const setTimeFormat = (f: TimeFormat | undefined) => { timeFormat = f === '12h' ? '12h' : '24h'; };
export const getTimeFormat = () => timeFormat;

export const timeValue = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

/** Minutes since midnight -> 09:30, or 9:30 AM on the 12-hour clock. The one place a time is turned into text. */
export const clock = (m: number) => {
  const h = Math.floor(m / 60) % 24, r = m % 60;
  if (timeFormat === '24h') return timeValue(m);
  return `${h % 12 || 12}:${pad(r)} ${T().meridiem[h < 12 ? 0 : 1]}`;
};
/** The grid's hour labels: 09:00, or the compact 9 AM on the 12-hour clock where a gutter is narrow. */
export const clockHour = (m: number) => timeFormat === '24h' || m % 60 ? clock(m) : `${Math.floor(m / 60) % 12 || 12} ${T().meridiem[Math.floor(m / 60) % 24 < 12 ? 0 : 1]}`;
/** A stored "HH:MM" as shown; anything else comes back as it is. */
export const clockText = (hhmm: string) => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return m ? clock(Number(m[1]) * 60 + Number(m[2])) : hhmm;
};
/** The time of day of a moment, as shown. */
export const clockOf = (d: Date) => clock(d.getHours() * 60 + d.getMinutes());

/** A duration in minutes -> "3 h 30 m", "45 m", "0 m" (or "3 sa 30 dk" in Turkish) */
export function duration(m: number): string {
  const { hUnit, mUnit } = T();
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  if (!h) return `${r} ${mUnit}`;
  return r ? `${h} ${hUnit} ${r} ${mUnit}` : `${h} ${hUnit}`;
}

/** Minutes since the planning day's midnight (1440 and more after midnight, before the day starts). */
export const nowMinutes = () => planningNow(new Date(), dayStart);
/** A moment as minutes on the planning day's scale (a focus session at 02:00 drawn after 24:00). */
export const minutesOf = (d: Date) => planningNow(d, dayStart);

/** The hours a day's grid spans: the chosen ones, or all 24 from the day's start; today, after midnight, it runs on to the day start. */
export function gridHours(s: { wholeDay?: boolean; startHour: number; endHour: number }, _nowMin: number | null = null): [number, number] {
  const ds = dayStart / 60;
  if (s.wholeDay) return [ds, 24 + ds];
  return [s.startHour, ds > 0 ? Math.max(s.endHour, 24 + ds) : s.endHour];
}

/** Month id, e.g. 2026-10 */
export const monthOf = (s: string) => s.slice(0, 7);

export function addMonths(id: string, n: number): string {
  const [y, m] = id.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

export function monthRange(id: string): [string, string] {
  const [y, m] = id.split('-').map(Number);
  return [toISODate(new Date(y, m - 1, 1)), toISODate(new Date(y, m, 0))];
}

/** Every day of the month, in order */
export function monthDays(id: string): string[] {
  const [from, to] = monthRange(id);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const monthTitle = (id: string) => fmtDay(`${id}-01`, { month: 'long', year: 'numeric' });
export const monthName = (id: string) => fmtDay(`${id}-01`, { month: 'long' });
export const quarterMonths = (q: string) => {
  const [y, n] = q.split('-Q').map(Number);
  return [0, 1, 2].map((i) => `${y}-${pad((n - 1) * 3 + i + 1)}`);
};

/** Validate route identifiers before dated screens can access documents. */
export function canonicalDateId(section: string, id: string, now: string): string {
 // a plan can be for a day, a month, a quarter or a year as well as for a week: its shape says which
 if (section === 'plan') section = /^\d{4}-\d{2}-\d{2}$/.test(id) ? 'day' : /^\d{4}-\d{2}$/.test(id) ? 'month' : /^\d{4}-Q\d$/.test(id) ? 'quarter' : /^\d{4}$/.test(id) ? 'year' : 'week';
 const y = Number(id.slice(0,4)), validYear = y >= 1000 && y <= 9999;
 if (['day', 'agenda', 'shutdown'].includes(section)) {
  if (validYear && /^\d{4}-\d{2}-\d{2}$/.test(id)) {
   const [,m,d] = id.split('-').map(Number);
   if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return toISODate(parseISODate(id));
  }
  return now;
 }
 if (section === 'month' || section === 'habits') return validYear && /^\d{4}-(0[1-9]|1[0-2])$/.test(id) ? id : monthOf(now);
 if (section === 'year') return /^[1-9]\d{3}$/.test(id) ? id : now.slice(0,4);
 if (section === 'quarter') return validYear && /^\d{4}-Q[1-4]$/.test(id) ? id : quarterOf(now);
 return validYear && /^\d{4}-W\d{2}$/.test(id) && weekOf(weekStart(id)) === id ? id : displayWeekOf(now);
}

// Display weeks use the selected first day; document ids remain the ISO week of their Monday.
export const displayWeekOf = (date: string) => weekOf(date, firstWeekday);
export const displayWeekStart = (id: string) => weekStart(id, firstWeekday);
export const displayWeekDays = (id: string) => weekDays(id, firstWeekday);
/** A quarter's own weeks, and before and after them the ones it shares with its neighbours (each week is counted in one quarter). */
export function shownQuarterWeeks(id: string): string[] {
  const [from, to] = quarterRange(id);
  return [...new Set([displayWeekOf(from), ...quarterWeeks(id), displayWeekOf(to)])];
}
export function displayMonthWeeks(id: string): string[] {
  const [from, to] = monthRange(id), out: string[] = [];
  for (let w = displayWeekOf(from); displayWeekStart(w) <= to; w = addWeeks(w, 1)) out.push(w);
  return out;
}

/** "5 minutes ago", "yesterday", "in 2 hours"; `justNow` within a minute and a half. `lang` "tr…" or English. */
export function ago(at: string | number, lang: string, justNow: string) {
  const s = ((typeof at === 'number' ? at : Date.parse(at)) - Date.now()) / 1000;
  if (Math.abs(s) < 90) return justNow;
  const rtf = new Intl.RelativeTimeFormat(lang.startsWith('tr') ? 'tr' : 'en', { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86400], ['week', 604800]];
  let unit: Intl.RelativeTimeFormatUnit = 'minute', n = s / 60;
  for (const [u, sec] of steps) if (Math.abs(s) >= sec) { unit = u; n = s / sec; }
  return rtf.format(Math.round(n), unit);
}
