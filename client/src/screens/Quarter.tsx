import { SkLines, SkRows, SkText } from '../components/Skeleton';
import { Fragment, useMemo, useRef, useState } from 'react';
import { useSettings } from '../App';
import { OverlayDialog } from '../components/OverlayDialog';
import { Segmented } from '../components/Segmented';
import { dayFocus } from '../lib/focus';
import { ProseArea } from '../components/ProseArea';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconCaret, IconLeft, IconPlus, IconRight } from '../components/Icons';
import { Pop } from '../components/Pop';
import {
  addDays, addQuarters, duration, monthDays, monthName, monthRange, parseISODate, quarterMonths, quarterOf, quarterRange, quarterWeeks, rangeLabel, shortDate, shownQuarterWeeks, today, weekdayLong, displayWeekDays as weekDays, weekNumber, displayWeekOf as weekOf,
} from '../lib/dates';
import { emptyQuarter, setPageView, QUARTER_WEEKS, YEAR_INTENTION, type DayDoc, type Item, type QuarterDoc, type WeekDoc, type YearDoc } from '../lib/model';
import { computeGoalProgress, type GoalProgress } from '../lib/goalProgress';
import { useT } from '../lib/i18n';
import { onLinkClick } from '../lib/router';
import { useDoc, useRange } from '../lib/useDoc';
import { PlanLists } from '../components/PlanLists';
import { addBelow, belowKey, belowRange, type Choice } from '../lib/links';
import { CarryForward, CheckinDialog, SeasonSelect } from './yearPlanning';
import type { MonthDoc } from '../lib/model';
import { GoalMap } from './quarter/GoalMap';
import { GoalReview } from './quarter/GoalReview';
import { marksIn, quarterDue, unsettled, type Mark } from '../lib/quarter';
import '../styles/quarter.css';

export function GoalIfThen({ value, onSave }: { value?: string; onSave: (value?: string) => void }) {
  const T = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const returnFocus = useRef(false);
  function save(text: string) {
    onSave(text.trim() || undefined);
    setDraft(null);
  }
  return <div className="goal-ifthen">
    {draft !== null ? (
      <input className="goal-ifthen-input" aria-label={T.ifThenLabel} placeholder={T.ifThenPh} autoFocus
        value={draft} onChange={event => setDraft(event.target.value)} onBlur={() => save(draft)}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          returnFocus.current = true;
          if (event.key === 'Enter') save(draft);
          else setDraft(null);
        }} />
    ) : (
      <button type="button" className={value?.trim() ? 'goal-ifthen-text' : 'goal-ifthen-toggle'}
        ref={button => {
          if (button && returnFocus.current) {
            returnFocus.current = false;
            button.focus({ preventScroll: true });
          }
        }} onClick={() => setDraft(value ?? '')}>{value?.trim() ? value : T.ifThenAdd}</button>
    )}
  </div>;
}

type Checkpoint = NonNullable<Item['checkpoints']>[number];

