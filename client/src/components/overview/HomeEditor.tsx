import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useSettings } from '../../App';
import { same } from '../../lib/drafts';
import { canTrade, changeHomeCard, defaultHome, dropHomeCard, isHomeCard, resolveHome, type HomeCardId, type HomeEntry, type HomeLayout, type HomeSize, type HomeV1 } from '../../lib/homeLayout';
import { useT } from '../../lib/i18n';
import { setNavigationGuard } from '../../lib/router';
import { prefersMotion } from '../../lib/motion';
import { confirmAction } from '../ConfirmDialog';
import { homeRegistry, visibleHomeCard } from './registry';

interface EditSession {
  base?: HomeLayout;
  layout?: HomeV1;
  history: (HomeV1 | undefined)[];
}

const narrowHome = window.matchMedia('(max-width: 860px)');
const subscribeHomeWidth = (change: () => void) => {
  narrowHome.addEventListener('change', change);
  return () => narrowHome.removeEventListener('change', change);
};
const stockWide = defaultHome();
const stockNarrow = defaultHome(true);

interface DropTarget { id: HomeCardId; after: boolean; axis: 'inline' | 'block' }
interface PointerMove {
  id: HomeCardId;
  pointerId: number;
  handle: HTMLButtonElement;
  startX: number;
  startY: number;
  active: boolean;
  target?: DropTarget;
  /** where the other cards were when the drag began: the drop is read from these, so cards gliding aside never move it */
  rects?: Map<HomeCardId, DOMRect>;
  /** the label that follows the pointer */
  ghost?: HTMLElement;
}

function findDropTarget(grid: HTMLElement, drag: PointerMove, x: number, y: number, layout: HomeV1): DropTarget | undefined {
  for (const [id, rect] of drag.rects ?? []) {
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
    if (id === drag.id) return undefined; // back over its own place: nothing moves
    if (!canTrade(layout, drag.id, id)) return undefined; // shown dimmed: it has no form that fits there
    const inline = Math.abs(x - drag.startX) > Math.abs(y - drag.startY) && rect.width < grid.clientWidth - 1;
    const after = inline ? x >= rect.left + rect.width / 2 : y >= rect.top + rect.height / 2;
    return { id, after, axis: inline ? 'inline' : 'block' };
  }
  return drag.target; // over a gap: the last place holds
}

