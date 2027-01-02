import { useMemo, useState } from 'react';
import { useAccount, useSettings } from '../App';
import { Checklist } from '../components/Checklist';
import { Above, CarryList, PlanFlow, SoFar, SpreadBoard, Stats, type Place } from '../components/PlanFlow';
import { FromAbove } from '../components/PlanLists';
import { Segmented } from '../components/Segmented';
import { useCalendar } from '../lib/calendar';
import { addWeeks, clock, duration, monthOf, nowMinutes, quarterOf, rangeLabel, shortDate, today, displayWeekDays as weekDays, weekNumber, weekdayLong, weekdayShort } from '../lib/dates';
import { dayCapacity, type DayCapacity } from '../lib/dayCapacity';
import { useT } from '../lib/i18n';
import { carriedInto, fieldOf, offersFrom, planItems, PLAN_LISTS, sameLink, takenFrom, type PlanList } from '../lib/links';
import { emptyDay, emptyMonth, emptyQuarter, emptyWeek, type DayDoc, type Item, type MonthDoc, type QuarterDoc, type WeekDoc } from '../lib/model';
import { amount } from '../lib/numbers';
import { begin, carry, heldAt, joined, leftFor, sameWords, take, usePlanDraft } from '../lib/planDraft';
import { navigate, onLinkClick } from '../lib/router';
import { updateKey, useDoc, useRange } from '../lib/useDoc';

/**
 * Weekly planning, step by step: look back at last week, look up at the month and the season (and the
 * calendar), write what this week must deliver, then put each item on the days it belongs to.
 */
