import { uid, type Block, type Column, type Item, type Settings } from './model';
import type { Interval } from './layout';
import { blockedBy, isOpen, plannedAmong } from './tasks';

export const DRAFT_STEP = 15;

export const ceilDraftStep = (m: number) => Math.ceil(m / DRAFT_STEP) * DRAFT_STEP;

export interface DraftTaskRef {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
}

function priorityRank(p?: 1 | 5 | 9): number {
  if (p === 1) return 0;
  if (p === 5) return 1;
  if (p === 9) return 2;
  return 3;
}

type TimedTask = { ref: DraftTaskRef; duration: number };
export function compareCandidates(a: TimedTask, b: TimedTask): number {
  const pa = priorityRank(a.ref.task.priority);
  const pb = priorityRank(b.ref.task.priority);
  if (pa !== pb) return pa - pb;

  const da = a.ref.task.due ?? '9999-99-99';
  const db = b.ref.task.due ?? '9999-99-99';
  if (da !== db) return da.localeCompare(db);

  const ta = a.ref.task.dueTime ?? '99:99';
  const tb = b.ref.task.dueTime ?? '99:99';
  if (ta !== tb) return ta.localeCompare(tb);

  if (a.duration !== b.duration) return b.duration - a.duration;

  const ca = a.ref.task.created ?? '9999';
  const cb = b.ref.task.created ?? '9999';
  if (ca !== cb) return ca.localeCompare(cb);

  return a.ref.task.id.localeCompare(b.ref.task.id);
}

export function heldForLater(task: Item, date: string) {
  return task.waiting || task.someday || (task.start && task.start > date);
}

/** These choices schedule one task at a time, so any open prerequisite must already have a block. */
export function openingTasks(date: string, refs: readonly DraftTaskRef[], allTasks: readonly Item[], blocks: readonly Block[]) {
  const byId = new Map(allTasks.map(t => [t.id, t]));
  const candidates: (TimedTask & { after: number })[] = [];
  for (const ref of refs) {
    const { task } = ref;
    if (!isOpen(task) || heldForLater(task, date) || !task.text.trim()) continue;
    if (!task.estimate || !Number.isFinite(task.estimate) || task.estimate < 0) continue;
    if (scheduledDraftEnd(task, date, blocks) !== undefined) continue;
    let after = 0;
    for (const prerequisite of blockedBy(task, byId)) {
      const end = scheduledDraftEnd(prerequisite, date, blocks);
      if (end === undefined) { after = Infinity; break; }
      after = Math.max(after, ceilDraftStep(end));
    }
    if (Number.isFinite(after)) candidates.push({ ref, duration: ceilDraftStep(task.estimate), after });
  }
  return candidates.sort(compareCandidates);
}

export function tasksThatFit(candidates: ReturnType<typeof openingTasks>, gap: Interval, now = 0) {
  const earliest = Math.max(gap.start, ceilDraftStep(now));
  if (earliest >= gap.end) return [];
  return candidates.flatMap(({ ref, duration, after }) => {
    const start = Math.max(earliest, after);
    return start + duration <= gap.end ? [{ ref, start, end: start + duration }] : [];
  });
}

export function draftTaskBlock({ task, list, day }: DraftTaskRef, date: string, start: number, end: number, deepThreshold = 45): Block {
  return {
    id: uid(), start, end, label: task.text, note: '', kind: end - start >= deepThreshold ? 'deep' : 'shallow',
    ...(list === 'day' ? { taskLabel: task.text } : {}),
    task: list === 'day' ? { id: task.id, list: 'day', day: day ?? date } : { id: task.id, list: 'inbox' },
    ...(task.tags?.[0] ? { subject: task.tags[0] } : {}),
  };
}

export function scheduledDraftEnd(
  task: Item,
  date: string,
  blocks: readonly Block[],
): number | undefined {
  const label = task.text.trim().toLocaleLowerCase();
  let end: number | undefined;
  for (const b of blocks) {
    const matches = b.task?.id
      ? b.task.id === task.id && (b.task.list === 'inbox' || !b.task.day || b.task.day === date)
      : label !== '' && b.label.trim().toLocaleLowerCase() === label;
    if (matches) end = Math.max(end ?? b.end, b.end);
  }
  return end;
}

export function collectEligibleDraftTasks(
  date: string,
  dayTasks: readonly Item[],
  inboxItems: readonly Item[],
  blocks: readonly Block[],
  pickedIds: readonly string[] = [],
): { eligible: DraftTaskRef[]; allTasks: Item[] } {
  const allTasks = [...dayTasks, ...inboxItems];
  const picked = new Set(pickedIds);
  const scheduled = new Set(allTasks
    .filter((task) => scheduledDraftEnd(task, date, blocks) !== undefined)
    .map((task) => task.id));
  const candidates: DraftTaskRef[] = [
    ...dayTasks.filter(isOpen).map((task) => ({ task, list: 'day' as const, day: date })),
    ...inboxItems
      // a repeating task that is on the day is drafted from there, once
      .filter((task) => isOpen(task) && !plannedAmong(dayTasks as Item[], task) && (picked.has(task.id) || (!!task.due && task.due <= date)))
      .map((task) => ({ task, list: 'inbox' as const })),
  ].filter((ref) => !scheduled.has(ref.task.id));
  const byId = new Map(allTasks.map(task => [task.id, task]));
  const waiting = new Map<string, number[]>();
  const remaining: number[] = [];
  const eligibleIds = new Set(scheduled);
  for (const [i, { task }] of candidates.entries()) {
    const blockers = blockedBy(task, byId);
    remaining.push(blockers.length);
    if (!blockers.length) eligibleIds.add(task.id);
    for (const blocker of blockers) {
      const dependents = waiting.get(blocker.id);
      if (dependents) dependents.push(i);
      else waiting.set(blocker.id, [i]);
    }
  }
  // Set iteration visits newly added IDs exactly once. A cycle or an unavailable
  // blocker never reaches zero. Keep the original candidate order for the preview.
  for (const id of eligibleIds) {
    for (const i of waiting.get(id) ?? []) {
      if (--remaining[i] === 0) eligibleIds.add(candidates[i].task.id);
    }
  }
  const eligible = candidates.filter(({ task }) => eligibleIds.has(task.id));
  return { eligible, allTasks };
}

/**
 * Computes the revision point (in minutes since midnight) for drafting a schedule on `date`.
 * Today: `nowMinutes` snapped up to 15 min, at least `floor + 15`.
 * Later day: the day's start (`r0`), or `col.from + 15` if the active column already has a revision floor.
 */
export function draftRevisionPoint(
  date: string,
  todayDate: string,
  nowMinutes: number,
  col: Pick<Column, 'from'>,
  settings: Pick<Settings, 'startHour' | 'wholeDay'>,
): number {
  const r0 = settings.wholeDay ? 0 : settings.startHour * 60;
  if (date === todayDate) {
    return Math.max((col.from ?? r0) + DRAFT_STEP, r0, ceilDraftStep(nowMinutes));
  }
  return Math.max(r0, col.from != null ? col.from + DRAFT_STEP : r0);
}
