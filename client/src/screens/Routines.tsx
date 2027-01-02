import { SkCard, SkRows } from '../components/Skeleton';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { FirstUse } from '../components/FirstUse';
import { RoutineSample } from '../components/firstUseSamples';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DocNotice } from '../components/Common';
import { IconCaret, IconGrip, IconOk, IconPlus, IconTrash } from '../components/Icons';
import { OverlayDialog } from '../components/OverlayDialog';
import { DayChips } from '../components/TemplatesDialog';
import { addDays, clockText, displayWeekDays, displayWeekOf, fmtDay, getDayStart, nowMinutes, today } from '../lib/dates';
import { addBlock } from '../lib/dayEdit';
import { mmss } from '../lib/focus';
import { useT } from '../lib/i18n';
import { emptyDay, uid } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { completeRoutine, emptyRoutines, moveStep, removeRoutine, routineMinutes, trimRoutineLog, type Routine, type Step } from '../lib/routines';
import { weekdayIndex, weekdayNames } from '../lib/templates';
import { useDoc } from '../lib/useDoc';
import { useListMotion } from '../lib/motion';
import { onPlanningScale } from '../../../server/src/planday.mjs';
import '../styles/routines.css';

const blankStep = (): Step => ({ id: uid(), text: '' });
const runFromUrl = () => new URLSearchParams(location.search).get('run');

