import { SkCard, SkRows, SkText } from '../components/Skeleton';
import { amount } from '../lib/numbers';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { isHabit, planned, habitState } from '../lib/habits';
import { RitualEditor } from '../components/RitualEditor';
import { clearOpenLoops, handoffTasks, saveHandoffToLists, type ListDestination } from '../lib/shutdownHandoff';
import { decideMoves } from '../lib/taskDeferral';
import { isActive } from '../lib/tasks';
import { FocusLog, focusLogHref } from '../components/FocusLog';
import { WorkLedger } from '../components/WorkLedger';
import { useEffect, useRef, useState } from 'react';
import { drawDayCard } from '../lib/daycard';
import { useSettings } from '../App';
import { DocNotice, LoadFailed, SaveStamp } from '../components/Common';
import { addDays, clock, displayWeekDays, fmtDay, longDate, today, toISODate, weekdayLong, displayWeekOf as weekOf } from '../lib/dates';
import { dueIn, emptyBillsDoc, isOverdue, isPaid, paymentCutoff, type BillDue, type BillsDoc } from '../lib/bills';
import { leftOpen, planItems } from '../lib/links';
import { useT } from '../lib/i18n';
import { activeColumn, closeShutdown, effectivePlan, emptyDay, emptyWeek, featureOn, minutesOfKind, type Block, type DayDoc, type Item, type Settings, type WeekDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useDoc } from '../lib/useDoc';
import { placeRepeats } from '../lib/repeat';
import { dayFocus } from '../lib/focus';
import { duration } from '../lib/dates';
import { useCalendar } from '../lib/calendar';
import { finishForecast, forecastText } from '../lib/forecast';
import { activeValues, noteOf, toggleValue, valueKept, valueOfWeek } from '../lib/values';
import '../styles/bills.css';
import '../styles/values.css';

