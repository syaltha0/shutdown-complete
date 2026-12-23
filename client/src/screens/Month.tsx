import { ProseArea } from '../components/ProseArea';
import { Pop } from '../components/Pop';
import { ScheduleExceptions } from './ScheduleExceptions';
import { CalendarView } from '../components/CalendarView';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useSettings } from '../App';
import { Checklist } from '../components/Checklist';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconPrint, IconLeft, IconPlus, IconRight, IconX } from '../components/Icons';
import {
  addMonths, duration, fmtDay, longDate, monthDays, monthOf, monthTitle, displayMonthWeeks as monthWeeks, quarterOf, shortDate, today, displayWeekDays as weekDays, weekNumber, displayWeekOf as weekOf,
} from '../lib/dates';
import { useT } from '../lib/i18n';
import { emptyMonth, featureOn, minutesOfKind, readLegacyView, setPageView, uid, type DayDoc, type MonthDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useSwipeNav } from '../lib/swipe';
import { useDoc, useRange } from '../lib/useDoc';
import { BrokenDown, PartOf, whereOf } from '../components/Links';
import { aboveKeys, belowRange, choicesOf, servingOf } from '../lib/links';
import { emptyQuarter, type Item, type QuarterDoc, type WeekDoc } from '../lib/model';
import { computeGoalProgress, type GoalProgress } from '../lib/goalProgress';
import { GoalCheckpoints } from './Quarter';
import { MonthCarry } from './MonthCarry';
import { insertAt, offerUndo } from '../lib/undo';
import { ExamPlanner } from './ExamPlanner';
import type { Exam } from '../lib/exam';
import { parseISODate } from '../lib/dates';

function MonthList({ children }: { children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const area = slot.current!;
    const viewport = scroll.current!;
    const content = viewport.firstElementChild!;
    const panel = area.parentElement!;
    const blockMargins = (style: CSSStyleDeclaration) =>
      parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    const fitMinimum = () => {
      const style = getComputedStyle(panel);
      let minimum = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      for (const child of panel.children) {
        if (child !== area) minimum += child.getBoundingClientRect().height + blockMargins(getComputedStyle(child));
      }
      // Keep space for one row, even when the other list has much more content (a goal with progress and links is 72px).
      minimum += Math.min(content.firstElementChild?.getBoundingClientRect().height ?? 0, 96);
      panel.style.setProperty('--month-panel-min', `${Math.ceil(minimum)}px`);
    };
    const fit = () => {
      if (getComputedStyle(viewport).overflowY !== 'auto') return;
      // Preserve the list's natural size while rounding its viewport down to a row boundary.
      area.style.setProperty('--month-list-height', `${content.getBoundingClientRect().height}px`);
      fitMinimum();
      const available = area.clientHeight;
      const top = content.getBoundingClientRect().top;
      let height = 0;
      for (const row of content.children) {
        const bottom = row.getBoundingClientRect().bottom - top;
        if (Math.ceil(bottom) > available) break;
        height = Math.ceil(bottom);
      }
      viewport.style.setProperty('--month-list-viewport', `${height || available}px`);
      markPartialRows();
    };
    const markPartialRows = () => {
      const { top, bottom, height } = viewport.getBoundingClientRect();
      for (const row of content.children) {
        const bounds = row.getBoundingClientRect();
        // Keep oversized rows readable by scrolling through them.
        row.toggleAttribute('data-partial-row', bounds.height <= height &&
          bounds.bottom > top && bounds.top < bottom &&
          (bounds.top < top - 1 || bounds.bottom > bottom + 1));
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    observer.observe(content);
    viewport.addEventListener('scroll', markPartialRows, { passive: true });
    fit();
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', markPartialRows);
    };
  }, [children]);

  return <div className="month-list-slot" ref={slot}><div className="month-list-scroll" ref={scroll}>{children}</div></div>;
}

