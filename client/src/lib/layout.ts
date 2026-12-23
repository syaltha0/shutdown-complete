export type Interval = { start: number; end: number };

export type BusyCalendarEvent = Interval & {
  allDay?: boolean;
  declined?: boolean;
  partstat?: string;
  status?: string;
  free?: boolean;
  cal?: string;
  uid?: string;
  title?: string;
};

type MaterializedSource = {
  calendar: string;
  uid: string;
  date?: string;
};

/** Busy intervals from calendar events clipped to [start, end), ignoring all-day, declined/free and already-materialized events. */
export function busyCalendarIntervals(
  events: readonly BusyCalendarEvent[],
  start: number,
  end: number,
  materialized: readonly MaterializedSource[] = [],
  date?: string,
  buffer = 0,
): Interval[] {
  const pad = buffer > 0 ? buffer : 0;
  const out: Interval[] = [];
  for (const e of events) {
    if (e.allDay || e.declined || e.free) continue;
    if (e.partstat?.toUpperCase() === 'DECLINED' || e.status?.toUpperCase() === 'CANCELLED') continue;
    if (e.cal != null) {
      const uid = e.uid || JSON.stringify([e.title ?? '', e.start, e.end]);
      if (materialized.some((s) => s.calendar === e.cal && s.uid === uid && (!date || !s.date || s.date === date))) continue;
    }
    const s = Math.max(start, e.start - pad);
    const t = Math.min(end, e.end + pad);
    if (t > s) out.push({ start: s, end: t });
  }
  return out;
}

/** Shift a block and any following touching/colliding blocks by `delta` minutes if the chain fits before `dayEnd`. */
export function shiftTouchingBlocks<T extends Interval & { id: string }>(
  blocks: readonly T[],
  startBlockId: string,
  delta: number,
  dayEnd: number,
): { ok: true; blocks: T[]; shiftedIds: string[] } | { ok: false } {
  const first = blocks.find((b) => b.id === startBlockId);
  if (!first || delta <= 0) return { ok: false };
  const sorted = [...blocks].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  const chain = new Set<string>([first.id]);
  let frontier = first.end;
  let maxEnd = first.end;
  let changed = true;
  while (changed) {
    changed = false;
    for (const b of sorted) {
      if (chain.has(b.id)) continue;
      if (b.start >= first.start && b.start < frontier + delta) {
        chain.add(b.id);
        if (b.end > frontier) frontier = b.end;
        if (b.end > maxEnd) maxEnd = b.end;
        changed = true;
      }
    }
  }
  if (maxEnd + delta > dayEnd) return { ok: false };
  return {
    ok: true,
    shiftedIds: [...chain],
    blocks: blocks.map((b) => (chain.has(b.id) ? { ...b, start: b.start + delta, end: b.end + delta } : b)),
  };
}

/** Free time on the scheduling grid. Clip overlapping events before rounding each gap inward. */
export function freeIntervals(occupied: readonly Interval[], start: number, end: number, step: number): Interval[] {
  const gaps: Interval[] = [];
  let cursor = start;
  function addGap(until: number) {
    const left = Math.ceil(cursor / step) * step;
    const right = Math.floor(until / step) * step;
    if (right > left) gaps.push({ start: left, end: right });
  }
  for (const item of [...occupied].sort((a, b) => a.start - b.start)) {
    if (item.start >= end) break;
    if (item.end <= cursor || item.end <= item.start) continue;
    if (item.start > cursor) addGap(item.start);
    cursor = item.end;
  }
  addGap(end);
  return gaps;
}

/** Half-open intervals: touching blocks can reuse a lane. */
export function layoutBlocks(blocks: readonly (Interval & { id: string })[]) {
  const result = new Map<string, { lane: number; lanes: number }>();
  let group: { id: string; lane: number }[] = [];
  let ends: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    for (const b of group) result.set(b.id, { lane: b.lane, lanes: ends.length });
    group = []; ends = [];
  };
  for (const b of [...blocks].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))) {
    if (b.start >= groupEnd) flush();
    let lane = ends.findIndex(end => end <= b.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = b.end;
    group.push({ id: b.id, lane });
    groupEnd = Math.max(group.length === 1 ? -Infinity : groupEnd, b.end);
  }
  flush();
  return result;
}

