import { OverlayDialog } from './OverlayDialog';
import { useHistorySearch, type SearchResult as HistoryResult } from '../lib/historySearch';
import { SearchResult } from './SearchResult';
import '../screens/search.css';
import { useEffect, useState } from 'react';
import { useAccount, useSettings } from '../App';
import { getLang, loadedWords, loadLang, useT } from '../lib/i18n';
import { navigate, navigateSection } from '../lib/router';
import { addDays, today, displayWeekOf as weekOf, monthOf, quarterOf, displayWeekStart as weekStart, weekNumber, rangeLabel, monthTitle, weekdayLong, shortDate, clock } from '../lib/dates';
import { listsOf, taskDraftDetails } from '../lib/tasks';
import { effectivePlan, emptyDay, emptyInbox, featureOn, uid, type Block, type DayDoc, type Feature, type InboxDoc } from '../lib/model';
import { useDoc, updateKey } from '../lib/useDoc';
import { captureTask, insertCaptured, parseTaskDraft, unknownTaskLists } from '../lib/taskQuickAdd';
import { parsePalette, type BlockDraft, type GoTarget } from '../lib/paletteParse';
import { offerUndo } from '../lib/undo';
import { useFocusDay, startFocus, pauseFocus, resumeFocus, finishPhase, resetCycle, settingsFocus } from '../lib/focus';
import { setThemePref, setMotionPref } from '../lib/theme';
import './palette.css';

