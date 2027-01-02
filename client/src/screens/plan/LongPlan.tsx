import { useMemo, useState } from 'react';
import { useAccount, useSettings } from '../../App';
import { Checklist } from '../../components/Checklist';
import { PartOf } from '../../components/Links';
import { Above, CarryList, PlanFlow, SoFar, SpreadBoard, Stats, type Place } from '../../components/PlanFlow';
import { FromAbove } from '../../components/PlanLists';
import { useCalendar } from '../../lib/calendar';
import {
  addMonths, addQuarters, displayMonthWeeks as monthWeeks, displayWeekDays as weekDays, displayWeekOf as weekOf, duration, monthName, monthOf, monthRange, monthTitle,
  quarterMonths, quarterOf, quarterRange, rangeLabel, shortDate, today, weekNumber,
} from '../../lib/dates';
import { dayFocus } from '../../lib/focus';
import { useT } from '../../lib/i18n';
import { belowRange, carriedInto, offersFrom, planItems, PLAN_LISTS, sameLink, takenFrom, fieldOf, type Choice, type PlanList } from '../../lib/links';
import { emptyMonth, emptyQuarter, emptyWeek, YEAR_INTENTION, type DayDoc, type Item, type MonthDoc, type QuarterDoc, type WeekDoc, type YearDoc } from '../../lib/model';
import { begin, carry, heldAt, isCarried, joined, leftFor, sameWords, take, usePlanDraft } from '../../lib/planDraft';
import { navigate } from '../../lib/router';
import { updateKey, useDoc, useRange } from '../../lib/useDoc';
import { intoNext, SEASONS } from '../yearPlanning';

type LongDoc = MonthDoc | QuarterDoc;

