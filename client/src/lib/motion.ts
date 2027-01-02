import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { reducedMotion } from './theme';

// Motion helpers shared by screens. Every one of them does nothing when the person asked for less motion
// (the app's Motion setting or the system's), so callers never branch on it themselves.

/** Interface animations: either the app setting or the system preference reduces them (as the CSS @media rules do). */
export const prefersMotion = () => !reducedMotion() && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_MOVE = 'cubic-bezier(0.76, 0, 0.24, 1)';

type Box = { x: number; y: number; w: number; h: number };
const durations = { enter: 240, exit: 170, move: 320 } as const;

let read: Partial<Record<keyof typeof durations, number>> | undefined;
/** A duration token. Kept for the running task: read again between two animations it would restyle the page for every row. */
function milliseconds(name: keyof typeof durations) {
  if (!read) { read = {}; queueMicrotask(() => { read = undefined; }); }
  return read[name] ??= readToken(name);
}

function readToken(name: keyof typeof durations) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--t-${name}`).trim();
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return durations[name];
  return value.endsWith('ms') ? amount : amount * 1000;
}

/** Where each keyed child of `container` sits, relative to the container (so page scrolling does not count as a move). */
export function measure(container: HTMLElement | null, attr: string, rows?: Iterable<Element>): Map<string, Box> {
  const boxes = new Map<string, Box>();
  if (!container) return boxes;
  const base = container.getBoundingClientRect();
  for (const el of rows ?? container.children) {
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
export function flip(container: HTMLElement | null, attr: string, before: Map<string, Box>, duration?: number,
  rows?: Iterable<Element>, delay = 0) {
  const after = measure(container, attr, rows);
  if (!container || !before.size || !prefersMotion()) return after;
  const moveTime = duration ?? milliseconds('move');
  for (const el of rows ?? container.children) {
    const key = el.getAttribute(attr);
    const now = key ? after.get(key) : undefined;
    if (!key || !now || !(el instanceof HTMLElement)) continue;
    const was = before.get(key);
    if (!was) {
      play(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: milliseconds('enter'), easing: EASE_OUT });
      continue;
    }
    const dx = was.x - now.x, dy = was.y - now.y;
    const resized = Math.abs(was.w - now.w) > 1 || Math.abs(was.h - now.h) > 1;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && !resized) continue;
    play(el, [
      { transform: `translate(${dx}px, ${dy}px)`, opacity: resized ? 0.55 : 1 },
      { transform: 'none', opacity: 1 },
    ], { duration: moveTime, delay, fill: 'backwards', easing: EASE_MOVE });
  }
  return after;
}

const rowKey = 'data-motion-row';
const settling = new WeakMap<Element, Animation>();

function play(el: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
  settling.get(el)?.cancel();
  const animation = el.animate(frames, timing);
  settling.set(el, animation);
  return animation;
}

/** Snapshot rows before a user-initiated move or removal. React updates the real list immediately. */
export function useListMotion(ref: RefObject<HTMLElement | null>, keys: readonly string[] | undefined, order = '') {
  const previous = useRef<Set<string> | undefined>(undefined);
  const pending = useRef<{ boxes: Map<string, Box>; delay: number; exit: boolean } | undefined>(undefined);
  const keyOrder = useMemo(() => keys && JSON.stringify(keys), [keys]);
  const current = useMemo(() => keyOrder === undefined ? undefined : new Set<string>(JSON.parse(keyOrder)), [keyOrder]);
  const ghosts = useRef(new Map<string, HTMLElement>());
  const rows = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>(`[${rowKey}]`))
    .filter(row => row.closest('.m-list') === host);

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = current;
    const snapshot = pending.current;
    pending.current = undefined;
    const host = ref.current;
    if (!host || !old || !current || !prefersMotion()) return;
    const elements = rows(host);
    if (snapshot) {
      // Measure where these rows were visibly sitting before cancelling any interrupted animation.
      for (const el of elements) settling.get(el)?.cancel();
      const remaining = elements.filter(el => snapshot.boxes.has(el.getAttribute(rowKey)!));
      flip(host, rowKey, snapshot.boxes, snapshot.exit ? milliseconds('exit') : undefined, remaining, snapshot.delay);
    }
    for (const el of elements) {
      const key = el.getAttribute(rowKey)!;
      const ghost = ghosts.current.get(key);
      if (ghost && (!old.has(key) || ghost.classList.contains('m-complete') && !el.classList.contains('done'))) ghost.remove();
      if (!old.has(key)) play(el, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: 'none' }],
        { duration: milliseconds('enter'), easing: EASE_OUT });
    }
  }, [ref, current, order]);

  return (key?: string, complete = false) => {
    const host = ref.current;
    if (!host || !prefersMotion()) return;
    const elements = rows(host);
    const source = elements.find(row => row.getAttribute(rowKey) === key);
    const boxes = measure(host, rowKey, elements);
    const box = key && boxes.get(key);
    if (key) boxes.delete(key);
    const delay = complete ? milliseconds('enter') : 0;
    const snapshot = { boxes, delay, exit: !!source };
    pending.current = snapshot;
    requestAnimationFrame(() => { if (pending.current === snapshot) pending.current = undefined; });
    if (!source || !box || !key || !box.h) return;
    const ghost = source.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.removeAttribute(rowKey);
    ghost.removeAttribute('data-id');
    ghost.removeAttribute('id');
    ghost.querySelectorAll('dialog, [popover], .m-ghost').forEach(el => el.remove());
    ghost.querySelectorAll('[id], [name], [form]').forEach(el => {
      el.removeAttribute('id');
      el.removeAttribute('name');
      el.removeAttribute('form');
    });
    ghost.classList.add('m-ghost');
    if (complete) {
      ghost.classList.add('done', 'm-complete');
      const check = ghost.querySelector<HTMLInputElement>('input.check');
      if (check) check.checked = true;
    }
    ghost.style.setProperty('--ghost-x', `${box.x + host.scrollLeft - host.clientLeft}px`);
    ghost.style.setProperty('--ghost-y', `${box.y + host.scrollTop - host.clientTop}px`);
    ghost.style.setProperty('--ghost-w', `${box.w}px`);
    ghost.style.setProperty('--ghost-h', `${box.h}px`);
    ghosts.current.get(key)?.remove();
    ghosts.current.set(key, ghost);
    host.append(ghost);
    void ghost.animate([{ opacity: 1, clipPath: 'inset(0)' }, { opacity: 0, clipPath: 'inset(0 0 100% 0)' }],
      { duration: milliseconds('exit'), delay, easing: EASE_MOVE }).finished.catch(() => {}).then(() => {
      ghost.remove();
      if (ghosts.current.get(key) === ghost) ghosts.current.delete(key);
    });
  };
}
