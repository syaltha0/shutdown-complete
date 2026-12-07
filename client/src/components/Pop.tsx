import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { containOverlayTab, focusOverlay, OverlayHeader, useOverlayPresence } from './OverlayDialog';

export function Pop({ open, onClose, title, children, align = 'left', className = '', beside = false,
  floating = false, compact = false, triggerRef }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; align?: 'left' | 'right';
  className?: string; beside?: boolean; floating?: boolean; compact?: boolean;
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
      const margin = 12, gap = 8;
      const leftEdge = (viewport?.offsetLeft ?? 0) + margin;
      const topEdge = (viewport?.offsetTop ?? 0) + margin;
      const rightEdge = leftEdge + (viewport?.width ?? document.documentElement.clientWidth) - 2 * margin;
      const tab = el.closest('dialog[open]') ? null : document.querySelector('.tabbar')?.getBoundingClientRect();
      const bottomEdge = Math.max(topEdge, Math.min(topEdge + (viewport?.height ?? innerHeight) - 2 * margin,
        tab?.height ? tab.top - gap : Infinity));
      const r = anchor.getBoundingClientRect();
      el.style.maxWidth = `${rightEdge - leftEdge}px`;
      if (beside) el.style.width = `${r.width}px`;
      if (floating) el.style.width = `${compact ? 240 : innerWidth < 600 ? rightEdge - leftEdge : 320}px`;
      const width = el.offsetWidth;
      const height = el.offsetHeight - body.clientHeight + body.scrollHeight;
      const below = Math.max(0, bottomEdge - Math.max(topEdge, r.bottom + gap));
      const above = Math.max(0, Math.min(bottomEdge, r.top - gap) - topEdge);
      const flip = height > below && above > below;
      const sideX = r.right + gap + width <= rightEdge ? r.right + gap : r.left - gap - width;
      const side = beside && sideX >= leftEdge && sideX + width <= rightEdge;
      const capacity = side || Math.max(below, above) === 0 ? bottomEdge - topEdge : flip ? above : below;
      const panelHeight = Math.min(height, capacity);
      const desiredX = side ? sideX : align === 'right' ? r.right - width : r.left;
      const desiredY = side ? r.top : flip ? r.top - gap - panelHeight : r.bottom + gap;
      el.style.left = `${Math.max(leftEdge, Math.min(desiredX, rightEdge - width))}px`;
      el.style.top = `${Math.max(topEdge, Math.min(desiredY, bottomEdge - panelHeight))}px`;
      el.style.maxHeight = `${capacity}px`;
    };
    el.showPopover?.();
    place();
    focusOverlay(el);
    const observer = new ResizeObserver(place);
    observer.observe(el);
    observer.observe(anchor);
    const down = (event: PointerEvent) => {
      if (el.contains(event.target as Node) || trigger?.contains(event.target as Node)) return;
      restore = false;
      closeRef.current();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      if (el.matches(':popover-open')) el.hidePopover();
      if (restore && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, beside, align, floating, compact, triggerRef]);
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
