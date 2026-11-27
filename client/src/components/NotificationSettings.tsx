import { useState } from 'react';
import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { notifyView } from '../lib/notify';
import { pushSupported, setPush, usePush } from '../lib/push';
import { isIOS, isStandalone } from '../lib/pwa';
import type { NotifyChoices } from '../lib/model';
import { SettingRow, Switch, SwitchRow } from './SettingRow';

/** Settings → Notifications: whether this device gets them while the app is closed, then which ones, one row each. */
export function NotificationSettings() {
  const T = useT(), N = T.notif, W = T.settingsUi;
  const { settings, update } = useSettings();
  const enabled = usePush();
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const n = notifyView(settings);
  const set = (patch: Partial<NotifyChoices>) => update((s) => ({ ...s, notify: { ...s.notify, ...patch } }));
  const supported = pushSupported();
  const [, recheck] = useState(0);
  const ua = navigator.userAgent;
  const help = isIOS() ? N.iosHelp : /Android/i.test(ua) ? N.android : /Edg/i.test(ua) ? N.edge : /Firefox/i.test(ua) ? N.firefox : /Chrome|Chromium/i.test(ua) ? N.chrome : /Safari/i.test(ua) ? N.safari : N.generic;
  const blocked = supported && 'Notification' in window && Notification.permission === 'denied';
  const on = supported && !blocked && enabled === true;
  const about = !supported ? (isIOS() && !isStandalone() ? N.ios : N.unavailable) : blocked ? N.blocked : on ? W.pushOn : W.pushOff;
  const toggle = async (v: boolean) => {
    setBusy(true); setError(false);
    try { await setPush(v, T); } catch { setError(true); } finally { setBusy(false); }
  };
  const test = async () => { try { await (await navigator.serviceWorker.ready).showNotification(N.test); } catch { setError(true); } };
  const timed = (id: string, title: string, about: string, key: 'morning' | 'evening', at: string, atKey: 'morningAt' | 'eveningAt') => (
    <SettingRow id={id} title={title} about={about} inline>
      <input type="time" className="input num time" aria-label={`${title}: ${N.at}`} value={at} disabled={!on || !n[key]} onChange={(e) => set({ [atKey]: e.target.value || undefined })} />
      <Switch aria-labelledby={id} checked={n[key]} disabled={!on} onChange={(e) => set({ [key]: e.target.checked })} />
    </SettingRow>
  );
  return (
    <section className="set-rows notif-panel" aria-labelledby="s-notif" data-state={!supported ? 'unsupported' : blocked ? 'blocked' : on ? 'on' : 'off'}>
      <h3 id="s-notif" className="sr-only" tabIndex={-1}>{N.title}</h3>
      <SettingRow id="s-push" title={W.pushTitle} about={about} inline
        body={(blocked || error) && <>
          {blocked && <details className="set-help"><summary>{N.help}</summary><p>{help}</p><button type="button" className="btn" onClick={() => recheck(v => v + 1)}>{N.recheck}</button></details>}
          {error && <p className="err-line" role="alert">{T.pushError}</p>}
        </>}>
        {on && <button type="button" className="btn ghost sm" onClick={() => void test()}>{W.pushTest}</button>}
        <Switch aria-labelledby="s-push" checked={on} disabled={!supported || blocked || enabled == null || busy} onChange={(e) => void toggle(e.target.checked)} />
      </SettingRow>
      <SwitchRow id="s-notif-focus" title={W.focusEndsTitle} about={N.focusEnds} checked={n.focus} disabled={!on} onChange={(v) => set({ focus: v })} />
      {timed('s-notif-morning', W.morningTitle, N.morning, 'morning', n.morningAt, 'morningAt')}
      {timed('s-notif-evening', W.eveningTitle, N.evening, 'evening', n.eveningAt, 'eveningAt')}
      <SwitchRow id="s-notif-weekends" title={W.weekendsTitle} about={W.weekendsAbout} checked={n.weekends} disabled={!on || (!n.morning && !n.evening)} onChange={(v) => set({ weekends: v })} />
    </section>
  );
}
