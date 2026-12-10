import { focusOverlay, OverlayDialog } from '../components/OverlayDialog';
import { ProseArea } from '../components/ProseArea';
import { RoundAction } from '../components/overview/RoundAction';
import { confirmAction } from '../components/ConfirmDialog';
import { decideMoves, postponed } from '../lib/taskDeferral';
import { PlannedBlocks } from '../components/TaskBlockLink';
import './TasksExtras.css';
import { useWholeRows } from './useWholeRows';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TimeSelect } from '../components/TimeSelect';
import { Checklist } from '../components/Checklist';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconBell, IconExternal, IconGrip, IconLink, IconMapPin, IconMore, IconPlus, IconNotes, IconRepeat, IconSearch, IconTag, IconX, IconCaret } from '../components/Icons';
import { Pop } from '../components/Pop';
import { Segmented } from '../components/Segmented';
import { ESTIMATES, dueWords } from '../components/TaskMeta';
import { addDays, clockText, duration, longDate, nowMinutes, shortDate, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { activeColumn, emptyDay, emptyInbox, MAX_COLUMNS, uid, type DayDoc, type InboxDoc, type Item, type LabelColor, type Recur, type TaskList, type TaskTemplate, type TaskTemplateItem } from '../lib/model';
import { api } from '../lib/api';
import { collectEligibleDraftTasks, draftRevisionPoint } from '../lib/scheduleDraft';
import { applyReviewedDraft, ScheduleDraftDialog, updateDraftDay, type DraftReview } from '../components/ScheduleDraftDialog';
import { refreshCalendars, useCalendar } from '../lib/calendar';
import { navigate, onLinkClick } from '../lib/router';
import { useSettings } from '../App';
import { settingsFocus, startFocus } from '../lib/focus';
import {
  matchesFilter, COLLECTIONS, DEFAULT_LIST, PRESETS, SORTS, TAG, blockedBy, daysTo, inView, isActive, isOpen, listOf, listsOf, onRuleDay, presetOf, recurWords, rollOn, sortTasks, wouldCycle, type Sort,
} from '../lib/tasks';
import { assignSortOrder } from '../../../server/src/task-order.mjs';
import { insertAt, offerUndo } from '../lib/undo';
import { InboxTriage } from '../components/InboxTriage';
import { DayChips } from '../components/TemplatesDialog';
import { updateKey, useDoc, useRange } from '../lib/useDoc';
import { calibrateEstimates, calibrationStart, estimateCalibration } from '../lib/calibration';
import { SettingRow, SwitchRow } from '../components/SettingRow';
import { captureTask, insertCaptured, parseTaskDraft, unknownTaskLists } from '../lib/taskQuickAdd';
import { cleanTrash, trashTasks, restoreTasks } from '../lib/taskTrash';
import { taskMatches } from '../lib/taskSearch';

const TINTS: LabelColor[] = ['blue', 'green', 'amber', 'red', 'grey'];
/** reminders, in minutes before the due time */
const REMINDS = [0, 5, 15, 30, 60, 120, 1440];
function safeUrl(v?: string): string | undefined {
  const s = (v ?? '').trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : undefined;
  } catch {
    return undefined;
  }
}
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };

/** What a day's task list gets of a task: the task without what only the lists need. */
const forDay = (t: Item): Item => ({ id: uid(), text: t.text, done: false, ...(t.privacy && t.privacy !== 'PUBLIC' ? { privacy: t.privacy } : {}), list: t.list, waiting: t.waiting, waitingNote: t.waitingNote, review: t.review, deferCount: t.deferCount, due: t.due, dueTime: t.dueTime, remind: t.remind, estimate: t.estimate, steps: t.steps?.map((s) => ({ ...s, done: false })), card: t.card, plannedRepeat: t.repeat ? { id: t.id, due: t.due, start: t.start, doneCount: t.doneCount ?? 0 } : undefined });

/**
 * Tasks put on a day: a one-off task moves there (it leaves the lists); a repeating one is copied and comes back on
 * its next date.
 */
export async function toDay(items: Item[], date: string, T?: import('../lib/words/en').Words) {
  items = items.filter(isOpen);
  if (!items.length) return [];
  if(T){const candidates=items.filter(t=>postponed(t,t.due,date));if(candidates.length){const r=await decideMoves(candidates,T);if(!r)return [];await updateKey<InboxDoc>('inbox',emptyInbox,b=>({...trashTasks(b,r.deleted.map(t=>t.id)),items:b.items.map(t=>r.back.find(x=>x.id===t.id)??t)}));items=[...items.filter(t=>!candidates.includes(t)),...r.moving];}}

  const copies = items.map(forDay);
  await updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => ({ ...d, tasks: [...d.tasks, ...copies] }));
  await updateKey<InboxDoc>('inbox', emptyInbox, (b) => takeOut(b, items.map((x) => x.id)));
  return copies.map((c) => c.id);
}
/** One task put on a day, with an undo that takes it back off and returns the task as it was. */
async function planOn(t: Item, date: string, message: string, T: import('../lib/words/en').Words, onUndone?: () => void) {
  const ids = await toDay([t], date, T);
  if (!ids.length) return;
  offerUndo(message, () => {
    updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => ({ ...d, tasks: d.tasks.filter((x) => !ids.includes(x.id)) }));
    updateKey<InboxDoc>('inbox', emptyInbox, (b) => ({ ...b, items: b.items.some((x) => x.id === t.id) ? b.items.map((x) => (x.id === t.id ? t : x)) : [...b.items, t] }));
    onUndone?.();
  });
}
const takeOut = (b: InboxDoc, ids: string[]): InboxDoc => ({
  ...b,
  items: b.items.flatMap((x) => (!ids.includes(x.id) ? [x] : x.repeat ? [x] : [])),
});

const forTemplate = ({ text, estimate, tags, notes, priority, steps }: Item): TaskTemplateItem => ({
  text, estimate, tags: tags?.slice(), notes, priority, steps: steps?.map(forTemplate),
});

const fromTemplate = ({ text, estimate, tags, notes, priority, steps }: TaskTemplateItem): Item => ({
  id: uid(), text, done: false, estimate, tags: tags?.slice(), notes, priority, steps: steps?.map(fromTemplate),
});

/**
 * The task lists, after the tasks apps of calendar servers: lists of one's own (the first, "Inbox", always there) and
 * collections gathered from all of them (today, the next 7 days, important, in progress, completed). A task holds a
 * start and a due date, a priority (the star is "high"), how far along it is, tags, notes, subtasks, an estimate and a
 * rule to come back by (every day, every 2 days, on chosen weekdays, every month...). Click a task for its details.
 */
