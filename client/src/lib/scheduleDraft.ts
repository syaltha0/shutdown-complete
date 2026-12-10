import { estimateCalibration, type calibrateEstimates } from './calibration';
import { interruptionReserves } from './forecast';
import { busyCalendarIntervals, type BusyCalendarEvent, type Interval } from './layout';
import {
  MAX_COLUMNS,
  activeColumn,
  uid,
  type Block,
  type Column,
  type DayDoc,
  type Item,
  type Kind,
  type Settings,
} from './model';
import { closingTime } from './notify';
import { blockedBy, isOpen } from './tasks';

const STEP = 15;

const ceilStep = (m: number) => Math.ceil(m / STEP) * STEP;
const floorStep = (m: number) => Math.floor(m / STEP) * STEP;

export type DraftUnplacedReason =
  | 'no-estimate'
  | 'blocked'
  | 'prereq-unplaced'
  | 'too-long'
  | 'past-closing'
  | 'already-scheduled';

export interface DraftTaskRef {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
}

export interface ScheduleDraftOptions {
  /** Multiply task estimates by historical calibration ratio when available. Default: false. */
  useCalibration?: boolean;
  /** Trim usable window end by settings.interruptionReserve %. Default: true. */
  applyReserve?: boolean;
  /** Minimum block duration (minutes) classified as 'deep'; shorter blocks are 'shallow'. Default: 45. */
  deepThreshold?: number;
  /** Keep all existing blocks after `from` as fixed anchors (true); if false, keep only meetings and calendar-sourced blocks. Default: true. */
  keepExisting?: boolean;
}

export type DraftSettings = Pick<
  Settings,
  'startHour' | 'endHour' | 'wholeDay' | 'setupDone' | 'interruptionReserve' | 'appointmentBuffer'
>;

export interface ScheduleDraftInput {
  /** Target date (YYYY-MM-DD). */
  date: string;
  /** Earliest start time in minutes since midnight (ceiled to 15-min boundary). */
  from: number;
  /** Hard end of the planning day in minutes (defaults to settings.wholeDay ? 1440 : settings.endHour * 60). */
  dayEnd?: number;
  /** Current day's active column blocks. */
  blocks: readonly Block[];
  /** Candidate tasks to schedule. */
  tasks: readonly DraftTaskRef[];
  /** All known tasks for checking open prerequisites via blockedBy. Defaults to tasks.map(t => t.task). */
  allTasks?: readonly Item[];
  /** Calendar events for the target date. */
  events?: readonly BusyCalendarEvent[];
  settings: DraftSettings;
  /** Optional calibration samples from calibrateEstimates(). */
  calibration?: ReturnType<typeof calibrateEstimates>;
  options?: ScheduleDraftOptions;
}

export interface DraftPlacement {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
  start: number;
  end: number;
  duration: number;
  kind: Kind;
  block: Block;
}

export interface DraftUnplaced {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
  reason: DraftUnplacedReason;
  required?: number;
  largestGap?: number;
  blockerIds?: string[];
}

export interface ScheduleDraftPlan {
  windowStart: number;
  windowEnd: number;
  closing: number;
  reserveMinutes: number;
  fixed: Block[];
  placed: DraftPlacement[];
  unplaced: DraftUnplaced[];
  finish: number | null;
}

interface Candidate {
  ref: DraftTaskRef;
  duration: number;
  blockers: Item[];
}

function priorityRank(p?: 1 | 5 | 9): number {
  if (p === 1) return 0;
  if (p === 5) return 1;
  if (p === 9) return 2;
  return 3;
}

function compareCandidates(a: Candidate, b: Candidate): number {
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

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Interval[] = [{ start: sorted[0].start, end: sorted[0].end }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur.start <= last.end) {
      if (cur.end > last.end) last.end = cur.end;
    } else {
      merged.push({ start: cur.start, end: cur.end });
    }
  }
  return merged;
}