export function WeekPlan({ id }: { id: string }) {
  const T = useT(), P = T.weekPlan, F = T.planFlow;
  const { user } = useAccount();
  const key = `week:${id}`, days = weekDays(id), prevId = addWeeks(id, -1), prevKey = `week:${prevId}`, prevDays = weekDays(prevId);
  const { value: week, update: updateExperiment } = useDoc<WeekDoc>(key, emptyWeek);
  const { value: prev, update: updatePrev } = useDoc<WeekDoc>(prevKey, emptyWeek);
  const { docs: prevDocs } = useRange<DayDoc>(`day:${prevDays[0]}`, `day:${prevDays[6]}`);
  const { value: monthA } = useDoc<MonthDoc>(`month:${monthOf(days[0])}`, emptyMonth);
  const { value: monthB } = useDoc<MonthDoc>(`month:${monthOf(days[6])}`, emptyMonth);
  const { value: quarter } = useDoc<QuarterDoc>(`quarter:${quarterOf(days[3])}`, emptyQuarter);
  const cal = useCalendar(days[0], days[6]);
  const { settings } = useSettings();
  const { docs: dayDocs } = useRange<DayDoc>(`day:${days[0]}`, `day:${days[6]}`);
  const [editingExperiment, setEditingExperiment] = useState(false);
  const [saving, setSaving] = useState(false);

  const unfinished = useMemo(() => leftFor(key, week, prevKey, prev), [key, week, prevKey, prev]);
  // the plan starts from what the week already holds, plus what last week left open. One planned before was asked about
  // that already: it is offered again, not brought again
  const plan = usePlanDraft(user.id, key, week && prev ? () => begin(key, week, week.plannedAt ? [] : unfinished) : null);
  const { draft, change } = plan, step = draft?.step ?? 0;
  const lists = draft?.lists ?? { goals: [], priorities: [], todos: [] };
  const setList = (list: PlanList, items: Item[]) => change((d) => ({ ...d, lists: { ...d.lists, [list]: items } }));
  const rows = PLAN_LISTS.flatMap((list) => lists[list].filter((i) => i.text.trim()).map((item) => ({ list, item, tag: list === 'goals' ? undefined : T.planLists[list] })));
  const assign = draft?.assign ?? {};

  async function save() {
    if (!draft) return;
    setSaving(true);
    await updateKey<WeekDoc>(key, emptyWeek, (w) => ({ ...w, ...Object.fromEntries(PLAN_LISTS.map((list) => [fieldOf(key, list), joined(draft.base[list], lists[list], planItems(key, w, list))])), plannedAt: new Date().toISOString() }));
    for (const { list, item } of rows) {
      for (const d of assign[item.id] ?? []) {
        await updateKey<DayDoc>(`day:${d}`, emptyDay, (doc) => (doc.tasks.some((x) => sameLink(x.up, { key, id: item.id }) || sameWords(x.text, item.text))
          ? doc : { ...doc, tasks: [...doc.tasks, takenFrom(key, item, list)] }));
      }
    }
    plan.forget();
    navigate(`/week/${id}`);
  }

  // the room each day has, with the items put on it so far (a day that has passed has none)
  const t0 = today();
  const roomOf = (d: string, adding: Item[]) => dayCapacity({ date: d, doc: dayDocs?.get(`day:${d}`), events: cal?.days[d], settings, from: d === t0 ? nowMinutes() : undefined, adding });
  const caps: (DayCapacity | null)[] = dayDocs && step === 3 ? days.map((d) => (d < t0 ? null : roomOf(d, rows.map((r) => r.item).filter((it) => assign[it.id]?.includes(d))))) : [];
  const capSum = (f: (c: DayCapacity) => number) => caps.reduce((n, c) => n + (c ? f(c) : 0), 0);
  const open = rows.filter(({ item }) => !item.done && !item.cancelled);
  const held = new Map(dayDocs && step === 3 ? days.map((d) => [d, heldAt(key, rows.map((r) => r.item), `day:${d}`, dayDocs.get(`day:${d}`)).filter((x) => rows.some((r) => r.item.id === x.id))]) : []);
  const loose = open.filter(({ item }) => !assign[item.id]?.length && ![...held.values()].some((h) => h.some((x) => x.id === item.id)));
  /** Gives each item without a day the day with the most room left, the longest first. Only a proposal: nothing is saved yet. */
  function spreadOut() {
    const usual = settings.defaultBlockMinutes ?? 60, left = new Map(days.flatMap((d, i) => (caps[i] ? [[d, caps[i]!.left - caps[i]!.unestimated * usual] as const] : [])));
    if (!left.size) return;
    const given: Record<string, string[]> = {};
    for (const { item } of [...loose].sort((a, b) => (b.item.estimate ?? usual) - (a.item.estimate ?? usual))) {
      const [best] = [...left].reduce((a, b) => (b[1] > a[1] ? b : a));
      given[item.id] = [best];
      left.set(best, left.get(best)! - (item.estimate ?? usual));
    }
    change((d) => ({ ...d, assign: { ...d.assign, ...given } }));
  }
  const places: Place[] = caps.length ? days.map((d, i) => {
    const c = caps[i], name = weekdayShort(d), full = `${weekdayLong(d)} ${shortDate(d)}`;
    if (!c) return { id: d, name, full, past: true, holds: held.get(d), info: <span className="muted">{P.capacityPast}</span> };
    const span = Math.max(c.available, c.fixed + c.planned + c.estimated, 1), over = c.left < 0;
    const pct = (m: number) => `${(m / span) * 100}%`;
    return { id: d, name, full, over, holds: held.get(d), info: <>
      <div className="pw-bar" role="img" aria-label={P.capacityBar(duration(c.fixed), duration(c.planned), duration(c.estimated), duration(Math.max(0, c.left)))}>
        <i className="fixed" style={{ width: pct(c.fixed) }} />
        <i className="deep" style={{ width: pct(c.planned) }} />
        <i className="tasks" style={{ width: pct(c.estimated) }} />
      </div>
      <span className="pw-cap-left num" data-cap="left" data-minutes={c.left} title={over ? P.capacityOverTip : undefined}>
        {over ? P.capacityOver(duration(-c.left)) : P.capacityFree(duration(c.left))}
      </span>
      {c.unestimated > 0 && <small data-cap="unestimated">{P.capacityNoEstimate(c.unestimated)}</small>}
    </> };
  }) : [];

  // last week in numbers
  const prevItems = planItems(`week:${prevId}`, prev).filter((i) => i.text.trim() && !i.cancelled);
  const prevDone = prevItems.filter((i) => i.done).length, prevAll = prevItems.length;
  const shutdowns = prevDays.filter((d) => prevDocs?.get(`day:${d}`)?.shutdown.done).length;
  const deepHours = prevDays.reduce((s, d) => { const v = prevDocs?.get(`day:${d}`)?.metrics.deep; return s + (typeof v === 'number' ? v : 0); }, 0);
  const datesThisWeek = [...(monthA?.dates ?? []), ...(monthB && monthOf(days[6]) !== monthOf(days[0]) ? monthB.dates : [])]
    .filter((d) => d.date >= days[0] && d.date <= days[6]).sort((a, z) => a.date.localeCompare(z.date));
  // a week can lie in two months: both have a say in it
  const months = [...new Set([monthOf(days[0]), monthOf(days[6])])].map((m, i) => ({ key: `month:${m}`, doc: i ? monthB : monthA }));
  const written = (k: string, doc: object | null) => ({ key: k, doc, items: PLAN_LISTS.flatMap((list) => planItems(k, doc, list).filter((x) => x.text.trim() && !x.cancelled).map((item) => ({ list, item }))) });

  return (
    <PlanFlow title={P.title(weekNumber(id))} sub={rangeLabel(days[0], days[6])} back={{ href: `/week/${id}`, label: P.backToWeek }}
      steps={[P.lookBack, P.lookUp, P.write, P.spread]} step={step} onStep={plan.go} ready={!!draft} saving={saving} onSave={() => void save()}
      resumed={plan.resumed} onRestart={plan.restart}
      beside={step < 2 && <SoFar lists={lists} names={{ goals: T.mustDeliver, priorities: T.planLists.priorities, todos: T.planLists.todos }} />}>
      {step === 0 && draft && (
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
          <Stats rows={[
            [prevAll ? `${prevDone}/${prevAll}` : '—', P.statPlan],
            [prevDocs ? shutdowns : '—', P.statShutdowns],
            [prevDocs ? amount(Math.round(deepHours * 10) / 10, T.defaults.metrics.deep.unit) : '—', P.statDeep],
          ]} />
          {unfinished.length === 0 ? <p className="muted">{!prevAll ? P.nothingLastWeek : prevDone === prevAll ? P.allDone : F.allHere}</p> : (
            <CarryList label={P.carryLabel} left={unfinished} draft={draft} tag={({ list }) => (list === 'goals' ? null : T.planLists[list])}
              onCarry={(items, on) => change((d) => items.reduce((a, x) => carry(a, x, on, (i) => carriedInto(key, i)), d))} />
          )}
        </>
      )}

      {step === 1 && draft && (
        <>
          <p className="welcome-body">{P.lookUpBody} {F.takeHint}</p>
          <div className="pw-two">
            <div>
              <span className="label">{P.monthGoals}</span>
              <Above docs={months.map((m) => written(m.key, m.doc))} lists={lists} base={draft.base} where={months.length > 1} empty={P.noGoals} onTake={(o) => change((d) => take(d, o))} />
            </div>
            <div>
              <span className="label">{P.seasonGoals}</span>
              <Above docs={[written(`quarter:${quarterOf(days[3])}`, quarter)]} lists={lists} base={draft.base} empty={P.noGoals} />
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

      {step === 2 && draft && (
        <>
          <p className="welcome-body">{P.writeBody}</p>
          {PLAN_LISTS.map((list) => (
            <div key={list}>
              <span className="label">{list === 'goals' ? T.mustDeliver : T.planLists[list]}</span>
              <Checklist label={list === 'goals' ? T.weeklyPlan : T.planLists[list]} items={lists[list]} onChange={(next) => setList(list, next)}
                placeholder={list === 'goals' ? T.addToWeek : list === 'priorities' ? T.planLists.addPriority : T.planLists.addTodo} />
              <FromAbove offers={offersFrom(months, list, PLAN_LISTS.flatMap((l) => lists[l]))} onTake={(o) => change((d) => take(d, o))} />
            </div>
          ))}
        </>
      )}

      {step === 3 && draft && (
        <>
          <p className="welcome-body">{P.spreadBody} <span className="pw-drag-hint">{F.dragHint}</span></p>
          {rows.length === 0 ? <p className="muted">{P.emptyPlan}</p> : (
            <SpreadBoard places={places} rows={rows} assign={assign} columns={7} boardLabel={P.capacityTitle} testId="week-capacity" labelFor={P.daysFor}
              onAssign={(item, to) => change((d) => ({ ...d, assign: { ...d.assign, [item]: to } }))}
              onItem={({ list, item }, p) => setList(list, lists[list].map((x) => (x.id === item.id ? { ...x, ...p } : x)))}
              board={<>
                <p className="muted">{T.workBudget(String(settings.startHour).padStart(2, '0') + ':00', String(settings.endHour).padStart(2, '0') + ':00')}</p>
                <p className="pw-cap-week num" data-cap="week">
                  {P.capacityWeek(duration(Math.max(0, capSum((c) => c.left))), duration(capSum((c) => c.fixed)), duration(capSum((c) => c.planned)))}
                  {capSum((c) => c.unestimated) > 0 && <span data-cap="week-unestimated"> · {P.capacityNoEstimate(capSum((c) => c.unestimated))}</span>}
                </p>
              </>}>
              {caps.some(Boolean) && <div className="pw-auto">
                <span className="muted">{loose.length ? F.loose(loose.length) : F.allPlaced}</span>
                {loose.length > 0 && <button type="button" className="btn" onClick={spreadOut}>{F.spreadOut}</button>}
              </div>}
            </SpreadBoard>
          )}
        </>
      )}
    </PlanFlow>
  );
}
