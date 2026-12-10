import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { reducedMotion } from '../lib/theme';
import { useT } from '../lib/i18n';
import { IconX } from './Icons';

export function focusOverlay(surface: HTMLElement) {
  const target = surface.querySelector<HTMLElement>('[data-overlay-focus], [autofocus]')
    ?? overlayStops(surface)[0] ?? surface;
  target.focus({ preventScroll: true });
}

function overlayStops(surface: HTMLElement) {
  return Array.from(surface.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"]',
  )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0
    && !el.closest('[inert]') && getComputedStyle(el).visibility === 'visible');
}

export function containOverlayTab(surface: HTMLElement, event: React.KeyboardEvent | KeyboardEvent) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const stops = overlayStops(surface);
  const first = stops[0], last = stops.at(-1);
  const current = document.activeElement;
  if (!first || (event.shiftKey ? current === first : current === last) || !stops.includes(current as HTMLElement)) {
    event.preventDefault();
    (event.shiftKey ? last ?? surface : first ?? surface).focus();
  }
}

/** Use the browser's top layer for modality and return focus after it releases the background. */
export function useModalSurface(ref: RefObject<HTMLDialogElement | null>, open: boolean,
  triggerRef?: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = triggerRef?.current ?? document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [ref, open, triggerRef]);
}

/** Retain a closed native surface while its CSS exit runs. */
export function useOverlayPresence(open: boolean, ref: RefObject<HTMLElement | null>) {
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const surface = ref.current;
    const transitions = reducedMotion() ? [] : surface?.getAnimations() ?? [];
    if (!transitions.length) {
      setPresent(false);
      return;
    }
    let current = true;
    void Promise.allSettled(transitions.map(transition => transition.finished)).then(() => {
      if (current) setPresent(false);
    });
    return () => { current = false; };
  }, [open, ref]);
  return open || present;
}

export function OverlayHeader({ title, id, onClose, disabled = false, className = '', focusTitle = false }: {
  title: ReactNode; id?: string; onClose: () => void; disabled?: boolean; className?: string; focusTitle?: boolean;
}) {
  const T = useT();
  return <header className={`overlay-header ${className}`}>
    <h2 id={id} tabIndex={focusTitle ? -1 : undefined} data-overlay-focus={focusTitle || undefined}>{title}</h2>
    <button type="button" className="btn ghost icon overlay-close" aria-label={T.close} disabled={disabled} onClick={onClose}><IconX /></button>
  </header>;
}

export function OverlayDialog({ title, children, footer, onClose, className = '', variant = 'sheet',
  busy = false, open = true, form, labelledBy, describedBy, leading, onKeyDown, triggerRef, focusTitle }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; className?: string;
  variant?: 'sheet' | 'utility'; busy?: boolean; open?: boolean;
  form?: ComponentProps<'form'>; labelledBy?: string; describedBy?: string;
  leading?: ReactNode; onKeyDown?: ComponentProps<'dialog'>['onKeyDown'];
  triggerRef?: RefObject<HTMLElement | null>; focusTitle?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const generatedId = useId();
  const titleId = labelledBy ?? generatedId;
  useModalSurface(ref, open, triggerRef);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const viewport = window.visualViewport;
    const place = () => {
      if (!viewport) return;
      dialog.style.setProperty('--overlay-viewport-height', `${viewport.height}px`);
      dialog.style.setProperty('--overlay-viewport-top', `${viewport.offsetTop}px`);
      dialog.style.setProperty('--overlay-viewport-bottom', `${Math.max(0, innerHeight - viewport.offsetTop - viewport.height)}px`);
    };
    place();
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open && ref.current) focusOverlay(ref.current);
  }, [open, titleId]);
  const present = useOverlayPresence(open, ref);
  if (!present) return null;
  const content = <>
    <OverlayHeader title={title} id={titleId} onClose={onClose} disabled={busy} focusTitle={focusTitle} />
    {leading}
    <div className="overlay-body">{children}</div>
    {footer && <footer className="overlay-footer">{footer}</footer>}
  </>;
  return <dialog ref={ref} inert={!open} className={`overlay-surface overlay-${variant} ${className}`}
    aria-labelledby={titleId} aria-describedby={describedBy}
    onCancel={event => {
      if (event.target !== event.currentTarget || event.defaultPrevented) return;
      event.preventDefault();
      if (!busy) onClose();
    }}
    onKeyDown={event => { onKeyDown?.(event); containOverlayTab(event.currentTarget, event); }}>
    {form ? <form {...form} className={`overlay-layout ${form.className ?? ''}`}>{content}</form>
      : <div className="overlay-layout">{content}</div>}
  </dialog>;
}
