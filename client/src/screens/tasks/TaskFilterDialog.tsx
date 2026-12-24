import { useMemo, useState } from 'react';
import { OverlayDialog } from '../../components/OverlayDialog';
import { duration } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import { savedTaskSearch } from '../../lib/taskFilters';
import type { Item, SavedTaskFilter, TaskList } from '../../lib/model';

export function TaskFilterDialog({ initial, editing, items, lists, tags, date, onSave, onClose }: {
  initial: SavedTaskFilter;
  editing: boolean;
  items: Item[];
  lists: TaskList[];
  tags: string[];
  date: string;
  onSave: (filter: SavedTaskFilter) => void;
  onClose: () => void;
}) {
  const T = useT();
  const W = T.tkTimeFilter;
  const [filter, setFilter] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [minutes, setMinutes] = useState(String(typeof initial.estimate === 'number' ? initial.estimate : 30));
  const mode = typeof filter.estimate === 'number' ? 'limit' : filter.estimate ?? '';
  const preview = useMemo(() => {
    const matches = savedTaskSearch(filter, date);
    let count = 0, total = 0;
    for (const task of items) {
      if (!matches(task)) continue;
      count++;
      if (task.estimate && task.estimate > 0) total += task.estimate;
    }
    return { count, total };
  }, [items, filter, date]);
  const fields = [
    ['list', T.tkList, lists.map(l => [l.id, l.name])],
    ['tag', T.tkTags, tags.map(tag => [tag, tag])],
    ['priority', T.tkPriority, ['1', '5', '9'].map(p => [p, p])],
    ['status', T.tkFilterStatus, [['completed', T.tkViews.completed]]],
    ['date', T.tkDue, [['today', T.todayBtn], ['week', T.tkFilterWeek], ['late', T.tkFilterLate], ['none', T.tkNoDue], ['range', T.tkFilterRange]]],
  ] as const;
  return <OverlayDialog className="tk-filter-form" title={editing ? T.tkFilterEdit : T.tkFilterNew} onClose={onClose}
    form={{ onSubmit: event => { event.preventDefault(); if (name.trim()) onSave({ ...filter, name: name.trim() }); } }}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
      <button type="submit" className="btn primary" disabled={!name.trim()}>{T.tkFilterSave}</button>
    </>}>
    <label className="wide">{T.tkRename}
      <input className="input" name="name" data-overlay-focus required value={name} onChange={e => setName(e.target.value)} />
    </label>
    <label className="wide">{T.tkSearch}
      <input className="input" type="search" name="query" value={filter.query ?? ''}
        onChange={e => setFilter({ ...filter, query: e.target.value })} />
    </label>
    {fields.map(([key, label, options]) => <label key={key}>{label}
      <select name={key} aria-label={label} className="input" value={filter[key] ?? ''}
        onChange={e => setFilter({ ...filter, [key]: e.target.value })}>
        <option value="">{key === 'status' ? T.tkFilterOpen : T.tkFilterAny}</option>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>)}
    <label>{T.tkEstimate}
      <select className="input" name="estimate" value={mode} onChange={e => {
        const value = e.target.value;
        setFilter({ ...filter, estimate: value === 'limit' ? Number(minutes) : value === 'none' ? 'none' : undefined });
      }}>
        <option value="">{W.any}</option>
        <option value="limit">{W.limit}</option>
        <option value="none">{W.missing}</option>
      </select>
    </label>
    {filter.date === 'range' && <>
      <label>{T.timeReport.from}<input className="input" type="date" max={filter.to || undefined}
        value={filter.from ?? ''} onChange={e => setFilter({ ...filter, from: e.target.value })} /></label>
      <label>{T.timeReport.to}<input className="input" type="date" min={filter.from || undefined}
        value={filter.to ?? ''} onChange={e => setFilter({ ...filter, to: e.target.value })} /></label>
    </>}
    {mode === 'limit' && <label className="wide">{W.minutes}
      <input className="input num" type="number" name="minutes" inputMode="numeric" min="1" max="1440" required
        value={minutes} onChange={e => {
          setMinutes(e.target.value);
          setFilter({ ...filter, estimate: Number(e.target.value) });
        }} />
    </label>}
    <p className="wide tk-filter-preview num" role="status">{W.matches(preview.count)}
      {preview.total > 0 && <span className="muted"> · {W.total(duration(preview.total))}</span>}
    </p>
  </OverlayDialog>;
}
