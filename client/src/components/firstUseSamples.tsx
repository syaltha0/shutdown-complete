// The examples shown on screens with nothing in them yet (components/FirstUse.tsx). Nothing here is saved. Each one is a
// short scene, played once, that ends on a full picture; pointing at a way to begin shows that one.
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { addDays, clock, displayWeekDays, displayWeekOf, duration, fmtDay, shortDate, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import type { DayTemplate, Kind } from '../lib/model';
import { flip, measure } from '../lib/motion';
import { useCount, usePicked, useScene } from './FirstUse';

/** Its turn to come in. */
const turn = (i: number) => ({ '--i': i }) as CSSProperties;
const Tick = ({ on, urgent }: { on?: boolean; urgent?: boolean }) => <i className="fu-tick" data-on={on || undefined} data-urgent={urgent || undefined}>
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.5 3.5L15 7" pathLength={1} /></svg>
</i>;

/** The electricity bill is paid, and what is left to pay runs down. */
export function BillsSample({ currency, format }: { currency: string; format: (amount: number) => string }) {
  const T = useT(), W = T.firstUse.bills, t = today(), picked = usePicked();
  const paid = useScene([1500]) > 0;
  const amounts = currency === 'TRY' ? [18000, 640, 450, 320, 60] : [900, 64, 35, 18, 11], days = [-2, 3, 8, 10, 12];
  const rows = W.starters.map(({ name }, i) => ({ name, date: addDays(t, days[i]), amount: amounts[i], paid: i === 0 || (i === 1 && paid) }));
  const left = useCount(rows.reduce((sum, row) => sum + (row.paid ? 0 : row.amount), 0));
  const done = rows.reduce((sum, row) => sum + (row.paid ? 1 : 0), 0);
  return <>
    <p className="fu-figure"><span>{T.bills.upcoming}</span><b>{format(Math.round(left))}</b></p>
    <div className="fu-progress"><i style={{ width: `${done / rows.length * 100}%` }} /></div>
    <ul className="fu-rows">{rows.map((row, i) => <li key={row.name} style={turn(i)} data-done={row.paid} data-picked={picked === i || undefined}>
      <span className="fu-when">{shortDate(row.date)}</span>
      <span className="fu-name"><b>{row.name}</b><small>{T.bills.cycles.monthly}</small></span>
      <span className="num">{format(row.amount)}</span><Tick on={row.paid} />
    </li>)}</ul>
  </>;
}

/** Names down the side, the days of this week across; the marks come in day by day. */
function WeekMarks({ rows, picked }: { rows: { name: string; days: number[] }[]; picked?: number | null }) {
  const days = displayWeekDays(displayWeekOf(today()));
  return <div className="fu-week">
    <div><span />{days.map((d) => <small key={d}>{fmtDay(d, { weekday: 'narrow' })}</small>)}</div>
    {rows.map((row, at) => <div key={row.name} style={turn(at)} data-picked={picked === at || undefined}>
      <b>{row.name}</b>{days.map((d, i) => <i key={d} data-on={row.days.includes(i) || undefined} style={turn(i * 2 + at)} />)}
    </div>)}
  </div>;
}

export function HabitsSample() {
  const T = useT(), marks = [[0, 1, 2, 3, 4], [0, 2, 4, 5], [1, 2, 3, 5], [0, 1, 3, 4]];
  return <WeekMarks picked={usePicked()} rows={[...T.habitSuggestions, T.habitB.starterAmount.name].map((name, i) => ({ name, days: marks[i] ?? [] }))} />;
}

export function ValuesSample() {
  const V = useT().values, franklin = usePicked() === 1, marks = [[0, 1, 3, 4, 5], [0, 1, 2, 4], [1, 3, 4], [0, 1, 2, 3, 4, 5], [0, 2, 3, 5], [1, 2, 4, 5]];
  return <WeekMarks key={String(franklin)} rows={(franklin ? V.franklin.slice(0, marks.length) : V.starters).map((name, i) => ({ name, days: marks[i] ?? [] }))} />;
}

export function RoutineSample() {
  const at = usePicked() ?? 0;
  return <RoutineScene key={at} at={at} />;
}

/** One step after the other is ticked, the last one is where it stands. */
function RoutineScene({ at }: { at: number }) {
  const T = useT(), routine = T.routines.templates[at] ?? T.routines.templates[0], done = useScene([900, 1900]);
  return <>
    <p className="fu-figure"><span>{T.routines.totalMinutes(routine.steps.reduce((n, s) => n + (s.minutes ?? 0), 0))}</span><b>{routine.name}</b></p>
    <div className="fu-steps">{routine.steps.map((step, i) => <i key={step.text} data-state={i < done ? 'done' : i === done ? 'now' : undefined} />)}</div>
    <ul className="fu-rows">{routine.steps.map((step, i) => <li key={step.text} style={turn(i)} data-done={i < done} data-picked={i === done || undefined}>
      <Tick on={i < done} /><span className="fu-name"><b>{step.text}</b></span>
      <span className="num">{step.minutes && T.routines.totalMinutes(step.minutes)}</span>
    </li>)}</ul>
  </>;
}

export function GradesSample() {
  const at = usePicked() ?? 1;
  return <GradesScene key={at} at={at} />;
}

/** The marks so far add up, then the one still needed for a target of 80 shows on the last part. */
function GradesScene({ at }: { at: number }) {
  const T = useT(), W = T.firstUse.grades, parts = (W.starters[at] ?? W.starters[1]).parts;
  const percent = new Intl.NumberFormat(T.locale, { style: 'percent' }), number = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 });
  const scores = [74, 88], known = parts.slice(0, -1), open = parts[parts.length - 1][1];
  const points = known.reduce((sum, [, weight], i) => sum + weight * scores[i], 0), weights = known.reduce((sum, [, weight]) => sum + weight, 0);
  const need = Math.ceil((80 * 100 - points) / open * 10) / 10;
  const average = useCount(points / weights, 1000), asked = useScene([1300]) > 0;
  return <>
    <p className="fu-figure"><span>{W.course} · {T.grades.targetValue(number.format(80))}</span><b>{number.format(average)}</b></p>
    <ul className="fu-rows fu-scores">{parts.map(([name, weight], i) => {
      const last = i === parts.length - 1;
      return <li key={name} style={turn(i)} data-picked={(last && asked) || undefined}>
        <span className="fu-name"><b>{name}</b><small>{percent.format(weight / 100)}</small></span>
        <span className="fu-score" data-open={last || undefined}><i style={{ width: `${last ? (asked ? need : 0) : scores[i]}%` }} /></span>
        <span className="num">{last ? (asked ? `≥ ${number.format(need)}` : '—') : scores[i]}</span>
      </li>;
    })}</ul>
    <p className="fu-note" data-on={asked || undefined}>{T.grades.needed(number.format(need))}</p>
  </>;
}