import { foldSearch as fold } from '../../../server/src/search-text.mjs';
const matches = (text: string, query: string) => { let i = 0; const s = fold(text); for (const c of fold(query)) { i = s.indexOf(c, i); if (i < 0) return false; i++; } return true; };
const storage = 'sc:palette:recent';
function recent(): string[] { try { const v: unknown = JSON.parse(localStorage.getItem(storage) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 8) : []; } catch { return []; } }
type Command = { id: string; label: string; note?: string; keywords?: string; shortcut?: string; result?: HistoryResult; run: () => unknown };
export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const T = useT(), P = T.palette, { settings } = useSettings();
  const otherLang = getLang() === 'en' ? 'tr' : 'en';
  const [alternate, setAlternate] = useState(() => loadedWords(otherLang));
  const other = loadedWords(otherLang) ?? alternate;
  useEffect(() => {
    if (loadedWords(otherLang)) return;
    let active = true;
    void loadLang(otherLang).then(words => { if (active) setAlternate(words); }, () => {});
    return () => { active = false; };
  }, [otherLang]);
  const { active, key, holder } = useFocusDay();
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [query, setQuery] = useState(''), [selected, setSelected] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const t = today();
  const colon = query.indexOf(':');
  const prefix = fold(query.slice(0,colon).trim()), body = query.slice(colon+1).trim();
  const task = colon >= 0 && P.taskAliases.some(s=>fold(s)===prefix), capture = colon >= 0 && P.captureAliases.some(s=>fold(s)===prefix);
  // a line read as a place to go, a block or a task (lib/paletteParse.ts); the "Task: …" form with a colon is handled below
  const parsed = task || capture ? null : parsePalette(query, t, settings.weekStart, settings.defaultBlockMinutes);
  // a task line does not wait for the inbox to load: the save reads it (updateKey)
  const longTerm = featureOn(settings, 'longTerm');
  const disabledDestination = parsed?.type === 'go' && !longTerm && ['month', 'quarter', 'year'].includes(parsed.target.level);
  const natural = parsed && !disabledDestination && (parsed.type !== 'task' || featureOn(settings,'inbox')) ? parsed : null;
  const adding = !!natural && natural.type !== 'go';
  const searchOn = !task && !capture && !adding;
  const {results: searchResults, loading: searching, error: searchError} = useHistorySearch(searchOn ? query : '');
  const { value: blockDay } = useDoc<DayDoc>(`day:${natural?.type === 'block' ? natural.draft.date : t}`, emptyDay);
  const [history] = useState(recent);
  const locked = !!settingsFocus(settings).strict && active?.phase === 'focus';
  const destinations: [keyof typeof T.nav, string, string?, Feature?][] = [
    ['year',`/year/${t.slice(0,4)}`,'Y','longTerm'],['home',settings.startScreen === 'day' ? '/?overview' : '/'],['today',`/day/${t}`,'T'],['week',`/week/${weekOf(t)}`,'W'],['month',`/month/${monthOf(t)}`,'M','longTerm'],['quarter',`/quarter/${quarterOf(t)}`,'Q','longTerm'],['focus','/focus','F'],['inbox','/tasks','I','inbox'],['habits','/habits','H','habits'],['metrics','/metrics',undefined,'metrics'],['boards','/boards',undefined,'boards'],['countdown','/countdown',undefined,'countdown'],['shutdown',`/shutdown/${t}`,'S'],['settings','/settings'],
    ['grades','/grades',undefined,'grades'], ['timeReport','/time',undefined,'timeReport'],
    ['routines','/routines',undefined,'routines'], ['bills','/bills',undefined,'bills'], ['values','/values',undefined,'values'],
  ];
  const { user } = useAccount();
  const commands: Command[] = destinations.filter(([, , , f]) => !f || featureOn(settings,f)).map(([id,path,shortcut]) => ({id, label:id === 'year' ? T.year.go : T.nav[id], keywords:`${T.nav[id]} ${other?.nav[id] ?? ''}`,shortcut,run:()=>navigate(path)}));
  const sections = [['s-hours','workday'],['s-notif','notifications'],['s-focus','focus'],['s-data','data']] as const;
  commands.push({ id: 'personalize', label: T.personalize.title, keywords: other?.personalize.title, run: () => navigate('/personalize') });
  for (const [id,name] of sections) commands.push({id, label:P.sections[name], keywords:other?.palette.sections[name],run:()=>id === 's-hours' ? navigate('/personalize#s-hours') : navigateSection(id)});
  for (const [id,label] of [['s-metrics',T.editMetrics],['s-ritual',T.editSteps],['s-tpl',T.editTemplates]]) { if(id !== 's-metrics' || featureOn(settings,'metrics')) commands.push({id,label,run:()=>navigateSection(id)}); }
  if(user.isAdmin) commands.push({id:'server-status',label:T.serverStatus.title,run:()=>navigate('/settings/status')});
  commands.push({id:'agenda',label:T.calendarViews.agenda,keywords:'agenda ajanda',shortcut:'A',run:()=>navigate('/agenda')});
  commands.push({id:'plan',label:T.keys.planWeek,keywords:other?.keys.planWeek,shortcut:'P',run:()=>navigate(`/plan/${weekOf(t)}`)}, {id:'review',label:T.review.open,keywords:other?.review.open,run:()=>navigate(`/review/${weekOf(t)}`)});
  const plans = [['day', t], ...(featureOn(settings, 'longTerm') ? [['month', t.slice(0, 7)], ['quarter', quarterOf(t)], ['year', t.slice(0, 4)]] : [])] as ['day' | 'month' | 'quarter' | 'year', string][];
  for (const [scale, id] of plans) commands.push({ id: `plan-${scale}`, label: T.planFlow[scale].start, keywords: other?.planFlow[scale].start, run: () => navigate(`/plan/${id}`) });
  const add = (id: keyof typeof P, run: () => unknown, available = true) => { if (available) commands.push({id, label: String(P[id]), keywords:other && String(other.palette[id]),run}); };
  add('start',()=>startFocus({blockId:null,label:'',minutes:settingsFocus(settings).focusMin,ifIdle:true}),!active);
  add('pause',()=>pauseFocus(key),!!active && !active.roomId && !locked && active.pausedLeft == null);
  add('resume',()=>resumeFocus(key),!!active && !active.roomId && !locked && active.pausedLeft != null);
  add('skip',()=>finishPhase(settings,true,{key,startedAt:active?.startedAt}),!!active && !active.roomId && !locked);
  add('reset',()=>resetCycle(key),!!holder?.focus);
  add('theme',()=>setThemePref(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  add('motion',()=>setMotionPref(document.documentElement.dataset.motion === 'reduce' ? 'full' : 'reduce'));
  commands.push({id:'help',label:T.keys.help,shortcut:'?',keywords:other?.keys.help,run:()=>setTimeout(()=>window.dispatchEvent(new Event('sc:help')),0)});
  const lists = listsOf(inbox ?? emptyInbox(), T);
  const smart = settings.smartTaskSyntax !== false;
  const preview = (text: string) => {
    const draft = parseTaskDraft(text, lists, t, smart);
    const missing = smart && inbox ? unknownTaskLists(text, lists) : [];
    return [draft.text, ...taskDraftDetails(T, draft, lists, missing, settings.defaultCaptureList)];
  };
  const taskPreview = task && body ? preview(body) : null;
  const dayName = (d: string) => `${weekdayLong(d)} ${shortDate(d)}${d.slice(0,4) === t.slice(0,4) ? '' : ' ' + d.slice(0,4)}`;
  const goName = (g: GoTarget) => g.level === 'day' ? dayName(g.id) : g.level === 'week' ? `${T.nav.week} ${weekNumber(g.id)} · ${rangeLabel(weekStart(g.id), addDays(weekStart(g.id), 6))}` : g.level === 'month' ? monthTitle(g.id) : g.level === 'quarter' ? `Q${g.id.slice(-1)} ${g.id.slice(0,4)}` : g.id;
  const blockName = (d: BlockDraft) => `${P.blockWord} · ${dayName(d.date)} ${clock(d.start)}–${clock(d.end)} · ${T.kinds[d.kind].name} · ${d.label || T.untitledBlock}`;
  const addBlock = async (d: BlockDraft) => {
    const block: Block = { id: uid(), start: d.start, end: d.end, label: d.label, note: '', kind: d.kind }, key = `day:${d.date}`;
    await updateKey<DayDoc>(key, emptyDay, doc => ({ ...doc, columns: doc.columns.map((c, i) => i === doc.columns.length - 1 ? { ...c, blocks: [...c.blocks, block].sort((a, z) => a.start - z.start) } : c) }));
    offerUndo(P.added(blockName(d)), () => { void updateKey<DayDoc>(key, emptyDay, doc => ({ ...doc, columns: doc.columns.map(c => ({ ...c, blocks: c.blocks.filter(b => b.id !== block.id) })) })); });
  };
  const addTask = async (text: string, literal = false) => {
    const id = uid();
    let title = text;
    await updateKey<InboxDoc>('inbox', emptyInbox, d => {
      const draft = parseTaskDraft(text, listsOf(d, T), t, smart && !literal);
      title = draft.text;
      const item = { ...draft, id, done: false, created: new Date().toISOString() };
      return { ...d, items: insertCaptured(d.items, captureTask(d, item, settings), settings) };
    });
    offerUndo(P.added(`${P.taskWord} · ${title}`), () => { void updateKey<InboxDoc>('inbox', emptyInbox, d => ({ ...d, items: d.items.filter(x => x.id !== id) })); });
  };
  let filtered = commands.filter(c=>matches(`${c.label} ${c.keywords ?? ''}`,query));
  if (natural?.type === 'go') { const g = natural.target; filtered.unshift({id:'date',label:`${P.go}: ${goName(g)}`,run:()=>navigate(g.path)}); }
  if (natural?.type === 'block') {
    const d = natural.draft, clash = blockDay ? effectivePlan(blockDay).filter(b => b.start < d.end && d.start < b.end).map(b => b.label || T.untitledBlock) : [];
    filtered.unshift({id:'block-add',label:`${P.add}: ${blockName(d)}`,note:clash.length ? T.blockOverlap([...new Set(clash)].slice(0,2).join(', ')) : undefined,run:()=>addBlock(d)});
  }
  if (natural?.type === 'task') {
    const text = natural.body;
    filtered.unshift({id:'task-add',label:`${P.add}: ${P.taskWord} · ${preview(text).join(' · ')}`,run:()=>addTask(text)});
  }
  if ((task || capture) && body && featureOn(settings,'inbox')) {
    const title = taskPreview?.[0] ?? body;
    filtered = [{id:task?'task':'capture',label:`${task?P.task:P.capture}: ${title}`,run:()=>addTask(body, capture)}];
  }
  if (!query) filtered.sort((a,b)=>(history.indexOf(a.id)<0?99:history.indexOf(a.id))-(history.indexOf(b.id)<0?99:history.indexOf(b.id)));
  const commandCount = filtered.length;
  if (searchOn && query.trim().length >= 2 && searchResults.length) filtered.push(...searchResults.map((r,i)=>({id:'history-'+i,label:r.title,result:r,run:()=>navigate(r.href)})), {id:'search-all',label:T.historySearch.more,run:()=>navigate('/search?q='+encodeURIComponent(query))});
  const index = Math.min(selected,Math.max(0,filtered.length-1));
  const execute = async (c: Command) => { if (busy) return; setBusy(true); setError(false); try { await c.run(); try { localStorage.setItem(storage,JSON.stringify([c.id,...history.filter(x=>x!==c.id)].slice(0,8))); } catch { /* optional device history */ } onClose(); } catch { setError(true); setBusy(false); } };
  useEffect(()=>{document.getElementById(`palette-option-${index}`)?.scrollIntoView({block:'nearest'});},[index]);
  return <OverlayDialog variant="utility" className="command-palette" title={P.title} onClose={onClose}
    onKeyDown={e => {
      if (!(e.target instanceof HTMLInputElement)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected((index + (e.key === 'ArrowDown' ? 1 : -1) + filtered.length) % Math.max(1, filtered.length));
      }
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (filtered[index]) void execute(filtered[index]);
      }
    }}
    leading={<input className="palette-search" data-overlay-focus role="combobox" aria-label={P.title} aria-expanded="true" aria-controls="palette-results" aria-autocomplete="list" aria-activedescendant={filtered[index]?`palette-option-${index}`:undefined} placeholder={P.placeholder} value={query} onChange={e=>{setQuery(e.target.value);setSelected(0);}} />}
    footer={<p className="palette-help">{P.syntax}</p>}>
    <div className="palette-body">
      {taskPreview && <p className="palette-preview">{P.preview}: {taskPreview.join(' · ')}</p>}
      <div id="palette-results" role="listbox" aria-label={P.title} aria-busy={busy}>{filtered.map((c,i)=><div key={c.id} id={`palette-option-${i}`} role="option" aria-selected={i===index} onMouseMove={()=>setSelected(i)} onClick={()=>void execute(c)}><span>{i===commandCount && query.trim().length>=2 && searchOn && <small className="palette-history-heading">{T.historySearch.history}</small>}{c.result?<SearchResult result={c.result} query={query}/>:c.label}{c.note&&<small className="palette-note">{c.note}</small>}</span>{c.shortcut&&<kbd>{c.shortcut}</kbd>}</div>)}{!filtered.length&&<p role="status">{P.none}</p>}</div>
      {searchOn && query.trim().length >= 2 && !searchResults.length && <p role={searchError?'alert':'status'}>{T.historySearch.history}: {searching?T.historySearch.loading:searchError?T.historySearch.error:T.historySearch.none}</p>}
      {error&&<p role="alert">{P.error}</p>}
    </div>
  </OverlayDialog>;
}
