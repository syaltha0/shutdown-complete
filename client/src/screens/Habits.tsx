import { MenuButton } from '../components/SettingRow';
import { TimeSelect } from '../components/TimeSelect';
import { offerUndo } from '../lib/undo';
import { confirmAction } from '../components/ConfirmDialog';
import { cycleHabit, habitState, habitStats, habitHeatmap, habitLongest, planned, shift } from '../lib/habits';
import { useEffect, useRef, useState } from 'react';
import { usePush } from '../lib/push';
import { useSettings } from '../App';
import { IconLeft, IconPlus, IconRight } from '../components/Icons';
import { addMonths, fmtDay, longDate, monthDays, monthOf, monthRange, monthTitle, today, displayWeekDays, displayWeekOf, weekDays, weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { emptyDay, uid, type DayDoc, type MetricDef } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { updateKey, useRange } from '../lib/useDoc';

export function Habits({ id }: { id: string }) {
  const T = useT(), { settings, update } = useSettings();
  const habits = settings.metrics.filter(m => m.kind === 'check' && !m.archived);
  const t = today(), [, to] = monthRange(id), end = t;
  const [view, setView] = useState<'recent' | 'month'>(() => new URLSearchParams(location.search).get('view') === 'month' ? 'month' : 'recent');
  const [adding, setAdding] = useState(false);
  const history = Array.from({length: 364}, (_, i) => shift(end, i - 363));
  const from = shift(history[0], -7) < id + '-01' ? shift(history[0], -7) : id + '-01';
  const { docs, error, retry } = useRange<DayDoc>(`day:${from}`, `day:${to > t ? to : t}`);
  const [name, setName] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [addFreq, setAddFreq] = useState<Frequency>(undefined);
  const [fresh, setFresh] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const pushOn = usePush();
  // a habit just added opens and comes into view, so its frequency and reminder can be set straight away
  useEffect(() => {
    if (!fresh) return;
    document.getElementById(`habit-${fresh}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const t = window.setTimeout(() => setFresh(null), 2400);
    return () => window.clearTimeout(t);
  }, [fresh]);
  const get = (d: string) => docs?.get(`day:${d}`);
  const stats = (h: MetricDef, dates: string[]) => habitStats(h, dates, get, end);
  const recent = displayWeekDays(displayWeekOf(t));
  const due = habits.filter(h => planned(h, t) && habitState(h, get(t)) !== 'skipped');
  const doneToday = due.filter(h => habitState(h, get(t)) === 'done').length;
  const week = displayWeekDays(displayWeekOf(t)).filter(d => d <= t);
  const weekStats = habits.map(h => stats(h, week)).reduce((a, s) => ({done: a.done + s.done, total: a.total + s.total}), {done: 0, total: 0});
  const best = habits.map(h => ({h, n: habitLongest(h, history, get, t)})).sort((a, b) => b.n - a.n)[0];
  const addForm = () => <form className="habit-add" onSubmit={e => {e.preventDefault();addHabit();}}>
    <input id="habit-name" className="input" autoFocus={adding} aria-label={T.addHabit} placeholder={T.habitPh} value={name} onChange={e => setName(e.target.value)} />
    <button className="btn" type="submit" disabled={!name.trim()}><IconPlus />{T.addHabit}</button>
    <FrequencyPicker value={addFreq} onChange={setAddFreq} label={T.habitFrequency} />
  </form>;
  function addHabit(value = name, frequency: Frequency = value === name ? addFreq : undefined) {
    const n = value.trim(); if (!n) return;
    const id = uid();
    update(s => ({...s, metrics: [...s.metrics, {id, since: today(), name: n, kind: 'check', unit: '', target: null, ...(frequency && frequency.mode !== 'daily' ? {frequency} : {})}]}));
    setName(''); setAdding(false); setAddFreq(undefined); setOpened(id); setFresh(id);
  }
  const remove = async (h: MetricDef) => { if (await confirmAction(T.habitDelete, T.habitDeleteConfirm(h.name), T.habitDelete, T.cancel)) update(s => ({...s, metrics: s.metrics.filter(m => m.id !== h.id)})); };
  const patch = (h: MetricDef, value: Partial<MetricDef>) => update(s => ({...s, metrics: s.metrics.map(m => m.id === h.id ? {...m, ...value} : m)}));
  const move = (h: MetricDef, offset: number) => update(s => {
    const metrics = [...s.metrics], at = metrics.findIndex(m => m.id === h.id);
    const other = habits[habits.findIndex(m => m.id === h.id) + offset];
    if (other) {const to = metrics.findIndex(m => m.id === other.id); [metrics[at], metrics[to]] = [metrics[to], metrics[at]];}
    return {...s, metrics};
  });
  const frequency = (h: MetricDef) => h.frequency?.mode === 'weekly' ? T.habitWeeklySummary(h.frequency.count ?? 1) : h.frequency?.mode === 'days' ? weekDays(weekOf(t)).filter((_, i) => h.frequency?.days?.includes(i)).map(d => fmtDay(d, {weekday: 'short'})).join(' · ') || T.habitSelected : T.habitDaily;
  const units = (h: MetricDef, n: number) => h.frequency?.mode === 'weekly' ? T.habitWeeks(n) : T.daysN(n);
  const cell = (h: MetricDef, d: string) => {
    const state = habitState(h, get(d)), done = state === 'done';
    return <button key={d} className={`hcell${done ? ' on' : ''}${d === t ? ' is-today' : ''}${!planned(h,d) ? ' not-due' : ''}`} disabled={d > t || !docs || !planned(h, d)} aria-pressed={done} aria-label={T.habitCellLabel(h.name, longDate(d), state)} title={T.habitCellLabel(h.name, longDate(d), state)} onClick={() => updateKey<DayDoc>(`day:${d}`, emptyDay, x => cycleHabit(h, x))}><span>{state === 'skipped' ? '/' : ''}</span></button>;
  };
  return <div ref={page} className={`habits-v2 hv-view-${view}`}>
    <div className="title-row"><div><h1>{T.habitsTitle}</h1><p className="sub">{!docs ? T.habitLoading : habits.length ? T.habitTodaySummary(doneToday, due.length, weekStats.total ? Math.round(weekStats.done / weekStats.total * 100) : 0, best ? units(best.h,best.n) : '0', best?.h.name ?? '') : T.habitIntro}</p></div></div>
    <div className="hv-toolbar"><div className="segmented"><button className="btn ghost" aria-pressed={view === 'recent'} onClick={() => setView('recent')}>{T.habitRecent}</button><button className="btn ghost" aria-pressed={view === 'month'} onClick={() => setView('month')}>{T.habitMonthView}</button></div>
      {view === 'month' && <div className="stepper"><a className="btn icon" href={`/habits/${addMonths(id,-1)}?view=month`} onClick={onLinkClick} aria-label={T.prevMonth}><IconLeft /></a><a className="btn" href={`/habits/${monthOf(t)}?view=month`} onClick={onLinkClick}>{monthTitle(id)}</a><a className="btn icon" href={`/habits/${addMonths(id,1)}?view=month`} onClick={onLinkClick} aria-label={T.nextMonth}><IconRight /></a></div>}
    </div>
    {error && <div className="notice error">{T.couldntLoadDays} <button className="btn" onClick={retry}>{T.retry}</button></div>}
    <section className="hv-ledger" aria-label={T.habitsTitle} aria-busy={!docs}>
    {!habits.length && <div className="hv-empty"><p>{T.habitBegin}</p><div className="hv-suggestions">{T.habitSuggestions.map(n => <button key={n} className="btn ghost" onClick={() => addHabit(n)}>{n}</button>)}</div></div>}
    <div className="hgrid">
      {habits.length > 0 && view === 'recent' && <div className="hrow head"><span /><span /><div className="hv-days">{recent.map(d => <span key={d} title={longDate(d)}>{d.endsWith('-01') && <small className="hv-month-boundary">{fmtDay(d,{month:'short'})}</small>}{Number(d.slice(8))}</span>)}</div><span className="hv-streak">{T.streakCol}</span><span /></div>}
      {habits.map((h,index) => {
        const current = stats(h, history).streak, open = opened === h.id;
        const heatmap = open && docs ? habitHeatmap(h, get, end, settings.weekStart) : [];
        const consistency = stats(h, history.slice(-30));
        return <article className={`hv-habit${open ? ' is-open' : ''}${fresh === h.id ? ' is-new' : ''}`} key={h.id} id={`habit-${h.id}`}>
          <div className="hrow">
            <button className={`hv-today${habitState(h,get(t)) === 'done' ? ' on' : ''}`} aria-pressed={habitState(h,get(t)) === 'done'} aria-label={T.habitCellLabel(h.name,longDate(t),habitState(h,get(t)))} disabled={!docs || !planned(h,t)} onClick={() => updateKey<DayDoc>(`day:${t}`,emptyDay,x => ({...x,metrics:{...x.metrics,[h.id]:habitState(h,x) !== 'done'},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}))}>{habitState(h,get(t)) === 'done' ? '✓' : habitState(h,get(t)) === 'skipped' ? '/' : ''}</button>
            <button className="hv-name" aria-expanded={open} aria-controls={`detail-${h.id}`} onClick={() => setOpened(open ? null : h.id)}><span className="hname">{h.name}</span><small>{frequency(h)} · {h.frequency?.mode === 'weekly' ? T.habitWeekProgress(habitStats(h,weekDays(weekOf(t)),get,t).done,h.frequency.count ?? 1) : !planned(h,t) ? T.habitNotDue : habitState(h,get(t)) === 'done' ? T.habitCompleted : habitState(h,get(t)) === 'skipped' ? T.habitSkipped : T.habitEmptyDay}</small></button>
            <div className="hv-history"><div className="hv-week-labels" aria-hidden="true">{recent.map(d => <span key={d}>{fmtDay(d,{weekday:'short'}).slice(0,2)}</span>)}</div><div className={view === 'month' ? 'hv-calendar' : 'hv-days'}>{view === 'month' ? <>{Array.from({length:(new Date(id+'-01T12:00:00').getDay() - settings.weekStart + 7) % 7},(_,i) => <span key={i} />)}{monthDays(id).map(d => cell(h,d))}</> : recent.map(d => cell(h,d))}</div></div>
            <div className="hv-card-footer"><span className="hv-streak num">{docs ? T.habitStreakSummary(units(h,current)) : '—'}</span><span title={T.of(consistency.done,consistency.total)}>{T.habitWindow(30)} · {consistency.total ? Math.round(consistency.rate*100)+'%' : '—'}</span></div>
            <div className="hv-mini" aria-label={T.habitWindow(84)}>{habitHeatmap(h,get,end,settings.weekStart).slice(-84).map(c => <span key={c.date} className="hv-map-cell" data-level={c.level} data-future={c.date > t || !planned(h,c.date)} title={longDate(c.date)} />)}</div>
            <MenuButton className="hv-row-menu" label={T.habitActions(h.name)} title={h.name} icon={<span aria-hidden="true">…</span>} items={[
              {key:'skip',label:T.habitSkipToday,disabled:!docs || !planned(h,t),onSelect:() => updateKey<DayDoc>(`day:${t}`,emptyDay,x => ({...x,metrics:{...x.metrics,[h.id]:false},skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== h.id),h.id]}))},
              {key:'detail',label:T.habitDetails,onSelect:() => setOpened(open ? null : h.id)},
              {key:'edit',label:T.habitEdit,onSelect:() => {setOpened(h.id); window.setTimeout(() => document.querySelector<HTMLInputElement>(`#habit-${h.id} .hv-field input`)?.focus(),0);}}
            ]} />
          </div>
          {open && <div id={`detail-${h.id}`} className="hv-detail">
            <div className="hv-detail-head"><h2>{T.habitYear}</h2><span className="meta">{fmtDay(heatmap[0]?.date ?? history[0],{month:'short',year:'numeric'})} – {fmtDay(end,{month:'short',year:'numeric'})}</span></div>
            {!docs ? <p>{T.habitLoading}</p> : <>
            <div className="hv-heatmap" aria-label={T.habitYear}>{Array.from({length:4},(_,part) => <div className="hv-quarter" key={part}><span className="meta hv-quarter-label">{fmtDay(heatmap[part*91].date,{month:'short'})} – {fmtDay(heatmap[part*91+90].date,{month:'short'})}</span><div className="hv-map-grid">{heatmap.slice(part*91,part*91+91).map(c => <span key={c.date} className="hv-map-cell" data-level={c.level} data-state={c.state} data-future={c.date > end || !!h.since && c.date < h.since} title={`${longDate(c.date)}: ${c.state === 'skipped' ? T.habitSkipped : T.toggleAria(h.name,longDate(c.date),c.state === 'done')}`} aria-label={`${longDate(c.date)}, ${c.state === 'skipped' ? T.habitSkipped : T.toggleAria(h.name,longDate(c.date),c.state === 'done')}`}>{c.state === 'skipped' ? '/' : ''}</span>)}</div></div>)}</div>
            <dl className="hv-stats"><div><dt>{T.streakCol}</dt><dd>{units(h,current)}</dd></div><div><dt>{T.habitLongest}</dt><dd>{units(h,habitLongest(h,history,get,end))}</dd></div>{[30,90].map(n => {const s=stats(h,history.slice(-n)); return <div key={n}><dt>{T.habitWindow(n)}</dt><dd>{s.total ? Math.round(s.rate*100)+'%' : '—'}</dd><small>{T.of(s.done,s.total)}</small></div>;})}</dl>
            <div className="hv-monthly"><h3>{T.habitMonthly}</h3><div className="hv-month-bars">{Array.from({length:6},(_,i) => addMonths(monthOf(end),i-5)).map(m => {const s=stats(h,monthDays(m));return <div className="hv-month" key={m}><span className="num">{s.total ? Math.round(s.rate*100)+'%' : '—'}</span><div className="hv-bar-track"><i className={m === monthOf(end) ? 'is-current' : undefined} style={{height: s.rate*100+'%'}} /></div><span>{fmtDay(m+'-01',{month:'short'})}</span></div>;})}</div></div>
            </>}
            <section className="hv-controls" aria-label={T.habitFrequency}>
          <label className="hv-field"><span>{T.habitName}</span><input className="input" defaultValue={h.name} aria-label={`${h.name} / ${T.habitName}`} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== h.name) patch(h, {name: v}); else e.currentTarget.value = h.name; }} /></label>
          <div className="hv-field"><span>{T.habitFrequency}</span><FrequencyPicker value={h.frequency} onChange={f => patch(h, {frequency: f})} label={`${h.name} / ${T.habitFrequency}`} /></div>
          <div className="hv-field"><span>{T.habitRemind}</span><div className="hv-remind">{h.remindAt ? <><TimeSelect aria-label={`${h.name} / ${T.habitRemind}`} value={h.remindAt} onChange={value => patch(h,{remindAt:value})} /><button type="button" className="btn ghost" onClick={() => patch(h,{remindAt:undefined})}>{T.habitRemindOff}</button></> : <button className="btn" onClick={() => patch(h,{remindAt:'09:00'})}>{T.habitRemindEnable}</button>}</div>{h.remindAt && pushOn === false && <small className="meta">{T.habitRemindHint}</small>}</div>
          <div className="hv-actions"><MenuButton label={T.habitEdit} title={h.name} items={[
            {key:'up',label:T.habitUp,disabled:index === 0,onSelect:() => move(h,-1)},
            {key:'down',label:T.habitDown,disabled:index === habits.length-1,onSelect:() => move(h,1)},
            {key:'archive',label:T.habitArchive,onSelect:() => {patch(h,{archived:true});offerUndo(T.habitArchive,() => patch(h,{archived:false}));}},
            {key:'delete',label:T.habitDelete,danger:true,onSelect:() => {void remove(h);}}
          ]} /></div>
            </section>
          </div>}
        </article>;
      })}
    {adding || !habits.length ? addForm() : <button className="hv-add-row" onClick={() => setAdding(true)}><IconPlus />{T.addHabit}</button>}
    </div>
    </section>
      {settings.metrics.some(m => m.kind === 'check' && m.archived) && <details className="panel"><summary>{T.habitArchived} ({settings.metrics.filter(m => m.kind === 'check' && m.archived).length})</summary>
        {settings.metrics.filter(m => m.kind === 'check' && m.archived).map(h => <div className="hv-archived" key={h.id}><span>{h.name}</span> <button className="btn" aria-label={`${h.name} / ${T.habitRestore}`} onClick={() => patch(h, {archived: false})}>{T.habitRestore}</button><button className="btn ghost" aria-label={`${h.name} / ${T.habitDelete}`} onClick={() => remove(h)}>{T.habitDelete}</button></div>)}
      </details>}
  </div>;
}

