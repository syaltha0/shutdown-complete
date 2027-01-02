// The task lists (screens/Tasks.tsx): lists of one's own and the collections drawn from all of them, the order they
// are shown in, and tasks that come back (every day, every 2 days, every week on chosen days, every month...).
import { addDays, clockText, duration, fmtDay, parseISODate, shortDate, today, weekDays, weekOf } from './dates';
import type { InboxDoc, Item, Recur, TaskList } from './model';
import type { Words } from './words/en';

/** The list every task without one belongs to (the old inbox), always there. */
export const DEFAULT_LIST = 'inbox';
/** Collections: tasks gathered from every list by what they are. */
export const COLLECTIONS = ['all', 'today', 'week', 'important', 'current', 'waiting', 'blocked', 'someday', 'completed'] as const;
export type Collection = (typeof COLLECTIONS)[number];
export type Sort = 'due' | 'priority' | 'start' | 'created' | 'title' | 'manual';
export const SORTS: Sort[] = ['due', 'priority', 'start', 'created', 'title', 'manual'];
/** A tag's view: `tag:<name>`. */
export const TAG = 'tag:';

export const listOf = (t: Item) => t.list ?? DEFAULT_LIST;
export const listsOf = (doc: InboxDoc, words: Words): TaskList[] => [{ id: DEFAULT_LIST, name: words.tkInbox }, ...(doc.lists ?? [])];

export const isOpen = (t: Item) => !t.done && !t.cancelled;
export const isActive = (t: Item) => isOpen(t) && !t.someday;
const daysTo = (d: string) => Math.round((parseISODate(d).getTime() - parseISODate(today()).getTime()) / 86400000);

export const TASK_QUADRANTS = ['doNow', 'schedule', 'quickWins', 'later'] as const;
export type TaskQuadrant = (typeof TASK_QUADRANTS)[number];

export function quadrantOf(task: { priority?: number; due?: string }, todayIso: string): TaskQuadrant {
  const important = !!task.priority && task.priority >= 1 && task.priority <= 4; // iCalendar high range (1 high; CalDAV clients may write 2-4)
  const urgent = !!task.due && task.due <= addDays(todayIso, 2);
  if (important) return urgent ? 'doNow' : 'schedule';
  return urgent ? 'quickWins' : 'later';
}

/** Open prerequisites that still block a task (derived: completed, cancelled, or deleted prerequisites clear it). */
type TaskLookup = readonly Item[] | ReadonlyMap<string, Item>;
const lookup = (items: TaskLookup) => 'get' in items ? items : new Map(items.map((x) => [x.id, x]));

export function blockedBy(t: Item, items: TaskLookup): Item[] {
  if (!t.after?.length) return [];
  const byId = lookup(items);
  const out: Item[] = [];
  const seen = new Set<string>();
  for (const id of t.after) {
    if (seen.has(id)) continue;
    seen.add(id);
    const dep = byId.get(id);
    if (dep && isOpen(dep)) out.push(dep);
  }
  return out;
}

export function isBlocked(t: Item, items: TaskLookup): boolean {
  if (!t.after?.length || !isOpen(t)) return false;
  const byId = lookup(items);
  for (const id of t.after) {
    const dep = byId.get(id);
    if (dep && isOpen(dep)) return true;
  }
  return false;
}

/** A task cannot wait for itself or for any of its dependents. Walk the reverse
 * edges once for the whole picker, including paths through closed tasks. */
export function cyclicPrerequisites(taskId: string, items: readonly Item[]): Set<string> {
  const dependents = new Map<string, string[]>();
  const byId = new Map(items.map(t => [t.id, t]));
  for (const task of byId.values()) {
    for (const id of task.after ?? []) {
      const list = dependents.get(id);
      if (list) list.push(task.id);
      else dependents.set(id, [task.id]);
    }
  }
  const seen = new Set([taskId]);
  const stack = [taskId];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const id of dependents.get(cur) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(id);
    }
  }
  return seen;
}

