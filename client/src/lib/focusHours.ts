import type { DayDoc } from './model';

export const FOCUS_HOURS_DAYS = 28;
export const FOCUS_HOURS_MIN_SESSIONS = 10;

export interface FocusHourBar {
  hour: number;
  minutes: number;
}

export interface FocusPeakWindow {
  startHour: number;
  endHour: number;
  minutes: number;
}

export interface FocusHoursResult {
  sessionCount: number;
  totalMinutes: number;
  hours: number[];
  bars: FocusHourBar[];
  peak: FocusPeakWindow | null;
  enough: boolean;
}

/** Shift a YYYY-MM-DD date string by delta days using UTC calendar arithmetic. */
function shiftDay(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** First inclusive day of the 28-day focus-by-hour window ending on `today`. */
export function focusHoursStart(today: string): string {
  return shiftDay(today, -(FOCUS_HOURS_DAYS - 1));
}

/** Format an integer hour (0..24) as H:00, e.g. 9 -> "9:00". */
export function formatHour(hour: number): string {
  return `${hour}:00`;
}

/**
 * Aggregate timer focus sessions over the last 28 days into focused minutes per local hour of the day.
 * Sessions with `source === 'manual'` are excluded because they have no real start time.
 * Sessions crossing an hour boundary are split proportionally across local hours.
 */
export function aggregateFocusHours(
  docs: Iterable<[string, DayDoc]>,
  today: string,
): FocusHoursResult {
  const from = focusHoursStart(today);
  const hours = new Array<number>(24).fill(0);
  let sessionCount = 0;

  for (const [key, doc] of docs) {
    if (!key.startsWith('day:')) continue;
    const day = key.slice(4);
    if (day < from || day > today) continue;

    for (const s of doc?.focus?.sessions ?? []) {
      if (s.source === 'manual') continue;
      if (!s.start || !Number.isFinite(s.minutes) || s.minutes <= 0) continue;
      const startMs = Date.parse(s.start);
      if (!Number.isFinite(startMs)) continue;
      const endMs = s.end ? Date.parse(s.end) : NaN;

      sessionCount += 1;
      // FocusSession stores only start, end, and worked minutes (no per-span pause timestamps).
      // When end > start, cap credited time to the wall-clock span [start, end). If worked minutes
      // are shorter than the wall-clock span (e.g. a paused session), spread them evenly across
      // [start, end) rather than concentrating them at the end.
      let curMs = startMs;
      let remainingWall = s.minutes;
      let rate = 1;
      if (Number.isFinite(endMs) && endMs > startMs) {
        const wallMin = (endMs - startMs) / 60000;
        remainingWall = wallMin;
        rate = s.minutes < wallMin ? s.minutes / wallMin : 1;
      }

      while (remainingWall > 1e-9) {
        const cur = new Date(curMs);
        const h = cur.getHours();
        const minsIntoHour = cur.getMinutes() + cur.getSeconds() / 60 + cur.getMilliseconds() / 60000;
        const leftInHour = 60 - minsIntoHour;
        const wallChunk = Math.min(remainingWall, leftInHour);
        hours[h] += wallChunk * rate;
        remainingWall -= wallChunk;
        curMs += wallChunk * 60000;
      }
    }
  }

  const rounded = hours.map((v) => Math.round(v * 10) / 10);
  const totalMinutes = Math.round(hours.reduce((s, v) => s + v, 0) * 10) / 10;
  const bars: FocusHourBar[] = [];
  for (let h = 0; h < 24; h++) {
    if (rounded[h] > 0) bars.push({ hour: h, minutes: rounded[h] });
  }

  let peak: FocusPeakWindow | null = null;
  if (totalMinutes > 0) {
    let best2: FocusPeakWindow = { startHour: 0, endHour: 2, minutes: -1 };
    for (let h = 0; h <= 22; h++) {
      const m = hours[h] + hours[h + 1];
      if (m > best2.minutes) best2 = { startHour: h, endHour: h + 2, minutes: m };
    }
    let best3: FocusPeakWindow = { startHour: 0, endHour: 3, minutes: -1 };
    for (let h = 0; h <= 21; h++) {
      const m = hours[h] + hours[h + 1] + hours[h + 2];
      if (m > best3.minutes) best3 = { startHour: h, endHour: h + 3, minutes: m };
    }
    const use3 =
      best3.minutes >= best2.minutes * 1.25 &&
      hours[best3.startHour] > 0 &&
      hours[best3.startHour + 2] > 0;
    const chosen = use3 ? best3 : best2;
    peak = {
      startHour: chosen.startHour,
      endHour: chosen.endHour,
      minutes: Math.round(chosen.minutes * 10) / 10,
    };
  }

  return {
    sessionCount,
    totalMinutes,
    hours: rounded,
    bars,
    peak,
    enough: sessionCount >= FOCUS_HOURS_MIN_SESSIONS && totalMinutes > 0,
  };
}