type Frequency = MetricDef['frequency'];
/** How often a habit is due: every day, on chosen weekdays (at least one), or a number of times a week. */
function FrequencyPicker({ value, onChange, label }: { value: Frequency; onChange: (f: Frequency) => void; label: string }) {
  const T = useT(), mode = value?.mode ?? 'daily', days = value?.days ?? [0, 1, 2, 3, 4], t = today();
  return <div className="hv-freq">
    <select className="input" aria-label={label} value={mode} onChange={e => onChange({mode: e.target.value as 'daily' | 'days' | 'weekly', days: value?.days?.length ? value.days : [0, 1, 2, 3, 4], count: value?.count ?? 3})}>
      <option value="daily">{T.habitDaily}</option><option value="days">{T.habitSelected}</option><option value="weekly">{T.habitWeekly}</option>
    </select>
    {mode === 'weekly' && <input className="input hv-count" type="number" min={1} max={7} aria-label={`${label} / ${T.habitWeekly}`} value={value?.count ?? 3} onChange={e => onChange({...value!, mode, count: Math.max(1, Math.min(7, Number(e.target.value) || 1))})} />}
    {mode === 'days' && <div className="hv-weekdays" role="group" aria-label={T.habitSelected}>{weekDays(weekOf(t)).map((d, i) => {
      const on = days.includes(i);
      // the last chosen day cannot be taken away: a habit due on no day would never count
      return <button type="button" key={d} className="hv-wd" aria-pressed={on} disabled={on && days.length === 1} onClick={() => onChange({...value!, mode, days: on ? days.filter(n => n !== i) : [...days, i].sort()})}>{fmtDay(d, {weekday: 'short'})}</button>;
    })}</div>}
  </div>;
}