export function GoalCheckpoints({ goal, progress, change }: {
  goal: Item;
  progress: GoalProgress | null;
  change: (patch: Partial<Item>) => void;
}) {
  const T = useT();
  const W = T.goalCheckpoints;
  const checkpoints = goal.checkpoints ?? [];
  const summary = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<{ original?: Checkpoint; date: string; text: string } | null>(null);

  function closeEditor() {
    setDraft(null);
    summary.current?.focus();
  }

  function saveCheckpoint() {
    if (!draft || !draft.date || !draft.text.trim()) return;
    const snapshot = draft.original ? draft.original.progress : progress && { done: progress.done, total: progress.total };
    const checkpoint = { date: draft.date, text: draft.text.trim(), ...(snapshot ? { progress: snapshot } : {}) };
    change({ checkpoints: draft.original
      ? checkpoints.map((entry) => entry === draft.original ? checkpoint : entry)
      : [checkpoint, ...checkpoints] });
    closeEditor();
  }

  return (
    <details className="goal-checkpoints">
      <summary ref={summary}>{W.label(checkpoints.length)}</summary>
      {checkpoints.length > 0 && (
        <ul className="goal-checkpoint-list">
          {checkpoints.map((entry, index) => ({ entry, index }))
            .sort((a, b) => b.entry.date.localeCompare(a.entry.date))
            .map(({ entry, index }) => (
              <li key={index}>
                <div><time dateTime={entry.date}>{entry.date}</time>{' · '}{entry.text}</div>
                {entry.progress && <div className="muted">{W.recorded(entry.progress.done, entry.progress.total)}</div>}
                <div className="goal-checkpoint-actions">
                  <button type="button" className="goal-ifthen-toggle" aria-label={W.editEntry(entry.text)}
                    onClick={() => setDraft({ original: entry, date: entry.date, text: entry.text })}>{W.edit}</button>
                  <button type="button" className="goal-ifthen-toggle" aria-label={T.remove(entry.text)} onClick={() => {
                    const remaining = checkpoints.filter((_, i) => i !== index);
                    change({ checkpoints: remaining.length ? remaining : undefined });
                    if (draft?.original === entry) closeEditor();
                    else summary.current?.focus();
                  }}>{W.remove}</button>
                </div>
              </li>
            ))}
        </ul>
      )}
      {draft ? (
        <form className="goal-checkpoint-form" onSubmit={(e) => { e.preventDefault(); saveCheckpoint(); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeEditor(); } }}>
          <input className="goal-ifthen-input" type="date" aria-label={W.date} min="0001-01-01" max="9999-12-31" required
            value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          <input className="goal-ifthen-input" aria-label={W.note} placeholder={W.note} required autoFocus
            value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          <div className="goal-checkpoint-actions">
            <button type="submit" className="btn" disabled={!draft.date || !draft.text.trim()}>{T.saveBlock}</button>
            <button type="button" className="btn ghost" onClick={closeEditor}>{T.cancel}</button>
          </div>
        </form>
      ) : (
        <button type="button" className="goal-ifthen-toggle" onClick={() => setDraft({ date: today(), text: '' })}>{W.add}</button>
      )}
    </details>
  );
}

type FocusDay = { date: string; minutes: number };
const averageTime = (minutes: number) => minutes > 0 && minutes < 0.5 ? `<${duration(1)}` : duration(Math.round(minutes));

function QuarterWeekdays({ from, days }: { from: string; days: FocusDay[] }) {
  const T = useT();
  const [expanded, setExpanded] = useState<number | null>(null);
  const byDay = Array.from({ length: 7 }, () => [] as FocusDay[]);
  for (const day of days) byDay[parseISODate(day.date).getDay()].push(day);
  const rows = weekDays(weekOf(from)).map(date => {
    const key = parseISODate(date).getDay();
    const entries = byDay[key];
    const minutes = entries.reduce((sum, day) => sum + day.minutes, 0);
    const records = entries.filter(day => day.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes || b.date.localeCompare(a.date));
    return { key, name: weekdayLong(date), minutes, records, elapsed: entries.length, average: entries.length ? minutes / entries.length : null };
  });
  const peak = Math.max(1, ...rows.map(row => row.average ?? 0));
  const total = rows.reduce((sum, row) => sum + row.minutes, 0);
  return <>
    <p className="muted q-average-note" id="q-average-note">{total ? T.quarterAverageHint : T.quarterNoFocus}</p>
    <table className="q-weekdays" aria-label={T.quarterByWeekday} aria-describedby="q-average-note">
      <thead><tr><th>{T.quarterWeekday}</th>
        <th className="n">{T.year.heat}</th><th className="n">{T.quarterAverage}</th></tr></thead>
      <tbody>{rows.map(({ key, name, minutes, records, elapsed, average }) => {
        const open = expanded === key && records.length > 0;
        return <Fragment key={key}>
          <tr>
            <th scope="row">{records.length ? (
              <button className="q-weekday" type="button" aria-expanded={open}
                onClick={() => setExpanded(open ? null : key)}>{name}<IconRight /></button>
            ) : name}</th>
            <td className="n">{average === null ? '—' : duration(minutes)}</td>
            <td className="n">{average === null ? '—' : <>
              {averageTime(average)}
              <span className="q-bar" aria-hidden="true"><i style={{ width: `${average / peak * 100}%` }} /></span>
            </>}</td>
          </tr>
          {open && <tr><td colSpan={3} className="q-records">
            <p className="muted">{T.quarterRecordedDays(records.length, elapsed)}</p>
            <ul aria-label={name}>{records.map(day => <li key={day.date}>
              <a href={`/day/${day.date}`} onClick={onLinkClick}>
                <span>{shortDate(day.date)}</span><span>{duration(day.minutes)}</span><IconRight />
              </a>
            </li>)}</ul>
          </td></tr>}
        </Fragment>;
      })}</tbody>
      <tfoot><tr><th scope="row">{T.quarterTotal}</th><td className="n">{duration(total)}</td>
        <td className="n">{days.length ? averageTime(total / days.length) : '—'}</td></tr></tfoot>
    </table>
  </>;
}

