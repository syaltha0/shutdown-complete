import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { containOverlayTab, focusOverlay, OverlayHeader, useOverlayPresence } from './OverlayDialog';

export function Pop({ open, onClose, title, children, align = 'left', className = '', beside = false,
  floating = false, compact = false, follow = false, triggerRef }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; align?: 'left' | 'right';
  className?: string; beside?: boolean; floating?: boolean; compact?: boolean; follow?: boolean;
  triggerRef?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    const el = ref.current, body = bodyRef.current;
    if (!open || !el || !body) return;
    const wrapper = el.parentElement!;
    const active = document.activeElement;
    const trigger = triggerRef?.current ?? (active instanceof HTMLElement && wrapper.contains(active) ? active
      : wrapper.querySelector<HTMLElement>('[aria-expanded="true"]'));
    const anchor = beside ? wrapper : trigger ?? wrapper;
    let restore = true;
    const place = () => {
      const viewport = window.visualViewport;
      const margin = 8, gap = 8;
      const vpW = viewport?.width ?? document.documentElement.clientWidth;
      const vpH = viewport?.height ?? innerHeight;
      const leftEdge = (viewport?.offsetLeft ?? 0) + margin;
      const topEdge = (viewport?.offsetTop ?? 0) + margin;
      const rightEdge = leftEdge + vpW - 2 * margin;
      const tab = el.closest('dialog[open]') ? null : document.querySelector('.tabbar')?.getBoundingClientRect();
      const bottomEdge = Math.max(topEdge, Math.min(topEdge + vpH - 2 * margin,
        tab?.height ? tab.top - gap : Infinity));
      const availW = Math.max(0, rightEdge - leftEdge);
      const availH = Math.max(0, bottomEdge - topEdge);
      const r = anchor.getBoundingClientRect();
      el.style.maxWidth = `${availW}px`;
      if (beside) el.style.width = `${Math.min(availW, Math.max(160, r.width))}px`;
      if (floating) el.style.width = `${Math.min(availW, compact ? 240 : vpW < 600 ? availW : 320)}px`;
      const width = Math.min(availW, el.offsetWidth);
      const chromeHeight = Math.max(0, el.offsetHeight - body.clientHeight);
      const height = chromeHeight + body.scrollHeight;
      const below = Math.max(0, bottomEdge - Math.max(topEdge, r.bottom + gap));
      const above = Math.max(0, Math.min(bottomEdge, r.top - gap) - topEdge);
      const flip = height > below && above > below;
      const sideX = r.right + gap + width <= rightEdge ? r.right + gap : r.left - gap - width;
      const side = beside && sideX >= leftEdge && sideX + width <= rightEdge;
      const minUsable = Math.min(height, chromeHeight + 120, availH);
      const verticalFits = Math.max(below, above) >= minUsable;
      const centerFallback = !side && !verticalFits;
      el.dataset.side = side ? (sideX > r.left ? 'right' : 'left') : centerFallback ? 'center' : flip ? 'top' : 'bottom';
      const capacity = side || centerFallback ? availH : flip ? above : below;
      const panelHeight = Math.min(height, capacity);
      const desiredX = side ? sideX : centerFallback ? leftEdge + (availW - width) / 2 : align === 'right' ? r.right - width : r.left;
      const desiredY = side ? r.top : centerFallback ? topEdge + (availH - panelHeight) / 2 : flip ? r.top - gap - panelHeight : r.bottom + gap;
      el.style.left = `${Math.max(leftEdge, Math.min(desiredX, Math.max(leftEdge, rightEdge - width)))}px`;
      el.style.top = `${Math.max(topEdge, Math.min(desiredY, Math.max(topEdge, bottomEdge - panelHeight)))}px`;
      el.style.maxHeight = `${capacity}px`;
    };
    el.showPopover?.();
    place();
    focusOverlay(el);
    const observer = new ResizeObserver(place);
    observer.observe(el);
    observer.observe(body);
    observer.observe(anchor);
    const mutations = new MutationObserver(place);
    mutations.observe(body, { childList: true, subtree: true });
    const down = (event: PointerEvent) => {
      if (el.contains(event.target as Node) || trigger?.contains(event.target as Node)) return;
      restore = false;
      closeRef.current();
    };
    window.addEventListener('pointerdown', down, true);
    // follow: an anchor that glides (a card moving to its new place) keeps its menu beside it, frame by frame
    let frame = 0, last = '';
    const track = () => {
      const r = anchor.getBoundingClientRect(), key = `${r.left},${r.top},${r.width},${r.height}`;
      if (key !== last) { last = key; place(); }
      frame = requestAnimationFrame(track);
    };
    if (follow) frame = requestAnimationFrame(track);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      if (el.matches(':popover-open')) el.hidePopover();
      if (restore && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, beside, align, floating, compact, follow, triggerRef]);
  const present = useOverlayPresence(open, ref);
  if (!present) return null;
  return <div ref={ref} inert={!open} popover="manual" className={`kb-pop overlay-surface overlay-pop ${align} ${className}`}
    role="dialog" aria-label={title} tabIndex={-1}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
      containOverlayTab(event.currentTarget, event);
    }}>
    {!compact && <OverlayHeader title={title} onClose={onClose} className="kb-pop-head" />}
    <div ref={bodyRef} className="overlay-body">{children}</div>
  </div>;
}
