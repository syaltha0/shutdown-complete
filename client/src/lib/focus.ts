// The focus timer (pomodoro), kept inside the day's document so it survives a reload and shows on every device.
// A finished focus session is logged on the day; if it ran in a deep-work block, its time is added to the
// focus metric (Deep work, in hours) so the daily metrics fill themselves in.
import { addDays, today } from './dates';
import {
  activeColumn, defaultFocus, emptyDay, emptyInbox, readLegacyView, uid, type Block, type DayDoc, type InboxDoc, type FocusActive, type FocusSession, type FocusPhase, type FocusSettings, type Kind, type Settings,
} from './model';
import { refreshKey, updateKey, useDoc } from './useDoc';
import { showNotification } from './pwa';

export const focusMinutes = (d: DayDoc) => (d.focus?.sessions ?? []).reduce((s, x) => s + x.minutes, 0);
/** A manual metric overrides the measured total, including an explicit zero. */
export function dayFocus(day: DayDoc | null | undefined, settings: Settings) {
  const value = day?.metrics?.[settings.focus?.metricId ?? 'deep'];
  const manual = typeof value === 'number' && Number.isFinite(value);
  return { minutes: manual ? Math.max(0, Math.round(value * 60)) : day ? focusMinutes(day) : 0, sessions: day?.focus?.sessions?.length ?? 0, manual };
}
export const focusCount = (d: DayDoc) => (d.focus?.sessions ?? []).length;

/** The sessions of the cycle now under way: those logged since the cycle last began (the day's start, or "Reset cycle"). A long break follows every `longEvery` of them. */
export function cycleDone(f?: { sessions: unknown[]; cycleFrom?: number; skippedRounds?: number } | null): number {
  // time added afterwards on the end-of-day screen is not a round of the timer
  const n = (f?.sessions ?? []).filter((s) => (s as { source?: string } | null)?.source !== 'manual').length;
  // a round skipped without counting time still moves the cycle on (the dots and "Session n/N" advance)
  return n - Math.max(0, Math.min(n, Math.floor(f?.cycleFrom ?? 0))) + Math.max(0, Math.floor(f?.skippedRounds ?? 0));
}

/** The longest a phase can run, +5 min included (a stuck tab or a stray script cannot make it endless). */
export const MAX_PLANNED = 240;
/** Soft cap for a Flowtime (count-up) focus session: 3 hours, after which it finishes automatically. */
export const FLOWTIME_MAX_MIN = 180;

export type FocusMode = 'fixed' | 'flowtime';
export function readFocusMode(settings?: Settings): FocusMode {
  return settings?.views?.focus?.mode ?? (readLegacyView('sc:focus:mode') === 'flowtime' ? 'flowtime' : 'fixed');
}

export function secondsLeft(a: FocusActive, now = Date.now()): number {
  const total = a.plannedMin * 60;
  if (a.pausedLeft != null) return Math.max(0, Math.min(total, a.pausedLeft));
  const ran = (now - Date.parse(a.startedAt)) / 1000;
  if (!Number.isFinite(ran)) return 0;
  // a clock set back (or a start written by a device whose clock runs ahead) never shows more than the phase holds
  return Math.max(0, Math.min(total, Math.round(total - ran)));
}

/** Elapsed seconds in the running phase (used for count-up Flowtime display and logging). */
export function secondsElapsed(a: FocusActive, now = Date.now()): number {
  return Math.max(0, a.plannedMin * 60 - secondsLeft(a, now));
}

/** Proportional break in whole minutes for a Flowtime session: pct% of elapsed minutes, clamped to [min, max]. */
export function flowtimeBreakMin(elapsedMin: number, f?: Partial<FocusSettings>): number {
  const pct = f?.flowBreakPct ?? 20;
  const min = f?.flowBreakMin ?? 5;
  const max = Math.max(min, f?.flowBreakMax ?? 20);
  return Math.max(min, Math.min(max, Math.round((elapsedMin * pct) / 100)));
}

export const settingsFocus = (s: Settings): FocusSettings => ({ ...defaultFocus(), ...(s.focus || {}) });

const dayKey = (d = today()) => `day:${d}`;

/** A block's explicit task reference must resolve in the same planning day. */
export function sourceDayTask(block: Block, day: DayDoc, date: string) {
  const ref = block.task;
  if (ref && ref.list !== 'inbox' && (!ref.day || ref.day === date)) return day.tasks.find(t => t.id === ref.id);
}

