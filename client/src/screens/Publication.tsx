import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { downloadText, exportText, focusSessionsCsv } from '../lib/export';
import { SettingDisclosure, Switch } from '../components/SettingRow';

const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A private, read-only calendar address of the account's plans, for other calendar apps. */
export function CalendarPublication() {
  const T = useT(), P = T.publication, W = T.settingsUi;
  const [active, setActive] = useState(false), [busy, setBusy] = useState(true), [error, setError] = useState(false);
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone), [tasks, setTasks] = useState(false), [busyOnly, setBusyOnly] = useState(false), [savedBusy, setSavedBusy] = useState(false), [url, setUrl] = useState('');
  const [bills, setBills] = useState(false), [assessments, setAssessments] = useState(false);
  useEffect(() => {
    api.calendarFeed().then((s) => {
      setActive(!!s);
      if (!s) return;
      setZone(s.timezone);
      setTasks(!!s.tasks);
      setBusyOnly(!!s.busy);
      setSavedBusy(!!s.busy);
      setBills(!!s.bills);
      setAssessments(!!s.assessments);
    }).catch(() => setError(true)).finally(() => setBusy(false));
  }, []);
  async function run(disable = false) {
    setBusy(true); setError(false); setUrl('');
    try {
      if (disable) { await api.disableCalendarFeed(); setActive(false); setSavedBusy(false); setBills(false); setAssessments(false); }
      else {
        const r = await api.createCalendarFeed(zone, { busy: busyOnly, tasks, bills, assessments });
        setUrl(location.origin + r.path);
        setActive(true);
        setSavedBusy(busyOnly);
        if (busyOnly) { setTasks(false); setBills(false); setAssessments(false); }
      }
    } catch { setError(true); } finally { setBusy(false); }
  }
  return (
    <SettingDisclosure id="publication-title" title={P.title} about={W.publishAbout} summary={active ? `${W.on} · ${savedBusy ? P.busyOnly : P.fullDetails}` : W.off} action={active ? W.edit : W.setUp}
      list={error && <p role="alert" className="err-line">{P.error}</p>}>
      <p className="set-note">{P.about}</p>
      <div className="set-fields">
        <div className="field"><label htmlFor="pub-zone">{P.zone}</label><input id="pub-zone" className="input" value={zone} onChange={(e) => setZone(e.target.value)} /></div>
        <div className="field"><label htmlFor="pub-mode">{P.detail}</label><select id="pub-mode" className="input" value={busyOnly ? 'busy' : 'full'} onChange={(e) => setBusyOnly(e.target.value === 'busy')}><option value="full">{P.fullDetails}</option><option value="busy">{P.busyOnly}</option></select></div>
      </div>
      {!busyOnly && <div className="set-subs narrow">
        <label className="set-sub"><b>{P.tasks}</b><Switch aria-label={P.tasks} checked={tasks} onChange={(e) => setTasks(e.target.checked)} /></label>
        <label className="set-sub"><span><b>{P.bills}</b><small id="pub-bills-about">{P.billsAbout}</small></span><Switch aria-label={P.bills} aria-describedby="pub-bills-about" checked={bills} onChange={(e) => setBills(e.target.checked)} /></label>
        <label className="set-sub"><span><b>{P.assessments}</b><small id="pub-assessments-about">{P.assessmentsAbout}</small></span><Switch aria-label={P.assessments} aria-describedby="pub-assessments-about" checked={assessments} onChange={(e) => setAssessments(e.target.checked)} /></label>
      </div>}
      <div className="row-actions"><button type="button" className="btn primary" disabled={busy || !zone} onClick={() => run()}>{active ? P.renew : P.create}</button>
        {active && <button type="button" className="btn" disabled={busy} onClick={() => run(true)}>{P.disable}</button>}</div>
      {url && <input className="input set-made-url" aria-label={P.title} readOnly value={url} onFocus={(e) => e.target.select()} />}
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
      downloadText(`shutdown-complete-${format}.${format === 'markdown' ? 'md' : 'csv'}`, exportText(data.docs, format, T),
        format === 'markdown' ? 'text/markdown;charset=utf-8' : 'text/csv;charset=utf-8');
    } catch { setError(true); } finally { setBusy(false); }
  }
  async function downloadFocus(from: string, to: string) {
    setBusy(true); setError(false);
    try {
      const res = await fetch('/api/export');
      if (!res.ok) throw new Error();
      const data = await res.json();
      const suffix = from && to ? `-${from}-to-${to}` : from ? `-from-${from}` : to ? `-to-${to}` : '';
      downloadText(`shutdown-complete-focus${suffix}.csv`, focusSessionsCsv(data.docs, { from, to }, T), 'text/csv;charset=utf-8');
    } catch { setError(true); } finally { setBusy(false); }
  }
  return { busy, error, download, downloadFocus };
}

/** Individual focus sessions (timer and added afterwards) of a date range, as CSV. */
export function FocusSessionsExport() {
  const T = useT(), P = T.publication, W = T.settingsUi;
  const exporter = useExportDownload();
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return localIso(d); });
  const [to, setTo] = useState(() => localIso(new Date()));
  const invalid = Boolean(from && to && from > to);
  return (
    <SettingDisclosure id="s-focus-csv" title={P.focusCsvTitle} about={P.focusCsvAbout} action={W.downloadMenu}
      list={exporter.error && <p role="alert" className="err-line">{P.error}</p>}>
      <div className="set-fields"><div className="set-pair">
        <div className="field"><label htmlFor="focus-csv-from">{P.focusCsvFrom}</label><input id="focus-csv-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="focus-csv-to">{P.focusCsvTo}</label><input id="focus-csv-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </div></div>
      <div className="row-actions">
        <button type="button" className="btn primary" disabled={exporter.busy || invalid} onClick={() => void exporter.downloadFocus(from, to)}>{P.focusCsvDownload}</button>
      </div>
    </SettingDisclosure>
  );
}
