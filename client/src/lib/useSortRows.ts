import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

type Sorting = { id: string; from: number; to: number; dy: number; held: boolean; tops: number[]; heights: number[] };

/** How far the row stands from its place once it is put down at `to`. */
function settled({ from, to, heights }: Sorting, at = to) {
  let y = 0;
  for (let i = from + 1; i <= at; i++) y += heights[i];
  for (let i = at; i < from; i++) y -= heights[i];
  return y;
}

/**
 * Rows put in another order by a handle: dragged, or with the arrow keys and then Enter. Where the row is let go, `ask`
 * says whether it may stay there; until then the others only make room, and nothing is changed. The list's rows are the
 * children of `list`, in the order of `ids`.
 */
export function useSortRows(list: RefObject<HTMLElement | null>, ids: string[], ask: (id: string, ids: string[]) => Promise<boolean>) {
  const [sorting, set] = useState<Sorting | null>(null), now = useRef<Sorting | null>(null), asking = useRef(false);
  const stopDrag = useRef<(() => void) | null>(null);
  const put = (s: Sorting | null) => { now.current = s; set(s); };
  useEffect(() => () => stopDrag.current?.(), []);

  const begin = (id: string): Sorting | null => {
    const rows = [...(list.current?.children ?? [])] as HTMLElement[], from = ids.indexOf(id);
    if (from < 0 || rows.length !== ids.length) return null;
    return { id, from, to: from, dy: 0, held: false, tops: rows.map((r) => r.offsetTop), heights: rows.map((r) => r.offsetHeight) };
  };
  const back = () => {
    const s = now.current;
    if (!s) return;
    put({ ...s, to: s.from, dy: 0, held: false });
    setTimeout(() => { if (now.current?.id === s.id && now.current.to === s.from && !now.current.held) put(null); }, 220);
  };
  const finish = async () => {
    const s = now.current;
    if (!s || asking.current) return;
    if (s.to === s.from) { back(); return; }
    put({ ...s, dy: settled(s), held: false });
    const next = ids.filter((x) => x !== s.id);
    next.splice(s.to, 0, s.id);
    asking.current = true;
    try { if (await ask(s.id, next)) put(null); else back(); } finally { asking.current = false; }
  };

  const grab = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || asking.current) return;
    const s = begin(id), port = document.scrollingElement;
    if (!s || !port) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    const y0 = e.clientY + port.scrollTop, last = ids.length - 1;
    const least = s.tops[0] - s.tops[s.from], most = s.tops[last] + s.heights[last] - s.tops[s.from] - s.heights[s.from];
    let y = e.clientY, moved = false, frame = 0;
    const place = () => {
      const dy = Math.min(most, Math.max(least, y + port.scrollTop - y0)), top = s.tops[s.from] + dy, bottom = top + s.heights[s.from];
      let to = s.from;
      while (to > 0 && top < s.tops[to - 1] + s.heights[to - 1] / 2) to--;
      while (to < last && bottom > s.tops[to + 1] + s.heights[to + 1] / 2) to++;
      put({ ...s, dy, to, held: true });
    };
    // near the top or the bottom of the screen the page goes along
    const scroll = () => {
      frame = 0;
      const speed = y < 72 ? -12 : y > innerHeight - 96 ? 12 : 0, was = port.scrollTop;
      if (!speed) return;
      port.scrollTop += speed;
      if (port.scrollTop === was) return;
      place();
      frame = requestAnimationFrame(scroll);
    };
    const move = (ev: PointerEvent) => {
      y = ev.clientY;
      if (!moved && Math.abs(y + port.scrollTop - y0) < 4) return;
      moved = true;
      place();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      stopDrag.current = null;
    };
    const up = () => { stop(); if (moved) void finish(); };
    const cancel = () => { stop(); back(); };
    const escape = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
    stopDrag.current = stop;
  };
  const keys = (id: string) => (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, s = now.current?.id === id ? now.current : null;
    if (step) {
      e.preventDefault();
      const at = s ?? begin(id);
      if (!at || at.held) return;
      const to = Math.min(ids.length - 1, Math.max(0, at.to + step));
      put({ ...at, to, dy: settled(at, to) });
    } else if (s && !s.held && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); void finish(); }
    else if (s && !s.held && e.key === 'Escape') { e.preventDefault(); back(); }
  };

  return {
    /** the row being moved, and where it stands now */
    moving: sorting && { id: sorting.id, to: sorting.to, held: sorting.held },
    handle: (id: string) => ({ onPointerDown: grab(id), onKeyDown: keys(id), onBlur: () => { if (!asking.current && now.current && !now.current.held) back(); } }),
    offset: (id: string) => {
      if (!sorting) return undefined;
      const i = ids.indexOf(id), { from, to, dy, heights } = sorting;
      const y = i === from ? dy : i > from && i <= to ? -heights[from] : i < from && i >= to ? heights[from] : 0;
      return { transform: `translateY(${y}px)` };
    },
  };
}