function computeGaps(occupied: readonly Interval[], windowStart: number, windowEnd: number): Interval[] {
  const clipped = occupied
    .map((iv) => ({ start: Math.max(windowStart, iv.start), end: Math.min(windowEnd, iv.end) }))
    .filter((iv) => iv.end > iv.start);
  const merged = mergeIntervals(clipped);
  const gaps: Interval[] = [];
  let cursor = windowStart;
  for (const iv of merged) {
    if (iv.start > cursor) {
      const s = ceilStep(cursor);
      const e = floorStep(iv.start);
      if (e - s >= STEP) gaps.push({ start: s, end: e });
    }
    if (iv.end > cursor) cursor = iv.end;
  }
  if (windowEnd > cursor) {
    const s = ceilStep(cursor);
    const e = floorStep(windowEnd);
    if (e - s >= STEP) gaps.push({ start: s, end: e });
  }
  return gaps;
}

function isFixedAnchor(b: Block, keepExisting: boolean): boolean {
  return keepExisting || b.kind === 'meeting' || Boolean(b.source);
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
 * Pure, deterministic schedule draft planner.
 * Places selected open tasks into 15-minute-aligned free gaps without splitting blocks.
 */
export function planScheduleDraft(input: ScheduleDraftInput): ScheduleDraftPlan {
  const {
    date,
    from,
    blocks,
    tasks,
    events = [],
    settings,
    calibration,
    options = {},
  } = input;

  const useCalibration = options.useCalibration ?? false;
  const applyReserve = options.applyReserve ?? true;
  const deepThreshold = options.deepThreshold ?? 45;
  const keepExisting = options.keepExisting ?? true;

  const windowStart = ceilStep(from);
  const [ch, cm] = closingTime(settings).split(':').map(Number);
  const closing = ch * 60 + cm;
  const effectiveDayEnd = input.dayEnd ?? (settings.wholeDay ? 1440 : settings.endHour * 60);
  const rawEnd = Math.min(closing, effectiveDayEnd);

  const percent = settings.interruptionReserve ?? 0;
  const reserveMinutes =
    applyReserve && interruptionReserves.includes(percent)
      ? Math.ceil(Math.max(0, rawEnd - windowStart) * (percent / 100))
      : 0;
  const windowEnd = Math.max(windowStart, rawEnd - reserveMinutes);

  const fixed: Block[] = blocks
    .filter((b) => b.end > windowStart && isFixedAnchor(b, keepExisting))
    .map((b) => (b.start < windowStart ? { ...b, start: windowStart } : b))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));

  const openRefs = tasks.filter((r) => isOpen(r.task));

  if (windowEnd <= windowStart) {
    return {
      windowStart,
      windowEnd,
      closing,
      reserveMinutes,
      fixed,
      placed: [],
      unplaced: openRefs.map((r) => ({
        task: r.task,
        list: r.list,
        ...(r.day ? { day: r.day } : {}),
        reason: 'past-closing',
      })),
      finish: null,
    };
  }

  // Blocks that remain part of the day (past blocks + kept fixed anchors) count as already scheduled.
  const retainedBlocks = blocks.filter((b) => b.end <= windowStart || isFixedAnchor(b, keepExisting));
  const allTasks = input.allTasks ?? tasks.map((r) => r.task);
  const selectedIds = new Set(openRefs.map((r) => r.task.id));
  const placedEndById = new Map<string, number>();
  for (const task of allTasks) {
    const end = scheduledDraftEnd(task, date, retainedBlocks);
    if (end !== undefined) placedEndById.set(task.id, end);
  }
  const unplaced: DraftUnplaced[] = [];
  const unplacedIds = new Set<string>();
  const candidates: Candidate[] = [];

  for (const ref of openRefs) {
    const { task } = ref;
    const existingEnd = scheduledDraftEnd(task, date, retainedBlocks);
    if (existingEnd !== undefined) {
      placedEndById.set(task.id, existingEnd);
      unplaced.push({
        task,
        list: ref.list,
        ...(ref.day ? { day: ref.day } : {}),
        reason: 'already-scheduled',
      });
      continue;
    }

    const blockers = blockedBy(task, allTasks);
    const unselectedBlockers = blockers.filter((b) => !selectedIds.has(b.id) && !placedEndById.has(b.id));
    if (unselectedBlockers.length > 0) {
      unplacedIds.add(task.id);
      unplaced.push({
        task,
        list: ref.list,
        ...(ref.day ? { day: ref.day } : {}),
        reason: 'blocked',
        blockerIds: unselectedBlockers.map((b) => b.id),
      });
      continue;
    }

    if (!task.estimate || !Number.isFinite(task.estimate) || task.estimate <= 0) {
      unplacedIds.add(task.id);
      unplaced.push({
        task,
        list: ref.list,
        ...(ref.day ? { day: ref.day } : {}),
        reason: 'no-estimate',
      });
      continue;
    }

    let rawMinutes = task.estimate;
    if (useCalibration && calibration) {
      const calList = ref.list === 'inbox' ? (task.list ?? 'inbox') : undefined;
      const cal = estimateCalibration(calibration, task.tags?.[0], calList);
      if (cal && Number.isFinite(cal.ratio) && cal.ratio > 0) {
        rawMinutes = rawMinutes * cal.ratio;
      }
    }
    const duration = Math.max(STEP, ceilStep(rawMinutes));
    candidates.push({ ref, duration, blockers });
  }

  // Topological sort with deterministic priority ordering (Kahn's algorithm).
  const candidateById = new Map(candidates.map((c) => [c.ref.task.id, c]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const c of candidates) {
    inDegree.set(c.ref.task.id, 0);
    dependents.set(c.ref.task.id, []);
  }
  for (const c of candidates) {
    for (const b of c.blockers) {
      if (candidateById.has(b.id)) {
        inDegree.set(c.ref.task.id, (inDegree.get(c.ref.task.id) ?? 0) + 1);
        dependents.get(b.id)!.push(c.ref.task.id);
      }
    }
  }

  const ready: Candidate[] = [];
  for (const c of candidates) {
    if (inDegree.get(c.ref.task.id) === 0) ready.push(c);
  }
  const ordered: Candidate[] = [];
  while (ready.length > 0) {
    ready.sort(compareCandidates);
    const next = ready.shift()!;
    ordered.push(next);
    for (const depId of dependents.get(next.ref.task.id) ?? []) {
      const deg = (inDegree.get(depId) ?? 1) - 1;
      inDegree.set(depId, deg);
      if (deg === 0) ready.push(candidateById.get(depId)!);
    }
  }

  // Defensive: any candidate still with inDegree > 0 is part of a cycle.
  if (ordered.length < candidates.length) {
    const seen = new Set(ordered.map((c) => c.ref.task.id));
    for (const c of candidates) {
      if (!seen.has(c.ref.task.id)) {
        unplacedIds.add(c.ref.task.id);
        unplaced.push({
          task: c.ref.task,
          list: c.ref.list,
          ...(c.ref.day ? { day: c.ref.day } : {}),
          reason: 'blocked',
          blockerIds: c.blockers.map((b) => b.id),
        });
      }
    }
  }

  const sources = retainedBlocks.flatMap((b) => (b.source ? [b.source] : []));
  const buffer = settings.appointmentBuffer ?? 0;
  const busy = busyCalendarIntervals(events, windowStart, windowEnd, sources, date, buffer);
  const bufferedFixed = buffer > 0
    ? fixed.map((b) => (b.source ? { start: Math.max(windowStart, b.start - buffer), end: Math.min(windowEnd, b.end + buffer) } : b))
    : fixed;
  const gaps = computeGaps([...bufferedFixed, ...busy], windowStart, windowEnd);

  const placed: DraftPlacement[] = [];
  for (const c of ordered) {
    const { task, list, day } = c.ref;
    const failedBlockers = c.blockers.filter((b) => unplacedIds.has(b.id) || !placedEndById.has(b.id));
    if (failedBlockers.length > 0) {
      unplacedIds.add(task.id);
      unplaced.push({
        task,
        list,
        ...(day ? { day } : {}),
        reason: 'prereq-unplaced',
        blockerIds: failedBlockers.map((b) => b.id),
      });
      continue;
    }

    let earliestStart = windowStart;
    for (const b of c.blockers) {
      const end = placedEndById.get(b.id);
      if (end !== undefined) {
        earliestStart = Math.max(earliestStart, ceilStep(end));
      }
    }

    let chosenIndex = -1;
    let chosenStart = 0;
    for (let i = 0; i < gaps.length; i++) {
      const g = gaps[i];
      const start = Math.max(g.start, earliestStart);
      if (start + c.duration <= g.end) {
        chosenIndex = i;
        chosenStart = start;
        break;
      }
    }

    if (chosenIndex < 0) {
      unplacedIds.add(task.id);
      let largestGap = 0;
      for (const g of gaps) {
        const avail = g.end - Math.max(g.start, earliestStart);
        if (avail > largestGap) largestGap = avail;
      }
      if (largestGap <= 0) {
        unplaced.push({
          task,
          list,
          ...(day ? { day } : {}),
          reason: 'past-closing',
        });
      } else {
        unplaced.push({
          task,
          list,
          ...(day ? { day } : {}),
          reason: 'too-long',
          required: c.duration,
          largestGap,
        });
      }
      continue;
    }

    const g = gaps[chosenIndex];
    const start = chosenStart;
    const end = start + c.duration;
    const replacement: Interval[] = [];
    if (start - g.start >= STEP) replacement.push({ start: g.start, end: start });
    if (g.end - end >= STEP) replacement.push({ start: end, end: g.end });
    gaps.splice(chosenIndex, 1, ...replacement);

    const kind: Kind = c.duration >= deepThreshold ? 'deep' : 'shallow';
    const block: Block = {
      id: uid(),
      start,
      end,
      label: task.text,
      note: '',
      kind,
      task: list === 'day' ? { id: task.id, list: 'day', day: day ?? date } : { id: task.id, list: 'inbox' },
      ...(task.tags?.[0] ? { subject: task.tags[0] } : {}),
    };

    placed.push({
      task,
      list,
      ...(day ? { day } : {}),
      start,
      end,
      duration: c.duration,
      kind,
      block,
    });
    placedEndById.set(task.id, end);
  }

  placed.sort((a, b) => a.start - b.start || a.end - b.end || a.task.id.localeCompare(b.task.id));
  const finish = placed.length > 0 ? placed.reduce((m, p) => Math.max(m, p.end), 0) : null;

  return {
    windowStart,
    windowEnd,
    closing,
    reserveMinutes,
    fixed,
    placed,
    unplaced,
    finish,
  };
}

