import { useRef, useState } from 'react';
import { Pop } from './Pop';
import { IconCaret } from './Icons';
import { monthOf, displayWeekOf as weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { navigate } from '../lib/router';
import { useSettings } from '../App';
import { featureOn } from '../lib/model';
export function CalendarView({ view, date }: { view: 'day' | 'week' | 'month' | 'agenda'; date: string }) {
  const T = useT();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const href = (v: typeof view, d: string) => `/${v}/${v === 'week' ? weekOf(d) : v === 'month' ? monthOf(d) : d}`;
  return <div className="calendar-view">
    <button ref={trigger} type="button" className="btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>{T.calendarViews[view]}<IconCaret /></button>
    <Pop triggerRef={trigger} open={open} onClose={() => setOpen(false)} title={T.calendarViews[view]} className="calendar-menu">
      {(['month', 'week', 'day', 'agenda'] as const).filter(v => v !== 'month' || featureOn(settings, 'longTerm')).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => {setOpen(false); navigate(href(v, date));}}>{T.calendarViews[v]}</button>)}
      <label>{T.calendarViews.jump}<input aria-label={T.calendarViews.jump} type="date" value={date} onChange={e => { if (e.target.validity.valid && e.target.value) {setOpen(false); navigate(href(view, e.target.value));} }} /></label>
    </Pop>
  </div>;
}
