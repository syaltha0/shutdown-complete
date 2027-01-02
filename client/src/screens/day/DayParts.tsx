import { Sk, SkLines, SkRows } from '../../components/Skeleton';
import { amount } from '../../lib/numbers';
import { Pop } from '../../components/Pop';
import { finishForecast, forecastText } from '../../lib/forecast';
import { closeShutdown, emptyInbox, type InboxDoc } from '../../lib/model';
import { intoLists } from '../../lib/intoLists';
import { decideMoves } from '../../lib/taskDeferral';
import { FocusLog } from '../../components/FocusLog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '../../App';
import {  IconRevise } from '../../components/Icons';
import { addDays, clock, duration, longDate, parseISODate, today, weekNumber, displayWeekOf as weekOf } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import { unionMinutes, type Span } from '../../lib/intervals';
import { BREAK_AFTER_DEFAULT, insertBreak, longRuns, SUGGESTED_BREAK_MINUTES } from '../../lib/breaks';
import {
  activeColumn, emptyDay, MAX_COLUMNS, minutesOfKind,
  type Block, type DayDoc, type Item, type MetricDef,
} from '../../lib/model';
import { alreadyOn } from '../../lib/links';
import { isOpen } from '../../lib/tasks';
import { onLinkClick } from '../../lib/router';
import { updateKey, useRange } from '../../lib/useDoc';
import { dayFocus, focusCount, startFocus } from '../../lib/focus';
import {  useDayClock } from '../TimeGrid';
import {  type CalEvent } from '../../lib/calendar';
import { SHORTCUT, type ShortcutAction } from '../../components/Shortcuts';


export function PlanActions({ day, onAdd, onRevise }: {
  day: DayDoc; onAdd: (opener?: HTMLButtonElement) => void; onRevise: (opener?: HTMLButtonElement) => void;
}) {
  const T = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const hasBlocks = activeColumn(day).blocks.length > 0 || day.columns.length > 1;
  const full = day.columns.length >= MAX_COLUMNS;
  if (!hasBlocks) return <button type="button" className="btn primary" onClick={e => onAdd(e.currentTarget)}>{T.addBlock}</button>;
  const actions = (inMenu: boolean) => <div className="day-actions-list">
    <button type="button" className="btn primary" onClick={e => { if (inMenu) setOpen(false); onAdd(inMenu ? trigger.current ?? undefined : e.currentTarget); }}>{T.addBlock}</button>
    <button type="button" className="btn" onClick={e => { if (inMenu) setOpen(false); onRevise(inMenu ? trigger.current ?? undefined : e.currentTarget); }} disabled={full} data-tour="revise"
      title={full ? T.allColumnsUsed : undefined}>
      <IconRevise />{full ? T.noColumnsLeft : T.reviseFromNow}
    </button>
  </div>;
  return <div className="day-actions-menu">
    <button ref={trigger} type="button" className="btn day-actions-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{T.dayActions}</button>
    {actions(false)}
    <Pop open={open} triggerRef={trigger} onClose={() => setOpen(false)} title={T.dayActions} align="right" className="day-actions-pop">
      {actions(true)}
    </Pop>
  </div>;
}

export function FocusCurrentBlock({ blocks, minutes }: { blocks: Block[]; minutes: number }) {
  const T = useT();
  const block = useDayClock(true, now => blocks.find(b => now >= b.start && now < b.end && b.kind !== 'personal'));
  if (!block) return null;
  const label = block.label || T.untitledBlock;
  return <button type="button" className="btn focus-start" onClick={() => startFocus({ blockId: block.id, label, minutes })}>
    <span className="dot" aria-hidden="true" />{T.focusOn(label)}
  </button>;
}

