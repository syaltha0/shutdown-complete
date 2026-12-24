import { foldSearch as fold } from '../../../server/src/search-text.mjs';
import type { Item } from './model';

export type EstimateFilter = number | 'none';

/** Compile once per query, including for the completed rows and saved-filter counts. */
export function taskSearch(query: string, limit?: EstimateFilter) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return (t: Item) => {
    if (limit !== undefined) {
      const minutes = t.estimate ?? 0;
      const known = Number.isFinite(minutes) && minutes > 0;
      if (limit === 'none' ? known : !known || minutes > limit) return false;
    }
    if (!words.length) return true;
    const hay = fold([t.text, t.notes, ...(t.tags ?? []), ...(t.steps ?? []).map(s => s.text)].filter(Boolean).join('\n'));
    return words.every(w => hay.includes(w));
  };
}