/** Whether a task belongs in a collection (or a list, by its id). */
export function inView(t: Item, view: string, items: TaskLookup = [], now = today(), weekEnd?: string): boolean {
  switch (view) {
    case 'all': return !t.done;
    case 'someday': return isOpen(t) && !!t.someday;
    // due or started by today, late ones too
    case 'waiting': return isOpen(t) && !!t.waiting;
    case 'blocked': return isBlocked(t, items);
    case 'today': return !isBlocked(t, items) && isActive(t) && (!t.waiting || (!!t.review && t.review <= now)) && ((!!t.waiting && !!t.review && t.review <= now) || (!!t.due && t.due <= now) || (!!t.start && t.start <= now));
    case 'week': return isActive(t) && !!t.due && t.due <= (weekEnd ?? addDays(now, 7)) && !isBlocked(t, items);
    case 'important': return isActive(t) && t.priority === 1;
    // begun: started, partly done, or some of its steps ticked
    case 'current': return isActive(t) && ((!!t.start && t.start <= now) || (t.percent ?? 0) > 0 || !!t.steps?.some((s) => s.done));
    case 'completed': return !!t.done;
    default: return !t.done && (view.startsWith(TAG) ? !!t.tags?.includes(view.slice(TAG.length)) : listOf(t) === view);
  }
}

/** One pass for the sidebar. Completed tasks still supply tag names but not tag counts. */
export function taskCounts(items: readonly Item[], byId: ReadonlyMap<string, Item>, date: string) {
  const counts = new Map<string, number>();
  const increment = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  const lastRow = new Map<string, number>();
  const weekEnd = addDays(date, 7);
  let openCount = 0;
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    for (const tag of t.tags ?? []) {
      if (lastRow.get(tag) === i) continue;
      lastRow.set(tag, i);
      if (!t.done) increment(TAG + tag);
    }
    if (t.done) { increment('completed'); continue; }
    if (isOpen(t)) openCount++;
    for (const collection of COLLECTIONS) {
      if (inView(t, collection, byId, date, weekEnd)) increment(collection);
    }
    const list = listOf(t);
    if (!(COLLECTIONS as readonly string[]).includes(list) && !list.startsWith(TAG)) increment(list);
  }
  const allTags = [...lastRow.keys()].sort((a, b) => a.localeCompare(b));
  return { counts, openCount, allTags };
}

/** Whether this date of a repeating task is among a day's tasks already: the lists do not offer it there a second time. */
export const plannedAmong = (tasks: Item[] | undefined, t: Item) =>
  !!t.repeat && !!tasks?.some((x) => x.plannedRepeat?.id === t.id && x.plannedRepeat.due === t.due && x.plannedRepeat.start === t.start);

/** The order of a view; tasks without the field sorted by come last, then by when they were written down. */
export function sortTasks(items: Item[], by: Sort): Item[] {
  // pinned tasks lead the list in every sort, keeping their own order among themselves
  const pinnedFirst = (a: Item, b: Item) => Number(!!b.pinned) - Number(!!a.pinned);
  // one's own order: tasks with an explicit sortOrder (from dragging or CalDAV X-APPLE-SORT-ORDER) lead in that order, ties by created
  if (by === 'manual') {
    const has = (t: Item) => Number.isInteger(t.sortOrder);
    return [...items].sort((a, b) => {
      const pinned = pinnedFirst(a, b);
      if (pinned) return pinned;
      const ha = has(a), hb = has(b);
      if (ha && hb) return (a.sortOrder! - b.sortOrder!) || (a.created ?? '').localeCompare(b.created ?? '');
      if (ha !== hb) return ha ? -1 : 1;
      return 0;
    });
  }
  const key = (t: Item): string => {
    switch (by) {
      case 'due': return `${t.due ?? '9999'} ${t.dueTime ?? '99:99'}`;
      case 'start': return t.start ?? '9999';
      case 'priority': return String(t.priority ?? 99); // low is 9, and still comes before none
      case 'created': return t.created ? String(9e12 - Date.parse(t.created)).padStart(14, '0') : '9';
      case 'title': return t.text.toLocaleLowerCase();
    }
  };
  // Parse dates and lowercase titles once per task, keeping the existing locale and tie-breaker.
  return items.map(item => ({ item, key: key(item) }))
    .sort((a, b) => pinnedFirst(a.item, b.item) || a.key.localeCompare(b.key) ||
      (a.item.created ?? '').localeCompare(b.item.created ?? ''))
    .map(entry => entry.item);
}

// the dates rules come back on live with the server, which rolls a task on when a phone app marks it done
export { nextDate, onRuleDay } from '../../../server/src/recur.mjs';
import { rollOn as roll } from '../../../server/src/recur.mjs';
/** A repeating task done: the changes that bring it back on its next date (see server/src/recur.mjs). */
export const rollOn = (t: Item): Partial<Item> => roll(t, today()) as Partial<Item>;

