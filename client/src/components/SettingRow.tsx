import type { ReactNode } from 'react';

/** Shared anatomy for a labelled setting and its controls. */
export function SettingRow({ id, title, about, children, className }: {
  id: string; title: string; about: string; children: ReactNode; className?: string;
}) {
  return <section className={`set-row${className ? ` ${className}` : ''}`} aria-labelledby={id}>
    <div className="about"><h2 id={id}>{title}</h2><p>{about}</p></div>
    <div className="set-panel">{children}</div>
  </section>;
}
