import { useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { today } from '../lib/dates';
import { taskDraftDetails } from '../lib/tasks';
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
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || CSS.supports('field-sizing', 'content')) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [text]);
  const [literal, setLiteral] = useState(false);
  const smart = settings.smartTaskSyntax !== false && !literal;
  const draft = parseTaskDraft(text, inbox?.lists ?? [], today(), smart);
  const details = taskDraftDetails(T, draft, inbox?.lists);
  const unknown = smart ? unknownTaskLists(text, inbox?.lists ?? []) : [];
  const detected = details.length > 0 || unknown.length > 0;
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
    footer={<>
      {(detected || literal) && <button type="button" disabled={busy} className="card-link" onClick={() => {
        setLiteral(!literal);
        input.current?.focus();
      }}>{literal ? T.tkSmart : T.tkLiteral}</button>}
      <button type="submit" className="btn primary" disabled={busy || !inbox || !draft.text}>{busy ? T.save.saving : T.quickCapture.add}</button>
    </>}>
      <textarea ref={input} className="input" rows={1} enterKeyHint="done" data-overlay-focus
        aria-label={T.quickCapture.title} placeholder={smart ? T.quickCapture.placeholder : T.tkAddPhAny}
        value={text} readOnly={busy} onChange={e => {
          setText(e.target.value.replace(/[\r\n]+/g, ' '));
          if (!e.target.value) setLiteral(false);
        }}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }} />
      {(detected || literal) && <div className="capture-preview" role="status">
        <strong>{draft.text}</strong>
        {details.map(line => <span className="muted" key={line}>{line}</span>)}
        {unknown.map(name => <span className="muted" key={name}>{T.unknownTaskList(name)}</span>)}
      </div>}
      {error && <p role="alert">{T.palette.error}</p>}
  </OverlayDialog>;
}
