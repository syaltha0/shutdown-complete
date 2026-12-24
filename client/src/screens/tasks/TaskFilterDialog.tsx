import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconCaret } from '../../components/Icons';
import { OverlayDialog } from '../../components/OverlayDialog';
import { duration, numericDate } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import { savedTaskSearch } from '../../lib/taskFilters';
import type { Item, SavedTaskFilter, TaskList } from '../../lib/model';

export function TaskFilterBar({ filter, lists, index, count, onEdit, onDelete, onMove }: {
  filter: SavedTaskFilter; lists: TaskList[]; index: number; count: number;
  onEdit: () => void; onDelete: () => void; onMove: (delta: number) => void;
}) {
  const T = useT();
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (document.activeElement === document.body) (up.current ?? down.current)?.focus();
  }, [index]);
  const range = [
    filter.from && `${T.timeReport.from} ${numericDate(filter.from)}`,
    filter.to && `${T.timeReport.to} ${numericDate(filter.to)}`,
  ].filter(Boolean).join(' ');
  const due = filter.date === 'today' ? T.todayBtn : filter.date === 'week' ? T.tkFilterWeek
    : filter.date === 'late' ? T.tkFilterLate : filter.date === 'none' ? T.tkNoDue : range;
  const criteria = [
    filter.list && (lists.find(list => list.id === filter.list)?.name ?? T.tkFilterMissingList),
    filter.query && `“${filter.query}”`,
    filter.estimate === 'none' ? T.tkTimeFilter.missing : filter.estimate && `≤ ${duration(filter.estimate)}`,
    filter.tag && '@' + filter.tag,
    filter.priority && `${T.tkPriority} ${filter.priority}`,
    due,
    filter.status === 'completed' ? T.tkViews.completed : T.tkFilterOpen,
  ].filter(Boolean).join(' · ');
  return <div className="tk-done-bar tk-filter-bar" role="group" aria-label={filter.name}>
    <span className="tk-filter-criteria muted" title={criteria}>{criteria}</span>
    <div className="tk-filter-actions">
      <button type="button" className="btn ghost" onClick={onEdit}>{T.tkFilterEdit}</button>
      <button type="button" className="btn ghost" onClick={onDelete}>{T.tkDeleteAll}</button>
      {count > 1 && <>
        <span className="num muted" role="status">{index + 1} / {count}</span>
        {index > 0 && <button type="button" ref={up} className="btn ghost icon tk-filter-up"
          aria-label={T.tkFilterUp} title={T.tkFilterUp} onClick={() => { moved.current = true; onMove(-1); }}><IconCaret /></button>}
        {index < count - 1 && <button type="button" ref={down} className="btn ghost icon"
          aria-label={T.tkFilterDown} title={T.tkFilterDown} onClick={() => { moved.current = true; onMove(1); }}><IconCaret /></button>}
      </>}
    </div>
  </div>;
}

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
        {key === 'list' && filter.list && !lists.some(l => l.id === filter.list) &&
          <option value={filter.list}>{T.tkFilterMissingList}</option>}
        {key === 'tag' && filter.tag && !tags.includes(filter.tag) && <option value={filter.tag}>{filter.tag}</option>}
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
