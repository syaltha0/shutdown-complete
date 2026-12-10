import { ConfirmDialog } from '../components/ConfirmDialog';
import { isHabit, planned, habitState } from '../lib/habits';
import { RitualEditor } from '../components/RitualEditor';
import { handoffTasks } from '../lib/shutdownHandoff';
import { decideMoves } from '../lib/taskDeferral';
import { emptyInbox, type InboxDoc } from '../lib/model';
import { updateKey } from '../lib/useDoc';
import { FocusLog, focusLogHref } from '../components/FocusLog';
import { useEffect, useRef, useState } from 'react';
import { drawDayCard } from '../lib/daycard';
import { useSettings } from '../App';
import { DocNotice, LoadFailed, SaveStamp } from '../components/Common';
import { addDays, clock, longDate, today, weekdayLong, displayWeekOf as weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { activeColumn, closeShutdown, effectivePlan, emptyDay, emptyWeek, minutesOfKind, type Block, type DayDoc, type Settings, type WeekDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useDoc } from '../lib/useDoc';
import { placeRepeats } from '../lib/repeat';
import { dayFocus } from '../lib/focus';
import { duration } from '../lib/dates';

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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const busy = useRef(false);
  const target = mode === 'tomorrow' ? tomorrow : chosenDate;
  // a closed day keeps the steps it was closed with; an open day (or one closed before snapshots) follows the settings
  const steps = day?.shutdown.done && day.shutdown.ritual?.length ? day.shutdown.ritual : settings.ritual;
  const doneSteps = day ? steps.filter((s) => day.shutdown.steps[s.id]).length : 0;
  const isToday = date === today();
  const at = day?.shutdown.at ? new Date(day.shutdown.at) : null;
  const openTasks = day?.tasks.filter((t) => !t.done).sort((a, b) => Number(b.id === day.keyTaskId) - Number(a.id === day.keyTaskId)) ?? [];
  const openWeek = week?.items.filter((i) => !i.done) ?? [];
  const nextBlocks = next ? activeColumn(next).blocks : [];

  const setStep = (id: string, v: boolean) => update((d) => ({ ...d, shutdown: { ...d.shutdown, steps: { ...d.shutdown.steps, [id]: v } } }));
  const complete = (v: boolean) => update((d) => ({ ...d, shutdown: closeShutdown(d.shutdown, v, settings.ritual) }));

  async function moveTasks() {
    if (!day || !target || target <= date || busy.current) return;
    busy.current = true; setMoving(true);
    try {
      const selected = day.tasks.filter(t => !t.done && selectedIds.includes(t.id));
      const result = await decideMoves(selected, T);
      if (!result) return;
      if (result.back.length || result.deleted.length) await updateKey<InboxDoc>('inbox', emptyInbox, b => ({ ...b,
        items: [...b.items, ...result.back.filter(t => !b.items.some(x => x.id === t.id))],
        trash: [...(b.trash ?? []), ...result.deleted.filter(t => !(b.trash ?? []).some(x => x.item.id === t.id)).map(item => ({ item, deletedAt: new Date().toISOString() }))],
      }));
      await handoffTasks(date, target, result.moving, selected.map(t => t.id));
    } finally { busy.current = false; setMoving(false); }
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
              : day ? T.stepsDone(doneSteps, steps.length, openTasks.length) : ' '}
          </p>
        </div>
        <div className="title-actions">
          <SaveStamp status={status} />
          <a className="btn" href={`/day/${date}`} onClick={onLinkClick}>{isToday ? T.backToToday : T.openTheDay}</a>
        </div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />

      {day && (
        <div className="kpis shutdown-summary num" style={{ marginBottom: 'var(--gap)' }} aria-label={T.dayInNumbers}>
          {settings.metrics.slice(0, 4).map((m) => {
            const v = day.metrics[m.id];
            return (
              <div className="kpi" key={m.id}>
                <div className="kpi-label">{m.name}</div>
                <div className="kpi-value">{m.kind === 'check' ? (v === true ? T.yes : v === false ? T.no : <span className="muted">—</span>)
                  : typeof v === 'number' ? <>{v}<small>{m.unit}</small></> : <span className="muted">—</span>}</div>
                <div className="delta">{m.kind === 'number' && m.target != null ? T.targetLower(`${m.target} ${m.unit}`.trim()) : m.kind === 'check' ? T.todayLower : ' '}</div>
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
          {!day ? <div className="skeleton" style={{ height: 260 }} /> : (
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
          <section className="panel" aria-labelledby="open-h">
            <header>
              <h2 id="open-h">{T.stillOpen}</h2>
            </header>
            {!day ? <div className="skeleton" style={{ height: 88 }} /> : openTasks.length ? (
              <div>
                {openTasks.map(t => <label className={`carry${t.id === day.keyTaskId ? " key-task-selected" : ""}`} title={t.id === day.keyTaskId ? T.keyTask : undefined} key={t.id}>
                  <input type="checkbox" className="check" checked={selectedIds.includes(t.id)} onChange={e => setSelectedIds(ids => e.target.checked ? [...ids, t.id] : ids.filter(id => id !== t.id))} />
                  <span>{t.text}</span>
                </label>)}
                <div className="field handoff-actions">
                  <button type="button" className="btn primary" disabled={moving || !target || target <= date || !openTasks.some(t => selectedIds.includes(t.id))} onClick={moveTasks}>{T.moveTo(target ? longDate(target) : T.handoffDate)}</button>
                  <button type="button" className="btn" aria-expanded={mode === 'date'} onClick={() => setMode(mode === 'date' ? 'tomorrow' : 'date')}>{T.handoffDate}</button>
                  {mode === 'date' && <input type="date" className="input num" aria-label={T.handoffTarget} min={tomorrow} value={chosenDate} onChange={e => setChosenDate(e.target.value)} />}
                </div>
              </div>
            ) : <div className="empty">{T.allTasksDone}</div>}
          </section>

          {!steps.some((x) => x.id === 'tomorrow') && (
            <section className="panel" aria-labelledby="tom-h">
              <header><h2 id="tom-h">{T.firstBlocks(weekdayLong(tomorrow))}</h2></header>
              <Tomorrow date={tomorrow} next={next} blocks={nextBlocks} failed={nextFailed} retry={retryNext} />
            </section>
          )}

          {day && (
            <section className="panel" aria-labelledby="fo-h">
              <header><h2 id="fo-h" className="focus-heading">{T.focusMetric}{dayFocus(day, settings).manual && <small className="manual-chip">{T.focusManual}</small>}</h2><a className="card-link" style={{ fontWeight: 400 }} href={date < today() ? focusLogHref(date) : '/focus'} onClick={onLinkClick}>{date < today() ? T.focusJournal : T.openFocus}</a></header>
              {(day.focus?.sessions.length ?? 0) === 0 ? <div className="empty">{T.noSessions}</div> : (
                <><FocusLog day={day} date={date} /><p className="focus-line num"><b>{duration(dayFocus(day, settings).minutes)}</b> · {T.focusRow(day.focus!.sessions.length, duration(dayFocus(day, settings).minutes))}</p></>
              )}
              {(minutesOfKind(day, 'deep') > 0 || dayFocus(day, settings).minutes > 0) && <p className="focus-plan muted num">{T.planVsActual(duration(minutesOfKind(day, 'deep')), duration(dayFocus(day, settings).minutes))}</p>}
            </section>
          )}

          <section className="panel" aria-labelledby="wk-h">
            <header>
              <h2 id="wk-h">{T.leftInWeek}</h2>
              <a className="card-link" href={`/week/${weekOf(date)}`} onClick={onLinkClick}>{T.weeklyPlan}</a>
            </header>
            {!week ? (weekStatus === 'error' ? <LoadFailed retry={retryWeek} /> : <div className="skeleton" style={{ height: 88 }} />) : openWeek.length ? (
              <div>{openWeek.slice(0, 5).map((i) => <div className="carry" key={i.id}><span>{i.text}</span></div>)}
                {openWeek.length > 5 && <div className="list-foot">{T.andMore(openWeek.length - 5)}</div>}
              </div>
            ) : <div className="empty">{week.items.length ? T.weekAllDone : T.noWeeklyPlan}</div>}
          </section>
        </div>
      </div>
    </div>
  );
}

function Tomorrow({ date, next, blocks, failed, retry }: { date: string; next: DayDoc | null; blocks: Block[]; failed: boolean; retry: () => void }) {
  const T = useT();
  if (!next && failed) return <LoadFailed retry={retry} />;
  if (!next) return <div className="skeleton tomorrow" style={{ height: 88 }} />;
  return (
    <div className="tomorrow">
      {blocks.length ? (
        <div className="mini-blocks">
          {blocks.slice(0, 4).map((b) => (
            <div className="mini-block" key={b.id}><span className="t">{clock(b.start)}–{clock(b.end)}</span><span>{b.label || T.untitled}</span></div>
          ))}
        </div>
      ) : <div className="empty">{T.nothingBlockedFor(longDate(date))}</div>}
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
