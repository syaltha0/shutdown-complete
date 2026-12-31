import { useCallback, useLayoutEffect, useState } from 'react';

const FITTED = '(width > 860px) and (min-height: 600px)'; // as in day.css, where the plan card is as tall as the window lets it

/**
 * How many pixels a minute of the day takes: `base`, or more when the hours shown leave the time grid room to spare, so
 * that they end where the card does. Longer days keep `base` and scroll. The ref goes on the scrolling grid.
 */
export function useHourScale(base: number, minutes: number): [number, (el: HTMLElement | null) => void] {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    if (!grid) return;
    const media = window.matchMedia(FITTED);
    const measure = () => {
      const head = grid.querySelector<HTMLElement>('.hours-head')?.offsetHeight ?? 0;
      setRoom(media.matches ? grid.clientHeight - head : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    media.addEventListener('change', measure);
    measure();
    return () => { observer.disconnect(); media.removeEventListener('change', measure); };
  }, [grid]);
  const ref = useCallback((el: HTMLElement | null) => setGrid(el), []);
  return [Math.max(base, minutes > 0 ? Math.floor(room / minutes * 1000) / 1000 : 0), ref];
}
