import { useEffect, useRef, useState } from 'react';
import { navigate } from '../lib/router';

/** The settings groups as an index: sticky beside the groups, chips above them on a phone; the group in view is bold. */
export function SettingsIndex({ label, groups, selected, planner = false }: { label: string; groups: { id: string; label: string }[]; selected?: string; planner?: boolean }) {
  const [active, setActive] = useState(groups[0]?.id);
  const nav = useRef<HTMLElement>(null);
  const current = selected ?? active;
  const ids = groups.map(g => g.id).join(',');
  useEffect(() => {
    const update = (event?: Event) => {
      // groups can appear after the page loads (server data), so look them up each time
      const headings = ids.split(',').map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
      const atEnd = (!planner || location.pathname === '/settings/data') && scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const current = atEnd ? headings.at(-1) : headings.filter(h => h.getBoundingClientRect().top <= 150).at(-1) ?? headings[0];
      if (current) {
        setActive(current.id);
        if (planner && event) {
          const path = '/settings/' + current.id.replace('group-', '');
          if (location.pathname !== path) history.replaceState(history.state, '', path);
        }
      }
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
    return () => window.removeEventListener('scroll', update);
  }, [ids, planner]);
  // as a row of chips (phones) the current group's chip is scrolled into the row's view; the page itself does not move
  useEffect(() => {
    const row = nav.current, chip = row?.querySelector<HTMLElement>('[aria-current]');
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [current]);
  return <nav ref={nav} className="settings-index" aria-label={label}>{groups.map(g => <a key={g.id} href={planner ? '/settings/' + g.id.replace('group-', '') : '#' + g.id} onClick={planner ? e => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); setActive(g.id); navigate(e.currentTarget.getAttribute('href')!); } : undefined} aria-current={current === g.id ? 'location' : undefined}>{g.label}</a>)}</nav>;
}
