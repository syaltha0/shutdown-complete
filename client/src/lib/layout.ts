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
): Interval[] {
  const out: Interval[] = [];
  for (const e of events) {
    if (e.allDay || e.declined || e.free) continue;
    if (e.partstat?.toUpperCase() === 'DECLINED' || e.status?.toUpperCase() === 'CANCELLED') continue;
    if (e.cal != null) {
      const uid = e.uid || JSON.stringify([e.title ?? '', e.start, e.end]);
      if (materialized.some((s) => s.calendar === e.cal && s.uid === uid && (!date || !s.date || s.date === date))) continue;
    }
    const s = Math.max(start, e.start);
    const t = Math.min(end, e.end);
    if (t > s) out.push({ start: s, end: t });
  }
  return out;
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
