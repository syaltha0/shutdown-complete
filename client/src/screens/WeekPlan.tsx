import { amount } from '../lib/numbers';
import { useEffect, useMemo, useState } from 'react';
import { Segmented } from '../components/Segmented';
import { useSettings } from '../App';
import { Checklist } from '../components/Checklist';
import { whereOf } from '../components/Links';
import { FromAbove } from '../components/PlanLists';
import { TaskMeta } from '../components/TaskMeta';
import { addWeeks, clock, duration, monthOf, nowMinutes, quarterOf, rangeLabel, shortDate, today, displayWeekDays as weekDays, weekNumber, weekdayShort } from '../lib/dates';
import { useCalendar } from '../lib/calendar';
import { dayCapacity, type DayCapacity } from '../lib/dayCapacity';
import { useT } from '../lib/i18n';
import { carriedInto, fieldOf, leftOpen, offersFrom, planItems, PLAN_LISTS, sameLink, takenFrom, type PlanList } from '../lib/links';
import { emptyDay, emptyMonth, emptyQuarter, emptyWeek, type DayDoc, type Item, type MonthDoc, type QuarterDoc, type WeekDoc } from '../lib/model';
import { navigate, onLinkClick } from '../lib/router';
import { updateKey, useDoc, useRange } from '../lib/useDoc';
import { DayChips } from '../components/TemplatesDialog';

/**
 * Weekly planning, step by step: look back at last week, look up at the month and the season (and the
 * calendar), write what this week must deliver, then put each item on the days it belongs to.
 */