/** The week fills up: the days first, the projects they add up to beside them. */
export function TimeSample() {
  const T = useT(), W = T.firstUse.time, days = displayWeekDays(displayWeekOf(today()));
  const projects = [500, 390, 180], byDay = [150, 210, 180, 240, 170, 90, 30];
  return <>
    <p className="fu-figure"><span>{T.timeReport.total}</span><b>{duration(Math.round(useCount(1070, 1400)))}</b></p>
    <div className="fu-columns">{days.map((d, i) => <span key={d}>
      <i style={{ height: `${byDay[i] / 2.9}%`, ...turn(i) }} /><small>{fmtDay(d, { weekday: 'short' })}</small>
    </span>)}</div>
    <ul className="fu-bars">{W.projects.map((name, i) => <li key={name}>
      <b>{name}</b><span className="num">{duration(projects[i])}</span><i><i style={{ width: `${projects[i] / 5}%`, ...turn(i + 3) }} /></i>
    </li>)}</ul>
  </>;
}

export function TasksSample() {
  const at = usePicked() ?? 0;
  return <TasksScene key={at} at={at} />;
}

/** A line is typed, what it says is understood, and it stands in the list as a task. */
function TasksScene({ at }: { at: number }) {
  const T = useT(), W = T.firstUse.tasks, t = today(), line = W.starters[at]?.[0] ?? W.starters[0][0];
  // the part that is read from the text stands at its end: "tomorrow 9", "~45m", "!1"
  const read = /(\S+ 9|~\S+|!1)$/.exec(line)?.[0] ?? '', name = line.slice(0, line.length - read.length).trim();
  const meta = [[shortDate(addDays(t, 1)), clock(540)].join(' · '), duration(45), T.tkViews.important][at];
  const typed = Math.round(useCount(line.length, 1100)), moment = useScene([1300, 2100]), added = moment > 1;
  const rows = [
    ...(added ? [{ name, meta, fresh: true, urgent: at === 2 }] : []),
    { name: W.shop, meta: shortDate(addDays(t, 3)) }, ...(at === 2 ? [] : [{ name: W.call, meta: duration(15) }]), { name: W.book, done: true },
  ] as { name: string; meta?: string; fresh?: boolean; urgent?: boolean; done?: boolean }[];
  return <>
    <p className="fu-line" data-typing={!added || undefined}>{added ? <span>{T.tkAddPhAny}</span> : <>
      <b>{line.slice(0, Math.min(typed, line.length - read.length))}</b><b data-read={moment > 0 || undefined}>{line.slice(line.length - read.length, Math.max(typed, line.length - read.length))}</b><i />
    </>}</p>
    <ul className="fu-rows">{rows.map((row, i) => <li key={row.name} style={turn(row.fresh ? 0 : i)} data-fresh={row.fresh} data-done={row.done}>
      <Tick on={row.done} urgent={row.urgent} /><span className="fu-name"><b>{row.name}</b>{row.meta && <small>{row.meta}</small>}</span>
    </li>)}</ul>
  </>;
}

