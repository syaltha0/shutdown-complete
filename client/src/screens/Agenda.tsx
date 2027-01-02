import { useMemo, useRef, useState } from 'react';
import { SkRows } from '../components/Skeleton';
import { useSettings } from '../App';
import { CalendarView } from '../components/CalendarView';
import { DocNotice } from '../components/Common';
import { RoundAction } from '../components/overview/RoundAction';
import { eventUid, useCalendar } from '../lib/calendar';
import { addDays, clock, duration, longDate, monthOf, nowMinutes, rangeLabel, today, weekdayShort } from '../lib/dates';
import { IconLeft, IconRight } from '../components/Icons';
import { useT } from '../lib/i18n';
import { effectivePlan, emptyDay, emptyInbox, featureOn, type DayDoc, type Item, type Kind, type MonthDoc, type InboxDoc } from '../lib/model';
import { cardDone } from '../lib/links';
import { plannedAmong, rollOn, tickOf } from '../lib/tasks';
import { offerUndo } from '../lib/undo';
import { nextCountdownDate } from '../lib/countdown';
import { plannedDays } from '../lib/repeat';
import { onLinkClick } from '../lib/router';
import { updateKey, useDoc, useRange } from '../lib/useDoc';
import { useWholeRows } from './useWholeRows';

type Source = { src: 'day' | 'inbox'; date: string; item: Item };
type Entry = { text: string; time?: number; end?: number; kind?: Kind; task?: boolean; done?: boolean; source?: Source };
/** Changes one task where it lives: on its day, or in the task lists. */
const patchTask = ({ src, date, item }: Source, p: Partial<Item>) => src === 'day'
  ? updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === item.id ? { ...x, ...p } : x)) }))
  : updateKey<InboxDoc>('inbox', emptyInbox, (b) => ({ ...b, items: b.items.map((x) => (x.id === item.id ? { ...x, ...p } : x)) }));

