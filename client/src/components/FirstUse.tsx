import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { prefersMotion } from '../lib/motion';
import { IconPlus } from './Icons';
import '../styles/first-use.css';

export type Starter = { label: string; detail?: string; onPick: () => void };

/** What the example answers to: the way to begin the pointer or the keyboard is on, and whether it is in sight. */
const Scene = createContext<{ picked: number | null; seen: boolean }>({ picked: null, seen: true });
export const usePicked = () => useContext(Scene).picked;

/** A scene played once the example is in sight: the number of its moments that have passed. With less motion it is over at once. */
export function useScene(moments: readonly number[]) {
  const { seen } = useContext(Scene);
  const [at, setAt] = useState(() => (prefersMotion() ? 0 : moments.length));
  const times = moments.join();
  useEffect(() => {
    if (!seen || !prefersMotion()) return;
    const timers = times.split(',').map((ms, i) => window.setTimeout(() => setAt(i + 1), Number(ms)));
    return () => timers.forEach(clearTimeout);
  }, [seen, times]);
  return at;
}

/** A number that runs to its value, from nothing at first and from where it was after that. */
export function useCount(to: number, ms = 800) {
  const { seen } = useContext(Scene);
  const [shown, setShown] = useState(() => (prefersMotion() ? 0 : to));
  const now = useRef(shown);
  useEffect(() => {
    if (!seen) return;
    const from = now.current, start = performance.now();
    let frame = 0;
    const step = (time: number) => {
      const part = prefersMotion() ? Math.min(1, Math.max(0, (time - start) / ms)) : 1;
      now.current = from + (to - from) * (1 - (1 - part) ** 4);
      setShown(now.current);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [seen, to, ms]);
  return shown;
}

/**
 * A screen with nothing in it yet. Beside what the screen is for stand real ways to begin, each one click, and a
 * labelled example of the screen in use, which shows the way to begin one points at. It takes the room the screen has.
 */
export function FirstUse({ title, text, starters = [], actions, children, sample, className = '' }: {
  title: string;
  text?: string;
  starters?: Starter[];
  /** what stands under the starters, such as beginning from nothing */
  actions?: ReactNode;
  children?: ReactNode;
  sample: ReactNode;
  className?: string;
}) {
  const id = useId();
  // the last one pointed at stays: the example does not jump back on the way to it
  const [picked, setPicked] = useState<number | null>(null);
  return <section className={`panel first-use ${className}`} aria-labelledby={id}>
    <div className="fu-begin">
      <h2 id={id}>{title}</h2>
      {text && <p>{text}</p>}
      {starters.length > 0 && <ul className="fu-starters">
        {starters.map((starter, i) => <li key={starter.label} onPointerEnter={() => setPicked(i)} onFocus={() => setPicked(i)}>
          <IconPlus />
          <button type="button" onClick={starter.onPick}>{starter.label}</button>
          {starter.detail && <span>{starter.detail}</span>}
        </li>)}
      </ul>}
      {children}
      {actions && <div className="fu-actions">{actions}</div>}
    </div>
    <Sample picked={picked}>{sample}</Sample>
  </section>;
}

/** An example of a screen in use: only to look at, so it is out of the tab order and not read out. */
export function Sample({ children, picked = null }: { children: ReactNode; picked?: number | null }) {
  const T = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  // on a phone it stands below the ways to begin: its scene waits until it is scrolled to
  useEffect(() => {
    const watch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); watch.disconnect(); } }, { threshold: .25 });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return <div className="fu-sample" aria-hidden="true" inert>
    <div className="fu-stack" ref={ref} data-seen={seen || undefined}>
      <div className="fu-sheet"><span className="fu-tag">{T.firstUse.example}</span><Scene.Provider value={{ picked, seen }}>{children}</Scene.Provider></div>
    </div>
  </div>;
}
