import { foldSearch as fold } from '../../../server/src/search-text.mjs';
import type { Item } from './model';

export type EstimateFilter = number | 'none';

// Keystrokes and saved filters search the same rows. A weak key lets removed
// tasks go, and field snapshots also catch edits to tags or steps in place.
const searchText = new WeakMap<Item, {
  text: string; notes?: string; tags: string[]; steps: string[]; folded: string;
}>();

function foldedText(t: Item) {
  const cached = searchText.get(t);
  if (cached && cached.text === t.text && cached.notes === t.notes &&
      cached.tags.length === (t.tags?.length ?? 0) && cached.tags.every((tag, i) => tag === t.tags?.[i]) &&
      cached.steps.length === (t.steps?.length ?? 0) && cached.steps.every((text, i) => text === t.steps?.[i].text)) {
    return cached.folded;
  }
  const tags = t.tags?.slice() ?? [], steps = t.steps?.map(s => s.text) ?? [];
  const folded = fold([t.text, t.notes, ...tags, ...steps].filter(Boolean).join('\n'));
  searchText.set(t, { text: t.text, notes: t.notes, tags, steps, folded });
  return folded;
}

/** Compile once per query, including for the completed rows and saved-filter counts. */
export function taskSearch(query: string, limit?: EstimateFilter) {
  const text = fold(query).trim();
  const words = text ? text.split(/\s+/) : [];
  const matches = (t: Item) => {
    if (limit !== undefined) {
      const minutes = t.estimate ?? 0;
      const known = Number.isFinite(minutes) && minutes > 0;
      if (limit === 'none' ? known : !known || minutes > limit) return false;
    }
    if (!words.length) return true;
    const hay = foldedText(t);
    return words.every(w => hay.includes(w));
  };
  return Object.assign(matches, { text, limit });
}

/** Bind to a single immutable, ordered view. Extending the folded query can
 * only remove matches. Keep just the most recent subset, even on long searches. */
export function searchTaskList(items: Item[]) {
  let previous: ReturnType<typeof taskSearch> | undefined;
  let result = items;
  return (search: ReturnType<typeof taskSearch>) => {
    const last = previous;
    const narrower = last && search.limit === last.limit && search.text.startsWith(last.text);
    if (narrower && search.text === last.text) return result;
    result = !search.text && search.limit === undefined ? items : (narrower ? result : items).filter(search);
    previous = search;
    return result;
  };
}
