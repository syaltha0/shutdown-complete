import { useState } from 'react';
import { emptyInbox, type InboxDoc } from '../lib/model';
import { useDoc, updateKey } from '../lib/useDoc';
import { useT } from '../lib/i18n';
import { offerUndo } from '../lib/undo';
import { fileIdentity, mergeImport, parseImport, type Source, type Parsed } from '../lib/import/tasks';
import { Switch } from '../components/SettingRow';

/** Tasks from Todoist or TickTick: choose the export file, see what comes in, then add it. */
export function TaskImport({ onClose }: { onClose: () => void }) {
  const T = useT().taskImport;
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [source, setSource] = useState<Source>('todoist');
  const [file, setFile] = useState<{ text: string; name: string; identity: string } | null>(null);
  const [completed, setCompleted] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  let parsed: Parsed | null = null; try { parsed = file ? parseImport(file.text, source, file.name, completed) : null; } catch { /* error shown below */ }
  const next = inbox && parsed && file ? mergeImport(inbox, parsed, file.identity) : null;
  async function apply() {
    if (!file || !parsed || !inbox || busy) return;
    setBusy(true); setError(false);
    try {
      let added: string[] = [], lists: string[] = [];
      await updateKey<InboxDoc>('inbox', emptyInbox, doc => {
        const merged = mergeImport(doc, parsed!, file.identity);
        added = merged.items.filter(i => !doc.items.some(t => t.id === i.id)).map(i => i.id);
        lists = (merged.lists ?? []).filter(l => !doc.lists?.some(t => t.id === l.id)).map(l => l.id);
        return merged;
      });
      offerUndo(T.result(added.length), () => { void updateKey<InboxDoc>('inbox', emptyInbox, doc => ({ ...doc, items: doc.items.filter(i => !added.includes(i.id)), lists: doc.lists?.filter(l => !lists.includes(l.id) || doc.items.some(i => i.list === l.id && !added.includes(i.id))) })); });
      setFile(null); onClose();
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <div className="set-form" data-testid="task-import" aria-busy={busy}>
    <div className="set-fields">
      <div className="field"><label htmlFor="ti-source">{T.source}</label>
        <select id="ti-source" className="input" disabled={busy} value={source} onChange={e => { setSource(e.target.value as Source); setFile(null); setError(false); }}><option value="todoist">{T.todoist}</option><option value="ticktick">{T.ticktick}</option></select></div>
      <div className="field grow"><label htmlFor="ti-file">{T.file}</label>
        <input id="ti-file" className="input" type="file" accept=".csv,text/csv" disabled={busy} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setBusy(true); setFile(null); setError(false); try { const text = await f.text(); parseImport(text, source, f.name); setFile({ text, name: f.name, identity: await fileIdentity(text, source) }); } catch { setError(true); } finally { setBusy(false); } }} /></div>
      <label className="switch-line"><Switch checked={completed} disabled={busy} onChange={e => setCompleted(e.target.checked)} />{T.completed}</label>
    </div>
    {parsed && next && inbox && <div className="set-preview" data-testid="task-import-preview">
      <h4>{T.preview}</h4><p>{T.count(next.items.length - inbox.items.length, (next.lists?.length ?? 0) - (inbox.lists?.length ?? 0))}</p>
      <ul>{parsed.tasks.slice(0, 5).map((t, i) => <li key={i}>{t.listName}: {t.text}</li>)}</ul>
      <p className="muted">{T.duplicates(parsed.tasks.length - (next.items.length - inbox.items.length))} · {T.skipped(parsed.skipped.length)}</p>
      {!!parsed.skipped.length && <ul className="muted">{parsed.skipped.map(s => <li key={s.row}>{s.row}: {T.reasons[s.reason]}</li>)}</ul>}
      <button type="button" className="btn primary" disabled={busy} onClick={() => void apply()}>{T.confirm}</button>
    </div>}
    {(error || (file && !parsed)) && <p className="err-line" role="alert">{T.error}</p>}
    <div className="row-actions"><button type="button" className="btn" disabled={busy} onClick={onClose}>{T.cancel}</button></div>
  </div>;
}