/**
 * The day document that holds the running timer: today's, or yesterday's while a session begun before midnight is
 * still on (its time is logged on the day it began). Screens pass `key` to the actions below.
 */
export function useFocusDay() {
  const d = today();
  const own = useDoc<DayDoc>(dayKey(d), emptyDay);
  const prev = useDoc<DayDoc>(dayKey(addDays(d, -1)), emptyDay);
  const carried = !own.value?.focus?.active && prev.value?.focus?.active ? prev.value.focus.active : null;
  return { ...own, active: carried ?? own.value?.focus?.active ?? null, key: carried ? dayKey(addDays(d, -1)) : dayKey(d), holder: carried ? prev.value : own.value };
}

/** Fetch the day again (another device may have paused, extended or ended the timer); unsaved edits stay. */
export const refreshFocus = (key = dayKey()) => refreshKey(key);
const withFocus = (d: DayDoc) => ({ ...d, focus: d.focus ?? { active: null, sessions: [] } });

export function startFocus(opts: { blockId: string | null; label: string; phase?: FocusPhase; minutes: number; startedAt?: string; roomId?: string; task?: FocusActive['task']; intent?: string; breakMin?: number; countUp?: true; ifIdle?: boolean }) {
  askToNotify();
  const date = today();
  return updateKey<DayDoc>(dayKey(date), emptyDay, (d) => {
    const x = withFocus(d);
    // started before the day's document had loaded (the palette): never replace a session already running
    if (opts.ifIdle && x.focus.active) return d;
    const block = opts.blockId && activeColumn(d).blocks.find(b => b.id === opts.blockId);
    const source = block && !opts.task && (opts.phase ?? 'focus') === 'focus' ? sourceDayTask(block, d, date) : undefined;
    const task = opts.task ?? (source && { id: source.id, text: source.text, day: true });
    const countUp = opts.countUp && (opts.phase ?? 'focus') === 'focus' ? true : undefined;
    return { ...x, focus: { ...x.focus, active: {
      phase: opts.phase ?? 'focus', startedAt: opts.startedAt ?? new Date().toISOString(), plannedMin: countUp ? FLOWTIME_MAX_MIN : Math.min(MAX_PLANNED, Math.max(1, Math.round(opts.minutes) || 1)),
      pausedLeft: null, blockId: opts.blockId, label: opts.label.slice(0, 200), ...(opts.roomId ? { roomId: opts.roomId } : {}), ...(task ? { task } : {}),
      ...(opts.intent?.trim() ? { intent: opts.intent.trim().slice(0, INTENT_MAX) } : {}), ...(opts.breakMin ? { breakMin: opts.breakMin } : {}), ...(countUp ? { countUp: true as const } : {}),
    } } };
  });
}

export function pauseFocus(key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    const a = d.focus?.active;
    if (!a || a.pausedLeft != null) return d;
    return { ...d, focus: { ...d.focus!, active: { ...a, pausedLeft: secondsLeft(a) } } };
  });
}

export function resumeFocus(key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    const a = d.focus?.active;
    if (!a || a.pausedLeft == null) return d;
    // restart the clock so that exactly pausedLeft seconds remain
    const startedAt = new Date(Date.now() - (a.plannedMin * 60 - a.pausedLeft) * 1000).toISOString();
    return { ...d, focus: { ...d.focus!, active: { ...a, startedAt, pausedLeft: null } } };
  });
}

/** Adds minutes to the running phase (a running one gets later end, a paused one more time left). */
export function extendFocus(min = 5, key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    const a = d.focus?.active;
    if (!a || (a.countUp && a.phase === 'focus')) return d;
    const add = Math.min(min, MAX_PLANNED - a.plannedMin);
    if (add <= 0) return d;
    return { ...d, focus: { ...d.focus!, active: { ...a, plannedMin: a.plannedMin + add, ...(a.pausedLeft != null ? { pausedLeft: secondsLeft(a) + add * 60 } : {}) } } };
  });
}

/**
 * How many minutes further back a running focus phase can be said to have begun: the clock keeps a minute to run, and
 * the time does not reach into the session before it.
 */