function QuarterSummary({ id, today, docs, onClose }: {
  id: string;
  today: string;
  docs: Map<string, DayDoc>;
  onClose: () => void;
}) {
  const T = useT();
  const { settings } = useSettings();
  const [byWeekday, setByWeekday] = useState(false);
  const [from, to] = quarterRange(id);
  const days: FocusDay[] = [];
  const months = quarterMonths(id).map(month => {
    let minutes = 0, shutdowns = 0;
    for (const day of monthDays(month)) {
      if (day > today) break;
      const doc = docs.get(`day:${day}`);
      const focus = dayFocus(doc, settings).minutes;
      days.push({ date: day, minutes: focus });
      minutes += focus;
      if (doc?.shutdown?.done) shutdowns++;
    }
    return { month, minutes, shutdowns };
  });
  const peak = Math.max(1, ...months.map(m => m.minutes));
  return <OverlayDialog title={T.quarterSummary} onClose={onClose} className="q-summary">
    <div className="q-summary-tools">
      <span className="muted">{rangeLabel(from, today < to ? today : to)}</span>
      <Segmented role="group" aria-label={T.quarterSummary}>
        <button type="button" aria-pressed={!byWeekday} onClick={() => setByWeekday(false)}>{T.quarterByMonth}</button>
        <button type="button" aria-pressed={byWeekday} onClick={() => setByWeekday(true)}>{T.quarterByWeekday}</button>
      </Segmented>
    </div>
    {byWeekday ? <QuarterWeekdays from={from} days={days} /> : <table aria-label={T.quarterSummary}>
      <thead><tr><th>{T.nav.month}</th><th className="n">{T.year.heat}</th><th className="n">{T.year.shutdowns}</th></tr></thead>
      <tbody>{months.map(({ month, minutes, shutdowns }) => {
        const future = month > today.slice(0, 7);
        return <tr key={month}>
          <th scope="row"><a className="card-link" href={`/month/${month}`} onClick={onLinkClick}>{monthName(month)}</a></th>
          <td className="n">{future ? '—' : <>
            {duration(minutes)}
            <span className="q-bar" aria-hidden="true"><i style={{ width: `${minutes / peak * 100}%` }} /></span>
          </>}</td>
          <td className="n">{future ? '—' : shutdowns}</td>
        </tr>;
      })}</tbody>
      <tfoot><tr>
        <th scope="row">{T.quarterTotal}</th>
        <td className="n">{duration(months.reduce((sum, m) => sum + m.minutes, 0))}</td>
        <td className="n">{months.reduce((sum, m) => sum + m.shutdowns, 0)}</td>
      </tr></tfoot>
    </table>}
  </OverlayDialog>;
}

