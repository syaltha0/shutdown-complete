import { useEffect, useState } from 'react';
import { useAccount, useSettings } from '../App';
import { api } from './api';
import { addDays } from './dates';
import { dayStartOf } from '../../../server/src/planday.mjs';

/** One calendar event on one day, in this device's time zone (minutes since midnight). */
export interface CalEvent { uid?: string; location?: string; description?: string; title: string; start: number; end: number; allDay: boolean; cal: string; /** the name of a linked Nextcloud's calendar, which the settings do not list */ calName?: string; declined?: boolean }

export const viewerZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

export type CalendarPreview = { date: string; minute: number | null } & (
  { treatment: 'all-day' | 'utc' | 'floating' } | { treatment: 'named' | 'unknown'; zone: string }
);
export type CalendarCheck = Awaited<ReturnType<typeof api.checkCalendar>> & { preview?: CalendarPreview[] };

export function checkCalendar(url: string): Promise<CalendarCheck> {
  return api.checkCalendar(url, viewerZone());
}

// one request per range and set of calendars, shared by every screen that asks within a few minutes
const cache = new Map<string, { at: number; p: Promise<{ days: Record<string, CalEvent[]>; errors: { id: string; error: string }[]; cloud?: string[] }> }>();
const FRESH = 5 * 60_000;

/** Whether any calendar is linked: a subscription in the settings, or one of a linked Nextcloud. */
export function useHasCalendars() {
  const { settings } = useSettings(), { user } = useAccount();
  return !!settings.calendars?.length || !!user.cloudCalendar;
}

/** The linked calendars' events from one date to another (inclusive), by day; null while loading or with none linked. */
export function useCalendar(from: string, to: string, enabled = true) {
  const { settings } = useSettings();
  const cals = settings.calendars ?? [];
  const any = useHasCalendars();
  const dayStart = dayStartOf(settings);
  const [revision, setRevision] = useState(0);
  useEffect(() => { const refresh = () => setRevision(n => n + 1); window.addEventListener('sc:calendars', refresh); return () => window.removeEventListener('sc:calendars', refresh); }, []);
  const sig = cals.map((c) => `${c.id}:${c.url}`).join('|');
  const [data, setData] = useState<{ days: Record<string, CalEvent[]>; errors: { id: string; error: string }[]; /** the linked Nextcloud's shown calendars */ cloud?: string[]; failed?: boolean } | null>(null);
  useEffect(() => {
    if (!any || !enabled) { setData(null); return; }
    let live = true;
    const key = `${from}|${to}|${sig}|${dayStart}`;
    let hit = cache.get(key);
    if (!hit || Date.now() - hit.at > FRESH) {
      setData(null);
      hit = { at: Date.now(), p: api.calendar(from, dayStart ? addDays(to, 1) : to, viewerZone()).then(data => {
        if (!dayStart) return data;
        const days: Record<string, CalEvent[]> = {};
        const put = (date: string, event: CalEvent) => { if (date >= from && date <= to) (days[date] ??= []).push(event); };
        for (const [date, events] of Object.entries(data.days)) for (const event of events) {
          if (event.allDay) { put(date, event); continue; }
          if (event.start < dayStart) put(addDays(date, -1), { ...event, start: event.start + 1440, end: Math.min(dayStart, event.end) + 1440 });
          if (event.end > dayStart) put(date, { ...event, start: Math.max(dayStart, event.start) });
        }
        return { ...data, days };
      }) };
      cache.set(key, hit);
      hit.p.catch(() => cache.delete(key));
    }
    hit.p.then((d) => { if (live) setData(d); }, () => { if (live) setData({ days: {}, errors: [], failed: true }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, sig, any, enabled, dayStart, revision]);
  return data;
}

/** Forget what was fetched, after a calendar is added or removed. */
export const refreshCalendars = () => { cache.clear(); window.dispatchEvent(new Event('sc:calendars')); };

export const eventUid = (e: CalEvent) => e.uid || JSON.stringify([e.title, e.start, e.end]);