export function Agenda({ date }: {date: string}) {
  const T = useT(); const {settings} = useSettings(); const [count, setCount] = useState(14);
  const list = useRef<HTMLDivElement>(null);
  useWholeRows(list, '.agenda-day.is-empty, .agenda-run, .agenda-day:not(.is-empty) :is(h2, h3, li)');
  const end = addDays(date, count - 1);
  const days = useRange<DayDoc>(`day:${date}`, `day:${end}`);
  const months = useRange<MonthDoc>(`month:${monthOf(date)}`, `month:${monthOf(end)}`);
  const {value: inbox} = useDoc<InboxDoc>('inbox', emptyInbox);
  const calendar = useCalendar(date, end);
  // while more days load, those already here stay as they are
  const shown = useRef<{ date: string; count: number; docs: Map<string, DayDoc> } | null>(null);
  if (days.docs) shown.current = { date, count, docs: days.docs };
  const ready = shown.current?.date === date ? shown.current : null;
  const docs = useMemo(() => ready && plannedDays(ready.docs, Array.from({ length: ready.count }, (_, i) => addDays(date, i)), settings.schedule, settings.exceptions),
    [ready?.docs, ready?.count, date, settings.schedule, settings.exceptions]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Ticks a task (a repeating one comes back on its next date); both can be taken back. */
  const tick = (s: Source) => {
    const t = s.item;
    if (t.done) {
      void patchTask(s, { done: false, doneAt: undefined });
      offerUndo(T.tkReopenedN(1), () => { void patchTask(s, { done: true, doneAt: t.doneAt }); });
      return;
    }
    if (t.repeat && s.src === 'inbox') {
      const p = rollOn(t);
      void patchTask(s, p);
      offerUndo(T.tkNext(t.text, p.due ?? p.start ?? ''), () => { void patchTask(s, { repeat: t.repeat, due: t.due, start: t.start, percent: t.percent, steps: t.steps, doneCount: t.doneCount, lastDone: t.lastDone, deferCount: t.deferCount, done: false, doneAt: undefined }); });
      return;
    }
    void patchTask(s, { done: true, doneAt: today() });
    if (t.card) cardDone(t.card).catch(() => {});
    offerUndo(T.doneLabel(t.text), () => { void patchTask(s, { done: false, doneAt: undefined }); });
  };
  const t = today();
  const entriesOf = (d: string): Entry[] => {
    const day = docs?.get(`day:${d}`);
    const blocks = day ? effectivePlan(day) : [];
    // an event with a block of its own is already on the day
    const planned = new Set(blocks.flatMap(b => b.source?.date === d ? [`${b.source.calendar}|${b.source.uid}`] : []));
    const entries: Entry[] = [
      ...blocks.map(b => ({text: b.label || T.untitledBlock, time: b.start, end: b.end, kind: b.kind})),
      ...(calendar?.days[d] ?? []).filter(e => !e.declined && !planned.has(`${e.cal}|${eventUid(e)}`)).map(e => ({text: e.title, ...(e.allDay ? {} : {time: e.start, end: e.end})})),
      ...(day?.tasks ?? []).filter(t => !t.cancelled).map(t => ({text: t.text, done: t.done, task: true, source: {src: 'day' as const, date: d, item: t}})),
      ...(featureOn(settings, 'inbox') ? inbox?.items ?? [] : []).filter(t => t.due === d && !t.cancelled && !plannedAmong(day?.tasks, t)).map(t => ({text: t.text, done: t.done, task: true, source: {src: 'inbox' as const, date: d, item: t}})),
      ...(months.docs?.get(`month:${monthOf(d)}`)?.dates ?? []).filter(t => t.date === d).map(t => ({text: t.text})),
      ...(featureOn(settings, 'exams') ? settings.exams ?? [] : []).filter(e => e.date === d).map(e => ({text: e.name})),
      ...(featureOn(settings, 'countdown') ? settings.countdowns ?? [] : []).filter(e => nextCountdownDate(e, d) === d).map(e => ({text: e.name, time: e.time ?? undefined})),
    ];
    return entries.sort((a,b) => (a.time ?? -1) - (b.time ?? -1));
  };
  // free days in a row stand together in one line; today always has its own
  const groups: { dates: string[]; entries: Entry[] }[] = [];
  for (const d of Array.from({ length: ready?.count ?? count }, (_, i) => addDays(date, i))) {
    const entries = entriesOf(d), last = groups.at(-1);
    if (docs && !entries.length && last && !last.entries.length && last.dates[0] !== t && d !== t) last.dates.push(d);
    else groups.push({ dates: [d], entries });
  }
  return <div className="agenda-screen"><div className="title-row"><div><h1>{T.calendarViews.agenda}</h1><p className="sub num">{rangeLabel(date, end)}</p></div>
    <div className="title-actions"><CalendarView view="agenda" date={date} />
      <div className="stepper">
        <a className="btn icon" href={`/agenda/${addDays(date, -7)}`} onClick={onLinkClick} aria-label={T.prevWeek}><IconLeft /></a>
        <a className="btn" href={`/agenda/${today()}`} onClick={onLinkClick} aria-disabled={date === today()}>{T.todayBtn}</a>
        <a className="btn icon" href={`/agenda/${addDays(date, 7)}`} onClick={onLinkClick} aria-label={T.nextWeek}><IconRight /></a>
      </div></div></div>
    <DocNotice status={days.error ? 'error' : days.docs ? 'saved' : 'loading'} error={days.error} retry={days.retry} />
    <div className="agenda-list" ref={list}><div className="agenda-days">{groups.map(g => g.entries.length ? <Day key={g.dates[0]} d={g.dates[0]} entries={g.entries} tick={tick} />
      : g.dates.length === 1 ? <section className={`panel agenda-day${g.dates[0] === t ? ' today' : ''}${docs ? ' is-empty' : ''}`} key={g.dates[0]}>
        <h2><a href={`/day/${g.dates[0]}`} onClick={onLinkClick}>{longDate(g.dates[0])}</a></h2>
        {!docs && !days.error && groups.indexOf(g) < 4 && <SkRows n={groups.indexOf(g) ? 2 : 5} end />}
        {docs && <RoundAction href={`/day/${g.dates[0]}`} title={T.calendarViews.planDay} hint={T.calendarViews.empty} />}
      </section>
      : <section className="panel agenda-run" key={g.dates[0]} aria-label={`${longDate(g.dates[0])} – ${longDate(g.dates.at(-1)!)}`}>
        <span className="muted">{T.calendarViews.empty}</span>
        <ul>{g.dates.map(d => <li key={d}><a href={`/day/${d}`} onClick={onLinkClick} aria-label={`${weekdayShort(d)} ${Number(d.slice(8))}, ${T.calendarViews.planDay}`}>
          <span className="muted">{weekdayShort(d)}</span> <b className="num">{Number(d.slice(8))}</b></a></li>)}</ul>
      </section>)}</div><button className="btn" onClick={() => setCount(n => n + 14)}>{T.calendarViews.more}</button></div></div>;
}

/** One day with something on it: its tasks, then its hours. */
function Day({ d, entries, tick }: { d: string; entries: Entry[]; tick: (s: Source) => void }) {
  const T = useT();
  const tasks = entries.filter(e => e.task), schedule = entries.filter(e => !e.task);
  const minute = nowMinutes();
  return <section className={`panel agenda-day${d === today() ? ' today' : ''}`}><h2><a href={`/day/${d}`} onClick={onLinkClick}>{longDate(d)}</a></h2>
    {!!tasks.length && <div className="agenda-task-group"><h3>{T.tasks}</h3><ul>{tasks.map((e,i) => <li key={i} className={`agenda-task${e.done ? ' done' : ''}`}>{e.source ? <label className="agenda-tick"><input type="checkbox" {...tickOf(T, e.source.item)} checked={!!e.done} aria-label={T.doneLabel(e.text)} onChange={() => tick(e.source!)} /><span>{e.text}</span></label> : e.text}</li>)}</ul></div>}
    {!!schedule.length && <ul>{schedule.map((e,i) => <li key={i} className={`agenda-entry${e.time == null ? ' untimed' : ''}${e.end != null && (d < today() || (d === today() && e.end <= minute)) ? ' is-past' : ''}`}>
      {e.time != null && <span className="num">{clock(e.time)}</span>}<span>{e.text}</span>
      {e.end != null && e.time != null && <span className="agenda-block-meta"><span className="num">{duration(e.end-e.time)}</span>{e.kind && <span className="agenda-kind"><i aria-hidden="true" />{T.kinds[e.kind].name}</span>}</span>}
    </li>)}</ul>}
  </section>;
}