export function Routines() {
  const T = useT();
  const R = T.routines;
  const { value, update, retry, status } = useDoc('routines', emptyRoutines);
  const [editor, setEditor] = useState<{ routine: Routine; existing: boolean } | null>(null);
  const [runId, setRunId] = useState(runFromUrl);
  const [notice, setNotice] = useState<{ message: string; day: string } | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const day = today();
  const dayPlan = useDoc(`day:${day}`, emptyDay);
  const running = value?.routines.find(routine => routine.id === runId && routine.steps.length);
  const week = displayWeekDays(displayWeekOf(day));
  const recent = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));
  const weekdays = weekdayNames();
  // the screen's question: which routines are planned today, in their order, and which are done
  const planned = (routine: Routine, date: string) => !routine.days?.length || routine.days.includes(weekdayIndex(date));
  const todays = (value?.routines ?? []).filter(routine => routine.steps.length && routine.days?.includes(weekdayIndex(day)))
    .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
  const doneToday = (routine: Routine) => value?.log?.[day]?.includes(routine.id) ?? false;
  const minuteNow = nowMinutes();
  const late = (routine: Routine) => {
    if (!routine.time) return false;
    const [h, m] = routine.time.split(':').map(Number);
    return h * 60 + m + 60 <= minuteNow;
  };
  const nextId = todays.find(routine => !doneToday(routine) && !late(routine))?.id;
  const stateOf = (routine: Routine) => doneToday(routine) ? 'done' : routine.id === nextId ? 'next' : late(routine) ? 'late' : 'later';

  useEffect(() => {
    const sync = () => setRunId(runFromUrl());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  function closeRun() {
    const url = new URL(location.href);
    if (url.searchParams.has('run')) {
      url.searchParams.delete('run');
      history.replaceState(history.state, '', url);
    }
    setRunId(null);
  }

  async function addToToday(routine: Routine) {
    const now = nowMinutes();
    const time = routine.time?.split(':').map(Number);
    const suggestedStart = time && onPlanningScale(time[0] * 60 + time[1], getDayStart());
    const block = { id: uid(), label: routine.name, note: '', kind: 'personal' as const };
    let overlaps = false;
    await dayPlan.update(doc => {
      const added = addBlock(doc, block, { now, minutes: routineMinutes(routine), suggestedStart });
      overlaps = added.overlaps;
      return added.day;
    });
    setNotice({ message: overlaps ? R.addedOverlap : R.addedToToday, day });
  }

  function create() {
    setEditor({ routine: { id: uid(), name: '', steps: [blankStep()] }, existing: false });
  }

  function save(routine: Routine, existing: boolean) {
    void update(doc => ({
      routines: existing
        ? doc.routines.map(item => item.id === routine.id ? routine : item)
        : [...doc.routines, routine],
      log: trimRoutineLog(doc.log, today()),
    }));
    setEditor(null);
  }

  async function remove(id: string) {
    setEditor(null);
    await update(doc => removeRoutine(doc, id, today()));
    newButton.current?.focus();
  }

  return <div className="routines-screen">
    <div className="title-row">
      <h1>{R.title}</h1>
      <button ref={newButton} type="button" className="btn primary sm" disabled={!value} onClick={create}>
        <IconPlus />{R.newRoutine}
      </button>
    </div>
    <DocNotice status={dayPlan.status} error={dayPlan.error} retry={dayPlan.retry} />
    {notice && <div className="notice routine-plan-notice" role="status">
      <span>{notice.message}</span>{' '}
      <a href={`/day/${notice.day}`} onClick={onLinkClick}>{R.viewToday}</a>
    </div>}
    {!value && (status === 'error'
      ? <div className="notice error">{R.loadError} <button type="button" className="btn sm" onClick={retry}>{T.retry}</button></div>
      : <div className="sk-page sk-pair"><span className="sr-only" role="status">{R.loading}</span><SkCard><SkRows n={5} two end /></SkCard><SkCard><SkRows n={4} check /></SkCard></div>)}
    {value && (value.routines.length === 0 ? (
      <FirstUse title={T.firstUse.routines.title} text={R.empty}
        starters={R.templates.map(template => ({
          label: template.name, detail: template.steps.map(step => step.text).join(' · '),
          onPick: () => save({ id: uid(), name: template.name, steps: template.steps.map(step => ({ ...step, id: uid() })) }, false),
        }))}
        actions={<button type="button" className="btn" onClick={create}>{R.scratch}</button>}
        sample={<RoutineSample />} />
    ) : (
      <div className="routines-layout">
      <section className="panel routine-today" aria-labelledby="routine-today-title">
        <div className="routine-today-head">
          <h2 id="routine-today-title">{R.todayTitle}</h2>
          {todays.length > 0 && <span className="routine-today-count">{R.todayProgress(todays.filter(doneToday).length, todays.length)}</span>}
        </div>
        {todays.length ? <ol className="routine-today-list">
          {todays.map(routine => {
            const state = stateOf(routine);
            return <li key={routine.id} data-state={state}>
              <span className="routine-today-time">{routine.time ? clockText(routine.time) : R.todayAnytime}</span>
              <span className="routine-today-name"><b>{routine.name}</b><small>{R.todayStates[state]} · {R.totalMinutes(routineMinutes(routine))}</small></span>
              {state === 'done'
                ? <span className="routine-today-done" aria-hidden="true"><IconOk /></span>
                : <button type="button" className={`btn sm ${state === 'next' ? 'primary' : 'ghost'}`} aria-label={R.startNamed(routine.name)}
                  onClick={() => setRunId(routine.id)}>{R.start}</button>}
            </li>;
          })}
        </ol> : <p className="routine-today-none">{R.todayNone}</p>}
      </section>
      <ul className="routines-list">
        {value.routines.map(routine => {
          const done = (date: string) => value.log?.[date]?.includes(routine.id) ?? false;
          const suggestions = weekdays.filter((_, i) => routine.days?.includes(i)).join(', ');
          const time = routine.time && clockText(routine.time);
          const summary = [R.stepCount(routine.steps.length), R.totalMinutes(routineMinutes(routine))];
          return <li key={routine.id} className="panel routine-card">
            <div className="routine-card-info">
              <h2>{routine.name}</h2>
              <p className="routine-meta">{summary.join(' · ')}</p>
              {(suggestions || time) && <p className="routine-meta">
                {[suggestions, time].filter(Boolean).join(' · ')}
              </p>}
              {/* its steps in order, so the right routine is picked without opening it */}
              {routine.steps.length > 0 && <ol className="routine-steps-line" aria-label={R.stepsLabel}>
                {routine.steps.map(step => <li key={step.id}>{step.text || R.untitledStep}{step.minutes ? <small> {R.totalMinutes(step.minutes)}</small> : null}</li>)}
              </ol>}
            </div>
            <div className="routine-history">
              <div className="routine-history-label">
                {done(day) && <span className="routine-done"><IconOk />{R.doneToday}</span>}
                <span>{R.thisWeek(week.filter(done).length)}</span>
              </div>
              {/* the last seven days, each under its weekday letter; a day it is not planned for is quieter */}
              <div className="routine-dots" role="group" aria-label={R.lastSeven}>
                {recent.map(date => {
                  const label = R.historyDay(fmtDay(date, { weekday: 'long', day: 'numeric', month: 'short' }), done(date));
                  return <span key={date} className="routine-dot" role="img" aria-label={label} title={label}>
                    <i aria-hidden="true">{fmtDay(date, { weekday: 'narrow' })}</i>
                    <span data-done={done(date)} data-today={date === day} data-planned={planned(routine, date)} />
                  </span>;
                })}
              </div>
            </div>
            <div className="routine-card-actions">
              <button type="button" className="btn ghost sm" disabled={!dayPlan.value}
                onClick={() => void addToToday(routine)}>{R.addToToday}</button>
              <button type="button" className="btn ghost sm" aria-label={R.editRoutine(routine.name)}
                onClick={() => setEditor({ routine, existing: true })}>{R.edit}</button>
              <button type="button" className="btn primary sm" disabled={!routine.steps.length}
                onClick={() => setRunId(routine.id)}>{R.start}</button>
            </div>
          </li>;
        })}
      </ul>
      </div>
    ))}
    {editor && <RoutineEditor initial={editor.routine} existing={editor.existing} onClose={() => setEditor(null)}
      onSave={routine => save(routine, editor.existing)} onDelete={() => void remove(editor.routine.id)} />}
    {running && <RoutineRoom key={running.id} routine={running} onClose={closeRun}
      onComplete={() => void update(doc => completeRoutine(doc, running.id, today()))} />}
  </div>;
}

function RoutineEditor({ initial, existing, onSave, onClose, onDelete }: {
  initial: Routine; existing: boolean; onSave: (routine: Routine) => void; onClose: () => void; onDelete: () => void;
}) {
  const T = useT();
  const R = T.routines;
  const [draft, setDraft] = useState(initial);
  const steps = useRef<HTMLOListElement>(null);
  const animateSteps = useListMotion(steps, draft.steps.map(step => step.id));
  const [confirming, setConfirming] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);
  const focusAfterMove = useRef<HTMLButtonElement | null>(null);
  const valid = draft.name.trim() && draft.steps.length > 0 && draft.steps.every(step => step.text.trim());

  useLayoutEffect(() => {
    focusAfterMove.current?.focus({ preventScroll: true });
    focusAfterMove.current = null;
  }, [draft.steps]);

  function changeStep(id: string, changes: Partial<Step>) {
    setDraft(current => ({ ...current, steps: current.steps.map(step => step.id === id ? { ...step, ...changes } : step) }));
  }

  function move(from: number, to: number, button?: HTMLButtonElement) {
    if (to < 0 || to >= draft.steps.length || from === to) return;
    animateSteps();
    focusAfterMove.current = button ?? null;
    setDraft(current => ({ ...current, steps: moveStep(current.steps, from, to) }));
  }

  function clearDrag() {
    dragged.current = null;
    setDropTarget(null);
  }

  return <>
    <OverlayDialog className="routine-editor" title={existing ? R.editRoutine(initial.name) : R.newRoutine} onClose={onClose}
      form={{ onSubmit: event => {
        event.preventDefault();
        if (valid) onSave({ ...draft, name: draft.name.trim(), steps: draft.steps.map(step => ({ ...step, text: step.text.trim() })) });
      } }}
      footer={<>
        {existing && <button type="button" className="btn ghost sm routine-delete" onClick={() => setConfirming(true)}>{R.deleteRoutine}</button>}
        <button type="button" className="btn ghost sm" onClick={onClose}>{T.cancel}</button>
        <button type="submit" className="btn primary sm" disabled={!valid}>{R.save}</button>
      </>}>
      <label className="routine-field">{R.name}
        <input className="input" value={draft.name} data-overlay-focus onChange={e => {
          const name = e.target.value;
          setDraft(current => ({ ...current, name }));
        }} />
      </label>
      <fieldset className="routine-steps">
        <legend>{R.steps}</legend>
        <ol ref={steps} className="m-list">
          {draft.steps.map((step, i) => (
            <li key={step.id} className="routine-step" data-motion-row={step.id} data-drop={dropTarget === step.id}
              onDragOver={event => {
                if (!dragged.current || dragged.current === step.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTarget(step.id);
              }}
              onDragLeave={event => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                setDropTarget(current => current === step.id ? null : current);
              }}
              onDrop={event => {
                if (!dragged.current) return;
                event.preventDefault();
                move(draft.steps.findIndex(item => item.id === dragged.current), i);
                clearDrag();
              }}>
              <span className="routine-grip" draggable title={R.dragStep(i + 1)} aria-hidden="true"
                onDragStart={event => {
                  dragged.current = step.id;
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', step.id);
                }} onDragEnd={clearDrag}><IconGrip /></span>
              <label className="routine-field">{R.stepText(i + 1)}
                <input className="input" value={step.text} onChange={e => changeStep(step.id, { text: e.target.value })} />
              </label>
              <label className="routine-field">{R.minutes}
                <input className="input" type="number" min="1" inputMode="numeric" aria-label={R.stepMinutes(i + 1)}
                  value={step.minutes ?? ''} onChange={e => changeStep(step.id, { minutes: e.target.valueAsNumber || undefined })} />
              </label>
              <div className="routine-step-actions">
                <button type="button" className="btn ghost sm icon routine-move-up" aria-disabled={i === 0} aria-label={R.moveUp(i + 1)}
                  onClick={e => move(i, i - 1, e.currentTarget)}><IconCaret /></button>
                <button type="button" className="btn ghost sm icon" aria-disabled={i === draft.steps.length - 1} aria-label={R.moveDown(i + 1)}
                  onClick={e => move(i, i + 1, e.currentTarget)}><IconCaret /></button>
                <button type="button" className="btn ghost sm icon" aria-label={R.removeStep(i + 1)}
                  onClick={() => {
                    animateSteps(step.id);
                    setDraft(current => ({ ...current, steps: current.steps.filter(item => item.id !== step.id) }));
                  }}><IconTrash /></button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn ghost sm" onClick={() => {
          const step = blankStep();
          setDraft(current => ({ ...current, steps: [...current.steps, step] }));
        }}><IconPlus />{R.addStep}</button>
      </fieldset>
      <div className="routine-suggestions">
        <fieldset className="routine-field">
          <legend>{R.suggestedDays}</legend>
          <DayChips days={draft.days ?? []} label={R.suggestedDays}
            onChange={days => setDraft(current => ({ ...current, days: days.length ? days : undefined }))} />
        </fieldset>
        <label className="routine-field">{R.suggestedTime}
          <input className="input" type="time" value={draft.time ?? ''} onChange={e => {
            const time = e.target.value || undefined;
            setDraft(current => ({ ...current, time }));
          }} />
        </label>
      </div>
    </OverlayDialog>
    {confirming && <ConfirmDialog className="routine-confirm" danger title={R.deleteRoutine}
      text={R.deletePrompt(initial.name)} confirmText={R.deleteRoutine} cancelText={T.cancel} onClose={accepted => {
        setConfirming(false);
        if (accepted) onDelete();
      }} />}
  </>;
}

function StepTimer({ started, minutes, direction }: { started: number; minutes?: number; direction: '' | 'forward' | 'back' }) {
  const R = useT().routines;
  const [elapsed, setElapsed] = useState(0);
  const target = (minutes ?? 0) * 60;
  useEffect(() => {
    const tick = () => setElapsed(Math.floor(Math.max(0, performance.now() - started) / 1000));
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [started]);
  return <div className="routine-clock" data-step-direction={direction} role="timer">
    <span className="routine-clock-value">{mmss(target ? Math.max(0, target - elapsed) : elapsed)}</span>
    <span className="routine-clock-label">{target ? R.remaining : R.elapsed}</span>
  </div>;
}

function RoutineRoom({ routine: initial, onClose, onComplete }: { routine: Routine; onClose: () => void; onComplete: () => void }) {
  const T = useT();
  const R = T.routines;
  const [routine] = useState(initial);
  const [started] = useState(() => performance.now());
  const [cursor, setCursor] = useState<{ index: number; since: number; direction: '' | 'forward' | 'back' }>({ index: 0, since: started, direction: '' });
  const [total, setTotal] = useState<number | null>(null);
  const heading = useId();
  const primary = useRef<HTMLButtonElement>(null);
  const step = routine.steps[cursor.index];
  const last = cursor.index === routine.steps.length - 1;
  const complete = total !== null;

  function advance() {
    if (complete) {
      onClose();
    } else if (last) {
      setTotal(Math.floor((performance.now() - started) / 1000));
      onComplete();
      primary.current?.focus();
    } else {
      setCursor({ index: cursor.index + 1, since: performance.now(), direction: 'forward' });
    }
  }

  return <OverlayDialog className="routine-room" variant="utility" title={routine.name} onClose={onClose}
    describedBy={heading} onKeyDown={event => {
      if (![' ', 'Enter'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof Element && event.target.closest('button') && event.target !== primary.current) return;
      event.preventDefault();
      if (!event.repeat) advance();
    }}
    footer={<>
      {!complete && <button type="button" className="btn ghost" disabled={cursor.index === 0}
        onClick={() => {
          setCursor({ index: cursor.index - 1, since: performance.now(), direction: 'back' });
          primary.current?.focus();
        }}>{R.back}</button>}
      <button ref={primary} type="button" className="btn primary" data-overlay-focus onClick={advance}>
        {complete ? T.close : last ? R.finish : R.next}
      </button>
      {!complete && <button type="button" className="btn ghost" onClick={() => {
        advance();
        primary.current?.focus();
      }}>{R.skip}</button>}
    </>}>
    <div className="routine-stage">
      <div className="routine-progress" aria-hidden="true">
        {routine.steps.map((item, i) => <span key={item.id} data-state={complete || i < cursor.index ? 'past' : i === cursor.index ? 'current' : 'later'} />)}
      </div>
      <div className="routine-announcement" aria-live="polite" aria-atomic="true">
        {complete ? <div className="routine-cue m-settle">
          <span className="routine-complete-mark m-settle-tick"><IconOk /></span>
          <h3 id={heading}>{R.complete}</h3>
        </div> : <div key={cursor.index} className="routine-cue" data-step-direction={cursor.direction}>
          <p>{R.progress(cursor.index + 1, routine.steps.length)}</p>
          <h3 id={heading}>{step.text}</h3>
        </div>}
      </div>
      {complete ? <div className="routine-clock">
        <span className="routine-clock-value">{mmss(total)}</span>
        <span className="routine-clock-label">{R.totalTime}</span>
      </div> : <StepTimer key={cursor.index} started={cursor.since} minutes={step.minutes} direction={cursor.direction} />}
    </div>
  </OverlayDialog>;
}