/** The line under the title: the one thing to know about this day. */
export function Finding({ day, isToday, past, onJump }: { day: DayDoc; isToday: boolean; past: boolean; onJump: (blockId: string) => void }) {
  const now = useDayClock(isToday) ?? 0;
  const T = useT();
  const col = activeColumn(day);
  const rev = day.columns.length > 1 ? T.revisionSuffix(day.columns.length - 1) : '';
  const atClock = useMemo(() => {
    if (!day.shutdown.at) return null;
    const at = new Date(day.shutdown.at);
    return clock(at.getHours() * 60 + at.getMinutes());
  }, [day.shutdown.at]);
  if (isToday) {
    const cur = col.blocks.find((b) => now >= b.start && now < b.end);
    if (cur) {
      return <><button type="button" className="now" title={T.dayJumpNow}
        onClick={() => onJump(cur.id)}>
        {T.nowLabel(cur.label || T.untitledBlock)}
      </button>{T.untilLeft(clock(cur.end), duration(cur.end - now))}{rev}</>;
    }
    const next = col.blocks.find((b) => b.start > now);
    if (next) return <>{T.unplannedUntil(clock(next.start))}<strong>{next.label || T.untitledBlock}</strong>{rev}</>;
    if (col.blocks.length === 0) return <>{T.noBlocksYet}</>;
    return day.shutdown.done
      ? <>{T.shutdownCompleteAt(atClock ?? '—')}</>
      : <>{T.planEnded}<a className="card-link" href={`/shutdown/${today()}`} onClick={onLinkClick}>{T.runShutdown}</a></>;
  }
  const deep = minutesOfKind(day, 'deep');
  if (past) {
    const open = day.tasks.filter((t) => !t.done).length;
    return <>{T.pastSummary(duration(deep), open)}{day.shutdown.done ? T.shutdownAtLower(atClock) : T.noShutdownRecorded}</>;
  }
  const n = col.blocks.length;
  return <>{n ? T.futureSummary(n, duration(deep)) : T.nothingBlocked}</>;
}

