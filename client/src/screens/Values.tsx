import { useState } from 'react';
import { useSettings } from '../App';
import { IconLeft, IconPencil, IconRight } from '../components/Icons';
import { MenuButton } from '../components/SettingRow';
import { addWeeks, displayWeekDays, displayWeekOf, fmtDay, longDate, rangeLabel, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { rove } from '../lib/roving';
import { emptyDay, uid, type DayDoc, type ValueDef } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { offerUndo } from '../lib/undo';
import { updateKey, useRange } from '../lib/useDoc';
import { toggleValue, valueKept, valueOfWeek } from '../lib/values';
import '../styles/values.css';

const MAX_VALUES = 30;

/** Daily values: looking back in the evening, a mark for every value the day was true to. A day without a mark is only unmarked, never counted against anyone. */
export function Values({ week }: { week: string }) {
  const T = useT(), V = T.values, { settings, update } = useSettings();
  const values = settings.values ?? [], t = today(), days = displayWeekDays(week);
  const { docs, error, retry } = useRange<DayDoc>(`day:${days[0]}`, `day:${days[6]}`);
  const [name, setName] = useState(''), [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const get = (d: string) => docs?.get(`day:${d}`);
  const change = (f: (list: ValueDef[]) => ValueDef[]) => update((s) => ({ ...s, values: f(s.values ?? []) }));
  const add = (names: readonly string[]) => change((list) => [...list, ...names.map((n) => ({ id: uid(), name: n }))].slice(0, MAX_VALUES));
  const rename = () => {
    if (editing?.name.trim()) change((list) => list.map((v) => v.id === editing.id ? { ...v, name: editing.name.trim() } : v));
    setEditing(null);
  };
  const move = (id: string, step: number) => change((list) => {
    const next = [...list], at = next.findIndex((v) => v.id === id), to = at + step;
    if (at < 0 || to < 0 || to >= next.length) return list;
    [next[at], next[to]] = [next[to], next[at]];
    return next;
  });
  const remove = (value: ValueDef, at: number) => {
    change((list) => list.filter((v) => v.id !== value.id));
    offerUndo(V.removed(value.name), () => change((list) => list.some((v) => v.id === value.id) ? list : [...list.slice(0, at), value, ...list.slice(at)]), 6000);
  };
  // Tab reaches the marks once, at today (or the week's last open day); arrows go on from there
  const stop = Math.max(0, days.findLastIndex((d) => d <= t));
  const focus = valueOfWeek(values, week), current = displayWeekOf(t);
  const link = (id: string) => ({ href: `/values/${id}`, onClick: onLinkClick });
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, row: number, col: number) => {
    const [dr, dc] = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key] ?? [0, 0];
    if (!dr && !dc) return;
    const next = e.currentTarget.closest('.vl-list')?.querySelector<HTMLButtonElement>(`[data-cell="${row + dr}:${col + dc}"]:not(:disabled)`);
    if (next) { e.preventDefault(); next.focus(); }
  };

  return <div className="values-screen">
    <div className="title-row"><div><h1>{V.title}</h1><p className="sub">{V.about}</p></div>
      <div className="stepper">
        <a className="btn icon" {...link(addWeeks(week, -1))} aria-label={T.prevWeek}><IconLeft /></a>
        <a className="btn" {...link(current)}>{rangeLabel(days[0], days[6])}</a>
        <a className="btn icon" {...link(addWeeks(week, 1))} aria-label={T.nextWeek}><IconRight /></a>
      </div>
    </div>
    {error && <div className="notice error"><span role="alert">{T.couldntLoadDays}</span> <button className="btn" onClick={retry}>{T.retry}</button></div>}
    {focus && values.length > 1 && <div className="vl-focus"><span>{V.weekFocus}</span><strong>{focus.name}</strong></div>}
    {values.length > 0 ? <div className="vl-list" aria-busy={!docs && !error}>
      <div className="vl-row vl-head" aria-hidden="true"><span className="vl-name" />{days.map((d) => <span key={d} className="vl-day" data-today={d === t || undefined}><small>{fmtDay(d, { weekday: 'short' })}</small><b className="num">{Number(d.slice(8))}</b></span>)}</div>
      <ul onFocus={rove}>{values.map((v, row) => {
        const kept = days.filter((d) => valueKept(get(d), v.id)).length;
        return <li className="vl-row" key={v.id} data-focus={(v.id === focus?.id && values.length > 1) || undefined}>
          {editing?.id === v.id
            ? <form className="vl-name" onSubmit={(e) => { e.preventDefault(); rename(); }}><input className="input" autoFocus maxLength={80} aria-label={V.name} value={editing.name} onChange={(e) => setEditing({ id: v.id, name: e.target.value })} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } }} /></form>
            : <span className="vl-name">{v.name}</span>}
          {days.map((d, col) => {
            const on = valueKept(get(d), v.id);
            return <button key={d} type="button" className="vl-cell" data-cell={`${row}:${col}`} data-roving tabIndex={row === 0 && col === stop ? 0 : -1} aria-pressed={on} disabled={!docs || d > t} aria-label={`${v.name}, ${longDate(d)}`}
              onKeyDown={(e) => arrows(e, row, col)} onClick={() => updateKey<DayDoc>(`day:${d}`, emptyDay, (x) => toggleValue(x, v.id))}><i /></button>;
          })}
          <span className="vl-count num"><span aria-hidden="true">{docs ? kept || '' : ''}</span>{docs && <span className="sr-only">{V.keptDays(kept)}</span>}</span>
          <MenuButton className="vl-menu" label={V.actions(v.name)} title={V.actions(v.name)} icon={<IconPencil />} items={[
            { key: 'rename', label: V.rename, onSelect: () => setEditing({ id: v.id, name: v.name }) },
            ...(row > 0 ? [{ key: 'up', label: T.habitUp, onSelect: () => move(v.id, -1) }] : []),
            ...(row < values.length - 1 ? [{ key: 'down', label: T.habitDown, onSelect: () => move(v.id, 1) }] : []),
            { key: 'remove', label: V.remove, onSelect: () => remove(v, row) },
          ]} />
        </li>;
      })}</ul>
    </div> : <div className="vl-empty"><p>{V.empty}</p><div className="vl-starters">
      <button type="button" className="btn primary" onClick={() => add(V.starters)}>{V.useStarters}</button>
      <button type="button" className="btn" onClick={() => add(V.franklin)}>{V.useFranklin}</button>
    </div><p className="muted">{V.starters.join(' · ')}</p></div>}
    {values.length < MAX_VALUES && <form className="vl-add" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; add([name.trim()]); setName(''); }}>
      <input className="input" maxLength={80} aria-label={V.name} placeholder={V.placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" type="submit" disabled={!name.trim()}>{V.add}</button>
    </form>}
  </div>;
}
