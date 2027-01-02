import { typing } from '../lib/typing';
import { FirstUse } from '../components/FirstUse';
import { TasksSample } from '../components/firstUseSamples';
import {  OverlayDialog } from '../components/OverlayDialog';
import { RoundAction } from '../components/overview/RoundAction';
import { confirmAction } from '../components/ConfirmDialog';
import { decideMoves, postponed } from '../lib/taskDeferral';
import './TasksExtras.css';
import { toDay } from './DayTaskLists';
import { useWholeRows } from './useWholeRows';
import { TasksRows } from './TasksRows';
import { lazy, Suspense, Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DocNotice, SaveStamp, ScreenLoading } from '../components/Common';
import { IconBell, IconBlocked, IconDay, IconFilter, IconGrip, IconHourglass, IconLink, IconMapPin, IconOk, IconProgress, IconSearch, IconSomeday, IconStar, IconStarts, IconTag, IconTasks, IconTrash, IconWeek, IconCaret } from '../components/Icons';
import { Pop } from '../components/Pop';
import { Segmented } from '../components/Segmented';
import {  dueWords } from '../components/TaskMeta';
import { addDays, clockText, duration, nowMinutes, shortDate, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { daySettings, activeColumn, emptyDay, emptyInbox, MAX_COLUMNS, readLegacyChoice, setPageView, uid, type DayDoc, type InboxDoc, type Item, type SavedTaskFilter, type TaskTemplate } from '../lib/model';
import { api } from '../lib/api';
import { collectEligibleDraftTasks, draftRevisionPoint } from '../lib/draftEligibility';
import type { DraftReview } from '../components/ScheduleDraftDialog';
import { refreshCalendars, useCalendar, useHasCalendars } from '../lib/calendar';
import { navigate } from '../lib/router';
import { useSettings } from '../App';
import { useListSuggestions } from '../components/useListSuggestions';
import {
  COLLECTIONS, DEFAULT_LIST, SORTS, TAG, TASK_QUADRANTS, blockedBy, dayHeadings, daysTo, inView, isActive, isOpen, listOf, listsOf, quadrantOf, recurWords, rollOn, sortTasks, taskDraftDetails, tickOf, type Sort, type TaskQuadrant,
} from '../lib/tasks';
import { assignSortOrder } from '../../../server/src/task-order.mjs';
import { backInPlace, insertAt, offerUndo } from '../lib/undo';
import { InboxTriage } from '../components/InboxTriage';
import { updateKey, useDoc } from '../lib/useDoc';
import { SettingRow, SwitchRow } from '../components/SettingRow';
import { captureTask, insertCaptured, parseTaskDraft, unknownTaskLists } from '../lib/taskQuickAdd';
import { cleanTrash, trashTasks, restoreTasks } from '../lib/taskTrash';
import { searchTaskList, taskSearch, type EstimateFilter } from '../lib/taskSearch';
import { TaskTimeFilter } from './tasks/TaskTimeFilter';
import { TaskFilterBar, TaskFilterDialog } from './tasks/TaskFilterDialog';
import { savedTaskSearch } from '../lib/taskFilters';
import { useListMotion } from '../lib/motion';

import { safeUrl, planOn, forTemplate, fromTemplate, noTasks } from './tasks/shared';
import { TaskTemplatesDialog } from './tasks/TaskTemplates';
import { ListsPart } from './tasks/TaskLists';
import { Detail } from './tasks/TaskDetail';
import { loadScreen } from '../lib/pwa';

const VIEW_ICONS: Record<(typeof COLLECTIONS)[number], ReactNode> = {
  all: <IconTasks />, today: <IconDay />, week: <IconWeek />, important: <IconStar />, current: <IconProgress />,
  waiting: <IconHourglass />, blocked: <IconBlocked />, someday: <IconSomeday />, completed: <IconOk />,
};

const loadScheduleDraft = () => loadScreen(() => import('../components/ScheduleDraftDialog'));
const ScheduleDraftDialog = lazy(() => loadScheduleDraft().then((m) => ({ default: m.ScheduleDraftDialog })));
const TASK_LAYOUT_KEY = 'sc-tasks-layout';
const TASK_LAYOUTS = ['list', 'matrix'] as const;
type TaskLayout = (typeof TASK_LAYOUTS)[number];

function MatrixHelp() {
  const T = useT();
  const [open, setOpen] = useState(false);
  return <div>
    <button type="button" className="btn ghost tk-matrix-help" aria-label={T.tkMatrix.help}
      title={T.tkMatrix.help} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>?</button>
    <Pop open={open} onClose={() => setOpen(false)} title={T.tkMatrix.help} floating compact>
      <ul className="tk-matrix-rules">
        <li>{T.tkMatrix.importantRule}</li>
        <li>{T.tkMatrix.urgentRule}</li>
      </ul>
    </Pop>
  </div>;
}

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
  const items = doc?.items ?? noTasks;
  const date = today();
  const byId = useMemo(() => new Map(items.map((t) => [t.id, t])), [items]);
  const lists = listsOf(doc ?? emptyInbox(), T);
  const allTags = useMemo(() => [...new Set(items.flatMap((t) => t.tags ?? []))].sort((a, b) => a.localeCompare(b)), [items]);
  // the address names a collection, a list, or a tag (tag:<name>)
  const wanted = asked ? decodeURIComponent(asked) : settings.views?.tasks?.collection ?? 'all';
  const tagView = wanted.startsWith(TAG) ? wanted.slice(TAG.length) : null;
  const filter = doc?.filters?.find((f) => f.id === wanted);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [reorderMsg, setReorderMsg] = useState('');
  const [editingFilter, setEditingFilter] = useState<SavedTaskFilter | null>(null);
  const [q, setQ] = useState('');
  const [estimate, setEstimate] = useState<EstimateFilter>();
  const search = useMemo(() => taskSearch(q, estimate), [q, estimate]);
  const searching = !!q.trim() || estimate !== undefined;
  const clearSearch = () => { setQ(''); setEstimate(undefined); };
  const matchesSaved = useMemo(() => filter && savedTaskSearch(filter, date), [filter, date]);
  const view = wanted === 'trash' ? 'trash' : filter ? wanted : (COLLECTIONS as readonly string[]).includes(wanted) || lists.some((l) => l.id === wanted) || (tagView && allTags.includes(tagView)) ? wanted : 'all';
  const isList = view !== 'trash' && !filter && !(COLLECTIONS as readonly string[]).includes(view) && !view.startsWith(TAG);
  const viewName = view === 'trash' ? T.tkTrash : filter ? filter.name : isList ? lists.find((l) => l.id === view)!.name : view.startsWith(TAG) ? `#${view.slice(TAG.length)}` : T.tkViews[view as keyof typeof T.tkViews];
  const newFilterDraft = (): SavedTaskFilter => ({
    ...filter, id: uid(), name: '',
    query: [filter?.query, q.trim()].filter(Boolean).join(' '),
    estimate: estimate ?? filter?.estimate,
    ...(isList ? { list: view } : {}),
    ...(view.startsWith(TAG) ? { tag: view.slice(TAG.length) } : {}),
    ...(view === 'today' || view === 'week' ? { date: view } : {}),
    ...(view === 'completed' ? { status: 'completed' } : {}),
  });
  const saveFilter = (draftFilter: SavedTaskFilter) => {
    const name = draftFilter.name.trim();
    if (!name) return;
    const f: SavedTaskFilter = {
      id: draftFilter.id, name,
      ...(draftFilter.query?.trim() ? { query: draftFilter.query.trim() } : {}),
      ...(draftFilter.estimate ? { estimate: draftFilter.estimate } : {}),
      ...(draftFilter.list ? { list: draftFilter.list } : {}),
      ...(draftFilter.tag ? { tag: draftFilter.tag } : {}),
      ...(draftFilter.priority ? { priority: draftFilter.priority } : {}),
      ...(draftFilter.date ? { date: draftFilter.date } : {}),
      ...(draftFilter.date === 'range' && draftFilter.from ? { from: draftFilter.from } : {}),
      ...(draftFilter.date === 'range' && draftFilter.to ? { to: draftFilter.to } : {}),
      ...(draftFilter.status ? { status: draftFilter.status } : {}),
    };
    update((b) => ({ ...b, filters: b.filters?.some((x) => x.id === f.id) ? b.filters.map((x) => x.id === f.id ? f : x) : [...(b.filters ?? []), f] }));
    setEditingFilter(null);
    clearSearch();
    go(f.id);
  };
  const sort = settings.views?.tasks?.sort ?? readLegacyChoice('sc-tasks-sort', SORTS) ?? 'due';
  const setSort = (sort: Sort) => updateSettings(s => setPageView(s, 'tasks', { sort }));
  const [layout, setLayout] = useState(() => readLegacyChoice(TASK_LAYOUT_KEY, TASK_LAYOUTS) ?? 'list');
  const canChooseLayout = view !== 'trash' && view !== 'completed' && filter?.status !== 'completed';
  const matrix = canChooseLayout && layout === 'matrix';
  const [openId, setOpenId] = useState<string | null>(new URLSearchParams(location.search).get('task'));
  const [completionOverride, setCompletionOverride] = useState<{ view: string; show: boolean }>();
  const showDone = completionOverride?.view === view ? completionOverride.show : settings.views?.tasks?.showCompleted ?? false;
  // going through the inbox one task at a time: the tasks waiting when it opened
  const [triage, setTriage] = useState<string[] | null>(null);
  const [draft, setDraft] = useState('');
  const [literalEntry, setLiteralEntry] = useState(false);
  const smartAdd = settings.smartTaskSyntax !== false && !literalEntry;
  const setSmartAdd = (enabled: boolean) => setLiteralEntry(!enabled);
  const parsedDraft = parseTaskDraft(draft, lists, today(), smartAdd);
  const draftDetails = taskDraftDetails(T, parsedDraft, lists);
  const missingLists = smartAdd ? unknownTaskLists(draft, lists) : [];
  const captureList = parsedDraft.list ?? (isList ? view : settings.defaultCaptureList);
  const destination = lists.find(list => list.id === captureList)?.name ?? T.tkInbox;
  const taskRows = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useWholeRows(taskRows, '.tk-row, .tk-day');
  useWholeRows(sidebar, '.tk-views li');
  const addInput = useRef<HTMLInputElement>(null);
  const suggestions = useListSuggestions(addInput, draft, setDraft, lists, smartAdd);
  const searchInput = useRef<HTMLInputElement>(null);
  const clearSearchButton = useRef<HTMLButtonElement>(null);
  const matrixFocus = useRef<{ source: HTMLInputElement; headingId: string; nextId?: string; previousId?: string } | null>(null);
  useEffect(() => { if (new URLSearchParams(location.search).has('add')) addInput.current?.focus(); }, [!!doc]);
  // another view closes the open task; the one named in the address (a search result, a notification) opens with the page
  const seenView = useRef(view);
  useEffect(() => {
    if (seenView.current === view) return;
    seenView.current = view;
    setOpenId(new URLSearchParams(location.search).get('task')); setCompletionOverride(undefined);
  }, [view]);
  useEffect(() => {
    const read = () => { const id = new URLSearchParams(location.search).get('task'); if (id) setOpenId(id); };
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  // single keys on this screen: N writes a task, / searches, X starts or ends picking several (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || typing(el)) return;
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
    if (t && postponed(t, p)) {
      const result = await decideMoves([{...t,...p}], T); if (!result) return;
      update(b => ({...trashTasks(b, result.deleted.map(x=>x.id)),items:b.items.flatMap(x=>x.id===id?[...result.moving,...result.back]:[x])})); return;
    }
    update((b) => ({ ...b, items: b.items.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  };
  // Filtering an ordered view keeps the same stable ties as sorting each set of matches.
  const searchView = useMemo(() => searchTaskList(view === 'trash' ? noTasks : sortTasks(items.filter((t) =>
    (!matrix || isActive(t)) && (matchesSaved ? matchesSaved(t) : inView(t, view, byId, date))), sort)),
  [items, view, matchesSaved, date, byId, sort, matrix]);
  const shown = useMemo(() => searchView(search), [searchView, search]);
  const quadrants = useMemo(() => {
    if (!matrix) return null;
    const groups: Record<TaskQuadrant, Item[]> = { doNow: [], schedule: [], quickWins: [], later: [] };
    for (const task of shown) groups[quadrantOf(task, date)].push(task);
    return groups;
  }, [matrix, shown, date]);
  const matrixNoMatch = matrix && searching && shown.length === 0;
  useLayoutEffect(() => {
    const move = matrixFocus.current;
    matrixFocus.current = null;
    if (!move || move.source.isConnected || document.activeElement !== document.body || !quadrants) return;
    const heading = document.getElementById(move.headingId);
    const section = heading?.closest('.tk-quadrant');
    const checkbox = (id?: string) => id && section?.querySelector<HTMLInputElement>(`.tk-row[data-id="${CSS.escape(id)}"] input.check:not(:disabled)`);
    (checkbox(move.nextId) || checkbox(move.previousId) || heading || clearSearchButton.current)?.focus();
  }, [quadrants]);
  // in a list, its done tasks fold away under the open ones
  const searchDone = useMemo(() => searchTaskList(isList ? sortTasks(items.filter((t) => t.done && listOf(t) === view), sort) : noTasks),
    [items, isList, view, sort]);
  const doneHere = useMemo(() => searchDone(search), [searchDone, search]);
  const itemIds = useMemo(() => items.map(t => t.id), [items]);
  const shownOrder = useMemo(() => JSON.stringify(shown.map(t => t.id)), [shown]);
  const animateRows = useListMotion(taskRows, doc ? itemIds : undefined, shownOrder);
  const { counts, openCount } = useMemo(() => {
    const counts = new Map<string, number>();
    const increment = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
    let openCount = 0;
    for (const t of items) {
      if (isOpen(t)) openCount++;
      for (const collection of COLLECTIONS) {
        if (inView(t, collection, byId, date)) increment(collection);
      }
      if (t.done) continue;
      const list = listOf(t);
      if (!(COLLECTIONS as readonly string[]).includes(list) && !list.startsWith(TAG)) increment(list);
      for (const tag of new Set(t.tags)) increment(TAG + tag);
    }
    return { counts, openCount };
  }, [items, byId, date]);
  const savedFilters = doc?.filters;
  const filterCounts = useMemo(() => savedFilters?.map(f => items.filter(savedTaskSearch(f, date)).length), [savedFilters, items, date]);
  const count = (v: string) => counts.get(v) ?? 0;
  const open = openId === null ? null : byId.get(openId) ?? null;
  const waitingInInbox = useMemo(() => items.filter((t) => isActive(t) && !t.list && !t.due && !t.start && !t.waiting && !t.repeat), [items]);
  useLayoutEffect(() => { if (taskRows.current) taskRows.current.scrollTop = 0; }, [view, search, layout]);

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
      animateTick(t, p);
      set(t.id, p);
      // the last time of a rule that ends: done for good
      offerUndo(p.done ? T.tkSeriesDone(t.text) : T.tkNext(t.text, shortDate(p.due ?? p.start!)),
        () => set(t.id, { repeat: t.repeat, due: t.due, start: t.start, percent: t.percent, steps: t.steps, doneCount: t.doneCount, lastDone: t.lastDone, deferCount: t.deferCount, done: false, doneAt: undefined }));
      return;
    }
    animateTick(t, { done: true });
    set(t.id, { done: true, doneAt: today() });
    offerUndo(T.doneLabel(t.text), () => set(t.id, { done: false, doneAt: undefined }));
  };
  const animateTick = (task: Item, patch: Partial<Item>) => {
    const next = { ...task, ...patch };
    const staysShown = (!matrix || isActive(next)) && (matchesSaved ? matchesSaved(next) : inView(next, view, byId, date)) && search(next);
    if (shown.includes(task) && !staysShown) {
      animateRows(task.id, true);
    }
  };
  const tickRow = (task: Item, source: HTMLInputElement) => {
    if (quadrants && document.activeElement === source) {
      const quadrant = quadrantOf(task, date);
      const tasks = quadrants[quadrant];
      const index = tasks.indexOf(task);
      matrixFocus.current = {
        source, headingId: `tk-matrix-${quadrant}`, nextId: tasks[index + 1]?.id, previousId: tasks[index - 1]?.id,
      };
    }
    tick(task);
  };
  const remove = (t: Item, onUndone?: () => void) => {
    const at = items.findIndex((x) => x.id === t.id);
    animateRows(t.id);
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
    const all = doc!.items, ids = new Set(gone.map((t) => t.id));
    update((b) => trashTasks(b, [...ids]));
    offerUndo(T.tkDoneDeleted(gone.length), () => update((b) => ({ ...b, ...restoreTasks(b, [...ids]), items: backInPlace(b.items, all, ids) })));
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
    const rows = taskRows.current;
    const scrollport = rows && getComputedStyle(rows).overflowY === 'auto' ? rows : document.scrollingElement;
    let x = x0, y = y0, moved = false, over: Over = null, frame = 0;
    const updateTarget = () => {
      over = overAt(x, y, t.id);
      setDrag({ t, x, y, over });
    };
    const scroll = () => {
      frame = 0;
      if (!scrollport || !rows) return;
      const bounds = rows.getBoundingClientRect();
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(innerHeight, bounds.bottom);
      if (x < bounds.left || x > bounds.right || y < top || y > bottom) return;
      const speed = y < top + 36 ? -18 : y > bottom - 36 ? 18 : 0;
      if (!speed) return;
      scrollport.scrollTop += speed;
      frame = requestAnimationFrame(scroll);
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = true;
      x = ev.clientX;
      y = ev.clientY;
      updateTarget();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const onScroll = () => { if (moved) updateTarget(); };
    const end = (drop: boolean) => (ev: PointerEvent) => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setDrag(null);
      if (!drop || !moved) return;
      over = overAt(ev.clientX, ev.clientY, t.id);
      if (!over) return;
      if (over.kind === 'row') reorder(t.id, over.id, over.after);
      else dropOn(t, over.view);
    };
    const up = end(true), cancel = end(false);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  /** One's own order: compute the rank against the full list order so hidden siblings never collide. */
  const reorder = (id: string, target: string, after: boolean) => {
    animateRows();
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
      const at = b.items.map((x, i) => (visibleSet.has(x.id) ? i : -1)).filter((i) => i >= 0);
      const next = [...b.items];
      at.forEach((i, k) => { next[i] = byId.get(ids[k])!; });
      for (let i = 0; i < next.length; i++) {
        if (next[i].id in changes) next[i] = { ...next[i], sortOrder: changes[next[i].id] };
      }
      return { ...b, items: next };
    });
    if (sort !== 'manual') setSort('manual');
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
  const changeLayout = (next: TaskLayout) => {
    if (next === layout) return;
    setLayout(next);
    setSel(null);
    setOpenId(null);
    try { localStorage.setItem(TASK_LAYOUT_KEY, next); } catch { /* private mode */ }
  };
  const pick = (id: string) => setSel((s) => { const n = new Set(s ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const picked = useMemo(() => sel?.size ? items.filter((t) => sel.has(t.id)) : noTasks, [items, sel]);
  const allShownPicked = !!sel && shown.length > 0 && sel.size >= shown.length && shown.every((t) => sel.has(t.id));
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
    clearSearch();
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
    const dated = before.filter(t=>postponed(t, change(t)));
    if(dated.length){const r=await decideMoves(dated.map(t=>({...t,...change(t)})),T);if(!r)return;const changed=[...r.moving,...r.back];update(b=>({...trashTasks(b,r.deleted.map(t=>t.id)),items:b.items.flatMap(t=>dated.some(x=>x.id===t.id)?changed.filter(x=>x.id===t.id):before.some(x=>x.id===t.id)?[{...t,...change(t)}]:[t])}));setSel(new Set());return;}
    const ids = new Set(before.map((t) => t.id)), all = doc!.items;
    update((b) => ({ ...trashTasks(b, before.filter((t) => change(t) === null).map((t) => t.id)), items: b.items.flatMap((x) => { if (!ids.has(x.id)) return [x]; const p = change(x); return p ? [{ ...x, ...p }] : []; }) }));
    offerUndo(message, () => update((b) => ({ ...b, ...restoreTasks(b, [...ids]), items: backInPlace(b.items, all, ids) })));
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
  const hasCalendars = useHasCalendars();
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
  const draftSettings = daySettings(settings, draftDay);
  const draftCol = draftDay ? activeColumn(draftDay) : null;
  const draftAt = draftCol ? draftRevisionPoint(draftPreviewDate, today(), nowMinutes(), draftCol, draftSettings) : 0;
  const draftDayEnd = draftSettings.wholeDay ? 1440 : draftSettings.endHour * 60;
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
    const { applyReviewedDraft, updateDraftDay } = await loadScheduleDraft();
    const result = await updateDraftDay(review.input.date, refreshDraftDay, (d) => applyReviewedDraft(d, review));
    if (result.status !== 'saved') {
      if (result.status === 'changed') setDraftTarget((target) => target && { ...target, day: result.day });
      return result.status;
    }
    setDraftStage(null);
    setSel(null);
    return result.status;
  };

  // in order of due date the days stand as headings
  const heads = useMemo(() => sort === 'due' && !matrix && view !== 'completed' && view !== 'trash' ? dayHeadings(T, shown) : new Map<string, string>(), [T, shown, sort, matrix, view]);
  const dayRow = (t: Item) => heads.has(t.id) ? <Fragment key={t.id}><li className="tk-day"><h3>{heads.get(t.id)}</h3></li>{row(t)}</Fragment> : row(t);
  const row = (t: Item) => {
    const list = lists.find((l) => l.id === listOf(t));
    const steps = t.steps?.length ? `${t.steps.filter((s) => s.done).length}/${t.steps.length}` : '';
    const active = isOpen(t);
    const blockers = active ? blockedBy(t, byId) : noTasks;
    const late = t.due && active && daysTo(t.due) < 0;
    return (
      <li key={t.id} data-id={t.id} data-motion-row={t.id} className={`tk-row${t.id === openId ? ' on' : ''}${sel?.has(t.id) ? ' picked' : ''}${t.waiting ? ' waiting' : ''}${active && t.start && t.start > today() ? ' later' : ''}${t.done ? ' done' : ''}${t.cancelled ? ' cancelled' : ''}${t.priority ? ` p${t.priority}` : ''}${drag?.t.id === t.id ? ' lifted' : ''}${drag?.over?.kind === 'row' && drag.over.id === t.id ? (drag.over.after ? ' drop-after' : ' drop-before') : ''}`}>
        {matrix ? null : !active ? <span className="tk-grip" aria-hidden="true" />
          : <button type="button" className="tk-grip" aria-label={T.tkKeyboardMove(t.text)} title={T.tkDrag(t.text)}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(e) => grab(t, e)}
              onClick={(e) => { if (e.detail === 0) setOpenId(t.id); }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                const after = e.key === 'ArrowDown';
                const toIdx = shown.findIndex(item => item.id === t.id) + (after ? 1 : -1);
                const target = shown[toIdx];
                if (target) {
                  const grip = e.currentTarget;
                  reorder(t.id, target.id, after);
                  setReorderMsg(T.tkReorderedTo(t.text, toIdx + 1, shown.length));
                  window.requestAnimationFrame(() => grip.focus());
                }
              }}><IconGrip /></button>}
        <input type="checkbox" {...tickOf(T, t)} checked={!!t.done} disabled={t.cancelled} aria-label={T.doneLabel(t.text)} onChange={(e) => tickRow(t, e.currentTarget)} />
        <button type="button" className="tk-open" aria-expanded={sel ? undefined : t.id === openId} aria-pressed={sel ? sel.has(t.id) : undefined}
          onClick={(e) => {
            if (sel || e.ctrlKey || e.metaKey) { if (!sel) setOpenId(null); pick(t.id); return; }
            setOpenId(t.id === openId ? null : t.id);
          }}>
          <span className="tk-words"><span className="tk-title">{t.text}</span><span className="tk-sub">{!isList && list && <span className="tk-in"><i className={`tk-dot c-${list.color ?? 'none'}`} />{list.name}</span>}{t.notes?.trim() && <span className="tk-excerpt">{t.notes.trim().split('\n')[0]}</span>}</span></span>
          <span className="tk-line num">
            {t.cancelled && <span>{T.tkCancelled}</span>}
            {t.pinned && <span className="tk-pinned" role="img" aria-label={T.tkPinned}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6l-1 5 3 3v1h-4v5l-1 1-1-1v-5H5v-1l3-3z" /></svg></span>}
            {t.start && active && <span className="tk-has" title={t.start > today() ? undefined : T.tkStart}><IconStarts />{t.start > today() ? T.tkStarts(shortDate(t.start)) : shortDate(t.start)}</span>}
            {t.due && <span className={`tk-due${late ? ' late' : !t.cancelled && t.due === today() ? ' today' : ''}`}>{dueWords(T, t.due)}{t.dueTime ? ` ${clockText(t.dueTime)}` : ''}</span>}
            {t.remind != null && t.dueTime && active && <span className="tk-has" aria-label={T.tkRemindSet}><IconBell /></span>}
            {t.repeat && <span className="tk-rep">{recurWords(T, t.repeat)}</span>}
            {steps && <span>{T.tkStepsN(steps)}</span>}
            {(t.percent ?? 0) > 0 && active && <span className="tk-pc"><i><b style={{ width: `${t.percent}%` }} /></i>{t.percent}%</span>}
            {(t.spent || t.estimate) && <span className={t.spent && t.estimate && t.spent > t.estimate ? 'over' : ''}>{t.spent ? T.tkSpent(duration(t.spent), t.estimate ? duration(t.estimate) : '') : duration(t.estimate!)}</span>}
            {t.waiting && <span>{T.tkWaiting}{t.waitingNote ? ` · ${t.waitingNote}` : ''}{t.review ? ` · ${T.tkReview}: ${shortDate(t.review)}` : ''}</span>}
            {blockers.length > 0 && <span className="tk-blocked-by">{T.tkWaitsForRow(blockers.map((b) => b.text).join(', '))}</span>}
            {t.location && <span className="tk-has" aria-label={T.tkLocation} title={t.location}><IconMapPin /></span>}
            {safeUrl(t.url) && <span className="tk-has" aria-label={T.tkUrl} title={safeUrl(t.url)}><IconLink /></span>}
            {t.tags?.map((g) => <span key={g} className="lbl lb-grey">{g}</span>)}
          </span>
        </button>
        <button type="button" className={`btn ghost icon kb-star tk-star${t.priority ? ' on' : ''}`} aria-pressed={!!t.priority} aria-label={T.tkStar(t.text)} title={t.priority ? `${T.tkPriority}: ${T.tkPrios[t.priority]}` : undefined}
          onClick={() => set(t.id, { priority: t.priority ? undefined : 1 })}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z" /></svg>
        </button>
      </li>
    );
  };

  const go = (v: string) => navigate(`/tasks/${encodeURIComponent(v)}`);
  function removeFilter(current: SavedTaskFilter) {
    const at = savedFilters?.findIndex(f => f.id === current.id) ?? -1;
    if (at < 0) return;
    update(b => ({ ...b, filters: b.filters?.filter(f => f.id !== current.id) }));
    offerUndo(T.tkFilterDeleted(current.name), () => update(b => {
      const filters = b.filters ?? [];
      return filters.some(f => f.id === current.id) ? b : { ...b, filters: insertAt(filters, at, current) };
    }));
    go('all');
  }

  function moveFilter(id: string, delta: number) {
    update(b => {
      const filters = [...(b.filters ?? [])];
      const i = filters.findIndex(f => f.id === id), j = i + delta;
      if (i < 0 || j < 0 || j >= filters.length) return b;
      [filters[i], filters[j]] = [filters[j], filters[i]];
      return { ...b, filters };
    });
  }
  // nothing has ever been written down: the list shows how to begin instead of one line
  const firstTask = !!doc && !items.length && !doc.trash?.length && !searching && view !== 'trash' && view !== 'completed';
  // the collections a task can be dropped on (into "all" or "next 7 days" means nothing)
  const DROPS = ['today', 'important', 'current', 'completed'];

  return (
    <>
      <div className="title-row">
        <div>
          <h1>{T.tkTitle}</h1>
          {view !== 'trash' && <p className="sub num">{doc ? T.tkSummary(openCount, count('today')) : ' '}</p>}
        </div>
        <div className="title-actions"><SaveStamp status={status} /></div>
      </div>
      <DocNotice status={status} error={error} retry={retry} />
      <div className={`tk${open ? ' with-detail' : ''}`} data-anim>
        <nav ref={sidebar} className="tk-side" aria-label={T.tkTitle}>
          <ul className="tk-views">
            {COLLECTIONS.map((v) => (
              <li key={v}><button type="button" className={target(v)} data-drop={DROPS.includes(v) ? v : undefined} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>
                <span>{VIEW_ICONS[v]}{T.tkViews[v]}</span><span className="num">{count(v) || ''}</span>
              </button></li>
            ))}
          </ul>
          <ul className="tk-views"><li><button type="button" aria-current={view === 'trash' ? 'page' : undefined} onClick={() => go('trash')}><span><IconTrash />{T.tkTrash}</span></button></li></ul><h3 className="tk-side-h">{T.tkFilters}</h3>
          <ul className="tk-views">{savedFilters?.map((f, i) => <li key={f.id}><button type="button" aria-current={view === f.id ? 'page' : undefined} onClick={() => go(f.id)}><span><IconFilter />{f.name}</span><span className="num">{filterCounts?.[i] || ''}</span></button></li>)}</ul>

          <div className="tk-filter-empty">{!doc?.filters?.length && <RoundAction title={T.tkFilterNew} hint={T.tkFilterEmptyHint} onClick={() => { setToolsOpen(false); setEditingFilter(newFilterDraft()); }} />}</div>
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
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{reorderMsg}</div>
          {view !== 'trash' && view !== 'completed' && (
            <form className="tk-add" onSubmit={(e) => { e.preventDefault(); const t = draft.trim(); if (t) { add(t); setDraft(''); setSmartAdd(true); } }}>
              <label htmlFor="tk-new" className="sr-only">{isList ? T.tkAddPh(viewName) : T.tkAddPhAny}</label>
              <input id="tk-new" ref={addInput} className="input" autoComplete="off" aria-describedby="tk-add-help"
                placeholder={isList ? T.tkAddPh(viewName) : T.tkAddPhAny} value={draft} {...suggestions.inputProps}
                onChange={(e) => { setDraft(e.target.value); if (!e.target.value) setSmartAdd(true); }}
                onKeyDown={(e) => {
                  if (suggestions.handleKey(e)) return;
                  if (e.key === 'Escape') { setDraft(''); setSmartAdd(true); e.currentTarget.blur(); }
                }} />
              <button type="submit" className="btn primary" disabled={!draft.trim()}>{T.tkAdd}</button>
            </form>
          )}
          {view !== 'trash' && view !== 'completed' && <div id="tk-add-help" className="muted tk-quick-help">
            {suggestions.menu}
            {settings.smartTaskSyntax !== false && (draft.trim() ? <>
              {missingLists.map(name => <small key={name}>
                {T.unknownTaskList(name, destination, name === suggestions.prefix)}
                <button type="button" className="card-link" onClick={() => { add(draft.trim(), name); setDraft(''); setSmartAdd(true); }}>{T.createTaskList}</button>
              </small>)}
              {(literalEntry || draftDetails.length > 0 || missingLists.length > 0) && <>
                <span role="status">{literalEntry ? draft.trim() : [T.tkDetected + ': ' + parsedDraft.text, ...draftDetails].join(' · ')}</span>{' '}
                <button type="button" className="card-link quiet" onClick={() => {
                  setSmartAdd(literalEntry);
                  addInput.current?.focus();
                }}>{literalEntry ? T.tkSmart : T.tkLiteral}</button>
              </>}
            </> : <span className="tk-examples">{T.tkQuickExamples.map(example => <button type="button" className="btn ghost" key={example} onClick={() => { setDraft(example + ' '); addInput.current?.focus(); }}>{example}</button>)}</span>)}
          </div>}
          <header className="tk-head">
            <h2 id="tk-h">{viewName}</h2>
            {view !== 'trash' && <>
            <div className="tk-search">
              <label>
                <IconSearch />
                <span className="sr-only">{T.tkSearch}</span>
                <input ref={searchInput} type="search" className="input" placeholder={T.tkSearch} value={q}
                  onChange={e => setQ(e.target.value)} onKeyDown={e => {
                    if (e.key !== 'Escape') return;
                    if (q) setQ('');
                    else if (estimate !== undefined) setEstimate(undefined);
                    else e.currentTarget.blur();
                  }} />
              </label>
              <TaskTimeFilter value={estimate} onChange={setEstimate} />
            </div>
            {canChooseLayout && <div className="tk-layout-controls">
              <Segmented className="sm" role="group" aria-label={T.tkLayout.label}>
                {TASK_LAYOUTS.map((mode) => <button key={mode} type="button" aria-pressed={layout === mode} onClick={() => changeLayout(mode)}>{T.tkLayout[mode]}</button>)}
              </Segmented>
              {matrix && <MatrixHelp />}
            </div>}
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
<SettingRow id="s-task-position" title={T.researchSettings.position} about={T.researchSettings.positionAbout} body={<ol className="set-note">{[1, 2, 3].map(n => <li key={n}>{n === ((settings.newTaskPosition ?? 'bottom') === 'top' ? 1 : 3) ? T.settingsUi.taskPreviewNew : T.settingsUi.taskPreviewExisting}</li>)}</ol>}><div className="segmented" role="group" aria-labelledby="s-task-position">{(['top','bottom'] as const).map(p => <button type="button" key={p} aria-pressed={(settings.newTaskPosition ?? 'bottom') === p} onClick={() => updateSettings(s => ({...s,newTaskPosition:p}))}>{T.researchSettings[p]}</button>)}</div></SettingRow></div><button type="button" className="btn ghost" onClick={() => { setToolsOpen(false); setEditingFilter(newFilterDraft()); }}>{T.tkFilterNew}</button><label className="tk-sort">
              <span className="sr-only">{T.tkSortLabel}</span>
              <select className="input" value={sort} onChange={(e) => { setSort(e.target.value as Sort); setToolsOpen(false); }}>
                {SORTS.map((s) => <option key={s} value={s}>{T.tkSorts[s]}</option>)}
              </select>
            </label></Pop></details>
            </>}
          </header>
          {filter && savedFilters && <TaskFilterBar filter={filter} lists={lists} index={savedFilters.indexOf(filter)}
            count={savedFilters.length} onEdit={() => setEditingFilter(filter)} onDelete={() => removeFilter(filter)}
            onMove={delta => moveFilter(filter.id, delta)} />}
          {editingFilter && <TaskFilterDialog initial={editingFilter} editing={editingFilter.id === filter?.id}
            items={items} lists={lists} tags={allTags} date={date} onSave={saveFilter} onClose={() => setEditingFilter(null)} />}
          <div className="tk-rows m-list" ref={taskRows}>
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
          {quadrants ? (doc && <>
            <div className={matrixNoMatch ? 'empty tk-empty tk-matrix-no-match' : 'sr-only'}>
              <p role="status">{matrixNoMatch ? T.tkNoMatch : ''}</p>
              {matrixNoMatch && <button ref={clearSearchButton} type="button" className="btn ghost" onClick={() => {
                clearSearch();
                searchInput.current?.focus();
              }}>{T.historySearch.clear}</button>}
            </div>
            {!matrixNoMatch && <div className="tk-matrix" key={JSON.stringify([view, q])}>
              {TASK_QUADRANTS.map((quadrant) => {
                const tasks = quadrants[quadrant];
                const heading = `tk-matrix-${quadrant}`;
                return <section key={quadrant} className="tk-quadrant" aria-labelledby={heading}>
                  <header>
                    <h3 id={heading} tabIndex={-1}>{T.tkMatrix[quadrant]}</h3>
                    <span className="num muted">{tasks.length}</span>
                  </header>
                  {tasks.length ? <TasksRows items={tasks} row={row} /> : <p className="empty">{T.tkMatrix.empty}</p>}
                </section>;
              })}
            </div>}
          </>) : <>
          {shown.length > 0 && <TasksRows key={JSON.stringify([view, q])} items={shown} row={dayRow} />}
          {firstTask && <FirstUse className="tk-first" title={T.firstUse.tasks.title} text={T.firstUse.tasks.hint}
            starters={T.firstUse.tasks.starters.map(([text, detail]) => ({ label: text, detail, onPick: () => { setDraft(text); addInput.current?.focus(); } }))}
            sample={<TasksSample />} />}
          {view !== 'trash' && doc && shown.length === 0 && !firstTask && <div className="empty tk-empty">
            {searching ? T.tkNoMatch : T.tkEmpty[view as keyof typeof T.tkEmpty] ?? T.tkEmpty.list}
            {searching && <button type="button" className="btn ghost" onClick={() => { clearSearch(); searchInput.current?.focus(); }}>{T.historySearch.clear}</button>}
          </div>}
          {(doneHere.length > 0 || (view === 'completed' && shown.length > 0)) && (
            <div className="tk-done-bar">
              {view !== 'completed' && <button type="button" className="card-link quiet" aria-expanded={showDone} onClick={() => setCompletionOverride({ view, show: !showDone })}>{T.tkCompletedN(doneHere.length, showDone)}</button>}
              <button type="button" className="card-link quiet" onClick={reopenDone}>{T.tkReopenDone}</button>
              <button type="button" className="card-link quiet" onClick={clearDone}>{T.tkDeleteDone}</button>
            </div>
          )}
          {showDone && doneHere.length > 0 && <TasksRows key={JSON.stringify([view, q, 'done'])} items={doneHere} row={row} />}
          </>}
          </div>
          {sel && (
            <div className="tk-bulk" role="toolbar" aria-label={T.tkPickedN(picked.length)}>
              <span className="num tk-bulk-n">{T.tkPickedN(picked.length)}</span>
              <button type="button" className="card-link quiet" onClick={() => setSel(allShownPicked ? new Set() : new Set(shown.map((t) => t.id)))}>{allShownPicked ? T.tkPickNone : T.tkPickAll}</button>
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
        <Suspense fallback={<ScreenLoading />}>
          <ScheduleDraftDialog
            open={draftStage === 'preview'}
            date={draftTarget.date}
            from={draftAt}
            dayEnd={draftDayEnd}
            blocks={draftCol.blocks}
            eligibleTasks={draftData.eligible}
            allTasks={draftData.allTasks}
            events={(draftCalendar?.days[draftTarget.date] ?? []).filter((event) => !event.allDay)}
            settings={draftSettings}
            atColumnLimit={draftDay.columns.length >= MAX_COLUMNS}
            calendarStatus={!hasCalendars ? 'ready' : draftCalendar == null ? 'loading' : draftCalendar.failed || draftCalendar.errors.length > 0 ? 'failed' : 'ready'}
            onRetryCalendar={refreshCalendars}
            triggerRef={draftTrigger}
            initialSelectedIds={draftTarget.selectedIds}
            onApply={applyDraftIntoDay}
            onClose={() => setDraftStage(null)}
          />
        </Suspense>
      )}
      {drag && <div className="drag-chip" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 10}px)` }} aria-hidden="true">{drag.t.text}</div>}
    </>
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
    if(task && postponed(task, p)){
      const r=await decideMoves([{...task,...p}],T);if(!r)return;
      if(r.back.length||r.deleted.length)await updateKey<InboxDoc>('inbox',emptyInbox,b=>({...b,items:[...b.items,...r.back],trash:[...(b.trash??[]),...r.deleted.map(item=>({item,deletedAt:new Date().toISOString()}))]}));
      update(d=>({...d,tasks:d.tasks.flatMap(t=>t.id===id?r.moving:[t])}));return;
    }
    update(d => ({ ...d, tasks: d.tasks.map(t => t.id === id ? {...t, ...p} : t) }));
  };
  return task ? <Detail t={task} lists={[]} tags={[]} set={set} tick={() => set({ done: !task.done })} remove={() => { update(d => ({...d, tasks: d.tasks.filter(t => t.id !== id)})); offerUndo(T.deleted(task.text), () => update(d => ({...d, tasks: d.tasks.some(t => t.id === task.id) ? d.tasks : [...d.tasks, task]}))); }} close={() => navigate('/day/' + date)} /> : <p>{T.taskBlock.deleted}</p>;
}
