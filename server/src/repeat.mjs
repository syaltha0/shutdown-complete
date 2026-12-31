// The weekly schedule: blocks that come back every week (classes, training, a standing appointment). Each is placed on a
// day once, the first time the day is opened from the day it was made on, and the day remembers it (`repeats`), so a
// repeating block moved or deleted on one day stays that way. Past days are never touched.
// Shared by the planner (client/src/lib/repeat.ts) and the server, whose reminders, published feed and Nextcloud
// calendar must know the blocks of a day nobody has opened yet.
import { addDaysIso, weekdayOf } from './recur.mjs';

// ISO date strings parse at UTC midnight. The epoch was Thursday, three days after Monday.
const weekNumber = (date) => Math.floor((Date.parse(date) / 86_400_000 + 3) / 7);

/** In which of a rule's `every` weeks a date falls (0: one it comes in). */
export function weekPhase(rule, date) {
  const every = rule.every ?? 1;
  if (every <= 1) return 0;
  return (weekNumber(date) - weekNumber(rule.since)) % every;
}
/** Whether a repeat that comes every few weeks falls in the week of `date`. */
export const onItsWeek = (rule, date) => weekPhase(rule, date) === 0;
export const occursOn = (rule, date, weekday = weekdayOf(date)) =>
  date >= rule.since && (!rule.until || date <= rule.until) && rule.days.includes(weekday) && onItsWeek(rule, date);

/** The day off (or other exception) that keeps a rule away from a date. */
export const exceptionOn = (exceptions, date, id) =>
  exceptions?.find((e) => e.from <= date && date <= e.to && (e.applies === 'all' || e.applies.includes(id)));
export const isExcepted = (exceptions, date, id) => !!exceptionOn(exceptions, date, id);

// a stable id lets two devices, or a device and the server, make the same occurrence independently
const occurrence = (r, date) => ({
  id: `${r.id}-${date}`, start: r.start, end: r.end, label: r.label, note: r.note, kind: r.kind, subject: r.subject, repeatId: r.id,
});
/** Equal as documents: a field set to undefined is one that is not there. */
const same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** The day with the repeating blocks it does not have yet, or null when nothing is due. `today` is the planning day. */
export function placeRepeats(day, date, schedule, exceptions, today) {
  if (!schedule?.length || date < today) return null;
  const weekday = weekdayOf(date);
  const active = exceptions?.filter(e => e.from <= date && date <= e.to);
  const skipped = active?.length ? new Set(schedule.filter(r => isExcepted(active, date, r.id)).map(r => r.id)) : null;
  let changed = false;
  if (date > today) {
    // A later end-date edit may affect a day opened in advance. Preserve revisions,
    // personal edits and the markers for deliberately deleted occurrences.
    const expired = new Map(schedule.filter((r) => r.until && date > r.until).map((r) => [r.id, r]));
    const removed = new Set();
    const columns = (skipped?.size || expired.size) ? day.columns.map((c) => ({ ...c, blocks: c.blocks.filter((b) => {
      if (!b.repeatId) return true;
      const rule = expired.get(b.repeatId);
      const untouched = rule && day.columns.length === 1 && same(b, occurrence(rule, date));
      if (!skipped?.has(b.repeatId) && !untouched) return true;
      removed.add(b.repeatId);
      return false;
    }) })) : day.columns;
    changed = removed.size > 0;
    if (changed) day = { ...day, columns, repeats: day.repeats?.filter((id) => !removed.has(id)) };
  }
  const seen = new Set(day.repeats ?? []);
  const due = schedule.filter((r) => !seen.has(r.id) && occursOn(r, date, weekday) && !skipped?.has(r.id));
  if (!due.length) return changed ? day : null;
  const last = day.columns.length - 1;
  const floor = day.columns[last].from ?? 0;
  // a day already redrawn from some hour takes only what still lies ahead of that hour
  const add = due.filter((r) => r.start >= floor).map((r) => occurrence(r, date));
  return {
    ...day,
    repeats: [...(day.repeats ?? []), ...due.map((r) => r.id)],
    columns: day.columns.map((c, i) => (i === last ? { ...c, blocks: [...c.blocks, ...add].sort((a, z) => a.start - z.start) } : c)),
  };
}

/** The blocks that stood: a revised column up to where it was revised, the last one whole (as the planner's effectivePlan). */
export const stoodBlocks = (d) => (d?.columns ?? []).flatMap((c) => (c.blocks ?? []).flatMap((b) => (c.closedAt == null ? [b] : b.start < c.closedAt ? [{ ...b, end: Math.min(b.end, c.closedAt) }] : [])));

export const blankDay = () => ({ columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });

/**
 * On the server: a day as it will look once it is opened, from its document (or none) and the account's settings.
 * Nothing is saved. A day or a schedule that cannot be read this way is given back as it is.
 */
export function plannedDay(day, date, settings, today) {
  if (!Array.isArray(settings?.schedule) || !settings.schedule.length) return day;
  try { return placeRepeats(day?.columns?.length ? day : { ...blankDay(), ...day, columns: blankDay().columns }, date, settings.schedule, settings.exceptions, today) ?? day; } catch { return day; }
}

/** The documents of an account with the days of a span as they will look once opened. */
export function withPlannedDays(docs, settings, today, to) {
  if (!Array.isArray(settings?.schedule) || !settings.schedule.length) return docs;
  const out = new Map(docs.map((d) => [d.key, d]));
  for (let date = today; date <= to; date = addDaysIso(date, 1)) {
    const key = `day:${date}`, had = out.get(key), value = plannedDay(had?.value, date, settings, today);
    if (value !== had?.value) out.set(key, { ...had, key, value });
  }
  return [...out.values()];
}
