import { useRef, useState } from 'react';
import { duration } from '../lib/dates';
import { beganEarlier, earlierBy } from '../lib/focus';
import { useT } from '../lib/i18n';
import type { FocusActive, FocusSession } from '../lib/model';
import { offerUndo } from '../lib/undo';
import { useWatch } from './FocusTimer';
import { Pop } from './Pop';

const STEPS = [5, 10, 15, 20, 30, 45, 60, 90];

/** For a timer that was started late: the work began some minutes ago, so the clock and the session move back by them. */
export function StartedEarlier({ a, sessions, focusKey, locked }: { a: FocusActive; sessions: FocusSession[]; focusKey: string; locked?: boolean }) {
  const T = useT(), W = T.earlier;
  const [open, setOpen] = useState(false), trigger = useRef<HTMLButtonElement>(null);
  useWatch(() => earlierBy(a, sessions));
  const most = earlierBy(a, sessions);
  if (locked || most < STEPS[0]) return null;
  const by = (minutes: number) => {
    setOpen(false);
    void beganEarlier(minutes, focusKey);
    offerUndo(W.done(duration(minutes)), () => { void beganEarlier(-minutes, focusKey, a.phase); });
    trigger.current?.focus({ preventScroll: true });
  };
  return <span className="focus-earlier">
    <button ref={trigger} type="button" className="btn ghost sm focus-cycle-reset" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{W.open}</button>
    <Pop open={open} onClose={() => setOpen(false)} title={W.title} triggerRef={trigger} className="focus-earlier-pop">
      <p className="muted">{W.hint}</p>
      <div className="focus-earlier-steps">{STEPS.filter((m) => m <= most).map((m) => <button key={m} type="button" className="btn num" onClick={() => by(m)}>{duration(m)}</button>)}</div>
    </Pop>
  </span>;
}
