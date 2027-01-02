import { Sk, SkLines, SkText } from '../components/Skeleton';
import { ProseArea } from '../components/ProseArea';
import { Pop } from '../components/Pop';
import { ScheduleExceptions } from './ScheduleExceptions';
import { CalendarView } from '../components/CalendarView';
import { useRef, useState } from 'react';
import { useSettings } from '../App';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconCaret, IconPrint, IconLeft, IconRight, IconX } from '../components/Icons';
import {
  addMonths, clock, duration, fmtDay, longDate, monthDays, monthOf, monthTitle, displayMonthWeeks as monthWeeks, quarterOf, shortDate, today, displayWeekDays as weekDays, weekNumber, displayWeekOf as weekOf,
} from '../lib/dates';
import { useT } from '../lib/i18n';
import { amount } from '../lib/numbers';
import { emptyMonth, MONTH_LAYOUTS, setPageView, featureOn, minutesOfKind, type DayDoc, type MonthDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useSwipeNav } from '../lib/swipe';
import { useDoc, useRange } from '../lib/useDoc';
import { PlanLists } from '../components/PlanLists';
import { belowRange, planItems, PLAN_LISTS, type PlanList } from '../lib/links';
import { emptyInbox, type InboxDoc, type Item, type WeekDoc } from '../lib/model';
import { eventUid, useCalendar } from '../lib/calendar';
import { isActive } from '../lib/tasks';
import { computeGoalProgress, type GoalProgress } from '../lib/goalProgress';
import { GoalCheckpoints, GoalIfThen } from './Quarter';
import { MonthCarry } from './MonthCarry';
import { insertAt, offerUndo } from '../lib/undo';
import { markExam } from '../lib/exam';
import { ExamPlanner } from './ExamPlanner';
import type { Exam } from '../lib/exam';
import { parseISODate } from '../lib/dates';
import { weekdayIndex } from '../lib/templates';

