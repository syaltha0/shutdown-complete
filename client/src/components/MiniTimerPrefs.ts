import { useEffect, useState } from 'react';

// The floating timer's per-device choices (which corner it sits in, whether it is shrunk to a ring).
// They live in localStorage, which can be missing or refuse writes, so every access is guarded.

/** Bottom/top, then left/right: 'br' is the bottom right corner. */
export type Corner = 'br' | 'bl' | 'tl' | 'tr';
export const CORNERS: Corner[] = ['br', 'bl', 'tl', 'tr'];
const CORNER_KEY = 'sc-mini-corner';

export function readCorner(): Corner {
  try { const v = localStorage.getItem(CORNER_KEY); if (CORNERS.includes(v as Corner)) return v as Corner; } catch { /* storage unavailable */ }
  return 'br';
}
export function saveCorner(c: Corner) { try { localStorage.setItem(CORNER_KEY, c); } catch { /* storage unavailable */ } }

const COMPACT_KEY = 'sc-mini-compact';
export function readCompact(): boolean {
  try { return localStorage.getItem(COMPACT_KEY) === '1'; } catch { return false; }
}
export function saveCompact(on: boolean) { try { if (on) localStorage.setItem(COMPACT_KEY, '1'); else localStorage.removeItem(COMPACT_KEY); } catch { /* storage unavailable */ } }

/** The corner a dropped timer settles in: the one nearest its centre. Phones only choose top or bottom. */
export function nearestCorner(cx: number, cy: number, w: number, h: number, phone: boolean, side: 'l' | 'r'): Corner {
  const v = cy < h / 2 ? 't' : 'b';
  return `${v}${phone ? side : cx < w / 2 ? 'l' : 'r'}` as Corner;
}

/** True while the viewport is phone-sized (the tab bar layout); the corner is then only top or bottom. */
export function usePhone(): boolean {
  const query = '(max-width: 860px)';
  const [phone, set] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query), on = () => set(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

import { prefersMotion } from '../lib/motion';
/** the mini timer's moves follow the interface animations rule */
export const reducedMotion = () => !prefersMotion();
