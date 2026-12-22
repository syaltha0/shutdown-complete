import { useState } from 'react';
import { habitChain, habitLongest, habitState, planned, shift, type ChainDay } from '../lib/habits';
import { fmtDay, longDate } from '../lib/dates';
import { useT } from '../lib/i18n';
import { useRange } from '../lib/useDoc';
import { IconLeft, IconRight } from '../components/Icons';
import type { DayDoc, MetricDef } from '../lib/model';

type Props = {
  habits: MetricDef[];
  chosen?: string;
  onChoose: (id: string) => void;
  style: 'calendar' | 'links';
  onStyle: (style: 'calendar' | 'links') => void;
  today: string;
  /** the page's loaded days, oldest first, and their reader (null until loaded): the links run over New Year, the calendar does not */
  history: string[];
  getRecent: ((date: string) => DayDoc | null | undefined) | null;
  /** the earliest day the entry editor and Undo can work on (the page's loaded history) */
  editableFrom: string;
  weekStart: 0 | 1 | 6;
  current: (h: MetricDef) => number;
  units: (h: MetricDef, n: number) => string;
  onDay: (h: MetricDef, date: string) => void;
  onEdit: (h: MetricDef, date: string) => void;
  onToday: (h: MetricDef) => void;
};

/** "Don't break the chain": one habit's year as a wall calendar with an X on every done day, or its recent days as a hanging chain of links. */
export function HabitChain({ habits, chosen, onChoose, style, onStyle, today: t, history, getRecent, editableFrom, weekStart, current, units, onDay, onEdit, onToday }: Props) {
  const T = useT(), C = T.habitChain;
  const [year, setYear] = useState(Number(t.slice(0, 4)));
  const { docs, error, retry } = useRange<DayDoc>(`day:${year}-01-01`, `day:${year}-12-31`);
  const h = habits.find(x => x.id === chosen) ?? habits[0];
  if (!h) return <div className="hv-empty"><p>{C.empty}</p></div>;
  const get = (d: string) => docs?.get(`day:${d}`);
  const first = `${year}-01-01`, length = (Date.parse(`${year + 1}-01-01`) - Date.parse(first)) / 86400000;
  const dates = Array.from({ length }, (_, i) => shift(first, i));
  const days = docs ? habitChain(h, dates, get, t) : dates.map(date => ({ date, state: date > t ? 'future' : 'rest', left: false, right: false }) as ChainDay);
  const byMonth = Array.from({ length: 12 }, (_, m) => days.filter(d => Number(d.date.slice(5, 7)) === m + 1));
  const end = t < `${year}-12-31` ? t : `${year}-12-31`;
  const longest = docs ? habitLongest(h, dates, get, end) : 0, marks = days.filter(d => d.state === 'done').length;
  const thisYear = year === Number(t.slice(0, 4)), todayState = habitState(h, get(t), t);
  const columns = Array.from({ length: 7 }, (_, c) => T.habitWeekdays[((weekStart + c) % 7 + 6) % 7]);
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, date: string) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
    if (!step) return;
    const next = e.currentTarget.closest('.hc-year')?.querySelector<HTMLButtonElement>(`[data-date="${shift(date, step)}"]:not(:disabled)`);
    if (next) { e.preventDefault(); next.focus(); }
  };
  return <section className="hc" aria-label={C.view} aria-busy={!docs}>
    <div className="hc-head">
      <label className="hc-pick"><span>{C.pick}</span>
        <select className="input" value={h.id} onChange={e => onChoose(e.target.value)}>{habits.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </label>
      <div className="segmented" role="group" aria-label={C.style}>{(['calendar', 'links'] as const).map(x => <button key={x} className="btn ghost" aria-pressed={style === x} onClick={() => { setYear(Number(t.slice(0, 4))); onStyle(x); }}>{C[x]}</button>)}</div>
      {style === 'calendar' && <div className="stepper">
        <button className="btn icon" aria-label={C.prevYear} onClick={() => setYear(year - 1)}><IconLeft /></button>
        <button className="btn" onClick={() => setYear(Number(t.slice(0, 4)))}>{year}</button>
        <button className="btn icon" aria-label={C.nextYear} onClick={() => setYear(year + 1)}><IconRight /></button>
      </div>}
    </div>
    {error && <div className="notice error"><span role="alert">{T.couldntLoadDays}</span> <button className="btn" onClick={retry}>{T.retry}</button></div>}
    <div className="hc-summary">
      <div className="hc-figure"><strong className="num">{thisYear && docs ? current(h) : '—'}</strong><span>{C.current}{thisYear && docs ? ' · ' + units(h, current(h)) : ''}</span></div>
      <div className="hc-figure"><strong className="num">{docs ? longest : '—'}</strong><span>{C.longest}</span></div>
      <div className="hc-figure"><strong className="num">{docs ? marks : '—'}</strong><span>{C.marks}</span></div>
      {thisYear && <button className={`btn hc-today${todayState === 'done' ? ' on' : ''}`} aria-pressed={todayState === 'done'} disabled={!docs || !planned(h, t)} onClick={() => onToday(h)}>
        {style === 'calendar' && <ChainX />}{!planned(h, t) ? C.notToday : todayState === 'done' ? C.markedToday : style === 'links' ? C.addLink : C.markToday}</button>}
    </div>
    <p className="meta hc-rule">{C.rule}</p>
    {style === 'links' ? getRecent && <ChainLinks key={h.id} h={h} history={history} get={getRecent} today={t} onDay={onDay} onEdit={onEdit} /> : <>
    <div className="hc-year">{byMonth.map((month, m) => {
      const lead = (new Date(month[0].date + 'T12:00:00').getDay() - weekStart + 7) % 7;
      return <div className="hc-month" key={m}>
        <h3>{fmtDay(month[0].date, { month: 'long' })}</h3>
        <div className="hc-grid" aria-hidden="true">{columns.map((c, i) => <span className="hc-wd" key={i}>{c}</span>)}</div>
        <div className="hc-grid">
          {Array.from({ length: lead }, (_, i) => <span key={'s' + i} aria-hidden="true" />)}
          {month.map(d => {
            const state = habitState(h, get(d.date), d.date), label = T.habitCellLabel(h.name, longDate(d.date), state);
            const locked = !docs || d.date > t || d.date < editableFrom || !planned(h, d.date);
            return <button key={d.date} className="hc-day" data-date={d.date} data-state={d.state} data-left={d.left || undefined} data-right={d.right || undefined}
              data-today={d.date === t || undefined} disabled={locked} aria-pressed={d.state === 'done'} aria-label={label + (d.state === 'open' ? ' · ' + C.keepGoing : '')} title={label}
              onKeyDown={e => { if (e.key === 'F2') { e.preventDefault(); onEdit(h, d.date); } else arrows(e, d.date); }}
              onContextMenu={e => { e.preventDefault(); if (!locked) onEdit(h, d.date); }}
              onClick={() => h.kind === 'number' ? onEdit(h, d.date) : onDay(h, d.date)}>
              <span className="hc-n">{Number(d.date.slice(8))}</span>{d.state === 'done' && <ChainX />}
            </button>;
          })}
        </div>
      </div>;
    })}</div>
    <ul className="hv-legend hc-legend">
      <li><span className="hc-day hc-key" data-state="done"><ChainX /></span>{C.legendX}</li>
      <li><span className="hc-day hc-key" data-state="rest" />{C.legendRest}</li>
      <li><span className="hc-day hc-key" data-state="miss" />{C.legendMiss}</li>
    </ul>
    </>}
  </section>;
}

