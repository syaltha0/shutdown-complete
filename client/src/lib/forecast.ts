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
  // a free-form block with a task's title stands for that task only when no other open task shares the title
  const active = tasks.filter((task) => isActive(task) && task.text.trim());
  const titleCount = new Map<string, number>();
  for (const task of active) { const k = task.text.trim().toLocaleLowerCase(); titleCount.set(k, (titleCount.get(k) ?? 0) + 1); }
  let estimated = 0;
  let unestimated = 0;
  for (const task of active) {
    const label = task.text.trim().toLocaleLowerCase();
    if (!task.estimate || !Number.isFinite(task.estimate) || task.estimate < 0) unestimated++;
    else if (!ids.has(task.id) && !(titleCount.get(label) === 1 && labels.has(label))) estimated += task.estimate;
  }

  const latestBlockEnd = blocks.reduce((end, block) => Math.max(end, block.end), from);
  if (latestBlockEnd === from && estimated === 0) return { finish: null, shutdown, overrun: 0, unestimated };

  const sources = blocks.flatMap(b => b.source ? [b.source] : []);
  // the same appointment buffer as day placement and the draft planner
  const buffer = settings.appointmentBuffer ?? 0;
  const busy = busyCalendarIntervals(events, from, Infinity, sources, date, buffer);
  const padded = buffer > 0 ? blocks.map((b) => (b.source ? { start: Math.max(from, b.start - buffer), end: b.end + buffer } : b)) : blocks;
  const occupied = [...padded, ...busy].sort((a, b) => a.start - b.start);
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
