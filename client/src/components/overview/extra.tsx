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
import type { OverviewData } from './data';

const go = (href: string, text: string) => <a className="b-act" href={href} onClick={onLinkClick}><span>{text}</span><span aria-hidden="true">›</span></a>;

export function RoutinesCard({ T, t }: OverviewData) {
  const C = T.homeCards;
  const { value } = useDoc<RoutinesDoc>('routines', emptyRoutines);
  const due = routinesDueToday(value ?? null, t);
  const done = (value?.log[t] ?? []).length;
  return <section className="panel b-extra b-routines">
    <CardHead title={T.nav.routines} aside={go('/routines', C.open)} />
    {due.length ? <ul className="b-extra-list">{due.slice(0, 4).map(r => <li key={r.id}>
      <span className="b-extra-main"><b>{r.name}</b><small className="muted num">{[r.time, routineMinutes(r) ? T.routines.totalMinutes(routineMinutes(r)) : ''].filter(Boolean).join(' · ')}</small></span>
      <a className="btn ghost sm" href={routineRunHref(r.id)} onClick={onLinkClick}>{T.routines.start}</a>
    </li>)}</ul> : <p className="b-extra-empty muted">{value && done ? C.routinesDone(done) : C.routinesNone}</p>}
  </section>;
}

export function BillsCard({ T, t }: OverviewData) {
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
    {next.length ? <ul className="b-extra-list">{next.slice(0, 3).map(d => <li key={d.bill.id + d.date}>
      <span className="b-extra-main"><b>{d.bill.name}</b><small className={`num ${isOverdue(d, t) ? 'b-extra-late' : 'muted'}`}>{fmtDay(d.date, { day: 'numeric', month: 'short' })}</small></span>
      <span className="num">{money(d.bill.amount)}</span>
    </li>)}</ul> : <p className="b-extra-empty muted">{C.billsNone}</p>}
  </section>;
}

export function GradesCard({ T }: OverviewData) {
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
      <ul className="b-extra-list">{courses.slice(0, 4).map(c => { const avg = gradeTotals(c.parts).average; return <li key={c.id}>
        <a className="b-extra-main" href={gradeCourseHref(c.id)} onClick={onLinkClick}><b>{c.name || T.grades.untitled}</b></a>
        <span className="num">{avg == null ? '—' : fmt(avg)}</span>
      </li>; })}</ul>
    </> : <p className="b-extra-empty muted">{C.gradesNone}</p>}
  </section>;
}

export function TimeWeekCard({ T, t, docs, monday, now }: OverviewData) {
  const C = T.homeCards;
  const week = { from: monday, to: addDays(monday, 6) };
  const report = docs ? aggregate(docs, week, { day: t, minutes: now }) : null;
  const top = report ? [...report.bySubject].sort(([, a], [, b]) => b.minutes - a.minutes).slice(0, 3) : [];
  return <section className="panel b-extra b-timeweek">
    <CardHead title={C.timeWeek} aside={go(`/time?from=${week.from}&to=${week.to}`, C.open)} />
    <p className="b-extra-figure"><strong className="num b-number-lg">{duration(report?.total ?? 0)}</strong><small className="muted">{C.timeFocus(duration(report?.focusMinutes ?? 0))}</small></p>
    {top.length ? <ul className="b-extra-list">{top.map(([subject, v]) => <li key={subject}>
      <span className="b-extra-main"><b>{subject || T.timeReport.noProject}</b></span><span className="num">{duration(v.minutes)}</span>
    </li>)}</ul> : <p className="b-extra-empty muted">{T.timeReport.empty}</p>}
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