function InboxTasks({ view: asked }: { view?: string }) {
  const { settings, update: updateSettings } = useSettings();
  const T = useT();
  const { value: doc, update, status, error, retry } = useDoc<InboxDoc>('inbox', emptyInbox);
  useEffect(() => { if (doc?.trash?.some((x) => Date.parse(x.deletedAt) <= Date.now() - 30 * 86400000)) update((b) => cleanTrash(b)); }, [doc, update]);
  const items = doc?.items ?? [];
  const lists = listsOf(doc ?? emptyInbox(), T);
  const allTags = useMemo(() => [...new Set(items.flatMap((t) => t.tags ?? []))].sort((a, b) => a.localeCompare(b)), [items]);
  // the address names a collection, a list, or a tag (tag:<name>)
  const wanted = asked ? decodeURIComponent(asked) : '';
  const tagView = wanted.startsWith(TAG) ? wanted.slice(TAG.length) : null;
  const filter = doc?.filters?.find((f) => f.id === wanted);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [editingFilter, setEditingFilter] = useState<import('../lib/model').SavedTaskFilter | null>(null);
  const view = wanted === 'trash' ? 'trash' : filter ? wanted : (COLLECTIONS as readonly string[]).includes(wanted) || lists.some((l) => l.id === wanted) || (tagView && allTags.includes(tagView)) ? wanted : 'all';
  const isList = view !== 'trash' && !filter && !(COLLECTIONS as readonly string[]).includes(view) && !view.startsWith(TAG);
  const viewName = view === 'trash' ? T.tkTrash : filter ? filter.name : isList ? lists.find((l) => l.id === view)!.name : view.startsWith(TAG) ? `#${view.slice(TAG.length)}` : T.tkViews[view as keyof typeof T.tkViews];
  const [sort, setSort] = useState<Sort>(() => (SORTS as string[]).includes(store.get('sc-tasks-sort') ?? '') ? store.get('sc-tasks-sort') as Sort : 'due');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(new URLSearchParams(location.search).get('task'));
  const [showDone, setShowDone] = useState(false);
  // going through the inbox one task at a time: the tasks waiting when it opened
  const [triage, setTriage] = useState<string[] | null>(null);
  const [draft, setDraft] = useState('');
  const [literalEntry, setLiteralEntry] = useState(false);
  const smartAdd = settings.smartTaskSyntax !== false && !literalEntry;
  const setSmartAdd = (enabled: boolean) => setLiteralEntry(!enabled);
  const parsedDraft = smartAdd ? parseTaskDraft(draft, lists, today()) : { text: draft.trim() };
  const taskRows = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useWholeRows(taskRows, '.tk-row');
  useWholeRows(sidebar, '.tk-views li');
  const addInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (new URLSearchParams(location.search).has('add')) addInput.current?.focus(); }, [!!doc]);
  useEffect(() => { setOpenId(null); setShowDone(false); }, [view]);
  // single keys on this screen: N writes a task, / searches, X starts or ends picking several (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))) return;
      if (document.querySelector('dialog[open], .more-sheet, .tour, .kb-pop')) return;
      if (e.key === 'n' && addInput.current) { e.preventDefault(); addInput.current.focus(); }
      else if (e.key === '/') { e.preventDefault(); searchInput.current?.focus(); }
      else if (e.key === 'x') { e.preventDefault(); setOpenId(null); setSel((s) => (s ? null : new Set())); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const set = async (id: string, p: Partial<Item>) => {
    const t = items.find(x => x.id === id);
    if (t && postponed(t, t.due, p.due)) {
      const result = await decideMoves([{...t,...p}], T); if (!result) return;
      update(b => ({...trashTasks(b, result.deleted.map(x=>x.id)),items:b.items.flatMap(x=>x.id===id?[...result.moving,...result.back]:[x])})); return;
    }
    update((b) => ({ ...b, items: b.items.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  };
  const matches = (t: Item) => taskMatches(t, q);
  const shown = sortTasks(items.filter((t) => (filter ? matchesFilter(t, filter) : inView(t, view, items)) && matches(t)), sort);
  // in a list, its done tasks fold away under the open ones
  const doneHere = isList ? sortTasks(items.filter((t) => t.done && listOf(t) === view && matches(t)), sort) : [];
  const count = (v: string) => items.filter((t) => inView(t, v, items)).length;
  const open = items.find((t) => t.id === openId) ?? null;
  const waitingInInbox = items.filter((t) => isActive(t) && !t.list && !t.due && !t.start && !t.waiting && !t.repeat);

  /** Ticked: a repeating task comes back on its next date, any other is done (both can be undone). */
  const tick = (t: Item) => {
    if (t.cancelled) return;
    if (t.done) {
      set(t.id, { done: false, doneAt: undefined });
      offerUndo(T.tkReopenedN(1), () => set(t.id, { done: t.done, doneAt: t.doneAt }));
      return;
    }
    if (t.repeat) {
      const p = rollOn(t);
      set(t.id, p);
      // the last time of a rule that ends: done for good
      offerUndo(p.done ? T.tkSeriesDone(t.text) : T.tkNext(t.text, shortDate(p.due ?? p.start!)),
        () => set(t.id, { repeat: t.repeat, due: t.due, start: t.start, percent: t.percent, steps: t.steps, doneCount: t.doneCount, lastDone: t.lastDone, done: false, doneAt: undefined }));
      return;
    }
    set(t.id, { done: true, doneAt: today() });
    offerUndo(T.doneLabel(t.text), () => set(t.id, { done: false, doneAt: undefined }));
  };
  const remove = (t: Item, onUndone?: () => void) => {
    const at = items.findIndex((x) => x.id === t.id);
    update((b) => trashTasks(b, [t.id]));
    if (openId === t.id) setOpenId(null);
    offerUndo(T.deleted(t.text), () => { update((b) => ({ ...b, ...restoreTasks(b, [t.id]), items: insertAt(b.items.filter((x) => x.id !== t.id), at, t) })); onUndone?.(); });
  };
  // a task written in a collection gets what the collection is about
  const add = (text: string, createList?: string) => {
    const newList = createList ? { id: uid(), name: createList } : undefined;
    const availableLists = newList ? [...lists, newList] : lists;
    const t: Item = { id: uid(), text, done: false, created: new Date().toISOString(), list: isList && view !== DEFAULT_LIST ? view : undefined };
    if (view === 'today' || view === 'week') t.due = today();
    if (view === 'important') t.priority = 1;
    if (view === 'current') t.start = today();
    if (view === 'someday') t.someday = true;
    if (view.startsWith(TAG)) t.tags = [view.slice(TAG.length)];
    const parsed = smartAdd ? parseTaskDraft(text, availableLists, today()) : { text };
    const tags = [...new Set([...(t.tags ?? []), ...(parsed.tags ?? [])])];
    const task: Item = { ...t, ...parsed, tags: tags.length ? tags : undefined };
    if (task.list === DEFAULT_LIST) task.list = undefined;
    update((b) => ({ ...b, lists: newList ? [...(b.lists ?? []), newList] : b.lists, items: insertCaptured(b.items, captureTask(newList ? {...b, lists:[...(b.lists ?? []),newList]} : b, task, settings, isList ? view : undefined), settings) }));
  };
  /** The completed tasks on screen come back open (one undo puts them all back as they were). */
  const reopenDone = () => {
    const back = (view === 'completed' ? shown : doneHere).filter((t) => t.done);
    const ids = new Set(back.map((t) => t.id));
    update((b) => ({ ...b, items: b.items.map((x) => (ids.has(x.id) ? { ...x, done: false, doneAt: undefined } : x)) }));
    offerUndo(T.tkReopenedN(back.length), () => update((b) => ({ ...b, items: b.items.map((x) => { const was = back.find((y) => y.id === x.id); return was ? { ...x, done: was.done, doneAt: was.doneAt } : x; }) })));
  };
  const clearDone = () => {
    // only what is on screen: with a search, the completed tasks it hides stay (same set as "reopen")
    const gone = (view === 'completed' ? shown : doneHere).filter((t) => t.done);
    update((b) => trashTasks(b, gone.map((t) => t.id)));
    offerUndo(T.tkDoneDeleted(gone.length), () => update((b) => ({ ...b, ...restoreTasks(b, gone.map((t) => t.id)) })));
  };

  // ---- dragging a task: by its grip, onto another row (one's own order) or onto a list, a tag or a collection ----
  type Over = { kind: 'row'; id: string; after: boolean } | { kind: 'view'; view: string } | null;
  const [drag, setDrag] = useState<{ t: Item; x: number; y: number; over: Over } | null>(null);
  const overAt = (x: number, y: number, id: string): Over => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const r = el?.closest<HTMLElement>('.tk-main .tk-row[data-id]');
    if (r) { if (r.dataset.id === id) return null; const b = r.getBoundingClientRect(); return { kind: 'row', id: r.dataset.id!, after: y > b.top + b.height / 2 }; }
    const v = el?.closest<HTMLElement>('[data-drop]');
    return v && v.dataset.drop !== view ? { kind: 'view', view: v.dataset.drop! } : null;
  };
  const grab = (t: Item, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false, over: Over = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = true;
      over = overAt(ev.clientX, ev.clientY, t.id);
      setDrag({ t, x: ev.clientX, y: ev.clientY, over });
    };
    const end = (drop: boolean) => () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setDrag(null);
      if (!drop || !over) return;
      if (over.kind === 'row') reorder(t.id, over.id, over.after);
      else dropOn(t, over.view);
    };
    const up = end(true), cancel = end(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  /** One's own order: compute the rank against the full list order so hidden siblings never collide. */
  const reorder = (id: string, target: string, after: boolean) => {
    const ids = shown.map((x) => x.id).filter((x) => x !== id);
    ids.splice(ids.indexOf(target) + (after ? 1 : 0), 0, id);
    update((b) => {
      const byId = new Map(b.items.map((x) => [x.id, x]));
      const moved = byId.get(id);
      if (!moved) return b;
      const list = listOf(moved);
      const visibleSet = new Set(ids);
      const visibleItems = ids.map((x) => byId.get(x)).filter((x): x is Item => !!x);
      const hidden = b.items.filter((x) => !visibleSet.has(x.id) && listOf(x) === list);
      let fullOrder: Item[];
      if (sort === 'manual') {
        fullOrder = sortTasks([...visibleItems, ...hidden], 'manual').filter((x) => x.id !== id);
        const targetIdx = fullOrder.findIndex((x) => x.id === target);
        fullOrder.splice(targetIdx >= 0 ? targetIdx + (after ? 1 : 0) : fullOrder.length, 0, moved);
      } else {
        fullOrder = [...visibleItems, ...sortTasks(hidden, 'manual')];
      }
      const changes = assignSortOrder(fullOrder, id);
      const at = b.items.map((x, i) => (ids.includes(x.id) ? i : -1)).filter((i) => i >= 0);
      const next = [...b.items];
      at.forEach((i, k) => { next[i] = byId.get(ids[k])!; });
      for (let i = 0; i < next.length; i++) {
        if (next[i].id in changes) next[i] = { ...next[i], sortOrder: changes[next[i].id] };
      }
      return { ...b, items: next };
    });
    if (sort !== 'manual') { setSort('manual'); store.set('sc-tasks-sort', 'manual'); }
  };
  /** Dropped on the side column: into a list, given a tag, starred, due today, started, or done. */
  const dropOn = (t: Item, v: string) => {
    if (v === 'completed') { tick(t); return; }
    const p: Partial<Item> = v === 'someday' ? { someday: true } : v === 'today' ? { due: today(), someday: undefined }
      : v === 'important' ? { priority: 1, someday: undefined } : v === 'current' ? { start: today(), someday: undefined }
      : v.startsWith(TAG) ? { tags: [...new Set([...(t.tags ?? []), v.slice(TAG.length)])] }
      : { list: v === DEFAULT_LIST ? undefined : v };
    set(t.id, p);
    const name = v.startsWith(TAG) ? `#${v.slice(TAG.length)}` : lists.find((l) => l.id === v)?.name ?? T.tkViews[v as keyof typeof T.tkViews];
    offerUndo(T.tkMovedTo(t.text, name), () => set(t.id, { due: t.due, priority: t.priority, start: t.start, tags: t.tags, list: t.list, someday: t.someday }));
  };
  const target = (v: string) => (drag?.over?.kind === 'view' && drag.over.view === v ? ' drop' : '');

  // ---- several tasks at once: picked with "Select" (or Ctrl/Cmd + click), then moved, dated, starred, tagged, done or deleted ----
  const [sel, setSel] = useState<Set<string> | null>(null);
  useEffect(() => setSel(null), [view]);
  const pick = (id: string) => setSel((s) => { const n = new Set(s ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const picked = items.filter((t) => sel?.has(t.id));
  const [templateDialog, setTemplateDialog] = useState<'save' | 'browse' | null>(null);
  const saveTemplate = (name: string) => {
    if (!picked.length) return;
    const template = { id: uid(), name, items: picked.map(forTemplate) };
    update((b) => ({ ...b, templates: [...(b.templates ?? []), template] }));
    setTemplateDialog(null);
  };
  const applyTemplate = (template: TaskTemplate, destination: string) => {
    const created = new Date().toISOString();
    const copies = template.items.map((task) => ({
      ...fromTemplate(task), list: destination === DEFAULT_LIST ? undefined : destination, created,
    }));
    update((b) => ({
      ...b, items: settings.newTaskPosition === 'top' ? [...copies, ...b.items] : [...b.items, ...copies],
    }));
    setTemplateDialog(null);
    setSel(null);
    setQ('');
    go(destination);
  };
  const deleteTemplate = (template: TaskTemplate) => {
    update((b) => ({ ...b, templates: b.templates?.filter((entry) => entry.id !== template.id) }));
    offerUndo(T.tkTemplates.deleted(template.name), () => update((b) => ({
      ...b, templates: [...(b.templates ?? []), template],
    })));
  };
  /** One change to every picked task (null = deleted), undone together. */
  const bulk = async (change: (t: Item) => Partial<Item> | null, message: string) => {
    const before = picked;
    const dated = before.filter(t=>postponed(t,t.due,change(t)?.due));
    if(dated.length){const r=await decideMoves(dated.map(t=>({...t,...change(t)})),T);if(!r)return;const changed=[...r.moving,...r.back];update(b=>({...trashTasks(b,r.deleted.map(t=>t.id)),items:b.items.flatMap(t=>dated.some(x=>x.id===t.id)?changed.filter(x=>x.id===t.id):before.some(x=>x.id===t.id)?[{...t,...change(t)}]:[t])}));setSel(new Set());return;}
    const ids = new Set(before.map((t) => t.id));
    update((b) => ({ ...trashTasks(b, before.filter((t) => change(t) === null).map((t) => t.id)), items: b.items.flatMap((x) => { if (!ids.has(x.id)) return [x]; const p = change(x); return p ? [{ ...x, ...p }] : []; }) }));
    offerUndo(message, () => update((b) => ({ ...b, ...restoreTasks(b, [...ids]), items: [...b.items.filter((x) => !ids.has(x.id)), ...before] })));
    setSel(new Set());
  };
  const openPicked = picked.filter(isOpen);
  const bulkDone = (t: Item): Partial<Item> => (!isOpen(t) ? {} : t.repeat ? rollOn(t) : { done: true, doneAt: today() });
  const [planDate, setPlanDate] = useState(today());
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState(false);
  const planPicked = async (date: string) => { setPlanning(true); setPlanError(false); try { await toDay(openPicked, date, T); setSel(new Set()); } catch { setPlanError(true); } finally { setPlanning(false); } };
  const [bulkTag, setBulkTag] = useState('');

  // ---- Draft selected tasks into a day ----
  const draftTrigger = useRef<HTMLButtonElement>(null);
  const [draftStage, setDraftStage] = useState<'pick-day' | 'preview' | null>(null);
  const [draftDate, setDraftDate] = useState(today());
  const [draftTarget, setDraftTarget] = useState<{ date: string; day: DayDoc; selectedIds: string[] } | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftLoadError, setDraftLoadError] = useState(false);
  const draftPreviewDate = draftTarget?.date ?? draftDate;
  const { retry: refreshDraftDay } = useDoc<DayDoc>(`day:${draftPreviewDate || today()}`, emptyDay);
  const draftCalendar = useCalendar(draftPreviewDate, draftPreviewDate, draftStage === 'preview');
  const openDraftPreview = async (date: string) => {
    if (draftLoading) return;
    setDraftLoading(true);
    setDraftLoadError(false);
    try {
      const res = await api.get<DayDoc>(`day:${date}`);
      setDraftTarget({ date, day: res.value ?? emptyDay(), selectedIds: openPicked.map((t) => t.id) });
      setDraftStage('preview');
    } catch {
      setDraftLoadError(true);
    } finally {
      setDraftLoading(false);
    }
  };
  const draftDay = draftTarget?.day;
  const draftCol = draftDay ? activeColumn(draftDay) : null;
  const draftAt = draftCol ? draftRevisionPoint(draftPreviewDate, today(), nowMinutes(), draftCol, settings) : 0;
  const draftDayEnd = settings.wholeDay ? 1440 : settings.endHour * 60;
  const draftData = useMemo(() => {
    if (!draftTarget || !draftCol) return { eligible: [], allTasks: [] as Item[] };
    const { date, day, selectedIds } = draftTarget;
    const { eligible, allTasks } = collectEligibleDraftTasks(date, day.tasks, items, draftCol.blocks, selectedIds);
    const eligibleIds = new Set(eligible.map((r) => r.task.id));
    const selectedSet = new Set(selectedIds);
    const extraSelected = items
      .filter((t) => selectedSet.has(t.id) && isOpen(t) && !eligibleIds.has(t.id))
      .map((task) => ({ task, list: 'inbox' as const }));
    return { eligible: [...extraSelected, ...eligible], allTasks };
  }, [draftTarget, draftCol, items]);
  const applyDraftIntoDay = async (review: DraftReview) => {
    const result = await updateDraftDay(review.input.date, refreshDraftDay, (d) => applyReviewedDraft(d, review, items));
    if (result.status !== 'saved') {
      if (result.status === 'changed') setDraftTarget((target) => target && { ...target, day: result.day });
      return result.status;
    }
    setDraftStage(null);
    setSel(null);
    return result.status;
  };

  const row = (t: Item) => {
    const list = lists.find((l) => l.id === listOf(t));
    const steps = t.steps?.length ? `${t.steps.filter((s) => s.done).length}/${t.steps.length}` : '';
    const active = isOpen(t);
    const late = t.due && active && daysTo(t.due) < 0;
    return (
      <li key={t.id} data-id={t.id} className={`tk-row${t.id === openId ? ' on' : ''}${sel?.has(t.id) ? ' picked' : ''}${t.waiting ? ' waiting' : ''}${t.done ? ' done' : ''}${t.cancelled ? ' cancelled' : ''}${t.priority ? ` p${t.priority}` : ''}${drag?.t.id === t.id ? ' lifted' : ''}${drag?.over?.kind === 'row' && drag.over.id === t.id ? (drag.over.after ? ' drop-after' : ' drop-before') : ''}`}>
        {!active ? <span className="tk-grip" aria-hidden="true" />
          : <button type="button" className="tk-grip" aria-label={T.tkKeyboardMove(t.text)} title={T.tkDrag(t.text)}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(e) => grab(t, e)}
              onClick={(e) => { if (e.detail === 0) setOpenId(t.id); }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                const after = e.key === 'ArrowDown';
                const target = shown[shown.findIndex(item => item.id === t.id) + (after ? 1 : -1)];
                if (target) reorder(t.id, target.id, after);
              }}><IconGrip /></button>}
        <input type="checkbox" className="check" checked={!!t.done} disabled={t.cancelled} aria-label={T.doneLabel(t.text)} onChange={() => tick(t)} />
        <button type="button" className="tk-open" aria-expanded={sel ? undefined : t.id === openId} aria-pressed={sel ? sel.has(t.id) : undefined}
          onClick={(e) => {
            if (sel || e.ctrlKey || e.metaKey) { if (!sel) setOpenId(null); pick(t.id); return; }
            setOpenId(t.id === openId ? null : t.id);
          }}>
          <span className="tk-title">{t.text}</span>
          <span className="tk-line num">
            {t.cancelled && <span>{T.tkCancelled}</span>}
            {t.pinned && <span className="tk-pinned" role="img" aria-label={T.tkPinned}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6l-1 5 3 3v1h-4v5l-1 1-1-1v-5H5v-1l3-3z" /></svg></span>}
            {!isList && list && <span className="tk-in"><i className={`tk-dot c-${list.color ?? 'none'}`} />{list.name}</span>}
            {t.start && active && t.start > today() && <span>{T.tkStarts(shortDate(t.start))}</span>}
            {t.due && <span className={late ? 'late' : !t.cancelled && t.due === today() ? 'today' : ''}>{dueWords(T, t.due)}{t.dueTime ? ` ${clockText(t.dueTime)}` : ''}</span>}
            {t.remind != null && t.dueTime && active && <span className="tk-has" aria-label={T.tkRemindSet}><IconBell /></span>}
            {t.repeat && <span className="tk-rep"><IconRepeat />{recurWords(T, t.repeat)}</span>}
            {steps && <span>{T.tkStepsN(steps)}</span>}
            {(t.percent ?? 0) > 0 && active && <span className="tk-pc"><i><b style={{ width: `${t.percent}%` }} /></i>{t.percent}%</span>}
            {(t.spent || t.estimate) && <span className={t.spent && t.estimate && t.spent > t.estimate ? 'over' : ''}>{t.spent ? T.tkSpent(duration(t.spent), t.estimate ? duration(t.estimate) : '') : duration(t.estimate!)}</span>}
            {t.waiting && <span>{T.tkWaiting}{t.waitingNote ? ` · ${t.waitingNote}` : ''}{t.review ? ` · ${T.tkReview}: ${shortDate(t.review)}` : ''}</span>}
            {(() => { const bs = isOpen(t) ? blockedBy(t, items) : []; return bs.length > 0 ? <span className="tk-blocked-by">{T.tkWaitsForRow(bs.map((b) => b.text).join(', '))}</span> : null; })()}
            {t.notes && <span className="tk-has" aria-label={T.tkNotes}><IconNotes /></span>}
            {t.location && <span className="tk-has" aria-label={T.tkLocation} title={t.location}><IconMapPin /></span>}
            {safeUrl(t.url) && <span className="tk-has" aria-label={T.tkUrl} title={safeUrl(t.url)}><IconLink /></span>}
            {t.tags?.map((g) => <span key={g} className="lbl lb-grey">{g}</span>)}
          </span>
        </button>
        <button type="button" className={`btn ghost icon kb-star tk-star${t.priority ? ' on' : ''}`} aria-pressed={!!t.priority} aria-label={T.tkStar(t.text)}
          onClick={() => set(t.id, { priority: t.priority ? undefined : 1 })}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z" /></svg>
        </button>
      </li>
    );
  };

  const go = (v: string) => navigate(`/tasks/${encodeURIComponent(v)}`);
  // the collections a task can be dropped on (into "all" or "next 7 days" means nothing)
  const DROPS = ['today', 'important', 'current', 'completed'];

  return (
    <>
      <div className="title-row">
        <div>
          <h1>{T.tkTitle}</h1>
          {view !== 'trash' && <p className="sub num">{doc ? T.tkSummary(items.filter(isOpen).length, count('today')) : ' '}</p>}
        </div>
        <div className="title-actions"><SaveStamp status={status} /></div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />
      <div className={`tk${open ? ' with-detail' : ''}`} data-anim>
        <nav ref={sidebar} className="tk-side" aria-label={T.tkTitle}>
          <ul className="tk-views">
            {COLLECTIONS.map((v) => (
              <li key={v}><button type="button" className={target(v)} data-drop={DROPS.includes(v) ? v : undefined} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>
                <span>{T.tkViews[v]}</span><span className="num">{count(v) || ''}</span>
              </button></li>
            ))}
          </ul>
          <ul className="tk-views"><li><button type="button" aria-current={view === 'trash' ? 'page' : undefined} onClick={() => go('trash')}>{T.tkTrash}</button></li></ul><h3 className="tk-side-h">{T.tkFilters}</h3>
          <ul className="tk-views">{doc?.filters?.map((f) => <li key={f.id}><button type="button" aria-current={view === f.id ? 'page' : undefined} onClick={() => go(f.id)}>{f.name}</button></li>)}</ul>

          <div className="tk-filter-empty">{!doc?.filters?.length && <RoundAction title={T.tkFilterNew} hint={T.tkFilterEmptyHint} onClick={() => { setToolsOpen(false); setEditingFilter({ id: uid(), name: '' }); }} />}</div>
          <ListsPart lists={lists} view={view} count={count} go={go} doc={doc} update={update} target={target} />
          {/* tags: every tag in use, a view of its own */}
          {allTags.length > 0 && (
            <>
              <h3 className="tk-side-h">{T.tkTags}</h3>
              <ul className="tk-views tk-tag-views">
                {allTags.map((g) => (
                  <li key={g}><button type="button" className={target(TAG + g)} data-drop={TAG + g} aria-current={view === TAG + g ? 'page' : undefined} onClick={() => go(TAG + g)}>
                    <span><IconTag />{g}</span><span className="num">{count(TAG + g) || ''}</span>
                  </button></li>
                ))}
              </ul>
            </>
          )}
        </nav>
        {/* phones: the lists as one select over the tasks */}
        <label className="tk-pick">
          <span className="sr-only">{T.tkTitle}</span>
          <select className="input" value={view} onChange={(e) => go(e.target.value)}>
            <option value="trash">{T.tkTrash}</option><optgroup label={T.tkTitle}>{COLLECTIONS.map((v) => <option key={v} value={v}>{T.tkViews[v]} ({count(v)})</option>)}</optgroup>
            <optgroup label={T.tkFilters}>{doc?.filters?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup><optgroup label={T.tkLists}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({count(l.id)})</option>)}</optgroup>
            {allTags.length > 0 && <optgroup label={T.tkTags}>{allTags.map((g) => <option key={g} value={TAG + g}>#{g} ({count(TAG + g)})</option>)}</optgroup>}
          </select>
        </label>

        <section className="panel tk-main" aria-labelledby="tk-h">
          {view !== 'trash' && view !== 'completed' && (
            <form className="tk-add" onSubmit={(e) => { e.preventDefault(); const t = draft.trim(); if (t) { add(t); setDraft(''); setSmartAdd(true); } }}>
              <label htmlFor="tk-new" className="sr-only">{isList ? T.tkAddPh(viewName) : T.tkAddPhAny}</label>
              <input id="tk-new" ref={addInput} className="input" autoComplete="off" aria-describedby="tk-add-help" placeholder={isList ? T.tkAddPh(viewName) : T.tkAddPhAny} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(''); setSmartAdd(true); e.currentTarget.blur(); } }} />
              <button type="submit" className="btn primary" disabled={!draft.trim()}>{T.tkAdd}</button>
            </form>
          )}
          {view !== 'trash' && view !== 'completed' && <div id="tk-add-help" className="muted tk-quick-help">
            {draft.trim() ? <>
              {smartAdd && unknownTaskLists(draft, lists).map(name => <small key={name}>{T.missingTaskList(name)} · <button type="button" className="card-link" onClick={() => { add(draft.trim(), name); setDraft(''); setSmartAdd(true); }}>{T.createTaskList}</button></small>)}<span role="status">{T.tkDetected}: {parsedDraft.text} · {[parsedDraft.due, parsedDraft.dueTime, parsedDraft.list && lists.find((l) => l.id === parsedDraft.list)?.name, parsedDraft.priority && `${T.tkPriority} ${parsedDraft.priority}`, parsedDraft.tags?.map((g) => `@${g}`).join(' '), parsedDraft.repeat && recurWords(T, parsedDraft.repeat)].filter(Boolean).join(' · ')}</span>{' '}
              <button type="button" className="card-link quiet" onClick={() => setSmartAdd(false)}>{T.tkLiteral}</button>
            </> : <span className="tk-examples">{T.tkQuickExamples.map(example => <button type="button" className="btn ghost" key={example} onClick={() => { setDraft(example); addInput.current?.focus(); }}>{example}</button>)}</span>}
          </div>}
          <header className="tk-head">
            <h2 id="tk-h">{viewName}</h2>
            {view !== 'trash' && <>
            <label className="tk-search">
              <IconSearch />
              <span className="sr-only">{T.tkSearch}</span>
              <input ref={searchInput} type="search" className="input" placeholder={T.tkSearch} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { if (q) setQ(''); else e.currentTarget.blur(); } }} />
            </label>
            {view === DEFAULT_LIST && waitingInInbox.length > 0 && <button type="button" className="btn" onClick={() => { setOpenId(null); setSel(null); setTriage(waitingInInbox.map((t) => t.id)); }}>{T.triage.start(waitingInInbox.length)}</button>}
            <button type="button" className={`btn${sel ? ' primary' : ' ghost'}`} aria-pressed={!!sel} onClick={() => { setSel(sel ? null : new Set()); setOpenId(null); }}>{sel ? T.tkSelectDone : T.tkSelect}</button>
            <button type="button" className="btn ghost" disabled={!doc} onClick={() => setTemplateDialog('browse')}>{T.tkTemplates.title}</button>
            <details className="tk-tools" open={toolsOpen}>
              <summary className="btn ghost" aria-haspopup="dialog" onClick={e => { e.preventDefault(); setToolsOpen(!toolsOpen); }}>{T.tkTools}<IconCaret /></summary>
              <Pop open={toolsOpen} onClose={() => setToolsOpen(false)} title={T.tkTools} className="settings tk-tools-body" align="right">
                <div className="settings-list">
<SettingRow id="s-task-reminder" title={T.defaultTaskReminder} about={T.defaultTaskReminderAbout}><select className="input" aria-labelledby="s-task-reminder" value={settings.defaultTaskReminder ?? ''} onChange={e => updateSettings(s => ({ ...s, defaultTaskReminder: e.target.value === '' ? null : Number(e.target.value) }))}><option value="">{T.tkRemindNone}</option>{[0,5,10,15,30].map(m => <option key={m} value={m}>{m === 0 ? T.tkRemindAt : T.tkRemindBefore(duration(m))}</option>)}</select></SettingRow>
<SwitchRow id="s-smart-syntax" title={T.smartTaskSyntax} about={T.smartTaskSyntaxAbout} checked={settings.smartTaskSyntax !== false} onChange={v => updateSettings(s => ({...s, smartTaskSyntax:v}))}/>
<SettingRow id="s-capture-list" title={T.researchSettings.capture} about={T.researchSettings.captureAbout}><select className="input" value={lists.some(l => l.id === settings.defaultCaptureList) ? settings.defaultCaptureList : DEFAULT_LIST} onChange={e => updateSettings(s => ({...s, defaultCaptureList:e.target.value}))}>{lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></SettingRow>
<SettingRow id="s-task-position" title={T.researchSettings.position} about={T.researchSettings.positionAbout} body={<ol className="set-note">{[1, 2, 3].map(n => <li key={n}>{n === ((settings.newTaskPosition ?? 'bottom') === 'top' ? 1 : 3) ? T.settingsUi.taskPreviewNew : T.settingsUi.taskPreviewExisting}</li>)}</ol>}><div className="segmented" role="group" aria-labelledby="s-task-position">{(['top','bottom'] as const).map(p => <button type="button" key={p} aria-pressed={(settings.newTaskPosition ?? 'bottom') === p} onClick={() => updateSettings(s => ({...s,newTaskPosition:p}))}>{T.researchSettings[p]}</button>)}</div></SettingRow></div><button type="button" className="btn ghost" onClick={() => setEditingFilter({ id: uid(), name: '' })}>{T.tkFilterNew}</button><label className="tk-sort">
              <span className="sr-only">{T.tkSortLabel}</span>
              <select className="input" value={sort} onChange={(e) => { setSort(e.target.value as Sort); store.set('sc-tasks-sort', e.target.value); setToolsOpen(false); }}>
                {SORTS.map((s) => <option key={s} value={s}>{T.tkSorts[s]}</option>)}
              </select>
            </label></Pop></details>
            </>}
          </header>
          {filter && <div className="tk-done-bar"><button className="btn ghost" onClick={() => setEditingFilter(filter)}>{T.tkFilterEdit}</button><button className="btn ghost" onClick={() => { update((b) => ({ ...b, filters: b.filters?.filter((f) => f.id !== filter.id) })); go('all'); }}>{T.tkDeleteAll}</button>{[-1, 1].map((delta) => <button key={delta} className="btn ghost" onClick={() => update((b) => { const filters = [...(b.filters ?? [])]; const i = filters.findIndex((f) => f.id === filter.id), j = i + delta; if (j >= 0 && j < filters.length) [filters[i], filters[j]] = [filters[j], filters[i]]; return { ...b, filters }; })}>{delta < 0 ? T.tkFilterUp : T.tkFilterDown}</button>)}</div>}
          {editingFilter && <form className="panel tk-filter-form" onSubmit={(e) => { e.preventDefault(); const f = { ...editingFilter, name: editingFilter.name.trim() }; if (!f.name) return; update((b) => ({ ...b, filters: b.filters?.some((x) => x.id === f.id) ? b.filters.map((x) => x.id === f.id ? f : x) : [...(b.filters ?? []), f] })); setEditingFilter(null); go(f.id); }}>
            <label>{T.tkRename}<input className="input" required value={editingFilter.name} onChange={(e) => setEditingFilter({ ...editingFilter, name: e.target.value })} /></label>
            {(['list', 'tag', 'priority', 'date', 'status'] as const).map((key) => <label key={key}>{({ list: T.tkList, tag: T.tkTags, priority: T.tkPriority, date: T.tkDue, status: T.tkFilterStatus })[key]}<select aria-label={({ list: T.tkList, tag: T.tkTags, priority: T.tkPriority, date: T.tkDue, status: T.tkFilterStatus })[key]} className="input" value={editingFilter[key] ?? ''} onChange={(e) => setEditingFilter({ ...editingFilter, [key]: e.target.value })}>
              {key === 'status' ? <><option value="">{T.tkFilterOpen}</option><option value="completed">{T.tkViews.completed}</option></> : <><option value="">{T.tkFilterAny}</option>{(key === 'list' ? lists.map((l) => [l.id, l.name]) : key === 'tag' ? allTags.map((g) => [g, g]) : key === 'priority' ? ['1','5','9'].map((v) => [v,v]) : [['today',T.todayBtn],['week',T.tkFilterWeek],['late',T.tkFilterLate],['none',T.tkNoDue],['range',T.tkFilterRange]]).map(([v,n]) => <option key={v} value={v}>{n}</option>)}</>}
            </select></label>)}
            {editingFilter.date === 'range' && <>{(['from','to'] as const).map((key) => <label key={key}>{T.tkFilterRange}<input type="date" className="input" value={editingFilter[key] ?? ''} onChange={(e) => setEditingFilter({ ...editingFilter, [key]: e.target.value })} /></label>)}</>}
            <button className="btn" type="submit">{T.tkFilterSave}</button><button className="btn ghost" type="button" onClick={() => setEditingFilter(null)}>{T.tkClose}</button>
          </form>}
          <div className="tk-rows" ref={taskRows}>
          {view === 'trash' && doc && (doc.trash?.length ? <>
            <div className="tk-trash-actions">
              <p className="muted">{T.tkTrashHelp}</p>
              <button className="btn" onClick={async () => { if (await confirmAction(T.tkPurge, T.tkPurgeConfirm, T.tkPurge, T.cancel, true)) update((b) => ({ ...b, trash: [] })); }}>{T.tkEmptyTrash}</button>
            </div>
            <ul className="tk-list">{doc.trash.map(({ item: t }) => (
              <li key={t.id} className="tk-row tk-trash-row">
                <span className="tk-title">{t.text}</span>
                <button className="btn ghost" onClick={() => update((b) => restoreTasks(b, [t.id]))}>{T.tkRestore}</button>
                <button className="btn ghost" onClick={async () => { if (await confirmAction(T.tkPurge, T.tkPurgeConfirm, T.tkPurge, T.cancel, true)) update((b) => ({ ...b, trash: b.trash?.filter((x) => x.item.id !== t.id) })); }}>{T.tkPurge}</button>
              </li>
            ))}</ul>
          </> : <p className="empty tk-empty">{T.tkTrashEmpty}</p>)}
          {shown.length > 0 && <ul className="tk-list">{shown.map(row)}</ul>}
          {view !== 'trash' && doc && shown.length === 0 && <p className="empty tk-empty">{q.trim() ? T.tkNoMatch : T.tkEmpty[view as keyof typeof T.tkEmpty] ?? T.tkEmpty.list}</p>}
          {(doneHere.length > 0 || (view === 'completed' && shown.length > 0)) && (
            <div className="tk-done-bar">
              {view !== 'completed' && <button type="button" className="card-link quiet" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{T.tkCompletedN(doneHere.length, showDone)}</button>}
              <button type="button" className="card-link quiet" onClick={reopenDone}>{T.tkReopenDone}</button>
              <button type="button" className="card-link quiet" onClick={clearDone}>{T.tkDeleteDone}</button>
            </div>
          )}
          {showDone && doneHere.length > 0 && <ul className="tk-list">{doneHere.map(row)}</ul>}
          </div>
          {sel && (
            <div className="tk-bulk" role="toolbar" aria-label={T.tkPickedN(picked.length)}>
              <span className="num tk-bulk-n">{T.tkPickedN(picked.length)}</span>
              <button type="button" className="card-link quiet" onClick={() => setSel(picked.length === shown.length ? new Set() : new Set(shown.map((t) => t.id)))}>{picked.length === shown.length && shown.length ? T.tkPickNone : T.tkPickAll}</button>
              <span className="tk-bulk-acts" aria-disabled={!picked.length}>
                <button className="btn" disabled={!openPicked.length || planning} onClick={() => planPicked(today())}>{T.tkPlanToday}</button>
                <button className="btn" disabled={!openPicked.length || planning} onClick={() => planPicked(addDays(today(), 1))}>{T.tkPlanTomorrow}</button>
                <input type="date" className="input" aria-label={T.tkPlanDate} value={planDate} onChange={(e) => setPlanDate(e.target.value)} />
                <button className="btn" disabled={!openPicked.length || planning || !planDate} onClick={() => planPicked(planDate)}>{T.tkPlanDate}</button>
                <button ref={draftTrigger} type="button" className="btn" disabled={!openPicked.length || draftLoading} onClick={() => { setDraftTarget(null); setDraftDate(today()); setDraftLoadError(false); setDraftStage('pick-day'); }}>{T.tkDraftIntoDay}</button>
                {planError && <span role="alert">{T.tkPlanError}</span>}
                <select className="input" value="" disabled={!picked.length} aria-label={T.tkMoveTo} onChange={(e) => { const v = e.target.value; if (v) bulk(() => ({ list: v === DEFAULT_LIST ? undefined : v }), T.tkMovedN(picked.length, lists.find((l) => l.id === v)!.name)); }}>
                  <option value="">{T.tkMoveTo}</option>
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
                <select className="input" value="" disabled={!picked.length} aria-label={T.tkDue} onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const due = v === 'none' ? undefined : v === 'today' ? today() : v === 'tomorrow' ? addDays(today(), 1) : addDays(today(), 7);
                  bulk(() => ({ due, ...(due ? {} : { dueTime: undefined, remind: undefined }) }), T.tkDatedN(picked.length));
                }}>
                  <option value="">{T.tkDue}</option>
                  <option value="today">{T.todayBtn}</option>
                  <option value="tomorrow">{T.tomorrow}</option>
                  <option value="week">{T.tkInAWeek}</option>
                  <option value="none">{T.tkNoDue}</option>
                </select>
                <button type="button" className="btn" disabled={!picked.length} onClick={() => { const on = !picked.every((t) => t.priority === 1); bulk(() => ({ priority: on ? 1 : undefined }), on ? T.tkStarredN(picked.length) : T.tkUnstarredN(picked.length)); }}>{T.tkStarAll}</button>
                <form className="tk-bulk-tag" onSubmit={(e) => { e.preventDefault(); const g = bulkTag.trim(); if (!g || !picked.length) return; bulk((t) => ({ tags: [...new Set([...(t.tags ?? []), g])] }), T.tkTaggedN(picked.length, g)); setBulkTag(''); }}>
                  <input className="input" list="tk-bulk-tags" placeholder={T.tkTagPh} value={bulkTag} disabled={!picked.length} aria-label={T.tkTagPh} onChange={(e) => setBulkTag(e.target.value)} />
                  <datalist id="tk-bulk-tags">{allTags.map((g) => <option key={g} value={g} />)}</datalist>
                </form>
                {view === 'completed'
                  ? <button type="button" className="btn" disabled={!picked.length} onClick={() => bulk(() => ({ done: false, doneAt: undefined }), T.tkReopenedN(picked.length))}>{T.tkReopen}</button>
                  : <button type="button" className="btn" disabled={!openPicked.length} onClick={() => bulk(bulkDone, T.tkDoneN(openPicked.length))}>{T.tkMarkDone}</button>}
                <button type="button" className="btn ghost danger" disabled={!picked.length} onClick={() => bulk(() => null, T.tkDeletedN(picked.length))}>{T.tkDeleteAll}</button>
                <button type="button" className="btn" disabled={!picked.length} onClick={() => setTemplateDialog('save')}>{T.tkTemplates.saveAs}</button>
              </span>
            </div>
          )}
        </section>

        {open && <Detail key={open.id} t={open} lists={lists} tags={allTags} allItems={items} set={(p) => set(open.id, p)} tick={() => tick(open)} remove={() => remove(open)} close={() => setOpenId(null)} />}
      </div>
      {triage && <InboxTriage ids={triage} items={items} lists={lists.filter((l) => l.id !== DEFAULT_LIST)} update={update}
        onPlan={(t, date, onUndone) => planOn(t, date, T.triage.plannedOn(t.text, shortDate(date)), T, onUndone)} onRemove={remove} onClose={() => setTriage(null)} />}
      {templateDialog && <TaskTemplatesDialog mode={templateDialog} templates={doc?.templates ?? []}
        lists={lists} destination={isList ? view : DEFAULT_LIST} onSave={saveTemplate} onApply={applyTemplate}
        onDelete={deleteTemplate} onClose={() => setTemplateDialog(null)} />}
      {draftStage === 'pick-day' && (
        <OverlayDialog
          open
          title={T.tkDraftDayTitle}
          onClose={() => { if (!draftLoading) setDraftStage(null); }}
          className="sheet"
          footer={
            <>
              <button type="button" className="btn ghost" disabled={draftLoading} onClick={() => setDraftStage(null)}>{T.cancel}</button>
              <button type="submit" form="tk-draft-day-form" className="btn primary" disabled={!draftDate || draftDate < today() || draftLoading}>{T.tkDraftContinue}</button>
            </>
          }
        >
          <form id="tk-draft-day-form" onSubmit={(e) => { e.preventDefault(); if (draftDate && draftDate >= today()) void openDraftPreview(draftDate); }}>
            <label>
              {T.tkDraftDayLabel}
              <input
                type="date"
                className="input"
                min={today()}
                value={draftDate}
                disabled={draftLoading}
                onChange={(e) => setDraftDate(e.target.value)}
                required
              />
            </label>
            {draftLoadError && <p role="status">{T.draftLoadFailed}</p>}
          </form>
        </OverlayDialog>
      )}
      {draftTarget && draftDay && draftCol && (
        <ScheduleDraftDialog
          open={draftStage === 'preview'}
          date={draftTarget.date}
          from={draftAt}
          dayEnd={draftDayEnd}
          blocks={draftCol.blocks}
          eligibleTasks={draftData.eligible}
          allTasks={draftData.allTasks}
          events={(draftCalendar?.days[draftTarget.date] ?? []).filter((event) => !event.allDay)}
          settings={settings}
          atColumnLimit={draftDay.columns.length >= MAX_COLUMNS}
          calendarStatus={!settings.calendars?.length ? 'ready' : draftCalendar == null ? 'loading' : draftCalendar.failed || draftCalendar.errors.length > 0 ? 'failed' : 'ready'}
          onRetryCalendar={refreshCalendars}
          triggerRef={draftTrigger}
          initialSelectedIds={draftTarget.selectedIds}
          onApply={applyDraftIntoDay}
          onClose={() => setDraftStage(null)}
        />
      )}
      {drag && <div className="drag-chip" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 10}px)` }} aria-hidden="true">{drag.t.text}</div>}
    </>
  );
}

function TemplatePreview({ items }: { items: TaskTemplateItem[] }) {
  return <ul>{items.map((item, i) => (
    <li key={i}>
      {item.text}
      {item.estimate ? <span className="muted"> · {duration(item.estimate)}</span> : null}
      {item.tags?.map((tag) => <span className="muted" key={tag}> #{tag}</span>)}
      {item.steps?.length ? <TemplatePreview items={item.steps} /> : null}
    </li>
  ))}</ul>;
}

function TaskTemplatesDialog({ mode, templates, lists, destination, onSave, onApply, onDelete, onClose }: {
  mode: 'save' | 'browse'; templates: TaskTemplate[]; lists: TaskList[]; destination: string;
  onSave: (name: string) => void; onApply: (template: TaskTemplate, destination: string) => void;
  onDelete: (template: TaskTemplate) => void; onClose: () => void;
}) {
  const T = useT();
  const W = T.tkTemplates;
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState('');
  const [target, setTarget] = useState(destination);
  const template = templates.find((entry) => entry.id === chosen) ?? templates[0];
  const list = lists.find((entry) => entry.id === target) ?? lists[0];
  const saving = mode === 'save';
  const form = saving
    ? { onSubmit: (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); } }
    : template
      ? { onSubmit: (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); onApply(template, list.id); } }
      : undefined;
  const footer = saving ? <>
    <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
    <button type="submit" className="btn primary" disabled={!name.trim()}>{W.saveAs}</button>
  </> : template ? <>
    <button type="button" className="btn ghost danger" onClick={() => onDelete(template)}>{W.delete}</button>
    <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
    <button type="submit" className="btn primary">{W.addTo(list.name)}</button>
  </> : <button type="button" className="btn ghost" onClick={onClose}>{T.close}</button>;
  return <OverlayDialog className="tk-template-dialog" labelledBy="tk-template-title"
    title={saving ? W.saveAs : W.title} onClose={onClose} form={form} footer={footer}>
    {saving ? (
      <label className="field"><span>{W.name}</span>
        <input className="input" data-overlay-focus="" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
    ) : template ? <>
      <label className="field"><span>{W.choose}</span>
        <select className="input" data-overlay-focus="" value={template.id} onChange={(e) => setChosen(e.target.value)}>
          {templates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <div className="tk-template-preview"><TemplatePreview items={template.items} /></div>
      <label className="field"><span>{W.target}</span>
        <select className="input" value={list.id} onChange={(e) => setTarget(e.target.value)}>
          {lists.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
    </> : <p className="muted">{W.empty}</p>}
  </OverlayDialog>;
}

/** The lists of one's own in the side column: pick, rename, colour, delete (with its tasks, undoable), add. */
function ListsPart({ lists, view, count, go, doc, update, target }: {
  lists: TaskList[]; view: string; count: (v: string) => number; go: (v: string) => void; doc: InboxDoc | null; update: (f: (d: InboxDoc) => InboxDoc) => void;
  target: (v: string) => string;
}) {
  const T = useT();
  const [menu, setMenu] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const setList = (id: string, p: Partial<TaskList>) => update((d) => ({ ...d, lists: (d.lists ?? []).map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  const drop = (l: TaskList) => {
    const before = doc!;
    update((d) => ({ ...trashTasks(d, d.items.filter((t) => listOf(t) === l.id).map((t) => t.id)), lists: (d.lists ?? []).filter((x) => x.id !== l.id) }));
    setMenu(null);
    if (view === l.id) go('all');
    offerUndo(T.tkListDeleted(l.name), () => update((d) => ({ ...d, ...restoreTasks(d, before.items.filter((t) => listOf(t) === l.id).map((t) => t.id)), lists: before.lists, items: [...d.items, ...before.items.filter((t) => listOf(t) === l.id)] })));
  };
  return (
    <>
      <h3 className="tk-side-h">{T.tkLists}</h3>
      <ul className="tk-views tk-lists">
        {lists.map((l) => (
          <li key={l.id} className="kb-pop-wrap">
            <button type="button" className={target(l.id)} data-drop={l.id} aria-current={view === l.id ? 'page' : undefined} onClick={() => go(l.id)}>
              <span><i className={`tk-dot c-${l.color ?? 'none'}`} />{l.name}</span><span className="num">{count(l.id) || ''}</span>
            </button>
            {l.id !== DEFAULT_LIST && (
              <button type="button" className="btn ghost icon tk-list-menu" aria-label={T.tkListMenu(l.name)} aria-expanded={menu === l.id} onClick={() => setMenu(menu === l.id ? null : l.id)}><IconMore /></button>
            )}
            <Pop open={menu === l.id} onClose={() => setMenu(null)} title={l.name} align="right">
              <label className="field"><span>{T.tkRename}</span>
                <input className="input" value={l.name} maxLength={60} onChange={(e) => setList(l.id, { name: e.target.value })} />
              </label>
              <span className="label">{T.tkColour}</span>
              <div className="tk-tints">
                {[undefined, ...TINTS].map((c) => (
                  <button key={c ?? 'none'} type="button" className={`tk-tint c-${c ?? 'none'}`} aria-pressed={l.color === c} aria-label={c ? T.kbColors[c] : T.tkNoColour} onClick={() => setList(l.id, { color: c })} />
                ))}
              </div>
              <button type="button" className="btn ghost danger" onClick={() => drop(l)}>{T.tkDeleteList}</button>
            </Pop>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="tk-new-list" onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          const id = `l${uid().slice(0, 8)}`;
          update((d) => ({ ...d, lists: [...(d.lists ?? []), { id, name: n }] }));
          setName(''); setAdding(false); go(id);
        }}>
          <label htmlFor="tk-list-name" className="sr-only">{T.tkListPh}</label>
          <input id="tk-list-name" className="input" autoFocus maxLength={60} placeholder={T.tkListPh} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false); }} />
          <button type="submit" className="btn" disabled={!name.trim()}>{T.tkAdd}</button>
        </form>
      ) : <button type="button" className="card-link quiet tk-add-list" onClick={() => setAdding(true)}>+ {T.tkNewList}</button>}
    </>
  );
}

/** A task's details beside the list (over it on narrow screens): everything it can hold, changed as typed. */
function Detail({ t, lists, tags, allItems, set, tick, remove, close }: {
  t: Item; lists: TaskList[]; tags: string[]; allItems?: Item[]; set: (p: Partial<Item>) => void; tick: () => void; remove: () => void; close: () => void;
}) {
  const T = useT();
  const { settings } = useSettings();
  const estimateId = useId();
  const date = today();
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const { docs } = useRange<DayDoc>(`day:${calibrationStart(date)}`, `day:${date}`);
  const sample = inbox && docs && estimateCalibration(calibrateEstimates(inbox.items, docs, date), t.tags?.[0], lists.length ? listOf(t) : t.list);
  let estimateHint: string | undefined;
  if (inbox && sample) {
    const ratio = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(sample.ratio);
    const count = new Intl.NumberFormat(T.locale).format(sample.count);
    if (sample.source === 'tag') estimateHint = T.tkEstimateTag(sample.key, ratio, count);
    else {
      const list = (lists.length ? lists : listsOf(inbox, T)).find((l) => l.id === sample.key);
      if (list) estimateHint = T.tkEstimateList(list.name, ratio, count);
    }
  }
  const [tag, setTag] = useState('');
  const [depQ, setDepQ] = useState('');
  const [depOpen, setDepOpen] = useState(false);
  const depPool = allItems ?? inbox?.items ?? [];
  const selectedDeps = (t.after ?? []).map((id) => depPool.find((x) => x.id === id)).filter((x): x is Item => !!x);
  const depQuery = depQ.trim().toLocaleLowerCase();
  const depCandidates = depPool.filter((cand) =>
    isOpen(cand) && cand.id !== t.id && !(t.after ?? []).includes(cand.id) && !wouldCycle(t.id, cand.id, depPool)
    && (!depQuery || cand.text.toLocaleLowerCase().includes(depQuery))
  );
  const addDep = (id: string) => {
    if (wouldCycle(t.id, id, depPool) || t.after?.includes(id)) return;
    set({ after: [...(t.after ?? []), id] });
    setDepQ('');
    setDepOpen(false);
  };
  const removeDep = (id: string) => {
    const next = (t.after ?? []).filter((x) => x !== id);
    set({ after: next.length ? next : undefined });
  };
  const preset = presetOf(t.repeat);
  const [custom, setCustom] = useState(preset === 'custom');
  const ref = useRef<HTMLElement>(null);
  const [modal, setModal] = useState(() => matchMedia('(max-width: 1180px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 1180px)');
    const change = () => setModal(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useLayoutEffect(() => {
    const detail = ref.current;
    if (!detail || modal) return;
    const trigger = document.activeElement;
    const measure = () => detail.style.setProperty('--task-detail-height',
      `${Math.max(0, innerHeight - detail.getBoundingClientRect().top - 32)}px`);
    measure();
    focusOverlay(detail);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [modal]);
  // a rule needs a date to count from (today, when the task has none), on one of its weekdays when it names them
  const setRepeat = (r: Recur | undefined) => {
    const from = t.due ?? (t.start ? undefined : today());
    set({ repeat: r, ...(r && from ? { due: onRuleDay(r, from) } : {}) });
  };
  const addTag = () => {
    const g = tag.trim().replace(/,$/, '');
    if (g && !t.tags?.includes(g)) set({ tags: [...(t.tags ?? []), g] });
    setTag('');
  };
  const r = t.repeat;
  const body = <>
      <div className="tk-d-head">
        <input type="checkbox" className="check" checked={!!t.done} disabled={t.cancelled} aria-label={T.doneLabel(t.text)} onChange={tick} />
        <textarea className="tk-d-title" rows={1} value={t.text} aria-label={T.tkTaskLabel} maxLength={300}
          onChange={(e) => set({ text: e.target.value.replace(/\n/g, ' ') })} />

      </div>

      <PlannedBlocks task={t} />
      <div className="tk-fields">
        <label className="field"><span>{T.tkList}</span>
          <select className="input" value={listOf(t)} onChange={(e) => set({ list: e.target.value === DEFAULT_LIST ? undefined : e.target.value })}>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <div className="tk-two">
          <label className="field"><span>{T.tkStart}</span>
            <input type="date" className="input num" value={t.start ?? ''} max={t.due} onChange={(e) => set({ start: e.target.value || undefined })} />
          </label>
          <label className="field"><span>{T.tkDue}</span>
            <input type="date" className="input num" value={t.due ?? ''} min={t.start} onChange={(e) => set({ due: e.target.value || undefined, ...(t.repeat?.monthDay ? { repeat: { ...t.repeat, monthDay: undefined } } : {}) })} />
          </label>
        </div>
        <label className="field"><span>{T.tkNotes}</span>
          <ProseArea className="input tk-notes" rows={4} placeholder={T.tkNotesPh} value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
        </label>
        <details className="tk-advanced"><summary>{T.uiux.advanced}</summary>
        {/* the hour it is due and a reminder before it */}
        {t.due && (
          <div className="tk-two">
            <label className="field"><span>{T.tkDueTime}</span>
              <TimeSelect aria-label={T.tkDueTime} minuteStep={1} allowEmpty value={t.dueTime ?? ''} onChange={(value) => {
                const remind = value ? t.remind ?? (t.dueTime ? undefined : settings.defaultTaskReminder ?? undefined) : undefined;
                set({ dueTime: value || undefined, remind });
              }} />
            </label>
            <label className="field"><span>{T.tkRemind}</span>
              <select className="input" aria-label={T.tkRemind} value={t.remind ?? ''} disabled={!t.dueTime} onChange={(e) => set({ remind: e.target.value === '' ? undefined : Number(e.target.value) })}>
                <option value="">{T.tkRemindNone}</option>
                {REMINDS.map((m) => <option key={m} value={m}>{m === 0 ? T.tkRemindAt : T.tkRemindBefore(m >= 1440 ? T.tkDaysN(m / 1440) : duration(m))}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="field">
          <span id="tk-prio">{T.tkPriority}</span>
          <Segmented role="group" aria-labelledby="tk-prio">
            {([undefined, 9, 5, 1] as const).map((p) => (
              <button key={p ?? 0} type="button" aria-pressed={t.priority === p} onClick={() => set({ priority: p })}>{T.tkPrios[p ?? 0]}</button>
            ))}
          </Segmented>
        </div>
        <label className="tk-check-row"><input type="checkbox" className="check" checked={!!t.pinned} onChange={(e) => set({ pinned: e.target.checked || undefined })} />{T.tkPin}</label>
        {lists.length > 0 && <label className="tk-check-row">
          <input type="checkbox" className="check" checked={!!t.cancelled}
            onChange={(e) => set({ cancelled: e.target.checked || undefined, done: false, doneAt: undefined })} />
          {T.tkCancelled}
        </label>}
        <label className="field"><span>{T.tkProgress} <b className="num">{t.percent ?? 0}%</b></span>
          <input type="range" className="tk-range" min={0} max={100} step={5} value={t.percent ?? 0}
            style={{ '--v': `${t.percent ?? 0}%` } as React.CSSProperties} onChange={(e) => set({ percent: Number(e.target.value) || undefined })} />
        </label>

        {/* coming back: the usual rules in one list, or any "every N days / weeks / months / years" */}
        <div className="field tk-repeat">
          <label htmlFor="tk-rep">{T.tkRepeat}</label>
          <select id="tk-rep" className="input" value={custom ? 'custom' : preset} onChange={(e) => {
            const v = e.target.value;
            if (v === 'custom') { setCustom(true); if (!r) setRepeat({ every: 1, unit: 'week' }); return; }
            setCustom(false);
            setRepeat(v === 'none' ? undefined : { ...PRESETS.find((p) => p.id === v)!.rule, after: r?.after, count: r?.count, until: r?.until });
          }}>
            <option value="none">{T.tkRepeats.none}</option>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{T.tkRepeats[p.id as keyof typeof T.tkRepeats]}</option>)}
            <option value="custom">{T.tkRepeats.custom}</option>
          </select>
          {r && (custom || r.unit === 'week') && (
            <div className="tk-rule">
              {custom && (
                <span className="tk-every">
                  {T.tkEveryLead && <span>{T.tkEveryLead}</span>}
                  <input type="number" className="input num" min={1} max={365} value={r.every} aria-label={T.tkEveryWord}
                    onChange={(e) => setRepeat({ ...r, every: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} />
                  <select className="input" value={r.unit} aria-label={T.tkUnitLabel} onChange={(e) => setRepeat({ ...r, unit: e.target.value as Recur['unit'], days: e.target.value === 'week' ? r.days : undefined })}>
                    {(['day', 'week', 'month', 'year'] as const).map((u) => <option key={u} value={u}>{T.tkEveryUnits[u](r.every)}</option>)}
                  </select>
                </span>
              )}
              {r.unit === 'week' && (
                <DayChips days={r.days ?? []} label={T.tkOnDays} onChange={(days) => setRepeat({ ...r, days: days.length ? days : undefined })} />
              )}
            </div>
          )}
          {r && (
            <>
              {/* when it ends: never, after a number of times, or after a day */}
              <div className="tk-ends">
                <label htmlFor="tk-end">{T.tkEnds}</label>
                <select id="tk-end" className="input" value={r.count ? 'count' : r.until ? 'until' : 'never'} onChange={(e) => {
                  const v = e.target.value;
                  setRepeat({ ...r, count: v === 'count' ? Math.max(2, (t.doneCount ?? 0) + 5) : undefined, until: v === 'until' ? addDays(t.due ?? today(), 90) : undefined });
                }}>
                  <option value="never">{T.tkEndNever}</option>
                  <option value="count">{T.tkEndCount}</option>
                  <option value="until">{T.tkEndUntil}</option>
                </select>
                {r.count != null && (
                  <input type="number" className="input num" min={1} max={999} value={r.count} aria-label={T.tkEndCount}
                    onChange={(e) => setRepeat({ ...r, count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                )}
                {r.until != null && (
                  <input type="date" className="input num" min={t.due ?? today()} value={r.until} aria-label={T.tkEndUntil}
                    onChange={(e) => setRepeat({ ...r, until: e.target.value || undefined })} />
                )}
              </div>
              <label className="tk-check-row"><input type="checkbox" className="check" checked={!!r.after} onChange={(e) => setRepeat({ ...r, after: e.target.checked || undefined })} />{T.tkAfter}</label>
              <p className="tk-note num">{recurWords(T, r)}{t.due ? ` · ${T.tkNextOn(longDate(t.due))}` : ''}{t.doneCount ? ` · ${T.tkDoneTimes(t.doneCount)}` : ''}</p>
            </>
          )}
        </div>

        <div className="field">
          <label className="field" htmlFor={estimateId}><span>{T.tkEstimate}{t.spent ? <b className="num">{T.tkFocusedFor(duration(t.spent))}</b> : null}</span>
            <select id={estimateId} aria-describedby={estimateHint ? `${estimateId}-hint` : undefined} className="input num" value={t.estimate ?? ''} onChange={(e) => set({ estimate: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">{T.estimateNone}</option>
              {ESTIMATES.map((m) => <option key={m} value={m}>{duration(m)}</option>)}
            </select>
          </label>
          {estimateHint && <small id={`${estimateId}-hint`} className="tk-note num">{estimateHint}</small>}
        </div>

        <div className="field">
          <label htmlFor="tk-tag">{T.tkTags}</label>
          <div className="tk-tags">
            {t.tags?.map((g) => (
              <span key={g} className="lbl lb-grey tk-tag">{g}
                <button type="button" aria-label={T.tkRemoveTag(g)} onClick={() => set({ tags: t.tags!.filter((x) => x !== g).length ? t.tags!.filter((x) => x !== g) : undefined })}><IconX /></button>
              </span>
            ))}
            <input id="tk-tag" className="input" list="tk-tag-list" placeholder={T.tkTagPh} value={tag} onChange={(e) => (e.target.value.endsWith(',') ? (setTag(e.target.value), setTimeout(addTag)) : setTag(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onBlur={addTag} />
            <datalist id="tk-tag-list">{tags.filter((g) => !t.tags?.includes(g)).map((g) => <option key={g} value={g} />)}</datalist>
          </div>
        </div>

        <div className="field">
          <span id="tk-privacy">{T.tkPrivacy}</span>
          <Segmented role="group" aria-labelledby="tk-privacy">
            {(['PUBLIC', 'PRIVATE', 'CONFIDENTIAL'] as const).map((c) => (
              <button key={c} type="button" aria-pressed={(t.privacy ?? 'PUBLIC') === c} onClick={() => set({ privacy: c === 'PUBLIC' ? undefined : c })}>{T.tkPrivacies[c]}</button>
            ))}
          </Segmented>
        </div>
        <label className="field"><span>{T.tkLocation}</span>
          <input type="text" className="input" placeholder={T.tkLocationPh} value={t.location ?? ''} onChange={(e) => set({ location: e.target.value || undefined })} />
        </label>
        <div className="field">
          <label htmlFor="tk-url">{T.tkUrl}</label>
          <div className="tk-url-row">
            <input id="tk-url" type="url" className="input" placeholder={T.tkUrlPh} value={t.url ?? ''} onChange={(e) => set({ url: e.target.value || undefined })} />
            {safeUrl(t.url) && (
              <a className="tk-url-open" href={safeUrl(t.url)} target="_blank" rel="noopener noreferrer" aria-label={T.tkUrlOpen} title={safeUrl(t.url)}>
                <IconExternal />
              </a>
            )}
          </div>
        </div>

        {lists.length > 0 && (
          <div className="field">
            <label htmlFor="tk-deps-search">{T.tkWaitsFor}</label>
            <div className="tk-deps">
              {selectedDeps.length > 0 && (
                <div className="tk-deps-chips">
                  {selectedDeps.map((dep) => (
                    <span key={dep.id} className="lbl lb-grey tk-dep-chip">
                      <span>{dep.text}</span>
                      <button type="button" aria-label={T.tkWaitsForRemove(dep.text)} onClick={() => removeDep(dep.id)}>×</button>
                    </span>
                  ))}
                </div>
              )}
              <input
                id="tk-deps-search"
                type="search"
                className="input"
                placeholder={T.tkWaitsForPh}
                value={depQ}
                onFocus={() => setDepOpen(true)}
                onBlur={() => setTimeout(() => setDepOpen(false), 150)}
                onChange={(e) => { setDepQ(e.target.value); setDepOpen(true); }}
              />
              {(depOpen || depQuery.length > 0) && (
                <div className="tk-deps-list" role="listbox" aria-label={T.tkWaitsFor}>
                  {depCandidates.length > 0 ? depCandidates.slice(0, 8).map((cand) => (
                    <button key={cand.id} type="button" role="option" className="tk-deps-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => addDep(cand.id)}>
                      {cand.text}
                    </button>
                  )) : <span className="tk-deps-empty">{T.tkWaitsForEmpty}</span>}
                </div>
              )}
            </div>
          </div>
        )}
        {lists.length > 0 && <label className="field"><span><input type="checkbox" checked={!!t.someday} onChange={e => set({ someday: e.target.checked || undefined })} />{T.tkViews.someday}</span></label>}
        <label className="field"><span><input type="checkbox" checked={!!t.waiting} onChange={e => set({ waiting: e.target.checked })} />{T.tkWaiting}</span></label>
        {t.waiting && <><label className="field"><span>{T.tkWaitingNote}</span><input className="input" value={t.waitingNote ?? ''} onChange={e => set({ waitingNote: e.target.value })} /></label><label className="field"><span>{T.tkReview}</span><input className="input" type="date" value={t.review ?? ''} onChange={e => set({ review: e.target.value || undefined })} /></label></>}
        </details>

        <div className="field">
          <span>{T.tkSubtasks}</span>
          <Checklist label={T.tkSubtasks} items={t.steps ?? []} placeholder={T.tkSubPh} onChange={(steps) => set({ steps: steps.length ? steps : undefined })} />
        </div>

        {isOpen(t) && (<>
          <div className="field">
            <span>{T.tkFocusTitle}</span>
            <div className="tk-plan">
              <button type="button" className="btn" onClick={() => { startFocus({ blockId: null, label: t.text, minutes: settingsFocus(settings).focusMin, task: { id: t.id, text: t.text } }).then(() => navigate('/focus')); }}>{T.tkFocusOn}</button>
            </div>
          </div>
          <div className="field">
            <span>{T.tkPlan}</span>
            <div className="tk-plan">
              <button type="button" className="btn" onClick={() => planOn(t, today(), T.tkPlanned(longDate(today())), T)}>{T.todayBtn}</button>
              <button type="button" className="btn ghost" onClick={() => planOn(t, addDays(today(), 1), T.tkPlanned(longDate(addDays(today(), 1))), T)}>{T.tomorrow}</button>
              <input type="date" required className="input num" min={today()} value="" aria-label={T.toDayLabel(t.text)} onChange={(e) => { if (e.target.value) planOn(t, e.target.value, T.tkPlanned(longDate(e.target.value)), T); }} />
            </div>
            <p className="tk-note">{t.repeat ? T.tkPlanRepeat : T.tkPlanMoves}</p>
          </div>
        </>)}
      </div>

  </>;
  const footer = (
      <div className="tk-d-foot">
        <span className="tk-note num">{t.created ? T.tkCreated(shortDate(t.created.slice(0, 10))) : ''}{t.doneAt ? ` · ${T.tkDoneOn(shortDate(t.doneAt))}` : ''}</span>
        <button type="button" className="btn ghost danger" onClick={remove}>{T.tkDeleteTask}</button>
      </div>
  );
  if (modal) return <OverlayDialog className="tk-detail" title={T.tkTaskLabel} onClose={close} footer={footer}>{body}</OverlayDialog>;
  return <aside className="panel tk-detail overlay-surface" ref={ref} aria-label={t.text}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close(); }
    }}>
    <div className="tk-detail-header overlay-header">
      <h2>{T.tkTaskLabel}</h2>
      <button type="button" className="btn ghost icon overlay-close" aria-label={T.tkClose} onClick={close}><IconX /></button>
    </div>
    <div className="overlay-body">{body}</div>
    {footer}
  </aside>;
}

/**
 * On a day: the tasks of the lists that ask for it (due or started by then, or starred), each with a grip to drag onto
 * the hours (a block of its estimate; the task joins the day's tasks) and a + to add it to the day's tasks.
 */
export function FromLists({ date, onGrab, onSchedule }: {
  date: string;
  onGrab: (task: Item, from: Item, e: React.PointerEvent) => void;
  onSchedule: (task: Item, from: Item) => void;
}) {
  const T = useT();
  const { value: doc } = useDoc<InboxDoc>('inbox', emptyInbox);
  const all = sortTasks((doc?.items ?? []).filter((t) => isActive(t) && ((t.due && t.due <= date) || (t.start && t.start <= date) || t.priority === 1)), 'due');
  if (!all.length) return null;
  const shown = all.slice(0, 6);
  return (
    <div className="from-lists">
      <span className="from-lists-h">{T.tkFromLists}<span className="muted"> · {T.tkDragHint}</span></span>
      <ul>
        {shown.map((t) => (
          <li key={t.id}>
            <button type="button" className="tk-grip" aria-label={T.scheduleTask(t.text)} title={T.tkDragToDay(t.text)}
              onClick={(e) => { if (e.detail === 0) onSchedule(forDay(t), t); }}
              onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); onGrab(forDay(t), t, e); } }}><IconGrip /></button>
            <span className="text">{t.text}</span>
            <span className="task-meta num">
              {t.waiting && <span title={t.waitingNote}>{T.tkWaiting}</span>}
              {t.repeat && <span className="tk-rep"><IconRepeat /></span>}
              {t.priority === 1 && <span className="tk-starred" role="img" aria-label={T.tkViews.important}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z" /></svg></span>}
              {t.due && <span className={`due${t.due < today() ? ' late' : t.due === today() ? ' today' : ''}`}>{dueWords(T, t.due)}</span>}
            </span>
            <button type="button" className="btn ghost icon sm" aria-label={T.tkAddToDay(t.text)} title={T.tkAddToDay(t.text)} onClick={() => toDay([t], date, T)}><IconPlus /></button>
          </li>
        ))}
      </ul>
      {all.length > shown.length && <a className="card-link quiet" href="/tasks/today" onClick={onLinkClick}>{T.tkMoreInLists(all.length - shown.length)}</a>}
    </div>
  );
}

/** On a day: pick open tasks from the lists to add to its tasks (a one-off moves, a repeating one is copied and rolls on). */
export function InboxPicker({ open, onClose, onTake }: { open: boolean; onClose: () => void; onTake: (items: Item[]) => void }) {
  const T = useT();
  const { value: doc, update } = useDoc<InboxDoc>('inbox', emptyInbox);
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => { if (open) setChosen([]); }, [open]);
  const lists = listsOf(doc ?? emptyInbox(), T);
  const items = sortTasks((doc?.items ?? []).filter(isOpen), 'due');
  const take = items.filter((x) => chosen.includes(x.id));
  return (
    <OverlayDialog open={open} className="sheet" labelledBy="ip-title" title={T.fromInbox} onClose={onClose}
      form={{ onSubmit: (e) => {
        e.preventDefault();
        onTake(take.map(forDay));
        update((b) => takeOut(b, take.map((x) => x.id)));
        onClose();
      } }} footer={<>
        <button type="button" className="btn ghost" onClick={onClose}>{T.cancel}</button>
          <div className="right"><button type="submit" className="btn primary" disabled={!take.length}>{T.addToToday(take.length)}</button></div>
      </>}>
        {items.length === 0 ? <p className="muted">{T.tkEmpty.all}</p> : (
          <ul className="inbox-list pick-list">
            {items.map((x) => (
              <li key={x.id}>
                <label>
                  <input type="checkbox" className="check" checked={chosen.includes(x.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, x.id] : c.filter((y) => y !== x.id)))} />
                  <span className="text">{x.text}</span>
                  <span className="task-meta num">
                    {lists.length > 1 && <span className="tk-in"><i className={`tk-dot c-${lists.find((l) => l.id === listOf(x))?.color ?? 'none'}`} />{lists.find((l) => l.id === listOf(x))?.name}</span>}
                    {x.repeat && <span className="tk-rep"><IconRepeat /></span>}
                    {x.due && <span className={`due${daysTo(x.due) < 0 ? ' late' : x.due === today() ? ' today' : ''}`}>{dueWords(T, x.due)}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
    </OverlayDialog>
  );
}

export function Tasks(props: { view?: string }) {
  const day = new URLSearchParams(location.search).get('day');
  return day ? <DayTaskDetail date={day} /> : <InboxTasks {...props} />;
}
function DayTaskDetail({ date }: { date: string }) {
  const { value: day, update } = useDoc<DayDoc>('day:' + date, emptyDay);
  const T = useT();
  const id = new URLSearchParams(location.search).get('task');
  const task = day?.tasks.find(t => t.id === id);
  const set = async (p: Partial<Item>) => {
    if(task && postponed(task,task.due,p.due)){
      const r=await decideMoves([{...task,...p}],T);if(!r)return;
      if(r.back.length||r.deleted.length)await updateKey<InboxDoc>('inbox',emptyInbox,b=>({...b,items:[...b.items,...r.back],trash:[...(b.trash??[]),...r.deleted.map(item=>({item,deletedAt:new Date().toISOString()}))]}));
      update(d=>({...d,tasks:d.tasks.flatMap(t=>t.id===id?r.moving:[t])}));return;
    }
    update(d => ({ ...d, tasks: d.tasks.map(t => t.id === id ? {...t, ...p} : t) }));
  };
  return task ? <Detail t={task} lists={[]} tags={[]} set={set} tick={() => set({ done: !task.done })} remove={() => { update(d => ({...d, tasks: d.tasks.filter(t => t.id !== id)})); offerUndo(T.deleted(task.text), () => update(d => ({...d, tasks: d.tasks.some(t => t.id === task.id) ? d.tasks : [...d.tasks, task]}))); }} close={() => navigate('/day/' + date)} /> : <p>{T.taskBlock.deleted}</p>;
}
