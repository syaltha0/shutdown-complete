import { useEffect, useState } from 'react';
import { IconGrip, IconPlus, IconRepeat } from '../components/Icons';
import { OverlayDialog } from '../components/OverlayDialog';
import { dueWords } from '../components/TaskMeta';
import { today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { emptyDay, emptyInbox, uid, type DayDoc, type InboxDoc, type Item } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { decideMoves, postponed } from '../lib/taskDeferral';
import { daysTo, isActive, isOpen, listOf, listsOf, plannedAmong, sortTasks } from '../lib/tasks';
import { trashTasks } from '../lib/taskTrash';
import { updateKey, useDoc } from '../lib/useDoc';

/** What only the lists need: their order and shelf, the rule it comes back by, and its form in the apps they sync with. */
const LISTS_ONLY = new Set(['id', 'pinned', 'sortOrder', 'someday', 'after', 'cancelled', 'repeat', 'doneCount', 'lastDone', 'doneAt', 'href', 'davRaw', 'davBase']);
/** What a day gets of a task: all that is written on it, as a one-off leaves the lists. A repeating one stays there and the copy remembers which date it is. */
export const forDay = (t: Item): Item => {
  const own = Object.fromEntries(Object.entries(t).filter(([k, v]) => v !== undefined && !LISTS_ONLY.has(k) && !(t.repeat && (k === 'spent' || k === 'percent')))) as unknown as Item;
  return { ...own, id: uid(), done: false, ...(t.steps ? { steps: t.steps.map((s) => ({ id: s.id, text: s.text, done: !t.repeat && s.done })) } : {}),
    ...(t.repeat ? { plannedRepeat: { id: t.id, due: t.due, start: t.start, doneCount: t.doneCount ?? 0 } } : {}) };
};

/**
 * Tasks put on a day: a one-off task moves there (it leaves the lists); a repeating one is copied and comes back on
 * its next date.
 */
export async function toDay(items: Item[], date: string, T?: import('../lib/words/en').Words) {
  items = items.filter(isOpen);
  if (!items.length) return [];
  if(T){const candidates=items.filter(t=>postponed(t, { due: date }));if(candidates.length){const r=await decideMoves(candidates,T);if(!r)return [];await updateKey<InboxDoc>('inbox',emptyInbox,b=>({...trashTasks(b,r.deleted.map(t=>t.id)),items:b.items.map(t=>r.back.find(x=>x.id===t.id)??t)}));items=[...items.filter(t=>!candidates.includes(t)),...r.moving];}}

  const copies = items.map(forDay);
  let ids: string[] = [];
  // a repeating task that is on the day already is not put there a second time
  await updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => {
    ids = copies.map((c, i) => (plannedAmong(d.tasks, items[i]) ? d.tasks.find((x) => x.plannedRepeat?.id === items[i].id)! : c).id);
    return { ...d, tasks: [...d.tasks, ...copies.filter((c) => ids.includes(c.id))] };
  });
  await updateKey<InboxDoc>('inbox', emptyInbox, (b) => takeOut(b, items.map((x) => x.id)));
  return ids;
}

export const takeOut = (b: InboxDoc, ids: string[]): InboxDoc => ({
  ...b,
  items: b.items.flatMap((x) => (!ids.includes(x.id) ? [x] : x.repeat ? [x] : [])),
});

/**
 * On a day: the tasks of the lists that ask for it (due or started by then, or starred), each with a grip to drag onto
 * the hours (a block of its estimate; the task joins the day's tasks) and a + to add it to the day's tasks.
 */
