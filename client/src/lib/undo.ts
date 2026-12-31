import { useSyncExternalStore } from 'react';

// Undo: whatever was just removed or changed (a block, a task, a template…) can be put back from the note at the
// bottom of the screen for a few seconds. Ctrl+Z (⌘Z) goes on working after the note has gone, step by step through
// the last changes of this visit; it then says what it put back, as that may be on another screen.

interface Offer {
  id: number;
  message: string;
  restore: () => void;
  /** how long the note stays */
  until: number;
  at: number;
  /** a button that does something else than undo ("Turn on"); the keyboard leaves it alone */
  action?: string;
  /** the note only tells that this was put back */
  undone?: true;
}

const WINDOW = 8000;
const STEPS = 20;
const REMEMBERED = 10 * 60_000;
let current: Offer | null = null;
let past: Offer[] = [];
let n = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Something was deleted or changed: offer to put it back. `restore` must work on the latest state, not overwrite it. */
export const offerUndo = (message: string, restore: () => void, windowMs = WINDOW) => { past = [...past, show({ message, restore }, windowMs)].slice(-STEPS); };
/** Something the person should know, with one thing to do about it (`action` names the button). */
export const offerAction = (message: string, action: string, run: () => void) => { show({ message, restore: run, action }, WINDOW); };

function show(what: Pick<Offer, 'message' | 'restore' | 'action' | 'undone'>, windowMs: number) {
  const offer: Offer = { ...what, id: ++n, at: Date.now(), until: Date.now() + windowMs };
  current = offer;
  emit();
  window.setTimeout(() => { if (current === offer) { current = null; emit(); } }, windowMs);
  return offer;
}

/** The note's button: does what the note offers, if it is still there. */
export function undo() {
  const o = current;
  if (!o || o.undone || Date.now() > o.until) return false;
  current = null;
  past = past.filter((x) => x !== o);
  emit();
  o.restore();
  return true;
}

/** Ctrl+Z: puts back the latest change not yet put back, and says which. */
export function undoStep() {
  past = past.filter((o) => Date.now() - o.at < REMEMBERED);
  const o = past.pop();
  if (!o) return false;
  o.restore();
  show({ message: o.message, restore: () => {}, undone: true }, 3000);
  return true;
}

export const dismissUndo = () => { current = null; emit(); };

export function useUndoOffer() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current);
}

/** Puts an item back at the place it had in a list (or at the end, if the list got shorter). */
export const insertAt = <T,>(list: T[], at: number, item: T) => [...list.slice(0, at), item, ...list.slice(at)];

/** Puts rows back as they were, each after the row it stood behind; what was added or changed meanwhile stays. */
export function backInPlace<X extends { id: string }>(now: X[], before: X[], ids: ReadonlySet<string>): X[] {
  const out = now.filter((x) => !ids.has(x.id));
  before.forEach((x, i) => {
    if (!ids.has(x.id)) return;
    let at = 0;
    for (let k = i - 1; k >= 0 && !at; k--) at = out.findIndex((y) => y.id === before[k].id) + 1;
    out.splice(at, 0, x);
  });
  return out;
}
