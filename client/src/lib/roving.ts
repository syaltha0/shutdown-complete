import type { FocusEvent } from 'react';

/**
 * A grid of buttons as one Tab stop: Tab reaches it once and the arrow keys move inside, instead of one stop for every
 * day of a year. Cells carry `data-roving` and tabIndex -1, one of them 0; this keeps the 0 on the cell last visited.
 */
export function rove(e: FocusEvent<HTMLElement>) {
  const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-roving]');
  if (!cell || cell.tabIndex === 0) return;
  for (const other of e.currentTarget.querySelectorAll<HTMLElement>('[data-roving][tabindex="0"]')) other.tabIndex = -1;
  cell.tabIndex = 0;
}
