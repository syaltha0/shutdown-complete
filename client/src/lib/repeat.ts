// The weekly schedule as the planner uses it. The rule that places its blocks on days is server/src/repeat.mjs, which the
// server's reminders and calendars share.
import { addDays, today } from './dates';
import { emptyDay, uid, type Block, type DayDoc, type Repeat, type ScheduleException } from './model';
import { exceptionOn, isExcepted, occursOn, onItsWeek, placeRepeats as place, weekPhase } from '../../../server/src/repeat.mjs';
import { weekdayOf } from '../../../server/src/recur.mjs';

export { isExcepted, occursOn, onItsWeek, weekdayOf };

type Pattern = Pick<Repeat, 'days' | 'since' | 'until' | 'every' | 'id'>;
/** Preview the rule only. Never create a day document or undo an individual deletion. */
export function repeatPreview(rule: Pattern, after: string, exceptions: ScheduleException[] = []) {
  const preview: { dates: string[]; skipped?: { date: string; label: string } } = { dates: [] };
  const days = rule.days.filter(d => Number.isInteger(d) && d >= 0 && d < 7).sort((a, b) => a - b);
  const every = rule.every ?? 1;
  if (!days.length || !Number.isSafeInteger(every) || every < 1) return preview;
  let cursor = after < rule.since ? rule.since : addDays(after, 1);
  // Each pass adds a date or jumps past an exception, even for multi-year breaks.
  for (let i = 0; i < 3 + exceptions.length && preview.dates.length < 3; i++) {
    const weekday = weekdayOf(cursor);
    const phase = weekPhase(rule, cursor);
    const sameWeek = phase === 0 ? days.find(d => d >= weekday) : undefined;
    const offset = sameWeek ?? ((every - phase) * 7 + days[0]);
    const date = addDays(cursor, offset - weekday);
    if (date.length !== 10 || date < cursor || (rule.until && date > rule.until)) break;
    const exception = exceptionOn(exceptions, date, rule.id);
    if (exception) preview.skipped ??= { date, label: exception.label };
    else preview.dates.push(date);
    cursor = addDays(exception?.to ?? date, 1);
  }
  return preview;
}

/** The day with the repeating blocks it does not have yet, or null when nothing is due. */
export const placeRepeats = (day: DayDoc, date: string, schedule: Repeat[] | undefined, exceptions: ScheduleException[] = []): DayDoc | null =>
  place(day, date, schedule, exceptions, today());

/**
 * The days as they will look once opened: today and later get the repeating blocks they do not have yet. For screens
 * that only read; nothing is saved, the day itself does that when it opens.
 */
export function plannedDays(docs: Map<string, DayDoc>, dates: string[], schedule: Repeat[] | undefined, exceptions?: ScheduleException[]): Map<string, DayDoc> {
  let out = docs;
  for (const date of dates) {
    const key = `day:${date}`;
    const placed = placeRepeats(docs.get(key) ?? emptyDay(), date, schedule, exceptions);
    if (!placed) continue;
    if (out === docs) out = new Map(docs);
    out.set(key, placed);
  }
  return out;
}

/**
 * The rule at another frequency, still coming on `date`. The start moves by a week at most, only to put `date` in a
 * week the rule comes: starting it over from `date` would empty the weeks before it that were not opened yet.
 */
export function changeFrequency(rule: Repeat, every: number, date: string): Repeat {
  if ((rule.every ?? 1) === every) return rule;
  const next = { ...rule, every };
  if (date < rule.since || onItsWeek(next, date)) return next;
  const later = addDays(rule.since, weekPhase(next, date) * 7);
  return { ...next, since: later < date ? later : date };
}

/** A repeat made from a block, on the given weekdays, from `date` on. */
export const repeatFromBlock = (b: Block, days: number[], date: string, every = 1, until?: string): Repeat => ({
  id: uid(), label: b.label, note: b.note, kind: b.kind, subject: b.subject, start: b.start, end: b.end, days, since: date,
  ...(every > 1 ? { every } : {}),
  ...(until ? { until } : {}),
});
