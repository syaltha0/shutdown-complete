import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from '../lib/model';

const batchSize = 64;

/** Keep earlier rows mounted so focus and variable row heights survive as the list grows. */
export function TasksRows({ items, row, query }: { items: Item[]; row: (item: Item) => ReactNode; query: string }) {
  // Reset the scroll depth on a new search without remounting rows that still match.
  const [expanded, setExpanded] = useState<{ query: string; limit: number }>();
  if (expanded && expanded.query !== query) setExpanded(undefined);
  const limit = expanded?.query === query ? expanded.limit : batchSize;
  const list = useRef<HTMLUListElement>(null);
  const hasMore = items.length > limit;
  const grow = useCallback(() => {
    setExpanded(current => current && (current.query !== query || current.limit > limit)
      ? current : { query, limit: limit + batchSize });
  }, [limit, query]);

  useEffect(() => {
    const tail = list.current?.children[limit - 8];
    if (!hasMore || !tail) return;
    // The viewport intersection also accounts for the desktop list's clipping scrollport.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) grow();
    });
    observer.observe(tail);
    return () => observer.disconnect();
  }, [hasMore, items, limit, grow]);

  return (
    <ul className="tk-list" ref={list} onFocus={(event) => {
      if (hasMore && event.target.closest('.tk-row') === list.current?.lastElementChild) grow();
    }}>
      {items.slice(0, limit).map(row)}
    </ul>
  );
}