/** Planning a month or a quarter: the one before it, the plan above, what it is for, and which weeks or months carry it. */
export function LongPlan({ scale, id }: { scale: 'month' | 'quarter'; id: string }) {
  const T = useT(), F = T.planFlow, W = F[scale];
  const { user } = useAccount(), { settings } = useSettings();
  const month = scale === 'month';
  const key = `${scale}:${id}`, prevId = month ? addMonths(id, -1) : addQuarters(id, -1), prevKey = `${scale}:${prevId}`;
  const empty: () => LongDoc = month ? emptyMonth : emptyQuarter;
  const [from, to] = month ? monthRange(id) : quarterRange(id), [pFrom, pTo] = month ? monthRange(prevId) : quarterRange(prevId);
  const aboveKey = month ? `quarter:${quarterOf(`${id}-01`)}` : `year:${id.slice(0, 4)}`;

  const { value: doc } = useDoc<LongDoc>(key, empty);
  const { value: prev } = useDoc<LongDoc>(prevKey, empty);
  const { value: above } = useDoc<QuarterDoc | YearDoc>(aboveKey, () => (month ? emptyQuarter() : { good: '', change: '' }));
  const { docs: prevDays } = useRange<DayDoc>(`day:${pFrom}`, `day:${pTo}`);
  const [bFrom, bTo] = belowRange(key)!;
  const { docs: below } = useRange<WeekDoc | MonthDoc>(bFrom, bTo);
  const parts = month ? monthWeeks(id) : quarterMonths(id);
  const cal = useCalendar(from, to, month);
  const [saving, setSaving] = useState(false);

  const settled = (x: Item) => !!prev?.carried?.[x.id] || (!month && !!(prev as QuarterDoc | null)?.checkin?.choices?.[x.id]);
  const unfinished = useMemo(() => leftFor(key, doc, prevKey, prev).filter(({ item }) => !settled(item)), [key, doc, prevKey, prev]); // eslint-disable-line react-hooks/exhaustive-deps
  const bring = (item: Item) => (month ? carriedInto(key, item) : intoNext(id, item));
  const plan = usePlanDraft(user.id, key, doc && prev ? () => begin(key, doc, doc.plannedAt ? [] : unfinished, bring) : null);
  const { draft, change } = plan, step = draft?.step ?? 0;
  const lists = draft?.lists ?? { goals: [], priorities: [], todos: [] };
  const setList = (list: PlanList, items: Item[]) => change((d) => ({ ...d, lists: { ...d.lists, [list]: items } }));
  const rows = PLAN_LISTS.flatMap((list) => lists[list].filter((i) => i.text.trim()).map((item) => ({ list, item, tag: list === 'goals' ? undefined : T.planLists[list] })));
  const assign = draft?.assign ?? {};

  async function save() {
    if (!draft) return;
    setSaving(true);
    const season = draft.answers.season;
    await updateKey<LongDoc>(key, empty, (d) => ({ ...d, ...Object.fromEntries(PLAN_LISTS.map((list) => [list, joined(draft.base[list], lists[list], planItems(key, d, list))])),
      ...(season === undefined ? {} : { season: season || undefined }), plannedAt: new Date().toISOString() }) as LongDoc);
    for (const part of parts) {
      const added = rows.filter(({ item }) => assign[item.id]?.includes(part));
      if (!added.length) continue;
      const place = `${month ? 'week' : 'month'}:${part}`;
      await updateKey<WeekDoc | MonthDoc>(place, month ? emptyWeek : emptyMonth, (d) => {
        const held = planItems(place, d), fresh = added.filter(({ item }) => !held.some((x) => sameLink(x.up, { key, id: item.id })));
        return { ...d, ...Object.fromEntries(PLAN_LISTS.map((list) => [fieldOf(place, list), [...planItems(place, d, list), ...fresh.filter((r) => r.list === list).map((r) => takenFrom(key, r.item, list))]])) } as WeekDoc | MonthDoc;
      });
    }
    // the plan before remembers where its items went, so they are not offered a second time. A month also remembers what was left behind
    const went = Object.fromEntries(unfinished.flatMap(({ item }) => (isCarried(draft, item.id) ? [[item.id, id]] : month ? [[item.id, 'left']] : [])));
    if (Object.keys(went).length) await updateKey<LongDoc>(prevKey, empty, (d) => ({ ...d, carried: { ...d.carried, ...went } }));
    plan.forget();
    navigate(`/${scale}/${id}`);
  }

  // the one before, in numbers
  const before = planItems(prevKey, prev).filter((i) => i.text.trim() && !i.cancelled), done = before.filter((i) => i.done).length;
  const past = prevDays ? [...prevDays.values()] : [];
  const deep = past.reduce((n, d) => n + dayFocus(d, settings).minutes, 0), shutdowns = past.filter((d) => d.shutdown.done).length;

  const intention = month ? '' : (above as YearDoc | null)?.intention?.trim() ?? '';
  const intentions: Choice[] = intention ? [{ key: aboveKey, id: YEAR_INTENTION, text: intention, done: false, where: `${T.year.title} ${id.slice(0, 4)}` }] : [];
  const aboveDocs = month ? [{ key: aboveKey, doc: above, items: PLAN_LISTS.flatMap((list) => planItems(aboveKey, above, list).filter((x) => x.text.trim() && !x.cancelled).map((item) => ({ list, item }))) }] : [];
  // dates to plan around: those kept with the month, exams, days off
  const dates = [
    ...(month ? (doc as MonthDoc | null)?.dates ?? [] : []).map((d) => ({ at: d.date, text: d.text })),
    ...(settings.exams ?? []).map((x) => ({ at: x.date, text: x.name })),
    ...(settings.exceptions ?? []).filter((e) => e.to >= from && e.from <= to).map((e) => ({ at: e.from < from ? from : e.from, text: e.label || T.dayOff.title })),
  ].filter((d, i, all) => d.at >= from && d.at <= to && all.findIndex((x) => x.at === d.at && sameWords(x.text, d.text)) === i).sort((a, b) => a.at.localeCompare(b.at));

  const t = today(), current = month ? weekOf(t) : monthOf(t);
  const places: Place[] = below && step === 3 ? parts.map((part) => {
    const place = `${month ? 'week' : 'month'}:${part}`, ds = month ? weekDays(part) : [];
    const meetings = ds.reduce((n, d) => n + (cal?.days[d] ?? []).filter((e) => !e.allDay).length, 0);
    const name = month ? T.weekN(weekNumber(part)) : monthName(part);
    return { id: part, name, full: name, past: part < current, holds: heldAt(key, rows.map((r) => r.item), place, below.get(place)),
      info: <span className="muted num">{part < current ? T.weekPlan.capacityPast : part === current ? (month ? T.thisWeek : T.thisMonth) : ''}{part <= current && month ? ' · ' : ''}{month && rangeLabel(ds[0], ds[6])}{meetings > 0 && ` · ${T.weekPlan.meetings(meetings)}`}</span> };
  }) : [];

  return (
    <PlanFlow title={W.title(month ? monthTitle(id) : T.quarterTitle(id.slice(-1), id.slice(0, 4)))} sub={rangeLabel(from, to)} back={{ href: `/${scale}/${id}`, label: W.back }}
      steps={[W.lookBack, W.lookUp, W.write, W.spread]} step={step} onStep={plan.go} ready={!!draft} saving={saving} onSave={() => void save()}
      resumed={plan.resumed} onRestart={plan.restart}
      beside={step < 2 && <SoFar lists={lists} names={{ goals: month ? T.mustDeliverMonth : T.seasonFor, priorities: T.planLists.priorities, todos: T.planLists.todos }} />}>
      {step === 0 && draft && <>
        <p className="welcome-body">{W.lookBackBody}</p>
        <Stats rows={[
          [before.length ? `${done}/${before.length}` : '—', F.statPlan],
          [prevDays ? shutdowns : '—', T.weekPlan.statShutdowns],
          [prevDays ? duration(deep) : '—', T.weekPlan.statDeep],
        ]} />
        {unfinished.length === 0 ? <p className="muted">{!before.length ? W.nothingBefore : done === before.length ? F.allDone : F.allHere}</p> : (
          <CarryList label={W.carry} left={unfinished} draft={draft} tag={({ list }) => (list === 'goals' ? null : T.planLists[list])}
            onCarry={(items, on) => change((d) => items.reduce((a, x) => carry(a, x, on, bring), d))} />
        )}
      </>}

      {step === 1 && draft && <>
        <p className="welcome-body">{W.lookUpBody}{month && ` ${F.takeHint}`}</p>
        {month ? <div>
          <span className="label">{T.quarterShort(aboveKey.slice(8))}</span>
          <Above docs={aboveDocs} lists={lists} base={draft.base} empty={T.weekPlan.noGoals} onTake={(o) => change((d) => take(d, o))} />
        </div> : <>
          <div>
            <span className="label">{T.year.intention}</span>
            <p className={intention ? 'pw-intention' : 'muted'}>{intention || F.noIntention}</p>
          </div>
          <div>
            <span className="label">{F.seasonAsk}</span>
            <div className="day-chips" role="group" aria-label={F.seasonAsk}>
              {SEASONS.map((s) => {
                const now = draft.answers.season ?? (doc as QuarterDoc | null)?.season ?? '';
                return <button key={s} type="button" aria-pressed={now === s} onClick={() => change((d) => ({ ...d, answers: { ...d.answers, season: now === s ? '' : s } }))}>{T.year.seasons[s]}</button>;
              })}
            </div>
          </div>
        </>}
        <div>
          <span className="label">{F.dates}</span>
          {dates.length ? <ul className="pw-goals">{dates.map((d) => <li key={`${d.at}/${d.text}`}><span><span className="num">{shortDate(d.at)}</span> · {d.text}</span></li>)}</ul> : <p className="muted">{F.noDates}</p>}
        </div>
      </>}

      {step === 2 && draft && <>
        <p className="welcome-body">{W.writeBody}</p>
        {PLAN_LISTS.map((list) => (
          <div key={list}>
            <span className="label">{list === 'goals' ? (month ? T.mustDeliverMonth : T.seasonFor) : T.planLists[list]}</span>
            <Checklist label={list === 'goals' ? (month ? T.monthGoals : T.quarterGoals) : T.planLists[list]} items={lists[list]} onChange={(next) => setList(list, next)}
              placeholder={list === 'goals' ? (month ? T.addMonthGoal : T.addGoal) : list === 'priorities' ? T.planLists.addPriority : T.planLists.addTodo}
              line={list === 'goals' && intentions.length ? (g, put) => <PartOf up={g.up} text={g.text} choices={intentions} onChange={(up) => put({ up, same: undefined })} level={T.levels.year} place="line" /> : undefined}
              tools={list === 'goals' && intentions.length ? (g, put) => <PartOf up={g.up} choices={intentions} onChange={(up) => put({ up, same: undefined })} level={T.levels.year} place="tool" /> : undefined} />
            {month && <FromAbove offers={offersFrom(aboveDocs, list, PLAN_LISTS.flatMap((l) => lists[l]))} onTake={(o) => change((d) => take(d, o))} />}
          </div>
        ))}
      </>}

      {step === 3 && draft && <>
        <p className="welcome-body">{W.spreadBody} <span className="pw-drag-hint">{F.dragHint}</span></p>
        {rows.length === 0 ? <p className="muted">{T.weekPlan.emptyPlan}</p> : (
          <SpreadBoard places={places} rows={rows} assign={assign} columns={parts.length} boardLabel={W.board} testId="plan-board" labelFor={W.placesFor} meta={false}
            onAssign={(item, next) => change((d) => ({ ...d, assign: { ...d.assign, [item]: next } }))} />
        )}
      </>}
    </PlanFlow>
  );
}