export function Month({ id }: { id: string }) {
  const T = useT();
  const { settings, update: updateSettings } = useSettings();
  const { value: month, update, status, error, retry } = useDoc<MonthDoc>(`month:${id}`, emptyMonth);
  const weeks = monthWeeks(id);
  const first = weekDays(weeks[0])[0], last = weekDays(weeks[weeks.length - 1])[6];
  const { docs } = useRange<DayDoc>(`day:${first}`, `day:${last}`);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<{ from: string; to: string }>();
  const exceptionTrigger = useRef<HTMLElement>(null);
  const [offPop, setOffPop] = useState<{ left: number; top: number; list?: boolean }>();
  const [anchor, setAnchor] = useState<string>();
  const [newDate, setNewDate] = useState(`${id}-01`);
  const [newText, setNewText] = useState('');
  const datesExpanded = settings.views?.month?.datesExpanded ?? (readLegacyView('sc-month-dates-expanded') === 'true');
  function toggleDates() {
    updateSettings(s => setPageView(s, 'month', { datesExpanded: !datesExpanded }));
  }
  const [examOpen, setExamOpen] = useState<{ exam: Exam | null } | null>(null);
  const exams = [...(settings.exams ?? [])].filter((x) => x.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
  const t = today();
  const days = monthDays(id);
  const habits = settings.metrics.filter((m) => m.kind === 'check');
  const goals = month?.goals ?? [];
  // the season goals its goals can serve, and the weeks' items that serve its goals
  const mkey = `month:${id}`;
  const [qk] = aboveKeys(mkey);
  const { value: quarterDoc } = useDoc<QuarterDoc>(qk, emptyQuarter);
  const seasonChoices = choicesOf(qk, quarterDoc?.goals, whereOf(qk, T));
  const [wFrom, wTo] = belowRange(mkey)!;
  const { docs: weekDocs } = useRange<WeekDoc>(wFrom, wTo);
  const servingFor = (g: { id: string }) => [...(weekDocs?.entries() ?? [])].flatMap(([k, d]) => servingOf(d.items ?? [], mkey, g.id).map((item) => ({ key: k, item })));
  const curWeek = weekOf(t);
  const progressFor = (g: Item): GoalProgress | null =>
    computeGoalProgress({ goalKey: mkey, goalId: g.id, weeks, currentWeek: curWeek, weekDocs, dayDocs: docs });
  const [editingIfThen, setEditingIfThen] = useState<string | null>(null);
  const [ifThenDraft, setIfThenDraft] = useState('');
  function openIfThen(g: Item) { setEditingIfThen(g.id); setIfThenDraft(g.ifThen ?? ''); }
  function saveIfThen(change: (patch: Partial<Item>) => void) {
    const val = ifThenDraft.trim();
    change({ ifThen: val || undefined });
    setEditingIfThen(null);
  }
  const dates = [...(month?.dates ?? [])].sort((a, b) => a.date.localeCompare(b.date));

  // the month in numbers, from the days themselves
  const dayDocs = days.map((d) => docs?.get(`day:${d}`)).filter((x): x is DayDoc => !!x);
  const shutdowns = dayDocs.filter((d) => d.shutdown.done).length;
  const deepMin = dayDocs.reduce((s, d) => s + (typeof d.metrics.deep === 'number' ? d.metrics.deep * 60 : minutesOfKind(d, 'deep')), 0);
  const weekdayNames = weekDays(weeks[0]).map((d) => fmtDay(d, { weekday: 'short' }));

  function addDate() {
    const text = newText.trim();
    if (!text || !newDate) return;
    update((m) => ({ ...m, dates: [...(m.dates ?? []), { id: uid(), date: newDate, text }] }));
    setNewText('');
  }

  const swipe = useSwipeNav(`/month/${addMonths(id, -1)}`, `/month/${addMonths(id, 1)}`);
  return (
    <div className="swipe-area month-screen" ref={swipe}>
      <div className="title-row">
        <div>
          <h1>{monthTitle(id)}</h1>
          <p className="sub num">
            {docs ? T.monthFinding(goals.filter((g) => g.done).length, goals.length, shutdowns, duration(Math.round(deepMin))) : ' '}
            {' · '}<a className="card-link" style={{ fontWeight: 400 }} href={`/quarter/${quarterOf(`${id}-01`)}`} onClick={onLinkClick}>{T.quarterShort(quarterOf(`${id}-01`))}</a>
          </p>
        </div>
        <div className="title-actions"><CalendarView view="month" date={`${id}-01`} />
          <SaveStamp status={status} />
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

      <div className="grid month-layout">
        <div className="stack span-5 fill-col">
          <section className="panel" aria-labelledby="mg-h" data-anim>
            <header><h2 id="mg-h">{T.mustDeliverMonth}</h2><MonthCarry id={id} /></header>
            <MonthList>{month ? <Checklist label={T.monthGoals} items={goals} placeholder={T.addMonthGoal} onChange={(goals) => update((m) => ({ ...m, goals }))} steps
              line={(g, change) => {
                const prog = progressFor(g);
                return <>
                  <PartOf up={g.up} choices={seasonChoices} onChange={(up) => change({ up })} level={T.levels.quarter} place="line" />
                  <BrokenDown parent={{ key: mkey, item: g }} serving={servingFor(g)} place="line" />
                  {prog && (
                    <div className="goal-progress">
                      <span className="goal-progress-text">{T.goalProgress(prog.done, prog.total, prog.weekIndex, prog.totalWeeks)}</span>
                      <div className="goal-pace" role="img" aria-label={T.goalPaceLabel(prog.donePct, prog.elapsedPct)}>
                        <i className="goal-pace-done" style={{ width: `${prog.donePct}%` }} />
                        {prog.elapsedPct > 0 && <span className="goal-pace-elapsed" style={{ left: `${prog.elapsedPct}%` }} />}
                      </div>
                    </div>
                  )}
                  <div className="goal-row-notes">
                    <div className="goal-ifthen">
                      {editingIfThen === g.id ? (
                        <input className="goal-ifthen-input" aria-label={T.ifThenLabel} placeholder={T.ifThenPh} autoFocus
                          value={ifThenDraft} onChange={(e) => setIfThenDraft(e.target.value)}
                          onBlur={() => saveIfThen(change)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveIfThen(change); } else if (e.key === 'Escape') setEditingIfThen(null); }} />
                      ) : g.ifThen?.trim() ? (
                        <button type="button" className="goal-ifthen-text" onClick={() => openIfThen(g)}>{g.ifThen}</button>
                      ) : (
                        <button type="button" className="goal-ifthen-toggle" onClick={() => openIfThen(g)}>{T.ifThenAdd}</button>
                      )}
                    </div>
                    <GoalCheckpoints goal={g} progress={prog} change={change} />
                  </div>
                </>;
              }}
              tools={(g, change) => <>
                <PartOf up={g.up} choices={seasonChoices} onChange={(up) => change({ up })} level={T.levels.quarter} place="tool" />
                <BrokenDown parent={{ key: mkey, item: g }} serving={servingFor(g)} place="tool" />
              </>} />
              : <div className="skeleton" style={{ height: 132 }} />}</MonthList>
          </section>

          <section className="panel" aria-labelledby="md-h" data-anim>
            <header><h2 id="md-h">{T.datesToRemember}</h2></header>
            <MonthList><div className="date-list" id="month-dates">
              {month && dates.length === 0 && <div className="empty">{T.noDates}</div>}
              {(datesExpanded ? dates : dates.slice(0, 5)).map((d) => (
                <div className="date-row" key={d.id}>
                  <a className="num" href={`/day/${d.date}`} onClick={onLinkClick}>{shortDate(d.date)}</a>
                  <span>{d.text}</span>
                  <button type="button" className="btn ghost icon" aria-label={T.remove(d.text)}
                    onClick={() => {
                      const at = (month?.dates ?? []).findIndex((x) => x.id === d.id);
                      update((m) => ({ ...m, dates: m.dates.filter((x) => x.id !== d.id) }));
                      offerUndo(T.deleted(d.text || shortDate(d.date)), () => update((m) => ({ ...m, dates: insertAt(m.dates, at, d) })));
                    }}><IconX /></button>
                </div>
              ))}
            </div></MonthList>
            {dates.length > 5 && <button type="button" className="btn ghost month-dates-toggle" aria-expanded={datesExpanded} aria-controls="month-dates" onClick={toggleDates}>{datesExpanded ? T.monthDatesLess : T.monthDatesMore(dates.length - 5)}</button>}
            <form className="date-add" onSubmit={(e) => { e.preventDefault(); addDate(); }}>
              <select className="input num" aria-label={T.dateLabel} value={newDate} onChange={(e) => setNewDate(e.target.value)}>{days.map(d => <option key={d} value={d}>{fmtDay(d, { day: 'numeric', month: 'short', year: 'numeric' })}</option>)}</select>
              <input className="input" aria-label={T.whatLabel} placeholder={T.datePh} value={newText} onChange={(e) => setNewText(e.target.value)} />
              <button className="btn" type="submit" disabled={!newText.trim()}><IconPlus />{T.addDate}</button>
            </form>
          </section>

          {featureOn(settings, 'exams') && exams.length > 0 && (
            <section className="panel" aria-labelledby="ex-h" data-anim>
              <header><h2 id="ex-h">{T.exams}</h2></header>
              <MonthList><div className="date-list">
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
                            offerUndo(T.deleted(x.name), () => updateSettings((s) => ({ ...s, exams: [...(s.exams ?? []), x] })));
                          }}><IconX /></button>
                      </span>
                    </div>
                  );
                })}
              </div></MonthList>
            </section>
          )}

          {settings.views?.month?.notes !== false && <section className="panel fill" aria-labelledby="mn-h" data-anim>
            <div className="field grow">
              <label id="mn-h" htmlFor="m-notes" style={{ fontSize: 16 }}>{T.monthNotes}</label>
              {month ? <ProseArea id="m-notes" className="input" rows={3} value={month.notes} placeholder={T.monthNotesPh}
                onChange={(e) => update((m) => ({ ...m, notes: e.target.value }))} /> : <div className="skeleton" style={{ height: 80 }} />}
            </div>
          </section>}
        </div>

        <section className="panel flush span-7 month-cal" aria-labelledby="cal-h" data-anim>
          <header>
            <h2 id="cal-h">{T.monthCalendar}</h2>
            <button type="button" className="card-link" onClick={e => { exceptionTrigger.current = e.currentTarget; const r = e.currentTarget.getBoundingClientRect(); setSelection(undefined); setOffPop({ left: r.left, top: r.bottom, list: true }); }}>{T.dayOff.summary((settings.exceptions ?? []).filter(e => e.from <= `${id}-31` && e.to >= `${id}-01`).length)}</button>
            <button type="button" className="btn" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setAnchor(undefined); }}>{T.dayOff.select}</button>
            <div className="legend">
              <span><i className="lg-shut" />{T.legendShutdown}</span>
              {habits.length > 0 && <span><i className="lg-habit" />{T.legendHabits}</span>}
              <span><i className="lg-date" />{T.legendDate}</span>
            </div>
          </header>
          <div className="cal" aria-label={monthTitle(id)}>
            <div className="cal-row head" aria-hidden="true">
              <span className="wk" />
              {weekdayNames.map((n) => <span key={n}>{n}</span>)}
            </div>
            {weeks.map((w) => (
              <div className={`cal-row${w === weekOf(t) ? ' cur' : ''}`} key={w}>
                <a className="wk num" href={`/week/${w}`} onClick={onLinkClick} aria-label={T.weekN(weekNumber(w))}>{weekNumber(w)}</a>
                {weekDays(w).map((d) => {
                  const inMonth = d.slice(0, 7) === id;
                  const doc = docs?.get(`day:${d}`);
                  const deep = doc?.metrics.deep;
                  const done = doc ? habits.filter((h) => doc.metrics[h.id] === true).length : 0;
                  const remember = dates.filter((x) => x.date === d);
                  const dayOffs = (settings.exceptions ?? []).filter((e, i, all) => e.from <= d && d <= e.to &&
                    all.findIndex(x => x.from === e.from && x.to === e.to && x.label === e.label && JSON.stringify(x.applies) === JSON.stringify(e.applies)) === i);
                  return (
                    <a key={d} href={`/day/${d}`} onClick={e => { if (!selecting) { onLinkClick(e); return; } e.preventDefault(); exceptionTrigger.current = e.currentTarget; const r = e.currentTarget.getBoundingClientRect(); setOffPop({ left: r.left, top: r.bottom }); if (!anchor) { setAnchor(d); setSelection({ from: d, to: d }); } else { setSelection({ from: anchor < d ? anchor : d, to: anchor > d ? anchor : d }); setAnchor(undefined); } }}
                      className={`cal-day${inMonth ? '' : ' out'}${d === t ? ' is-today' : ''}${selecting && selection && selection.from <= d && d <= selection.to ? ' day-off-selected' : ''}`}>
                      <span className="cal-day-meta">
                        <span className="dn num" aria-hidden="true">{Number(d.slice(8))}</span>
                        <span className="sr-only">{longDate(d)}{remember.length > 0 && `, ${T.monthReminderCount(remember.length)}`}</span>
                        {remember.length > 0 && <span className="cal-reminder-dot" aria-hidden="true" />}
                        {typeof deep === 'number' && <span className="dv num">{deep} {settings.metrics.find((m) => m.id === 'deep')?.unit ?? ''}</span>}
                      </span>
                      {doc?.shutdown.done && <span className="shut" title={T.legendShutdown} />}
                      <span className="cal-day-chips">
                        <span className="cal-chips">
                          {dayOffs.map(e => <span className="rem day-off-mark" key={e.id} title={e.label || T.dayOff.title}>{e.label || T.dayOff.title}</span>)}
                        </span>
                        <span className="cal-chips">
                          {remember.slice(0, 2).map((r) => <span key={r.id} className="rem" title={r.text}>{r.text}</span>)}
                          {remember.length > 2 && <span className="rem" title={remember.slice(2).map((r) => r.text).join(", ")}>{T.monthDatesMore(remember.length - 2)}</span>}
                        </span>
                      </span>
                      {habits.length > 0 && doc && (
                        <span className="hb" aria-label={`${T.legendHabits}: ${done}/${habits.length}`}>
                          <i style={{ transform: `scaleX(${done / habits.length})` }} />
                        </span>
                      )}
                    </a>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="exception-anchor" style={{ position: 'fixed', left: offPop?.left ?? 0, top: offPop?.top ?? 0 }}><Pop triggerRef={exceptionTrigger} floating open={!!offPop} onClose={() => { setOffPop(undefined); }} title={offPop?.list || !selection ? T.dayOff.title : selection.from === selection.to ? shortDate(selection.from) : shortDate(selection.from) + ' - ' + shortDate(selection.to)} className="exception-pop"><ScheduleExceptions key={selection?.from + ':' + selection?.to + ':' + offPop?.list} settings={{ ...settings, exceptions: (settings.exceptions ?? []).filter(e => e.from <= `${id}-31` && e.to >= `${id}-01`) }} update={updateSettings} selection={offPop?.list ? undefined : selection} onClose={() => setOffPop(undefined)} /></Pop></div>
      <ExamPlanner open={!!examOpen} exam={examOpen?.exam ?? null} onClose={() => setExamOpen(null)} />
    </div>
  );
}
