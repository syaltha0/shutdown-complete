import { SkRows } from '../../components/Skeleton';
import { useMemo, useState } from 'react';
import { useAccount, useSettings } from '../../App';
import { Checklist } from '../../components/Checklist';
import { Above, CarryList, PlanFlow, SoFar, SpreadBoard, Stats, type Place } from '../../components/PlanFlow';
import { dueWords, TaskMeta } from '../../components/TaskMeta';
import { IconCheck, IconPlus } from '../../components/Icons';
import { refreshCalendars, useCalendar, useHasCalendars } from '../../lib/calendar';
import { addDays, clock, displayWeekOf as weekOf, duration, longDate, nowMinutes, shortDate, today, weekdayLong, weekNumber } from '../../lib/dates';
import { ceilDraftStep, draftTaskBlock, DRAFT_STEP, scheduledDraftEnd } from '../../lib/draftEligibility';
import { dayFocus } from '../../lib/focus';
import { useT } from '../../lib/i18n';
import { intoLists } from '../../lib/intoLists';
import { busyCalendarIntervals, freeIntervals } from '../../lib/layout';
import { alreadyOn, planItems, PLAN_LISTS, syncCards } from '../../lib/links';
import { activeColumn, daySettings, emptyDay, emptyInbox, emptyWeek, featureOn, type Block, type DayDoc, type InboxDoc, type Item, type WeekDoc } from '../../lib/model';
import { begin, carry, isCarried, joined, take, usePlanDraft, type Left } from '../../lib/planDraft';
import { placeRepeats } from '../../lib/repeat';
import { navigate } from '../../lib/router';
import { decideMoves } from '../../lib/taskDeferral';
import { isActive, isOpen, plannedAmong, sortTasks } from '../../lib/tasks';
import { updateKey, useDoc, useRange } from '../../lib/useDoc';
import { forDay, takeOut } from '../DayTaskLists';
import { useDayClock } from '../TimeGrid';

/**
 * Planning a day: what the days before left open, what the week, the task lists and the calendar ask of it, the tasks
 * it will hold with the one that matters most, and the free hours they go into.
 */