export function Month({ id }: { id: string }) {
  const T = useT();
  const { settings, update: updateSettings } = useSettings();
  const { value: month, update, status, error, retry } = useDoc<MonthDoc>(`month:${id}`, emptyMonth);
  const savedLayout = settings.views?.month?.layout;
  const layout = savedLayout === 'weeks' || savedLayout === 'bottom' ? savedLayout : 'side';
  const [showGoalTools, setShowGoalTools] = useState(false);
  const [notesFolded, setNotesFolded] = useState(false);
  const [openPanel, setOpenPanel] = useState<PlanList | 'details'>();
  const weeks = monthWeeks(id);
  const first = weekDays(weeks[0])[0], last = weekDays(weeks[weeks.length - 1])[6];
  const { docs, error: docsError } = useRange<DayDoc>(`day:${first}`, `day:${last}`);
  const calendar = useCalendar(first, last);
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<{ from: string; to: string }>();
  const exceptionTrigger = useRef<HTMLElement>(null);
  const [offPop, setOffPop] = useState<{ left: number; top: number; list?: boolean }>();
  const [anchor, setAnchor] = useState<string>();
  const [examOpen, setExamOpen] = useState<{ exam: Exam | null } | null>(null);
  const exams = [...(settings.exams ?? [])].filter((x) => x.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
  const t = today();
  const days = monthDays(id);
  const habits = settings.metrics.filter((m) => m.kind === 'check' && !m.archived);
  const goals = month?.goals ?? [];
  const mkey = `month:${id}`;
  const [wFrom, wTo] = belowRange(mkey)!;
  const { docs: weekDocs } = useRange<WeekDoc>(wFrom, wTo);
  const curWeek = weekOf(t);
  const progressFor = (g: Item): GoalProgress | null =>
    computeGoalProgress({ goalKey: mkey, goalId: g.id, weeks, currentWeek: curWeek, weekDocs, dayDocs: docs });
  const dates = [...(month?.dates ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  const kept = dates.filter((d) => !(settings.exams ?? []).some((x) => x.date === d.date && x.name === d.text));
  /** What a day of the calendar names: dates kept with the month (exams among them), events of the calendars, tasks that end then. */
  const onDay = (d: string) => {
    const own = dates.filter((x) => x.date === d).map((x) => ({ id: x.id, text: x.text }));
    const events = (calendar?.days[d] ?? []).filter((e) => !e.declined).map((e) => ({ id: `${e.cal}|${eventUid(e)}|${e.start}`, text: e.allDay ? e.title : `${clock(e.start)} ${e.title}` }));
    // a daily or weekly task would fill the month: only what ends once or rarely is named
    const tasks = featureOn(settings, 'inbox') ? (inbox?.items ?? []).filter((x) => x.due === d && isActive(x) && !['day', 'week'].includes(x.repeat?.unit ?? '')).map((x) => ({ id: x.id, text: x.text })) : [];
    return [...own, ...events, ...tasks].filter((x, i, all) => all.findIndex((y) => y.text === x.text) === i);
  };

  // the month in numbers, from the days themselves
  const dayDocs = days.map((d) => docs?.get(`day:${d}`)).filter((x): x is DayDoc => !!x);
  const shutdowns = dayDocs.filter((d) => d.shutdown.done).length;
  const deepMin = dayDocs.reduce((s, d) => s + (typeof d.metrics.deep === 'number' ? d.metrics.deep * 60 : minutesOfKind(d, 'deep')), 0);
  const weekdayNames = weekDays(weeks[0]).map((d) => fmtDay(d, { weekday: 'short' }));

  const swipe = useSwipeNav(`/month/${addMonths(id, -1)}`, `/month/${addMonths(id, 1)}`);
  const showNotes = settings.views?.month?.notes !== false;
  const hasDates = kept.length > 0 || (featureOn(settings, 'exams') && exams.length > 0);
  const panelLabels = {
    goals: T.monthGoals, priorities: T.planLists.priorities, todos: T.planLists.todos,
    details: hasDates ? (showNotes ? T.monthLayout.details : T.monthLayout.dates) : T.monthNotes,
  };
  const panels = (
    <div key="panels" className="month-panels" id="month-panels" data-open={openPanel}>
      <PlanLists collapsible={layout === 'side'} planKey={mkey} doc={month} below={weekDocs}
        setItems={(list, items) => update((m) => ({ ...m, [list]: items }))}
        goals={{ title: T.mustDeliverMonth, label: T.monthGoals, placeholder: T.addMonthGoal, aside: <>
          {layout === 'side' && goals.some(g => !g.ifThen && !g.checkpoints?.length) && (
            <button type="button" className="goal-tools-toggle" aria-pressed={showGoalTools}
              title={T.monthLayout.goalTools} onClick={() => setShowGoalTools(shown => !shown)}>
              {T.monthLayout.goalDetails}
            </button>
          )}
          <MonthCarry id={id} />
        </>, line: (g, change) => {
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
            <div className="goal-row-notes" hidden={layout === 'side' && !showGoalTools && !g.ifThen && !g.checkpoints?.length}>
              <GoalIfThen value={g.ifThen} onSave={ifThen => change({ ifThen })} />
              <GoalCheckpoints goal={g} progress={prog} change={change} />
            </div>
          </>;
        } }} />
      <div className="stack span-4 month-side">
        {featureOn(settings, 'exams') && exams.length > 0 && (
          <section className="panel" aria-labelledby="ex-h" data-anim>
            <header><h2 id="ex-h">{T.exams}</h2></header>
            <div className="date-list">
              {exams.map((x) => {
                const left = Math.round((parseISODate(x.date).getTime() - parseISODate(t).getTime()) / 86400000);
                return (
                  <div className="date-row exam-row" key={x.id}>
                    <span className="num">{shortDate(x.date)}</span>
                    <span><b style={{ fontWeight: 500 }}>{x.name}</b> <small className="muted num">· {T.examLeft(left)}</small></span>
                    <span className="row-actions">
                      <button type="button" className="card-link" onClick={() => setExamOpen({ exam: x })}>{T.examReplan}</button>
                      <button type="button" className="btn ghost icon" aria-label={T.examRemove(x.name)}
                        onClick={() => {
                          updateSettings((s) => ({ ...s, exams: (s.exams ?? []).filter((y) => y.id !== x.id) }));
                          void markExam(x, null);
                          offerUndo(T.deleted(x.name), () => { updateSettings((s) => ({ ...s, exams: [...(s.exams ?? []), x] })); void markExam(null, x); });
                        }}><IconX /></button>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* dates kept here before the calendar took them over: still on it, and removable */}
        {kept.length > 0 && <section className="panel" aria-labelledby="md-h" data-anim>
          <header><h2 id="md-h">{T.datesToRemember}</h2></header>
          <div className="date-list" id="month-dates">
            {kept.map((d) => (
              <div className="date-row" key={d.id}>
                <a className="num" href={`/day/${d.date}`} onClick={onLinkClick}>{shortDate(d.date)}</a>
                <span>{d.text}</span>
                <button type="button" className="btn ghost icon" aria-label={T.remove(d.text)} onClick={() => {
                  const at = (month?.dates ?? []).findIndex((x) => x.id === d.id);
                  update((m) => ({ ...m, dates: m.dates.filter((x) => x.id !== d.id) }));
                  offerUndo(T.deleted(d.text || shortDate(d.date)), () => update((m) => ({ ...m, dates: insertAt(m.dates, at, d) })));
                }}><IconX /></button>
              </div>
            ))}
          </div>
        </section>}

        {showNotes && <section className="panel flush notes-card" aria-labelledby="mn-h" data-anim>
          <header><h2 id="mn-h">{layout === 'side' ? (
            <button type="button" className="plan-fold" aria-expanded={!notesFolded} onClick={() => setNotesFolded(folded => !folded)}>
              {T.monthNotes}<IconCaret />
            </button>
          ) : <label htmlFor="m-notes">{T.monthNotes}</label>}</h2></header>
          {month ? <ProseArea grow id="m-notes" aria-labelledby="mn-h" className="input" rows={5} value={month.notes} placeholder={T.monthNotesPh}
            onChange={(e) => update((m) => ({ ...m, notes: e.target.value }))} /> : <SkLines n={3} />}
        </section>}
      </div>
    </div>
  );

  return (
    <div className="swipe-area month-screen" ref={swipe}>
      <div className="title-row">
        <div>
          <h1>{monthTitle(id)}</h1>
          <p className="sub num">
            {docs ? T.monthFinding(goals.filter((g) => g.done).length, goals.length, shutdowns, duration(Math.round(deepMin))) : <SkText w={220} />}
            {' · '}<a className="card-link" style={{ fontWeight: 400 }} href={`/quarter/${quarterOf(`${id}-01`)}`} onClick={onLinkClick}>{T.quarterShort(quarterOf(`${id}-01`))}</a>
          </p>
        </div>
        <div className="title-actions"><CalendarView view="month" date={`${id}-01`} />
          <select className="btn month-picker" aria-label={T.monthLayout.label} title={T.monthLayout.label} value={layout}
            onChange={e => {
              const next = MONTH_LAYOUTS.find(value => value === e.currentTarget.value);
              if (next) {
                setOpenPanel(undefined);
                updateSettings(s => setPageView(s, 'month', { layout: next }));
              }
            }}>
            {MONTH_LAYOUTS.map(value => <option key={value} value={value}>{T.monthLayout[value]}</option>)}
          </select>
          <SaveStamp status={status} />
          {id >= monthOf(t) && <a className={`btn${month && !month.plannedAt ? ' primary' : ''}`} href={`/plan/${id}`} onClick={onLinkClick}>{month?.plannedAt ? T.weekPlan.replan : T.planFlow.month.start}</a>}
          {featureOn(settings, 'exams') && <button type="button" className="btn" onClick={() => setExamOpen({ exam: null })}>{T.examPlan}</button>}
          <button type="button" className="btn icon hide-phone" onClick={() => window.print()} aria-label={T.printPage} title={T.printPage}><IconPrint /></button>
          <div className="stepper">
            <a className="btn icon" href={`/month/${addMonths(id, -1)}`} onClick={onLinkClick} aria-label={T.prevMonth}><IconLeft /></a>
            <a className="btn" href={`/month/${monthOf(t)}`} onClick={onLinkClick}>{T.thisMonth}</a>
            <a className="btn icon" href={`/month/${addMonths(id, 1)}`} onClick={onLinkClick} aria-label={T.nextMonth}><IconRight /></a>
          </div>
        </div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />

      <div className="grid month-layout" data-layout={layout}>
        {layout === 'weeks' && (
          <div className="month-tabs">
            {([...PLAN_LISTS, 'details'] as const).map(panel => {
              if (panel === 'details' && !hasDates && !showNotes) return null;
              const items = panel === 'details' ? [] : planItems(mkey, month, panel).filter(item => item.text.trim());
              return <button type="button" className="btn" key={panel} aria-expanded={openPanel === panel}
                aria-controls="month-panels" onClick={() => setOpenPanel(openPanel === panel ? undefined : panel)}>
                {panelLabels[panel]}{items.length > 0 && <span className="num muted">{T.of(items.filter(item => item.done).length, items.length)}</span>}
              </button>;
            })}
          </div>
        )}
        {layout === 'weeks' && panels}
        <section key="calendar" className="panel flush span-8 month-cal" aria-labelledby="cal-h" data-anim>
          <header>
            <h2 id="cal-h">{T.monthCalendar}</h2>
            <div className="legend">
              <span><i className="lg-shut" />{T.legendShutdown}</span>
              {habits.length > 0 && <span><i className="lg-habit" />{T.legendHabits}</span>}
              <span><i className="lg-date" />{T.legendDate}</span>
            </div>
            <button type="button" className="card-link" onClick={e => { exceptionTrigger.current = e.currentTarget; const r = e.currentTarget.getBoundingClientRect(); setSelection(undefined); setOffPop({ left: r.left, top: r.bottom, list: true }); }}>{T.dayOff.summary((settings.exceptions ?? []).filter(e => e.from <= `${id}-31` && e.to >= `${id}-01`).length)}</button>
            <button type="button" className="btn" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setAnchor(undefined); }}>{T.dayOff.select}</button>
          </header>
          <div className="cal" aria-label={monthTitle(id)}>
            <div className="cal-row head" aria-hidden="true">
              <span className="wk" />
              {weekdayNames.map((n) => <span key={n}>{n}</span>)}
              {layout === 'weeks' && <span className="month-focus-label">{T.monthLayout.focus}</span>}
            </div>
            {weeks.map((w) => (
              <div className={`cal-row${w === weekOf(t) ? ' cur' : ''}`} key={w}>
                <a className="wk num" href={`/week/${w}`} onClick={onLinkClick} aria-label={T.weekN(weekNumber(w))}>{weekNumber(w)}</a>
                {weekDays(w).map((d) => {
                  const inMonth = d.slice(0, 7) === id;
                  const doc = docs?.get(`day:${d}`);
                  const deep = doc?.metrics.deep;
                  const done = doc ? habits.filter((h) => doc.metrics[h.id] === true).length : 0;
                  const remember = onDay(d);
                  const dayOffs = (settings.exceptions ?? []).filter((e, i, all) => e.from <= d && d <= e.to &&
                    all.findIndex(x => x.from === e.from && x.to === e.to && x.label === e.label && JSON.stringify(x.applies) === JSON.stringify(e.applies)) === i);
                  return (
                    <a key={d} title={[...dayOffs.map(e => e.label || T.dayOff.title), ...remember.map(r => r.text)].join('\n') || undefined}
                      href={`/day/${d}`} onClick={e => { if (!selecting) { onLinkClick(e); return; } e.preventDefault(); exceptionTrigger.current = e.currentTarget; const r = e.currentTarget.getBoundingClientRect(); setOffPop({ left: r.left, top: r.bottom }); if (!anchor) { setAnchor(d); setSelection({ from: d, to: d }); } else { setSelection({ from: anchor < d ? anchor : d, to: anchor > d ? anchor : d }); setAnchor(undefined); } }}
                      className={`cal-day${weekdayIndex(d) >= 5 ? ' weekend' : ''}${inMonth ? '' : ' out'}${d === t ? ' is-today' : ''}${selecting && selection && selection.from <= d && d <= selection.to ? ' day-off-selected' : ''}`}>
                      <span className="cal-day-meta">
                        <span className="dn num" aria-hidden="true">{Number(d.slice(8))}</span>
                        <span className="sr-only">{longDate(d)}{remember.length > 0 && `, ${T.monthReminderCount(remember.length)}`}</span>
                        {(remember.length > 0 || dayOffs.length > 0) && <span className="cal-reminder-dot" aria-hidden="true" />}
                        {typeof deep === 'number' && <span className="dv num">{amount(deep, settings.metrics.find((m) => m.id === 'deep')?.unit)}</span>}
                      </span>
                      {doc?.shutdown.done && <span className="shut" title={T.legendShutdown} />}
                      <span className="cal-chips">
                        {dayOffs.map(e => <span className="rem day-off-mark" key={e.id} title={e.label || T.dayOff.title}>{e.label || T.dayOff.title}</span>)}
                        {remember.slice(0, 2).map((r) => <span key={r.id} className="rem" title={r.text}>{r.text}</span>)}
                        {remember.length > 2 && <span className="rem" title={remember.slice(2).map((r) => r.text).join(", ")}>{T.monthDatesMore(remember.length - 2)}</span>}
                      </span>
                      {!docs && !docsError && inMonth && d <= t && <Sk className="sk-month-day" i={Number(d.slice(8)) / 4} />}
                      {habits.length > 0 && doc && (
                        <span className="hb" aria-label={`${T.legendHabits}: ${done}/${habits.length}`}>
                          <i style={{ transform: `scaleX(${done / habits.length})` }} />
                        </span>
                      )}
                    </a>
                  );
                })}
                {layout === 'weeks' && <WeekFocus id={w} week={weekDocs?.get(`week:${w}`)} />}
              </div>
            ))}
          </div>
        </section>
        {layout !== 'weeks' && panels}
      </div>
      <div className="exception-anchor" style={{ position: 'fixed', left: offPop?.left ?? 0, top: offPop?.top ?? 0 }}><Pop triggerRef={exceptionTrigger} floating open={!!offPop} onClose={() => { setOffPop(undefined); }} title={offPop?.list || !selection ? T.dayOff.title : selection.from === selection.to ? shortDate(selection.from) : shortDate(selection.from) + ' - ' + shortDate(selection.to)} className="exception-pop"><ScheduleExceptions key={selection?.from + ':' + selection?.to + ':' + offPop?.list} settings={{ ...settings, exceptions: (settings.exceptions ?? []).filter(e => e.from <= `${id}-31` && e.to >= `${id}-01`) }} update={updateSettings} selection={offPop?.list ? undefined : selection} onClose={() => setOffPop(undefined)} /></Pop></div>
      <ExamPlanner open={!!examOpen} exam={examOpen?.exam ?? null} onClose={() => setExamOpen(null)} />
    </div>
  );
}

function WeekFocus({ id, week }: { id: string; week?: WeekDoc }) {
  const T = useT();
  const items = planItems(`week:${id}`, week).filter(item => !item.cancelled && item.text.trim());
  const open = items.filter(item => !item.done);
  const shown = (open.length ? open : items).slice(0, 2);
  return (
    <a className="month-focus" href={`/week/${id}`} onClick={onLinkClick}>
      <span className="muted">{T.weekN(weekNumber(id))}{items.length > 0 && ` · ${T.of(items.length - open.length, items.length)}`}</span>
      {shown.length === 0 ? T.monthLayout.plan : shown.map(item =>
        <span className={item.done ? 'completed' : undefined} key={item.id} title={item.text}>{item.text}</span>)}
    </a>
  );
}
