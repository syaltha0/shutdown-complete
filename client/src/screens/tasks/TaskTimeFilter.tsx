import { useRef, useState } from 'react';
import { IconHourglass } from '../../components/Icons';
import { Pop } from '../../components/Pop';
import { duration } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import type { EstimateFilter } from '../../lib/taskSearch';

export function TaskTimeFilter({ value, onChange }: {
  value?: EstimateFilter;
  onChange: (value?: EstimateFilter) => void;
}) {
  const W = useT().tkTimeFilter;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const label = value === 'none' ? W.missing : value ? `≤ ${duration(value)}` : '';
  const choose = (limit?: EstimateFilter) => {
    onChange(limit);
    setOpen(false);
  };
  return <div className="tk-time-filter">
    <button type="button" className="tk-time-trigger" ref={trigger} aria-haspopup="dialog" aria-expanded={open}
      title={W.title} aria-label={label ? `${W.title} · ${label}` : W.title}
      onClick={() => {
        setCustom(typeof value === 'number' ? String(value) : '');
        setOpen(!open);
      }}>
      <IconHourglass />{label && <span className="num">{label}</span>}
    </button>
    <Pop open={open} title={W.title} triggerRef={trigger} onClose={() => setOpen(false)}
      className="tk-time-pop" align="right" floating>
      <p className="muted">{W.hint}</p>
      <div className="tk-time-options">
        {[15, 30, 45, 60].map(minutes => <button type="button" key={minutes} className="btn"
          aria-pressed={value === minutes} onClick={() => choose(minutes)}>{duration(minutes)}</button>)}
      </div>
      <form onSubmit={event => { event.preventDefault(); choose(Number(custom)); }}>
        <label>{W.minutes}
          <input className="input num" type="number" inputMode="numeric" min="1" max="1440" required
            value={custom} onChange={e => setCustom(e.target.value)} />
        </label>
        <button className="btn primary" type="submit">{W.apply}</button>
      </form>
      <div className="tk-time-other">
        <button type="button" className="btn ghost" aria-pressed={value === 'none'} onClick={() => choose('none')}>{W.missing}</button>
        <button type="button" className="btn ghost" aria-pressed={value === undefined} onClick={() => choose()}>{W.any}</button>
      </div>
    </Pop>
  </div>;
}
