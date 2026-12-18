// Task templates: saving a list of tasks as a template and applying one.
import {  OverlayDialog } from '../../components/OverlayDialog';
import {  useState } from 'react';
import {  duration } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import {  type TaskList, type TaskTemplate, type TaskTemplateItem } from '../../lib/model';


export function TemplatePreview({ items }: { items: TaskTemplateItem[] }) {
  return <ul>{items.map((item, i) => (
    <li key={i}>
      {item.text}
      {item.estimate ? <span className="muted"> · {duration(item.estimate)}</span> : null}
      {item.tags?.map((tag) => <span className="muted" key={tag}> #{tag}</span>)}
      {item.steps?.length ? <TemplatePreview items={item.steps} /> : null}
    </li>
  ))}</ul>;
}

export function TaskTemplatesDialog({ mode, templates, lists, destination, onSave, onApply, onDelete, onClose }: {
  mode: 'save' | 'browse'; templates: TaskTemplate[]; lists: TaskList[]; destination: string;
  onSave: (name: string) => void; onApply: (template: TaskTemplate, destination: string) => void;
  onDelete: (template: TaskTemplate) => void; onClose: () => void;
}) {
  const T = useT();
  const W = T.tkTemplates;
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState('');
  const [target, setTarget] = useState(destination);
  const template = templates.find((entry) => entry.id === chosen) ?? templates[0];
  const list = lists.find((entry) => entry.id === target) ?? lists[0];
  const saving = mode === 'save';
  const form = saving
    ? { onSubmit: (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); } }
    : template
      ? { onSubmit: (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); onApply(template, list.id); } }
      : undefined;
  const footer = saving ? <>
    <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
    <button type="submit" className="btn primary" disabled={!name.trim()}>{W.saveAs}</button>
  </> : template ? <>
    <button type="button" className="btn ghost danger" onClick={() => onDelete(template)}>{W.delete}</button>
    <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
    <button type="submit" className="btn primary">{W.addTo(list.name)}</button>
  </> : <button type="button" className="btn ghost" onClick={onClose}>{T.close}</button>;
  return <OverlayDialog className="tk-template-dialog" labelledBy="tk-template-title"
    title={saving ? W.saveAs : W.title} onClose={onClose} form={form} footer={footer}>
    {saving ? (
      <label className="field"><span>{W.name}</span>
        <input className="input" data-overlay-focus="" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
    ) : template ? <>
      <label className="field"><span>{W.choose}</span>
        <select className="input" data-overlay-focus="" value={template.id} onChange={(e) => setChosen(e.target.value)}>
          {templates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <div className="tk-template-preview"><TemplatePreview items={template.items} /></div>
      <label className="field"><span>{W.target}</span>
        <select className="input" value={list.id} onChange={(e) => setTarget(e.target.value)}>
          {lists.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
    </> : <p className="muted">{W.empty}</p>}
  </OverlayDialog>;
}

/** The lists of one's own in the side column: pick, rename, colour, delete (with its tasks, undoable), add. */
