import { useEffect, useRef, useState } from 'react';
import { navigate } from '../lib/router';

/** The settings groups as an index: sticky beside the groups, chips above them on a phone; the group in view is bold. */
export function SettingsIndex({ label, groups, selected, planner = false }: { label: string; groups: { id: string; label: string }[]; selected?: string; planner?: boolean }) {
  const [active, setActive] = useState(groups[0]?.id);
  const nav = useRef<HTMLElement>(null);
  const current = selected ?? active;
  const ids = groups.map(g => g.id).join(',');
  useEffect(() => {
    const layout = nav.current?.parentElement;
    if (!layout) return;
    const desktop = window.matchMedia('(width > 860px) and (min-height: 600px)');
    const update = (event?: Event) => {
      const content = layout.querySelector<HTMLElement>(':scope > .settings');
      const scroller = desktop.matches ? content : document.documentElement;
      if (!scroller || (event?.type === 'scroll' && event.target !== (desktop.matches ? content : document))) return;
      // groups can appear after the page loads (server data), so look them up each time
      const headings = ids.split(',').map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
      const atEnd = (desktop.matches || !planner || location.pathname === '/settings/data') && scroller.scrollTop > 0 && scroller.clientHeight + scroller.scrollTop >= scroller.scrollHeight - 4;
      const threshold = desktop.matches ? scroller.getBoundingClientRect().top + 25 : 150;
      const current = atEnd ? headings.at(-1) : headings.filter(h => h.getBoundingClientRect().top <= threshold).at(-1) ?? headings[0];
      if (current) {
        setActive(current.id);
        if (planner && event?.type === 'scroll') {
          const path = '/settings/' + current.id.replace('group-', '');
          if (location.pathname !== path) history.replaceState(history.state, '', path + location.hash);
        }
      }
    };
    window.addEventListener('scroll', update, { capture: true, passive: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [ids, planner]);
  useEffect(() => {
    const layout = nav.current?.parentElement;
    const id = location.hash.slice(1);
    if (planner || !layout || !id) return;
    const reveal = () => {
      const target = document.getElementById(id);
      if (!target || !layout.contains(target)) return false;
      target.scrollIntoView({ block: 'start' });
      return true;
    };
    if (reveal()) return;
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    observer.observe(layout, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [planner]);
  // as a row of chips (phones) the current group's chip is scrolled into the row's view; the page itself does not move
  useEffect(() => {
    const row = nav.current, chip = row?.querySelector<HTMLElement>('[aria-current]');
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [current]);
  return <nav ref={nav} className="settings-index" aria-label={label}>{groups.map(g => <a key={g.id} href={planner ? '/settings/' + g.id.replace('group-', '') : '#' + g.id} onClick={planner ? e => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); setActive(g.id); navigate(e.currentTarget.getAttribute('href')!); } : undefined} aria-current={current === g.id ? 'location' : undefined}>{g.label}</a>)}</nav>;
}