export function earlierBy(a: FocusActive, sessions: readonly FocusSession[] = [], now = Date.now()): number {
  if (a.phase !== 'focus' || a.roomId) return 0;
  const began = now - secondsElapsed(a, now) * 1000;
  const before = Math.max(0, ...sessions.filter((s) => s.source !== 'manual').map((s) => Date.parse(s.end)).filter(Number.isFinite));
  return Math.max(0, Math.min(Math.floor((secondsLeft(a, now) - 60) / 60), before ? Math.floor((began - before) / 60_000) : MAX_PLANNED));
}
/** The running focus phase began `min` minutes before it was started (or, negative, that is taken back). */
export function beganEarlier(min: number, key = dayKey(), phase: FocusPhase = 'focus') {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    const a = d.focus?.active;
    if (!a || a.phase !== phase || a.roomId) return d;
    const by = min > 0 ? Math.min(min, earlierBy(a, d.focus!.sessions)) : Math.max(min, -Math.floor(secondsElapsed(a) / 60));
    if (!by) return d;
    return { ...d, focus: { ...d.focus!, active: a.pausedLeft != null ? { ...a, pausedLeft: a.pausedLeft - by * 60 } : { ...a, startedAt: new Date(Date.parse(a.startedAt) - by * 60_000).toISOString() } } };
  });
}

/** A skipped focus phase that ran no longer than this is dropped without asking and without counting. */
const SKIP_FREE_SEC = 60;
/** What a skipped focus phase counts for: the time run so far, the whole planned session, or nothing. */
export type SkipCount = 'elapsed' | 'full' | 'none';

/** What skipping the running phase needs: a break (or a focus phase within its first seconds, or a count-up phase) goes at once, a longer fixed focus phase asks. */
export function skipPlan(a: FocusActive, now = Date.now()) {
  const ran = a.plannedMin * 60 - secondsLeft(a, now);
  return { ask: a.phase === 'focus' && !a.countUp && ran > SKIP_FREE_SEC, elapsedMin: Math.max(1, Math.round(ran / 60)), fullMin: a.plannedMin, count: (a.phase === 'focus' && ran <= SKIP_FREE_SEC ? 'none' : 'elapsed') as SkipCount };
}

/** The longest intent a session keeps. */
const INTENT_MAX = 140;

/** Starts the cycle of rounds over: the next focus session is round one again. The logged sessions and totals stay. */
export function resetCycle(key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => (d.focus ? { ...d, focus: { ...d.focus, cycleFrom: (d.focus.sessions ?? []).length, skippedRounds: 0 } } : d));
}

/**
 * Ties a logged session to one of the day's blocks afterwards (or back to no block, with `blockId` null): its name and
 * kind follow the block, and the focus metric gains or gives back its minutes as it moves in or out of deep work.
 */
export function linkSession(_settings: Settings, sessionId: string, blockId: string | null, freeLabel: string, key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    const x = withFocus(d);
    const old = x.focus.sessions.find((s) => s.id === sessionId);
    if (!old) return d;
    const block = blockId ? x.columns.flatMap((c) => c.blocks).find((b) => b.id === blockId) : undefined;
    if (blockId && !block) return d;
    const kind: Kind | null = block?.kind ?? null;
    const next: FocusSession = { ...old, blockId: block?.id ?? null, label: block ? block.label || old.label : freeLabel, kind, subject: block?.subject };
    if (!block) delete next.subject;
    let metrics = x.metrics;
    return { ...x, metrics, focus: { ...x.focus, sessions: x.focus.sessions.map((s) => (s.id === sessionId ? next : s)) } };
  });
}

export function cancelFocus(key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => (d.focus ? { ...d, focus: { ...d.focus, active: null } } : d));
}

/** Save or clear the one-line resume note on a block in the day document. */
export function setBlockResumeNote(blockId: string, note: string, key = dayKey()) {
  const trimmed = note.trim();
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    let changed = false;
    const columns = d.columns.map((c) => ({
      ...c,
      blocks: c.blocks.map((b) => {
        if (b.id !== blockId) return b;
        if ((b.resumeNote ?? '') === trimmed) return b;
        changed = true;
        if (!trimmed) {
          const { resumeNote: _, ...rest } = b;
          return rest;
        }
        return { ...b, resumeNote: trimmed };
      }),
    }));
    return changed ? { ...d, columns } : d;
  });
}

