/* A scrollport can end between variable-height rows. Keep the scroll extent,
   but paint a row only when it fits through the panel's visible edge. */
import { useLayoutEffect, type RefObject } from 'react';

export function useWholeRows(ref: RefObject<HTMLElement | null>, rowSelector: string, viewportSelector?: string) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let viewport: HTMLElement | null = null;

    let rows: HTMLElement[] = [];
    const measure = () => {
      if (!viewport) return;
      const { top } = viewport.getBoundingClientRect();
      const start = top + viewport.clientTop;
      const end = start + viewport.clientHeight;
      const scrolls = getComputedStyle(viewport).overflowY === 'auto' &&
        viewport.scrollHeight > viewport.clientHeight;
      for (const row of rows) {
        const box = row.getBoundingClientRect();
        // a card still rising into place is judged by where it lands, or it would stay hidden until it got there
        const style = row.getAnimations().length ? getComputedStyle(row) : null;
        const rise = style ? new DOMMatrix(style.transform).m42 + (parseFloat(style.translate.split(' ')[1]) || 0) : 0;
        const bounds = { top: box.top - rise, bottom: box.bottom - rise, height: box.height };
        const atEdge = (bounds.top < start - 1 && bounds.bottom > start + 1) ||
          (bounds.top < end - 1 && bounds.bottom > end + 1);
        row.toggleAttribute('data-partial-row', scrolls && atEdge && bounds.height <= viewport.clientHeight);
      }
    };
    const resize = new ResizeObserver(measure);
    const observeRows = () => {
      const next = viewportSelector ? root.querySelector<HTMLElement>(viewportSelector) : root;
      if (viewport !== next) {
        viewport?.removeEventListener('scroll', measure);
        viewport?.removeEventListener('focusin', revealFocus);
        viewport?.removeEventListener('animationend', measure);
        viewport?.removeEventListener('transitionend', measure);
        viewport = next;
        viewport?.addEventListener('scroll', measure, { passive: true });
        viewport?.addEventListener('focusin', revealFocus);
        // an entrance animation moves rows with a transform, which no ResizeObserver sees: measure again once it lands
        viewport?.addEventListener('animationend', measure);
        viewport?.addEventListener('transitionend', measure);
      }
      resize.disconnect();
      const nextRows = new Set(viewport?.querySelectorAll<HTMLElement>(rowSelector));
      for (const row of rows) {
        if (!nextRows.has(row)) row.removeAttribute('data-partial-row');
      }
      rows = [...nextRows];
      if (!viewport) return;
      resize.observe(viewport);
      rows.forEach(row => resize.observe(row));
      measure();
    };
    const changes = new MutationObserver(observeRows);
    changes.observe(root, { childList: true, subtree: true });
    const revealFocus = (event: FocusEvent) => {
      const row = (event.target as HTMLElement).closest('[data-partial-row]');
      row?.scrollIntoView({ block: 'center', inline: 'nearest' });
      measure();
    };
    observeRows();
    return () => {
      resize.disconnect();
      changes.disconnect();
      viewport?.removeEventListener('scroll', measure);
      viewport?.removeEventListener('focusin', revealFocus);
      viewport?.removeEventListener('animationend', measure);
      viewport?.removeEventListener('transitionend', measure);
      rows.forEach(row => row.removeAttribute('data-partial-row'));
    };
  }, [ref, rowSelector, viewportSelector]);
}
