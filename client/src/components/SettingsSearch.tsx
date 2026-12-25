import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { useA } from '../lib/i18n-auth';
import { settingMetadata } from '../lib/settingMetadata';
import { navigate } from '../lib/router';
import { useAccount } from '../App';
import { usePhone } from './MiniTimerPrefs';
/** Rows about the bar at the bottom of a phone; they are not on the page on a wider screen. */
const PHONE_ONLY = ['s-phone-tabs', 's-capture'];
const foldSettings = (s: string) => s.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function SettingsSearch() {
  const T = useT(), A = useA(), { user } = useAccount(), phone = usePhone();
  const [query, setQuery] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const rows = Object.entries(settingMetadata()).filter(([id, r]) => (phone || !PHONE_ONLY.includes(id)) && (user.isAdmin || r.path !== '/settings/server') && query.trim() && foldSettings(r.title + ' ' + r.about).includes(foldSettings(query.trim()))).slice(0, 8);
  const activeId = open && rows[active] ? 'setting-result-' + rows[active][0] : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); setOpen(true); requestAnimationFrame(() => input.current?.focus()); } };
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('keydown', key); document.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside); };
  }, []);
  const select = (id: string, path: string) => {
    setOpen(false); setQuery(''); navigate(path + '#' + id);
    const reveal = () => {
      if (location.pathname !== path) return false;
      // the reminders' own rows appear once this device's notifications are on; until then the switch is the way to them
      const row = (document.getElementById(id) ?? (id.startsWith('s-notif-') ? document.getElementById('s-push') : null))?.closest<HTMLElement>('.set-row');
      if (!row) return false;
      row.scrollIntoView({ block: 'center' }); (document.getElementById(id) ?? row.querySelector<HTMLElement>('input'))?.focus({ preventScroll: true });
      row.classList.add('settings-search-highlight'); window.setTimeout(() => row.classList.remove('settings-search-highlight'), 1500); return true;
    };
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    requestAnimationFrame(() => { if (reveal()) observer.disconnect(); }); window.setTimeout(() => observer.disconnect(), 3000);
  };
  return <div ref={root} className={'settings-search' + (open ? ' is-open' : '')}
    onBlur={e => { if (!root.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
    <button ref={trigger} type="button" className="btn settings-search-trigger" aria-label={T.settingsSearchUi.placeholder} onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg></button>
    <div className="settings-search-field"><input ref={input} className="input" role="combobox" aria-label={T.settingsSearchUi.placeholder} placeholder={T.settingsSearchUi.placeholder} aria-expanded={open && !!query} aria-controls="settings-search-results" aria-autocomplete="list" aria-activedescendant={activeId} value={query} onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true); }} onKeyDown={e => {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); setOpen(false);
        requestAnimationFrame(() => { if (trigger.current && getComputedStyle(trigger.current).display !== 'none') trigger.current.focus(); });
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(n => rows.length ? (n + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length : 0); }
      if (e.key === 'Enter' && rows[active]) { e.preventDefault(); select(rows[active][0], rows[active][1].path); }
    }}/><kbd>/</kbd></div>
    {open && !!query && <div id="settings-search-results" role="listbox" tabIndex={-1} className="settings-search-results">{rows.length ? rows.map(([id, row], i) => <button type="button" role="option" tabIndex={-1} aria-selected={i === active} id={'setting-result-' + id} key={id} onMouseDown={e => e.preventDefault()} onClick={() => select(id, row.path)}>{row.title}<span> · {row.path === '/personalize' ? T.personalize.title : row.path.endsWith('account') ? A.tabAccount : row.path.endsWith('server') ? A.tabServer : T.plannerGroups[row.path.split('/')[2] as keyof typeof T.plannerGroups]}</span></button>) : <p>{T.settingsSearchUi.empty}</p>}</div>}
  </div>;
}
