import { useModalSurface } from './OverlayDialog';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSettings } from '../App';
import { AMBIENTS, ambientPlaying, ambientPref, onAmbient, playAmbient, setAmbientVolume, type Ambient } from '../lib/ambient';
import { clock, today } from '../lib/dates';
import { cycleDone, cancelFocus, extendFocus, findResumeNote, finishPhase, MAX_PLANNED, mmss, pauseFocus, resumeFocus, resetFocus, secondsLeft, setBlockResumeNote, settingsFocus, startFocus, useFocusDay } from '../lib/focus';
import { useT } from '../lib/i18n';
import { emptyDay, uid, type DayDoc } from '../lib/model';
import { useDoc } from '../lib/useDoc';
import { RingLive, TimeLeft } from './FocusTimer';
import { SkipChoice, useSkip } from './SkipChoice';
import { IconX } from './Icons';
import { fill } from './FocusConfig';
import { useSocial } from '../lib/social';

/**
 * The focus room: the whole screen for one session, nothing else on it. The ring, the time and the block; a
 * background sound if wanted. The controls remain visible for pointer, touch and keyboard use.
 * Space pauses or resumes, Esc leaves (the session goes on outside the room).
 */
export function FocusRoom({ start, onClose }: { start: { blockId: string | null; label: string; minutes: number; task?: { id: string; text: string; day?: boolean }; intent?: string; breakMin?: number; countUp?: true }; onClose: () => void }) {
  const T = useT();
  const { settings } = useSettings();
  const f = settingsFocus(settings);
  const { value: todayDoc, update } = useDoc<DayDoc>(`day:${today()}`, emptyDay);
  // a session begun before midnight lives in yesterday's journal: its block, cycle and notes come from there
  const { active: a, key, holder } = useFocusDay();
  const day = a ? holder : todayDoc;
  const [sound, setSound] = useState<Ambient | null>(ambientPlaying() ?? ambientPref().sound);
  const [volume, setVolume] = useState(ambientPref().volume);
  const [tasksOpen, setTasksOpenRaw] = useState(false);
  const taskToggle = useRef<HTMLButtonElement>(null);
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
  const social = useSocial(true);
  const together = a?.roomId && social?.room?.id === a.roomId ? social.room.people : [];
  // a modal: keyboard focus moves into the room and goes back to where it was on leaving
  const rootRef = useRef<HTMLDialogElement>(null);
  useModalSurface(rootRef, true);
  useLayoutEffect(() => {
    rootRef.current?.querySelector<HTMLElement>('.room-controls button:enabled')?.focus({ preventScroll: true });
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
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) dismiss();
    }
    const free = !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !target.isContentEditable && !target.closest('input, textarea, select, button');
    // Space starts the session when nothing runs yet (on a button it presses that button instead)
    if (free && !a && e.key === ' ') { e.preventDefault(); begin(); }
    if (free && a) {
      const k = e.key.toLowerCase();
      if ((k === '+' || k === '=') && !(a.countUp && a.phase === 'focus')) { e.preventDefault(); void extendFocus(5, key); }
      if (!(f.strict && a.phase === 'focus')) {
        if (k === ' ') { e.preventDefault(); void (a.pausedLeft == null ? pauseFocus(key) : resumeFocus(key)); }
        if (k === 's') { e.preventDefault(); skip.request(); }
        if (k === 'r' && !a.roomId) { e.preventDefault(); void resetFocus(key); }
      }
    }
  }

  function dismiss() {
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
    if (sound && !ambientPlaying()) playAmbient(sound, volume);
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
  // where this round sits in the cycle (the dots), and the time of day it ends unless paused
  const inCycle = cycleDone(day?.focus);
  const phase = a?.phase ?? 'focus';
  const roundsDone = inCycle % f.longEvery || (inCycle && phase !== 'focus' ? f.longEvery : 0);
  const cycleNo = ((inCycle % f.longEvery) + (a?.phase === 'focus' ? 1 : 0)) || f.longEvery;
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((x) => x + 1), 15_000); return () => window.clearInterval(t); }, []);
  const endsAt = a && a.pausedLeft == null && !(a.countUp && a.phase === 'focus') ? (() => { const d = new Date(Date.now() + secondsLeft(a) * 1000); return clock(d.getHours() * 60 + d.getMinutes()); })() : null;
  const linked = day?.columns.flatMap(c => c.blocks).find(b => b.id === (a?.blockId ?? start.blockId));
  const roomResumeNote = phase === 'focus' ? findResumeNote(linked, day) : undefined;
  const [resumePrompt, setResumePrompt] = useState<{ blockId: string; key: string; value: string; initial: string } | null>(null);
  const [resumeSaved, setResumeSaved] = useState(false);
  const resumeInputRef = useRef<HTMLInputElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (a) { setResumePrompt(null); setResumeSaved(false); } }, [a]);
  // Stop throws the running session away: as on the focus page, once it has run a minute the first press asks
  const [stopAsk, setStopAsk] = useState(false);
  useEffect(() => { if (!stopAsk) return; const t = window.setTimeout(() => setStopAsk(false), 4000); return () => window.clearTimeout(t); }, [stopAsk]);
  useEffect(() => setStopAsk(false), [a?.startedAt, a?.phase]);
  const ran = a && a.phase === 'focus' ? Math.floor((a.plannedMin * 60 - secondsLeft(a)) / 60) : 0;
  function stop() {
    if (!a) return;
    if (ran >= 1 && !stopAsk) { setStopAsk(true); return; }
    setStopAsk(false);
    if (a.phase === 'focus' && a.blockId) {
      const prev = day?.columns.flatMap((c) => c.blocks).find((b) => b.id === a.blockId)?.resumeNote ?? '';
      setResumePrompt({ blockId: a.blockId, key, value: prev, initial: prev });
    }
    void cancelFocus(key);
  }
  useEffect(() => { if (!a && resumePrompt) resumeInputRef.current?.focus(); }, [a, resumePrompt?.blockId]);
  function closeResumePrompt(saved: boolean) {
    setResumePrompt(null);
    setResumeSaved(saved);
    window.requestAnimationFrame(() => startBtnRef.current?.focus());
  }
  const tasks = (todayDoc?.tasks ?? []).filter(t => !t.done).sort((x,y) => Number(y.id === a?.task?.id || (linked?.task ? y.id === linked.task.id : y.text === linked?.label)) - Number(x.id === a?.task?.id || (linked?.task ? x.id === linked.task.id : x.text === linked?.label)));
  return (
    <dialog ref={rootRef} className={`focus-room${a ? ` phase-${a.phase}` : ' phase-focus'}${a?.pausedLeft != null ? ' is-paused' : ''}`} aria-label={T.roomTitle}
      onKeyDown={onKeyDown} onCancel={event => {
        if (event.target !== event.currentTarget || event.defaultPrevented) return;
        event.preventDefault();
        dismiss();
      }}>
      <div className="room-top">
        <div className="room-cycle"><span className="focus-rounds" aria-hidden="true">{Array.from({ length: f.longEvery }, (_, i) => <i key={i} className={i < roundsDone ? 'done' : phase === 'focus' && i === roundsDone ? 'current' : ''} />)}</span><span className="muted num">{T.sessionN(a?.phase === 'focus' ? cycleNo : roundsDone, f.longEvery)}</span></div>
        <button type="button" className="btn ghost room-leave" onClick={leave}><IconX />{T.roomLeave}</button>
      </div>
      <section className={`room-tasks${tasksOpen ? ' open' : ''}`} onPointerEnter={e => {if (e.pointerType === 'mouse') hoverTasks(true);}} onPointerLeave={e => {if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement)) hoverTasks(false);}}
        onBlur={e => {
          if (rootRef.current?.contains(e.relatedTarget) && !e.currentTarget.contains(e.relatedTarget)) setTasksOpen(false);
        }}>
        <button ref={taskToggle} type="button" className="room-task-tab btn ghost" aria-expanded={tasksOpen} aria-controls={taskDrawerId}
          onClick={() => setTasksOpen(!tasksOpen)}>{T.tasks} ({tasks.length})</button>
        {/* always there, so it can slide: closed it folds to nothing and is out of the tab order */}
        <div id={taskDrawerId} className="room-task-drawer" inert={!tasksOpen}><div className="room-task-body">
          {tasks.map(t => <div className="room-task-row" key={t.id}><label><input className="check" type="checkbox" checked={false} onChange={() => update(d => ({...d, tasks: d.tasks.map(x => x.id === t.id ? {...x, done: true} : x)}))} />{t.text}</label><button type="button" className="btn ghost" aria-label={T.roomTaskFocusLabel(t.text)} aria-pressed={(a?.task ?? pickedTask)?.id === t.id} onClick={() => focusTask(t)}>{T.roomTaskFocus}</button></div>)}
          <form onSubmit={e => {e.preventDefault(); if (draft.trim()) {update(d => ({...d, tasks: [...d.tasks, {id: uid(), text: draft.trim(), done: false}]})); setDraft('');}}}><input className="input" aria-label={T.captureTask} placeholder={T.captureTask} value={draft} onChange={e => setDraft(e.target.value)} /><button className="btn" type="submit">{T.roomTaskAdd}</button></form>
        </div></div>
      </section>
      <div className="room-stage">
        {roomResumeNote && <p className="muted focus-resume-note" data-resume-note-display>{roomResumeNote}</p>}
        <div className="focus-ring room-ring">
          {a ? <RingLive a={a} size={340} stroke={8} /> : <svg width={340} height={340} viewBox="0 0 340 340" aria-hidden="true"><circle cx={170} cy={170} r={166} fill="none" stroke="var(--raised)" strokeWidth={8} /></svg>}
          <div className="focus-read">
            <span className="phase-name" role="status">{a ? T.phase[a.phase] : T.phase.focus}{a?.pausedLeft != null && <span className="sr-only"> &middot; {T.focusPaused}</span>}</span>
            <b className="num" role="timer" aria-label={T.roomTimerLabel(T.phase[phase], !!(a ? a.countUp && a.phase === 'focus' : start.countUp))} aria-live="off">{a ? <TimeLeft a={a} /> : start.countUp ? mmss(0) : mmss(start.minutes * 60)}</b>
            <span className="muted focus-label">{a ? a.label || T.freeFocus : start.label}</span>
            {/* one line under the label that is always there, so pausing or starting does not shift the time */}
            <span className="muted room-ends num" aria-hidden={!endsAt && a?.pausedLeft == null ? true : undefined}>{endsAt ? T.roomEnds(endsAt) : a?.pausedLeft != null ? T.miniPaused : '\u00a0'}</span>
          </div>
        </div>
        <div className="room-controls">
          {!a ? <button ref={startBtnRef} type="button" className="btn primary big" onClick={begin}>{T.startFocus}</button> : (
            <>
              {a.pausedLeft == null
                ? <button type="button" className="btn primary focus-act" disabled={!!f.strict && a.phase === 'focus'} onClick={() => pauseFocus(key)}>{T.pause}</button>
                : <button type="button" className="btn primary focus-act" disabled={!!f.strict && a.phase === 'focus'} onClick={() => resumeFocus(key)}>{T.resume}</button>}
              {!(a.countUp && a.phase === 'focus') && <button type="button" className="btn focus-act num" disabled={a.plannedMin >= MAX_PLANNED} onClick={() => extendFocus(5, key)}>{T.plusFive}</button>}
              <button type="button" className={`btn focus-act${a.phase === 'focus' ? '' : ' primary'}`} disabled={skip.locked} onClick={skip.request}>{a.countUp && a.phase === 'focus' ? T.focusFinish : T.skip}</button>
              <button type="button" className={`btn focus-act${stopAsk ? ' danger' : ''}`} aria-live="polite" disabled={!!f.strict && a.phase === 'focus'} onBlur={() => setStopAsk(false)} onClick={stop}>{stopAsk ? T.stopAsk(ran) : T.stop}</button>
            </>
          )}
        </div>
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
        <div className="room-sound">
          <span className="label" id="room-sound">{T.ambientLabel}</span>
          <div className="sound-pick" role="group" aria-labelledby="room-sound">
            <button type="button" aria-pressed={!sound} onClick={() => pick(null)}>{T.ambient.off}</button>
            {AMBIENTS.map((s) => <button key={s} type="button" aria-pressed={sound === s} onClick={() => pick(s)}>{T.ambient[s]}</button>)}
          </div>
          <label className="room-volume">
            <span className="sr-only">{T.volume}</span>
            <span className="focus-range" style={fill(volume, 0, 1)}><input type="range" min={0} max={1} step={0.05} value={volume} disabled={!sound}
              onChange={(e) => { const v = Number(e.target.value); setVolume(v); setAmbientVolume(v); }} /></span>
          </label>
        </div>
        {together.length > 0 && <p className="room-people"><i className="dot" aria-hidden="true" />{T.roomPeople(together.join(', '))}</p>}
        <p className="muted room-hint">{T.roomHint}</p>
      </div>
    </dialog>
  );
}
