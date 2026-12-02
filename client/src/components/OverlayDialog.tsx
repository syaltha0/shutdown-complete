import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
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

export function OverlayHeader({ title, id, onClose, disabled = false }: {
  title: ReactNode; id?: string; onClose: () => void; disabled?: boolean;
}) {
  const T = useT();
  return <header className="overlay-header kb-pop-head">
    <h2 id={id}>{title}</h2>
    <button type="button" className="btn ghost icon overlay-close" aria-label={T.close} disabled={disabled} onClick={onClose}><IconX /></button>
  </header>;
}

export function OverlayDialog({ title, children, footer, onClose, className = '', variant = 'sheet',
  backdrop = 'dismiss', busy = false, open = true, form, labelledBy, describedBy, leading, onKeyDown }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; className?: string;
  variant?: 'sheet' | 'utility'; backdrop?: 'dismiss' | 'stay'; busy?: boolean; open?: boolean;
  form?: ComponentProps<'form'>; labelledBy?: string; describedBy?: string;
  leading?: ReactNode; onKeyDown?: ComponentProps<'dialog'>['onKeyDown'];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropStart = useRef(false);
  const generatedId = useId();
  const titleId = labelledBy ?? generatedId;
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    focusOverlay(dialog);
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  const content = <>
    <OverlayHeader title={title} id={titleId} onClose={onClose} disabled={busy} />
    {leading}
    <div className="overlay-body">{children}</div>
    {footer && <footer className="overlay-footer">{footer}</footer>}
  </>;
  return <dialog ref={ref} className={`overlay-surface overlay-${variant} ${className}`}
    aria-labelledby={titleId} aria-describedby={describedBy}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={event => { onKeyDown?.(event); containOverlayTab(event.currentTarget, event); }}
    onPointerDown={event => { backdropStart.current = event.target === event.currentTarget; }}
    onClick={event => {
      if (backdropStart.current && event.target === event.currentTarget && backdrop === 'dismiss' && !busy) onClose();
      backdropStart.current = false;
    }}>
    {form ? <form {...form} className={`overlay-layout ${form.className ?? ''}`}>{content}</form>
      : <div className="overlay-layout">{content}</div>}
  </dialog>;
}
