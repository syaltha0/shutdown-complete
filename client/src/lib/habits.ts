import type { DayDoc, MetricDef } from './model.ts';
import { planned, habitState, ruleAt } from '../../../server/src/habit-rules.mjs';
export { planned, habitState, isHabit, habitDue, ruleAt } from '../../../server/src/habit-rules.mjs';

export function shift(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
export const monday = (date: string) => shift(date, -weekday(date));
export function cycleHabit(h: MetricDef, doc: DayDoc): DayDoc {
  const state = habitState(h, doc);
  return { ...doc, metrics: { ...doc.metrics, [h.id]: state === 'empty' }, skippedHabits: [...(doc.skippedHabits ?? []).filter(id => id !== h.id), ...(state === 'done' ? [h.id] : [])] };
}
/** Weekly quotas use whole ISO weeks; skips reduce available opportunities, never the quota below completed work. */
export function habitStats(h: MetricDef, dates: string[], get: (date: string) => DayDoc | null | undefined, today: string) {
  const eligible = dates.filter(d => d <= today && planned(h, d));
  let done = 0, total = 0;
  const groups = new Map<string,{d:string; mode?:string; count?:number}>();
  for (const date of eligible) {
    const f = ruleAt(h,date).frequency, d = f?.mode === 'weekly' ? monday(date) : f?.mode === 'monthly' ? date.slice(0,7)+'-01' : date;
    groups.set(`${d}:${JSON.stringify(f ?? {})}`,{d,mode:f?.mode,count:f?.count});
  }
  const results = [...groups.values()].map(({d,mode,count}) => {
    const monthly = mode === 'monthly', quota = monthly || mode === 'weekly';
    const length = monthly ? new Date(Number(d.slice(0,4)),Number(d.slice(5,7)),0).getDate() : 7;
    const all = quota ? Array.from({length},(_,i) => shift(d,i)).filter(x => planned(h,x) && ruleAt(h,x).frequency?.mode === mode && ruleAt(h,x).frequency?.count === count) : [d];
    const ds = all.filter(x => x <= today);
    const n = ds.filter(x => habitState(h, get(x), x) === 'done').length;
    const available = ds.filter(x => habitState(h, get(x)) !== 'skipped').length;
    const target = quota ? Math.max(0, Math.min(Math.max(1, count ?? 1), all.length - ds.filter(x => habitState(h, get(x),x) === 'skipped').length)) : available;
    done += Math.min(n, target); total += target;
    return { d, neutral: target === 0, complete: n >= target, pending: quota ? shift(d, length-1) >= today : d === today };
  });
  let streak = 0;
  for (const r of results.reverse()) {
    if (r.neutral) continue;
    if (r.complete) streak++;
    else if (!r.pending) break;
  }
  return { done, total, streak, rate: total ? done / total : 0 };
}

/** Exactly 52 display weeks ending in the reference date's week.
 * Binary completions use full ink; the weekly completion fraction supplies four tones.
 * Skipped and unplanned dates never receive a completion tone. */
export function habitHeatmap(h: MetricDef, get: (date: string) => DayDoc | null | undefined, end: string, startDay: 1 | 0 | 6 = 1) {
  const start = shift(end, -(new Date(end + "T12:00:00Z").getUTCDay() - startDay + 7) % 7 - 51 * 7);
  return Array.from({ length: 364 }, (_, i) => {
    const date = shift(start, i), state = !planned(h,date) ? 'unavailable' : habitState(h, get(date), date);
    const week = Math.floor(i / 7), day = i % 7;
    const fraction = h.frequency?.mode === 'weekly'
      ? habitStats(h, Array.from({length: 7}, (_, j) => shift(monday(date), j)), get, end).rate : 1;
    const level = date <= end && planned(h, date) && state === 'done' ? Math.max(1, Math.ceil(fraction * 4)) : 0;
    const partial = h.kind === 'number' && date <= end && state === 'empty' && Number(get(date)?.metrics[h.id]) > 0;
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
