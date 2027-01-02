import { estimateCalibration, type calibrateEstimates } from './calibration';
import { interruptionReserves } from './forecast';
import { busyCalendarIntervals, freeIntervals, type BusyCalendarEvent, type Interval } from './layout';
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
import { ceilDraftStep as ceilStep, compareCandidates, draftTaskBlock, DRAFT_STEP as STEP, scheduledDraftEnd, type DraftTaskRef } from './draftEligibility';

export { collectEligibleDraftTasks, draftRevisionPoint, draftTaskBlock, heldForLater, openingTasks, tasksThatFit, type DraftTaskRef } from './draftEligibility';


export type DraftUnplacedReason =
  | 'no-estimate'
  | 'blocked'
  | 'prereq-unplaced'
  | 'too-long'
  | 'past-closing'
  | 'already-scheduled';

export interface ScheduleDraftOptions {
  /** Multiply task estimates by historical calibration ratio when available. Default: false. */
  useCalibration?: boolean;
  /** Trim usable window end by settings.interruptionReserve %. Default: true. */
  applyReserve?: boolean;
  /** Minimum block duration (minutes) classified as 'deep'; shorter blocks are 'shallow'. Default: 45. */
  deepThreshold?: number;
  /** Keep all existing blocks after `from` as fixed anchors (true); if false, keep only meetings and calendar-sourced blocks. Default: true. */
  keepExisting?: boolean;
  /** A task can use separate gaps only if explicitly chosen and no single gap fits. */
  splitTaskIds?: ReadonlySet<string>;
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
  part?: { index: number; count: number };
}

export interface DraftUnplaced {
  task: Item;
  list: 'inbox' | 'day';
  day?: string;
  reason: DraftUnplacedReason;
  required?: number;
  largestGap?: number;
  splitCount?: number;
  blockerIds?: string[];
}

export interface ScheduleDraftPlan {
  windowStart: number;
  windowEnd: number;
  closing: number;
  reserveMinutes: number;
  /** Grid-aligned openings left after protecting calendar time and placing the draft. */
  openings: Interval[];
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

// Newly released tasks can outrank everything already waiting. A min-heap
// keeps the next choice at the root, with arrival order breaking exact ties
// just as the previous stable sort did.
type ReadyEntry = { candidate: Candidate; sequence: number };
const compareReady = (a: ReadyEntry, b: ReadyEntry) =>
  compareCandidates(a.candidate, b.candidate) || a.sequence - b.sequence;

class ReadyTasks {
  private heap: ReadyEntry[] = [];
  private sequence = 0;

  get length() { return this.heap.length; }

  push(candidate: Candidate) {
    const entry = { candidate, sequence: this.sequence++ };
    const heap = this.heap;
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compareReady(heap[parent], entry) <= 0) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = entry;
  }

  take(): Candidate {
    const heap = this.heap;
    const first = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1;
        if (child + 1 < heap.length && compareReady(heap[child + 1], heap[child]) < 0) child++;
        if (compareReady(last, heap[child]) <= 0) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return first.candidate;
  }
}

function isFixedAnchor(b: Block, keepExisting: boolean): boolean {
  return keepExisting || b.kind === 'meeting' || Boolean(b.source);
}

const MIN_PART = 30;
type Slot = Interval & { gap: number };

/** Prefer one block, then the fewest parts, then the earliest feasible finish.
 * Return a complete proposal before reserving any of the day's gaps. */
function proposeSlots(gaps: Interval[], earliest: number, minutes: number): Slot[] {
  const usable: Slot[] = [];
  for (const [gap, { start, end }] of gaps.entries()) {
    const at = Math.max(start, earliest);
    if (end - at >= minutes) return [{ gap, start: at, end: at + minutes }];
    if (end - at >= MIN_PART) usable.push({ gap, start: at, end });
  }
  const size = (s: Slot) => s.end - s.start;
  const longestFirst = (a: Slot, b: Slot) => size(b) - size(a) || a.start - b.start;
  let capacity = 0;
  let count = 0;
  for (const slot of [...usable].sort(longestFirst)) {
    capacity += size(slot);
    count++;
    if (capacity >= minutes) break;
  }
  if (capacity < minutes || count * MIN_PART > minutes) return [];

  // Keep the longest gaps in each prefix until that many parts can finish the job.
  const chosen: Slot[] = [];
  capacity = 0;
  for (const slot of usable) {
    chosen.push(slot);
    capacity += size(slot);
    if (chosen.length > count) {
      chosen.sort(longestFirst);
      capacity -= size(chosen.pop()!);
    }
    if (capacity >= minutes) break;
  }
  let left = minutes;
  return chosen.sort((a, b) => a.start - b.start).map((slot, i) => {
    const take = Math.min(size(slot), left - (count - i - 1) * MIN_PART);
    left -= take;
    return { ...slot, end: slot.start + take };
  });
}

/** Place selected open tasks in 15-minute-aligned gaps around fixed anchors. */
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
      openings: [],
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
  const byId = new Map(allTasks.map(task => [task.id, task]));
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

    const blockers = blockedBy(task, byId);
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

  const ready = new ReadyTasks();
  for (const c of candidates) {
    if (inDegree.get(c.ref.task.id) === 0) ready.push(c);
  }
  const ordered: Candidate[] = [];
  while (ready.length > 0) {
    const next = ready.take();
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
  const gaps = freeIntervals([...bufferedFixed, ...busy], windowStart, windowEnd, STEP);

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

    const slots = proposeSlots(gaps, earliestStart, c.duration);
    if (!slots.length || (slots.length > 1 && !options.splitTaskIds?.has(task.id))) {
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
          ...(slots.length > 1 ? { splitCount: slots.length } : {}),
        });
      }
      continue;
    }

    // Reserve from the end so earlier gap indices remain valid.
    for (let i = slots.length - 1; i >= 0; i--) {
      const { gap, start, end } = slots[i];
      const g = gaps[gap];
      const replacement: Interval[] = [];
      if (start > g.start) replacement.push({ start: g.start, end: start });
      if (end < g.end) replacement.push({ start: end, end: g.end });
      gaps.splice(gap, 1, ...replacement);

      const duration = end - start;
      const block = draftTaskBlock(c.ref, date, start, end, deepThreshold);
      placed.push({
        task, list, ...(day ? { day } : {}), start, end, duration, kind: block.kind, block,
        ...(slots.length > 1 ? { part: { index: i + 1, count: slots.length } } : {}),
      });
    }
    placedEndById.set(task.id, slots[slots.length - 1].end);
  }

  placed.sort((a, b) => a.start - b.start || a.end - b.end || a.task.id.localeCompare(b.task.id));
  const finish = placed.length > 0 ? placed.reduce((m, p) => Math.max(m, p.end), 0) : null;

  return {
    windowStart,
    windowEnd,
    closing,
    reserveMinutes,
    fixed,
    openings: gaps,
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
