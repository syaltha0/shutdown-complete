// Motion helpers shared by screens. Every one of them does nothing when the person asked for less motion
// (the app's Motion setting or the system's), so callers never branch on it themselves.

/** Whether moving things is welcome: the app's setting first (data-motion), then the system preference. */
export function prefersMotion(): boolean {
  const set = document.documentElement.dataset.motion;
  if (set === 'reduce') return false;
  if (set === 'full') return true;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const EASE_MOVE = 'cubic-bezier(0.65, 0, 0.35, 1)';

type Box = { x: number; y: number; w: number; h: number };

/** Where each keyed child of `container` sits, relative to the container (so page scrolling does not count as a move). */
export function measure(container: HTMLElement | null, attr: string): Map<string, Box> {
  const boxes = new Map<string, Box>();
  if (!container) return boxes;
  const base = container.getBoundingClientRect();
  for (const el of container.children) {
    const key = el.getAttribute(attr);
    if (!key) continue;
    const r = el.getBoundingClientRect();
    boxes.set(key, { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
  }
  return boxes;
}

/**
 * FLIP: children that moved since `before` glide from where they were to where they are now; a child that changed
 * size also fades back in, and a new child rises in. Positions are read before any animation starts and the Web
 * Animations API leaves nothing behind, so a newer change simply starts over from the current state.
 */
export function flip(container: HTMLElement | null, attr: string, before: Map<string, Box>, duration = 300) {
  const after = measure(container, attr);
  if (!container || !before.size || !prefersMotion()) return after;
  for (const el of container.children) {
    const key = el.getAttribute(attr);
    const now = key ? after.get(key) : undefined;
    if (!key || !now || !(el instanceof HTMLElement)) continue;
    const was = before.get(key);
    if (!was) {
      el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE_OUT });
      continue;
    }
    const dx = was.x - now.x, dy = was.y - now.y;
    const resized = Math.abs(was.w - now.w) > 1 || Math.abs(was.h - now.h) > 1;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && !resized) continue;
    el.animate([
      { transform: `translate(${dx}px, ${dy}px)`, opacity: resized ? 0.55 : 1 },
      { transform: 'none', opacity: 1 },
    ], { duration, easing: EASE_MOVE });
  }
  return after;
}
