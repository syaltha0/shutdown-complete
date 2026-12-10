// Pure manual-order calculation for tasks (CalDAV X-APPLE-SORT-ORDER).
// Uses integer gaps so a drag only updates the moved task, renumbering a list only when gaps run out.

export const ORDER_STEP = 1000;

/**
 * Given tasks in their new desired order and the id of the task that was moved,
 * returns a map of `{ [id]: sortOrder }` for only the tasks whose `sortOrder` must change.
 * Pinned and unpinned tasks are ordered independently so pinned items always lead without
 * forcing a renumber of the other group.
 */
export function assignSortOrder(ordered, movedId, step = ORDER_STEP) {
  const moved = ordered.find((t) => t.id === movedId);
  if (!moved) return {};
  const group = ordered.filter((t) => !!t.pinned === !!moved.pinned);
  const idx = group.findIndex((t) => t.id === movedId);
  if (idx < 0) return {};

  const renumber = () => {
    const out = {};
    for (let i = 0; i < group.length; i++) {
      const want = (i + 1) * step;
      if (group[i].sortOrder !== want) out[group[i].id] = want;
    }
    return out;
  };

  if (group.length === 1) {
    return Number.isInteger(moved.sortOrder) ? {} : { [movedId]: step };
  }

  const prev = idx > 0 ? group[idx - 1] : null;
  const next = idx < group.length - 1 ? group[idx + 1] : null;
  const prevOrder = prev && Number.isInteger(prev.sortOrder) ? prev.sortOrder : null;
  const nextOrder = next && Number.isInteger(next.sortOrder) ? next.sortOrder : null;

  let nextVal = null;
  if (!prev) {
    if (nextOrder === null) nextVal = step;
    else if (nextOrder > 1) nextVal = Math.floor(nextOrder / 2);
    else return renumber();
  } else if (!next) {
    if (prevOrder === null) return renumber();
    nextVal = prevOrder + step;
  } else {
    if (prevOrder === null) return renumber();
    if (nextOrder === null) nextVal = prevOrder + step;
    else if (nextOrder - prevOrder > 1) nextVal = prevOrder + Math.floor((nextOrder - prevOrder) / 2);
    else return renumber();
  }

  if (group.some((t) => t.id !== movedId && t.sortOrder === nextVal)) return renumber();

  return moved.sortOrder === nextVal ? {} : { [movedId]: nextVal };
}