const PAGE = 60;
/** The chain itself, hanging down from today: every done day is a link, alternately seen from the front and from the side, passed through its neighbours. A missed day leaves a gap. */
function ChainLinks({ h, history, get, today: t, onDay, onEdit }: Pick<Props, 'history' | 'onDay' | 'onEdit'> & { h: MetricDef; today: string; get: (date: string) => DayDoc | null | undefined }) {
  const T = useT(), C = T.habitChain, [shown, setShown] = useState(PAGE);
  const all = habitChain(h, history, get, t), start = all.findIndex(d => d.state === 'done');
  let place = 0, count = 0;
  // the side a link shows is counted from the oldest end of its run, so adding today never turns the links below it
  const rows = all.slice(start < 0 ? -1 : start).map(d => {
    if (!d.left) { place = 0; count = 0; }
    if (d.state === 'done') count++;
    return { ...d, side: place++ % 2 === 1, joined: d.state === 'done' || d.left && d.right, run: d.state === 'done' && !d.right ? count : 0 };
  }).reverse();
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, date: string) => {
    const step = { ArrowDown: -1, ArrowUp: 1 }[e.key];
    const next = step && e.currentTarget.closest('ol')?.querySelector<HTMLButtonElement>(`[data-date="${shift(date, step)}"]:not(:disabled)`);
    if (next) { e.preventDefault(); next.focus(); }
  };
  return <div className="hl">
    <ol className="hl-list">{rows.slice(0, shown).map(d => {
      const label = T.habitCellLabel(h.name, longDate(d.date), habitState(h, get(d.date), d.date)), locked = !planned(h, d.date);
      return <li key={d.date}><button className="hl-day" data-date={d.date} data-state={d.state} data-joined={d.joined || undefined} data-side={d.side || undefined} data-today={d.date === t || undefined}
        disabled={locked} aria-pressed={d.state === 'done'} aria-label={label + (d.state === 'open' ? ' · ' + C.keepGoing : '')} title={label}
        onKeyDown={e => { if (e.key === 'F2') { e.preventDefault(); onEdit(h, d.date); } else arrows(e, d.date); }}
        onContextMenu={e => { e.preventDefault(); if (!locked) onEdit(h, d.date); }}
        onClick={() => h.kind === 'number' ? onEdit(h, d.date) : onDay(h, d.date)}>
        <span className="hl-date num">{fmtDay(d.date, { day: 'numeric', month: 'short', weekday: 'short' })}</span>
        <span className="hl-slot"><svg viewBox="0 0 40 50" aria-hidden="true">{d.joined ? d.side ? <rect className="hl-side" x="16.5" y="6" width="7" height="38" rx="3.5" /> : <rect className="hl-front" x="9" y="3" width="22" height="44" rx="11" />
          : d.state === 'open' ? <rect className="hl-open" x="9" y="12" width="22" height="26" rx="11" /> : <circle className="hl-gap" cx="20" cy="25" r="2" />}</svg></span>
        <span className="hl-note">{d.run ? T.daysN(d.run) : d.state === 'miss' ? C.legendMiss : d.state === 'rest' ? C.legendRest : d.state === 'open' ? C.keepGoing : ''}</span>
      </button></li>;
    })}</ol>
    {rows.length > shown && <button className="btn hl-more" onClick={() => setShown(shown + PAGE)}>{C.older}</button>}
  </div>;
}

function ChainX() { return <svg className="hc-x" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5 19 19" pathLength="1" /><path d="M19 5 5 19" pathLength="1" /></svg>; }