export function FromLists({ date, tasks, onGrab, onSchedule }: {
  date: string;
  /** the day's own tasks */
  tasks: Item[];
  onGrab: (task: Item, from: Item, e: React.PointerEvent) => void;
  onSchedule: (task: Item, from: Item) => void;
}) {
  const T = useT();
  const { value: doc } = useDoc<InboxDoc>('inbox', emptyInbox);
  const all = sortTasks((doc?.items ?? []).filter((t) => isActive(t) && !plannedAmong(tasks, t) && ((t.due && t.due <= date) || (t.start && t.start <= date) || t.priority === 1)), 'due');
  if (!all.length) return null;
  const shown = all.slice(0, 6);
  return (
    <div className="from-lists">
      <span className="from-lists-h">{T.tkFromLists}<span className="muted"> · {T.tkDragHint}</span></span>
      <ul>
        {shown.map((t) => (
          <li key={t.id}>
            <button type="button" className="tk-grip" aria-label={T.scheduleTask(t.text)} title={T.tkDragToDay(t.text)}
              onClick={(e) => { if (e.detail === 0) onSchedule(forDay(t), t); }}
              onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); onGrab(forDay(t), t, e); } }}><IconGrip /></button>
            <span className="text">{t.text}</span>
            <span className="task-meta num">
              {t.waiting && <span title={t.waitingNote}>{T.tkWaiting}</span>}
              {t.repeat && <span className="tk-rep"><IconRepeat /></span>}
              {t.priority === 1 && <span className="tk-starred" role="img" aria-label={T.tkViews.important}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z" /></svg></span>}
              {t.due && <span className={`due${t.due < today() ? ' late' : t.due === today() ? ' today' : ''}`}>{dueWords(T, t.due)}</span>}
            </span>
            <button type="button" className="btn ghost icon sm" aria-label={T.tkAddToDay(t.text)} title={T.tkAddToDay(t.text)} onClick={() => toDay([t], date, T)}><IconPlus /></button>
          </li>
        ))}
      </ul>
      {all.length > shown.length && <a className="card-link quiet" href="/tasks/today" onClick={onLinkClick}>{T.tkMoreInLists(all.length - shown.length)}</a>}
    </div>
  );
}

/** On a day: pick open tasks from the lists to add to its tasks (a one-off moves, a repeating one is copied and rolls on). */
export function InboxPicker({ open, tasks, onClose, onTake }: { open: boolean; tasks: Item[]; onClose: () => void; onTake: (items: Item[]) => void }) {
  const T = useT();
  const { value: doc, update } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => { if (open) setChosen([]); }, [open]);
  const lists = listsOf(doc ?? emptyInbox(), T);
  const items = sortTasks((doc?.items ?? []).filter((t) => isOpen(t) && !plannedAmong(tasks, t)), 'due');
  const take = items.filter((x) => chosen.includes(x.id));
  return (
    <OverlayDialog open={open} className="sheet" labelledBy="ip-title" title={T.fromInbox} onClose={onClose}
      form={{ onSubmit: (e) => {
        e.preventDefault();
        onTake(take.map(forDay));
        update((b) => takeOut(b, take.map((x) => x.id)));
        onClose();
      } }} footer={<>
        <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
          <div className="right"><button type="submit" className="btn primary" disabled={!take.length}>{T.addToToday(take.length)}</button></div>
      </>}>
        {items.length === 0 ? <p className="muted">{T.tkEmpty.all}</p> : (
          <ul className="inbox-list pick-list">
            {items.map((x) => (
              <li key={x.id}>
                <label>
                  <input type="checkbox" className="check" checked={chosen.includes(x.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, x.id] : c.filter((y) => y !== x.id)))} />
                  <span className="text">{x.text}</span>
                  <span className="task-meta num">
                    {lists.length > 1 && <span className="tk-in"><i className={`tk-dot c-${lists.find((l) => l.id === listOf(x))?.color ?? 'none'}`} />{lists.find((l) => l.id === listOf(x))?.name}</span>}
                    {x.repeat && <span className="tk-rep"><IconRepeat /></span>}
                    {x.due && <span className={`due${daysTo(x.due) < 0 ? ' late' : x.due === today() ? ' today' : ''}`}>{dueWords(T, x.due)}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
    </OverlayDialog>
  );
}