/** Return the block's own resume note, or one left on an earlier block with the same task or label in the same day. */
export function findResumeNote(block: Block | null | undefined, day?: DayDoc | null): string | undefined {
  if (!block) return undefined;
  const own = block.resumeNote?.trim();
  if (own) return own;
  if (!day) return undefined;
  const label = block.label.trim().toLowerCase();
  const taskId = block.task?.id;
  if (!label && !taskId) return undefined;
  for (let ci = day.columns.length - 1; ci >= 0; ci--) {
    const blocks = day.columns[ci].blocks;
    for (let bi = blocks.length - 1; bi >= 0; bi--) {
      const other = blocks[bi];
      if (other.id === block.id) continue;
      const note = other.resumeNote?.trim();
      if (!note) continue;
      if (taskId && other.task?.id === taskId) return note;
      if (!taskId && !other.task?.id && label && other.label.trim().toLowerCase() === label) return note;
    }
  }
  return undefined;
}

/** Build the next auto-started focus phase after a break ends, preserving count-up (Flowtime) mode. */
export function nextFocusAfterBreak(a: FocusActive, f: FocusSettings, nowIso = new Date().toISOString()): FocusActive {
  const countUp = a.countUp ? (true as const) : undefined;
  return {
    phase: 'focus',
    startedAt: nowIso,
    plannedMin: countUp ? FLOWTIME_MAX_MIN : f.focusMin,
    pausedLeft: null,
    blockId: a.blockId,
    label: a.label,
    ...(a.task ? { task: a.task } : {}),
    ...(countUp ? { countUp } : {}),
  };
}

/** When the break ended: its planned end if that was just now (so every open tab starts the same next round), else this moment. */
function breakEnd(a: FocusActive) {
  const planned = Date.parse(a.startedAt) + a.plannedMin * 60_000;
  return new Date(Math.abs(Date.now() - planned) < 5_000 ? planned : Date.now()).toISOString();
}

/** One open tab announces the end of a phase; the others stay silent. */
export async function claimAnnouncement(id: string): Promise<boolean> {
  const claim = () => {
    try {
      if (localStorage.getItem('sc-announced') === id) return false;
      localStorage.setItem('sc-announced', id);
    } catch { /* storage unavailable: better twice than never */ }
    return true;
  };
  return navigator.locks ? navigator.locks.request('sc-announce', claim) : claim();
}

/**
 * Ends the running phase. A focus phase that ran at least a minute is logged (early or on time) and the right break
 * starts; a break simply ends. Returns what happened so the caller can chime.
 * `startedAt` names the phase the caller saw: if it has changed since (a second click, another device), nothing
 * happens, so a double click on "Finish now" cannot also skip the break it started.
 */
