// Cards that are not on the stock overview: added from the gallery in the overview editor. Each reads its own
// document only when it is shown, links to its screen for the full view and keeps to one quiet glance.
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../../App';
import { addDays, duration, fmtDay } from '../../lib/dates';
import { dueIn, dueTotals, emptyBillsDoc, isOverdue, isPaid, type BillsDoc } from '../../lib/bills';
import { emptyGrades, gradeCourseHref, gradeTotals, overallGrade, type GradesDoc } from '../../lib/grades';
import { emptyRoutines, routineMinutes, routineRunHref, routinesDueToday, type RoutinesDoc } from '../../lib/routines';
import { aggregate } from '../../lib/timeReport';
import { onLinkClick } from '../../lib/router';
import { useDoc } from '../../lib/useDoc';
import { CardHead } from './CardHead';
import { RoomList } from './RoomList';
import { Chart, themeColor } from '../Chart';
import { Segmented } from '../Segmented';
import { featureOn } from '../../lib/model';
import { nextCountdownDate } from '../../lib/countdown';
import { useT } from '../../lib/i18n';
import type { HomeOptions } from '../../lib/homeLayout';
import { BILLS_LOOKS, GRADES_LOOKS, listLimit, NEXT_DATE_COUNTS, pick, pickView } from './options';
import type { OverviewData } from './data';

const go = (href: string, text: string) => <a className="b-act" href={href} onClick={onLinkClick}><span>{text}</span><span aria-hidden="true">›</span></a>;

export function RoutinesCard({ T, t, size }: OverviewData & { size?: string }) {
  const C = T.homeCards;
  const { value } = useDoc<RoutinesDoc>('routines', emptyRoutines);
  const due = routinesDueToday(value ?? null, t);
  const done = (value?.log?.[t] ?? []).length;
  return <section className="panel b-extra b-routines">
    <CardHead title={T.nav.routines} aside={go('/routines', C.open)} />
    {due.length ? <RoomList className="b-extra-list" base={listLimit(size, 4)} total={due.length}>{n => due.slice(0, n).map(r => <li key={r.id}>
      <span className="b-extra-main"><b>{r.name}</b><small className="muted num">{[r.time, routineMinutes(r) ? T.routines.totalMinutes(routineMinutes(r)) : ''].filter(Boolean).join(' · ')}</small></span>
      <a className="btn ghost sm" href={routineRunHref(r.id)} onClick={onLinkClick}>{T.routines.start}</a>
    </li>)}</RoomList> : <p className="b-extra-empty muted">{value && done ? C.routinesDone(done) : C.routinesNone}</p>}
  </section>;
}

export function BillsCard({ T, t, size, options }: OverviewData & { size?: string; options?: HomeOptions }) {
  // coming up (unpaid, overdue first) or this month's bills with what is paid
  const look = pickView(options, 'look', BILLS_LOOKS, 'list');
  const C = T.homeCards;
  const { value } = useDoc<BillsDoc>('bills', () => emptyBillsDoc(T.locale));
  const money = value ? new Intl.NumberFormat(T.locale, { style: 'currency', currency: value.currency }).format : (n: number) => String(n);
  const month = t.slice(0, 7);
  const thisMonth = value ? dueIn(value.items, `${month}-01`, addDays(`${month}-01`, 40)).filter(d => d.date.startsWith(month)) : [];
  const { remaining } = dueTotals(thisMonth, t);
  const next = value ? dueIn(value.items, addDays(t, -31), addDays(t, 30)).filter(d => !isPaid(d, t) && (d.date >= t || isOverdue(d, t))) : [];
  return <section className="panel b-extra b-bills">
    <CardHead title={T.nav.bills} aside={go('/bills', C.open)} />
    <p className="b-extra-figure"><strong className="num b-number-lg">{money(remaining)}</strong><small className="muted">{C.billsLeft}</small></p>
    {look === 'total' ? thisMonth.length ? <RoomList className="b-extra-list" base={listLimit(size, 4)} total={thisMonth.length}>{n => thisMonth.slice(0, n).map(d => <li key={d.bill.id + d.date} className={isPaid(d, t) ? 'is-done' : undefined}>
      <span className="b-extra-main"><b>{d.bill.name}</b><small className="num muted">{fmtDay(d.date, { day: 'numeric', month: 'short' })}{isPaid(d, t) ? ` · ${C.billsPaid}` : ''}</small></span>
      <span className="num">{money(d.bill.amount)}</span>
    </li>)}</RoomList> : <p className="b-extra-empty muted">{C.billsNone}</p>
    : next.length ? <RoomList className="b-extra-list" base={listLimit(size, 3)} total={next.length}>{n => next.slice(0, n).map(d => <li key={d.bill.id + d.date}>
      <span className="b-extra-main"><b>{d.bill.name}</b><small className={`num ${isOverdue(d, t) ? 'b-extra-late' : 'muted'}`}>{fmtDay(d.date, { day: 'numeric', month: 'short' })}</small></span>
      <span className="num">{money(d.bill.amount)}</span>
    </li>)}</RoomList> : <p className="b-extra-empty muted">{C.billsNone}</p>}
  </section>;
}

