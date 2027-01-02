// What a quarter says about its goals: the weeks that had work for each, which ones are left behind, the dates to plan
// around, and when to look the goals over. The Android app keeps the same rules (android/core Plans.kt), tested against
// these through tools/android-vectors.mjs.
import { nextCountdownDate } from './countdown';
import { addQuarters, displayWeekOf as weekOf, quarterRange } from './dates';
import { linkedItems, type LinkedItem } from './goalProgress';
import { featureOn, type DayDoc, type Item, type MonthDoc, type QuarterDoc, type Settings, type WeekDoc } from './model';

export interface GoalDocs {
  monthDocs: Map<string, MonthDoc> | null;
  weekDocs: Map<string, WeekDoc> | null;
  dayDocs: Map<string, DayDoc> | null;
}
export interface GoalWork { linked: LinkedItem[]; months: LinkedItem[]; weeks: Map<string, LinkedItem[]> }

/** A goal's work by week. A to-do taken into a day is the same one as in its week: there it counts once. */
export function goalWork(goalKey: string, goalId: string, docs: GoalDocs): GoalWork {
  const linked = linkedItems({ goalKey, goalId, ...docs });
  const refs = new Set(linked.map(({ key, item }) => `${key}#${item.id}`));
  const months: LinkedItem[] = [], weeks = new Map<string, LinkedItem[]>();
  for (const entry of linked) {
    const [kind, id] = entry.key.split(':');
    if (kind === 'month') { months.push(entry); continue; }
    const { up, same } = entry.item;
    if (kind === 'day' && same && up && refs.has(`${up.key}#${up.id}`)) continue;
    const week = kind === 'day' ? weekOf(id) : id;
    weeks.set(week, [...(weeks.get(week) ?? []), entry]);
  }
  return { linked, months, weeks };
}

const IDLE = 2;
/**
 * What holds an open goal back: nothing serves it, it is in a month but in no week, or the last weeks (`weeks` of them)
 * had no work for it and no later one has any either. `own` are the quarter's weeks.
 */
export function goalGap(done: boolean, work: GoalWork, own: string[], current: string): { kind: 'unplanned' | 'monthOnly' | 'idle'; weeks: number } | null {
  if (done) return null;
  if (!work.linked.length) return { kind: 'unplanned', weeks: 0 };
  if (!work.weeks.size) return { kind: 'monthOnly', weeks: 0 };
  if (current > own[own.length - 1] || [...work.weeks.keys()].some((w) => w > current)) return null;
  const gone = own.filter((w) => w <= current), idle = gone.length - 1 - gone.findLastIndex((w) => work.weeks.has(w));
  return idle >= IDLE ? { kind: 'idle', weeks: idle } : null;
}

export interface Mark { from: string; to: string; text: string }
/** What a stretch of days has to be planned around: exams, days off, countdowns and the dates kept with its months. */
export function marksIn(from: string, to: string, settings: Settings, months: Iterable<MonthDoc>, dayOff: string): Mark[] {
  const on = (date: string, text: string): Mark => ({ from: date, to: date, text });
  const all = [
    ...(featureOn(settings, 'exams') ? settings.exams ?? [] : []).map((x) => on(x.date, x.name)),
    ...(settings.exceptions ?? []).map((x) => ({ from: x.from, to: x.to, text: x.label || dayOff })),
    ...(featureOn(settings, 'countdown') ? settings.countdowns ?? [] : []).map((x) => on(nextCountdownDate(x, from), x.name)),
    ...[...months].flatMap((m) => m.dates ?? []).map((x) => on(x.date, x.text)),
  ];
  return all.filter((x, i) => x.text.trim() && x.to >= from && x.from <= to
    && all.findIndex((y) => y.from === x.from && y.text.trim() === x.text.trim()) === i)
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** Goals the check-in still has to ask about: those already taken into the next quarter are settled. */
export const unsettled = (doc: QuarterDoc): Item[] => doc.goals.filter((g) => g.text.trim() && !g.cancelled && !doc.carried?.[g.id]);

/** What the goals ask for today: a look at them on the day chosen for it, or the check-in from the last day on, through the next quarter. */
export function quarterDue(id: string, doc: QuarterDoc, today: string): 'middle' | 'end' | null {
  const [from, to] = quarterRange(id);
  if (doc.checkin || today < from || !unsettled(doc).some((g) => !g.done)) return null;
  if (today >= to) return today <= quarterRange(addQuarters(id, 1))[1] ? 'end' : null;
  return doc.nextReview && doc.nextReview <= today ? 'middle' : null;
}