/** The season and the review date: set a few times in a quarter, so they wait behind one button that says them. */
function QuarterSettings({ id, doc, end, change }: { id: string; doc: QuarterDoc; end: string; change: (patch: Partial<QuarterDoc>) => void }) {
  const T = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const middle = `${quarterMonths(id)[1]}-15`, review = doc.nextReview ?? end;
  return <span className="kb-pop-wrap quarter-settings">
    <button type="button" ref={trigger} className="quarter-settings-open" aria-expanded={open} onClick={() => setOpen(!open)}>
      {doc.season && `${T.year.seasons[doc.season]} · `}{T.quarterReviewOn(shortDate(review))}<IconCaret />
    </button>
    <Pop open={open} onClose={() => setOpen(false)} title={T.quarterSettings} triggerRef={trigger} floating className="quarter-settings-pop">
      <label>{T.year.season}<SeasonSelect quarter={id} value={doc.season} className="input" /></label>
      <label className="quarter-review">{T.year.reviewDate}
        <input type="date" className="input" value={review} aria-label={T.year.reviewDateFor(T.quarterShort(id))}
          onChange={(e) => change({ nextReview: e.target.value || undefined })} />
      </label>
      {middle > today() && review !== middle && <button type="button" className="btn sm" onClick={() => change({ nextReview: middle })}>{T.quarterMidpoint(shortDate(middle))}</button>}
      {doc.reviewed && <p className="muted">{T.quarterReviewed(shortDate(doc.reviewed))}</p>}
    </Pop>
  </span>;
}

/** A goal no plan holds yet, and one press that puts it into the month. */
function Unplanned({ parent }: { parent: { key: string; item: Item } }) {
  const T = useT();
  const [busy, setBusy] = useState(false);
  const words = T.linkAddTo(monthName(belowKey(parent.key)!.slice(6)));
  return <div className="goal-unplanned">
    <span>{T.quarterMap.unplanned}</span>
    <button type="button" className="goal-ifthen-toggle" disabled={busy} aria-label={`${words}: ${parent.item.text}`}
      onClick={() => { setBusy(true); addBelow(parent).catch(() => setBusy(false)); }}><IconPlus />{words}</button>
  </div>;
}

/** The dates of a week, under it in the list. */
function WeekMarks({ marks, className }: { marks: Mark[]; className: string }) {
  if (!marks.length) return null;
  return <ul className={`q-marks ${className}`}>{marks.map((m) => <li key={m.from + m.text}><span className="num">{markDates(m)}</span> {m.text}</li>)}</ul>;
}
const markDates = (m: Mark) => (m.from === m.to ? shortDate(m.from) : `${shortDate(m.from)} – ${shortDate(m.to)}`);

