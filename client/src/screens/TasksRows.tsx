import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from '../lib/model';

const batchSize = 64;

/** Keep earlier rows mounted so focus and variable row heights survive as the list grows. */
export function TasksRows({ items, row }: { items: Item[]; row: (item: Item) => ReactNode }) {
  const [limit, setLimit] = useState(batchSize);
  const list = useRef<HTMLUListElement>(null);
  const hasMore = items.length > limit;
  const grow = () => setLimit((current) => Math.max(current, limit + batchSize));

  useEffect(() => {
    const tail = list.current?.children[limit - 8];
    if (!hasMore || !tail) return;
    // The viewport intersection also accounts for the desktop list's clipping scrollport.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit((current) => Math.max(current, limit + batchSize));
    });
    observer.observe(tail);
    return () => observer.disconnect();
  }, [hasMore, items, limit]);

  return (
    <ul className="tk-list" ref={list} onFocus={(event) => {
      if (hasMore && event.target.closest('.tk-row') === list.current?.lastElementChild) grow();
    }}>
      {items.slice(0, limit).map(row)}
    </ul>
  );
}
