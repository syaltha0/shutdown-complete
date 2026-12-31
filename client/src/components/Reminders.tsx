import { isActive, plannedAmong } from '../lib/tasks';
import { useEffect, useMemo, useRef } from 'react';
import { useSettings } from '../App';
import { addDays, clock, clockText, duration, getDayStart, nowMinutes, today } from '../lib/dates';
import { chime, settingsFocus, startFocus } from '../lib/focus';
import { useT } from '../lib/i18n';
import { activeColumn, emptyDay, emptyInbox, type DayDoc, type InboxDoc } from '../lib/model';
import { placeRepeats } from '../lib/repeat';
import { quietNow, showNotification } from '../lib/pwa';
import { useDoc } from '../lib/useDoc';
import { sendPushWords, usePush } from '../lib/push';

/**
 * Lives in the shell: a notification as each block of today begins (or a few minutes before, as chosen in
 * Settings), and, if asked, a focus session started by itself when a deep-focus block begins. It works while the
 * planner is open. Subscribed devices receive block and task notifications from the server instead.
 */
export function BlockReminders() {
  const push = usePush();
  const T = useT();
  const { settings } = useSettings();
  const r = settings.reminders;
  // the words of the server's notifications follow the app's language
  useEffect(() => { if (push) void sendPushWords(T); }, [push, T, settings.timeFormat]);
  const date = today();
  const { value: day } = useDoc<DayDoc>(`day:${date}`, emptyDay);
  const ahead = push === false && (r?.before ?? 0) > 0;
  const tomorrow = addDays(date, 1);
  const { value: next } = useDoc<DayDoc>(`day:${ahead ? tomorrow : date}`, emptyDay);
  // what has been announced, so a reload or a second render does not announce it again
  const said = useRef<Set<string>>(new Set(readSaid()));
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const closed = !!settings.quietAfterShutdown && !!day?.shutdown?.done;
  // Wait for today's tasks before announcing a list item: its copy on the day may already be done.
  const tasks = useMemo(() => {
    if (!day || closed) return [];
    const listed = (inbox?.items ?? []).filter((x) => isActive(x) && x.due && !plannedAmong(day.tasks, x));
    return [...listed.map((item) => ({ item, day: '' })), ...day.tasks.filter((x) => isActive(x) && x.due).map((item) => ({ item, day: date }))];
  }, [day, closed, inbox, date]);

  useEffect(() => {
    for (const { item: x, day } of tasks) {
      if (x.due !== date && x.due !== tomorrow) continue;
      const key = `${date}:due:${x.id}`;
      if (said.current.has(key)) continue;
      said.current.add(key);
      showNotification(x.text, x.due === date ? T.dueToday : T.dueTomorrow, taskUrl(x.id, day), `task-${x.id}`);
    }
    writeSaid([...said.current]);
  }, [tasks, date, tomorrow, T]);

  // A task's own reminder: a subscribed device gets it from the server.
  useEffect(() => {
    if (push !== false) return;
    const items = tasks.filter(({ item: x }) => x.dueTime && x.remind != null);
    if (!items.length) return;
    const tick = () => {
      const now = Date.now();
      for (const { item: x, day } of items) {
        const at = new Date(`${x.due}T${x.dueTime}:00`).getTime();
        // The same reminder can span several planning days, even across reloads.
        const key = `${x.due}:remind:${x.id}:${x.dueTime}:${x.remind}`;
        if (!Number.isFinite(at) || now < at - x.remind! * 60000 || now > at + 3600_000 || said.current.has(key)) continue;
        said.current.add(key);
        const left = Math.round((at - now) / 60000);
        showNotification(x.text, left > 0 ? T.tkDueIn(duration(left), clockText(x.dueTime!)) : T.tkDueNow(clockText(x.dueTime!)), taskUrl(x.id, day), `task-${x.id}`);
        if (settingsFocus(settings).sound && !quietNow()) chime(settingsFocus(settings));
      }
      writeSaid([...said.current]);
    };
    tick();
    const t = window.setInterval(tick, 20_000);
    return () => window.clearInterval(t);
  }, [tasks, settings, T, push]);

  useEffect(() => {
    if (!day || !r || (r.before == null && !r.autoFocus)) return;
    const blocksOf = (plan: DayDoc, d: string) =>
      activeColumn(placeRepeats(plan, d, settings.schedule, settings.exceptions) ?? plan).blocks;
    const blocks = blocksOf(day, date).map((block) => ({ block, date }));
    if (ahead && next) {
      for (const block of blocksOf(next, tomorrow)) {
        if (block.start >= getDayStart() && block.start < getDayStart() + (r.before ?? 0)) blocks.push({ block, date: tomorrow });
      }
    }
    const tick = () => {
      // The shell reloads the documents on a new planning day. Never reuse yesterday's blocks meanwhile.
      if (today() !== date) return;
      const minute = nowMinutes();
      for (const { block: b, date: d } of blocks) {
        const now = d === tomorrow ? minute - 1440 : minute;
        if (!closed && r.before != null && push === false) {
          const at = b.start - r.before, key = `${d}:${b.id}:${b.start}:n`;
          if (now >= at && now < b.start + 5 && !said.current.has(key)) {
            said.current.add(key);
            const label = b.label || T.untitledBlock;
            showNotification(label, r.before && now < b.start ? T.startsIn(b.start - now, clock(b.start)) : T.startsNow(clock(b.end)), `/day/${d}`, 'block');
            if (settingsFocus(settings).sound && !quietNow()) chime(settingsFocus(settings));
          }
        }
        if (d === date && r.autoFocus && b.kind === 'deep') {
          const key = `${d}:${b.id}:${b.start}:f`;
          if (now >= b.start && now < Math.min(b.end, b.start + 5) && !said.current.has(key)) {
            said.current.add(key);
            if (!day.focus?.active) startFocus({ blockId: b.id, label: b.label || T.untitledBlock, minutes: settingsFocus(settings).focusMin });
          }
        }
      }
      writeSaid([...said.current]);
    };
    tick();
    const t = window.setInterval(tick, 20_000);
    return () => window.clearInterval(t);
  }, [day, date, next, tomorrow, ahead, closed, r, settings, T, push]);

  return null;
}

function taskUrl(id: string, day: string) {
  return `/tasks/all?task=${encodeURIComponent(id)}${day ? `&day=${day}` : ''}`;
}

const KEY = 'sc-reminded';
function readSaid(): string[] {
  try { return (JSON.parse(sessionStorage.getItem(KEY) || '[]') as string[]).filter((k) => k.slice(0, 10) >= today()); } catch { return []; }
}
function writeSaid(v: string[]) {
  try { sessionStorage.setItem(KEY, JSON.stringify(v.slice(-200))); } catch { /* private mode */ }
}
