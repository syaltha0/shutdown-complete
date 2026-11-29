import { MenuButton } from '../components/SettingRow';
import { TimeSelect } from '../components/TimeSelect';
import { Pop } from '../components/Pop';
import { offerUndo } from '../lib/undo';
import { confirmAction } from '../components/ConfirmDialog';
import { cycleHabit, habitDue, habitState, habitStats, habitHeatmap, habitLongest, planned, shift, isHabit } from '../lib/habits';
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
  const habits = settings.metrics.filter(m => isHabit(m) && !m.archived);
  const [kind,setKind] = useState<'check' | 'number'>('check');
  const [target,setTarget] = useState(8), [unit,setUnit] = useState('');
  const [entry,setEntry] = useState<{h:MetricDef;date:string;state:string;value:number;note:string} | null>(null);
  const [pause,setPause] = useState<MetricDef | null>(null);
  const [filter,setFilter] = useState<'all' | 'remaining'>('all'), [query,setQuery] = useState(''), [held,setHeld] = useState<Set<string>>(new Set());
  const [pauseFrom,setPauseFrom] = useState(today()), [pauseTo,setPauseTo] = useState('');
  const t = today(), [, to] = monthRange(id), end = t;
  const [view, setView] = useState<'recent' | 'month'>(() => new URLSearchParams(location.search).get('view') === 'month' ? 'month' : 'recent');
  const [layout,setLayout] = useState<'grid' | 'list'>(() => {try {return localStorage.getItem('sc-habits-layout') === 'list' ? 'list' : 'grid';} catch {return 'grid';}});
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
  const dueNow = docs ? habits.filter(h => habitDue(h,t,get)) : habits, search = query.trim().toLowerCase();
  const shown = habits.filter(h => (filter === 'all' || !docs || habitDue(h,t,get) || held.has(h.id)) && (!search || h.name.toLowerCase().includes(search)));
  const miniWeeks = Array.from({length:12},(_,i) => shift(recent[0],(i-11)*7));
  const listHead = (habits.length > 0 && view === 'recent' && layout === 'list' && shown.length > 0) ? <div className="hv-list-head" aria-hidden="true">
        <span /><span>{T.habitCol}</span>
        <div className="hv-week-labels">{recent.map(d => <span key={d}>{T.habitWeekdays[(new Date(d+'T12:00:00').getDay()+6)%7]}</span>)}</div>
        <span className="hv-streak">{T.streakCol}</span><span>{T.habitWindow(30)}</span>
        <div className="hv-mini-head"><span className="hv-mini-label">{T.habitUx.last12}</span><div className="hv-mini-months">{miniWeeks.map((first,i) => <span key={first}>{i === 0 || first.slice(0,7) !== miniWeeks[i-1].slice(0,7) ? fmtDay(first,{month:'short'}) : ''}</span>)}</div></div>
        <span />
      </div> : null;
  const best = habits.map(h => ({h, n: habitLongest(h, history, get, t)})).sort((a, b) => b.n - a.n)[0];
  const addForm = () => <form className="habit-add" onSubmit={e => {e.preventDefault();addHabit();}}>
    <input id="habit-name" className="input" autoFocus={adding} aria-label={T.addHabit} placeholder={T.habitPh} value={name} onChange={e => setName(e.target.value)} />
    <button className="btn" type="submit" disabled={!name.trim()}><IconPlus />{T.addHabit}</button>
    <FrequencyPicker value={addFreq} onChange={setAddFreq} label={T.habitFrequency} />
    <select className="input" aria-label={T.habitA.amount} value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="check">{T.habitA.check}</option><option value="number">{T.habitA.amount}</option></select>
    {kind === 'number' && <><input className="input" type="number" min="0.01" step="any" aria-label={T.habitA.target} value={target} onChange={e => setTarget(Math.max(.01,Number(e.target.value)))} /><input className="input" aria-label={T.habitA.unit} placeholder={T.habitA.unit} value={unit} onChange={e => setUnit(e.target.value)} /></>}
  </form>;
  function addHabit(value = name, frequency: Frequency = value === name ? addFreq : undefined) {
    const n = value.trim(); if (!n) return;
    const id = uid();
    update(s => ({...s, metrics: [...s.metrics, {id, since: today(), name: n, kind, trackAsHabit: kind === 'number', unit: kind === 'number' ? unit : '', target: kind === 'number' ? target : null, ...(frequency && frequency.mode !== 'daily' ? {frequency:{...frequency,anchor:today()}} : {})}]}));
    setName(''); setAdding(false); setAddFreq(undefined); setOpened(id); setFresh(id);
  }
  const remove = async (h: MetricDef) => { if (await confirmAction(T.habitDelete, T.habitDeleteConfirm(h.name), T.habitDelete, T.cancel)) update(s => ({...s, metrics: s.metrics.filter(m => m.id !== h.id)})); };
  const patch = (h: MetricDef, value: Partial<MetricDef>) => update(s => ({...s, metrics: s.metrics.map(m => m.id === h.id ? {...m, ...value, ...('frequency' in value || 'target' in value ? {ruleHistory:[...(m.ruleHistory ?? []).filter(r => r.from !== t), ...(m.ruleHistory?.some(r => r.from === t) ? m.ruleHistory.filter(r => r.from === t) : [{from:t,target:m.target,frequency:m.frequency}])]} : {})} : m)}));
  const loadEntry = (h:MetricDef,date:string) => ({h,date,state:habitState(h,get(date),date) as string,value:Number(get(date)?.metrics[h.id] ?? 0),note:get(date)?.habitNotes?.[h.id] ?? ''});
  const editDay = (h:MetricDef,date:string) => setEntry(loadEntry(h,date));
  /** Writes one habit's entry for one day and offers Undo that restores exactly that entry (value, skip, note), leaving every other edit alone. */
  const mark = (h:MetricDef,date:string,change:(x:DayDoc) => DayDoc,message?:string) => {
    const before = get(date), had = before?.metrics?.[h.id], skipped = !!before?.skippedHabits?.includes(h.id), note = before?.habitNotes?.[h.id];
    const after = change(before ?? emptyDay()), now = habitState(h,after,date);
    updateKey<DayDoc>(`day:${date}`,emptyDay,change);
    if (filter === 'remaining') setHeld(s => new Set(s).add(h.id));
    const label = message ?? (h.kind === 'number' ? `${Number(after.metrics[h.id] || 0)} / ${h.target} ${h.unit}`.trim() : now === 'done' ? T.habitCompleted : now === 'skipped' ? T.habitSkipped : T.habitEmptyDay);
    offerUndo(`${h.name} · ${label}`,() => updateKey<DayDoc>(`day:${date}`,emptyDay,x => {
      const metrics = {...x.metrics}, notes = {...x.habitNotes};
      if (had === undefined) delete metrics[h.id]; else metrics[h.id] = had;
      if (note === undefined) delete notes[h.id]; else notes[h.id] = note;
      return {...x,metrics,habitNotes:notes,skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== h.id),...(skipped ? [h.id] : [])]};
    }),6000);
  };
  const setAmount = (h:MetricDef,n:number) => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:Math.max(0,n)},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}));
  const move = (h: MetricDef, offset: number) => update(s => {
    const metrics = [...s.metrics], at = metrics.findIndex(m => m.id === h.id);
    const other = habits[habits.findIndex(m => m.id === h.id) + offset];
    if (other) {const to = metrics.findIndex(m => m.id === other.id); [metrics[at], metrics[to]] = [metrics[to], metrics[at]];}
    return {...s, metrics};
  });
  const frequency = (h: MetricDef) => h.frequency?.mode === 'monthly' ? `${T.habitA.monthly.replace('N',String(h.frequency.count ?? 1))} · ${habitStats(h,monthDays(monthOf(t)),get,t).done}/${h.frequency.count ?? 1}` : h.frequency?.mode === 'interval' ? `${T.habitA.interval.replace('N',String(h.frequency.count ?? 1))} · ${T.habitA.next}: ${longDate(Array.from({length:366},(_,i) => shift(t,i)).find(d => planned(h,d)) ?? shift(t,366))}` : h.frequency?.mode === 'weekly' ? T.habitWeeklySummary(h.frequency.count ?? 1) : h.frequency?.mode === 'days' ? weekDays(weekOf(t)).filter((_, i) => h.frequency?.days?.includes(i)).map(d => fmtDay(d, {weekday: 'short'})).join(' · ') || T.habitSelected : T.habitDaily;
  const units = (h: MetricDef, n: number) => h.frequency?.mode === 'monthly' ? `${n} ${T.tkUnits.month(n)}` : h.frequency?.mode === 'weekly' ? T.habitWeeks(n) : T.daysN(n);
  const cell = (h: MetricDef, d: string) => {
    const state = habitState(h, get(d),d), done = state === 'done';
    const fill = Math.min(100,Math.max(0,Number(get(d)?.metrics[h.id] ?? 0)/Number(h.target || 1)*100));
    return <button key={d} className={`hcell${done ? ' on' : ''}${!done && Number(get(d)?.metrics[h.id]) > 0 ? ' partial' : ''}${d === t ? ' is-today' : ''}${!planned(h,d) ? ' not-due' : ''}`} disabled={d > t || !docs || !planned(h, d)} aria-pressed={done} aria-label={T.habitCellLabel(h.name, longDate(d), state)} aria-keyshortcuts="F2" title={T.habitCellLabel(h.name, longDate(d), state) + ' · ' + T.habitUx.f2} onContextMenu={e => {e.preventDefault();editDay(h,d);}} onKeyDown={e => {if(e.key === 'F2') {e.preventDefault();editDay(h,d);}}} onClick={() => h.kind === 'number' ? editDay(h,d) : mark(h,d,x => cycleHabit(h, x))}><span>{h.kind === 'number' && !done && fill > 0 && <i className="hv-cell-fill" style={{height:fill+'%'}} />}{state === 'skipped' ? '/' : ''}{get(d)?.habitNotes?.[h.id] && <i className="hv-note-dot" />}</span></button>;
  };
  return <div ref={page} className={`habits-v2 hv-view-${view} hv-layout-${layout}`}>
    <div className="title-row"><div><h1>{T.habitsTitle}</h1><p className="sub">{!docs ? T.habitLoading : habits.length ? T.habitTodaySummary(doneToday, due.length, weekStats.total ? Math.round(weekStats.done / weekStats.total * 100) : 0, best ? units(best.h,best.n) : '0', best?.h.name ?? '') : T.habitIntro}</p></div></div>
    <div className="hv-toolbar"><div className="segmented"><button className="btn ghost" aria-pressed={view === 'recent'} onClick={() => setView('recent')}>{T.habitRecent}</button><button className="btn ghost" aria-pressed={view === 'month'} onClick={() => setView('month')}>{T.habitMonthView}</button></div>
      <div className="segmented hv-layout-toggle">{(['grid','list'] as const).map(mode => <button key={mode} className="btn icon ghost" aria-label={T.habitLayout[mode]} title={T.habitLayout[mode]} aria-pressed={layout === mode} onClick={() => {setLayout(mode);try {localStorage.setItem('sc-habits-layout',mode);} catch { /* Device storage may be unavailable. */ }}}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">{mode === 'grid' ? <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></> : <><path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/></>}</svg></button>)}</div>
      {habits.length > 0 && <div className="segmented hv-filter" role="group" aria-label={T.habitUx.filterLabel}>{(['all','remaining'] as const).map(mode => <button key={mode} className="btn ghost" aria-pressed={filter === mode} onClick={() => {setFilter(mode);setHeld(new Set());}}>{T.habitUx[mode]} <span className="num">{mode === 'all' ? habits.length : docs ? dueNow.length : '—'}</span></button>)}</div>}
      {habits.length >= 8 && <input className="input hv-search" type="search" aria-label={T.habitUx.search} placeholder={T.habitUx.search} value={query} onChange={e => {setQuery(e.target.value);setHeld(new Set());}} />}
      {view === 'month' && <div className="stepper"><a className="btn icon" href={`/habits/${addMonths(id,-1)}?view=month`} onClick={onLinkClick} aria-label={T.prevMonth}><IconLeft /></a><a className="btn" href={`/habits/${monthOf(t)}?view=month`} onClick={onLinkClick}>{monthTitle(id)}</a><a className="btn icon" href={`/habits/${addMonths(id,1)}?view=month`} onClick={onLinkClick} aria-label={T.nextMonth}><IconRight /></a></div>}
    </div>
    {error && <div className="notice error">{T.couldntLoadDays} <button className="btn" onClick={retry}>{T.retry}</button></div>}
    <section className="hv-ledger" aria-label={T.habitsTitle} aria-busy={!docs} onBlur={e => {if (held.size && !e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(new Set());}}>
    {!habits.length && <div className="hv-empty"><p>{T.habitBegin}</p><div className="hv-suggestions">{T.habitSuggestions.map(n => <button key={n} className="btn ghost" onClick={() => addHabit(n)}>{n}</button>)}</div></div>}
    {habits.length > 0 && !shown.length && <div className="hv-empty hv-filter-empty" role="status"><p>{search ? T.habitUx.noMatch : T.habitUx.nothingRemaining}</p><button className="btn" onClick={() => {setFilter('all');setQuery('');setHeld(new Set());}}>{T.habitUx.showAll}</button></div>}
    {listHead}
    <div className="hgrid">
      {shown.map((h) => {
        const index = habits.indexOf(h), current = stats(h, history).streak, open = opened === h.id;
        const heatmap = open && docs ? habitHeatmap(h, get, end, settings.weekStart) : [];
        const paused = h.pauseRanges?.find(r => r.from <= t && (!r.to || r.to >= t));
        const pauseLabel = paused ? T.habitA.paused + (paused.to ? ' · ' + T.habitReturns(fmtDay(shift(paused.to,1),{day:'numeric',month:'short'})) : '') : '';
        const consistency = stats(h, history.slice(-30));
        return <article className={`hv-habit${open ? ' is-open' : ''}${fresh === h.id ? ' is-new' : ''}${paused ? ' is-paused' : ''}`} key={h.id} id={`habit-${h.id}`}>
          <div className="hrow">
            {h.kind === 'number' ? <button className="hv-today hv-ring" title={pauseLabel || T.habitCellLabel(h.name,longDate(t),habitState(h,get(t)))} aria-label={h.name + ' +1'} disabled={!docs || !planned(h,t)} onClick={() => setAmount(h,Number(get(t)?.metrics[h.id] ?? 0)+1)}><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" className="hv-ring-track"/><circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={Math.min(100,Math.max(0,Number(get(t)?.metrics[h.id] ?? 0)/Number(h.target || 1)*100))+' 100'} className="hv-ring-fill"/></svg><span>{Number(get(t)?.metrics[h.id] ?? 0)}</span></button> :
            <button className={`hv-today${habitState(h,get(t)) === 'done' ? ' on' : ''}`} title={pauseLabel || undefined} aria-pressed={habitState(h,get(t)) === 'done'} aria-label={T.habitCellLabel(h.name,longDate(t),habitState(h,get(t)))} disabled={!docs || !planned(h,t)} onClick={() => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:habitState(h,x) !== 'done'},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}))}>{habitState(h,get(t)) === 'done' ? '✓' : habitState(h,get(t)) === 'skipped' ? '/' : ''}</button>}
            <div className="hv-ident">
            <button className="hv-name" aria-expanded={open} aria-controls={`detail-${h.id}`} onClick={() => setOpened(open ? null : h.id)}><span className="hname">{h.name}</span><small>{frequency(h)} · {paused ? pauseLabel : h.frequency?.mode === 'weekly' ? T.habitWeekProgress(habitStats(h,weekDays(weekOf(t)),get,t).done,h.frequency.count ?? 1) : !planned(h,t) ? h.pauseRanges?.some(r => r.from <= t && (!r.to || r.to >= t)) ? T.habitA.paused : T.habitNotDue : habitState(h,get(t)) === 'done' ? T.habitCompleted : habitState(h,get(t)) === 'skipped' ? T.habitSkipped : T.habitEmptyDay}</small></button>
            {h.kind === 'number' && <div className="hv-amount"><button className="btn" disabled={!planned(h,t)} aria-label={`${h.name} −`} onClick={() => setAmount(h,Number(get(t)?.metrics[h.id] ?? 0)-1)}>−</button><button className="btn" aria-label={`${h.name} / ${T.habitA.value}`} onClick={() => editDay(h,t)}>{Number(get(t)?.metrics[h.id] ?? 0)} / {h.target} {h.unit}</button><button className="btn" disabled={!planned(h,t)} aria-label={`${h.name} +`} onClick={() => setAmount(h,Number(get(t)?.metrics[h.id] ?? 0)+1)}>+</button></div>}
            </div>
            <div className="hv-history"><div className="hv-week-labels" aria-hidden="true">{recent.map(d => <span key={d}>{T.habitWeekdays[(new Date(d+'T12:00:00').getDay()+6)%7]}</span>)}</div><div className={view === 'month' ? 'hv-calendar' : 'hv-days'}>{view === 'month' ? <>{Array.from({length:(new Date(id+'-01T12:00:00').getDay() - settings.weekStart + 7) % 7},(_,i) => <span key={i} />)}{monthDays(id).map(d => cell(h,d))}</> : recent.map(d => cell(h,d))}</div></div>
            <div className="hv-card-footer"><span className="hv-streak num">{docs ? <><span className="hv-t-card">{T.habitStreakSummary(units(h,current))}</span><span className="hv-t-list">{units(h,current)}</span></> : '—'}</span><span title={T.habitA.consistency+': '+T.of(consistency.done,consistency.total)}><span className="hv-t-card">{T.habitWindow(30)} · </span>{consistency.total ? T.habitPercent(Math.round(consistency.rate*100)) : '—'}</span></div>
            {(() => {
              const weeks = Array.from({length:12},(_,i) => {const first=shift(recent[0],(i-11)*7), dates=Array.from({length:7},(_,j) => shift(first,j)).filter(d => d <= t && planned(h,d) && habitState(h,get(d),d) !== 'skipped'); return {first,dates,done:dates.filter(d => habitState(h,get(d),d) === 'done').length};});
              const tot = weeks.reduce((n,w) => n + w.dates.length,0), got = weeks.reduce((n,w) => n + w.done,0);
              return <div className="hv-mini-wrap" role="img" aria-label={T.habitUx.last12Summary(got,tot)}>
                <span className="hv-mini-label" aria-hidden="true">{T.habitUx.last12}</span>
                <div className="hv-mini" aria-hidden="true">{weeks.map(({first,dates,done},i) => <span key={first} className={'hv-week-bar'+(i === 11 ? ' is-current' : '')} title={fmtDay(first,{day:'numeric'})+'–'+fmtDay(shift(first,6),{day:'numeric',month:'short'})+' · '+done+'/'+dates.length}><i style={{height: Math.max(1,dates.length ? done/dates.length*32 : 0)}} /></span>)}</div>
                <div className="hv-mini-months" aria-hidden="true">{weeks.map(({first},i) => <span key={first}>{i === 0 || first.slice(0,7) !== weeks[i-1].first.slice(0,7) ? fmtDay(first,{month:'short'}) : ''}</span>)}</div>
              </div>;
            })()}
            <MenuButton className="hv-row-menu" label={T.habitActions(h.name)} title={h.name} icon={<span aria-hidden="true">…</span>} items={[
              {key:'note',label:T.habitUx.editEntry,onSelect:() => editDay(h,t)},
              {key:'pause',label:T.habitA.pause,onSelect:() => {setPause(h);setPauseFrom(t);setPauseTo('');}},
              {key:'skip',label:T.habitSkipToday,disabled:!docs || !planned(h,t),onSelect:() => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:false},skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== h.id),h.id]}))},
              {key:'detail',label:T.habitDetails,onSelect:() => setOpened(open ? null : h.id)},
              {key:'edit',label:T.habitEdit,onSelect:() => {setOpened(h.id); window.setTimeout(() => document.querySelector<HTMLInputElement>(`#habit-${h.id} .hv-field input:not([type])`)?.focus(),0);}}
            ]} />
          </div>
          {open && <div id={`detail-${h.id}`} className="hv-detail">
            {h.pauseRanges?.some(r => r.from <= t && (!r.to || r.to >= t)) && <p className="hv-paused">{T.habitA.paused} · {h.pauseRanges.find(r => r.from <= t && (!r.to || r.to >= t))?.to ? longDate(shift(h.pauseRanges.find(r => r.from <= t && (!r.to || r.to >= t))!.to!,1)) : '—'} <button className="btn" onClick={() => patch(h,{pauseRanges:h.pauseRanges?.flatMap(r => r.from <= t && (!r.to || r.to >= t) ? r.from < t ? [{...r,to:shift(t,-1)}] : [] : [r])})}>{T.habitA.resume}</button></p>}
            <div className="hv-detail-head"><h2>{T.habitYear}</h2><span className="meta">{fmtDay(heatmap[0]?.date ?? history[0],{month:'short',year:'numeric'})} – {fmtDay(end,{month:'short',year:'numeric'})}</span></div>
            {!docs ? <p>{T.habitLoading}</p> : <>
            <div className="hv-heatmap" role="img" aria-label={(() => {const past = heatmap.filter(c => c.date <= end && c.state !== 'unavailable' && c.state !== 'skipped'); return T.habitUx.yearSummary(past.filter(c => c.state === 'done').length,heatmap.filter(c => c.partial).length,heatmap.filter(c => c.date <= end && c.state === 'skipped').length,past.length);})()}>{Array.from({length:4},(_,part) => <div className="hv-quarter" key={part}><span className="meta hv-quarter-label">{fmtDay(heatmap[part*91].date,{month:'short'})} – {fmtDay(heatmap[part*91+90].date,{month:'short'})}</span><div className="hv-map-grid">{heatmap.slice(part*91,part*91+91).map(c => <span key={c.date} className="hv-map-cell" data-level={c.level} data-state={c.state} data-partial={c.partial} data-future={c.date > end || !!h.since && c.date < h.since} title={`${longDate(c.date)}: ${c.state === 'skipped' ? T.habitSkipped : T.toggleAria(h.name,longDate(c.date),c.state === 'done')}`} >{c.state === 'skipped' ? '/' : ''}</span>)}</div></div>)}</div>
            <ul className="hv-legend meta" aria-label={T.habitUx.legend}><li><i className="hv-map-cell" data-level="4" />{T.habitUx.legendDone}</li>{h.kind === 'number' && <li><i className="hv-map-cell" data-partial="true" />{T.habitUx.legendPartial}</li>}<li><i className="hv-map-cell" data-state="skipped">/</i>{T.habitUx.legendSkipped}</li><li><i className="hv-map-cell" data-state="unavailable" />{T.habitUx.legendOff}</li><li><i className="hv-map-cell" data-future="true" />{T.habitUx.legendFuture}</li></ul>
            <dl className="hv-stats"><div><dt>{T.streakCol}</dt><dd>{units(h,current)}</dd></div><div><dt>{T.habitLongest}</dt><dd>{units(h,habitLongest(h,history,get,end))}</dd></div>{[30,90].map(n => {const s=stats(h,history.slice(-n)); return <div key={n}><dt>{T.habitWindow(n)}</dt><dd>{s.total ? Math.round(s.rate*100)+'%' : '—'}</dd><small>{T.of(s.done,s.total)}</small></div>;})}</dl>
            <div className="hv-monthly"><h3>{T.habitMonthly}</h3><div className="hv-month-bars">{Array.from({length:6},(_,i) => addMonths(monthOf(end),i-5)).map(m => {const s=stats(h,monthDays(m));return <div className="hv-month" key={m}><span className="num">{s.total ? Math.round(s.rate*100)+'%' : '—'}</span><div className="hv-bar-track"><i className={m === monthOf(end) ? 'is-current' : undefined} style={{height: s.rate*100+'%'}} /></div><span>{fmtDay(m+'-01',{month:'short'})}</span></div>;})}</div></div>
            </>}
            <section className="hv-controls" aria-label={T.habitFrequency}>
          <label className="hv-field"><span>{T.habitA.start}</span><input className="input" type="date" value={h.since ?? ''} onChange={e => patch(h,{since:e.target.value || undefined})} /></label>
          {h.kind === 'number' && <><label className="hv-field"><span>{T.habitA.target}</span><input className="input" type="number" min="0.01" step="any" defaultValue={h.target ?? 1} onBlur={e => {if(Number(e.target.value)>0)patch(h,{target:Number(e.target.value)});}} /></label><label className="hv-field"><span>{T.habitA.unit}</span><input className="input" defaultValue={h.unit} onBlur={e => patch(h,{unit:e.target.value})} /></label></>}
          <label className="hv-field"><span>{T.habitName}</span><input className="input" defaultValue={h.name} aria-label={`${h.name} / ${T.habitName}`} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== h.name) patch(h, {name: v}); else e.currentTarget.value = h.name; }} /></label>
          <div className="hv-field"><span>{T.habitFrequency}</span><FrequencyPicker value={h.frequency} onChange={f => patch(h, {frequency: f?.mode === 'interval' ? {...f,anchor:h.since ?? t} : f})} label={`${h.name} / ${T.habitFrequency}`} /></div>
          <div className="hv-field"><span>{T.habitRemind}</span><div className="hv-remind">{h.remindAt ? <><TimeSelect aria-label={`${h.name} / ${T.habitRemind}`} value={h.remindAt} onChange={value => patch(h,{remindAt:value})} /><button type="button" className="btn ghost" onClick={() => patch(h,{remindAt:undefined})}>{T.habitRemindOff}</button></> : <button className="btn" onClick={() => patch(h,{remindAt:'09:00'})}>{T.habitRemindEnable}</button>}</div>{h.remindAt && pushOn === false && <small className="meta">{T.habitRemindHint}</small>}</div>
          <div className="hv-actions"><MenuButton label={T.habitEdit} title={h.name} items={[
            {key:'up',label:T.habitUp,disabled:index === 0,onSelect:() => move(h,-1)},
            {key:'down',label:T.habitDown,disabled:index === habits.length-1,onSelect:() => move(h,1)},
            {key:'archive',label:T.habitArchive,onSelect:() => {patch(h,{archived:true});offerUndo(T.habitArchive,() => patch(h,{archived:false}));}},
            {key:'delete',label:T.habitDelete,danger:true,onSelect:() => {void remove(h);}}
          ]} /></div>
            </section>
            <div className="hv-notes">{history.filter(d => get(d)?.habitNotes?.[h.id]).reverse().slice(0,10).map(d => <button className="btn ghost" key={d} onClick={() => editDay(h,d)}>{longDate(d)} · {get(d)?.habitNotes?.[h.id]}</button>)}</div>
          </div>}
        </article>;
      })}
    {adding || !habits.length ? addForm() : <button className="hv-add-row" onClick={() => setAdding(true)}><IconPlus />{T.addHabit}</button>}
    </div>
    </section>
      {settings.metrics.some(m => isHabit(m) && m.archived) && <details className="panel"><summary>{T.habitArchived} ({settings.metrics.filter(m => isHabit(m) && m.archived).length})</summary>
        {settings.metrics.filter(m => isHabit(m) && m.archived).map(h => <div className="hv-archived" key={h.id}><span>{h.name}</span> <button className="btn" aria-label={`${h.name} / ${T.habitRestore}`} onClick={() => patch(h, {archived: false})}>{T.habitRestore}</button><button className="btn ghost" aria-label={`${h.name} / ${T.habitDelete}`} onClick={() => remove(h)}>{T.habitDelete}</button></div>)}
      </details>}
    <div className="hv-pop-anchor"><Pop open={!!entry} onClose={() => setEntry(null)} title={T.habitA.entry} floating>{entry && <form className="hv-entry" onSubmit={e => {e.preventDefault();const v=entry, skip = v.state === 'skipped';mark(v.h,v.date,x => !planned(v.h,v.date) ? {...x,habitNotes:{...x.habitNotes,[v.h.id]:v.note.trim()}} : ({...x,metrics:{...x.metrics,[v.h.id]:v.h.kind === 'number' ? skip ? false : v.value : v.state === 'done'},skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== v.h.id),...(skip ? [v.h.id] : [])],habitNotes:{...x.habitNotes,[v.h.id]:v.note.trim()}}),`${longDate(v.date)} · ${T.habitUx.entrySaved}`);setEntry(null);}}>
      <label>{T.habitDay}<input className="input" type="date" required min={history[0]} max={t} value={entry.date} disabled={!docs} onChange={e => {const d = e.target.value; if (d >= history[0] && d <= t) setEntry(loadEntry(entry.h,d));}} /></label>
      {!planned(entry.h,entry.date) && <p className="meta hv-entry-hint">{T.habitUx.entryNotPlanned}</p>}
      {entry.h.kind === 'number' ? <><label>{T.habitUx.status}<select className="input" value={entry.state === 'skipped' ? 'skipped' : 'recorded'} onChange={e => setEntry({...entry,state:e.target.value === 'skipped' ? 'skipped' : 'empty'})}><option value="recorded">{T.habitUx.recorded}</option><option value="skipped">{T.habitSkipped}</option></select></label>{entry.state !== 'skipped' && <label>{T.habitA.value}<input className="input" type="number" min="0" step="any" value={entry.value} onChange={e => setEntry({...entry,value:Math.max(0,Number(e.target.value))})} /></label>}</> : <label>{T.habitUx.status}<select className="input" aria-label={T.habitA.check} value={entry.state} onChange={e => setEntry({...entry,state:e.target.value})}><option value="empty">{T.habitEmptyDay}</option><option value="done">{T.habitCompleted}</option><option value="skipped">{T.habitSkipped}</option></select></label>}
      <label>{T.habitA.note}<textarea className="input" value={entry.note} onChange={e => setEntry({...entry,note:e.target.value})} /></label><button className="btn hv-entry-save" type="submit">{T.settingsDraft.save}</button>
    </form>}</Pop></div>
    <div className="hv-pop-anchor"><Pop open={!!pause} onClose={() => setPause(null)} title={T.habitA.pause} floating>{pause && <form className="hv-entry" onSubmit={e => {e.preventDefault();patch(pause,{pauseRanges:[...(pause.pauseRanges ?? []),{from:pauseFrom,...(pauseTo ? {to:pauseTo} : {})}]});setOpened(pause.id);setPause(null);}}><label>{T.habitA.from}<input className="input" type="date" required value={pauseFrom} onChange={e => setPauseFrom(e.target.value)} /></label><label>{T.habitA.to}<input className="input" type="date" min={pauseFrom} value={pauseTo} onChange={e => setPauseTo(e.target.value)} /></label><button className="btn" type="submit">{T.settingsDraft.save}</button></form>}</Pop></div>
  </div>;
}

