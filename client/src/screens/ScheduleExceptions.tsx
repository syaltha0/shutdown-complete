import { useEffect, useState } from 'react';
import { useT } from '../lib/i18n';
import { addDays, today, fmtDay } from '../lib/dates';
import { uid, type Settings, type ScheduleException } from '../lib/model';
import { weekdayOf, onItsWeek } from '../lib/repeat';
import { Switch } from '../components/SettingRow';
import { IconX } from '../components/Icons';

/** Days off for the weekly schedule: a compact list, and one aligned line to add another. */
export function ScheduleExceptions({ settings, update, selection, onClose }: { onClose: () => void; selection?: { from: string; to: string }; settings: Settings; update: (f: (s: Settings) => Settings) => void }) {
  const W = useT();
  const T = W.scheduleExceptions;
  const [from, setFrom] = useState(today()), [to, setTo] = useState(today()), [label, setLabel] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => { if (selection) { setFrom(selection.from); setTo(selection.to); setEditing(null); setLabel(''); setApplies('all'); } }, [selection]);
  const [applies, setApplies] = useState<'all' | string[]>('all');
  const choices = [...(settings.schedule ?? []).map(r => ({ id: r.id, name: r.label })), ...(settings.templates ?? []).map(t => ({ id: t.id, name: t.name }))];
  const list = settings.exceptions ?? [];
  function preview(e: ScheduleException) {
    const days: string[] = []; let count = 0;
    for (let d = e.from, n = 0; d <= e.to && n < 3660; d = addDays(d, 1), n++) {
      const includes = (id: string) => e.applies === 'all' || e.applies.includes(id);
      const blocks = (settings.schedule ?? []).filter(r => includes(r.id) && r.since <= d && r.days.includes(weekdayOf(d)) && onItsWeek(r, d)).length
        + (settings.templates ?? []).filter(t => includes(t.id) && t.days.includes(weekdayOf(d))).reduce((n, t) => n + t.blocks.length, 0);
      if (blocks) { days.push(fmtDay(d, { day: 'numeric', month: 'short' })); count += blocks; }
    }
    return W.dayOffPreview(count, days.join(', ') || '—');
  }
  const draft = { id: '', from, to, label, applies };
  const range = (e: { from: string; to: string }) => e.from === e.to ? fmtDay(e.from, { day: 'numeric', month: 'short', year: 'numeric' }) : `${fmtDay(e.from, { day: 'numeric', month: 'short' })} – ${fmtDay(e.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return (
    <div id="s-exceptions">
      {!selection && !editing && list.length > 0 && <div className="set-list">{list.map(e => (
        <div key={e.id} className="set-item exception-item">
          <span><button type="button" className="card-link exception-edit" onClick={() => { setFrom(e.from); setTo(e.to); setLabel(e.label); setApplies(e.applies); setEditing(e.id); }}>{e.label || W.dayOff.title}</button><small className="num">{range(e)}</small></span>
          <button type="button" className="btn ghost icon" aria-label={`${T.remove}: ${e.label}`} title={T.remove} onClick={() => update(s => ({ ...s, exceptions: (s.exceptions ?? []).filter(x => x.id !== e.id) }))}><IconX /></button>
        </div>
      ))}</div>}
      {(selection || editing) && <><div className="exception-editor">
        {!selection && <><div className="field"><label htmlFor="ex-from">{T.from}</label><input className="input date" id="ex-from" type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="ex-to">{T.to}</label><input className="input date" id="ex-to" type="date" min={from} value={to} onChange={e => setTo(e.target.value)} /></div></>}
        <div className="field grow"><label htmlFor="ex-label">{W.dayOff.name}</label><input className="input" id="ex-label" value={label} onChange={e => setLabel(e.target.value)} /></div>
        <label className="switch-line"><Switch checked={applies === 'all'} onChange={e => setApplies(e.target.checked ? 'all' : [])} />{T.all}</label>
        <button className="btn primary" type="button" disabled={!from || !to || from > to || (applies !== 'all' && !applies.length)} onClick={() => { update(s => {
          const rest = (s.exceptions ?? []).filter(e => e.id !== editing);
          const same = rest.some(e => e.from === from && e.to === to && e.label.trim() === label.trim() && JSON.stringify(e.applies === 'all' ? 'all' : [...e.applies].sort()) === JSON.stringify(applies === 'all' ? 'all' : [...applies].sort()));
          return { ...s, exceptions: same ? rest : [...rest, { ...draft, id: editing ?? uid(), label: label.trim() }] };
        }); onClose(); }}>{editing ? W.settingsUi.change : W.dayOff.mark}</button>
      </div>
      {applies !== 'all' && <fieldset className="set-choices"><legend>{T.selected}</legend>{choices.map(c => <label key={c.id} className="switch-line"><Switch checked={applies.includes(c.id)} onChange={e => setApplies(e.target.checked ? [...applies, c.id] : applies.filter(id => id !== c.id))} />{c.name}</label>)}</fieldset>}
      <p className="set-note" data-testid="exception-preview">{from && to && from <= to ? preview(draft) : '—'}</p>
      {list.filter(e => e.from <= to && from <= e.to).map(e => <div className="exception-existing" key={e.id}><span>{e.label || W.dayOff.title}</span><button className="card-link" type="button" onClick={() => { update(s => ({ ...s, exceptions: (s.exceptions ?? []).filter(x => x.id !== e.id) })); onClose(); }}>{T.remove}</button></div>)}
      </>}
    </div>
  );
}