export function MetricsBox({ day, date, defs, update }: { day: DayDoc; date: string; defs: MetricDef[]; update: (fn: (d: DayDoc) => DayDoc) => void }) {
  const T = useT();
  const { settings } = useSettings();
  const deepPlanned = minutesOfKind(day, 'deep');
  const setMetric = (id: string, v: number | boolean | null) => update((d) => ({ ...d, metrics: { ...d.metrics, [id]: v } }));
  const [allMetrics, setAllMetrics] = useState(false);
  const at = day.shutdown.at ? new Date(day.shutdown.at) : null;
  return (
    <section className="panel metrics-box" aria-labelledby="metrics-h" data-tour="metrics" data-anim>
      <header>
        <h2 id="metrics-h" tabIndex={-1}>{T.dailyMetrics}</h2>
        <a className="card-link" style={{ fontWeight: 400 }} href={`/week/${weekOf(date)}`} onClick={onLinkClick}>{T.weekN(weekNumber(weekOf(date)))}</a>
      </header>
      <div className="metric-rows">
        {defs.length === 0 && <div className="empty">{T.noMetricsYet} <a className="card-link" href="/metrics#s-metrics" onClick={onLinkClick}>{T.editMetrics}</a></div>}
        {(allMetrics ? defs : defs.slice(0, 6)).map((m) => {
          const v = day.metrics[m.id];
          const hint = m.kind === 'number'
            ? [m.target != null ? T.target(amount(m.target, m.unit)) : '', m.id === 'deep' ? T.plannedDeep(duration(deepPlanned)) : ''].filter(Boolean).join(' · ')
            : '';
          return (
            <div className={`metric-row${m.kind === 'check' ? ' metric-check' : ''}${hint ? ' metric-wide' : ''}`} key={m.id}>
              <label className="name" htmlFor={`m-${m.id}`}>{m.name}{hint && <small>{hint}</small>}
                {m.kind === 'number' && m.target != null && m.target > 0 && (
                  <span className="day-progress" aria-hidden="true">
                    <i style={{ width: `${typeof v === 'number' ? Math.max(0, Math.min(100, v / m.target * 100)) : 0}%` }} />
                  </span>
                )}
              </label>
              {m.kind === 'check' ? (
                <input id={`m-${m.id}`} type="checkbox" className="check lg" checked={v === true} onChange={(e) => setMetric(m.id, e.target.checked)} />
              ) : (
                <span className="metric-input">
                  <input id={`m-${m.id}`} type="number" inputMode="decimal" min={0} step="any" placeholder="—"
                    value={typeof v === 'number' ? v : ''}
                    onChange={(e) => setMetric(m.id, e.target.value === '' ? null : Number(e.target.value))} />
                  <span className="unit">{m.unit}</span>
                </span>
              )}
            </div>
          );
        })}
        {(dayFocus(day, settings).manual || dayFocus(day, settings).minutes > 0) && (
          <div className="metric-row metric-focus">
            <span className="name">{T.focusMetric}</span>
            <a className="card-link num" style={{ fontWeight: 400 }} href="/focus" onClick={onLinkClick}>{T.focusRow(focusCount(day), duration(dayFocus(day, settings).minutes))}{dayFocus(day, settings).manual && <>&nbsp;· <small>{T.focusManual}</small></>}</a>
          </div>
        )}
      </div>
      {defs.length > 6 && <button type="button" className="metric-more" aria-expanded={allMetrics} onClick={() => setAllMetrics(v => !v)}>{allMetrics ? T.dayMetricsLess : T.dayMetricsMore(defs.length - 6)} <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d={allMetrics ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg></button>}
      {!(dayFocus(day, settings).manual || dayFocus(day, settings).minutes > 0) && <a className="card-link day-focus-link" href="/focus" onClick={onLinkClick}>{T.openFocus}</a>}
      <FocusLog day={day} date={date} destination />
      <div className="shutdown-line">
        <a className="card-link" style={{ fontWeight: 400 }} href={`/shutdown/${date}`} onClick={onLinkClick}>{T.shutdownRitual}</a>
        <span className="spacer" />
        {day.shutdown.done && at && <span className="when num">{clock(at.getHours() * 60 + at.getMinutes())}</span>}
        <label>
          {T.shutdownComplete}
          <input type="checkbox" className="check lg" checked={day.shutdown.done}
            onChange={(e) => update((d) => ({ ...d, shutdown: closeShutdown(d.shutdown, e.target.checked, settings.ritual) }))} />
        </label>
      </div>
    </section>
  );
}

export function DaySkeleton() {
  const T = useT();
  const { settings } = useSettings();
  const view = settings.views?.day;
  // the page of a planned day: its headings are known, the rest is on its way
  const hours = [1, 4, 1, 2, 2, 3, 1];
  return (
    <div className="spread" aria-busy="true">
      <span className="sr-only" role="status">{T.save.loading}</span>
      <div className="page-left">
        <div className="panel capture">
          <section className="sk-part" style={view?.notes === false ? { gridColumn: '1 / -1' } : undefined}><h2>{T.tasks}</h2><SkRows n={4} check /></section>
          {view?.notes !== false && <section className="sk-part"><h2>{T.notes}</h2><SkLines n={3} /></section>}
        </div>
        {view?.metrics !== false && <div className="panel metrics-box"><header><h2>{T.dailyMetrics}</h2></header><SkRows n={4} end /></div>}
      </div>
      <div className="panel plan page-right">
        <div className="plan-head"><h2>{T.timeBlocks}</h2></div>
        <div className="sk sk-hours" aria-hidden="true">{hours.map((rows, i) =>
          <div className="sk-hour" key={i} style={{ flexGrow: rows }}><Sk w={34} i={i} /><div className="sk-block-card"><Sk w={`${24 + (i * 11) % 23}%`} h={10} i={i} />{rows > 1 && <Sk w={72} h={8} i={i} />}</div></div>)}</div>
      </div>
    </div>
  );
}


/** Only on paper: the date and the product's name, like the planner's page header. */
export function PrintHeader({ date }: { date: string }) {
  const T = useT();
  return <div className="print-only print-head"><b>{longDate(date)}</b><span>{T.weekN(weekNumber(weekOf(date)))} · Shutdown Complete</span></div>;
}

/** A handler (set on each render) for the shortcuts the shell passes on to this screen. */
export function useShortcut() {
  const ref = useRef<(a: ShortcutAction) => void>(() => {});
  useEffect(() => {
    const on = (e: Event) => ref.current((e as CustomEvent<ShortcutAction>).detail);
    window.addEventListener(SHORTCUT, on);
    return () => window.removeEventListener(SHORTCUT, on);
  }, []);
  return ref;
}

export const daysBetween = (a: string, b: string) => Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86400000);

/**
 * Open tasks left on the last seven days, for today: offered in a note ("3 open tasks from yesterday: bring them"),
 * or moved by themselves when Settings says so. Moving takes them off the earlier day and keeps the day they were
 * first written down, so the list shows how long each has waited.
 */