export function Quarter({ id }: { id: string }) {
  const T = useT();
  const { value: q, update, status, error, retry } = useDoc<QuarterDoc>(`quarter:${id}`, emptyQuarter);
  const { settings, update: updateSettings } = useSettings();
  const weeks = quarterWeeks(id), shown = shownQuarterWeeks(id);
  const [from, to] = quarterRange(id);
  const firstDay = weekDays(shown[0])[0], lastDay = weekDays(shown[shown.length - 1])[6];
  const { docs: weekDocs, error: weekError, retry: retryWeeks } = useRange<WeekDoc>(`week:${shown[0]}`, `week:${shown[shown.length - 1]}`);
  const { docs: dayDocs, error: dayError, retry: retryDays } = useRange<DayDoc>(
    `day:${firstDay < from ? firstDay : from}`, `day:${lastDay > to ? lastDay : to}`,
  );
  const t = today();
  const cur = weekOf(t);
  const idx = weeks.indexOf(cur);
  const weeksHeading = useRef<HTMLHeadingElement>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const weekDates = new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'short' });
  const dayDistance = (date: string) => (Date.parse(date) - Date.parse(t)) / 86400000;
  const goals = q?.goals ?? [];
  const qkey = `quarter:${id}`;
  const [mFrom, mTo] = belowRange(qkey)!;
  const { docs: monthDocs } = useRange<MonthDoc>(mFrom, mTo);
  const progressFor = (g: Item): GoalProgress | null =>
    computeGoalProgress({ goalKey: qkey, goalId: g.id, weeks, currentWeek: cur, monthDocs, weekDocs, dayDocs });
  const [yy, qq] = id.split('-Q');
  const { value: yearDoc } = useDoc<YearDoc>(`year:${yy}`, () => ({ good: '', change: '' }));
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [checkin, setCheckin] = useState(false);
  const intention = yearDoc?.intention?.trim();
  const yearChoices: Choice[] = intention ? [{ key: `year:${yy}`, id: YEAR_INTENTION, text: intention, done: false, where: `${T.year.title} ${yy}` }] : [];
  const fullDate = new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const dateOf = (day: string) => fullDate.format(new Date(day + 'T12:00:00Z'));
  const named = goals.filter((g) => g.text.trim() && !g.cancelled);
  const view = named.length ? settings.views?.quarter?.weeks ?? 'goals' : 'table';
  const marks = useMemo(() => marksIn(firstDay, lastDay, settings, monthDocs?.values() ?? [], T.dayOff.title), [firstDay, lastDay, settings, monthDocs, T]);
  const marksOf = (days: string[]) => marks.filter((m) => m.to >= days[0] && m.from <= days[6]);
  // what the goals ask for now: a look at them on the day chosen for it, or the check-in as the quarter ends
  const due = q ? quarterDue(id, q, t) : null;
  const [reviewing, setReviewing] = useState(false);
  const ready = !!(monthDocs && weekDocs && dayDocs);

  return (
    <div className="quarter-screen">
      <div className="title-row">
        <div>
          <h1>{T.quarterTitle(qq, yy)}</h1>
          <p className="sub num">
            {rangeLabel(from, to)}
            {idx >= 0 && t >= from && t <= to && <> · <strong>{T.weekOfN(idx + 1, weeks.length)}</strong></>}
            {' · '}<a className="card-link" href={`/year/${yy}`} onClick={onLinkClick}>{T.year.title} {yy}</a>
          </p>
        </div>
        <div className="title-actions">
          {q && <div className="title-meta quarter-plan">
          <QuarterSettings id={id} doc={q} end={to} change={(patch) => update((x) => ({ ...x, ...patch }))} />
          {q.checkin ? <span className="meta">{T.year.checkinDone(dateOf(q.checkin.at))}</span>
            : unsettled(q).length > 0 && t >= addDays(to, -30) && <button type="button" className="year-link" onClick={() => setCheckin(true)}>{T.year.checkin}</button>}
          {qq === '1' && <CarryForward year={Number(yy)} defaultQuarter={id} />}
        </div>}
          <SaveStamp status={status} />
          {id >= quarterOf(t) && <a className={`btn${q && !q.plannedAt ? ' primary' : ''}`} href={`/plan/${id}`} onClick={onLinkClick}>{q?.plannedAt ? T.weekPlan.replan : T.planFlow.quarter.start}</a>}
          <button type="button" className="q-jump btn ghost" onClick={() => {
            weeksHeading.current?.focus({ preventScroll: true });
            weeksHeading.current?.scrollIntoView({ block: 'start' });
          }}>{T.theWeeks}<IconRight /></button>
          <div className="stepper">
            <a className="btn icon" href={`/quarter/${addQuarters(id, -1)}`} onClick={onLinkClick} aria-label={T.prevQuarter}><IconLeft /></a>
            <a className="btn" href={`/quarter/${quarterOf(t)}`} onClick={onLinkClick}>{T.thisQuarter}</a>
            <a className="btn icon" href={`/quarter/${addQuarters(id, 1)}`} onClick={onLinkClick} aria-label={T.nextQuarter}><IconRight /></a>
          </div>
        </div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />
      {due && <section className="panel quarter-due" aria-labelledby="q-due-h">
        <div><h2 id="q-due-h">{due === 'end' ? T.quarterCheck.endTitle : T.quarterCheck.title}</h2>
          <p className="muted">{due === 'end' ? T.quarterCheck.endBody : T.quarterCheck.body}</p></div>
        <button type="button" className="btn" onClick={() => (due === 'end' ? setCheckin(true) : setReviewing(true))}>{T.quarterCheck.start}</button>
      </section>}

      <div className="grid quarter-layout">
        <PlanLists planKey={qkey} doc={q} below={monthDocs} choices={yearChoices}
          setItems={(list, items) => update((x) => ({ ...x, [list]: items }))}
          goals={{ title: T.seasonFor, label: T.quarterGoals, placeholder: T.addGoal, line: (g, change) => {
            const prog = progressFor(g);
            return <>
              {prog && (
                <div className="goal-progress">
                  <span className="goal-progress-text">{T.goalProgress(prog.done, prog.total, prog.weekIndex, prog.totalWeeks)}</span>
                  <div className="goal-pace" role="img" aria-label={T.goalPaceLabel(prog.donePct, prog.elapsedPct)}>
                    <i className="goal-pace-done" style={{ width: `${prog.donePct}%` }} />
                    {prog.elapsedPct > 0 && <span className="goal-pace-elapsed" style={{ left: `${prog.elapsedPct}%` }} />}
                  </div>
                </div>
              )}
              {!prog && ready && !g.done && g.text.trim() && t <= to && <Unplanned parent={{ key: qkey, item: g }} />}
              <div className="goal-row-notes">
                <GoalIfThen value={g.ifThen} onSave={ifThen => change({ ifThen })} />
                <GoalCheckpoints goal={g} progress={prog} change={change} />
              </div>
            </>;
          } }} />

        <section className="panel flush span-8 quarter-agenda" aria-labelledby="weeks-h">
          <header>
            <h2 id="weeks-h" ref={weeksHeading} tabIndex={-1}>{T.theWeeks}</h2>
            <span className="q-week-meta">
              {t >= from && <button type="button" className="card-link" aria-haspopup="dialog" disabled={!dayDocs}
                onClick={() => setSummaryOpen(true)}>{T.quarterSummary}</button>}
              <span className="meta num">{t < from ? T.quarterStarts(dayDistance(from)) : T.quarterTime(dayDistance(to))}</span>
            </span>
          </header>
          <nav className="quarter-periods" aria-label={T.quarterTitle(qq, yy)}>
            {quarterMonths(id).map(m => {
              const [start, end] = monthRange(m);
              const elapsed = t < start ? 0 : t > end ? 100 : Number(t.slice(-2)) / Number(end.slice(-2)) * 100;
              return <a key={m} href={`/month/${m}`} onClick={onLinkClick} aria-current={t.startsWith(m) ? 'date' : undefined}>
                {monthName(m)}<IconRight />
                <span aria-hidden="true"><i style={{ width: `${elapsed}%` }} /></span>
              </a>;
            })}
          </nav>
          {(weekError || dayError) && <div className="notice error">{T.quarterLoadError}
            <button type="button" className="btn sm" onClick={() => { if (weekError) retryWeeks(); if (dayError) retryDays(); }}>{T.retry}</button>
          </div>}
          {named.length > 0 && <div className="q-view"><Segmented className="sm" role="group" aria-label={T.theWeeks}>
            {QUARTER_WEEKS.map((key) => <button key={key} type="button" aria-pressed={view === key}
              onClick={() => updateSettings((x) => setPageView(x, 'quarter', { weeks: key }))}>{T.quarterMap.views[key]}</button>)}
          </Segmented></div>}
          {view === 'goals' ? <div className="q-by-goal">
            {ready ? <GoalMap goalKey={qkey} goals={named} weeks={shown} own={weeks} current={cur} docs={{ monthDocs, weekDocs, dayDocs }} />
              : !weekError && !dayError && <SkRows n={4} two end />}
            {marks.length > 0 && <div className="q-dates-list">
              <h3>{T.quarterDates}</h3>
              <ul>{marks.map((m) => <li key={m.from + m.text}><a href={`/day/${m.from}`} onClick={onLinkClick}><span className="num">{markDates(m)}</span><span>{m.text}</span></a></li>)}</ul>
            </div>}
          </div> : <table className="quarter-weeks" aria-labelledby="weeks-h">
            <thead>
              <tr><th>{T.weekCol}</th><th className="q-dates">{T.datesCol}</th><th className="n">{T.planDoneCol}</th><th className="n">{T.shutdownsCol}</th></tr>
            </thead>
            <tbody>
              {shown.map(w => {
                const items = weekDocs?.get(`week:${w}`)?.items.filter(i => i.text.trim()) ?? [];
                const days = weekDays(w);
                const marks = days.map(d => !!dayDocs?.get(`day:${d}`)?.shutdown.done);
                const dates = weekDates.formatRange(parseISODate(days[0]), parseISODate(days[6]));
                const label = T.weekN(weekNumber(w)), noted = marksOf(days);
                const edge = weeks.includes(w) ? null : T.quarterEdge(days.filter((d) => d >= from && d <= to).length);
                const unfolded = expanded === w;
                const count = T.of(items.filter(i => i.done).length, items.length);
                return <Fragment key={w}>
                  <tr className={`${w === cur ? 'is-current' : w < cur ? 'is-past' : 'is-future'}${edge ? ' is-edge' : ''}`}>
                    <td>
                      <a href={`/week/${w}`} onClick={onLinkClick} aria-current={w === cur ? 'date' : undefined}>
                        <b>{label}</b>{w === cur && <span>{T.thisWeekSuffix}</span>}
                        <small className="q-mobile-dates">{dates}{edge && ` · ${edge}`}</small>
                      </a>
                      <WeekMarks marks={noted} className="q-mobile-dates" />
                    </td>
                    <td className="q-dates muted num">{dates}{edge && <small> · {edge}</small>}<WeekMarks marks={noted} className="" /></td>
                    <td className="n">
                      {items.length ? <button type="button" className="q-preview"
                        aria-expanded={unfolded} aria-label={`${T.quarterPreview(label)}, ${count}`}
                        onClick={() => setExpanded(unfolded ? null : w)}>
                        {count}<IconRight />
                      </button> : weekDocs && w >= cur ? (
                        <a className="q-preview" href={`/plan/${w}`} onClick={onLinkClick} aria-label={`${T.quarterPlan} · ${label}`}>
                          {T.year.plan}<IconRight />
                        </a>
                      ) : weekDocs || weekError ? '—' : <SkText w={44} i={shown.indexOf(w)} />}
                    </td>
                    <td className="n">
                      {w <= cur && dayDocs ? <div className="q-shutdowns">
                        <span aria-hidden="true">{marks.map((done, i) => <i key={days[i]} className={done ? 'done' : undefined} />)}</span>
                        {T.of(marks.filter(Boolean).length, 7)}
                      </div> : w > cur || dayDocs || dayError ? '—' : <SkText w={72} i={shown.indexOf(w)} />}
                    </td>
                  </tr>
                  {unfolded && items.length > 0 && <tr className="q-expanded"><td colSpan={4}>
                    <ul>{items.map(item => <li key={item.id}>
                      {item.done ? <s>{item.text}</s> : item.text}
                    </li>)}</ul>
                    <a className="card-link" href={`/plan/${w}`} onClick={onLinkClick}>{T.quarterPlan}</a>
                  </td></tr>}
                </Fragment>;
              })}
            </tbody>
          </table>}
        </section>

        <section className="panel flush span-4 quarter-notes notes-card" aria-labelledby="qn-h">
            <header><h2 id="qn-h"><label htmlFor="q-notes">{T.strategy}</label></h2></header>
            {q ? <ProseArea id="q-notes" className="input" rows={8} value={q.notes} placeholder={T.strategyPh}
              onChange={(e) => update((x) => ({ ...x, notes: e.target.value }))} /> : <SkLines n={4} />}
        </section>
      </div>
      {summaryOpen && dayDocs && <QuarterSummary id={id} today={t} docs={dayDocs} onClose={() => setSummaryOpen(false)} />}
      {checkin && q && <CheckinDialog quarter={id} goals={unsettled(q)} onClose={() => setCheckin(false)} />}
      {reviewing && <GoalReview quarter={id} goals={goals} onClose={() => setReviewing(false)} />}
    </div>
  );
}
