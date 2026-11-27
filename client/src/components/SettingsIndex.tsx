import { useEffect, useState } from 'react';

/** The settings groups as an index: sticky beside the groups, chips above them on a phone; the group in view is bold. */
export function SettingsIndex({ label, groups }: { label: string; groups: { id: string; label: string }[] }) {
  const [active, setActive] = useState(groups[0]?.id);
  const ids = groups.map(g => g.id).join(',');
  useEffect(() => {
    const update = () => {
      // groups can appear after the page loads (server data), so look them up each time
      const headings = ids.split(',').map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
      const atEnd = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const current = atEnd ? headings.at(-1) : headings.filter(h => h.getBoundingClientRect().top <= 150).at(-1) ?? headings[0];
      if (current) setActive(current.id);
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
    return () => window.removeEventListener('scroll', update);
  }, [ids]);
  return <nav className="settings-index" aria-label={label}>{groups.map(g => <a key={g.id} href={'#' + g.id} aria-current={active === g.id ? 'location' : undefined}>{g.label}</a>)}</nav>;
}