export function useCarry(date: string | null, mode: 'ask' | 'auto') {
  const T = useT();
  const from = date ? addDays(date, -7) : '0000-00-00', to = date ? addDays(date, -1) : '0000-00-00';
  const { docs } = useRange<DayDoc>(`day:${from}`, `day:${to}`);
  const [gone, setGone] = useState(() => { try { return date != null && localStorage.getItem(`sc-carry-${date}`) === 'left'; } catch { return false; } });
  const left: { day: string; tasks: Item[] }[] = [];
  if (date && docs) {
    for (const [k, d] of docs) {
      const open = d.tasks.filter((x) => isOpen(x) && x.text.trim());
      if (open.length) left.push({ day: k.slice(4), tasks: open });
    }
  }
  left.sort((a, b) => (a.day < b.day ? 1 : -1));
  const count = left.reduce((n, x) => n + x.tasks.length, 0);
  const bring = async () => {
    if (!date || !count) return;
    const moving = [...left].reverse().flatMap((x) => x.tasks.map((it) => ({ ...it, since: it.since ?? x.day })));
    const decisions = await decideMoves(moving, T); if (!decisions) return;
    if(decisions.back.length || decisions.deleted.length) await updateKey<InboxDoc>('inbox',emptyInbox,b=>intoLists(b,decisions.back,decisions.deleted).inbox);
    for (const x of left) updateKey<DayDoc>(`day:${x.day}`, emptyDay, (d) => ({ ...d, tasks: d.tasks.filter((it) => !x.tasks.some((t) => t.id === it.id)) }));
    updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => ({ ...d, tasks: [...decisions.moving.filter((t, i, all) => !alreadyOn(d.tasks, t) && !alreadyOn(all.slice(0, i), t)), ...d.tasks] }));
  };
  const auto = mode === 'auto' && count > 0;
  useEffect(() => { if (auto) bring(); }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismiss = () => { try { if (date) localStorage.setItem(`sc-carry-${date}`, 'left'); } catch { /* private mode */ } setGone(true); };
  return { offer: date && count && mode === 'ask' && !gone ? { count, from: left[0].day } : null, bring, dismiss };
}

/**
 * Whether the day's open tasks fit in its free time (Sunsama's workload check): the estimates of tasks not yet on the
 * grid against the time no block takes, from now on for today. Quiet when they fit; a plain warning when they do not.
 */
export function Overload({ day, date, events, floor, isToday, past, gridEnd, occupied, onAddBreak }: {
  day: DayDoc; date: string; events: readonly CalEvent[]; floor: number; isToday: boolean; past: boolean;
  gridEnd: number; occupied: readonly Span[]; onAddBreak: (blocks: Block[]) => void;
}) {
  const now = useDayClock(isToday);
  const T = useT();
  const { settings } = useSettings();
  const col = activeColumn(day);
  const { blocks } = col;
  const { tasks } = day;
  const need = useMemo(() => {
    if (past) return 0;
    const onGrid = new Set(blocks.map(b => b.label.trim().toLocaleLowerCase()));
    const open = tasks.filter(task => !task.done && task.estimate && !onGrid.has(task.text.trim().toLocaleLowerCase()));
    return open.reduce((total, task) => total + (task.estimate ?? 0), 0);
  }, [blocks, past, tasks]);
  const threshold = settings.suggestBreakAfter ?? BREAK_AFTER_DEFAULT;
  const shutdownDone = day.shutdown.done;
  // nothing before this minute is changed: the time already spent today, or before the revision began
  const editFrom = Math.max(floor, now ?? 0, col.from ?? 0);
  const suggestions = useMemo(() => {
    if (past || shutdownDone) return [];
    // a run that is already over is history, not a plan to change
    return longRuns(blocks, threshold, occupied).filter(run => run.end > editFrom).map(run => ({
      run,
      withBreak: insertBreak(blocks, run, SUGGESTED_BREAK_MINUTES, gridEnd, occupied, editFrom),
    }));
  }, [blocks, gridEnd, occupied, past, shutdownDone, threshold, editFrom]);
  if (past) return null;
  const r0 = settings.startHour * 60;
  const r1 = settings.endHour * 60;
  const forecast = now == null ? '' : forecastText(finishForecast({
    date, from: Math.max(now, col.from ?? 0), settings, blocks, tasks, events,
  }), T.forecast, clock);
  const from = Math.max(r0, floor, now ?? 0);
  const busy = unionMinutes(blocks, from, r1); // blocks that overlap take the same minutes once
  const free = Math.max(0, r1 - from - busy);
  const over = need - free;
  return (
    <>
      {need > 0 && <p className={`overload${over > 0 ? ' over' : ''}`} role={over > 0 ? 'status' : undefined}>
        {over > 0 ? T.overloaded(duration(need), duration(free), duration(over)) : T.fits(duration(need), duration(free))} · {T.workBudget(clock(r0), clock(r1))}
      </p>}
      {forecast && <p className="muted"><small>{forecast}</small></p>}
      {suggestions.map(({ run, withBreak }) => (
        <p className="overload day-break-note" key={run.blocks[0].id}>
          <span>{T.focusRun(duration(run.end - run.start), clock(run.start), clock(run.end))}</span>
          {withBreak && <button className="day-break-action" type="button" onClick={() => onAddBreak(withBreak)}>{T.addFocusBreak}</button>}
        </p>
      ))}
    </>
  );
}
