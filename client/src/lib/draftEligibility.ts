import type { Block, Column, Item, Settings } from './model';
import { blockedBy, isOpen } from './tasks';

export const DRAFT_STEP = 15;

export const ceilDraftStep = (m: number) => Math.ceil(m / DRAFT_STEP) * DRAFT_STEP;

export interface DraftTaskRef {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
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
      .filter((task) => isOpen(task) && (picked.has(task.id) || (!!task.due && task.due <= date)))
      .map((task) => ({ task, list: 'inbox' as const })),
  ].filter((ref) => !scheduled.has(ref.task.id));
  const blockers = candidates.map(({ task }) => blockedBy(task, allTasks));
  const eligibleIds = new Set(scheduled);
  let previousSize = -1;
  while (eligibleIds.size !== previousSize) {
    previousSize = eligibleIds.size;
    candidates.forEach(({ task }, i) => {
      if (blockers[i].every((blocker) => eligibleIds.has(blocker.id))) eligibleIds.add(task.id);
    });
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
