import { useEffect, useRef } from 'react';
import { duration, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import type { Block, DayDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';

export const focusLogHref = (date: string) => `/day/${date}#focus-log`;

/** Read the original sessions, including label matches after a plan revision. */
export function FocusLog({ day, date, block, bare, destination }: { day: DayDoc; date: string; block?: Block; bare?: boolean; destination?: boolean }) {
  const T = useT();
  const sessions = day.focus?.sessions ?? [];
  const entries = block ? sessions.filter((s) => s.blockId === block.id || (!!block.task && s.taskId === block.task.id) || (!!block.label && s.label === block.label)) : sessions;
  const anchor = useRef<HTMLDivElement>(null);
  const hasEntries = entries.length > 0;
  useEffect(() => {
    if (!destination) return;
    let frame = 0;
    const reveal = () => {
      if (location.pathname !== `/day/${date}` || location.hash !== '#focus-log') return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = anchor.current;
        if (!el) return;
        const details = el.querySelector('details');
        if (details) details.open = true;
        el.scrollIntoView({ block: 'center' });
        el.focus({ preventScroll: true });
      });
    };
    reveal();
    window.addEventListener('popstate', reveal);
    return () => {
      window.removeEventListener('popstate', reveal);
      cancelAnimationFrame(frame);
    };
  }, [date, destination, hasEntries]);
  const list = <ul>{entries.map((s) => {
    const taskDay = s.taskDay === undefined && day.tasks.some(t => t.id === s.taskId) ? date : s.taskDay;
    const taskHref = s.taskId ? '/tasks/all?task=' + encodeURIComponent(s.taskId) + (taskDay ? '&day=' + encodeURIComponent(taskDay) : '') : null;
    const label = s.label || T.freeFocus;
    const taskLabel = `${T.tkTitle}: ${s.taskText}`;
    return <li key={s.id}>
      <div>{destination && date !== today() ? label : <a href={date === today() ? '/focus' : focusLogHref(date)} onClick={onLinkClick}>{label}</a>} · <span className="num">{duration(s.minutes)}</span>{s.source === 'manual' && <small className="muted"> · {T.ledger.addedAfter}</small>}</div>
      {s.taskText && <div>{taskHref ? <a href={taskHref} onClick={onLinkClick}>{taskLabel}</a> : taskLabel}</div>}
      {s.intent && <p>{T.intentLabel}: {s.intent}</p>}
      {s.note && <p>{s.note}</p>}
    </li>;
  })}</ul>;
  if (bare) return hasEntries ? <div className="focus-log bare">{list}</div> : null;
  const journal = hasEntries && <details className="focus-log">
    <summary>{T.focusJournal} · {duration(entries.reduce((n, s) => n + s.minutes, 0))}</summary>
    {list}
  </details>;
  return destination ? <div id="focus-log" ref={anchor} tabIndex={-1}>{journal}</div> : journal;
}
