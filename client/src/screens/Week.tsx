import { SkLines, SkRows, SkText } from '../components/Skeleton';
import { ProseArea } from '../components/ProseArea';
import { CalendarView } from '../components/CalendarView';
import { WeekCalendar } from '../components/WeekCalendar';
import { useMemo, useState } from 'react';
import { Segmented } from '../components/Segmented';
import { useSettings } from '../App';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconPrint, IconLeft, IconRight } from '../components/Icons';
import {
  addWeeks, clock, duration, monthName, monthOf, quarterOf, rangeLabel, shortDate, today, displayWeekDays as weekDays, weekNumber, displayWeekOf as weekOf, weekdayShort,
} from '../lib/dates';
import { dayFocus } from '../lib/focus';
import { effectivePlan, emptyWeek, featureOn, minutesOfKind, type DayDoc, type QuarterDoc, type WeekDoc } from '../lib/model';
import { useT } from '../lib/i18n';
import { plannedDays } from '../lib/repeat';
import { onLinkClick } from '../lib/router';
import { useSwipeNav } from '../lib/swipe';
import { useDoc, useRange } from '../lib/useDoc';
import { PlanLists } from '../components/PlanLists';
import { CapacityNote } from '../components/CapacityNote';
import { fieldOf, planItems } from '../lib/links';