/** A small label with the card's name that rides along with the pointer while a card is dragged. */
function makeGhost(card: HTMLElement | null, x: number, y: number) {
  const ghost = document.createElement('div');
  ghost.className = 'home-drag-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.textContent = card?.getAttribute('aria-label') ?? '';
  document.body.append(ghost);
  moveGhost(ghost, x, y);
  return ghost;
}
const moveGhost = (ghost: HTMLElement | undefined, x: number, y: number) => {
  if (ghost) ghost.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y + 14)}px)`;
};

export function useHomeEditor(grid: RefObject<HTMLDivElement | null>) {
  const T = useT(), W = T.homeEdit;
  const { settings, update, status = 'saved', retry } = useSettings();
  const { layout: saved, future } = resolveHome(settings.home);
  const [session, setSession] = useState<EditSession>();
  const [gallery, setGallery] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [move, setMove] = useState<{ id: HomeCardId; preview?: HomeV1 }>();
  const [dragging, setDragging] = useState<{ id: HomeCardId; target?: DropTarget }>();
  const pointer = useRef<PointerMove>(undefined);
  const savingRef = useRef(false);
  const confirming = useRef(false);
  const discardApproved = useRef(false);
  const customize = useRef<HTMLButtonElement>(null);
  const addCards = useRef<HTMLButtonElement>(null);
  const layout = session ? move?.preview ?? session.layout : saved;
  const narrow = useSyncExternalStore(subscribeHomeWidth, () => narrowHome.matches);
  const seed = narrow ? stockNarrow : stockWide;
  const dirty = !!session && !same(session.layout, resolveHome(session.base).layout);
  const visible = (value: HomeV1) => value.cards.filter(card => visibleHomeCard(card, settings));
  const focus = (id?: HomeCardId, reveal = false) => requestAnimationFrame(() => {
    const card = id ? grid.current?.querySelector(`[data-home-card="${id}"]`) : undefined;
    const handle = card?.querySelector<HTMLButtonElement>('[data-home-move]');
    const button = handle?.getClientRects().length ? handle : card?.querySelector<HTMLButtonElement>('.home-card-menu') ?? addCards.current;
    if (reveal) button?.scrollIntoView({ block: 'nearest' });
    (button ?? addCards.current)?.focus({ preventScroll: true });
  });
  const announce = (value: HomeV1, id: HomeCardId, action?: string) => {
    const cards = visible(value), index = cards.findIndex(card => card.id === id);
    if (index >= 0) {
      const position = W.position(homeRegistry[id].title(T), index + 1, cards.length, W.sizes[cards[index].size as HomeSize]);
      setAnnouncement(action ? `${action} ${position}` : position);
    }
  };
  const start = (openGallery = false) => {
    if (future || savingRef.current) return;
    discardApproved.current = false;
    setSession({ base: settings.home, layout: saved, history: [] });
    setConflict(false);
    setGallery(openGallery);
    if (!openGallery) focus();
  };
  const close = () => {
    stopPointer(false);
    setSession(undefined);
    setGallery(false);
    setMove(undefined);
    setConflict(false);
    setAnnouncement('');
    requestAnimationFrame(() => customize.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    const unregister = setNavigationGuard(retryNavigation => {
      if (discardApproved.current) return true;
      if (!confirming.current && !savingRef.current) {
        confirming.current = true;
        void confirmAction(W.discard, W.unsaved, W.discardAction, W.keepEditing).then(approved => {
          if (approved) {
            discardApproved.current = true;
            close();
            window.setTimeout(retryNavigation, 0);
          }
        }).finally(() => { confirming.current = false; });
      }
      return false;
    });
    return () => { unregister(); window.removeEventListener('beforeunload', unload); };
  }, [dirty, W.keepEditing, W.discard, W.unsaved, W.discardAction]);

  const apply = (next?: HomeV1) => {
    setMove(undefined);
    setSession(current => !current || same(current.layout, next) ? current
      : { ...current, layout: next, history: [...current.history, current.layout] });
  };
  const undo = () => {
    setMove(undefined);
    setSession(current => current?.history.length
      ? { ...current, layout: current.history.at(-1), history: current.history.slice(0, -1) } : current);
  };
  const moveRelative = (id: HomeCardId, offset: number, preview = false) => {
    const source = layout ?? seed;
    const cards = visible(source);
    const index = cards.findIndex(card => card.id === id);
    const target = cards[index + offset];
    if (index < 0 || !target) return;
    const next = dropHomeCard(source, id, target.id, offset > 0);
    if (preview) setMove({ id, preview: next });
    else { apply(next); highlight(id); }
    announce(next, id);
    focus(id, true);
  };
  /** After a change from a card's menu: the card is brought into view and marked for a moment, so the eye can follow it. */
  const highlight = (id: HomeCardId) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const card = grid.current?.querySelector<HTMLElement>(`[data-home-card="${id}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest', behavior: prefersMotion() ? 'smooth' : 'instant' });
    card.classList.remove('is-changed');
    void card.offsetWidth;
    card.classList.add('is-changed');
    window.setTimeout(() => card.classList.remove('is-changed'), 1400);
  }));
  /** fromMenu: the menu stays open and keeps the focus, beside the card as it settles */
  const resize = (id: HomeCardId, size: HomeSize, fromMenu = false) => {
    const source = layout ?? seed;
    if (source.cards.find(card => card.id === id)?.size === size) return;
    const next = changeHomeCard(source, id, { size });
    apply(next);
    announce(next, id);
    if (fromMenu) highlight(id); else focus(id);
  };
  // a card's own options (range, sources…) change like any other edit: previewed now, undoable, saved on Done
  const setOptions = (id: HomeCardId, options: HomeEntry['options']) => apply(changeHomeCard(layout ?? seed, id, { options }));
  const hide = (id: HomeCardId) => {
    const source = layout ?? seed, cards = visible(source);
    const index = cards.findIndex(card => card.id === id);
    apply(changeHomeCard(source, id, { hidden: true }));
    focus((cards[index + 1] ?? cards[index - 1])?.id, true);
  };
  const show = (id: HomeCardId) => {
    const next = changeHomeCard(layout ?? seed, id, { hidden: false });
    apply(next);
    setGallery(false);
    announce(next, id);
    focus(id, true);
  };
  const moveKeys = (id: HomeCardId, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' && !event.repeat) {
      event.preventDefault();
      if (move?.id === id) {
        if (move.preview) apply(move.preview);
        else setMove(undefined);
        announce(layout ?? seed, id, W.dropped);
      } else {
        setMove({ id });
        announce(layout ?? seed, id, W.pickedUp);
      }
    } else if (move?.id === id) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMove(undefined);
        announce(session?.layout ?? seed, id, W.moveCancelled);
        focus(id);
      } else if (['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        moveRelative(id, event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1, true);
      }
    }
  };
  const stopPointer = (drop: boolean) => {
    const drag = pointer.current;
    if (!drag) return;
    pointer.current = undefined;
    drag.ghost?.remove();
    if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
    setDragging(undefined);
    if (!drag.active) return;
    const source = layout ?? seed;
    const { target } = drag;
    if (!drop || !target) {
      announce(source, drag.id, W.moveCancelled);
      return;
    }
    const next = dropHomeCard(source, drag.id, target.id, target.after);
    if (!same(visible(source), visible(next))) apply(next);
    announce(next, drag.id, W.dropped);
    focus(drag.id);
  };
  const handlePointer = (id: HomeCardId) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (move || pointer.current || !event.isPrimary || event.button !== 0 ||
          (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
      const handle = event.currentTarget;
      pointer.current = { id, handle, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, active: false };
      handle.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      const drag = pointer.current;
      if (!drag || drag.pointerId !== event.pointerId || !grid.current) return;
      if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
      if (!drag.active) {
        announce(layout ?? seed, id, W.pickedUp);
        drag.rects = new Map([...grid.current.querySelectorAll<HTMLElement>(':scope > [data-home-card]')]
          .filter(el => isHomeCard(el.dataset.homeCard ?? ''))
          .map(el => [el.dataset.homeCard as HomeCardId, el.getBoundingClientRect()]));
        drag.ghost = makeGhost(grid.current.querySelector(`[data-home-card="${id}"]`), event.clientX, event.clientY);
      }
      drag.active = true;
      moveGhost(drag.ghost, event.clientX, event.clientY);
      const target = findDropTarget(grid.current, drag, event.clientX, event.clientY, layout ?? seed);
      setDragging(current => current && same(current.target, target) ? current : { id, target });
      drag.target = target;
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      const drag = pointer.current;
      if (drag?.pointerId !== event.pointerId) return;
      if (drag.active && grid.current) drag.target = findDropTarget(grid.current, drag, event.clientX, event.clientY, layout ?? seed);
      stopPointer(true);
    },
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => {
      if (pointer.current?.pointerId === event.pointerId) stopPointer(false);
    },
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => {
      if (pointer.current?.pointerId === event.pointerId) stopPointer(false);
    },
  });
  useEffect(() => {
    if (!session) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !pointer.current || document.querySelector('dialog[open], .home-card-pop:popover-open')) return;
      event.preventDefault();
      event.stopPropagation();
      stopPointer(false);
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  });
  const busy = status === 'unsaved' || status === 'saving' || status === 'offline' || status === 'error';
  const save = async (replace = false) => {
    if (!session || savingRef.current || move || pointer.current?.active) return;
    if (!dirty) { close(); return; }
    savingRef.current = true;
    setSaving(true);
    let changed = false;
    try {
      await update(current => {
        if (resolveHome(current.home).future || !same(current.home, replace ? settings.home : session.base)) {
          changed = true;
          return current;
        }
        const next = { ...current };
        if (session.layout) next.home = session.layout;
        else delete next.home;
        return next;
      }, 'home');
      if (changed) setConflict(true);
      else close();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return {
    session, layout, seed, future, customize, addCards, gallery, setGallery, start, close, apply, undo,
    conflict, reload: () => { if (future) close(); else start(); }, save, saving, busy, status, retry, visible, moveRelative,
    show, hide, resize, setOptions, move, moveKeys, cancelMove: () => setMove(undefined), dragging, handlePointer, announcement,
    // the cards the dragged one cannot trade places with
    blocked: (id: HomeCardId) => !!dragging && dragging.id !== id && !canTrade(layout ?? seed, dragging.id, id),
    // while a card is dragged, the layout as it would be if dropped now: the cards make room for it as it travels
    preview: dragging?.target ? dropHomeCard(layout ?? seed, dragging.id, dragging.target.id, dragging.target.after) : undefined,
  };
}
