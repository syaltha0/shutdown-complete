import { containOverlayTab } from './OverlayDialog';
import { useEffect, useId, useRef, useState } from 'react';
import { useSettings } from '../App';
import { chime, finishPhase, settingsFocus, skipPlan, type SkipCount } from '../lib/focus';
import { useWatch } from './FocusTimer';
import { useT } from '../lib/i18n';
import type { FocusActive } from '../lib/model';

/**
 * Skipping the running phase, the same on the Focus card, the mini timer and the focus room. A break goes at once; a
 * focus phase that ran a minute or less is called off at once: no session, no round, no break; a longer one asks what to count.
 * Strict mode keeps a focus phase from being skipped.
 */
export function useSkip(a: FocusActive | null, key: string) {
  const { settings } = useSettings();
  const f = settingsFocus(settings);
  const [asking, setAsking] = useState(false);
  // a new phase (this one ran out, or another device skipped it) closes the question
  useEffect(() => setAsking(false), [a?.startedAt]);
  const locked = !!a && !!f.strict && a.phase === 'focus';
  async function pick(count?: SkipCount) {
    if (!a || locked) return;
    setAsking(false);
    const r = await finishPhase(settings, true, { key, startedAt: a.startedAt, count });
    if (r !== 'none' && f.sound) chime(f);
  }
  function request() {
    if (!a || locked) return;
    const plan = skipPlan(a);
    if (plan.ask) setAsking(true); else void pick(plan.count);
  }
  return { locked, asking, request, pick, cancel: () => setAsking(false) };
}

/** The question a long-running focus phase asks before it is skipped: count the time so far, the whole session, or neither. */
export function SkipChoice({ a, skip, className = '', inCard = false }: { a: FocusActive; skip: ReturnType<typeof useSkip>; className?: string; inCard?: boolean }) {
  const T = useT();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // the minutes run move on while the question is open: this small card follows them, the screen behind it does not
  useWatch(() => skipPlan(a).elapsedMin);
  const plan = skipPlan(a);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => { if (back?.isConnected) back.focus(); };
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    containOverlayTab(e.currentTarget, e);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); skip.cancel(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...root.current!.querySelectorAll<HTMLElement>('button')], i = all.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
  };
  if (inCard) return (
    <div ref={root} className="skip-choice skip-card" role="dialog" aria-modal="false" aria-labelledby={id} aria-describedby={`${id}-context`} onKeyDown={onKeyDown}>
      <div className="skip-card-content">
        <h3 id={id}>{T.skipTitle}</h3>
        <p id={`${id}-context`} className="muted num">{T.skipRan(plan.elapsedMin, plan.fullMin)}</p>
        <div className="skip-progress" aria-hidden="true"><span style={{ inlineSize: `${Math.min(100, 100 * plan.elapsedMin / plan.fullMin)}%` }} /></div>
        <div className="skip-actions">
          <button type="button" className="btn" onClick={() => skip.pick('elapsed')}>
            <span>{T.skipElapsedLabel}</span><small className="num">{plan.elapsedMin} {T.minutesUnit}</small>
          </button>
          <button type="button" className="btn" onClick={() => skip.pick('full')}>
            <span>{T.skipFullLabel}</span><small className="num">{plan.fullMin} {T.minutesUnit}</small>
          </button>
          <button ref={cancel} type="button" className="btn skip-back" onClick={skip.cancel}>{T.skipCancel}</button>
        </div>
      </div>
    </div>
  );
  return (
    <div ref={root} className={`skip-choice ${className}`} role="dialog" aria-modal="false" aria-labelledby={id} onKeyDown={onKeyDown}>
      <strong id={id}>{T.skipTitle}</strong>
      <p className="muted num">{T.skipRan(plan.elapsedMin, plan.fullMin)}</p>
      <div className="skip-actions">
        <button ref={cancel} type="button" className="btn ghost" onClick={skip.cancel}>{T.skipCancel}</button>
        <button type="button" className="btn" onClick={() => skip.pick('elapsed')}>{T.skipElapsed(plan.elapsedMin)}</button>
        <button type="button" className="btn" onClick={() => skip.pick('full')}>{T.skipFull(plan.fullMin)}</button>
      </div>
    </div>
  );
}
