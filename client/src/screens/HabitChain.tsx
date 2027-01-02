import { SkRows, SkText } from '../components/Skeleton';
import { useState } from 'react';
import { habitChain, habitLongest, habitState, planned, shift, type ChainDay } from '../lib/habits';
import { fmtDay, longDate } from '../lib/dates';
import { useT } from '../lib/i18n';
import { rove } from '../lib/roving';
import { useRange } from '../lib/useDoc';
import { IconLeft, IconPrint, IconRight } from '../components/Icons';
import type { DayDoc, MetricDef } from '../lib/model';

const STYLES = ['calendar', 'months', 'links'] as const;
type Style = typeof STYLES[number];
type Props = {
  habits: MetricDef[];
  chosen?: string;
  onChoose: (id: string) => void;
  style: Style;
  onStyle: (style: Style) => void;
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

/** "Don't break the chain": one habit's year as a wall calendar or one table of month columns with an X on every done day, or its recent days as a hanging chain of links. */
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
  /** by day and week in the calendar; in the months table days run down, and left/right reach the same day of the next month */
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, date: string, table: boolean) => {
    const step = (table ? { ArrowDown: 1, ArrowUp: -1, ArrowRight: 31, ArrowLeft: -31 } : { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 })[e.key];
    if (!step) return;
    const grid = e.currentTarget.closest('.hc-year, .hm');
    let next: HTMLButtonElement | null = null;
    // days that are not planned are passed over
    for (let i = 1, to = date; i <= 60 && !next; i++) {
      to = Math.abs(step) === 31 ? `${date.slice(0, 5)}${String(Number(date.slice(5, 7)) + Math.sign(step) * i).padStart(2, '0')}${date.slice(7)}` : shift(to, step);
      const cell = grid?.querySelector<HTMLButtonElement>(`[data-date="${to}"]`);
      if (!cell && Math.abs(step) !== 31) break;
      if (cell && !cell.disabled) next = cell;
    }
    if (next) { e.preventDefault(); next.focus(); }
  };
  const locked = (date: string) => !docs || date > t || date < editableFrom || !planned(h, date);
  const tabStop = days.findLast((d) => !locked(d.date))?.date;
  const dayButton = (d: ChainDay, place?: React.CSSProperties) => {
    const state = habitState(h, get(d.date), d.date), label = T.habitCellLabel(h.name, longDate(d.date), state);
    const off = locked(d.date);
    return <button key={d.date} className="hc-day" style={place} data-date={d.date} data-state={d.state} data-left={d.left || undefined} data-right={d.right || undefined}
      data-today={d.date === t || undefined} data-roving tabIndex={d.date === tabStop ? 0 : -1} disabled={off} aria-pressed={d.state === 'done'} aria-label={label + (d.state === 'open' ? ' · ' + C.keepGoing : '')} title={label}
      onKeyDown={e => { if (e.key === 'F2') { e.preventDefault(); onEdit(h, d.date); } else arrows(e, d.date, !!place); }}
      onContextMenu={e => { e.preventDefault(); if (!off) onEdit(h, d.date); }}
      onClick={() => h.kind === 'number' ? onEdit(h, d.date) : onDay(h, d.date)}>
      <span className="hc-n">{Number(d.date.slice(8))}</span>{d.state === 'done' && <ChainX />}
    </button>;
  };
  return <section className="hc" aria-label={C.view} aria-busy={!docs}>
    <header className="print-only hc-poster"><b>{h.name}</b><span>{C.rule}</span><b>{year}</b></header>
    <div className="hc-head">
      <label className="hc-pick"><span>{C.pick}</span>
        <select className="input" value={h.id} onChange={e => onChoose(e.target.value)}>{habits.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </label>
      <div className="segmented" role="group" aria-label={C.style}>{STYLES.map(x => <button key={x} className="btn ghost" aria-pressed={style === x} onClick={() => { if (x === 'links') setYear(Number(t.slice(0, 4))); onStyle(x); }}>{C[x]}</button>)}</div>
      {style !== 'links' && <div className="stepper">
        <button className="btn icon" aria-label={C.prevYear} onClick={() => setYear(year - 1)}><IconLeft /></button>
        <button className="btn" onClick={() => setYear(Number(t.slice(0, 4)))}>{year}</button>
        <button className="btn icon" aria-label={C.nextYear} onClick={() => setYear(year + 1)}><IconRight /></button>
        <button className="btn icon hide-phone" aria-label={C.print} title={C.print} disabled={!docs} onClick={() => window.print()}><IconPrint /></button>
      </div>}
    </div>
    {error && <div className="notice error"><span role="alert">{T.couldntLoadDays}</span> <button className="btn" onClick={retry}>{T.retry}</button></div>}
    <div className="hc-summary">
      <div className="hc-figure"><strong className="num">{!docs && !error ? <SkText w={32} /> : thisYear && docs ? current(h) : '—'}</strong><span>{C.current}{thisYear && docs ? ' · ' + units(h, current(h)) : ''}</span></div>
      <div className="hc-figure"><strong className="num">{docs ? longest : error ? '—' : <SkText w={32} i={1} />}</strong><span>{C.longest}</span></div>
      <div className="hc-figure"><strong className="num">{docs ? marks : error ? '—' : <SkText w={32} i={2} />}</strong><span>{C.marks}</span></div>
      {thisYear && <button className={`btn hc-today${todayState === 'done' ? ' on' : ''}`} aria-pressed={todayState === 'done'} disabled={!docs || !planned(h, t)} onClick={() => onToday(h)}>
        {style !== 'links' && <ChainX />}{!planned(h, t) ? C.notToday : todayState === 'done' ? C.markedToday : style === 'links' ? C.addLink : C.markToday}</button>}
    </div>
    <p className="meta hc-rule">{C.rule}</p>
    {style === 'links' ? !getRecent ? !error && <SkRows n={8} end /> : <ChainLinks key={h.id} h={h} history={history} get={getRecent} today={t} onDay={onDay} onEdit={onEdit} /> : <>
    {style === 'months' ? <div className="hm m-view" onFocus={rove}>
      {byMonth.map((month, m) => <span key={'m' + m} className="hm-month" aria-hidden="true" data-now={month[0].date.slice(0, 7) === t.slice(0, 7) || undefined} style={{ gridColumn: m + 2, gridRow: 1 }}>{fmtDay(month[0].date, { month: 'short' })}</span>)}
      {Array.from({ length: 31 }, (_, i) => <span key={'d' + i} className="hm-n num" aria-hidden="true" style={{ gridColumn: 1, gridRow: i + 2 }}>{i + 1}</span>)}
      {byMonth.flatMap((month, m) => month.map((d, i) => dayButton(d, { gridColumn: m + 2, gridRow: i + 2 })))}
    </div> : <div className="hc-year m-view" onFocus={rove}>{byMonth.map((month, m) => {
      const lead = (new Date(month[0].date + 'T12:00:00').getDay() - weekStart + 7) % 7;
      return <div className="hc-month" key={m}>
        <h3>{fmtDay(month[0].date, { month: 'long' })}</h3>
        <div className="hc-grid" aria-hidden="true">{columns.map((c, i) => <span className="hc-wd" key={i}>{c}</span>)}</div>
        <div className="hc-grid">
          {Array.from({ length: lead }, (_, i) => <span key={'s' + i} aria-hidden="true" />)}
          {month.map(d => dayButton(d))}
        </div>
      </div>;
    })}</div>}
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
  const tabStop = rows.find((d) => planned(h, d.date))?.date;
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, date: string) => {
    const step = { ArrowDown: -1, ArrowUp: 1 }[e.key];
    if (!step) return;
    let to = shift(date, step), next: HTMLButtonElement | null = null;
    for (const list = e.currentTarget.closest('ol'); (next = list!.querySelector<HTMLButtonElement>(`[data-date="${to}"]`))?.disabled;) to = shift(to, step);
    if (next) { e.preventDefault(); next.focus(); }
  };
  return <div className="hl m-view">
    <ol className="hl-list" onFocus={rove}>{rows.slice(0, shown).map(d => {
      const label = T.habitCellLabel(h.name, longDate(d.date), habitState(h, get(d.date), d.date)), locked = !planned(h, d.date);
      return <li key={d.date}><button className="hl-day" data-date={d.date} data-state={d.state} data-joined={d.joined || undefined} data-side={d.side || undefined} data-today={d.date === t || undefined}
        data-roving tabIndex={d.date === tabStop ? 0 : -1} disabled={locked} aria-pressed={d.state === 'done'}
        onKeyDown={e => { if (e.key === 'F2') { e.preventDefault(); onEdit(h, d.date); } else arrows(e, d.date); }}
        onContextMenu={e => { e.preventDefault(); if (!locked) onEdit(h, d.date); }}
        onClick={() => h.kind === 'number' ? onEdit(h, d.date) : onDay(h, d.date)}>
        <span className="hl-date num">{fmtDay(d.date, { day: 'numeric', month: 'short', weekday: 'short' })}</span>
        <span className="sr-only">{label}</span>
        <span className="hl-slot"><svg viewBox="0 0 40 50" aria-hidden="true">{d.joined ? d.side ? <rect className="hl-side" x="16.5" y="6" width="7" height="38" rx="3.5" /> : <rect className="hl-front" x="9" y="3" width="22" height="44" rx="11" />
          : d.state === 'open' ? <rect className="hl-open" x="9" y="12" width="22" height="26" rx="11" /> : <circle className="hl-gap" cx="20" cy="25" r="2" />}</svg></span>
        <span className="hl-note">{d.run ? T.daysN(d.run) : d.state === 'miss' ? C.legendMiss : d.state === 'rest' ? C.legendRest : d.state === 'open' ? C.keepGoing : ''}</span>
      </button></li>;
    })}</ol>
    {rows.length > shown && <button className="btn hl-more" onClick={() => setShown(shown + PAGE)}>{C.older}</button>}
  </div>;
}

function ChainX() { return <svg className="hc-x" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5 19 19" pathLength="1" /><path d="M19 5 5 19" pathLength="1" /></svg>; }
