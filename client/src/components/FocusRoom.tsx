import { containOverlayTab, useModalSurface } from './OverlayDialog';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSettings } from '../App';
import { AMBIENTS, ambientPlaying, ambientPref, onAmbient, playAmbient, setAmbientVolume, type Ambient } from '../lib/ambient';
import { clockOf, today } from '../lib/dates';
import { StartedEarlier } from './StartedEarlier';
import { cycleDone, cancelFocus, extendFocus, findResumeNote, finishPhase, MAX_PLANNED, mmss, pauseFocus, resumeFocus, resetFocus, secondsLeft, setBlockResumeNote, settingsFocus, startFocus, useFocusDay } from '../lib/focus';
import { useT } from '../lib/i18n';
import { emptyDay, uid, type DayDoc, type FocusActive } from '../lib/model';
import { useDoc } from '../lib/useDoc';
import { FocusPhaseLabel, RingLive, TimeLeft, useWatch } from './FocusTimer';
import { SkipChoice, useSkip } from './SkipChoice';
import { IconX } from './Icons';
import { fill } from './FocusConfig';
import { useSocial } from '../lib/social';

const ranMinutes = (a: FocusActive) => a.phase === 'focus' ? Math.floor((a.plannedMin * 60 - secondsLeft(a)) / 60) : 0;

function StopPrompt({ active }: { active: FocusActive }) {
  const T = useT();
  useWatch(() => ranMinutes(active));
  return <>{T.stopAsk(ranMinutes(active))}</>;
}

/**
 * The focus room: the whole screen for one session, nothing else on it. The ring, the time and the block; a
 * background sound if wanted. Space pauses or resumes, Esc leaves (the session goes on outside the room).
 */
/** What time it is: in full screen the clock of the device is out of sight. */
function TimeOfDay() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), 60_000 - Date.now() % 60_000 + 20);
    return () => window.clearTimeout(t);
  }, [now]);
  return <time className="room-clock num">{clockOf(now)}</time>;
}

