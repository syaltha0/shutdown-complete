import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A card's list: `base` rows at least, and as many more of the `total` as the card happens to have room for (a
 * neighbour made the row high). Only the base rows count towards the card's own height, so a list never holds its row
 * open by itself. The rows are all of one height.
 */
export function RoomList({ base, total, className, children }: { base: number; total: number; className?: string; children: (shown: number) => ReactNode }) {
  const least = Math.min(base, total);
  const list = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState(least), [row, setRow] = useState(0);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      // on a phone the cards stack at their own height
      const first = matchMedia('(max-width: 860px)').matches ? null : el.firstElementChild;
      const h = first ? first.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).rowGap) || 0) : 0;
      setRow(h);
      setFit(h ? Math.min(total, Math.floor((el.clientHeight + 2) / h)) : least);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [least, total]);
  return <ul ref={list} className={className} style={row ? { flex: '1 1 0', minHeight: row * least, alignContent: 'start' } : undefined}>{children(Math.max(least, Math.min(fit, total)))}</ul>;
}
