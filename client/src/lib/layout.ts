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

export type MaterializedSource = {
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
