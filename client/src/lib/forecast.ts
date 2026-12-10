import { busyCalendarIntervals, type BusyCalendarEvent } from './layout';
import type { Block, Item, Settings } from './model';
import { closingTime } from './notify';
import { isActive } from './tasks';
import type { Words } from './words/en';

type ForecastSettings = Pick<Settings, 'endHour' | 'wholeDay' | 'setupDone' | 'interruptionReserve' | 'appointmentBuffer'>;
type ForecastBlock = Pick<Block, 'start' | 'end' | 'label' | 'task' | 'source'>;

interface ForecastInput {
  date: string;
  from: number;
  settings: ForecastSettings;
  blocks: readonly ForecastBlock[];
  tasks: readonly Item[];
  events?: readonly BusyCalendarEvent[];
}

export const interruptionReserves = [0, 10, 15, 20];

export function finishForecast({ date, from, settings, blocks, tasks, events = [] }: ForecastInput) {
  const [hours, minutes] = closingTime(settings).split(':').map(Number);
  const shutdown = hours * 60 + minutes;
  const labels = new Set(blocks.filter(b => !b.task).map(b => b.label.trim().toLocaleLowerCase()));
  const ids = new Set(blocks.flatMap(b => b.task && b.task.list !== 'inbox' && (!b.task.day || b.task.day === date) ? [b.task.id] : []));
  let estimated = 0;
  let unestimated = 0;
  for (const task of tasks) {
    const label = task.text.trim().toLocaleLowerCase();
    if (!isActive(task) || !label) continue;
    if (!task.estimate || !Number.isFinite(task.estimate) || task.estimate < 0) unestimated++;
    else if (!ids.has(task.id) && !labels.has(label)) estimated += task.estimate;
  }

  const latestBlockEnd = blocks.reduce((end, block) => Math.max(end, block.end), from);
  if (latestBlockEnd === from && estimated === 0) return { finish: null, shutdown, overrun: 0, unestimated };

  const sources = blocks.flatMap(b => b.source ? [b.source] : []);
  const busy = busyCalendarIntervals(events, from, Infinity, sources, date);
  const occupied = [...blocks, ...busy].sort((a, b) => a.start - b.start);
  const percent = settings.interruptionReserve ?? 0;
  const reserve = interruptionReserves.includes(percent) ? Math.ceil(Math.max(0, shutdown - from) * percent / 100) : 0;
  let remaining = estimated + reserve;
  let cursor = from;
  // The forecast can use even minute-long gaps and split the estimated work across them.
  for (const span of occupied) {
    if (!remaining || span.start >= cursor + remaining) break;
    remaining -= Math.max(0, span.start - cursor);
    cursor = Math.max(cursor, span.end);
  }
  const finish = Math.ceil(Math.max(latestBlockEnd, cursor + remaining));
  return { finish, shutdown, overrun: Math.max(0, finish - shutdown), unestimated };
}

export function forecastText(
  { finish, shutdown, overrun, unestimated }: ReturnType<typeof finishForecast>,
  words: Words['forecast'],
  clock: (minutes: number) => string,
): string {
  const timing = finish == null ? '' : overrun ? words.overrun(clock(finish), overrun) : words.fits(clock(shutdown));
  return [timing, unestimated ? words.unestimated(unestimated) : ''].filter(Boolean).join(' · ');
}
