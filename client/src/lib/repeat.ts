// The weekly schedule: blocks that come back every week (classes, training, a standing appointment). Each is placed
// on a day once, the first time that day is opened from the day it was made on, and the day remembers it (`repeats`),
// so a repeating block moved or deleted on one day stays that way. Past days are never touched.
import { addDays, parseISODate, today, weekOf, weekStart } from './dates';
import { sameDocumentValue } from './merge';
import { emptyDay, uid, type Block, type DayDoc, type Repeat, type ScheduleException } from './model';

/** Monday = 0 … Sunday = 6 */
export const weekdayOf = (date: string) => (parseISODate(date).getDay() + 6) % 7;

type Pattern = Pick<Repeat, 'days' | 'since' | 'until' | 'every' | 'id'>;
export const occursOn = (rule: Pattern, date: string) =>
  date >= rule.since && (!rule.until || date <= rule.until) && rule.days.includes(weekdayOf(date)) && onItsWeek(rule, date);

const exceptionOn = (exceptions: ScheduleException[] | undefined, date: string, id: string) =>
  exceptions?.find(e => e.from <= date && date <= e.to && (e.applies === 'all' || e.applies.includes(id)));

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

// A stable ID lets two devices materialize the same occurrence independently.
function occurrence(r: Repeat, date: string): Block {
  return {
    id: `${r.id}-${date}`, start: r.start, end: r.end, label: r.label, note: r.note, kind: r.kind, subject: r.subject, repeatId: r.id,
  };
}

/** The day with the repeating blocks it does not have yet, or null when nothing is due. */
export function placeRepeats(day: DayDoc, date: string, schedule: Repeat[] | undefined, exceptions: ScheduleException[] = []): DayDoc | null {
  if (!schedule?.length || date < today()) return null;
  let changed = false;
  if (date > today()) {
    const blocked = new Set(schedule.filter(r => isExcepted(exceptions, date, r.id)).map(r => r.id));
    // A later end-date edit may affect a day opened in advance. Preserve revisions,
    // personal edits and the markers for deliberately deleted occurrences.
    const expired = new Map(schedule.filter(r => r.until && date > r.until).map(r => [r.id, r]));
    const removed = new Set<string>();
    const columns = day.columns.map(c => ({ ...c, blocks: c.blocks.filter(b => {
      if (!b.repeatId) return true;
      const rule = expired.get(b.repeatId);
      const untouched = rule && day.columns.length === 1 && sameDocumentValue(b, occurrence(rule, date));
      if (!blocked.has(b.repeatId) && !untouched) return true;
      removed.add(b.repeatId);
      return false;
    }) }));
    changed = removed.size > 0;
    if (changed) day = { ...day, columns, repeats: day.repeats?.filter(id => !removed.has(id)) };
  }
  const seen = new Set(day.repeats ?? []);
  const due = schedule.filter(r => !seen.has(r.id) && occursOn(r, date) && !isExcepted(exceptions, date, r.id));
  if (!due.length) return changed ? day : null;
  const last = day.columns.length - 1;
  const floor = day.columns[last].from ?? 0;
  // a day already redrawn from some hour takes only what still lies ahead of that hour
  const add = due.filter(r => r.start >= floor).map(r => occurrence(r, date));
  return {
    ...day,
    repeats: [...(day.repeats ?? []), ...due.map((r) => r.id)],
    columns: day.columns.map((c, i) => (i === last ? { ...c, blocks: [...c.blocks, ...add].sort((a, z) => a.start - z.start) } : c)),
  };
}

function weekPhase(r: Pick<Repeat, 'every' | 'since'>, date: string) {
  const every = r.every ?? 1;
  if (every <= 1) return 0;
  const weeks = Math.round((parseISODate(weekStart(weekOf(date))).getTime() - parseISODate(weekStart(weekOf(r.since))).getTime()) / (7 * 86400000));
  return weeks % every;
}

/** Whether a repeat that comes every few weeks falls in the week of `date`. */
export const onItsWeek = (rule: Pick<Repeat, 'every' | 'since'>, date: string) => weekPhase(rule, date) === 0;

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

export const isExcepted = (exceptions: ScheduleException[] | undefined, date: string, id: string) =>
  !!exceptionOn(exceptions, date, id);
