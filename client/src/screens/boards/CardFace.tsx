import { IconDay, IconDue, IconNotes, IconStopwatch, IconTasks } from '../../components/Icons';
import { dueWords } from '../../components/TaskMeta';
import { daysTo, watchSecs, watchText } from '../../lib/boards';
import { duration, shortDate, today } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import type { Board, Card } from '../../lib/model';

/** A card on the board: its labels, title and badges (due, estimate, stopwatch, tasks, notes). */
export function CardFace({ board, c }: { board: Pick<Board, 'labels'>; c: Card }) {
  const T = useT();
  const done = c.checklist.filter((x) => x.done).length;
  const secs = watchSecs(c.stopwatch);
  return (
    <>
      {c.labels.length > 0 && <span className="kb-labels">{c.labels.map((lid) => { const lb = board.labels.find((x) => x.id === lid); return lb ? <i key={lid} className={`lbl lb-${lb.color}`}>{lb.name}</i> : null; })}</span>}
      <span className="kb-title">{c.title}</span>
      {(c.due || c.estimate || c.checklist.length > 0 || c.description || c.stopwatch || c.planned) && (
        <span className="kb-meta num">
          {c.planned && <span className="planned" title={T.kbPlannedOn(shortDate(c.planned.day))}><IconDay />{c.planned.day === today() ? T.todayBtn : shortDate(c.planned.day)}</span>}
          {c.due && <span className={`due${daysTo(c.due) < 0 ? ' late' : daysTo(c.due) === 0 ? ' today' : ''}`}><IconDue />{dueWords(T, c.due)}</span>}
          {c.stopwatch && (secs > 0 || c.stopwatch.startedAt) && <span className={`watch${c.stopwatch.startedAt ? ' on' : ''}`}><IconStopwatch />{watchText(secs)}</span>}
          {c.estimate && <span>{duration(c.estimate)}</span>}
          {c.checklist.length > 0 && (
            <span className={done === c.checklist.length ? 'all' : undefined} aria-label={T.kbChecklistDone(done, c.checklist.length)}><IconTasks />{done}/{c.checklist.length}</span>
          )}
          {c.description && <span aria-label={T.kbHasNote}><IconNotes /></span>}
        </span>
      )}
    </>
  );
}
