import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { HomeEntry } from '../../lib/homeLayout';

export function CardShell({ card, title, children, className = '', controls, scrollLabel }: {
  card: HomeEntry; title: string; children?: ReactNode; className?: string; controls?: ReactNode; scrollLabel?: string;
}) {
  const surface = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const body = surface.current?.querySelector<HTMLElement>('.b-today-content');
    if (!body || !scrollLabel) return;
    const refresh = () => {
      const scrolls = body.scrollHeight > body.clientHeight;
      if (scrolls) {
        body.tabIndex = 0;
        body.setAttribute('role', 'region');
        body.setAttribute('aria-label', scrollLabel);
      } else {
        for (const attribute of ['tabindex', 'role', 'aria-label']) body.removeAttribute(attribute);
      }
    };
    refresh();
    const observer = new ResizeObserver(refresh);
    observer.observe(body);
    const mutations = new MutationObserver(refresh);
    mutations.observe(body, { subtree: true, childList: true, characterData: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [scrollLabel, children]);
  return <section ref={surface} className={`panel home-card ${className}`} data-home-card={card.id}
    data-home-size={card.size} aria-label={title}>
    {controls}
    {children && <div className="home-card-body" inert={!!controls}>{children}</div>}
  </section>;
}
