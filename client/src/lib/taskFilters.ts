import { displayWeekDays, displayWeekOf } from './dates';
import type { Item, SavedTaskFilter } from './model';
import { taskSearch } from './taskSearch';
import { isOpen, listOf } from './tasks';

/** Use the same predicate for the editor preview, sidebar counts and results. */
export function savedTaskSearch(filter: SavedTaskFilter, date: string) {
  const { list, tag, priority, status, from, to, query, estimate } = filter;
  const search = taskSearch(typeof query === 'string' ? query : '',
    estimate === 'none' || (typeof estimate === 'number' && estimate > 0) ? estimate : undefined);
  const week = filter.date === 'week' ? new Set(displayWeekDays(displayWeekOf(date))) : undefined;
  return (t: Item) => {
    if (status === 'completed' ? !t.done : !isOpen(t)) return false;
    if (list && listOf(t) !== list) return false;
    if (tag && !t.tags?.includes(tag)) return false;
    if (priority && String(t.priority) !== priority) return false;
    if (filter.date === 'none') return !t.due && search(t);
    if (filter.date) {
      if (!t.due) return false;
      switch (filter.date) {
        case 'today': return t.due === date && search(t);
        case 'week': return week!.has(t.due) && search(t);
        case 'late': return t.due < date && search(t);
        default: return (!from || t.due >= from) && (!to || t.due <= to) && search(t);
      }
    }
    return search(t);
  };
}

export function countSavedTasks(items: readonly Item[], filter: SavedTaskFilter, date: string) {
  const matches = savedTaskSearch(filter, date);
  let count = 0;
  for (const item of items) if (matches(item)) count++;
  return count;
}
