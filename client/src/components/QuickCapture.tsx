import { useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { clockText, today } from '../lib/dates';
import { emptyInbox, uid, type InboxDoc } from '../lib/model';
import { useDoc, updateKey } from '../lib/useDoc';
import { useSettings } from '../App';
import { captureTask, insertCaptured, parseTaskDraft, unknownTaskLists } from '../lib/taskQuickAdd';
import { OverlayDialog } from './OverlayDialog';

export function QuickCapture({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const T = useT();
  const { settings } = useSettings();
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const saving = useRef(false);
  const draft = parseTaskDraft(text, inbox?.lists ?? [], today(), settings.smartTaskSyntax !== false);
  const save = async () => {
    if (saving.current || !inbox || !draft.text) return;
    saving.current = true; setBusy(true); setError(false);
    try {
      await updateKey<InboxDoc>('inbox', emptyInbox, d => ({ ...d, items: insertCaptured(d.items, captureTask(d, { ...draft, id: uid(), done: false, created: new Date().toISOString() }, settings), settings) }));
      onSaved();
    } catch { saving.current = false; setBusy(false); setError(true); }
  };
  return <OverlayDialog className="quick-capture" title={T.quickCapture.title} busy={busy} onClose={onClose}
    form={{ onSubmit: event => { event.preventDefault(); void save(); } }}
    footer={<button type="submit" className="btn primary" disabled={busy || !inbox || !draft.text}>{busy ? T.save.saving : T.quickCapture.add}</button>}>
      <input data-overlay-focus aria-label={T.quickCapture.title} placeholder={T.quickCapture.placeholder} value={text} onChange={e => setText(e.target.value)} readOnly={busy} onKeyDown={e => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault(); }} />
      <p className="hint">{settings.smartTaskSyntax !== false && unknownTaskLists(text, inbox?.lists ?? []).map(name => <span key={name}>{T.unknownTaskList(name)} </span>)}{draft.text} {draft.due} {draft.dueTime && clockText(draft.dueTime)}</p>
      {error && <p role="alert">{T.palette.error}</p>}
  </OverlayDialog>;
}
