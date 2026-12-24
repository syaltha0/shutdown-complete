import { displayWeekOf } from './dates';
import type { Item, SavedTaskFilter } from './model';
import { taskSearch } from './taskSearch';
import { isOpen, listOf } from './tasks';

/** Use the same predicate for the editor preview, sidebar counts and results. */
export function savedTaskSearch(filter: SavedTaskFilter, date: string) {
  const { list, tag, priority, status, from, to, query, estimate } = filter;
  const search = taskSearch(typeof query === 'string' ? query : '',
    estimate === 'none' || (typeof estimate === 'number' && estimate > 0) ? estimate : undefined);
  const week = filter.date === 'week' ? displayWeekOf(date) : undefined;
  return (t: Item) => {
    if (status === 'completed' ? !t.done : !isOpen(t)) return false;
    if (list && listOf(t) !== list) return false;
    if (tag && !t.tags?.includes(tag)) return false;
    if (priority && String(t.priority) !== priority) return false;
    if (!search(t)) return false;
    if (!filter.date) return true;
    if (filter.date === 'none') return !t.due;
    if (!t.due) return false;
    switch (filter.date) {
      case 'today': return t.due === date;
      case 'week': return displayWeekOf(t.due) === week;
      case 'late': return t.due < date;
      default: return (!from || t.due >= from) && (!to || t.due <= to);
    }
  };
}