export function FocusRoom({ start, onClose }: { start: { blockId: string | null; label: string; minutes: number; task?: { id: string; text: string; day?: boolean }; intent?: string; breakMin?: number; countUp?: true }; onClose: () => void }) {
  const T = useT();
  const { settings } = useSettings();
  const f = settingsFocus(settings);
  const sounds = f.ambient !== false;
  const { value: todayDoc, update } = useDoc<DayDoc>(`day:${today()}`, emptyDay);
  // a session begun before midnight lives in yesterday's journal: its block, cycle and notes come from there
  const { active: a, key, holder } = useFocusDay();
  const day = a ? holder : todayDoc;
  const [sound, setSound] = useState<Ambient | null>(ambientPlaying() ?? ambientPref().sound);
  const [volume, setVolume] = useState(ambientPref().volume);
  const [tasksOpen, setTasksOpenRaw] = useState(false);
  const taskToggle = useRef<HTMLButtonElement>(null);
  const soundMenu = useRef<HTMLDetailsElement>(null);
  const mainAction = useRef<HTMLButtonElement>(null);
  const taskDrawerId = useId();
  // the pointer resting on the bar opens it after a moment and leaving closes it after a moment, so a pointer passing
  // across does not flick it open and shut; a click or the keyboard acts at once
  const hoverTimer = useRef(0);
  const setTasksOpen = (v: boolean) => { window.clearTimeout(hoverTimer.current); setTasksOpenRaw(v); };
  const hoverTasks = (v: boolean) => { window.clearTimeout(hoverTimer.current); hoverTimer.current = window.setTimeout(() => setTasksOpenRaw(v), v ? 140 : 260); };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const [draft, setDraft] = useState('');
  const [pickedTask, setPickedTask] = useState(start.task);
  const skip = useSkip(a, key);
  const phase = a?.phase ?? 'focus';
  const paused = a?.pausedLeft != null;
  const locked = !!f.strict && !!a && phase === 'focus';
  const phaseKey = a ? `${key}:${a.startedAt}` : null;
  const [stopTarget, setStopTarget] = useState<string | null>(null);
  const confirmingStop = !!phaseKey && stopTarget === phaseKey && !locked;
  useEffect(() => {
    if (!stopTarget) return;
    const timeout = window.setTimeout(() => setStopTarget(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [stopTarget]);
  const [resting, setResting] = useState(false);
  const restTimer = useRef(0);
  const canRest = !!a && !paused && !confirmingStop && !skip.asking;
  function wakeControls() {
    setResting(false);
    window.clearTimeout(restTimer.current);
    if (canRest) restTimer.current = window.setTimeout(() => setResting(true), 4000);
  }
  useEffect(() => {
    setResting(false);
    if (!canRest) return;
    restTimer.current = window.setTimeout(() => setResting(true), 4000);
    return () => window.clearTimeout(restTimer.current);
  }, [canRest, phase]);
  const social = useSocial(true);
  const together = a?.roomId && social?.room?.id === a.roomId ? social.room.people : [];
  // a modal: keyboard focus moves into the room and goes back to where it was on leaving
  const rootRef = useRef<HTMLDialogElement>(null);
  useModalSurface(rootRef, true);
  useLayoutEffect(() => {
    if (!mainAction.current?.disabled) mainAction.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => onAmbient(() => setSound(ambientPlaying() ?? ambientPref().sound)), []);
  // Start and Stop swap the controls under the keyboard: when the pressed button is gone, focus the first control
  const running = !!a;
  useEffect(() => {
    const root = rootRef.current, now = document.activeElement;
    if (root && (!now || now === document.body || now === root)) root.querySelector<HTMLElement>('.room-controls button:enabled')?.focus({ preventScroll: true });
  }, [running]);

  function onKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || !e.currentTarget.contains(target)) return;
    containOverlayTab(e.currentTarget, e);
    wakeControls();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) dismiss();
      return;
    }
    if (e.repeat && target.closest('.room-stop') && (e.key === 'Enter' || e.code === 'Space')) e.preventDefault();
    if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !target.isContentEditable && !target.closest('input, textarea, select, button, summary')) {
      if (e.code === 'Space' && !locked) { e.preventDefault(); toggleTimer(); }
      if (!a) return;
      const k = e.key.toLowerCase();
      if ((k === '+' || k === '=') && !(a.countUp && a.phase === 'focus')) { e.preventDefault(); void extendFocus(5, key); }
      if (!locked) {
        if (k === 's') { e.preventDefault(); skip.request(); }
        if (k === 'r' && !a.roomId) { e.preventDefault(); void resetFocus(key); }
      }
    }
  }

  function dismiss() {
    if (confirmingStop) { setStopTarget(null); return; }
    if (soundMenu.current?.open) {
      soundMenu.current.open = false;
      soundMenu.current.querySelector('summary')?.focus({ preventScroll: true });
      return;
    }
    if (!tasksOpen) { leave(); return; }
    setTasksOpen(false);
    if (document.activeElement?.closest('.room-task-drawer')) taskToggle.current?.focus({ preventScroll: true });
  }
  function leave() {
    try { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); } catch { /* not in full screen */ }
    onClose();
  }
  function begin() {
    startFocus({...start, label: pickedTask?.text ?? start.label, task: pickedTask});
    if (sounds && sound && !ambientPlaying()) playAmbient(sound, volume);
  }
  function toggleTimer() {
    if (locked) return;
    setStopTarget(null);
    if (!a) begin();
    else if (paused) void resumeFocus(key);
    else void pauseFocus(key);
  }
  function stop() {
    if (!a || locked) return;
    if (ranMinutes(a) >= 1 && !confirmingStop) {
      setStopTarget(phaseKey);
      return;
    }
    setStopTarget(null);
    // a stopped focus on a block asks for a resume note: where to pick it up next time
    if (a.phase === 'focus' && a.blockId) {
      const prev = day?.columns.flatMap((c) => c.blocks).find((b) => b.id === a.blockId)?.resumeNote ?? '';
      setResumePrompt({ blockId: a.blockId, key, value: prev, initial: prev });
    }
    mainAction.current?.focus({ preventScroll: true });
    void cancelFocus(key);
  }
  function pick(s: Ambient | null) {
    setSound(s);
    playAmbient(s, volume);
  }
  async function focusTask(task: { id: string; text: string }) {
    const ref = {...task, day: true};
    setPickedTask(ref);
    if (a && !(f.strict && a.phase === 'focus') && a.task?.id !== task.id) {
      await finishPhase(settings, true, { key, startedAt: a.startedAt });
      await startFocus({blockId: a.blockId, label: task.text, minutes: Math.max(1, Math.ceil(secondsLeft(a) / 60)), task: ref});
    }
  }
  const inCycle = cycleDone(day?.focus);
  const cycleNo = phase === 'focus' ? inCycle % f.longEvery + 1 : (Math.max(1, inCycle) - 1) % f.longEvery + 1;
  const label = (a ? a.label : pickedTask?.text || start.label) || (phase === 'focus' ? T.freeFocus : '');
  const intent = phase === 'focus' ? a ? a.intent : start.intent : undefined;
  const linked = day?.columns.flatMap(c => c.blocks).find(b => b.id === (a?.blockId ?? start.blockId));
  const roomResumeNote = phase === 'focus' ? findResumeNote(linked, day) : undefined;
  const [resumePrompt, setResumePrompt] = useState<{ blockId: string; key: string; value: string; initial: string } | null>(null);
  const [resumeSaved, setResumeSaved] = useState(false);
  const resumeInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (a) { setResumePrompt(null); setResumeSaved(false); } }, [a]);
  useEffect(() => { if (!a && resumePrompt) resumeInputRef.current?.focus(); }, [a, resumePrompt?.blockId]);
  function closeResumePrompt(saved: boolean) {
    setResumePrompt(null);
    setResumeSaved(saved);
    window.requestAnimationFrame(() => mainAction.current?.focus());
  }
  const tasks = (todayDoc?.tasks ?? []).filter(t => !t.done).sort((x,y) => Number(y.id === a?.task?.id || (linked?.task ? y.id === linked.task.id : y.text === linked?.label)) - Number(x.id === a?.task?.id || (linked?.task ? x.id === linked.task.id : x.text === linked?.label)));
  return (
    <dialog ref={rootRef} className={`focus-room phase-${phase}`} aria-label={T.roomTitle}
      data-resting={canRest && resting} onPointerMove={wakeControls} onPointerDown={wakeControls}
      onKeyDown={onKeyDown} onCancel={event => {
        if (event.target !== event.currentTarget || event.defaultPrevented) return;
        event.preventDefault();
        dismiss();
      }}>
      <div className="room-stage">
        {roomResumeNote && <p className="muted focus-resume-note" data-resume-note-display>{roomResumeNote}</p>}
        <div className="room-ring" data-paused={paused}>
          <div className="room-arc">
            <RingLive a={a} size={360} stroke={3} />
          </div>
          <div className="room-read">
            <FocusPhaseLabel className="room-phase" phase={phase} paused={paused} announce />
            <b className="room-time num" role="timer" aria-label={T.roomTimerLabel(T.phase[phase], !!(a ? a.countUp && a.phase === 'focus' : start.countUp))} aria-live="off">{a ? <TimeLeft a={a} /> : start.countUp ? mmss(0) : mmss(start.minutes * 60)}</b>
            <span className="room-paused" role="status">{paused ? T.roomPaused : ''}</span>
          </div>
        </div>
        <div className="room-context">
          {label && <p className="room-label" title={label}>{label}</p>}
          {intent && <p className="room-intent" title={intent}>{intent}</p>}
          {together.length > 0 && <p className="room-people"><i className="dot" aria-hidden="true" />{T.roomPeople(together.join(', '))}</p>}
        </div>
        <div className="room-controls">
          <button ref={mainAction} type="button" className="btn primary room-main" disabled={locked} onClick={toggleTimer}>
            {!a ? T.startFocus : paused ? T.resume : T.pause}
          </button>
          {a && <>
            {!(a.countUp && a.phase === 'focus') && <button type="button" className="btn ghost num" disabled={a.plannedMin >= MAX_PLANNED} onClick={() => { setStopTarget(null); void extendFocus(5, key); }}>{T.plusFive}</button>}
            <button type="button" className="btn ghost" disabled={skip.locked} onClick={() => { setStopTarget(null); skip.request(); }}>{a.countUp && a.phase === 'focus' ? T.focusFinish : T.skip}</button>
            <button type="button" className={`btn ghost room-stop${confirmingStop ? ' danger' : ''}`} aria-live="polite" disabled={locked} onClick={stop}>
              {confirmingStop ? <StopPrompt active={a} /> : T.stop}
            </button>
          </>}
        </div>
        {a && <div className="room-earlier"><StartedEarlier a={a} sessions={day?.focus?.sessions ?? []} focusKey={key} locked={!!f.strict} /></div>}
        {!a && resumePrompt && (
          <form className="focus-resume-form" onSubmit={(e) => {
            e.preventDefault();
            void setBlockResumeNote(resumePrompt.blockId, resumePrompt.value, resumePrompt.key);
            closeResumePrompt(!!resumePrompt.value.trim());
          }}>
            <input
              ref={resumeInputRef}
              className="input"
              type="text"
              data-resume-note
              aria-label={T.resumeNoteLabel}
              placeholder={T.resumeNotePh}
              value={resumePrompt.value}
              onChange={(e) => setResumePrompt((p) => p ? { ...p, value: e.target.value } : null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeResumePrompt(false);
                }
              }}
            />
            <div className="focus-resume-actions">
              <button type="submit" className="btn sm primary" data-resume-note-save>{T.resumeNoteSave}</button>
              <button type="button" className="btn sm ghost" data-resume-note-skip onClick={() => closeResumePrompt(false)}>{T.resumeNoteSkip}</button>
            </div>
          </form>
        )}
        {!a && !resumePrompt && resumeSaved && (
          <p className="muted focus-resume-status" role="status" data-resume-note-status>{T.resumeNoteSaved}</p>
        )}
        {skip.asking && a && <SkipChoice a={a} skip={skip} />}
      </div>
      <div className="room-top">
        <TimeOfDay />
        <span className="room-cycle num">{T.sessionN(cycleNo, f.longEvery)}</span>
        <button type="button" className="btn ghost room-leave" onClick={leave}><IconX />{T.roomLeave}</button>
      </div>
      <footer className="room-footer">
        {sounds && <details ref={soundMenu} className="room-sound" onToggle={e => { if (e.currentTarget.open) setTasksOpen(false); }}>
          <summary className="btn ghost">{T.ambientLabel}{sound && ` · ${T.ambient[sound]}`}</summary>
          <div className="room-sound-panel">
            <div className="room-sound-pick" role="group" aria-label={T.ambientLabel}>
              <button type="button" aria-pressed={!sound} onClick={() => pick(null)}>{T.ambient.off}</button>
              {AMBIENTS.map(s => <button key={s} type="button" aria-pressed={sound === s} onClick={() => pick(s)}>{T.ambient[s]}</button>)}
            </div>
            <label className="room-volume">
              <span>{T.volume}</span>
              <span className="focus-range" style={fill(volume, 0, 1)}><input type="range" min={0} max={1} step={0.05} value={volume} disabled={!sound}
                onChange={e => { const v = Number(e.target.value); setVolume(v); setAmbientVolume(v); }} /></span>
            </label>
          </div>
        </details>}
        <p className="room-hint">{locked ? T.roomHintLocked : a ? T.roomHint : T.roomHintIdle}</p>
        <section className={`room-tasks${tasksOpen ? ' open' : ''}`} onPointerEnter={e => {if (e.pointerType === 'mouse' && !soundMenu.current?.open) hoverTasks(true);}} onPointerLeave={e => {if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement)) hoverTasks(false);}}
          onBlur={e => {
            if (rootRef.current?.contains(e.relatedTarget) && !e.currentTarget.contains(e.relatedTarget)) setTasksOpen(false);
          }}>
          <button ref={taskToggle} type="button" className="room-task-tab btn ghost" aria-expanded={tasksOpen} aria-controls={taskDrawerId}
            onClick={() => { if (soundMenu.current) soundMenu.current.open = false; setTasksOpen(!tasksOpen); }}>{T.tasks} ({tasks.length})</button>
          {/* always there, so it can slide: closed it folds to nothing and is out of the tab order */}
          <div id={taskDrawerId} className="room-task-drawer" inert={!tasksOpen}><div className="room-task-body">
            {tasks.map(t => <div className="room-task-row" key={t.id}><label><input className="check" type="checkbox" checked={false} onChange={e => {
              // Move focus before the completed row disappears and the drawer shrinks.
              if (e.currentTarget === document.activeElement) taskToggle.current?.focus({ preventScroll: true });
              update(d => ({...d, tasks: d.tasks.map(x => x.id === t.id ? {...x, done: true} : x)}));
            }} />{t.text}</label><button type="button" className="btn ghost" aria-label={T.roomTaskFocusLabel(t.text)} aria-pressed={(a?.task ?? pickedTask)?.id === t.id} onClick={() => focusTask(t)}>{T.roomTaskFocus}</button></div>)}
            <form onSubmit={e => {e.preventDefault(); if (draft.trim()) {update(d => ({...d, tasks: [...d.tasks, {id: uid(), text: draft.trim(), done: false}]})); setDraft('');}}}><input className="input" aria-label={T.captureTask} placeholder={T.captureTask} value={draft} onChange={e => setDraft(e.target.value)} /><button className="btn" type="submit">{T.roomTaskAdd}</button></form>
          </div></div>
        </section>
      </footer>
    </dialog>
  );
}
