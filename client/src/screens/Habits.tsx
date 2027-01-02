import { Sk, SkText } from '../components/Skeleton';
import { foldSearch } from '../../../server/src/search-text.mjs';
import { amount as numText } from '../lib/numbers';
import { FirstUse } from '../components/FirstUse';
import { HabitsSample } from '../components/firstUseSamples';
import { containOverlayTab } from '../components/OverlayDialog';
import { MenuButton } from '../components/SettingRow';
import { TimeSelect } from '../components/TimeSelect';
import { Pop } from '../components/Pop';
import { Segmented } from '../components/Segmented';
import { offerUndo } from '../lib/undo';
import { confirmAction } from '../components/ConfirmDialog';
import { cycleHabit, cueLine, habitDue, habitState, habitStats, habitHeatmap, habitLongest, habitMilestones, habitWindow, habitsCsv, habitsToday, isAvoid, planned, reminderTimes, shift, isHabit, SLOTS, type Slot } from '../lib/habits';
import { api } from '../lib/api';
import { useWholeRows } from './useWholeRows';
import { useEffect, useId, useRef, useState } from 'react';
import { usePush } from '../lib/push';
import { useSettings } from '../App';
import { IconLeft, IconPlus, IconRight, IconPencil, IconPause, IconSkip, IconSettings, IconX } from '../components/Icons';
import { addMonths, fmtDay, longDate, monthDays, monthOf, monthRange, monthTitle, today, displayWeekDays, displayWeekOf, weekDays, weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { emptyDay, readLegacyView, setPageView, uid, type DayDoc, type MetricDef } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { updateKey, useRange } from '../lib/useDoc';
import { prefersMotion, useListMotion } from '../lib/motion';
import { HabitChain } from './HabitChain';
import '../styles/habits.css';

export function Habits({ id }: { id: string }) {
  const T = useT(), { settings, update } = useSettings();
  const habits = settings.metrics.filter(m => isHabit(m) && !m.archived), archived = settings.metrics.filter(m => isHabit(m) && m.archived);
  const [kind,setKind] = useState<'check' | 'number'>('check');
  const [target,setTarget] = useState(8), [unit,setUnit] = useState('');
  const [entry,setEntry] = useState<{h:MetricDef;date:string;state:string;value:number;note:string} | null>(null);
  const [pause,setPause] = useState<MetricDef | null>(null);
  const [filter,setFilter] = useState<'all' | 'remaining'>('all'), [query,setQuery] = useState(''), [held,setHeld] = useState<Set<string>>(new Set());
  const [pauseFrom,setPauseFrom] = useState(today()), [pauseTo,setPauseTo] = useState('');
  const t = today(), [, to] = monthRange(id), end = t;
  const [linkedPeriod, setLinkedPeriod] = useState(() => { const v = new URLSearchParams(location.search).get('view'); return v === 'month' || v === 'chain' ? v : undefined; });
  const view = linkedPeriod ?? settings.views?.habits?.period ?? 'recent';
  const layout = settings.views?.habits?.layout ?? (readLegacyView('sc-habits-layout') === 'list' ? 'list' : 'grid');
  const setView = (period: 'recent' | 'month' | 'chain') => {
    setLinkedPeriod(undefined);
    update(s => setPageView(s, 'habits', { period }));
  };
  const setLayout = (layout: 'grid' | 'list') => update(s => setPageView(s, 'habits', { layout }));
  const [adding, setAdding] = useState(false);
  const [draftFrom, setDraftFrom] = useState(false);
  const [direction, setDirection] = useState<'build' | 'avoid'>('build');
  const [slotFilter, setSlotFilter] = useState<'all' | Slot>('all');
  const [archiveView, setArchiveView] = useState<string | null>(null);
  const [exporting, setExporting] = useState<{from: string; to: string; archived: boolean} | null>(null);
  const [exportMsg, setExportMsg] = useState('');
  const back = useRef<HTMLElement | null>(null);
  /** keyboard users return to the control that opened a panel when it closes */
  const remember = () => { const a = document.activeElement as HTMLElement | null; back.current = a?.closest('.set-menu')?.querySelector<HTMLElement>('button') ?? a; };
  const restore = () => window.setTimeout(() => { if (back.current?.isConnected) back.current.focus(); back.current = null; }, 0);
  const history = Array.from({length: 364}, (_, i) => shift(end, i - 363));
  const from = shift(history[0], -7) < id + '-01' ? shift(history[0], -7) : id + '-01';
  const { docs: rangeDocs, error, retry } = useRange<DayDoc>(`day:${from}`, `day:${to > t ? to : t}`);
  const docs = error ? null : rangeDocs;
  const loading = !docs && !error;
  const [name, setName] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [visibleDetail, setVisibleDetail] = useState<string | null>(null);
  const [detailYear, setDetailYear] = useState(false);
  const [detailEdit, setDetailEdit] = useState(false);
  const detailTrigger = useRef<HTMLElement | null>(null);
  function openDetail(id: string, edit = false, trigger: HTMLElement | null = document.activeElement as HTMLElement | null) {
    detailTrigger.current = trigger;
    setDetailYear(false);
    setDetailEdit(edit);
    setOpened(id);
  }
  function closeDetail() {
    if (opened) (document.getElementById(`detail-${opened}`) as HTMLDialogElement | null)?.close();
    setOpened(null);
    detailTrigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!opened) return;
    const drawer = document.getElementById(`detail-${opened}`) as HTMLDialogElement | null;
    drawer?.showModal();
    (detailEdit ? drawer?.querySelector<HTMLElement>('.hv-field-name input') : drawer?.querySelector<HTMLElement>('.hv-drawer-close'))?.focus({preventScroll: true});
    // Focus enters the drawer only when opening a new habit.
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps
  // A habit that moves to another time-of-day section is drawn again in its new place: keep its drawer open there
  // and give focus back to the field that was in use, instead of dropping the person out of the edit.
  const drawerFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!opened) return;
    const drawer = document.getElementById(`detail-${opened}`) as HTMLDialogElement | null;
    if (!drawer || drawer.open) return;
    drawer.showModal();
    const label = drawerFocus.current;
    (label ? [...drawer.querySelectorAll<HTMLElement>('[aria-label]')].find(el => el.getAttribute('aria-label') === label) : null)?.focus({ preventScroll: true });
  });
  const [entering, setEntering] = useState(true);
  const motionSequence = useRef(0);
  const reduced = () => !prefersMotion();
  useEffect(() => {const timer = window.setTimeout(() => setEntering(false), 650); return () => clearTimeout(timer);}, []);
  useEffect(() => {
    if (opened) {setVisibleDetail(opened); return;}
    const timer = window.setTimeout(() => setVisibleDetail(null), reduced() ? 0 : 140);
    return () => clearTimeout(timer);
  }, [opened]);
  const changeView = async (change: () => void) => {
    const ledger = page.current?.querySelector<HTMLElement>('.hv-ledger'), sequence = ++motionSequence.current;
    if (!ledger || reduced()) {change(); return;}
    ledger.getAnimations().forEach(a => a.cancel());
    await ledger.animate([{opacity:1},{opacity:0}],{duration:120,easing:'ease-out'}).finished.catch(() => {});
    if (sequence !== motionSequence.current) return;
    change();
    ledger.animate([{opacity:0},{opacity:1}],{duration:180,easing:'cubic-bezier(.16,1,.3,1)'});
  };
  const [addFreq, setAddFreq] = useState<Frequency>(undefined);
  const [fresh, setFresh] = useState<string | null>(null);
  const habitRows = useRef<HTMLDivElement>(null);
  const animateRows = useListMotion(habitRows, [...habits, ...archived].map(h => h.id));
  useWholeRows(habitRows, '.hv-habit, .hv-add-row, .hv-archived-row');
  const page = useRef<HTMLDivElement>(null);
  const pushOn = usePush();
  // a habit just added opens and comes into view, so its frequency and reminder can be set straight away
  useEffect(() => {
    if (!fresh) return;
    document.getElementById(`habit-${fresh}`)?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    const t = window.setTimeout(() => setFresh(null), 2400);
    return () => window.clearTimeout(t);
  }, [fresh]);
  // a panel that opens takes the keyboard focus, so Esc closes it and focus goes back to where it came from
  const panelOpen = !!entry || !!exporting || !!pause;
  useEffect(() => {
    if (!panelOpen) return;
    let tries = 0, timer = 0;
    const go = () => {
      const field = document.querySelector<HTMLElement>('.hv-pop-anchor .kb-pop input, .hv-pop-anchor .kb-pop select, .hv-pop-anchor .kb-pop textarea');
      // someone quicker than the panel is already in one of its fields: leave them there, or their text lands in another
      const at = document.activeElement;
      if (at?.matches('input, select, textarea') && at.closest('.hv-pop-anchor .kb-pop')) return;
      field?.focus();
      if (document.activeElement !== field && tries++ < 20) timer = window.setTimeout(go, 30);
    };
    timer = window.setTimeout(go, 30);
    return () => window.clearTimeout(timer);
  }, [panelOpen]);
  const get = (d: string) => docs?.get(`day:${d}`);
  const stats = (h: MetricDef, dates: string[]) => habitStats(h, dates, get, end);
  const recent = displayWeekDays(displayWeekOf(t));
  const todayProgress = docs ? habitsToday(habits, t, get) : null;
  const todayRate = todayProgress?.list.length ? todayProgress.done / todayProgress.list.length * 100 : 0;
  const dueNow = docs ? habits.filter(h => habitDue(h,t,get)) : [], search = foldSearch(query.trim());
  const inSlot = (h: MetricDef) => slotFilter === 'all' || h.slot === slotFilter;
  const slotCount = (slot: 'all' | Slot) => habits.filter(h => slot === 'all' || h.slot === slot).length;
  const shown = habits.filter(h => inSlot(h) && (filter === 'all' || !docs || habitDue(h,t,get) || held.has(h.id)) && (!search || foldSearch(h.name).includes(search)));
  const sections = habits.some(h => h.slot) ? [...SLOTS, undefined as Slot | undefined].map(slot => ({slot, items: shown.filter(h => h.slot === slot)})).filter(x => x.items.length) : [{slot: undefined as Slot | undefined, items: shown}];
  const miniWeeks = Array.from({length:12},(_,i) => shift(recent[0],(i-11)*7));
  const nextHabit = dueNow[0];
  const addForm = () => <form className="habit-add" onSubmit={e => {e.preventDefault();addHabit();}}>
    {draftFrom && <p className="meta hv-draft-note" role="note">{T.habitB.draftNote}</p>}
    <input id="habit-name" className="input" autoFocus={adding} aria-label={T.addHabit} placeholder={T.habitPh} value={name} onChange={e => setName(e.target.value)} />
    <FrequencyPicker value={addFreq} onChange={setAddFreq} label={T.habitFrequency} />
    <div className="segmented" role="group" aria-label={T.habitA.amount}>{(['check','number'] as const).map(v => <button className="btn ghost" type="button" key={v} aria-pressed={kind === v} onClick={() => setKind(v)}>{v === 'check' ? T.habitA.check : T.habitA.amount}</button>)}</div>
    <div className="segmented" role="group" aria-label={T.habitB.direction}>{(['build','avoid'] as const).map(v => <button className="btn ghost" type="button" key={v} aria-pressed={direction === v} onClick={() => {setDirection(v);if(v === 'avoid' && target === 8)setTarget(2);}}>{v === 'build' ? T.habitDesign.build : T.habitDesign.avoid}</button>)}</div>
    {kind === 'number' && <><input className="input" type="number" min={direction === 'avoid' ? 0 : 0.01} step="any" aria-label={direction === 'avoid' ? T.habitB.avoidLimit : T.habitA.target} value={target} onChange={e => setTarget(Math.max(direction === 'avoid' ? 0 : .01,Number(e.target.value)))} /><input className="input" aria-label={T.habitA.unit} placeholder={T.habitA.unit} value={unit} onChange={e => setUnit(e.target.value)} /></>}
    <div className="hv-add-actions"><button className="btn" type="submit" disabled={!name.trim()}>{T.habitDesign.add}</button><button className="btn ghost" type="button" onClick={cancelDraft}>{T.cancel}</button></div>
  </form>;
  function addHabit(value = name, frequency: Frequency = value === name ? addFreq : undefined) {
    const n = value.trim(); if (!n) return;
    const id = uid();
    update(s => ({...s, metrics: [...s.metrics, {id, since: today(), name: n, kind, trackAsHabit: kind === 'number', unit: kind === 'number' ? unit : '', target: kind === 'number' ? target : null, ...(direction === 'avoid' ? {direction: 'avoid' as const} : {}), ...(frequency && frequency.mode !== 'daily' ? {frequency:{...frequency,anchor:today()}} : {})}]}));
    setName(''); setAdding(false); setAddFreq(undefined); openDetail(id, true, page.current?.querySelector('.hv-primary-add')); setFresh(id); setDraftFrom(false); setDirection('build'); setKind('check');
  }
  /** A suggestion opens an editable draft; nothing is saved until Add. */
  function startDraft(starter: string, amount?: {target: number; unit: string}) {
    setName(starter); setAdding(true); setDraftFrom(true); setDirection('build');
    if (amount) {setKind('number'); setTarget(amount.target); setUnit(amount.unit);} else setKind('check');
    window.setTimeout(() => document.getElementById('habit-name')?.focus(), 0);
  }
  function cancelDraft() {setName(''); setDraftFrom(false); setAdding(false); setKind('check'); setDirection('build'); setAddFreq(undefined);}
  const remove = async (h: MetricDef) => {
    if (await confirmAction(T.habitDelete, T.habitDeleteConfirm(h.name), T.habitDelete, T.cancel)) {
      animateRows(h.id);
      setOpened(id => id === h.id ? null : id);
      update(s => ({ ...s, metrics: s.metrics.filter(m => m.id !== h.id) }));
    }
  };
  const patch = (h: MetricDef, value: Partial<MetricDef>) => update(s => ({...s, metrics: s.metrics.map(m => m.id === h.id ? {...m, ...value, ...('frequency' in value || 'target' in value ? {ruleHistory:[...(m.ruleHistory ?? []).filter(r => r.from !== t), ...(m.ruleHistory?.some(r => r.from === t) ? m.ruleHistory.filter(r => r.from === t) : [{from:t,target:m.target,frequency:m.frequency}])]} : {})} : m)}));
  const loadEntry = (h:MetricDef,date:string) => ({h,date,state:habitState(h,get(date),date) as string,value:Number(get(date)?.metrics[h.id] ?? 0),note:get(date)?.habitNotes?.[h.id] ?? ''});
  const editDay = (h:MetricDef,date:string) => {remember(); setEntry(loadEntry(h,date));};
  const closeEntry = () => {setEntry(null); restore();};
  /** Writes one habit's entry for one day and offers Undo that restores exactly that entry (value, skip, note), leaving every other edit alone. */
  const mark = (h:MetricDef,date:string,change:(x:DayDoc) => DayDoc,message?:string) => {
    const before = get(date), had = before?.metrics?.[h.id], skipped = !!before?.skippedHabits?.includes(h.id), note = before?.habitNotes?.[h.id];
    const after = change(before ?? emptyDay()), now = habitState(h,after,date);
    updateKey<DayDoc>(`day:${date}`,emptyDay,change);
    if (filter === 'remaining') setHeld(s => new Set(s).add(h.id));
    const label = message ?? (h.kind === 'number' ? `${numText(Number(after.metrics[h.id] || 0))} / ${numText(h.target ?? 0, h.unit)}` : now === 'done' ? T.habitCompleted : now === 'skipped' ? T.habitSkipped : T.habitEmptyDay);
    offerUndo(`${h.name} · ${label}`,() => updateKey<DayDoc>(`day:${date}`,emptyDay,x => {
      const metrics = {...x.metrics}, notes = {...x.habitNotes};
      if (had === undefined) delete metrics[h.id]; else metrics[h.id] = had;
      if (note === undefined) delete notes[h.id]; else notes[h.id] = note;
      return {...x,metrics,habitNotes:notes,skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== h.id),...(skipped ? [h.id] : [])]};
    }),6000);
  };
  const setAmount = (h:MetricDef,n:number) => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:Math.max(0,n)},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}));
  const move = (h: MetricDef, offset: number) => {
    animateRows();
    return update(s => {
      const metrics = [...s.metrics], at = metrics.findIndex(m => m.id === h.id);
      const peers = habits.filter(m => m.slot === h.slot), other = peers[peers.findIndex(m => m.id === h.id) + offset];
      if (other) {const to = metrics.findIndex(m => m.id === other.id); [metrics[at], metrics[to]] = [metrics[to], metrics[at]];}
      return {...s, metrics};
    });
  };
  const frequency = (h: MetricDef) => {
    const count = h.frequency?.count ?? 1;
    if (h.frequency?.mode === 'monthly') {
      const label = T.habitA.monthly.replace('N', String(count));
      return docs ? `${label} · ${habitStats(h,monthDays(monthOf(t)),get,t).done}/${count}` : label;
    }
    if (h.frequency?.mode === 'interval') {
      const label = T.habitA.interval.replace('N', String(count));
      if (!docs) return label;
      const next = Array.from({length:366},(_,i) => shift(t,i)).find(d => planned(h,d)) ?? shift(t,366);
      return `${label} · ${T.habitA.next}: ${longDate(next)}`;
    }
    if (h.frequency?.mode === 'weekly') return T.habitWeeklySummary(count);
    if (h.frequency?.mode === 'days') return weekDays(weekOf(t)).filter((_, i) => h.frequency?.days?.includes(i)).map(d => fmtDay(d, {weekday: 'short'})).join(' · ') || T.habitSelected;
    return T.habitDaily;
  };
  const units = (h: MetricDef, n: number) => h.frequency?.mode === 'monthly' ? `${n} ${T.tkUnits.month(n)}` : h.frequency?.mode === 'weekly' ? T.habitWeeks(n) : T.daysN(n);
  /** Arrow keys move between the day cells of one habit (left/right by day, up/down by week in the month view); Tab leaves the row. */
  const cellArrows = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 7 : e.key === 'ArrowUp' ? -7 : 0;
    if (!step || (Math.abs(step) === 7 && view !== 'month')) return;
    e.preventDefault();
    const cells = [...(e.currentTarget.closest('.hv-history')?.querySelectorAll<HTMLButtonElement>('.hcell:not(:disabled)') ?? [])];
    const next = cells[cells.indexOf(e.currentTarget) + step];
    next?.focus();
  };
  const cell = (h: MetricDef, d: string) => {
    const state = habitState(h, get(d),d), done = state === 'done', avoid = isAvoid(h);
    const fill = Math.min(100,Math.max(0,Number(get(d)?.metrics[h.id] ?? 0)/Number(h.target || 1)*100));
return <button key={d} data-weekend={[0,6].includes(new Date(d+'T12:00:00').getDay())} className={`hcell${done ? ' on' : ''}${!done && !avoid && Number(get(d)?.metrics[h.id]) > 0 ? ' partial' : ''}${d === t ? ' is-today' : ''}${!planned(h,d) ? ' not-due' : ''}`} disabled={d > t || !docs || !planned(h, d)} aria-pressed={done} aria-label={T.habitCellLabel(h.name, longDate(d), state)} aria-keyshortcuts="F2" title={T.habitCellLabel(h.name, longDate(d), state)+' · '+T.habitB.keysHint} onContextMenu={e => {e.preventDefault();editDay(h,d);}} onKeyDown={e => {if(e.key === 'F2') {e.preventDefault();editDay(h,d);} else cellArrows(e);}} onClick={() => h.kind === 'number' ? editDay(h,d) : mark(h,d,x => cycleHabit(h, x))}><span>{h.kind === 'number' && !done && !avoid && fill > 0 && <i className="hv-cell-fill" style={{height:fill+'%'}} />}{state === 'skipped' ? '/' : ''}{get(d)?.habitNotes?.[h.id] && <i className="hv-note-dot" />}</span></button>;
  };
  const closeExport = () => {setExporting(null); setExportMsg(''); restore();};
  /** Habits as a CSV file: one row per habit and day that was planned or recorded; days without a record are "not_logged", never a success. */
  const exportForm = () => {
    const x = exporting!, list = settings.metrics.filter(m => isHabit(m) && (x.archived || !m.archived));
    return <form className="hv-entry" onSubmit={async e => {
      e.preventDefault();
      if (!list.length) {setExportMsg(T.habitB.exportEmpty); return;}
      try {
        const fetched = new Map((await api.range<DayDoc>(`day:${x.from}`,`day:${x.to}`)).map(d => [d.key,d.value]));
        const csv = habitsCsv(list,x.from,x.to,d => fetched.get(`day:${d}`) ?? get(d),t);
        const url = URL.createObjectURL(new Blob(['\uFEFF' + csv],{type:'text/csv;charset=utf-8'}));
        const a = document.createElement('a'); a.href = url; a.download = `habits-${x.from}_${x.to}.csv`; document.body.append(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url),1000);
        setExportMsg(T.habitB.exportRows(csv.trim().split(/\r?\n/).length - 1));
      } catch { setExportMsg(T.couldntLoadDays); }
    }}>
      <label>{T.habitB.exportFrom}<input className="input" type="date" required max={x.to} value={x.from} onChange={e => setExporting({...x,from:e.target.value})} /></label>
      <label>{T.habitB.exportTo}<input className="input" type="date" required min={x.from} max={t} value={x.to} onChange={e => setExporting({...x,to:e.target.value})} /></label>
      <label className="hv-check"><input type="checkbox" checked={x.archived} onChange={e => setExporting({...x,archived:e.target.checked})} /><span>{T.habitB.exportArchived}</span></label>
      <button className="btn hv-entry-save" type="submit">{T.habitB.exportDownload}</button>
      {exportMsg && <p className="meta hv-entry-hint" role="status">{exportMsg}</p>}
    </form>;
  };
  /** The history of one habit: a year of days, its legend, plain-language statistics and a factual milestone line. Shared by the open card and the archive. */
  const renderProgress = (h: MetricDef, current: number, archived = false) => {
    const year = archived || detailYear;
    const heatmap = docs ? habitHeatmap(h, get, end, settings.weekStart).slice(year ? 0 : -84) : [];
    const quota = h.frequency?.mode === 'weekly' || h.frequency?.mode === 'monthly', milestones = docs ? habitMilestones(h, history, get, end) : {total: 0, bestWeek: false};
    return <>
            <div className="hv-detail-head"><h2>{year ? T.habitYear : T.habitUx.last12}</h2>{!archived && <button type="button" className="btn sm" aria-pressed={year} onClick={() => setDetailYear(!year)}>{T.habitB.fullYear}</button>}</div>
            {!docs ? <p>{error ? T.couldntLoadDays : T.habitLoading}</p> : <>
            <div className="hv-heatmap" role="img" aria-label={(() => {
              const past = heatmap.filter(c => c.date <= end && c.state !== 'unavailable' && c.state !== 'skipped');
              return T.habitUx.yearSummary(past.filter(c => c.state === 'done').length, heatmap.filter(c => c.partial).length, heatmap.filter(c => c.date <= end && c.state === 'skipped').length, past.length, year ? 52 : 12);
            })()}>
              {Array.from({length: year ? 4 : 1}, (_, part) => {
                const cells = heatmap.slice(part * 91, (part + 1) * 91);
                const monthStarts = cells.filter((c, i) => c.date.endsWith('-01') || i === 0 && !cells.slice(0, 7).some(d => d.date.endsWith('-01')));
                return <div className="hv-quarter" data-weeks={year ? 13 : 12} key={part}>
                  <div className="hv-map-months">{monthStarts.map(c =>
                    <span key={c.date} style={{gridColumn: c.week - cells[0].week + 1}}>{fmtDay(c.date, {month: 'short'})}</span>
                  )}</div>
                  <div className="hv-map-grid">{cells.map(c =>
                    <span key={c.date} className="hv-map-cell" data-state={c.state} data-partial={c.partial}
                      data-future={c.date > end || !!h.since && c.date < h.since}
                      title={`${longDate(c.date)}: ${c.state === 'skipped' ? T.habitSkipped : T.toggleAria(h.name, longDate(c.date), c.state === 'done')}`}>
                      {c.state === 'skipped' ? '/' : ''}
                    </span>
                  )}</div>
                </div>;
              })}
            </div>
            <ul className="hv-legend meta" aria-label={T.habitUx.legend}><li><i className="hv-map-cell" data-level="4" />{T.habitUx.legendDone}</li>{h.kind === 'number' && <li><i className="hv-map-cell" data-partial="true" />{T.habitUx.legendPartial}</li>}<li><i className="hv-map-cell" data-state="skipped">/</i>{T.habitUx.legendSkipped}</li><li><i className="hv-map-cell" data-state="unavailable" />{T.habitUx.legendOff}</li><li><i className="hv-map-cell" data-future="true" />{T.habitUx.legendFuture}</li></ul>
            <dl className="hv-stats">
              <div><dt>{T.streakCol}</dt><dd>{units(h,current)}</dd></div>
              <div><dt title={T.habitLongest}>{archived ? T.habitLongest : T.habitB.bestRun}</dt><dd>{units(h, habitLongest(h,history,get,end))}</dd></div>
              {(archived ? [30,90] : [30]).map(n => {
                const dates = history.slice(-n), s = stats(h, dates), w = habitWindow(h, dates, get, end);
                const breakdown = T.habitB.statOf(s.done, s.total, quota ? T.habitB.unitQuota : T.habitB.unitDays);
                const excluded = w.notPlanned + w.skipped ? T.habitB.statOut(w.notPlanned, w.skipped) : T.habitB.statOutNone;
                return <div key={n}>
                  <dt>{T.habitWindow(n)}{n === 30 && <HabitStatHelp breakdown={breakdown} excluded={excluded} />}</dt>
                  <dd>{s.total ? T.habitPercent(Math.round(s.rate * 100)) : '—'}</dd>
                  {archived && <><small>{breakdown}</small><small>{excluded}</small></>}
                </div>;
              })}
            </dl>
            {milestones.total > 0 && <p className="hv-milestone">{T.habitB.completions(milestones.total)}{archived && milestones.bestWeek ? ' · ' + T.habitB.bestWeek : ''}</p>}
            <div className="hv-monthly"><h3>{T.habitMonthly}</h3><div className="hv-month-bars">{Array.from({length:6},(_,i) => addMonths(monthOf(end),i-5)).map(m => {const s=stats(h,monthDays(m)), detail=T.habitB.monthDetail(s.done,s.total,m === monthOf(end)); return <div className="hv-month" data-empty={!s.total} key={m} tabIndex={0} role="group" aria-label={`${monthTitle(m)}: ${s.total ? Math.round(s.rate*100)+'%' : '—'} · ${detail}`}><small className="hv-month-detail" aria-hidden="true">{detail}</small><span>{fmtDay(m+'-01',{month:'short'})}</span><div className="hv-bar-track"><i className={m === monthOf(end) ? 'is-current' : undefined} style={{width: s.rate*100+'%'}} /></div><span className="num">{s.total ? Math.round(s.rate*100)+'%' : '—'}</span></div>;})}</div></div>
            {!quota && (() => {
              // Which weekdays hold (last 12 weeks): the planned days of each weekday and how many were done.
              const days = history.slice(-84), order = Array.from({length:7},(_,i) => (settings.weekStart + i) % 7);
              const rows = order.map(wd => ({wd, s: stats(h, days.filter(d => new Date(d+'T12:00:00').getDay() === wd))}));
              if (!rows.some(r => r.s.total)) return null;
              return <div className="hv-weekday"><h3>{T.habitB.byWeekday}</h3><div className="hv-month-bars">{rows.map(({wd, s}) => {const name = T.habitWeekdays[(wd+6)%7]; return <div className="hv-wd-row" data-empty={!s.total} key={wd} tabIndex={0} role="group" aria-label={`${name}: ${s.total ? Math.round(s.rate*100)+'%' : '—'} · ${T.of(s.done, s.total)}`}><span>{name}</span><div className="hv-bar-track"><i style={{width: s.rate*100+'%'}} /></div><span className="num">{s.total ? Math.round(s.rate*100)+'%' : '—'}</span></div>;})}</div></div>;
            })()}
            </>}
    </>;
  };
  const renderHabit = (h: MetricDef) => {
        const peers = habits.filter(x => x.slot === h.slot), peerAt = peers.indexOf(h), current = stats(h, history).streak, open = opened === h.id;
        const paused = h.pauseRanges?.find(r => r.from <= t && (!r.to || r.to >= t));
        const pauseLabel = paused ? T.habitA.paused + (paused.to ? ' · ' + T.habitReturns(fmtDay(shift(paused.to,1),{day:'numeric',month:'short'})) : '') : '';
        // while the days load the card already has its shape: empty cells, and a bar where a figure will stand
        const consistency = docs || !error ? stats(h, history.slice(-30)) : null;
        const avoid = isAvoid(h), logged = get(t)?.metrics[h.id], isLogged = typeof logged === 'number', todayState = habitState(h,get(t),t);
        // the count shown in the ring, repeated in its name so the name holds what is on screen (WCAG 2.5.3)
        const todayCount = paused || todayState === 'done' || todayState === 'skipped' || (avoid && !isLogged) ? '' : h.kind === 'number' ? `${numText(Number(logged || 0))}/${numText(h.target ?? 0)}` : '0/1';
        const goal = avoid ? h.kind === 'number' ? T.habitB.limitOf(numText(h.target ?? 0,h.unit)) : T.habitB.avoidTag : '';
        const stateText = paused ? pauseLabel : !docs ? '' : h.frequency?.mode === 'weekly' ? T.habitWeekProgress(habitStats(h,weekDays(weekOf(t)),get,t).done,h.frequency.count ?? 1) : !planned(h,t) ? T.habitNotDue : todayState === 'done' ? (avoid ? T.habitB.withinLimitDone : T.habitCompleted) : todayState === 'skipped' ? T.habitSkipped : avoid && isLogged ? T.habitB.overLimit : T.habitEmptyDay;
        const cue = cueLine(h);
        return <article className={`hv-habit${open ? ' is-open' : ''}${fresh === h.id ? ' is-new' : ''}${paused ? ' is-paused' : ''}`} key={h.id} data-motion-row={h.id} style={{animationDelay: `${Math.min(habits.indexOf(h),8)*35}ms`}} id={`habit-${h.id}`}>
          <div className="hrow">
            {!docs && (error ? <span className="hv-today" aria-hidden="true">—</span> : <Sk className={`sk-habit-ring hv-today${layout === 'grid' ? ' hv-progress' : ''}`} i={habits.indexOf(h)} />)}
            {docs && <>
            {layout === 'grid' && <button className={`hv-progress hv-today${todayState === 'done' ? ' on' : ''}`} aria-label={(h.kind === 'number' ? h.name + ' +1' : T.habitCellLabel(h.name,longDate(t),todayState)) + (todayCount ? `, ${todayCount}` : '')} aria-pressed={todayState === 'done'} disabled={!docs || !planned(h,t)} onContextMenu={e => {e.preventDefault();editDay(h,t);}} onKeyDown={e => {if(e.key === 'F2'){e.preventDefault();editDay(h,t);}}} onClick={() => h.kind === 'number' ? setAmount(h,Number(logged ?? 0)+1) : mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:habitState(h,x) !== 'done'},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}))}><svg viewBox="0 0 100 100"><circle className="hv-ring-track" cx="50" cy="50" r="43"/><circle className="hv-ring-fill" cx="50" cy="50" r="43" pathLength="100" strokeDasharray={`${paused ? 0 : todayState === 'done' ? 100 : h.kind === 'number' && !avoid ? Math.min(100,Number(logged || 0)/Number(h.target || 1)*100) : 0} 100`}/></svg><span>{paused ? 'Ⅱ' : todayState === 'done' ? <HabitCheck /> : avoid && !isLogged ? '' : h.kind === 'number' ? <>{numText(Number(logged || 0))}<small>/{numText(h.target ?? 0)}</small></> : todayState === 'skipped' ? '/' : <small>0/1</small>}</span></button>}
            {layout === 'list' && (h.kind === 'number' ? <button className={`hv-today hv-ring${avoid ? ' is-avoid' : ''}${avoid && todayState === 'done' ? ' on' : ''}`} title={pauseLabel || T.habitCellLabel(h.name,longDate(t),habitState(h,get(t)))} aria-label={h.name + ' +1'} disabled={!docs || !planned(h,t)} onClick={() => setAmount(h,Number(get(t)?.metrics[h.id] ?? 0)+1)}><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" className="hv-ring-track"/>{!avoid && <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={Math.min(100,Math.max(0,Number(get(t)?.metrics[h.id] ?? 0)/Number(h.target || 1)*100))+' 100'} className="hv-ring-fill"/>}</svg><span>{paused ? 'Ⅱ' : '+'}</span></button> :
            <button className={`hv-today${habitState(h,get(t)) === 'done' ? ' on' : ''}`} title={pauseLabel || undefined} aria-pressed={habitState(h,get(t)) === 'done'} aria-label={T.habitCellLabel(h.name,longDate(t),habitState(h,get(t)))} disabled={!docs || !planned(h,t)} onClick={() => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:habitState(h,x) !== 'done'},skippedHabits:(x.skippedHabits ?? []).filter(id => id !== h.id)}))}>{paused ? 'Ⅱ' : habitState(h,get(t)) === 'done' ? <HabitCheck /> : habitState(h,get(t)) === 'skipped' ? '/' : ''}</button>)}
            </>}
            <div className="hv-ident">
            <button className="hv-name" aria-expanded={open} aria-controls={`detail-${h.id}`} onClick={e => open ? closeDetail() : openDetail(h.id, false, e.currentTarget)}><span className="hname">{h.name}</span><small>{[goal,avoid && h.kind === 'number' && (!h.frequency || h.frequency.mode === 'daily') ? '' : frequency(h),stateText].filter(Boolean).join(' · ')}</small>{cue && <small className="hv-cue" title={cue}>{cue}</small>}</button>
            {docs && h.kind === 'number' && <div className="hv-amount">{avoid && !isLogged ? <button className="btn" disabled={!planned(h,t)} onClick={() => setAmount(h,0)}>{T.habitB.withinLimit}</button> : <button className="btn" disabled={!planned(h,t)} aria-label={`${h.name} −`} onClick={() => setAmount(h,Number(logged ?? 0)-1)}>−</button>}{!(avoid && !isLogged) && <button className="btn" aria-label={`${h.name} / ${T.habitA.value}`} onClick={() => editDay(h,t)}>{numText(Number(logged ?? 0))} / {avoid ? '≤ ' : ''}{numText(h.target ?? 0, h.unit)}</button>}<button className="btn" disabled={!planned(h,t)} aria-label={`${h.name} +`} onClick={() => setAmount(h,Number(logged ?? 0)+1)}>+</button></div>}
            </div>
            {consistency ? <>
            <div className="hv-history" aria-hidden={!docs || undefined}><div className="hv-week-labels" aria-hidden="true">{(view === 'month' && layout === 'list' ? monthDays(id) : recent).map(d => <span key={d}>{view === 'month' && layout === 'list' ? Number(d.slice(-2)) : T.habitWeekdays[(new Date(d+'T12:00:00').getDay()+6)%7]}</span>)}</div><div className={view === 'month' ? 'hv-calendar' : 'hv-days'}>{view === 'month' ? <>{layout === 'grid' && Array.from({length:(new Date(id+'-01T12:00:00').getDay() - settings.weekStart + 7) % 7},(_,i) => <span className="hv-calendar-spacer" aria-hidden="true" key={i} />)}{monthDays(id).map(d => cell(h,d))}</> : recent.map(d => cell(h,d))}</div></div>
            <div className="hv-card-footer"><span className="hv-streak num">{docs ? <><span className="hv-t-card">{T.habitStreakSummary(units(h,current))}</span><span className="hv-t-list"><b>{current}</b><small>{units(h,current).replace(String(current),'').trim()}</small></span></> : <SkText w={56} />}</span><span title={!docs ? undefined : T.habitA.consistency+': '+T.of(consistency.done,consistency.total)}>{!docs ? <SkText w={72} i={1} /> : <>{consistency.total ? T.habitPercent(Math.round(consistency.rate*100)) : '—'}<span className="hv-t-card"> {T.habitWindowRate(30)}</span></>}</span></div>
            {(() => {
              const weeks = Array.from({length:12},(_,i) => {const first=shift(recent[0],(i-11)*7), dates=Array.from({length:7},(_,j) => shift(first,j)).filter(d => d <= t && planned(h,d) && habitState(h,get(d),d) !== 'skipped'); return {first,dates,done:dates.filter(d => habitState(h,get(d),d) === 'done').length};});
              const tot = weeks.reduce((n,w) => n + w.dates.length,0), got = weeks.reduce((n,w) => n + w.done,0);
              return <div className="hv-mini-wrap" role="img" aria-label={docs ? T.habitUx.last12Summary(got,tot) : T.habitLoading}>
                <span className="hv-mini-label" aria-hidden="true">{T.habitUx.last12}</span>
                <div className="hv-mini" aria-hidden="true">{weeks.flatMap(({first}) => Array.from({length:7},(_,i) => {const date=shift(first,i), state=habitState(h,get(date),date);return <i key={date} className="hv-texture-dot" data-state={state} data-future={date > t} title={T.habitCellLabel(h.name,longDate(date),state)} />;}))}</div>
                <div className="hv-mini-months" aria-hidden="true">{weeks.map(({first},i) => <span key={first}>{i === 0 || first.slice(0,7) !== weeks[i-1].first.slice(0,7) ? fmtDay(first,{month:'short'}) : ''}</span>)}</div>
              </div>;
            })()}
            </> : <div className="hv-history meta" aria-hidden="true">—</div>}
            <MenuButton className="hv-row-menu" label={T.habitActions(h.name)} title={h.name} icon={<span aria-hidden="true">…</span>} items={[
              {key:'note',label:T.habitUx.editEntry,icon:<IconPencil />,disabled:!docs,onSelect:() => editDay(h,t)},
              {key:'skip',label:T.habitSkipToday,icon:<IconSkip />,disabled:!docs || !planned(h,t),onSelect:() => mark(h,t,x => ({...x,metrics:{...x.metrics,[h.id]:false},skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== h.id),h.id]}))},
              {key:'pause',label:T.habitA.pause,icon:<IconPause />,onSelect:() => {remember();setPause(h);setPauseFrom(t);setPauseTo('');}},
              {key:'edit',label:T.habitEdit,icon:<IconSettings />,onSelect:() => {openDetail(h.id, true, document.querySelector<HTMLButtonElement>(`#habit-${h.id} .hv-row-menu > button`));}},
              {key:'up',label:T.habitUp,disabled:peerAt === 0,onSelect:() => move(h,-1)},
              {key:'down',label:T.habitDown,disabled:peerAt === peers.length-1,onSelect:() => move(h,1)}
            ]} />
            <button type="button" className="btn ghost hv-disclosure" id={`disclosure-${h.id}`} aria-expanded={open} aria-controls={`detail-${h.id}`} aria-label={T.habitDesign.disclosure(h.name,open)} onClick={e => open ? closeDetail() : openDetail(h.id, false, e.currentTarget)}><IconRight /></button>
          </div>
          {(open || !opened && visibleDetail === h.id) && <dialog id={`detail-${h.id}`} className="hv-detail hv-drawer" aria-labelledby={`detail-title-${h.id}`}
            data-open={open} inert={!open} onFocus={e => { drawerFocus.current = e.target.getAttribute('aria-label'); }} onKeyDown={e => {
              if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closeDetail(); }
              containOverlayTab(e.currentTarget, e);
            }}>
            <header className="hv-drawer-head">
              <div><h2 id={`detail-title-${h.id}`}>{h.name}</h2><small className="meta">{stateText}</small></div>
              <button type="button" className="btn sm" disabled={!docs} onClick={() => editDay(h,t)}>{T.nav.today}</button>
              <button type="button" className="btn ghost icon hv-drawer-close" aria-label={T.close} onClick={closeDetail}><IconX /></button>
            </header>
            <div className="hv-drawer-body">

            {h.pauseRanges?.some(r => r.from <= t && (!r.to || r.to >= t)) && <p className="hv-paused">{T.habitA.paused} · {h.pauseRanges.find(r => r.from <= t && (!r.to || r.to >= t))?.to ? longDate(shift(h.pauseRanges.find(r => r.from <= t && (!r.to || r.to >= t))!.to!,1)) : '—'} <button className="btn" onClick={() => patch(h,{pauseRanges:h.pauseRanges?.flatMap(r => r.from <= t && (!r.to || r.to >= t) ? r.from < t ? [{...r,to:shift(t,-1)}] : [] : [r])})}>{T.habitA.resume}</button></p>}
            {renderProgress(h,current)}
            <details className="hv-edit" open={detailEdit} onToggle={e => {if (open) setDetailEdit(e.currentTarget.open);}}>
            <summary>{T.habitEdit}</summary>
            <section className="hv-controls" aria-label={T.habitFrequency}>
          <label className="hv-field hv-field-name"><span>{T.habitName}</span><input className="input" defaultValue={h.name} aria-label={`${h.name} / ${T.habitName}`} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== h.name) patch(h, {name: v}); else e.currentTarget.value = h.name; }} /></label>
          <div className="hv-field"><span>{T.habitFrequency}</span><FrequencyPicker value={h.frequency} onChange={f => patch(h, {frequency: f?.mode === 'interval' ? {...f,anchor:h.since ?? t} : f})} label={`${h.name} / ${T.habitFrequency}`} /></div>
          <label className="hv-field"><span>{T.habitB.slotLabel}</span><select className="input" aria-label={`${h.name} / ${T.habitB.slotLabel}`} value={h.slot ?? ''} onChange={e => patch(h,{slot:(e.target.value || undefined) as Slot | undefined})}><option value="">{T.habitB.slotNone}</option>{SLOTS.map(sl => <option key={sl} value={sl}>{T.habitB.slots[sl]}</option>)}</select></label>
          <div className="hv-field hv-field-direction"><span>{T.habitB.direction}</span><Segmented role="group" aria-label={`${h.name} / ${T.habitB.direction}`}>
            <button className="btn ghost" type="button" aria-pressed={!avoid} onClick={() => patch(h,{direction:undefined})}>{T.habitDesign.build}</button>
            <button className="btn ghost" type="button" aria-pressed={avoid} onClick={() => patch(h,{direction:'avoid'})}>{T.habitDesign.avoid}</button>
          </Segmented></div>
          {h.kind === 'number' && <><label className="hv-field"><span>{avoid ? T.habitB.avoidLimit : T.habitA.target}</span><input className="input" type="number" min={avoid ? 0 : 0.01} step="any" defaultValue={h.target ?? (avoid ? 0 : 1)} onBlur={e => {if(e.target.value !== '' && Number(e.target.value) >= (avoid ? 0 : 0.0001))patch(h,{target:Number(e.target.value)});}} /></label><label className="hv-field"><span>{T.habitA.unit}</span><input className="input" defaultValue={h.unit} onBlur={e => patch(h,{unit:e.target.value})} /></label></>}
          <label className="hv-field hv-field-start"><span>{T.habitA.start}</span><input className="input" type="date" value={h.since ?? ''} onChange={e => patch(h,{since:e.target.value || undefined})} /></label>
          {(() => {
            const times = reminderTimes(h), save = (list: string[]) => {const u = [...new Set(list)].sort(); patch(h,{remindAt:u[0],reminders:u.slice(1)});};
            const free = ['09:00','12:00','18:00','21:00'].find(x => !times.includes(x)) ?? '20:30';
            return <div className="hv-field hv-field-reminders"><span>{T.habitB.remindList}</span><div className="hv-remind">{times.length > 0 &&
              <ul className="hv-times" aria-label={T.habitB.remindList}>{times.map((time,i) => <li key={time}><TimeSelect aria-label={`${h.name} / ${T.habitRemind}${i ? ' ' + (i + 1) : ''}`} value={time} onChange={value => save(times.map(x => x === time ? value : x))} /><button type="button" className="btn ghost" aria-label={T.habitB.remindRemove(time)} onClick={() => save(times.filter(x => x !== time))}>{T.habitRemindOff}</button></li>)}</ul>
              }<button type="button" className="btn" onClick={() => save([...times,free])}><IconPlus />{T.habitB.remindAdd}</button></div>{times.length > 0 && pushOn === false && <small className="meta">{T.habitRemindHint}</small>}</div>;
          })()}
          <details className="hv-field hv-cue-fields"><summary>{T.habitB.cue}</summary>
            <label><span>{T.habitB.why}</span><input className="input" defaultValue={h.why ?? ''} onBlur={e => {const v = e.target.value.trim(); if (v !== (h.why ?? '')) patch(h,{why:v || undefined});}} /></label>
            <label><span>{T.habitB.after}</span><input className="input" placeholder={T.habitB.afterPh} defaultValue={h.after ?? ''} onBlur={e => {const v = e.target.value.trim(); if (v !== (h.after ?? '')) patch(h,{after:v || undefined});}} /></label>
            <label><span>{T.habitB.smallest}</span><input className="input" placeholder={T.habitB.smallestPh} defaultValue={h.smallest ?? ''} onBlur={e => {const v = e.target.value.trim(); if (v !== (h.smallest ?? '')) patch(h,{smallest:v || undefined});}} /></label>
          </details>
            </section>
            </details>
            <div className="hv-notes">{history.filter(d => get(d)?.habitNotes?.[h.id]).reverse().slice(0,10).map(d => <button className="btn ghost" key={d} onClick={() => editDay(h,d)}>{longDate(d)} · {get(d)?.habitNotes?.[h.id]}</button>)}</div>
            <footer className="hv-actions">
              <button className="btn" onClick={() => {setOpened(null);patch(h,{archived:true});offerUndo(T.habitArchive,() => patch(h,{archived:false}));}}>{T.habitArchive}</button>
              <button className="btn ghost" onClick={() => {void remove(h);}}>{T.habitB.delete}</button>
            </footer>
            </div>
          </dialog>}
        </article>;
  };
  const listHead = (habits.length > 0 && layout === 'list' && shown.length > 0) ? <div className={`hv-list-head${sections.length > 1 || sections[0]?.slot ? ' is-detached' : ''}`} aria-hidden="true">
        <span /><span>{T.habitCol}</span>
        <div className="hv-week-labels">{(view === 'month' ? monthDays(id) : recent).map(d => <span key={d} data-weekend={[0,6].includes(new Date(d+'T12:00:00').getDay())}>{view === 'month' ? Number(d.slice(-2)) : T.habitWeekdays[(new Date(d+'T12:00:00').getDay()+6)%7]}</span>)}</div>
        <span className="hv-streak">{T.streakCol}</span><span>{T.habitDesign.consistency}</span>
        <div className="hv-mini-head"><span className="hv-mini-label">{T.habitUx.last12}</span><div className="hv-mini-months">{miniWeeks.map((first,i) => <span key={first}>{i === 0 || first.slice(0,7) !== miniWeeks[i-1].slice(0,7) ? fmtDay(first,{month:'short'}) : ''}</span>)}</div></div>
        <span />
      </div> : null;
  const addRow = adding ? addForm() : null;
  const sectioned = sections.length > 1 || !!sections[0]?.slot;
  return <div ref={page} className={`habits-v2 hv-view-${view} hv-layout-${layout}${entering ? ' hv-entering' : ''}`} style={{'--hv-month-days':monthDays(id).length} as React.CSSProperties}>
    <div className="title-row"><div><h1>{T.habitsTitle}</h1><p className="sub">{T.habitDesign.subtitle}</p></div><button className="btn hv-primary-add" onClick={() => {setAdding(true);window.setTimeout(() => document.getElementById('habit-name')?.focus(),0);}}><IconPlus />{T.addHabit}</button></div>
    {habits.length > 0 && <div className="hv-summary">
      <div><strong>{todayProgress ? `${todayProgress.done} / ${todayProgress.list.length}` : loading ? <SkText w={56} /> : '—'}</strong><span>{T.habitDesign.completedToday}</span>
        {(todayProgress || loading) && <div className="hv-summary-line"><i style={{ width: `${todayProgress ? todayRate : 0}%` }} /></div>}
      </div>
      {todayProgress && <div className="hv-next"><span>{T.habitDesign.nextStep}</span><p>{nextHabit ? cueLine(nextHabit) || nextHabit.name : T.habitUx.nothingRemaining}</p></div>}
      <div className="hv-date">{fmtDay(t,{day:'numeric',month:'long',year:'numeric'})}<br />{fmtDay(t,{weekday:'long'})} · {T.habitDesign.week(Number(weekOf(t).split('W')[1]))}</div>
    </div>}
    <div className="hv-toolbar"><div className="segmented"><button className="btn ghost" aria-pressed={view === 'recent'} onClick={() => {void changeView(() => setView('recent'));}}>{T.habitRecent}</button><button className="btn ghost" aria-pressed={view === 'month'} onClick={() => {void changeView(() => setView('month'));}}>{T.habitMonthView}</button><button className="btn ghost" aria-pressed={view === 'chain'} onClick={() => {void changeView(() => setView('chain'));}}>{T.habitChain.view}</button></div>
      {view !== 'chain' && <>
      <div className="segmented hv-layout-toggle">{(['grid','list'] as const).map(mode => <button key={mode} className="btn ghost" aria-label={T.habitLayout[mode]} title={T.habitLayout[mode]} aria-pressed={layout === mode} onClick={() => {void changeView(() => setLayout(mode));}}>{T.habitLayout[mode]}</button>)}</div>
      {habits.length > 0 && <div className="segmented hv-filter" role="group" aria-label={T.habitUx.filterLabel}>{(['all','remaining'] as const).map(mode => <button key={mode} className="btn ghost" aria-pressed={filter === mode} onClick={() => {void changeView(() => {setFilter(mode);setHeld(new Set());});}}>{T.habitUx[mode]} <span className="num">{mode === 'all' ? habits.length : docs ? dueNow.length : '—'}</span></button>)}</div>}
      {habits.some(h => h.slot) && <div className="segmented hv-slots" role="group" aria-label={T.habitB.slotFilter}>{(['all',...SLOTS] as const).map(slot => <button key={slot} className="btn ghost" aria-pressed={slotFilter === slot} onClick={() => {setSlotFilter(slot);setHeld(new Set());}}>{slot === 'all' ? T.habitB.slotAll : T.habitB.slots[slot]} <span className="num">{slotCount(slot)}</span></button>)}</div>}
      </>}
      <div className="hv-tool-end">{habits.length > 0 && view !== 'chain' && <input className="input hv-search" type="search" aria-label={T.habitUx.search} placeholder={T.habitUx.search} value={query} onChange={e => {setQuery(e.target.value);setHeld(new Set());}} />}
      {docs && <MenuButton className="hv-page-menu" label={T.habitB.export} title={T.habitB.exportMore} items={[{key:'export',label:T.habitB.export + '…',onSelect:() => {remember(); setExporting({from:shift(t,-364),to:t,archived:false});}}]} />}</div>
      {view === 'month' && <div className="stepper"><a className="btn icon" href={`/habits/${addMonths(id,-1)}?view=month`} onClick={onLinkClick} aria-label={T.prevMonth}><IconLeft /></a><a className="btn" href={`/habits/${monthOf(t)}?view=month`} onClick={onLinkClick}>{monthTitle(id)}</a><a className="btn icon" href={`/habits/${addMonths(id,1)}?view=month`} onClick={onLinkClick} aria-label={T.nextMonth}><IconRight /></a></div>}
    </div>
    {view === 'chain' && habits.length > 0 ? <>
    {addRow && <div className="hgrid hv-add-grid">{addRow}</div>}
    <HabitChain habits={habits} chosen={settings.views?.habits?.chain} onChoose={chain => update(s => setPageView(s, 'habits', { chain }))} style={settings.views?.habits?.chainStyle ?? 'calendar'} onStyle={chainStyle => update(s => setPageView(s, 'habits', { chainStyle }))} today={t} history={history} getRecent={docs ? get : null} editableFrom={history[0]} weekStart={settings.weekStart}
      current={h => stats(h, history).streak} units={units} onDay={(h, d) => mark(h, d, x => cycleHabit(h, x))} onEdit={editDay}
      onToday={h => h.kind === 'number' ? editDay(h, t) : mark(h, t, x => ({...x, metrics: {...x.metrics, [h.id]: habitState(h, x) !== 'done'}, skippedHabits: (x.skippedHabits ?? []).filter(id => id !== h.id)}))} />
    </> : <>
    {loading && habits.length > 0 && <p className="sr-only" role="status">{T.habitLoading}</p>}
    {error && <div className="notice error"><span role="alert">{T.couldntLoadDays}</span> <button className="btn" onClick={retry}>{T.retry}</button></div>}
    <section className={`hv-ledger${habits.some(h => cueLine(h)) ? ' has-cues' : ''}`} aria-label={T.habitsTitle} aria-busy={loading} onBlur={e => {if (held.size && !e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(new Set());}}>
    {listHead}
    <div className="hv-rows m-list" ref={habitRows}>
    {!habits.length && <FirstUse title={T.habitBegin} className="hv-first"
      starters={[
        ...T.habitSuggestions.map(n => ({ label: n, onPick: () => startDraft(n) })),
        { label: T.habitB.starterAmount.name, detail: `${T.habitB.starterAmount.target} ${T.habitB.starterAmount.unit}`, onPick: () => startDraft(T.habitB.starterAmount.name, T.habitB.starterAmount) },
      ]}
      sample={<HabitsSample />} />}
    {habits.length > 0 && !shown.length && <div className="hv-empty hv-filter-empty" role="status"><p>{search ? T.habitUx.noMatch : T.habitUx.nothingRemaining}</p><button className="btn" onClick={() => {setFilter('all');setQuery('');setHeld(new Set());}}>{T.habitUx.showAll}</button></div>}
    {sectioned ? <>
      {sections.map(sec => <section className="hv-section" key={sec.slot ?? 'any'} aria-label={T.habitB.slots[sec.slot ?? 'any']}><h2 className="hv-section-head">{T.habitB.slots[sec.slot ?? 'any']} <span className="num">{sec.items.length}</span></h2><div className="hgrid">{sec.items.map(renderHabit)}</div></section>)}
      <div className="hgrid hv-add-grid">{addRow}</div>
    </> : <div className="hgrid">
      {!sectioned && shown.map(renderHabit)}
    {addRow}
    </div>}
      {archived.length > 0 && <details className="panel hv-archive"><summary>{T.habitB.archiveSummary(archived.length)}</summary>
        {archived.map(h => <div className="hv-archived" key={h.id} data-motion-row={h.id}>
          <div className="hv-archived-row"><div className="hv-archived-name"><b>{h.name}</b><small>{[isAvoid(h) && h.kind === 'number' ? T.habitB.limitOf(numText(h.target ?? 0,h.unit)) : isAvoid(h) ? T.habitB.avoidTag : '',frequency(h)].filter(Boolean).join(' · ')}</small></div>
            <button className="btn ghost" aria-expanded={archiveView === h.id} aria-label={`${h.name} / ${archiveView === h.id ? T.habitB.hideHistory : T.habitB.viewHistory}`} onClick={() => setArchiveView(archiveView === h.id ? null : h.id)}>{archiveView === h.id ? T.habitB.hideHistory : T.habitB.viewHistory}</button>
            <button className="btn" aria-label={`${h.name} / ${T.habitRestore}`} onClick={() => patch(h, {archived: false})}>{T.habitRestore}</button><button className="btn ghost" aria-label={`${h.name} / ${T.habitDelete}`} onClick={() => remove(h)}>{T.habitDelete}</button></div>
          {archiveView === h.id && <div className="hv-detail hv-archived-history">{renderProgress(h,stats(h,history).streak,true)}</div>}
        </div>)}
      </details>}
    </div>
    </section>
    {habits.length > 0 && <><ul className="hv-legend hv-page-legend"><li><i className="hv-map-cell" data-level="4" />{T.habitUx.legendDone}</li><li><i className="hv-map-cell" />{T.habitEmptyDay}</li><li><i className="hv-map-cell" data-state="skipped">/</i>{T.habitSkipped}</li><li><i className="hv-map-cell" data-state="unavailable" />{T.habitA.paused}</li><li>{T.habitUx.last12}</li></ul><footer className="hv-page-footer">{T.habitDesign.count(habits.length,habits.filter(h => h.pauseRanges?.some(r => r.from <= t && (!r.to || r.to >= t))).length)}</footer></>}
    </>}
    <div className="hv-pop-anchor"><Pop open={!!docs && !!exporting} onClose={closeExport} title={T.habitB.exportTitle} floating>{docs && exporting && exportForm()}</Pop></div>
    <div className="hv-pop-anchor"><Pop open={!!entry} onClose={closeEntry} title={T.habitA.entry} floating>{entry && <form className="hv-entry" onSubmit={e => {e.preventDefault();/* the note as typed in the box, not the state copy: a save straight after typing must not store the old text */const typed = (e.currentTarget.elements.namedItem('note') as HTMLTextAreaElement | null)?.value;const v=typed == null ? entry : {...entry,note:typed}, skip = v.state === 'skipped';mark(v.h,v.date,x => !planned(v.h,v.date) ? {...x,habitNotes:{...x.habitNotes,[v.h.id]:v.note.trim()}} : ({...x,metrics:{...x.metrics,[v.h.id]:v.h.kind === 'number' ? skip ? false : v.value : v.state === 'done'},skippedHabits:[...(x.skippedHabits ?? []).filter(id => id !== v.h.id),...(skip ? [v.h.id] : [])],habitNotes:{...x.habitNotes,[v.h.id]:v.note.trim()}}),`${longDate(v.date)} · ${T.habitUx.entrySaved}`);closeEntry();}}>
      <label>{T.habitDay}<input className="input" type="date" required min={history[0]} max={t} value={entry.date} disabled={!docs} onChange={e => {const d = e.target.value; if (d >= history[0] && d <= t) setEntry(loadEntry(entry.h,d));}} /></label>
      {!planned(entry.h,entry.date) && <p className="meta hv-entry-hint">{T.habitUx.entryNotPlanned}</p>}
      {entry.h.kind === 'number' ? <><label>{T.habitUx.status}<select className="input" value={entry.state === 'skipped' ? 'skipped' : 'recorded'} onChange={e => setEntry({...entry,state:e.target.value === 'skipped' ? 'skipped' : 'empty'})}><option value="recorded">{T.habitUx.recorded}</option><option value="skipped">{T.habitSkipped}</option></select></label>{entry.state !== 'skipped' && <label>{T.habitA.value}<input className="input" type="number" min="0" step="any" value={entry.value} onChange={e => setEntry({...entry,value:Math.max(0,Number(e.target.value))})} /></label>}</> : <label>{T.habitUx.status}<select className="input" aria-label={T.habitA.check} value={entry.state} onChange={e => setEntry({...entry,state:e.target.value})}><option value="empty">{T.habitEmptyDay}</option><option value="done">{T.habitCompleted}</option><option value="skipped">{T.habitSkipped}</option></select></label>}
      <label>{T.habitA.note}<textarea className="input" name="note" value={entry.note} onChange={e => setEntry(cur => cur && {...cur,note:e.target.value})} /></label><button className="btn hv-entry-save" type="submit">{T.settingsDraft.save}</button>
    </form>}</Pop></div>
    <div className="hv-pop-anchor"><Pop open={!!pause} onClose={() => {setPause(null); restore();}} title={T.habitA.pause} floating>{pause && <form className="hv-entry" onSubmit={e => {e.preventDefault();patch(pause,{pauseRanges:[...(pause.pauseRanges ?? []),{from:pauseFrom,...(pauseTo ? {to:pauseTo} : {})}]});openDetail(pause.id, false, document.getElementById(`disclosure-${pause.id}`));setPause(null);}}><label>{T.habitA.from}<input className="input" type="date" required value={pauseFrom} onChange={e => setPauseFrom(e.target.value)} /></label><label>{T.habitA.to}<input className="input" type="date" min={pauseFrom} value={pauseTo} onChange={e => setPauseTo(e.target.value)} /></label><button className="btn" type="submit">{T.settingsDraft.save}</button></form>}</Pop></div>
  </div>;
}

function HabitCheck() { return <svg className="hv-checkmark" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10" pathLength="1" /></svg>; }

function HabitStatHelp({breakdown, excluded}: {breakdown: string; excluded: string}) {
  const T = useT(), id = useId();
  const [open, setOpen] = useState(false);
  return <span className="hv-stat-help" onBlur={() => setOpen(false)} onKeyDown={e => {
    if (open && e.key === 'Escape') {e.stopPropagation(); setOpen(false);}
  }}>
    <button type="button" aria-label={T.habitB.statHelp} aria-describedby={id} onClick={() => setOpen(!open)}>?</button>
    <span role="tooltip" id={id} className="hv-stat-note" data-open={open}><b>{breakdown}</b><span>{excluded}</span><span>{T.habitB.statNote}</span></span>
  </span>;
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
