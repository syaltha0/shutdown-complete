import type { ReactNode } from 'react';

export function SettingsGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <><h2 className="settings-group" id={id}>{title}</h2><div className="settings-list">{children}</div></>;
}