/** The ready-made rules offered first; anything else is "custom". */
export const PRESETS: { id: string; rule: Recur }[] = [
  { id: 'daily', rule: { every: 1, unit: 'day' } },
  { id: 'every2', rule: { every: 2, unit: 'day' } },
  { id: 'weekdays', rule: { every: 1, unit: 'week', days: [0, 1, 2, 3, 4] } },
  { id: 'weekly', rule: { every: 1, unit: 'week' } },
  { id: 'biweekly', rule: { every: 2, unit: 'week' } },
  { id: 'monthly', rule: { every: 1, unit: 'month' } },
  { id: 'yearly', rule: { every: 1, unit: 'year' } },
];
export const presetOf = (r?: Recur) =>
  !r ? 'none' : PRESETS.find((p) => p.rule.every === r.every && p.rule.unit === r.unit && (p.rule.days ?? []).join() === (r.days ?? []).join())?.id ?? 'custom';

/** The tick box of a task. Its colour is the priority; a repeating one shows the repeat arrows, because ticking it brings the next date instead of ending it. */
export const tickOf = (W: Words, t: Pick<Item, 'priority' | 'repeat'>) => ({
  className: `check${t.repeat ? ' again' : ''}${t.priority ? ` p${t.priority}` : ''}`,
  title: [t.priority && `${W.tkPriority}: ${W.tkPrios[t.priority]}`, t.repeat && recurWords(W, t.repeat)].filter(Boolean).join(' · ') || undefined,
});

/** Headings for a list in order of due date: the first task of each day (or of the late, the pinned, the undated) and what stands above it. */
export function dayHeadings(W: Words, tasks: Item[]): Map<string, string> {
  const heads = new Map<string, string>(), now = today();
  if (!tasks.some((t) => t.due)) return heads;
  let last = '';
  for (const t of tasks) {
    const group = t.pinned ? 'pinned' : !t.due ? 'none' : t.due < now ? 'late' : t.due;
    if (group === last) continue;
    last = group;
    const date: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', ...(t.due?.slice(0, 4) === now.slice(0, 4) ? {} : { year: 'numeric' }) };
    heads.set(t.id, group === 'pinned' || group === 'none' || group === 'late' ? W.tkGroups[group]
      : group === now ? `${W.tkViews.today}, ${fmtDay(group, date)}` : daysTo(group) === 1 ? `${W.tomorrow}, ${fmtDay(group, date)}` : fmtDay(group, { weekday: 'long', ...date }));
  }
  return heads;
}

/** A rule in words: "every 2 days", "every week on Mon, Thu", "every month, after it is done". */
export function recurWords(W: Words, r: Recur): string {
  const days: string[] = [];
  if (r.unit === 'week' && r.days?.length) {
    const week = weekDays(weekOf(today()));
    for (const index of r.days.slice().sort()) days.push(fmtDay(week[index], { weekday: 'short' }));
  }
  const rule = r.unit === 'month' && r.monthDay && !r.after
    ? W.tkMonthDayRule(r.every, r.monthDay) : W.tkEvery(r.every, r.unit, days);
  return rule + (r.after ? W.tkAfterDone : '') + (r.count ? W.tkTimes(r.count) : r.until ? W.tkUntil(shortDate(r.until)) : '');
}

/** When it is due, short: a date (late ones flagged by the caller). */
export const dueShort = (d: string) => shortDate(d);

/** Show the same parsed fields in Tasks, phone capture and the command palette. */
export function taskDraftDetails(W: Words, task: Partial<Item>, lists: TaskList[], missing: string[] = [], defaultList?: string, prefix?: string): string[] {
  const schedule: string[] = [], details: string[] = [];
  if (task.due) {
    // with its weekday, to see that "friday" was read as the one that was meant
    const day = fmtDay(task.due, { weekday: 'short', day: 'numeric', month: 'short', ...(task.due.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) });
    schedule.push(task.dueTime ? day + ' ' + clockText(task.dueTime) : day);
  }
  if (task.estimate) schedule.push(duration(task.estimate));
  if (task.repeat) schedule.push(recurWords(W, task.repeat));
  const list = task.list && lists.find(l => l.id === task.list);
  if (list) details.push('#' + list.name);
  if (task.priority) details.push(W.tkPriority + ' ' + task.priority);
  for (const tag of task.tags ?? []) details.push('@' + tag);
  const lines = [schedule, details].filter(row => row.length).map(row => row.join(' · '));
  if (missing.length) {
    const destination = lists.find(l => l.id === (task.list ?? defaultList))?.name ?? W.tkInbox;
    for (const name of missing) lines.push(W.unknownTaskList(name, destination, name === prefix));
  }
  return lines;
}
export { daysTo };
