import type { DayDoc, MetricDef } from './model.ts';
import { planned, habitState, ruleAt, isAvoid, isHabit, habitDue } from '../../../server/src/habit-rules.mjs';
export { planned, habitState, isHabit, isAvoid, reminderTimes, habitDue } from '../../../server/src/habit-rules.mjs';

export function shift(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
const monday = (date: string) => shift(date, -weekday(date));
export function cycleHabit(h: MetricDef, doc: DayDoc): DayDoc {
  const state = habitState(h, doc);
  return { ...doc, metrics: { ...doc.metrics, [h.id]: state === 'empty' }, skippedHabits: [...(doc.skippedHabits ?? []).filter(id => id !== h.id), ...(state === 'done' ? [h.id] : [])] };
}
type ReadDay = (date: string) => DayDoc | null | undefined;
type Frequency = NonNullable<MetricDef['frequency']>;

/** A quota applies to the entire period, including dates outside the displayed range.
 * Future opportunities still count toward the target, but only past skips reduce it. */
function quotaStats(h: MetricDef, first: string, f: Frequency, get: ReadDay, today: string) {
  const length = f.mode === 'monthly' ? new Date(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0).getDate() : 7;
  let available = 0, done = 0, date = first;
  for (let i = 0; i < length; i++) {
    date = i ? shift(first, i) : first;
    if (!planned(h, date)) continue;
    if (h.ruleHistory?.length) {
      const effective = ruleAt(h, date).frequency;
      if (effective?.mode !== f.mode || effective.count !== f.count) continue;
    }
    const state = date <= today ? habitState(h, get(date), date) : 'empty';
    if (state !== 'skipped') available++;
    if (state === 'done') done++;
  }
  const target = Math.min(Math.max(1, f.count ?? 1), available);
  return { done: Math.min(done, target), target, last: date };
}

export function habitStats(h: MetricDef, dates: string[], get: ReadDay, today: string) {
  const seen = new Set<string>();
  let done = 0, total = 0, streak = 0;
  let weekStart = '', weekEnd = '';
  for (const date of dates) {
    if (date > today || !planned(h, date)) continue;
    const f = ruleAt(h, date).frequency;
    if (f?.mode === 'weekly' || f?.mode === 'monthly') {
      if (f.mode === 'weekly' && (date < weekStart || date > weekEnd)) {
        weekStart = monday(date);
        weekEnd = shift(weekStart, 6);
      }
      const first = f.mode === 'weekly' ? weekStart : date.slice(0, 7) + '-01';
      // A rule change can split a week or month into distinct quotas.
      const key = h.ruleHistory?.length ? `${first}:${JSON.stringify(f)}` : first;
      if (seen.has(key)) continue;
      seen.add(key);
      const unit = quotaStats(h, first, f, get, today);
      if (!unit.target) continue;
      total += unit.target;
      done += unit.done;
      if (unit.done >= unit.target) streak++;
      else if (unit.last < today) streak = 0;
    } else {
      if (seen.has(date)) continue;
      seen.add(date);
      const doc = get(date);
      if (habitState(h, doc) === 'skipped') continue;
      total++;
      if (habitState(h, doc, date) === 'done') { done++; streak++; }
      else if (date < today) streak = 0;
    }
  }
  return { done, total, streak, rate: total ? done / total : 0 };
}

/** Exactly 52 display weeks ending in the reference date's week.
 * Binary completions use full ink; the weekly completion fraction supplies four tones.
 * Skipped and unplanned dates never receive a completion tone. */
export function habitHeatmap(h: MetricDef, get: (date: string) => DayDoc | null | undefined, end: string, startDay: 1 | 0 | 6 = 1) {
  const start = shift(end, -(new Date(end + "T12:00:00Z").getUTCDay() - startDay + 7) % 7 - 51 * 7);
  // Quotas always follow ISO weeks, even when a display column starts on Saturday or Sunday.
  const levels = new Map<string, number>();
  const levelFor = (date: string) => {
    if (h.frequency?.mode !== 'weekly') return 4;
    const first = monday(date);
    let level = levels.get(first);
    if (level === undefined) {
      const dates = Array.from({length: 7}, (_, i) => shift(first, i));
      level = Math.max(1, Math.ceil(habitStats(h, dates, get, end).rate * 4));
      levels.set(first, level);
    }
    return level;
  };
  return Array.from({ length: 364 }, (_, i) => {
    const date = shift(start, i), eligible = planned(h, date);
    const doc = eligible ? get(date) : undefined;
    const state = eligible ? habitState(h, doc, date) : 'unavailable';
    const week = Math.floor(i / 7), day = i % 7;
    const level = date <= end && state === 'done' ? levelFor(date) : 0;
    const partial = h.kind === 'number' && date <= end && state === 'empty' && Number(doc?.metrics[h.id]) > 0;
    return { date, week, day, state, level, partial };
  });
}

/** The longest run in the supplied history, using the same units and skip rules as current runs. */
export function habitLongest(h: MetricDef, dates: string[], get: (date: string) => DayDoc | null | undefined, today: string) {
  const weekly = h.frequency?.mode === 'weekly', monthly = h.frequency?.mode === 'monthly';
  const units = [...new Set(dates.filter(d => d <= today && planned(h, d)).map(d => monthly ? d.slice(0,7)+'-01' : weekly ? monday(d) : d))].sort();
  let longest = 0, run = 0;
  for (const date of units) {
    const ds = weekly || monthly ? Array.from({length: monthly ? new Date(Number(date.slice(0,4)),Number(date.slice(5,7)),0).getDate() : 7}, (_, i) => shift(date, i)) : [date];
    const s = habitStats(h, ds, get, today);
    if (!s.total) continue;
    if (s.done >= s.total) longest = Math.max(longest, ++run);
    else if (weekly ? shift(date, 6) < today : date < today) run = 0;
  }
  return longest;
}

export const SLOTS = ['morning', 'noon', 'evening'] as const;
export type Slot = typeof SLOTS[number];
/** The one short line a card shows for a habit's cue: what it follows and its smallest step ("After coffee · 1 page"). */
export const cueLine = (h: MetricDef) => [h.after, h.smallest].map(x => x?.trim()).filter(Boolean).join(' · ');

/** Habits that count toward today: done today, or still open (planned, not skipped, quota not yet met). The page, the Overview card, the closing card and the reminders all use this one rule. */
export function habitsToday(habits: MetricDef[], date: string, get: (date: string) => DayDoc | null | undefined) {
  const list = habits.filter(h => isHabit(h) && !h.archived && planned(h, date) && (habitState(h, get(date), date) === 'done' || habitDue(h, date, get)));
  return { list, done: list.filter(h => habitState(h, get(date), date) === 'done').length, open: list.filter(h => habitDue(h, date, get)) };
}

/** What a percentage was made of: days in the period that were left out of it, and why. */
export function habitWindow(h: MetricDef, dates: string[], get: (date: string) => DayDoc | null | undefined, today: string) {
  const past = dates.filter(d => d <= today);
  const notPlanned = past.filter(d => !planned(h, d)).length;
  const skipped = past.filter(d => planned(h, d) && habitState(h, get(d), d) === 'skipped').length;
  return { days: past.length, notPlanned, skipped };
}

/** Completed days in the given history, and whether this week is the best one in it (needs two completions and an earlier week to compare with). */
export function habitMilestones(h: MetricDef, dates: string[], get: (date: string) => DayDoc | null | undefined, today: string) {
  const weeks = new Map<string, number>();
  let total = 0;
  for (const d of dates) {
    if (d > today || !planned(h, d) || habitState(h, get(d), d) !== 'done') continue;
    total++;
    weeks.set(monday(d), (weeks.get(monday(d)) ?? 0) + 1);
  }
  const current = weeks.get(monday(today)) ?? 0;
  const earlier = [...weeks].filter(([w]) => w !== monday(today)).map(([, n]) => n);
  return { total, bestWeek: current >= 2 && earlier.length > 0 && current >= Math.max(...earlier) };
}

const scheduleCode = (h: MetricDef, date: string) => {
  const f = ruleAt(h, date).frequency;
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  return !f || f.mode === 'daily' ? 'daily' : f.mode === 'days' ? 'days:' + (f.days ?? []).map(i => names[i]).join('+') : `${f.mode}:${f.count ?? 1}`;
};
/** Spreadsheet programs run a cell that starts with = + - @ as a formula: text is marked as text so a note cannot do that. */
const csvText = (v: unknown) => {
  const s = String(v ?? '').replace(/\r\n?/g, '\n');
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};
const CSV_HEAD = ['habit_id', 'habit', 'direction', 'date', 'status', 'value', 'unit', 'target', 'schedule', 'note', 'archived'];
/** One row per habit and day from `from` to `to` that was planned or has a record. status: done, skipped, over_limit (an amount past its limit), not_logged (planned, nothing recorded: never counted as success) or not_planned (a record on a day off). */
export function habitsCsv(habits: MetricDef[], from: string, to: string, get: (date: string) => DayDoc | null | undefined, today: string) {
  const rows: string[] = [CSV_HEAD.join(',')];
  for (let d = from, n = 0; d <= to && n < 3700; d = shift(d, 1), n++) {
    for (const h of habits) {
      const doc = get(d), raw = doc?.metrics?.[h.id], note = doc?.habitNotes?.[h.id] ?? '', skipped = !!doc?.skippedHabits?.includes(h.id);
      const plan = planned(h, d), logged = raw !== undefined || skipped || !!note;
      if (d > today && !logged) continue;
      if (!plan && !logged) continue;
      const state = habitState(h, doc, d);
      const status = state === 'done' ? 'done' : state === 'skipped' ? 'skipped' : !plan ? 'not_planned' : h.kind === 'number' && isAvoid(h) && typeof raw === 'number' ? 'over_limit' : 'not_logged';
      const value = typeof raw === 'number' ? raw : raw === true ? 1 : raw === false && !skipped ? 0 : '';
      rows.push([h.id, csvText(h.name), isAvoid(h) ? 'avoid' : 'build', d, status, value, csvText(h.kind === 'number' ? h.unit : ''), ruleAt(h, d).target ?? '', scheduleCode(h, d), csvText(note), h.archived ? 'yes' : 'no'].map(x => x === null ? '' : x).map((x, i) => i === 1 || i === 6 || i === 9 ? x : csvText(x)).join(','));
    }
  }
  return rows.join('\r\n') + '\r\n';
}

/** A tap on a habit's tick where only one control exists (the Overview card): a check toggles, an amount goes up by one; an amount to avoid first records an explicit zero (stayed within the limit) and a second tap takes it back. */
export function tickToday(h: MetricDef, d: DayDoc): DayDoc {
  const skippedHabits = (d.skippedHabits ?? []).filter(id => id !== h.id), v = d.metrics[h.id], metrics = {...d.metrics};
  if (h.kind !== 'number') return {...d, metrics: {...metrics, [h.id]: v !== true}, skippedHabits};
  if (isAvoid(h) && v === 0) delete metrics[h.id];
  else metrics[h.id] = isAvoid(h) && typeof v !== 'number' ? 0 : Number(v ?? 0) + 1;
  return {...d, metrics, skippedHabits};
}

export type ChainDay = { date: string; state: 'done' | 'rest' | 'miss' | 'open' | 'future' | 'idle'; left: boolean; right: boolean };
/** The "don't break the chain" calendar: each day is an X (done), a rest day the chain may pass over (not planned, skipped,
 * paused, or a quota week/month already met or still running), a miss (the break), today still open, or the future.
 * Days before the habit began are idle (no mark).
 * Links join neighbouring days of one run; rest days count only between two X's, so a chain never starts or ends on one. */
export function habitChain(h: MetricDef, dates: string[], get: (date: string) => DayDoc | null | undefined, today: string): ChainDay[] {
  const mode = h.frequency?.mode, quota = mode === 'weekly' || mode === 'monthly', units = new Map<string, boolean>();
  const unitMet = (d: string) => {
    const start = mode === 'monthly' ? d.slice(0, 7) + '-01' : monday(d);
    if (!units.has(start)) {
      const length = mode === 'monthly' ? new Date(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0).getDate() : 7;
      const days = Array.from({ length }, (_, i) => shift(start, i)), s = habitStats(h, days, get, today);
      units.set(start, days[length - 1] >= today || s.done >= s.total);
    }
    return units.get(start)!;
  };
  const days: ChainDay[] = dates.map(date => {
    const state = date > today ? 'future' : h.since && date < h.since ? 'idle' : !planned(h, date) ? 'rest' : habitState(h, get(date), date);
    const s: ChainDay['state'] = state === 'future' || state === 'rest' || state === 'idle' ? state : state === 'done' ? 'done' : state === 'skipped' ? 'rest'
      : quota && unitMet(date) ? 'rest' : date === today ? 'open' : 'miss';
    return { date, state: s, left: false, right: false };
  });
  let lastDone = -1;
  days.forEach((d, i) => {
    if (d.state === 'done') {
      if (lastDone >= 0 && days.slice(lastDone + 1, i).every(x => x.state === 'rest')) for (let j = lastDone; j < i; j++) { days[j].right = true; days[j + 1].left = true; }
      lastDone = i;
    } else if (d.state !== 'rest') lastDone = -1;
  });
  return days;
}
