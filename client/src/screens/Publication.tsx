import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { exportText } from '../lib/export';
import { SettingDisclosure, Switch } from '../components/SettingRow';

/** A private, read-only calendar address of the account's plans, for other calendar apps. */
export function CalendarPublication() {
  const T = useT(), P = T.publication, W = T.settingsUi;
  const [active, setActive] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState(false);
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone), [tasks, setTasks] = useState(false), [busyOnly, setBusyOnly] = useState(false), [savedBusy, setSavedBusy] = useState(false), [url, setUrl] = useState('');
  useEffect(() => { api.calendarFeed().then((s) => { setActive(!!s); if (s) { setZone(s.timezone); setTasks(!!s.tasks); setBusyOnly(!!s.busy); setSavedBusy(!!s.busy); } }).catch(() => setError(true)).finally(() => setBusy(false)); }, []);
  async function run(disable = false) {
    setBusy(true); setError(false); setUrl('');
    try {
      if (disable) { await api.disableCalendarFeed(); setActive(false); setSavedBusy(false); }
      else { const r = await api.createCalendarFeed(zone, !busyOnly && tasks, busyOnly); setUrl(location.origin + r.path); setActive(true); setSavedBusy(busyOnly); }
    } catch { setError(true); } finally { setBusy(false); }
  }
  return (
    <SettingDisclosure id="publication-title" title={P.title} about={W.publishAbout} summary={active ? `${W.on} · ${savedBusy ? P.busyOnly : P.fullDetails}` : W.off} action={active ? W.edit : W.setUp}
      list={error && <p role="alert" className="err-line">{P.error}</p>}>
      <p className="set-note">{P.about}</p>
      <div className="set-fields">
        <div className="field"><label htmlFor="pub-zone">{P.zone}</label><input id="pub-zone" className="input" value={zone} onChange={(e) => setZone(e.target.value)} /></div>
        <div className="field"><label htmlFor="pub-mode">{P.detail}</label><select id="pub-mode" className="input" value={busyOnly ? 'busy' : 'full'} onChange={(e) => setBusyOnly(e.target.value === 'busy')}><option value="full">{P.fullDetails}</option><option value="busy">{P.busyOnly}</option></select></div>
        {!busyOnly && <label className="switch-line"><Switch checked={tasks} onChange={(e) => setTasks(e.target.checked)} />{P.tasks}</label>}
      </div>
      <div className="row-actions"><button type="button" className="btn primary" disabled={busy || !zone} onClick={() => run()}>{active ? P.renew : P.create}</button>
        {active && <button type="button" className="btn" disabled={busy} onClick={() => run(true)}>{P.disable}</button>}</div>
      {url && <input className="input" aria-label={P.title} readOnly value={url} onFocus={(e) => e.target.select()} />}
    </SettingDisclosure>
  );
}

/** Markdown and CSV copies made in the browser from the backup file. */
export function useExportDownload() {
  const T = useT();
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  async function download(format: 'markdown' | 'blocks' | 'metrics') {
    setBusy(true); setError(false);
    try {
      const res = await fetch('/api/export');
      if (!res.ok) throw new Error();
      const data = await res.json();
      const url = URL.createObjectURL(new Blob([exportText(data.docs, format, T)], { type: format === 'markdown' ? 'text/markdown;charset=utf-8' : 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = `shutdown-complete-${format}.${format === 'markdown' ? 'md' : 'csv'}`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError(true); } finally { setBusy(false); }
  }
  return { busy, error, download };
}