export function GradesCard({ T, t, size, options }: OverviewData & { size?: string; options?: HomeOptions }) {
  // each course's average, or the assessments coming up with their dates
  const look = pickView(options, 'look', GRADES_LOOKS, 'courses');
  const C = T.homeCards;
  const { value } = useDoc<GradesDoc>('courses', emptyGrades);
  const doc = value ?? emptyGrades();
  const digits = doc.scale.kind === 'gpa4' ? 2 : 1;
  const fmt = new Intl.NumberFormat(T.locale, { maximumFractionDigits: digits }).format;
  const courses = doc.courses.filter(c => !c.archived);
  const overall = overallGrade(courses);
  return <section className="panel b-extra b-grades">
    <CardHead title={T.nav.grades} aside={go('/grades', C.open)} />
    {courses.length ? <>
      <p className="b-extra-figure"><strong className="num b-number-lg b-extra-hue">{overall == null ? '—' : fmt(overall)}</strong><small className="muted">{T.grades.overall}</small></p>
      {look === 'upcoming' ? (() => {
        const coming = courses.flatMap(c => c.parts.filter(p => p.date && p.date >= t && p.score == null).map(p => ({ c, p })))
          .sort((a, b) => a.p.date!.localeCompare(b.p.date!));
        return coming.length ? <RoomList className="b-extra-list" base={listLimit(size, 4)} total={coming.length}>{n => coming.slice(0, n).map(({ c, p }) => <li key={c.id + p.id}>
          <a className="b-extra-main" href={gradeCourseHref(c.id)} onClick={onLinkClick}><b>{p.name || T.grades.untitled}</b><small className="muted">{c.name || T.grades.untitled}</small></a>
          <span className="num">{fmtDay(p.date!, { day: 'numeric', month: 'short' })}</span>
        </li>)}</RoomList> : <p className="b-extra-empty muted">{C.gradesNone}</p>;
      })() : <RoomList className="b-extra-list" base={listLimit(size, 4)} total={courses.length}>{n => courses.slice(0, n).map(c => { const avg = gradeTotals(c.parts).average; return <li key={c.id}>
        <a className="b-extra-main" href={gradeCourseHref(c.id)} onClick={onLinkClick}><b>{c.name || T.grades.untitled}</b></a>
        <span className="num">{avg == null ? '—' : fmt(avg)}</span>
      </li>; })}</RoomList>}
    </> : <p className="b-extra-empty muted">{C.gradesNone}</p>}
  </section>;
}

export function TimeWeekCard({ T, t, docs, monday, now, size }: OverviewData & { size?: string }) {
  const C = T.homeCards;
  const week = { from: monday, to: addDays(monday, 6) };
  const report = docs ? aggregate(docs, week, { day: t, minutes: now }) : null;
  const top = report ? [...report.bySubject].sort(([, a], [, b]) => b.minutes - a.minutes) : [];
  return <section className="panel b-extra b-timeweek">
    <CardHead title={C.timeWeek} aside={go(`/time?from=${week.from}&to=${week.to}`, C.open)} />
    <p className="b-extra-figure"><strong className="num b-number-lg">{duration(report?.total ?? 0)}</strong><small className="muted">{C.timeFocus(duration(report?.focusMinutes ?? 0))}</small></p>
    {top.length ? <RoomList className="b-extra-list" base={listLimit(size, 3)} total={top.length}>{n => top.slice(0, n).map(([subject, v]) => <li key={subject}>
      <span className="b-extra-main"><b>{subject || T.timeReport.noProject}</b></span><span className="num">{duration(v.minutes)}</span>
    </li>)}</RoomList> : <p className="b-extra-empty muted">{T.timeReport.empty}</p>}
  </section>;
}

/** A plain note on the overview, kept in Settings (homeScratchpad) and saved as you pause typing. */
export function NoteCard({ T, settings }: OverviewData) {
  const { update } = useSettings();
  const C = T.homeCards;
  const saved = typeof settings.homeScratchpad === 'string' ? settings.homeScratchpad : '';
  const [text, setText] = useState(saved);
  const typing = useRef(false), timer = useRef<number | undefined>(undefined);
  // another device's note shows when this one is not being typed in
  useEffect(() => { if (!typing.current) setText(saved); }, [saved]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (next: string) => {
    setText(next); typing.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      typing.current = false;
      update((s) => ({ ...s, homeScratchpad: next.slice(0, 8000) }), 'homeScratchpad');
    }, 600);
  };
  return <section className="panel b-extra b-note">
    <CardHead title={C.note} />
    <textarea className="input b-note-text" aria-label={C.note} placeholder={C.notePlaceholder} maxLength={8000}
      value={text} onChange={e => change(e.target.value)} />
  </section>;
}