export function WeekPlan({ id }: { id: string }) {
  const T = useT(), P = T.weekPlan;
  const key = `week:${id}`, days = weekDays(id), prevId = addWeeks(id, -1), prevDays = weekDays(prevId);
  const { value: week, update: updateExperiment } = useDoc<WeekDoc>(`week:${id}`, emptyWeek);
  const { value: prev, update: updatePrev } = useDoc<WeekDoc>(`week:${prevId}`, emptyWeek);
  const { docs: prevDocs } = useRange<DayDoc>(`day:${prevDays[0]}`, `day:${prevDays[6]}`);
  const { value: monthA } = useDoc<MonthDoc>(`month:${monthOf(days[0])}`, emptyMonth);
  const { value: monthB } = useDoc<MonthDoc>(`month:${monthOf(days[6])}`, emptyMonth);
  const { value: quarter } = useDoc<QuarterDoc>(`quarter:${quarterOf(days[3])}`, emptyQuarter);
  const cal = useCalendar(days[0], days[6]);
  const { settings } = useSettings();
  const { docs: dayDocs } = useRange<DayDoc>(`day:${days[0]}`, `day:${days[6]}`);
  const [editingExperiment, setEditingExperiment] = useState(false);
  const [step, setStep] = useState(0);
  const [carry, setCarry] = useState<Set<string> | null>(null);
  const [lists, setLists] = useState<Record<PlanList, Item[]> | null>(null);
  const [assign, setAssign] = useState<Record<string, number[]>>({});
  const [saving, setSaving] = useState(false);

  const unfinished = useMemo(() => leftOpen(`week:${prevId}`, prev), [prev, prevId]);
  useEffect(() => { if (prev && !carry) setCarry(new Set(unfinished.map(({ item }) => item.id))); }, [prev, carry, unfinished]);

  // the plan starts from what the week already holds, plus what is carried over (once each)
  const startPlan = () => {
    if (lists) return;
    const held = planItems(key, week), seen = new Set(held.map((i) => i.text.trim().toLowerCase()));
    const came = unfinished.filter(({ item }) => carry?.has(item.id) && !seen.has(item.text.trim().toLowerCase()))
      .map(({ list, item }) => ({ list, item: carriedInto(key, item) }))
      // a to-do of the month taken into this week already is there under its own words
      .filter(({ item }) => !item.same || !held.some((x) => x.same && sameLink(x.up, item.up)));
    const listed = (list: PlanList) => [...planItems(key, week, list), ...came.filter((x) => x.list === list).map((x) => x.item)];
    setLists({ goals: listed('goals'), priorities: listed('priorities'), todos: listed('todos') });
  };
  const plan = lists ?? { goals: planItems(key, week, 'goals'), priorities: planItems(key, week, 'priorities'), todos: planItems(key, week, 'todos') };
  const rows = PLAN_LISTS.flatMap((list) => plan[list].filter((i) => i.text.trim()).map((item) => ({ list, item })));

  async function save() {
    setSaving(true);
    await updateKey<WeekDoc>(key, emptyWeek, (w) => ({ ...w, ...Object.fromEntries(PLAN_LISTS.map((list) => [fieldOf(key, list), plan[list]])), plannedAt: new Date().toISOString() }));
    for (const { list, item } of rows) {
      for (const d of assign[item.id] ?? []) {
        await updateKey<DayDoc>(`day:${days[d]}`, emptyDay, (doc) => (doc.tasks.some((x) => sameLink(x.up, { key, id: item.id }) || x.text.trim().toLowerCase() === item.text.trim().toLowerCase())
          ? doc : { ...doc, tasks: [...doc.tasks, takenFrom(key, item, list)] }));
      }
    }
    navigate(`/week/${id}`);
  }

  // the room each day has, with the items put on it so far (a day that has passed has none)
  const t0 = today();
  const caps: (DayCapacity | null)[] = dayDocs && step === 3 ? days.map((d, i) => (d < t0 ? null : dayCapacity({
    date: d, doc: dayDocs.get(`day:${d}`), events: cal?.days[d], settings, from: d === t0 ? nowMinutes() : undefined,
    adding: rows.map((r) => r.item).filter((it) => (assign[it.id] ?? []).includes(i)),
  }))) : [];
  const capSum = (f: (c: DayCapacity) => number) => caps.reduce((n, c) => n + (c ? f(c) : 0), 0);

  // last week in numbers
  const prevItems = planItems(`week:${prevId}`, prev).filter((i) => i.text.trim() && !i.cancelled);
  const prevDone = prevItems.filter((i) => i.done).length, prevAll = prevItems.length;
  const shutdowns = prevDays.filter((d) => prevDocs?.get(`day:${d}`)?.shutdown.done).length;
  const deepHours = prevDays.reduce((s, d) => { const v = prevDocs?.get(`day:${d}`)?.metrics.deep; return s + (typeof v === 'number' ? v : 0); }, 0);
  const datesThisWeek = [...(monthA?.dates ?? []), ...(monthB && monthOf(days[6]) !== monthOf(days[0]) ? monthB.dates : [])]
    .filter((d) => d.date >= days[0] && d.date <= days[6]).sort((a, z) => a.date.localeCompare(z.date));
  // a week can lie in two months: both have a say in it
  const months = [...new Set([monthOf(days[0]), monthOf(days[6])])].map((m, i) => ({ key: `month:${m}`, doc: i ? monthB : monthA }));
  const written = (key: string, doc: object | null) => planItems(key, doc).filter((x) => x.text.trim() && !x.cancelled).map((item) => ({ key, item }));
  const ofMonth = months.flatMap((m) => written(m.key, m.doc)), ofQuarter = written(`quarter:${quarterOf(days[3])}`, quarter);

  const steps = [P.lookBack, P.lookUp, P.write, P.spread];
  const last = step === steps.length - 1;
  const next = () => { if (step === 1) startPlan(); setStep(step + 1); };

  return (
    <div className="week-plan-screen">
      <div className="title-row">
        <div>
          <h1>{P.title(weekNumber(id))}</h1>
          <p className="sub num">{rangeLabel(days[0], days[6])} · <a className="card-link" style={{ fontWeight: 400 }} href={`/week/${id}`} onClick={onLinkClick}>{P.backToWeek}</a></p>
        </div>
      </div>

      <section className="panel plan-week" aria-labelledby="pw-h">
        <div className="welcome-progress plan-progress" aria-label={T.welcome.stepN(step + 1, steps.length)}>
          {steps.map((_, k) => <i key={k} className={k <= step ? 'on' : ''} />)}
          <span className="muted num">{T.welcome.stepN(step + 1, steps.length)}</span>
        </div>

        <div className="welcome-step" key={step}>
          <h2 id="pw-h" className="pw-title">{steps[step]}</h2>

          {step === 0 && (
            <>
              <p className="welcome-body">{P.lookBackBody}</p>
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
              <div className="pw-stats num">
                <div><b>{prevAll ? `${prevDone}/${prevAll}` : '—'}</b><span>{P.statPlan}</span></div>
                <div><b>{prevDocs ? shutdowns : '—'}</b><span>{P.statShutdowns}</span></div>
                <div><b>{prevDocs ? amount(Math.round(deepHours * 10) / 10, T.defaults.metrics.deep.unit) : '—'}</b><span>{P.statDeep}</span></div>
              </div>
              {unfinished.length === 0 ? <p className="muted">{prevAll ? P.allDone : P.nothingLastWeek}</p> : (
                <div className="pw-carry">
                  <span className="label">{P.carryLabel}</span>
                  {unfinished.map(({ list, item: i }) => (
                    <label key={i.id} className="check-line">
                      <input type="checkbox" className="check" checked={!!carry?.has(i.id)}
                        onChange={(e) => setCarry((c) => { const n = new Set(c); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} />
                      <span>{i.text}{list !== 'goals' && <>{' '}<small className="muted">{T.planLists[list]}</small></>}</span>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <p className="welcome-body">{P.lookUpBody}</p>
              <div className="pw-two">
                <div>
                  <span className="label">{P.monthGoals}</span>
                  {ofMonth.length ? <ul className="pw-goals">{ofMonth.map(({ key: k, item: g }) => <li key={`${k}/${g.id}`} className={g.done ? 'done' : ''}>{g.text}{months.length > 1 && <>{' '}<small className="muted">{whereOf(k, T)}</small></>}</li>)}</ul>
                    : <p className="muted">{P.noGoals}</p>}
                </div>
                <div>
                  <span className="label">{P.seasonGoals}</span>
                  {ofQuarter.length ? <ul className="pw-goals">{ofQuarter.map(({ item: g }) => <li key={g.id} className={g.done ? 'done' : ''}>{g.text}</li>)}</ul>
                    : <p className="muted">{P.noGoals}</p>}
                </div>
              </div>
              {datesThisWeek.length > 0 && (
                <div>
                  <span className="label">{P.datesThisWeek}</span>
                  <ul className="pw-goals">{datesThisWeek.map((d) => <li key={d.id}><span className="num">{shortDate(d.date)}</span> · {d.text}</li>)}</ul>
                </div>
              )}
              <div>
                <span className="label">{P.calendarWeek}</span>
                {cal ? (
                  <div className="pw-cal num">
                    {days.map((d) => {
                      const ev = (cal.days[d] ?? []).filter((e) => !e.allDay);
                      const mins = ev.reduce((s, e) => s + e.end - e.start, 0);
                      return (
                        <div key={d}>
                          <b>{weekdayShort(d)}</b>
                          <span title={ev.map((e) => `${clock(e.start)} ${e.title}`).join(' · ')}>{ev.length ? P.meetings(ev.length) : '—'}</span>
                          <small>{ev.length ? duration(mins) : ''}</small>
                        </div>
                      );
                    })}
                  </div>
                ) : <p className="muted">{P.noCalendar} <a className="card-link" href="/settings" onClick={onLinkClick}>{T.nav.settings}</a></p>}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="welcome-body">{P.writeBody}</p>
              {PLAN_LISTS.map((list) => (
                <div key={list}>
                  <span className="label">{list === 'goals' ? T.mustDeliver : T.planLists[list]}</span>
                  <Checklist label={list === 'goals' ? T.weeklyPlan : T.planLists[list]} items={plan[list]} onChange={(next) => setLists({ ...plan, [list]: next })}
                    placeholder={list === 'goals' ? T.addToWeek : list === 'priorities' ? T.planLists.addPriority : T.planLists.addTodo} />
                  <FromAbove offers={offersFrom(months, list, PLAN_LISTS.flatMap((l) => plan[l]))} onTake={(o) => setLists({ ...plan, [list]: [...plan[list], takenFrom(o.key, o.item, list)] })} />
                </div>
              ))}
            </>
          )}

          {step === 3 && (
            <>
              <p className="welcome-body">{P.spreadBody}</p>
              {rows.length > 0 && caps.length > 0 && (
                <div className="pw-cap" role="group" aria-label={P.capacityTitle} data-testid="week-capacity">
                  <p className="muted">{T.workBudget(String(settings.startHour).padStart(2, '0') + ':00', String(settings.endHour).padStart(2, '0') + ':00')}</p>
                  <p className="pw-cap-week num" data-cap="week">
                    {P.capacityWeek(duration(Math.max(0, capSum((c) => c.left))), duration(capSum((c) => c.fixed)),
                      duration(capSum((c) => c.planned)))}
                    {capSum((c) => c.unestimated) > 0 && <span data-cap="week-unestimated"> · {P.capacityNoEstimate(capSum((c) => c.unestimated))}</span>}
                  </p>
                  <div className="pw-cap-days">
                    {days.map((d, i) => {
                      const c = caps[i];
                      if (!c) return <div key={d} className="pw-cap-day past" data-date={d}><b>{weekdayShort(d)}</b><span className="muted">{P.capacityPast}</span></div>;
                      const span = Math.max(c.available, c.fixed + c.planned + c.estimated, 1);
                      const pct = (m: number) => `${(m / span) * 100}%`;
                      const over = c.left < 0;
                      return (
                        <div key={d} className={`pw-cap-day${over ? ' over' : ''}`} data-date={d}>
                          <b>{weekdayShort(d)}</b>
                          <div className="pw-bar" role="img" aria-label={P.capacityBar(duration(c.fixed), duration(c.planned), duration(c.estimated), duration(Math.max(0, c.left)))}>
                            <i className="fixed" style={{ width: pct(c.fixed) }} />
                            <i className="deep" style={{ width: pct(c.planned) }} />
                            <i className="tasks" style={{ width: pct(c.estimated) }} />
                          </div>
                          <span className="pw-cap-left num" data-cap="left" data-minutes={c.left} title={over ? P.capacityOverTip : undefined}>
                            {over ? P.capacityOver(duration(-c.left)) : P.capacityFree(duration(c.left))}
                          </span>
                          {c.unestimated > 0 && <small data-cap="unestimated">{P.capacityNoEstimate(c.unestimated)}</small>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {rows.length === 0 ? <p className="muted">{P.emptyPlan}</p> : (
                <div className="pw-spread">
                  {rows.map(({ list, item: it }) => (
                    <div key={it.id} className="pw-spread-row">
                      <span className={it.done ? 'done' : ''}>{it.text}</span>
                      <TaskMeta item={it} onChange={(p) => setLists({ ...plan, [list]: plan[list].map((x) => (x.id === it.id ? { ...x, ...p } : x)) })} />
                      <DayChips days={assign[it.id] ?? []} label={P.daysFor(it.text)} onChange={(d) => setAssign((a) => ({ ...a, [it.id]: d }))} />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="welcome-foot">
          {step > 0 ? <button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>{T.welcome.back}</button> : <span />}
          <button type="button" className="btn primary big" disabled={saving || !week} onClick={() => (last ? save() : next())}>{last ? P.save : T.welcome.next}</button>
        </footer>
      </section>
    </div>
  );
}