export function Week({ id }: { id: string }) {
  const T = useT();
  const { settings } = useSettings();
  const longTerm = featureOn(settings, 'longTerm');
  const { value: week, update, status, error, retry } = useDoc<WeekDoc>(`week:${id}`, emptyWeek);
  const updateExperiment = update;
  const [editingExperiment, setEditingExperiment] = useState(false);
  const { value: prev, update: updatePrev } = useDoc<WeekDoc>(`week:${addWeeks(id, -1)}`, emptyWeek);
  const days = weekDays(id);
  const { docs: savedDays, error: daysError, retry: retryDays } = useRange<DayDoc>(`day:${days[0]}`, `day:${days[6]}`);
  const dayDocs = useMemo(() => savedDays && plannedDays(savedDays, weekDays(id), settings.schedule, settings.exceptions),
    [savedDays, id, settings.schedule, settings.exceptions]);
  const q = quarterOf(days[3]);
  const { value: quarter } = useDoc<QuarterDoc>(`quarter:${q}`, () => ({ goals: [], notes: '' }));
  const wkey = `week:${id}`;
  const t = today();
  const thisWeek = weekOf(t);

  const items = planItems(wkey, week);
  const done = items.filter((i) => i.done).length;
  const shutdowns = days.filter((d) => dayDocs?.get(`day:${d}`)?.shutdown.done).length;

  const swipe = useSwipeNav(`/week/${addWeeks(id, -1)}`, `/week/${addWeeks(id, 1)}`);
  return (
    <div className="swipe-area week-screen" ref={swipe}>
      <div className="title-row">
        <div>
          <h1>{T.weeklyPlanTitle(weekNumber(id))}</h1>
          <p className="sub num">
            {rangeLabel(days[0], days[6])}
            {' · '}{longTerm ? <a className="card-link" style={{ fontWeight: 400 }} href={`/month/${monthOf(days[3])}`} onClick={onLinkClick}>{monthName(monthOf(days[3]))}</a> : monthName(monthOf(days[3]))}
            {week && items.length > 0 && <> · <strong>{T.of(done, items.length)}</strong>{T.plannedItemsDone}</>}
            {dayDocs && id <= thisWeek && T.shutdownOnDays(shutdowns, 7)}
          </p>
        </div>
        <div className="title-actions"><CalendarView view="week" date={days[0]} />
          <SaveStamp status={status} />
          {id <= thisWeek && <a className="btn" href={`/review/${id}`} onClick={onLinkClick}>{T.review.open}</a>}
          {id >= thisWeek && (
            <a className={`btn${week && !week.plannedAt ? ' primary' : ''}`} href={`/plan/${id}`} onClick={onLinkClick}>
              {week?.plannedAt ? T.weekPlan.replan : T.weekPlan.start}
            </a>
          )}
          <button type="button" className="btn icon hide-phone" onClick={() => window.print()} aria-label={T.printPage} title={T.printPage}><IconPrint /></button>
          <div className="stepper">
            <a className="btn icon" href={`/week/${addWeeks(id, -1)}`} onClick={onLinkClick} aria-label={T.prevWeek}><IconLeft /></a>
            <a className="btn" href={`/week/${thisWeek}`} onClick={onLinkClick}>{T.thisWeek}</a>
            <a className="btn icon" href={`/week/${addWeeks(id, 1)}`} onClick={onLinkClick} aria-label={T.nextWeek}><IconRight /></a>
          </div>
        </div>
      </div>
      {prev?.experiment?.trim() && <div className="week-experiment" data-testid="previous-experiment">
                <span className="muted">{T.experiment.previous}: {prev.experiment}</span>
                <Segmented role="group" aria-label={T.experiment.previous}>
                  {(['worked', 'change', 'drop'] as const).map((result) => <button type="button" key={result}
                    aria-pressed={prev.experimentResult === result} onClick={() => {
                      updatePrev((w) => ({ ...w, experimentResult: result }));
                      if (result === 'change') {
                        updateExperiment((w) => ({ ...w, experiment: prev.experiment }));
                        setEditingExperiment(true);
                      } else setEditingExperiment(false);
                    }}>{T.experiment[result]}</button>)}
                </Segmented>
              </div>}
              {editingExperiment && <div className="field">
                <label htmlFor="current-experiment">{T.experiment.current}</label>
                <input autoFocus id="current-experiment" className="input" value={week?.experiment ?? ''}
                  onChange={(e) => updateExperiment((w) => ({ ...w, experiment: e.target.value }))} />
              </div>}
      <DocNotice status={status} error={error} retry={retry} />
      {id >= thisWeek && dayDocs && <CapacityNote scope="week" id={id} from={days[0]} thisOne={id === thisWeek}
        planned={days.reduce((n, d) => { const doc = dayDocs.get(`day:${d}`); return n + (doc ? minutesOfKind(doc, 'deep') : 0); }, 0)} />}

      <WeekCalendar days={days} loading={!dayDocs && !daysError} dayDocs={dayDocs} todayDate={t} settings={settings} />

      <div className="grid week-layout">
        <PlanLists planKey={wkey} doc={week} below={dayDocs}
          setItems={(list, items) => update((w) => ({ ...w, [fieldOf(wkey, list)]: items }))}
          goals={{ title: T.mustDeliver, label: T.weeklyPlan, placeholder: T.addToWeek }} />

        <section className="panel flush span-7 week-days-panel" aria-labelledby="days-h">
            <header><h2 id="days-h">{T.theDays}</h2><a className="card-link" style={{ fontWeight: 400 }} href="/metrics" onClick={onLinkClick}>{T.nav.metrics}</a></header>
            <div className="daylist">
              <div className="dayrow head" aria-hidden="true">
                <span>{T.dayCol}</span><span className="first">{T.firstBlock}</span><span className="n">{T.focusMetric}</span><span className="n">{T.tasks}</span><span className="n">{T.shutdownCol}</span>
              </div>
              {daysError && <div className="notice error" style={{ margin: '0 20px 16px' }}>{T.couldntLoadDays} <button className="btn ghost" onClick={retryDays}>{T.retry}</button></div>}
              {days.map((d) => {
                const doc = dayDocs?.get(`day:${d}`);
                const firstBlock = doc ? effectivePlan(doc)[0] : undefined;
                const deep = dayFocus(doc, settings).minutes;
                const at = doc?.shutdown.at ? new Date(doc.shutdown.at) : null;
                return (
                  <a key={d} href={`/day/${d}`} onClick={onLinkClick} className={`dayrow${d === t ? ' is-today' : ''}`}>
                    <span className="d"><b>{weekdayShort(d)}</b><small>{shortDate(d)}</small></span>
                    <span className="first">{firstBlock ? <><b>{clock(firstBlock.start)}</b> {firstBlock.label || T.untitled}</> : dayDocs || daysError ? <span className="dash">—</span> : <SkText w="60%" i={days.indexOf(d)} />}</span>
                    <span className="n">
                      {!dayDocs ? daysError ? <span className="dash">—</span> : <SkText w={40} i={days.indexOf(d)} />
                        : duration(deep)}
                    </span>
                    <span className="n">{doc?.tasks.length ? `${doc.tasks.filter((x) => x.done).length}/${doc.tasks.length}` : dayDocs || daysError ? <span className="dash">—</span> : <SkText w={24} i={days.indexOf(d)} />}</span>
                    <span className="n">{doc?.shutdown.done ? (at ? clock(at.getHours() * 60 + at.getMinutes()) : T.doneShort) : dayDocs || daysError ? <span className="dash">—</span> : <SkText w={32} i={days.indexOf(d)} />}</span>
                  </a>
                );
              })}
            </div>
          </section>

        <div className="stack span-5 week-summary">
          {settings.views?.week?.notes !== false && <section className="panel flush notes-card" aria-labelledby="wn-h">
            <header><h2 id="wn-h"><label htmlFor="wk-notes">{T.weekNotes}</label></h2></header>
            {week ? <ProseArea id="wk-notes" className="input" rows={4} value={week.notes} placeholder={T.weekNotesPh}
              onChange={(e) => update((w) => ({ ...w, notes: e.target.value }))} /> : <SkLines n={3} />}
          </section>}

          {settings.views?.week?.seasonGoals !== false && <section className="panel" aria-labelledby="qg-h">
            <header>
              <h2 id="qg-h">{T.seasonGoals}</h2>
              {longTerm && <a className="card-link" href={`/quarter/${q}`} onClick={onLinkClick}>{T.quarterShort(q)}</a>}
            </header>
            {quarter && quarter.goals.length > 0 ? (
              <ul className="checklist" aria-label={T.quarterGoals}>
                {quarter.goals.map((g) => (
                  <li key={g.id} className={`check-row${g.done ? ' done' : ''}`} style={{ minHeight: 40 }}>
                    <input type="checkbox" className="check" checked={g.done} disabled aria-label={g.text} />
                    <span className="text" style={{ height: 'auto' }}>{g.text}</span>
                  </li>
                ))}
              </ul>
            ) : quarter ? <div className="empty">{T.noGoalsFor(T.quarterShort(q))}</div> : <SkRows n={3} check />}
          </section>}
        </div>
      </div>
    </div>
  );
}