/** The shutdown: close every open loop, then say it — "Schedule shutdown, complete". */
export function Shutdown({ date }: { date: string }) {
  const T = useT();
  const { settings } = useSettings();
  const { value: day, update, status, error, retry } = useDoc<DayDoc>(`day:${date}`, emptyDay);
  const tomorrow = addDays(date, 1);
  const { value: next, update: updateNext, status: nextStatus, retry: retryNext } = useDoc<DayDoc>(`day:${tomorrow}`, emptyDay);
  const { value: week, status: weekStatus, retry: retryWeek } = useDoc<WeekDoc>(`week:${weekOf(date)}`, emptyWeek);
  // a side panel that failed to load offers its own retry; the ritual above stays usable
  const nextFailed = !next && nextStatus === 'error';
  // tomorrow shows its weekly schedule here already, so the first blocks are planned around it
  useEffect(() => {
    if (next && placeRepeats(next, tomorrow, settings.schedule, settings.exceptions)) updateNext((n) => placeRepeats(n, tomorrow, settings.schedule, settings.exceptions) ?? n);
  }, [next != null, tomorrow, settings.schedule, settings.exceptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState(location.hash === "#s-ritual");
  useEffect(() => { const reveal=()=>{if(location.hash === '#s-ritual') setEditing(true);};window.addEventListener('hashchange',reveal);window.addEventListener('popstate',reveal);return ()=>{window.removeEventListener('hashchange',reveal);window.removeEventListener('popstate',reveal);}; }, []);
  const [confirmClose, setConfirmClose] = useState(false);
  const [mode, setMode] = useState('tomorrow');
  const [chosenDate, setChosenDate] = useState('');
  const [weekTask, setWeekTask] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const [failedMove, setFailedMove] = useState<(() => void) | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const busy = useRef(false);
  const openPanel = useRef<HTMLElement>(null);
  const pendingFocus = useRef<string[] | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const triageDisabled = moving || failedMove !== null;
  const target = mode === 'tomorrow' ? tomorrow : chosenDate;
  // a closed day keeps the steps it was closed with; an open day (or one closed before snapshots) follows the settings
  const steps = day?.shutdown.done && day.shutdown.ritual?.length ? day.shutdown.ritual : settings.ritual;
  const doneSteps = day ? steps.filter((s) => day.shutdown.steps[s.id]).length : 0;
  const now = today();
  const isToday = date === now;
  const weekValue = valueOfWeek(settings, weekOf(date)), values = activeValues(settings).sort((a, b) => Number(b === weekValue) - Number(a === weekValue));
  const at = day?.shutdown.at ? new Date(day.shutdown.at) : null;
  const reviewDue = (t: Item) => !!t.waiting && !!t.review && t.review < now;
  const repeatedlyDeferred = (t: Item) => (t.deferCount ?? 0) >= 3;
  const reviewRank = (t: Item) => repeatedlyDeferred(t) ? 2 : Number(reviewDue(t));
  const dayOpenTasks = day?.tasks.filter(isActive) ?? [];
  const openTasks = [...dayOpenTasks].sort((a, b) => reviewRank(b) - reviewRank(a)
    || Number(b.id === day?.keyTaskId) - Number(a.id === day?.keyTaskId));
  const laterThisWeek = displayWeekDays(weekOf(date)).filter(d => d > date);
  const openWeek = leftOpen(`week:${weekOf(date)}`, week).map((x) => x.item);
  const nextBlocks = next ? activeColumn(next).blocks : [];

  const setStep = (id: string, v: boolean) => update((d) => ({ ...d, shutdown: { ...d.shutdown, steps: { ...d.shutdown.steps, [id]: v } } }));
  const complete = (v: boolean) => update((d) => ({ ...d, shutdown: closeShutdown(d.shutdown, v, settings.ritual) }));

  useEffect(() => {
    if (moving || !pendingFocus.current) return;
    const candidates = pendingFocus.current;
    pendingFocus.current = null;
    if (failedMove) {
      retryButton.current?.focus();
      return;
    }
    const rows = Array.from(openPanel.current?.querySelectorAll<HTMLElement>('[data-loop-id]') ?? []);
    const next = candidates.map(id => rows.find(row => row.dataset.loopId === id)).find(Boolean);
    const focus = next?.querySelector<HTMLElement>('button:not(:disabled)')
      ?? openPanel.current?.querySelector<HTMLElement>('#open-h');
    focus?.focus();
  }, [moving, failedMove]);

  async function resolveTasks(ids: string[], saveDestination: () => Promise<string[] | null>, saved?: string[], focusAfter?: string[]) {
    if (busy.current) return;
    const order = openTasks.map(task => task.id);
    const last = order.findLastIndex(id => ids.includes(id));
    const candidates = focusAfter ?? [...order.slice(last + 1), ...order.slice(0, last).reverse()].filter(id => !ids.includes(id));
    busy.current = true; setMoving(true);
    setFailedMove(null);
    setAnnouncement('');
    let destinations = saved;
    try {
      destinations = destinations ?? (await saveDestination()) ?? undefined;
      if (!destinations) return;
      await clearOpenLoops(date, ids);
      setSelectedIds(current => current.filter(id => !ids.includes(id)));
      setWeekTask(current => current && ids.includes(current) ? null : current);
      setAnnouncement(destinations.join(' · '));
      if (openPanel.current?.contains(document.activeElement) || document.activeElement === document.body) pendingFocus.current = candidates;
    } catch {
      if (openPanel.current?.contains(document.activeElement) || document.activeElement === document.body) pendingFocus.current = candidates;
      setFailedMove(() => () => { void resolveTasks(ids, saveDestination, destinations, candidates); });
    } finally { busy.current = false; setMoving(false); }
  }

  function destinationText(task: Item, destination: string) {
    const state = task.cancelled ? T.tkCancelled : task.done ? T.tkViews.completed
      : task.waiting ? T.tkWaiting : task.someday ? T.tkViews.someday : T.bento.tasksOpenLabel;
    return T.tkMovedTo(task.text, state === destination ? destination : `${destination} · ${state}`);
  }

  function moveTasks(selected: Item[], destination: string) {
    if (!selected.length || destination <= date) return;
    const ids = selected.map(t => t.id);
    let result: Awaited<ReturnType<typeof decideMoves>>;
    let lists: Awaited<ReturnType<typeof saveHandoffToLists>>;
    return resolveTasks(ids, async () => {
      result ??= await decideMoves(selected, T);
      if (!result) return null;
      lists ??= await saveHandoffToLists(result.back, result.deleted);
      const dated = await handoffTasks(date, destination, result.moving);
      return [
        ...lists.map(({ task, listName }) => destinationText(task, listName ?? T.tkInbox)),
        ...dated.map(task => destinationText(task, longDate(destination))),
        ...result.deleted.map(task => T.tkMovedTo(task.text, T.tkTrash)),
      ];
    });
  }

  function resolveToList(task: Item, destination: ListDestination) {
    return resolveTasks([task.id], async () => {
      const saved = await saveHandoffToLists([task], [], destination);
      return saved.map(({ task: item, listName }) => destinationText(item,
        destination === 'someday' ? T.tkViews.someday : listName ?? T.tkInbox));
    });
  }

  return (
    <div className="shutdown-screen">
      {confirmClose && <ConfirmDialog className="shutdown-confirm" title={T.shutdownAsk(steps.length - doneSteps)}
        cancelText={T.shutdownBack} confirmText={T.shutdownYes} onClose={accepted => {
          if (accepted) complete(true);
          setConfirmClose(false);
        }} />}
      <div className="title-row">
        <div>
          <h1>{T.shutdownTitle(isToday ? null : longDate(date))}</h1>
          <p className="sub num">
            {day?.shutdown.done
              ? T.completeSub(at ? clock(at.getHours() * 60 + at.getMinutes()) : null, weekdayLong(tomorrow))
              : day ? T.stepsDone(doneSteps, steps.length, openTasks.length) : <SkText w={200} />}
          </p>
        </div>
        <div className="title-actions">
          <SaveStamp status={status} />
          <a className="btn" href={`/day/${date}`} onClick={onLinkClick}>{isToday ? T.backToToday : T.openTheDay}</a>
        </div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />

      {!day && status === 'loading' && (
        <div className="kpis shutdown-summary" style={{ marginBottom: 'var(--gap)' }} aria-busy="true">
          {[...settings.metrics.filter((m) => !m.archived).slice(0, 4).map((m) => m.name), T.tasksDoneKpi].map((name, i) => <div className="kpi" key={i}>
            <div className="kpi-label">{name}</div><div className="kpi-value"><SkText w={44} i={i} /></div><div className="delta"><SkText w={64} i={i} /></div>
          </div>)}
        </div>
      )}
      {day && (
        <div className="kpis shutdown-summary num" style={{ marginBottom: 'var(--gap)' }} aria-label={T.dayInNumbers}>
          {settings.metrics.filter((m) => !m.archived).slice(0, 4).map((m) => {
            const v = day.metrics[m.id];
            return (
              <div className="kpi" key={m.id}>
                <div className="kpi-label">{m.name}</div>
                <div className="kpi-value">{m.kind === 'check' ? (v === true ? T.yes : v === false ? T.no : <span className="muted">—</span>)
                  : typeof v === 'number' ? <>{amount(v)}<small>{m.unit}</small></> : <span className="muted">—</span>}</div>
                <div className="delta">{m.kind === 'number' && m.target != null ? T.targetLower(amount(m.target, m.unit)) : m.kind === 'check' ? T.todayLower : ' '}</div>
              </div>
            );
          })}
          <div className="kpi">
            <div className="kpi-label">{T.tasksDoneKpi}</div>
            <div className="kpi-value">{day.tasks.filter((x) => x.done).length}<small>/ {day.tasks.length}</small></div>
          </div>
        </div>
      )}

      <div className="grid top shutdown-grid">
        <section className="panel span-7 fill" aria-labelledby="rit-h">
          <header><h2 id="rit-h">{T.theRitual}</h2><button className="btn ghost" type="button" aria-expanded={editing} aria-controls="ritual-editor" onClick={() => setEditing(!editing)}>{T.editSteps}</button></header>
          {editing && <div id="ritual-editor"><RitualEditor /></div>}
          {!day ? <SkRows n={Math.max(3, settings.ritual.length)} check /> : (
            <>
              <div className="ritual">
                {steps.length === 0 && <div className="empty">{T.noSteps}</div>}
                {steps.map((s) => (
                  <div key={s.id}>
                    <label className={`ritual-step${day.shutdown.steps[s.id] ? ' done' : ''}`}>
                      <input type="checkbox" className="check lg" checked={!!day.shutdown.steps[s.id]} onChange={(e) => setStep(s.id, e.target.checked)} />
                      <span>{s.text}</span>
                    </label>
                    {s.id === 'tomorrow' && <Tomorrow date={tomorrow} next={next} blocks={nextBlocks} failed={nextFailed} retry={retryNext} />}
                  </div>
                ))}
              </div>
              {featureOn(settings, 'values') && values.length > 0 && <section className="vl-today" aria-labelledby="vl-h">
                <header><h3 id="vl-h">{isToday ? T.values.today : T.values.thatDay}</h3><a className="card-link" href={`/values/${weekOf(date)}`} onClick={onLinkClick}>{T.values.open}</a></header>
                <div>{values.map((v) => <label key={v.id} className={v === weekValue ? 'vl-first' : undefined}><input type="checkbox" className="check" checked={valueKept(day, v.id)} onChange={() => update((d) => toggleValue(d, v.id))} />{v === weekValue ? <span><b>{v.name}</b><small>{T.values.thisWeek}{noteOf(v, T.values) && ` · ${noteOf(v, T.values)}`}</small></span> : <span>{v.name}</span>}</label>)}</div>
              </section>}
              <div className="ritual-foot">
                {day.shutdown.done ? (
                  <>
                    <span className="complete-stamp"><input type="checkbox" className="check lg" checked readOnly tabIndex={-1} aria-hidden="true" />{T.shutdownComplete}</span>
                    <button type="button" className="btn ghost" onClick={() => complete(false)}>{T.reopen}</button>
                  </>
                ) : (
                  <>
                    <span className="muted">{doneSteps < steps.length ? T.stepsLeft(steps.length - doneSteps) : T.allClosed}</span>
                    <button type="button" className="btn primary" onClick={() => steps.length > doneSteps ? setConfirmClose(true) : complete(true)}>{T.scheduleShutdown}</button>
                  </>
                )}
              </div>
            </>
          )}
        </section>

        {day?.shutdown.done && <DayCard date={date} day={day} settings={settings} />}

        <div className="stack span-5 shutdown-summary-panels">
          <div className="stack">
          <section className="panel" aria-labelledby="open-h" ref={openPanel}>
            <header>
              <h2 id="open-h" tabIndex={-1}>{T.stillOpen}</h2>
              {day && <span className="muted num" role="status">{T.openLoopCount(openTasks.length)}</span>}
            </header>
            <div className="muted" aria-live="polite">{announcement}</div>
            {failedMove && <div role="alert">
              <p className="muted">{T.openLoopMoveFailed}</p>
              <button type="button" className="btn" onClick={failedMove} ref={retryButton}>{T.retry}</button>
            </div>}
            {!day ? <SkRows n={3} check /> : openTasks.length ? (
              <div>
                {openTasks.map(t => <div className="open-loop" key={t.id} data-loop-id={t.id}>
                  <label className={`carry${t.id === day.keyTaskId ? ' key-task-selected' : ''}`} title={t.id === day.keyTaskId ? T.keyTask : undefined}>
                    <input type="checkbox" className="check" checked={selectedIds.includes(t.id)} onChange={e => setSelectedIds(ids => e.target.checked ? [...ids, t.id] : ids.filter(id => id !== t.id))} />
                    <span>{t.text}</span>
                    {repeatedlyDeferred(t) && <span className="open-loop-marker">{T.openLoopDeferred}</span>}
                    {reviewDue(t) && <span className="open-loop-marker">{T.openLoopReviewDue}</span>}
                  </label>
                  <div className="open-loop-actions" role="group" aria-label={t.text}>
                    <button type="button" className="btn" disabled={triageDisabled} onClick={() => moveTasks([t], tomorrow)}>{T.handoffTomorrow}</button>
                    <button type="button" className="btn" disabled={triageDisabled || !laterThisWeek.length} aria-expanded={weekTask === t.id} onClick={() => setWeekTask(weekTask === t.id ? null : t.id)}>{T.openLoopLaterThisWeek}</button>
                    <button type="button" className="btn" disabled={triageDisabled} onClick={() => resolveToList(t, 'list')}>{T.openLoopTaskList}</button>
                    <button type="button" className="btn" disabled={triageDisabled} onClick={() => resolveToList(t, 'someday')}>{T.tkViews.someday}</button>
                    <button type="button" className="btn" disabled={triageDisabled} onClick={() => resolveToList(t, 'drop')}>{T.openLoopDrop}</button>
                    {weekTask === t.id && <select className="input" aria-label={T.handoffTarget} disabled={triageDisabled} value="" onChange={e => moveTasks([t], e.target.value)}>
                      <option value="" disabled>{T.handoffDate}</option>
                      {laterThisWeek.map(d => <option key={d} value={d}>{longDate(d)}</option>)}
                    </select>}
                  </div>
                </div>)}
                <div className="field handoff-actions">
                  <button type="button" className="btn primary" disabled={triageDisabled || !target || target <= date || !openTasks.some(t => selectedIds.includes(t.id))} onClick={() => moveTasks(dayOpenTasks.filter(t => selectedIds.includes(t.id)), target)}>{T.moveTo(target ? longDate(target) : T.handoffDate)}</button>
                  <button type="button" className="btn" aria-expanded={mode === 'date'} onClick={() => setMode(mode === 'date' ? 'tomorrow' : 'date')}>{T.handoffDate}</button>
                  {mode === 'date' && <input type="date" className="input num" aria-label={T.handoffTarget} min={tomorrow} value={chosenDate} onChange={e => setChosenDate(e.target.value)} />}
                </div>
              </div>
            ) : <div className="empty">{T.noOpenLoops}</div>}
            {day && featureOn(settings, 'bills') && <ShutdownBills />}
          </section>

          {!steps.some((x) => x.id === 'tomorrow') && (
            <section className="panel" aria-labelledby="tom-h">
              <header><h2 id="tom-h">{T.firstBlocks(weekdayLong(tomorrow))}</h2></header>
              <Tomorrow date={tomorrow} next={next} blocks={nextBlocks} failed={nextFailed} retry={retryNext} />
            </section>
          )}

          <section className="panel" aria-labelledby="wk-h">
            <header>
              <h2 id="wk-h">{T.leftInWeek}</h2>
              <a className="card-link" href={`/week/${weekOf(date)}`} onClick={onLinkClick}>{T.weeklyPlan}</a>
            </header>
            {!week ? (weekStatus === 'error' ? <LoadFailed retry={retryWeek} /> : <SkRows n={3} />) : openWeek.length ? (
              <div>{openWeek.slice(0, 5).map((i) => <div className="carry" key={i.id}><span>{i.text}</span></div>)}
                {openWeek.length > 5 && <div className="list-foot">{T.andMore(openWeek.length - 5)}</div>}
              </div>
            ) : <div className="empty">{planItems(`week:${weekOf(date)}`, week).length ? T.weekAllDone : T.noWeeklyPlan}</div>}
          </section>
          </div>
          <div className="stack">
          {!day && status === 'loading' && <SkCard><SkRows n={2} end /></SkCard>}
          {day && (
            <section className="panel" aria-labelledby="fo-h">
              <header><h2 id="fo-h" className="focus-heading">{T.focusMetric}{dayFocus(day, settings).manual && <small className="manual-chip">{T.focusManual}</small>}</h2><a className="card-link" style={{ fontWeight: 400 }} href={date < today() ? focusLogHref(date) : '/focus'} onClick={onLinkClick}>{date < today() ? T.focusJournal : T.openFocus}</a></header>
              {(day.focus?.sessions.length ?? 0) === 0 ? <div className="empty">{T.noSessions}</div> : (
                <><FocusLog day={day} date={date} /><p className="focus-line num"><b>{duration(dayFocus(day, settings).minutes)}</b> · {T.focusRow(day.focus!.sessions.length, duration(dayFocus(day, settings).minutes))}</p></>
              )}
              {(minutesOfKind(day, 'deep') > 0 || dayFocus(day, settings).minutes > 0) && <p className="focus-plan muted num">{T.planVsActual(duration(minutesOfKind(day, 'deep')), duration(dayFocus(day, settings).minutes))}</p>}
              <WorkLedger day={day} update={update} />
            </section>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ShutdownBills() {
  const T = useT();
  const { value, update } = useDoc<BillsDoc>('bills', () => emptyBillsDoc(T.locale));
  if (!value) return null;
  const today = toISODate(new Date());
  // Before the payment history cutoff, a missing payment cannot establish that a bill is unpaid.
  const rows = dueIn(value.items, paymentCutoff(today), addDays(today, 1)).filter(due => !isPaid(due, today));
  if (!rows.length) return null;
  const format = new Intl.NumberFormat(T.locale, { style: 'currency', currency: value.currency }).format;

  function markPaid({ bill, date }: BillDue) {
    void update(doc => ({ ...doc, items: doc.items.map(item => item.id === bill.id && !item.paid.includes(date)
      ? { ...item, paid: [...item.paid, date] }
      : item) }));
  }

  return <section className="shutdown-bills" aria-labelledby="shutdown-bills-heading">
    <div className="shutdown-bills-heading">
      <h3 id="shutdown-bills-heading">{T.nav.bills}</h3>
      <a className="btn ghost sm" href="/bills" onClick={onLinkClick}>{T.bills.all}</a>
    </div>
    <ul className="shutdown-bills-list">
      {rows.map(due => {
        const { bill, date } = due;
        const dueDate = fmtDay(date, { month: 'short', day: 'numeric', ...(date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });
        return <li key={`${bill.id}:${date}`}>
          <div>
            <span>{bill.name}</span>
            <small className="muted num">{format(bill.amount)} · <time className={isOverdue(due, today) ? 'bills-overdue' : undefined} dateTime={date}>{dueDate}</time></small>
          </div>
          <button className="btn ghost sm" type="button" aria-label={T.bills.markPaidFor(bill.name, dueDate)} onClick={() => markPaid(due)}>{T.bills.markPaid}</button>
        </li>;
      })}
    </ul>
  </section>;
}

function Tomorrow({ date, next, blocks, failed, retry }: { date: string; next: DayDoc | null; blocks: Block[]; failed: boolean; retry: () => void }) {
  const T = useT();
  const { settings } = useSettings();
  const calendar = useCalendar(date, date);
  if (!next && failed) return <LoadFailed retry={retry} />;
  if (!next) return <SkRows n={2} className="tomorrow" />;
  const forecast = forecastText(finishForecast({
    date, from: Math.max(settings.startHour * 60, activeColumn(next).from ?? 0), settings,
    blocks, tasks: next.tasks, events: calendar?.days[date],
  }), T.forecast, clock);
  return (
    <div className="tomorrow">
      {blocks.length ? (
        <div className="mini-blocks">
          {blocks.slice(0, 4).map((b) => (
            <div className="mini-block" key={b.id}><span className="t">{clock(b.start)}–{clock(b.end)}</span><span>{b.label || T.untitled}</span></div>
          ))}
        </div>
      ) : <div className="empty">{T.nothingBlockedFor(longDate(date))}</div>}
      {forecast && <p className="muted"><small>{forecast}</small></p>}
      <a className="card-link" href={`/day/${date}`} onClick={onLinkClick}>{T.planDay(longDate(date))}</a>
    </div>
  );
}

/** The finished day as a picture (lib/daycard.ts): made when the day is closed, to save or share. */
function DayCard({ date, day, settings }: { date: string; day: DayDoc; settings: Settings }) {
  const T = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const at = day.shutdown.at ? new Date(day.shutdown.at) : null;
  const key = JSON.stringify([date, day.columns, day.tasks.map((t) => t.done), day.metrics, day.focus?.sessions.length, day.shutdown.at, T.locale]);
  useEffect(() => {
    let live = true;
    const c = canvas.current;
    if (!c) return;
    // a skipped day is neither done nor missed; weekly and monthly quotas need other days' records, which this screen does not load, so they stay listed
    const checks = settings.metrics.filter((m) => isHabit(m) && !m.archived && planned(m,date) && habitState(m,day,date) !== 'skipped');
    drawDayCard(c, {
      title: longDate(date), brand: 'Shutdown Complete', clock,
      blocks: effectivePlan(day).map((b) => ({ start: b.start, end: b.end, label: b.label || T.untitledBlock, kind: b.kind })),
      stats: [
        { label: T.focusMetric, value: duration(dayFocus(day, settings).minutes) },
        { label: T.kinds.deep.name, value: duration(minutesOfKind(day, 'deep')) },
        { label: T.tasks, value: T.of(day.tasks.filter((x) => x.done).length, day.tasks.length) },
      ],
      habits: checks.map((m) => ({ name: m.name, done: habitState(m,day,date) === 'done' })),
      shutdown: `${T.shutdownComplete}${at ? ` · ${clock(at.getHours() * 60 + at.getMinutes())}` : ''}`,
    }).then(() => c.toBlob((b) => {
      if (!live || !b) return;
      setFile(new File([b], `shutdown-${date}.png`, { type: 'image/png' }));
      setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(b); });
    }, 'image/png'));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  return (
    <section className="panel span-12 day-card" aria-labelledby="card-h">
      <header><h2 id="card-h">{T.cardTitle}</h2><span className="meta">{T.cardAbout}</span></header>
      <canvas ref={canvas} hidden />
      <div className="card-body">
        {url ? <img src={url} alt={T.cardAlt(longDate(date))} width={1080} height={1350} /> : <div className="skeleton card-skel" />}
        <div className="card-actions">
          {url && <a className="btn primary" href={url} download={`shutdown-${date}.png`}>{T.cardSave}</a>}
          {canShare && <button type="button" className="btn" onClick={() => navigator.share({ files: [file!], title: longDate(date) }).catch(() => {})}>{T.cardShare}</button>}
        </div>
      </div>
    </section>
  );
}