type Frequency = MetricDef['frequency'];
/** How often a habit is due: every day, on chosen weekdays (at least one), or a number of times a week. */
function FrequencyPicker({ value, onChange, label }: { value: Frequency; onChange: (f: Frequency) => void; label: string }) {
  const T = useT(), mode = value?.mode ?? 'daily', days = value?.days ?? [0, 1, 2, 3, 4], t = today();
  return <div className="hv-freq">
    <select className="input" aria-label={label} value={mode} onChange={e => onChange({mode: e.target.value as NonNullable<Frequency>['mode'], anchor: value?.anchor ?? t, days: value?.days?.length ? value.days : [0, 1, 2, 3, 4], count: value?.count ?? 3})}>
      <option value="daily">{T.habitDaily}</option><option value="days">{T.habitSelected}</option><option value="weekly">{T.habitWeekly}</option><option value="monthly">{T.habitA.monthly}</option><option value="interval">{T.habitA.interval}</option>
    </select>
    {['weekly','monthly','interval'].includes(mode) && <input className="input hv-count" type="number" min={1} max={mode === 'weekly' ? 7 : mode === 'monthly' ? 31 : 365} aria-label={`${label} / ${T.habitWeekly}`} value={value?.count ?? 3} onChange={e => onChange({...value!, mode, count: Math.max(1, Math.min(mode === 'weekly' ? 7 : mode === 'monthly' ? 31 : 365, Number(e.target.value) || 1))})} />}
    {mode === 'days' && <div className="hv-weekdays" role="group" aria-label={T.habitSelected}>{weekDays(weekOf(t)).map((d, i) => {
      const on = days.includes(i);
      // the last chosen day cannot be taken away: a habit due on no day would never count
      return <button type="button" key={d} className="hv-wd" aria-pressed={on} disabled={on && days.length === 1} onClick={() => onChange({...value!, mode, days: on ? days.filter(n => n !== i) : [...days, i].sort()})}>{fmtDay(d, {weekday: 'short'})}</button>;
    })}</div>}
  </div>;
}
