import type { InboxDoc, Item } from './model';
import { rollOn } from './tasks';

export type ListDestination = 'list' | 'someday' | 'drop';

function triageItem(task: Item, destination?: ListDestination): Item {
  if (destination === 'list') {
    const reset = { ...task, someday: undefined, due: undefined, dueTime: undefined, start: undefined,
      startTime: undefined, remind: undefined, waiting: undefined, waitingNote: undefined, review: undefined };
    return reset;
  }
  if (destination === 'someday') return { ...task, someday: true };
  if (destination === 'drop') return { ...task, done: false, doneAt: undefined, cancelled: true };
  return task;
}

/** A repeating task whose date on a day was let go: on to its next date, as one not done. */
function skipped(t: Item): Item {
  const { doneCount: _, lastDone: _day, doneAt: _at, done: over, ...next } = rollOn(t);
  return over ? { ...t, cancelled: true } : { ...t, ...next };
}
/**
 * Tasks of a day given (back) to the lists. A copy of a repeating task has its task there already, so that one takes
 * what was decided and no second one is made: put off to a date or split into steps, laid aside for someday, or, let go
 * or deleted, moved on to its next date.
 */
export function intoLists(inbox: InboxDoc, tasks: Item[], deleted: Item[] = [], destination?: ListDestination, deletedAt = new Date().toISOString()): { inbox: InboxDoc; saved: Item[] } {
  const items = [...inbox.items], saved: Item[] = [], trash = [...(inbox.trash ?? [])];
  const ownOf = (t: Item) => t.plannedRepeat ? items.findIndex((x) => x.id === t.plannedRepeat!.id && x.repeat && !x.done && !x.cancelled) : -1;
  for (const source of tasks) {
    const at = ownOf(source), p = source.plannedRepeat;
    if (at >= 0 && p) {
      const own = items[at], same = own.due === p.due && own.start === p.start;
      const steps = source.steps?.filter((s) => !own.steps?.some((x) => x.id === s.id)) ?? [];
      items[at] = destination === 'someday' ? { ...own, someday: true } : destination === 'drop' ? (same ? skipped(own) : own)
        : destination ? own
          : { ...own, ...(same && source.due && source.due !== p.due ? { due: source.due } : {}), ...(steps.length ? { steps: [...(own.steps ?? []), ...steps] } : {}) };
      saved.push(items[at]);
      continue;
    }
    const { plannedRepeat: _, ...plain } = source;
    const index = items.findIndex((t) => t.id === source.id), task = triageItem(items[index] ?? plain, destination);
    if (index < 0) items.push(task); else items[index] = task;
    saved.push(task);
  }
  for (const source of deleted) {
    const at = ownOf(source), p = source.plannedRepeat;
    if (at >= 0 && p) { if (items[at].due === p.due && items[at].start === p.start) items[at] = skipped(items[at]); } else if (!trash.some((x) => x.item.id === source.id)) trash.push({ item: source, deletedAt });
  }
  return { inbox: { ...inbox, items, trash }, saved };
}
