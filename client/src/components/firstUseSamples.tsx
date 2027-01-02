// The examples shown on screens with nothing in them yet (components/FirstUse.tsx). Nothing here is saved.
import { addDays, clock, displayWeekDays, displayWeekOf, duration, fmtDay, shortDate, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import type { DayTemplate, Kind } from '../lib/model';
import { IconOk } from './Icons';

const Tick = ({ on }: { on?: boolean }) => <i className="fu-tick" data-on={on || undefined}>{on && <IconOk />}</i>;

export function BillsSample({ currency, format }: { currency: string; format: (amount: number) => string }) {
  const T = useT(), W = T.firstUse.bills, t = today();
  const [rent, power, net, music] = currency === 'TRY' ? [18000, 640, 450, 60] : [900, 64, 35, 11];
  const rows = [
    { name: W.rent, date: addDays(t, -2), amount: rent, paid: true },
    { name: W.power, date: addDays(t, 3), amount: power },
    { name: W.internet, date: addDays(t, 8), amount: net },
    { name: W.music, date: addDays(t, 12), amount: music },
  ];
  return <>
    <p className="fu-figure"><span>{T.bills.upcoming}</span><b>{format(power + net + music)}</b></p>
    <ul className="fu-rows">{rows.map((row) => <li key={row.name} data-done={row.paid}>
      <span className="fu-when">{shortDate(row.date)}</span>
      <span className="fu-name"><b>{row.name}</b><small>{T.bills.cycles.monthly}</small></span>
      <span className="num">{format(row.amount)}</span><Tick on={row.paid} />
    </li>)}</ul>
  </>;
}

/** Names down the side, the days of this week across, a mark where the day was kept. */
function WeekMarks({ rows, head }: { rows: { name: string; days: number[] }[]; head?: string }) {
  const days = displayWeekDays(displayWeekOf(today()));
  return <div className="fu-week">
    <span>{head}</span>{days.map((d) => <small key={d}>{fmtDay(d, { weekday: 'narrow' })}</small>)}
    {rows.map((row) => [<b key={row.name}>{row.name}</b>,
      ...days.map((d, i) => <i key={row.name + d} data-on={row.days.includes(i) || undefined} />)])}
  </div>;
}

export function HabitsSample() {
  const [read, walk, water] = useT().firstUse.habits.rows;
  return <WeekMarks rows={[{ name: read, days: [0, 1, 2, 3, 4] }, { name: walk, days: [0, 2, 4, 5] }, { name: water, days: [0, 1, 3, 4] }]} />;
}

export function ValuesSample() {
  const marks = [[0, 1, 3, 4, 5], [0, 1, 2, 4], [1, 3, 4], [0, 1, 2, 3, 4, 5]];
  return <WeekMarks rows={useT().values.starters.map((name, i) => ({ name, days: marks[i] ?? [] }))} />;
}

export function RoutineSample() {
  const T = useT(), routine = T.routines.templates[0];
  return <>
    <p className="fu-figure"><span>{T.routines.totalMinutes(routine.steps.reduce((n, s) => n + (s.minutes ?? 0), 0))}</span><b>{routine.name}</b></p>
    <ul className="fu-rows">{routine.steps.map((step, i) => <li key={step.text} data-done={i === 0}>
      <Tick on={i === 0} /><span className="fu-name"><b>{step.text}</b></span>
      <span className="num">{step.minutes && T.routines.totalMinutes(step.minutes)}</span>
    </li>)}</ul>
  </>;
}

export function GradesSample() {
  const T = useT(), W = T.firstUse.grades, percent = new Intl.NumberFormat(T.locale, { style: 'percent' });
  const number = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 });
  // (74 × 40 + 88 × 20) ÷ 60 so far; the final has to bring (80 − 47.2) ÷ 0.4 for a target of 80
  const rows = [{ name: W.midterm, weight: .4, score: 74 }, { name: W.project, weight: .2, score: 88 }, { name: W.final, weight: .4 }];
  return <>
    <p className="fu-figure"><span>{W.course} · {T.grades.targetValue(number.format(80))}</span><b>{number.format(78.67)}</b></p>
    <ul className="fu-rows">{rows.map((row) => <li key={row.name}>
      <span className="fu-name"><b>{row.name}</b><small>{percent.format(row.weight)}</small></span>
      <span className="num">{row.score ?? '—'}</span>
    </li>)}</ul>
    <p className="fu-note">{T.grades.needed(number.format(82))}</p>
  </>;
}

export function TimeSample() {
  const T = useT(), W = T.firstUse.time, days = displayWeekDays(displayWeekOf(today()));
  const projects = [500, 390, 180], byDay = [150, 210, 180, 240, 170, 90, 30];
  return <>
    <p className="fu-figure"><span>{T.timeReport.total}</span><b>{duration(1070)}</b></p>
    <ul className="fu-bars">{W.projects.map((name, i) => <li key={name}>
      <b>{name}</b><span className="num">{duration(projects[i])}</span><i><i style={{ width: `${projects[i] / 5}%` }} /></i>
    </li>)}</ul>
    <div className="fu-columns">{days.map((d, i) => <span key={d}>
      <i style={{ height: `${byDay[i] / 2.4}%` }} /><small>{fmtDay(d, { weekday: 'short' })}</small>
    </span>)}</div>
  </>;
}

export function TasksSample() {
  const T = useT(), W = T.firstUse.tasks, t = today();
  const rows = [
    { name: W.report, meta: [shortDate(addDays(t, 1)), '9:00'].join(' · ') }, { name: W.call, meta: duration(15) },
    { name: W.shop, meta: shortDate(addDays(t, 3)) }, { name: W.book, done: true },
  ];
  return <ul className="fu-rows">{rows.map((row) => <li key={row.name} data-done={row.done}>
    <Tick on={row.done} /><span className="fu-name"><b>{row.name}</b>{row.meta && <small>{row.meta}</small>}</span>
  </li>)}</ul>;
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
  const day = dayTemplates(useT().firstUse.templates.days)[0];
  return <>
    <p className="fu-figure"><b>{day.name}</b></p>
    <ol className="fu-day">{day.blocks.map((b) => <li key={b.start} data-kind={b.kind} style={{ flexGrow: b.end - b.start }}>
      <span className="num">{clock(b.start)}</span><b>{b.label}</b>
    </li>)}</ol>
  </>;
}

export function BoardSample() {
  return <div className="fu-board">{useT().firstUse.boards.lists.map((list) => <div key={list.name}>
    <b>{list.name}</b>{list.cards.map((card) => <span key={card}>{card}</span>)}
  </div>)}</div>;
}