export function DayPlan({ date }: { date: string }) {
  const T = useT(), F = T.planFlow, W = F.day;
  const { user } = useAccount(), { settings: defaults } = useSettings();
  const key = `day:${date}`, t = today(), isToday = date === t, past = date < t;
  const weekKey = `week:${weekOf(date)}`;
  const { value: saved } = useDoc<DayDoc>(key, emptyDay);
  const { value: week } = useDoc<WeekDoc>(weekKey, emptyWeek);
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const { docs: before } = useRange<DayDoc>(`day:${addDays(date, -7)}`, `day:${addDays(date, -1)}`);
  const cal = useCalendar(date, date), hasCalendars = useHasCalendars();
  const settings = daySettings(defaults, saved);
  const day = useMemo(() => saved && (placeRepeats(saved, date, defaults.schedule, defaults.exceptions) ?? saved), [saved, date, defaults.schedule, defaults.exceptions]);
  const now = useDayClock(isToday, ceilDraftStep) ?? ceilDraftStep(nowMinutes());
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);

  // what the last seven days left open: it moves here, as it does from the Day screen
  const origin = useMemo(() => new Map([...(before ?? [])].reverse().flatMap(([k, d]) => d.tasks.filter((x) => isOpen(x) && x.text.trim()).map((x) => [x.id, { day: k.slice(4), task: x }] as const))), [before]);
  const left: Left[] = [...origin.values()].filter(({ task }) => !alreadyOn(saved?.tasks ?? [], task)).sort((a, b) => b.day.localeCompare(a.day)).map(({ task }) => ({ list: 'todos', item: task }));
  const same = (x: Item): Item => ({ ...x, since: x.since ?? origin.get(x.id)?.day });
  // a day that is still running keeps its tasks unless one says otherwise
  const plan = usePlanDraft(user.id, key, saved && before ? () => ({
    ...begin(key, saved, past ? [] : left.filter((x) => origin.get(x.item.id)!.day < t), same),
    answers: { key: saved.keyTaskId ?? '' },
  }) : null);
  const { draft, change } = plan, step = draft?.step ?? 0;
  const tasks = draft?.lists.todos ?? [];
  const setTasks = (items: Item[]) => change((d) => ({ ...d, lists: { ...d.lists, todos: items } }));
  const assign = draft?.assign ?? {};

  // the lists' tasks that ask for this day
  const due = featureOn(settings, 'inbox') ? sortTasks((inbox?.items ?? []).filter((x) => isActive(x) && !x.waiting && !plannedAmong(saved?.tasks, x)
    && ((x.due && x.due <= date) || (x.start && x.start <= date) || x.priority === 1)), 'due') : [];
  const fromList = (item: Item) => change((d) => carry(d, { list: 'todos', item }, !isCarried(d, item.id), forDay));

  // the free hours: the working day without its blocks and events, from now on today
  const col = day ? activeColumn(day) : null, events = cal?.days[date] ?? [], timed = events.filter((e) => !e.allDay && !e.declined);
  const r0 = settings.startHour * 60, r1 = settings.endHour * 60, floor = Math.max(r0, col?.from ?? 0, isToday ? now : 0);
  const gapsOf = (blocks: Block[]) => {
    const buffer = settings.appointmentBuffer ?? 0;
    const busy = busyCalendarIntervals(events, floor, r1, blocks.flatMap((b) => (b.source ? [b.source] : [])), date, buffer);
    return floor >= r1 ? [] : freeIntervals([...blocks.map((b) => (b.source ? { start: b.start - buffer, end: b.end + buffer } : b)), ...busy], floor, r1, DRAFT_STEP);
  };
  const gaps = col ? gapsOf(col.blocks) : [];
  const need = (x: Item) => ceilDraftStep(x.estimate ?? settings.defaultBlockMinutes ?? 60);
  const open = tasks.filter((x) => isOpen(x) && x.text.trim());
  const scheduled = new Set(open.filter((x) => col && scheduledDraftEnd(x, date, col.blocks) !== undefined).map((x) => x.id));
  const loose = open.filter((x) => !scheduled.has(x.id));
  // named by its end: the start of the stretch under way moves on with the clock
  const idOf = (g: { end: number }) => String(g.end);
  /** The blocks the tasks get: in each free stretch one after the other, in the order of the list. */
  const layOut = (to: Record<string, string[]>) => gaps.flatMap((g) => {
    let at = g.start;
    return loose.filter((x) => to[x.id]?.[0] === idOf(g)).flatMap((x) => { const start = at; at += need(x); return at <= g.end ? [{ task: x, start, end: at }] : []; });
  });
  const laid = layOut(assign), placed = new Set(laid.map((x) => x.task.id));
  const room = (g: { start: number; end: number }) => g.end - g.start - laid.filter((x) => x.start >= g.start && x.end <= g.end).reduce((n, x) => n + x.end - x.start, 0);
  const waiting = loose.filter((x) => !placed.has(x.id)), keyTask = tasks.some((x) => x.id === draft?.answers.key) ? draft!.answers.key : '';
  /** The key task first, then the longest: each into the first stretch that holds it. Only a proposal. */
  function fill() {
    const left = new Map(gaps.map((g) => [idOf(g), room(g)])), given: Record<string, string[]> = {};
    for (const x of [...waiting].sort((a, b) => Number(b.id === keyTask) - Number(a.id === keyTask) || need(b) - need(a))) {
      const g = gaps.find((y) => left.get(idOf(y))! >= need(x));
      if (!g) continue;
      given[x.id] = [idOf(g)];
      left.set(idOf(g), left.get(idOf(g))! - need(x));
    }
    change((d) => ({ ...d, assign: { ...d.assign, ...given } }));
  }

  async function save() {
    if (!draft) return;
    setSaving(true); setChanged(false);
    const moving = tasks.filter((x) => origin.has(x.id) && draft.carried[x.id]);
    // a task put off again and again asks what to do with it first, as everywhere a task moves to another day
    const decisions = await decideMoves(moving, T);
    if (!decisions) { setSaving(false); return; }
    const stays = new Map(decisions.moving.map((x) => [x.id, x])), movingIds = new Set(moving.map((x) => x.id));
    const mine = tasks.flatMap((x) => (!movingIds.has(x.id) ? [x] : stays.has(x.id) ? [stays.get(x.id)!] : []));
    const blocks = laid.filter((x) => mine.some((y) => y.id === x.task.id)).map((x) => draftTaskBlock({ task: x.task, list: 'day' }, date, x.start, x.end));
    let skipped = 0;
    await updateKey<DayDoc>(key, emptyDay, (d) => {
      const full = placeRepeats(d, date, defaults.schedule, defaults.exceptions) ?? d, last = full.columns.length - 1;
      const next = joined(draft.base.todos, mine, full.tasks);
      syncCards(full.tasks, next);
      // another device may have filled an hour meanwhile: a block goes only where there still is room
      const free = gapsOf(full.columns[last].blocks), fit = blocks.filter((b) => free.some((g) => b.start >= g.start && b.end <= g.end));
      skipped = blocks.length - fit.length;
      return { ...full, tasks: next, keyTaskId: next.some((x) => x.id === keyTask) ? keyTask : undefined,
        columns: full.columns.map((c, i) => (i === last && fit.length ? { ...c, blocks: [...c.blocks, ...fit].sort((a, b) => a.start - b.start) } : c)) };
    });
    const went = new Set(moving.map((x) => x.id));
    for (const from of new Set(moving.map((x) => origin.get(x.id)!.day))) await updateKey<DayDoc>(`day:${from}`, emptyDay, (d) => ({ ...d, tasks: d.tasks.filter((x) => !went.has(x.id)) }));
    const taken = (inbox?.items ?? []).filter((x) => isCarried(draft, x.id)).map((x) => x.id);
    if (taken.length || decisions.back.length || decisions.deleted.length) {
      await updateKey<InboxDoc>('inbox', emptyInbox, (b) => takeOut(intoLists(b, decisions.back, decisions.deleted).inbox, taken));
    }
    plan.forget();
    if (skipped) { setSaving(false); setChanged(true); plan.restart(); return; }
    navigate(`/day/${date}`);
  }

  // the last day that held anything, in numbers
  const lastDay = [...(before ?? [])].sort(([a], [b]) => b.localeCompare(a)).find(([, d]) => d.tasks.length || d.columns.some((c) => c.blocks.length));
  const lastTasks = (lastDay?.[1].tasks ?? []).filter((x) => x.text.trim() && !x.cancelled);
  const ofWeek = PLAN_LISTS.flatMap((list) => planItems(weekKey, week, list).filter((x) => x.text.trim() && !x.cancelled).map((item) => ({ list, item })));
  const dayName = (d: string) => (d === t ? T.todayBtn : `${weekdayLong(d)}, ${shortDate(d)}`);

  const places: Place[] = gaps.map((g) => {
    const free = room(g);
    return { id: idOf(g), name: `${clock(g.start)}–${clock(g.end)}`, chip: clock(g.start), full: `${clock(g.start)}–${clock(g.end)}`, fits: (x) => need(x) <= free,
      info: <>
        <div className="pw-bar" aria-hidden="true"><i className="deep" style={{ width: `${(1 - free / (g.end - g.start)) * 100}%` }} /></div>
        <span className="pw-cap-left num">{T.weekPlan.capacityFree(duration(free))}</span>
      </> };
  });
  // the day as a strip: what stands already, what this plan adds
  const span = Math.max(r1 - r0, 1), at = (m: number) => `${(Math.min(Math.max(m, r0), r1) - r0) / span * 100}%`;
  const bar = (k: string, start: number, end: number, cls: string, label: string) => (end <= r0 || start >= r1 ? null
    : <i key={k} className={cls} style={{ left: at(start), width: `calc(${at(end)} - ${at(start)})` }} title={`${clock(start)}–${clock(end)} ${label}`} />);

  return (
    <PlanFlow title={W.title(isToday ? T.todayBtn : weekdayLong(date))} sub={longDate(date)} back={{ href: `/day/${date}`, label: W.back }}
      steps={[W.lookBack, W.lookUp, W.write, W.spread]} step={step} onStep={plan.go} ready={!!draft} saving={saving} onSave={() => void save()}
      resumed={plan.resumed} onRestart={plan.restart}
      beside={step < 2 && <SoFar lists={draft?.lists ?? { goals: [], priorities: [], todos: [] }} names={{ todos: T.tasks }} />}>
      {changed && <p className="notice" role="status">{W.changed}</p>}
      {step === 0 && draft && <>
        <p className="welcome-body">{W.lookBackBody}</p>
        {lastDay && <div>
          <span className="label">{dayName(lastDay[0].slice(4))}</span>
          <Stats rows={[
            [lastTasks.length ? `${lastTasks.filter((x) => x.done).length}/${lastTasks.length}` : '—', W.statTasks],
            [duration(dayFocus(lastDay[1], settings).minutes), T.weekPlan.statDeep],
            [lastDay[1].shutdown.done ? <IconCheck /> : '—', T.nav.shutdown],
          ]} />
        </div>}
        {left.length === 0 ? <p className="muted">{W.nothingLeft}</p> : (
          <CarryList label={W.carry} left={left} draft={draft} tag={({ item }) => dayName(origin.get(item.id)!.day)}
            onCarry={(items, on) => change((d) => items.reduce((a, x) => carry(a, x, on, same), d))} />
        )}
      </>}

      {step === 1 && draft && <>
        <p className="welcome-body">{W.lookUpBody} {F.takeHint}</p>
        <div className="pw-two">
          <div>
            <span className="label">{T.weekN(weekNumber(weekOf(date)))}</span>
            <Above docs={[{ key: weekKey, doc: week, items: ofWeek }]} lists={draft.lists} base={draft.base} into="todos" empty={W.noWeek} onTake={(o) => change((d) => take(d, o, 'todos'))} />
          </div>
          {featureOn(settings, 'inbox') && <div>
            <span className="label">{W.due}</span>
            {due.length ? <ul className="pw-goals">{due.map((x) => {
              const on = isCarried(draft, x.id);
              return <li key={x.id} className={on ? 'taken' : ''}>
                <span>{x.text}{x.due && <>{' '}<small className={`due${x.due < t ? ' late' : ''} muted`}>{dueWords(T, x.due)}</small></>}</span>
                <button type="button" className="btn ghost icon pw-take" aria-pressed={on} aria-label={F.takeIn(x.text)} title={F.takeIn(x.text)} onClick={() => fromList(x)}>{on ? <IconCheck /> : <IconPlus />}</button>
              </li>;
            })}</ul> : <p className="muted">{W.noDue}</p>}
          </div>}
        </div>
        <div>
          <span className="label">{W.events}</span>
          {!hasCalendars ? <p className="muted">{W.noCalendar}</p> : cal == null ? <SkRows n={2} />
            : cal.failed ? <p className="muted">{T.draftCalendarFailed} <button type="button" className="card-link" onClick={refreshCalendars}>{T.draftCalendarRetry}</button></p>
              : events.length ? <ul className="pw-goals">{[...events].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start).map((e, i) => <li key={i}><span><span className="num">{e.allDay ? T.allDay : `${clock(e.start)}–${clock(e.end)}`}</span> · {e.title}</span></li>)}</ul>
                : <p className="muted">{W.noEvents}</p>}
        </div>
      </>}

      {step === 2 && draft && <>
        <p className="welcome-body">{W.writeBody}</p>
        <div>
          <span className="label">{T.tasks}</span>
          <Checklist label={T.tasks} items={tasks} placeholder={T.captureTask} onChange={setTasks} steps meta={(x, put) => <TaskMeta item={x} onChange={put} />} />
        </div>
        {open.length > 0 && <div>
          <span className="label" id="dp-key">{T.keyTask}</span>
          <div className="day-chips pw-key" role="group" aria-labelledby="dp-key">
            {open.map((x) => <button key={x.id} type="button" aria-pressed={x.id === keyTask} title={x.text} onClick={() => change((d) => ({ ...d, answers: { ...d.answers, key: x.id === keyTask ? '' : x.id } }))}>{x.text}</button>)}
          </div>
        </div>}
      </>}

      {step === 3 && draft && <>
        <p className="welcome-body">{W.spreadBody} {gaps.length > 0 && <span className="pw-drag-hint">{F.dragHint}</span>}</p>
        <div className="pw-strip-wrap num">
          <div className="pw-strip" role="img" aria-label={W.strip(duration(gaps.reduce((n, g) => n + g.end - g.start, 0)), laid.length)}>
            {timed.map((e, i) => bar(`e${i}`, e.start, e.end, 'event', e.title))}
            {col?.blocks.map((b) => bar(b.id, b.start, b.end, 'stands', b.label || T.untitledBlock))}
            {laid.map((x) => bar(`n${x.task.id}`, x.start, x.end, 'new', x.task.text))}
          </div>
          <span aria-hidden="true">{clock(r0)}</span><span aria-hidden="true">{clock(r1)}</span>
        </div>
        {loose.length === 0 ? <p className="muted">{open.length ? F.allPlaced : W.noTasks}</p> : <>
          {gaps.length === 0 && <p className="muted">{W.noRoom}</p>}
          <SpreadBoard places={places} rows={loose.map((item) => ({ list: 'todos' as const, item }))} assign={Object.fromEntries(Object.entries(assign).filter(([id]) => placed.has(id)))} single columns={Math.min(places.length, 5)} boardLabel={W.board} testId="plan-board" labelFor={W.placesFor}
            when={(x) => clock(laid.find((l) => l.task.id === x.id)?.start ?? 0)}
            onAssign={(item, to) => change((d) => ({ ...d, assign: { ...d.assign, [item]: to } }))}
            onItem={({ item }, p) => setTasks(tasks.map((x) => (x.id === item.id ? { ...x, ...p } : x)))}>
            {gaps.length > 0 && <div className="pw-auto">
              <span className="muted">{waiting.length ? F.loose(waiting.length) : F.allPlaced}{waiting.some((x) => !x.estimate) && ` ${W.usual(duration(settings.defaultBlockMinutes ?? 60))}`}</span>
              {waiting.some((x) => gaps.some((g) => room(g) >= need(x))) && <button type="button" className="btn" onClick={fill}>{W.fill}</button>}
            </div>}
          </SpreadBoard>
        </>}
      </>}
    </PlanFlow>
  );
}
