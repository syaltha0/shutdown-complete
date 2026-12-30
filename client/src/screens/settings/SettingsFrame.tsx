import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { applyAppearance, SettingsContext, useAccount, useSettings } from '../../App';
import { SettingsSearch } from '../../components/SettingsSearch';
import { dict, getLang, setLang } from '../../lib/i18n';
import { useA } from '../../lib/i18n-auth';
import { defaultSettings } from '../../lib/model';
import { onLinkClick } from '../../lib/router';
import { SettingsDrafts, useSettingsDraft, useSettingsDraftStatus } from '../../lib/settingsDraft';
import { getMotionPref, getThemePref, setMotionPref, setThemePref } from '../../lib/theme';
import { saveKey, useDoc } from '../../lib/useDoc';

export function SettingsDraftFrame({ children, previewAppearance = false }: { children: ReactNode; previewAppearance?: boolean }) {
  return <SettingsDrafts><SettingsDraftBody previewAppearance={previewAppearance}>{children}</SettingsDraftBody></SettingsDrafts>;
}

function SettingsDraftBody({ children, previewAppearance = false }: { children: ReactNode; previewAppearance?: boolean }) {
  const saved = useSettings();
  const [draft, setDraft] = useState<typeof saved.settings | null>(null);
  // a draft is the whole settings object, so a field it leaves out means "back to the default", not "as saved"
  const look = draft ?? saved.settings;
  const textSize = look.textSize;
  const density = look.density;
  const accent = look.accent;
  useLayoutEffect(() => {
    if (!previewAppearance) return;
    applyAppearance(textSize, density, accent);
    return () => applyAppearance(saved.settings.textSize, saved.settings.density, saved.settings.accent);
  }, [previewAppearance, textSize, density, accent, saved.settings.textSize, saved.settings.density, saved.settings.accent]);
  // Undo callbacks can outlive the render that offered them.
  const currentSettings = useRef(draft ?? saved.settings);
  currentSettings.current = draft ?? saved.settings;
  const [device, setDevice] = useState(() => ({ theme: getThemePref(), motion: getMotionPref(), lang: getLang() }));
  const initialDevice = useRef(device);
  useEffect(() => {
    sessionStorage.setItem('sc-settings-preview', JSON.stringify(initialDevice.current));
    return () => { sessionStorage.removeItem('sc-settings-preview'); };
  }, []);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.settings) || JSON.stringify(device) !== JSON.stringify(initialDevice.current);
  const reset = () => {
    setDraft(null); setThemePref(initialDevice.current.theme); setMotionPref(initialDevice.current.motion); setLang(initialDevice.current.lang); setDevice(initialDevice.current);
  };
  useSettingsDraft('planner', dirty, async () => {
    if (draft) { await saved.update(() => draft); await saveKey('settings'); }
    initialDevice.current = device; sessionStorage.setItem('sc-settings-preview', JSON.stringify(device));
    // A change made during the request belongs to the next save.
    setDraft(current => current === draft ? null : current);
    setDevice(current => current === device ? { ...device } : current);
  }, reset);
  useEffect(() => {
    const preview = () => setDevice({ theme: getThemePref(), motion: getMotionPref(), lang: getLang() });
    window.addEventListener('settings-preview', preview);
    return () => window.removeEventListener('settings-preview', preview);
  }, []);
  return <SettingsContext.Provider value={{ settings: draft ?? saved.settings, update: fn => {
    const current = currentSettings.current;
    const next = fn(current);
    if (next.setupDone !== current.setupDone || next.tourDone !== current.tourDone || next.setupAgain !== current.setupAgain) {
      saved.update(s => ({ ...s, setupDone: next.setupDone, tourDone: next.tourDone, setupAgain: next.setupAgain }));
    } else {
      currentSettings.current = next;
      setDraft(next);
    }
  } }}>{children}</SettingsContext.Provider>;
}

export function SettingsFrame({ tab, children }: { tab: 'planner' | 'account' | 'server' | 'personalize'; children: ReactNode }) {
  const { settings } = useSettings();
  const T = dict(settings.lang ?? getLang());
  const draftStatus = useSettingsDraftStatus();
  const A = useA();
  const { user } = useAccount();
  const { status } = useDoc('settings', defaultSettings);
  const previousStatus = useRef(status);
  const [showConflict, setShowConflict] = useState(false);
  useEffect(() => {
    const changed = previousStatus.current !== status;
    previousStatus.current = status;
    if (status !== 'conflict' || !changed) return;
    setShowConflict(true);
    const timer = window.setTimeout(() => setShowConflict(false), 5000);
    return () => window.clearTimeout(timer);
  }, [status]);
  const tabs = [
    { id: 'planner', href: '/settings', label: A.tabPlanner },
    { id: 'personalize', href: '/personalize', label: T.personalize.title },
    { id: 'account', href: '/settings/account', label: A.tabAccount },
    ...(user.isAdmin ? [{ id: 'server', href: '/settings/server', label: A.tabServer }] : []),
  ];
  return (
    <div className="settings-frame">
      <div className="title-row">
        <SettingsSearch />
        <div>
          <h1>{tab === 'personalize' ? T.personalize.title : T.settingsTitle}</h1>
          <p className="sub">{tab === 'planner' ? T.settingsDraft.about : tab === 'personalize' ? T.personalize.intro : `${user.name} · ${user.email}`}</p>
          <span className="settings-save" role="status" aria-live="polite">{draftStatus.dirty || status === 'saved' ? '' : status === 'conflict' && !showConflict ? '' : T.save[status]}</span>
        </div>
      </div>
      <nav className="tabs settings-tabs" aria-label={T.settingsTitle}>
        {tabs.map((x) => <a key={x.id} href={x.href} onClick={onLinkClick} aria-current={tab === x.id ? 'page' : undefined}>{x.label}</a>)}
      </nav>
      {children}
    </div>
  );
}