export async function finishPhase(settings: Settings, early = false, opts: { key?: string; startedAt?: string; count?: SkipCount } = {}): Promise<'logged' | 'skipped' | 'break-over' | 'none'> {
  const f = settingsFocus(settings);
  let result: 'logged' | 'skipped' | 'break-over' | 'none' = 'none';
  let toList: { id: string; minutes: number } | null = null;
  const key = opts.key ?? dayKey();
  await updateKey<DayDoc>(key, emptyDay, (d) => {
    const x = withFocus(d);
    const a = x.focus.active;
    if (!a) return d;
    if (opts.startedAt && a.startedAt !== opts.startedAt) return d;
    const left = secondsLeft(a);
    if (!early && left > 0) return d; // not finished yet (another device may have resumed or extended it)
    if (a.phase !== 'focus') { result = 'break-over'; return { ...x, focus: { ...x.focus, active: !early && f.autoFocus ? nextFocusAfterBreak(a, f, breakEnd(a)) : null } }; }
    // what counts: the time run so far (default), the whole planned session, or nothing (a skip within the first seconds)
    if (early && a.plannedMin * 60 - left <= SKIP_FREE_SEC) { result = 'skipped'; return { ...x, focus: { ...x.focus, active: null } }; }
    const count = opts.count ?? 'elapsed';
    const minutes = count === 'none' ? 0 : count === 'full' ? a.plannedMin : Math.round((a.plannedMin * 60 - left) / 60);
    if (minutes < 1 && count !== 'none') return { ...x, focus: { ...x.focus, active: null } };
    const block = x.columns.flatMap((c) => c.blocks).find((b) => b.id === a.blockId);
    // named after the phase: two tabs or devices that end it at the same moment write the same record, not two
    const phaseId = `f${Date.parse(a.startedAt).toString(36)}`;
    const kind: Kind | null = block?.kind ?? null;
    let sessions = x.focus.sessions, tasks = x.tasks, metrics = x.metrics, session: FocusSession | null = null;
    if (minutes >= 1) {
      // a phase that ran out while the tab slept (or the laptop was shut) ended at its planned time, not now
      const plannedEnd = Date.parse(a.startedAt) + a.plannedMin * 60_000;
      const stop = new Date(a.pausedLeft == null && left === 0 ? plannedEnd : Date.now());
      session = { id: x.focus.sessions.some((s) => s.id === phaseId) ? uid() : phaseId, blockId: a.blockId, label: a.label, kind, subject: block?.subject, start: new Date(stop.getTime() - minutes * 60000).toISOString(), end: stop.toISOString(), minutes, ...(a.task ? { taskId: a.task.id, taskText: a.task.text, taskDay: a.task.day ? key.slice(4) : null } : {}), ...(a.intent ? { intent: a.intent } : {}) };
      // the minutes add up on the task worked on: a day's task here, a listed one in the lists below
      tasks = a.task?.day ? x.tasks.map((t) => (t.id === a.task!.id ? { ...t, spent: (t.spent ?? 0) + minutes } : t)) : x.tasks;
      if (a.task && !a.task.day) toList = { id: a.task.id, minutes };
      sessions = [...sessions, session];
      const def = settings.metrics.find((m) => m.id === f.metricId && m.kind === 'number');
      if (def && kind === 'deep') {
        const prev = typeof metrics[def.id] === 'number' ? (metrics[def.id] as number) : 0;
        metrics = { ...metrics, [def.id]: Math.round((prev + minutes / 60) * 100) / 100 };
      }
    }
    const end = session ? new Date(session.end) : new Date();
    // every finished or skipped focus round moves the cycle on, counted or not
    const skippedRounds = (x.focus.skippedRounds ?? 0) + (session ? 0 : 1);
    const long = !a.countUp && cycleDone({ sessions, cycleFrom: x.focus.cycleFrom, skippedRounds }) % Math.max(1, f.longEvery) === 0;
    const breakMin = a.countUp ? flowtimeBreakMin(minutes, f) : long ? f.longMin : (a.breakMin ?? f.shortMin);
    result = session ? 'logged' : 'skipped';
    return {
      ...x, metrics, tasks,
      focus: { ...x.focus, sessions, skippedRounds, active: {
        phase: long ? 'long' : 'short', startedAt: end.toISOString(), plannedMin: breakMin,
        pausedLeft: f.autoBreak === false ? breakMin * 60 : null, blockId: a.blockId, label: a.label, ...(session ? { sessionId: session.id } : {}), ...(a.task ? { task: a.task } : {}), ...(a.countUp ? { countUp: true as const } : {}),
      } },
    };
  });
  const add = toList as { id: string; minutes: number } | null;
  if (add) await updateKey<InboxDoc>('inbox', emptyInbox, (b) => ({ ...b, items: b.items.map((t) => (t.id === add.id ? { ...t, spent: (t.spent ?? 0) + add.minutes } : t)) }));
  return result;
}

// ---- sound and notifications ----
let ctx: AudioContext | null = null;
export function chime(f?: FocusSettings) {
  try {
    ctx = ctx || new AudioContext();
    const t0 = ctx.currentTime;
    (f?.bell === 'soft' ? [440, 660] : f?.bell === 'single' ? [880] : [660, 880, 1320]).forEach((freq, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0, t0 + i * 0.16);
      g.gain.linearRampToValueAtTime(0.18 * Math.max(0, Math.min(1, f?.volume ?? 1)), t0 + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.16 + 0.6);
      o.connect(g).connect(ctx!.destination);
      o.start(t0 + i * 0.16);
      o.stop(t0 + i * 0.16 + 0.65);
    });
  } catch { /* no audio */ }
}

function askToNotify() {
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignore */ }
}

export function notify(title: string, body: string) {
  if (document.visibilityState !== 'visible') showNotification(title, body);
}

export const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

/** Reset a solo phase; a shared room must retain its common start and end. */
export function resetFocus(key = dayKey()) {
  return updateKey<DayDoc>(key, emptyDay, (d) => {
    if (!d.focus?.active || d.focus.active.roomId) return d;
    return { ...d, focus: { ...d.focus, active: { ...d.focus.active, startedAt: new Date().toISOString(), pausedLeft: null } } };
  });
}