/**
 * Applies a drafted schedule plan to a DayDoc as a new revision column starting at `at`.
 * Closes the previous active column at `at` and appends a new column containing fixed + drafted blocks.
 * Returns `day` unchanged (no-op) when nothing was placed or columns are already at MAX_COLUMNS.
 */
export function applyScheduleDraft(day: DayDoc, plan: ScheduleDraftPlan, at: number): DayDoc {
  if (plan.placed.length === 0) return day;
  if (day.columns.length >= MAX_COLUMNS) return day;

  const prev = activeColumn(day);
  if (prev.from != null && at < prev.from + STEP) return day;

  const fixedBlocks: Block[] = plan.fixed
    .filter((b) => b.end > at)
    .map((b) => ({ ...b, id: uid(), start: Math.max(b.start, at) }));

  const draftedBlocks: Block[] = plan.placed.map((p) => ({
    ...p.block,
    id: uid(),
  }));

  const nextBlocks = [...fixedBlocks, ...draftedBlocks].sort(
    (a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id),
  );

  const nextCols: Column[] = [
    ...day.columns.slice(0, -1),
    { ...prev, closedAt: at },
    { from: at, closedAt: null, blocks: nextBlocks },
  ];

  return { ...day, columns: nextCols };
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
    return Math.max((col.from ?? r0) + STEP, r0, ceilStep(nowMinutes));
  }
  return Math.max(r0, col.from != null ? col.from + STEP : r0);
}
