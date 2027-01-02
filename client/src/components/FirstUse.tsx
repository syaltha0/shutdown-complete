import { useId, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { IconPlus } from './Icons';
import '../styles/first-use.css';

export type Starter = { label: string; detail?: string; onPick: () => void };

/**
 * A screen with nothing in it yet. Beside what the screen is for stand real ways to begin, each one click, and a
 * labelled example of the screen once it is in use. It takes the room the screen has.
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
  return <section className={`panel first-use ${className}`} aria-labelledby={id}>
    <div className="fu-begin">
      <h2 id={id}>{title}</h2>
      {text && <p>{text}</p>}
      {starters.length > 0 && <ul className="fu-starters">
        {starters.map((starter) => <li key={starter.label}>
          <IconPlus />
          <button type="button" onClick={starter.onPick}>{starter.label}</button>
          {starter.detail && <span>{starter.detail}</span>}
        </li>)}
      </ul>}
      {children}
      {actions && <div className="fu-actions">{actions}</div>}
    </div>
    <Sample>{sample}</Sample>
  </section>;
}

/** An example of a screen in use: only to look at, so it is out of the tab order and not read out. */
export function Sample({ children }: { children: ReactNode }) {
  const T = useT();
  return <div className="fu-sample" aria-hidden="true" inert>
    <div className="fu-sheet"><span className="fu-tag">{T.firstUse.example}</span>{children}</div>
  </div>;
}