/** Find a usable gap, shortening the default hour rather than crossing its end. */
export function suggestBlockStart(
  blocks: readonly Interval[],
  start: number,
  end: number,
  now?: number,
  length = 60,
  busy: readonly Interval[] = [],
): Interval & { noGap?: true } {
  const occupied = busy.length ? [...blocks, ...busy] : blocks;
  const sorted = [...occupied].sort((a, b) => a.start - b.start);
  let cursor = Math.max(start, now == null ? start : Math.ceil(now / 15) * 15);
  for (const b of sorted) {
    if (b.end <= cursor) continue;
    const gapEnd = Math.min(end, b.start);
    if (gapEnd - cursor >= Math.min(30, length)) return { start: cursor, end: Math.min(cursor + length, gapEnd) };
    cursor = Math.max(cursor, b.end);
  }
  if (end - cursor >= Math.min(30, length)) return { start: cursor, end: Math.min(cursor + length, end) };
  // No usable gap: keep a valid half hour inside the day; the editor warns on overlap.
  const lastEnd = Math.max(start, ...occupied.map(b => b.end));
  const fallback = Math.max(start, Math.min(end - 30, lastEnd));
  return { start: fallback, end: Math.min(end, fallback + length), noGap: true };
}

type MoveBlockResult<T extends Interval & { id: string }> =
  | { ok: true; block: T; start: number; end: number; snapped: boolean; sourceBlocks: T[]; targetBlocks: T[] }
  | { ok: false; reason: 'not-future' | 'not-found' | 'no-slot' };