const school: [number, number, Kind][] = [[540, 660, 'shallow'], [660, 750, 'deep'], [750, 810, 'personal'], [810, 930, 'shallow'], [960, 1050, 'deep']];
const work: [number, number, Kind][] = [[540, 660, 'deep'], [660, 750, 'shallow'], [750, 810, 'personal'], [810, 930, 'deep'], [930, 1020, 'shallow']];

/** Two whole days to begin from, as templates: the names are words, the hours are the same in every language. */
export function dayTemplates(words: { name: string; blocks: string[] }[]): Omit<DayTemplate, 'id'>[] {
  return words.map(({ name, blocks }, i) => ({
    name, days: [], blocks: (i ? work : school).map(([start, end, kind], at) => ({ start, end, kind, label: blocks[at], note: '' })),
  }));
}

export function TemplateSample() {
  const at = usePicked() ?? 0;
  return <TemplateScene key={at} at={at} />;
}

/** The blocks fill the day from its top, and the line of the present comes down to where it is. */
function TemplateScene({ at }: { at: number }) {
  const days = dayTemplates(useT().firstUse.templates.days), day = days[at] ?? days[0];
  return <>
    <p className="fu-figure"><b>{day.name}</b></p>
    <ol className="fu-day">{day.blocks.map((b, i) => <li key={b.start} data-kind={b.kind} style={{ flexGrow: b.end - b.start, ...turn(i) }}>
      <span className="num">{clock(b.start)}</span><b>{b.label}</b>
    </li>)}<li className="fu-now" /></ol>
  </>;
}

/** The card under way is finished: it moves to the last list. */
export function BoardSample() {
  const { lists } = useT().firstUse.boards, moved = useScene([1500]) > 0, card = lists[1].cards[0];
  const board = useRef<HTMLDivElement>(null), before = useRef<ReturnType<typeof measure>>(undefined);
  useLayoutEffect(() => {
    const cards = board.current!.querySelectorAll('[data-card]');
    before.current = before.current ? flip(board.current, 'data-card', before.current, 520, cards) : measure(board.current, 'data-card', cards);
  }, [moved]);
  return <div className="fu-board" ref={board}>{lists.map((list, i) => {
    const cards = !moved ? list.cards : i === 1 ? [] : i === 2 ? [card, ...list.cards] : list.cards;
    return <div key={list.name}><b>{list.name}<small className="num">{cards.length}</small></b>{cards.map((name) => <span key={name} data-card={name} data-last={i === 2 || undefined}>{name}</span>)}</div>;
  })}</div>;
}