/** The nearest exam or countdown and how many days are left, with the next two after it. */
export function NextDateCard({ T, t, settings, options }: OverviewData & { options?: HomeOptions }) {
  const count = pick(options, 'count', NEXT_DATE_COUNTS, 3);
  const C = T.homeCards;
  const days = (d: string) => Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${t}T12:00:00`)) / 86_400_000);
  const items = [
    ...(featureOn(settings, 'exams') ? settings.exams ?? [] : []).map((x) => ({ id: `e${x.id}`, date: x.date, name: x.name, href: `/month/${x.date.slice(0, 7)}` })),
    ...(featureOn(settings, 'countdown') ? settings.countdowns ?? [] : []).map((x) => ({ id: `c${x.id}`, date: nextCountdownDate(x, t), name: x.name, href: '/countdown' })),
  ].filter((x) => x.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const [first, ...rest] = items;
  return <section className="panel b-extra b-nextdate">
    <CardHead title={C.nextDate} aside={first && go(first.href, C.open)} />
    {first ? <>
      <p className="b-extra-figure"><strong className="num b-number-lg">{days(first.date) === 0 ? C.today : C.daysLeft(days(first.date))}</strong><small className="muted">{first.name} · {fmtDay(first.date, { day: 'numeric', month: 'short' })}</small></p>
      {count > 1 && rest.length > 0 && <ul className="b-extra-list">{rest.slice(0, count - 1).map((x) => <li key={x.id}>
        <span className="b-extra-main"><b>{x.name}</b><small className="muted num">{fmtDay(x.date, { day: 'numeric', month: 'short' })}</small></span>
        <span className="num">{C.daysLeft(days(x.date))}</span>
      </li>)}</ul>}
    </> : <p className="b-extra-empty muted">{C.nextDateNone}</p>}
  </section>;
}

const METRIC_DAYS = [14, 30] as const;
/** One metric over the last two weeks or month, as bars; the card's options choose which metric. */
export function MetricChartCard({ T, t, settings, docOf, options }: OverviewData & { options?: HomeOptions }) {
  const C = T.homeCards;
  const numbers = settings.metrics.filter((m) => !m.archived && m.kind === 'number');
  const metric = numbers.find((m) => m.id === options?.metric) ?? numbers[0];
  const span = pick(options, 'days', METRIC_DAYS, 14);
  const dates = Array.from({ length: span }, (_, i) => addDays(t, i - span + 1));
  const values = dates.map((d) => { const v = metric ? docOf(d)?.metrics[metric.id] : null; return typeof v === 'number' ? v : null; });
  const logged = values.filter((v): v is number => v != null);
  const fmt = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format;
  const unit = metric?.unit ? ` ${metric.unit}` : '';
  return <section className="panel b-extra b-metricchart">
    <CardHead title={metric?.name ?? C.metricChart} aside={go('/metrics', C.open)} />
    {metric && logged.length ? <>
      <p className="b-extra-figure"><strong className="num">{fmt(logged.reduce((a, b) => a + b, 0) / logged.length)}{unit}</strong><small className="muted">{C.metricAverage(span)}</small></p>
      <Chart label={metric.name} deps={[metric.id, values.join(), T.locale]} draw={(el, Ch) => Ch.bars(el, {
        labels: dates.map((d) => fmtDay(d, { day: 'numeric', month: 'short' })), values, height: Math.min(320, Math.max(90, el.clientHeight)),
        colour: themeColor('--hue'), mutedColour: themeColor('--chart-1'), highlight: span - 1,
        reference: metric.target ? { value: metric.target, label: fmt(metric.target) + unit, at: 'left' } : undefined,
        format: (v: number) => fmt(v) + unit, xAt: [0, Math.floor(span / 2), span - 1],
      })} />
    </> : <p className="b-extra-empty muted">{numbers.length ? C.metricNone : C.metricNoMetrics}</p>}
  </section>;
}

export function MetricChartOptions({ options, update }: { options: HomeOptions; update: (o: HomeOptions) => void }) {
  const T = useT(), O = T.homeOptions;
  const { settings } = useSettings();
  const numbers = settings.metrics.filter((m) => !m.archived && m.kind === 'number');
  const current = numbers.find((m) => m.id === options.metric)?.id ?? numbers[0]?.id ?? '';
  return <>
    <label className="home-option"><span className="home-option-label">{O.metric}</span>
      <select className="input" value={current} onChange={(e) => update({ ...options, metric: e.target.value })}>
        {numbers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
    <div className="home-option" role="group" aria-label={O.days}><span className="home-option-label">{O.days}</span>
      <Segmented className="sm">{METRIC_DAYS.map((n) => <button key={n} type="button" className="num" aria-pressed={pick(options, 'days', METRIC_DAYS, 14) === n} onClick={() => update({ ...options, days: n })}>{n}</button>)}</Segmented>
    </div>
  </>;
}
