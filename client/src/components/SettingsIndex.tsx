import { useEffect, useState } from 'react';

export function SettingsIndex({ label, groups }: { label: string; groups: { id: string; label: string }[] }) {
  const [active, setActive] = useState(groups[0]?.id);
  const ids = groups.map(g => g.id).join(',');
  useEffect(() => {
    const headings = ids.split(',').map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const update = () => {
      const current = headings.filter(h => h.getBoundingClientRect().top <= 150).at(-1) ?? headings[0];
      if (current) setActive(current.id);
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
    return () => window.removeEventListener('scroll', update);
  }, [ids]);
  return <nav className="settings-index" aria-label={label}>{groups.map(g => <a key={g.id} href={'#' + g.id} aria-current={active === g.id ? 'location' : undefined}>{g.label}</a>)}</nav>;
}