/** Find the nearest free slot of `length` minutes within [dayStart, dayEnd] that does not overlap `occupied`. */
export function findNearestFreeSlot(
  occupied: readonly Interval[],
  desiredStart: number,
  length: number,
  dayStart: number,
  dayEnd: number,
): { start: number; end: number; snapped: boolean } | null {
  if (length <= 0 || length > dayEnd - dayStart) return null;
  const target = Math.max(dayStart, Math.min(dayEnd - length, desiredStart));
  const overlaps = occupied.some((b) => target < b.end && b.start < target + length);
  if (!overlaps) return { start: target, end: target + length, snapped: false };

  const sorted = [...occupied]
    .map((b) => ({ start: Math.max(dayStart, b.start), end: Math.min(dayEnd, b.end) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  let best: number | null = null;
  let bestDist = Infinity;
  const consider = (gapStart: number, gapEnd: number) => {
    if (gapEnd - gapStart < length) return;
    const cand = Math.max(gapStart, Math.min(target, gapEnd - length));
    const dist = Math.abs(cand - target);
    if (dist < bestDist || (dist === bestDist && (best == null || cand < best))) {
      best = cand;
      bestDist = dist;
    }
  };

  let cursor = dayStart;
  for (const b of sorted) {
    if (b.start > cursor) consider(cursor, b.start);
    if (b.end > cursor) cursor = b.end;
  }
  if (dayEnd > cursor) consider(cursor, dayEnd);
  return best == null ? null : { start: best, end: best + length, snapped: true };
}

/**
 * Move a future planned block from `sourceDate` to `targetDate` (same week) at `desiredStart`.
 * Keeps the block's identity and metadata; snaps to the nearest free slot of the same length on overlap,
 * or refuses if today/past or no free slot exists.
 */
export function moveBlockAcrossDays<T extends Interval & { id: string }>(args: {
  sourceDate: string;
  targetDate: string;
  todayDate: string;
  sourceBlocks: readonly T[];
  targetBlocks: readonly T[];
  blockId: string;
  desiredStart: number;
  dayStart: number;
  dayEnd: number;
}): MoveBlockResult<T> {
  const { sourceDate, targetDate, todayDate, sourceBlocks, targetBlocks, blockId, desiredStart, dayStart, dayEnd } = args;
  if (sourceDate <= todayDate || targetDate <= todayDate) return { ok: false, reason: 'not-future' };
  const block = sourceBlocks.find((b) => b.id === blockId);
  if (!block) return { ok: false, reason: 'not-found' };

  const sameDay = sourceDate === targetDate;
  const remainingSource = sourceBlocks.filter((b) => b.id !== blockId);
  const otherTarget = sameDay ? remainingSource : [...targetBlocks];
  const length = block.end - block.start;
  const slot = findNearestFreeSlot(otherTarget, desiredStart, length, dayStart, dayEnd);
  if (!slot) return { ok: false, reason: 'no-slot' };

  const moved: T = { ...block, start: slot.start, end: slot.end };
  const nextTarget = [...otherTarget, moved].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  return {
    ok: true,
    block: moved,
    start: slot.start,
    end: slot.end,
    snapped: slot.snapped,
    sourceBlocks: sameDay ? nextTarget : remainingSource,
    targetBlocks: nextTarget,
  };
}

/**
 * Persist a cross-day block move safely without losing or duplicating a block:
 * write the destination day first; only after it is confirmed, remove from the source day;
 * if the source write fails (e.g. 409 conflict), roll back the destination insert.
 */
export async function executeCrossDayMove<T extends Interval & { id: string }>(args: {
  sourceDate: string;
  targetDate: string;
  prevTargetBlocks: readonly T[];
  nextSourceBlocks: readonly T[];
  nextTargetBlocks: readonly T[];
  writeDay: (date: string, nextBlocks: T[]) => Promise<boolean>;
}): Promise<{ ok: true } | { ok: false; rolledBack: boolean }> {
  const { sourceDate, targetDate, prevTargetBlocks, nextSourceBlocks, nextTargetBlocks, writeDay } = args;
  if (sourceDate === targetDate) {
    const ok = await writeDay(sourceDate, [...nextTargetBlocks]);
    return ok ? { ok: true } : { ok: false, rolledBack: false };
  }
  const destOk = await writeDay(targetDate, [...nextTargetBlocks]);
  if (!destOk) return { ok: false, rolledBack: false };
  const srcOk = await writeDay(sourceDate, [...nextSourceBlocks]);
  if (srcOk) return { ok: true };
  const rolledBack = await writeDay(targetDate, [...prevTargetBlocks]);
  return { ok: false, rolledBack };
}

/**
 * Undo a cross-day or same-day block move by ID on the latest documents so concurrent edits on
 * either day survive. Fails with 'changed' if the moved block was edited or deleted after the move,
 * 'no-slot' if no free slot remains on the source day, or 'save-failed' if a write fails.
 */
export async function undoCrossDayMove<T extends Interval & { id: string }>(args: {
  sourceDate: string;
  targetDate: string;
  blockId: string;
  originalStart: number;
  originalEnd: number;
  movedStart: number;
  movedEnd: number;
  dayStart: number;
  dayEnd: number;
  readDay: (date: string) => Promise<T[]>;
  writeDay: (date: string, nextBlocks: T[]) => Promise<boolean>;
}): Promise<
  | { ok: true; sourceBlocks: T[]; targetBlocks: T[] }
  | { ok: false; reason: 'changed' | 'no-slot' | 'save-failed'; rolledBack: boolean }
> {
  const { sourceDate, targetDate, blockId, originalStart, originalEnd, movedStart, movedEnd, dayStart, dayEnd, readDay, writeDay } = args;
  const targetBlocks = await readDay(targetDate);
  const current = targetBlocks.find((b) => b.id === blockId);
  if (!current || current.start !== movedStart || current.end !== movedEnd) {
    return { ok: false, reason: 'changed', rolledBack: false };
  }

  const length = originalEnd - originalStart;
  const byTime = (a: T, b: T) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id);

  if (sourceDate === targetDate) {
    const other = targetBlocks.filter((b) => b.id !== blockId);
    const slot = findNearestFreeSlot(other, originalStart, length, dayStart, dayEnd);
    if (!slot) return { ok: false, reason: 'no-slot', rolledBack: false };
    const restored: T = { ...current, start: slot.start, end: slot.end };
    const nextBlocks = [...other, restored].sort(byTime);
    const ok = await writeDay(sourceDate, nextBlocks);
    return ok ? { ok: true, sourceBlocks: nextBlocks, targetBlocks: nextBlocks } : { ok: false, reason: 'save-failed', rolledBack: false };
  }

  const sourceBlocks = await readDay(sourceDate);
  if (sourceBlocks.some((b) => b.id === blockId)) {
    return { ok: false, reason: 'changed', rolledBack: false };
  }
  const slot = findNearestFreeSlot(sourceBlocks, originalStart, length, dayStart, dayEnd);
  if (!slot) return { ok: false, reason: 'no-slot', rolledBack: false };

  const restored: T = { ...current, start: slot.start, end: slot.end };
  const nextSourceBlocks = [...sourceBlocks, restored].sort(byTime);
  const nextTargetBlocks = targetBlocks.filter((b) => b.id !== blockId);

  const srcOk = await writeDay(sourceDate, nextSourceBlocks);
  if (!srcOk) return { ok: false, reason: 'save-failed', rolledBack: false };

  const tgtOk = await writeDay(targetDate, nextTargetBlocks);
  if (tgtOk) return { ok: true, sourceBlocks: nextSourceBlocks, targetBlocks: nextTargetBlocks };

  const latestSource = await readDay(sourceDate);
  const rolledBack = await writeDay(sourceDate, latestSource.filter((b) => b.id !== blockId));
  return { ok: false, reason: 'save-failed', rolledBack };
}


interface Settling extends Interval { id: string; kind?: string; source?: unknown }
const LEAST = 15;
/**
 * Room for a block that was just moved or resized to `moved`: a neighbour it touches a little gives up that part, one it
 * covers more moves down into free time (taking along only what is in its way). Appointments and calendar events keep
 * their hour, and so does a pair that already overlapped; where nothing fits, the two stay side by side as before.
 * Returns the new times of the neighbours that change, by id.
 */
export function makeRoom(blocks: readonly Settling[], moved: Interval & { id: string }, dayEnd: number): Map<string, Interval> {
  const changes = new Map<string, Interval>(), later = new Map<string, Interval>();
  const was = blocks.find((b) => b.id === moved.id);
  const over = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
  const worth = (cut: number, length: number) => cut <= length / 2 && length - cut >= LEAST;
  const others = blocks.filter((b) => b.id !== moved.id).sort((a, b) => a.start - b.start || a.end - b.end);
  // what stays put: appointments, calendar events, and what shared its time with the block before
  const fixed = others.filter((b) => b.kind === 'meeting' || b.source || (was && over(b, was)));
  let edge = moved.end;
  for (const b of others) {
    if (fixed.includes(b) || b.end <= moved.start) continue;
    const length = b.end - b.start;
    if (b.start < moved.start && b.end <= moved.end && worth(b.end - moved.start, length)) {
      changes.set(b.id, { start: b.start, end: moved.start });
      continue;
    }
    if (b.start >= edge) break; // free time reached: everything after it stays
    // the start is given up when that is little, else the whole block goes on after what is before it
    const next = b.start >= moved.start && worth(edge - b.start, length) ? { start: edge, end: b.end } : { start: edge, end: edge + length };
    if (next.end > dayEnd || fixed.some((x) => over(x, next))) return changes; // no room: side by side, as before
    later.set(b.id, next);
    edge = next.end;
  }
  for (const [id, time] of later) changes.set(id, time);
  return changes;
}
