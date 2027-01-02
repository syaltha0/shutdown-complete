import { SkText } from '../components/Skeleton';
import { flushSync } from 'react-dom';
import { ProseArea } from '../components/ProseArea';
import { ReviewPrompt } from '../components/ReviewPrompt';
import { ListedRows } from '../components/overview/Today';
import { inView, plannedAmong } from '../lib/tasks';
import { confirmAction } from '../components/ConfirmDialog';
import { busyCalendarIntervals, freeIntervals, type Interval, shiftTouchingBlocks, suggestBlockStart } from '../lib/layout';
import { splitBlock } from '../lib/blockSplit';
import { sameDocumentValue } from '../lib/merge';
import {  emptyInbox, type InboxDoc } from '../lib/model';
import { CalendarView } from '../components/CalendarView';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MenuButton } from '../components/SettingRow';
import { useSettings } from '../App';
import { Checklist } from '../components/Checklist';
import { DocNotice, SaveStamp, ScreenLoading } from '../components/Common';
import { IconCalendar, IconLeft, IconMore, IconPrint, IconRight, IconTemplate } from '../components/Icons';
import { addDays, duration, gridHours, numericDate, longDate, nowMinutes, shortDate, today, displayWeekOf as weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import {
  activeColumn, emptyDay, emptyWeek, KIND_IDS, MAX_COLUMNS, minutesOfKind, plannedByKind, uid,
  daySettings, type Block, type DayDoc, type DayTemplate, type Item, type WeekDoc,
  featureOn,
} from '../lib/model';
import { navigate, onLinkClick } from '../lib/router';
import { useSwipeNav } from '../lib/swipe';
import { updateKey, useDoc } from '../lib/useDoc';
import { changeFrequency, isExcepted, placeRepeats, repeatFromBlock } from '../lib/repeat';
import {  settingsFocus, sourceDayTask } from '../lib/focus';
import { CapacityNote } from '../components/CapacityNote';
import { BlockEditor, ReviseDialog } from './BlockDialogs';
import { usePhone } from '../components/MiniTimerPrefs';
import { useHourScale } from '../lib/useHourScale';
import { kindSwatch, revise, TimeGrid, undoRevision, useDayClock } from './TimeGrid';
import { TemplatesDialog } from '../components/TemplatesDialog';
import type { DraftReview } from '../components/ScheduleDraftDialog';
import { collectEligibleDraftTasks, draftRevisionPoint } from '../lib/draftEligibility';
import { applyTemplate, templateFromBlocks, weekdayIndex } from '../lib/templates';
import { starterBlocks, starterOffered } from '../lib/starterDay';
import { Segmented } from '../components/Segmented';
import { eventUid, refreshCalendars, useCalendar, useHasCalendars, type CalEvent } from '../lib/calendar';
import { DRIFT_SPAN, driftOf } from '../lib/drift';
import { offerUndo } from '../lib/undo';
import { noteOf, valueOfWeek } from '../lib/values';
import { TaskMeta } from '../components/TaskMeta';
import { FromLists, InboxPicker, toDay } from './DayTaskLists';
import { CardChip, PartOf, whereOf } from '../components/Links';
import { choicesOf, syncCards, planItems, syncChain } from '../lib/links';
import { FromWeek } from '../components/PlanLists';

import { PlanActions, FocusCurrentBlock, Finding, MetricsBox, DaySkeleton, PrintHeader, useShortcut, daysBetween, useCarry, Overload } from './day/DayParts';
import { loadScreen } from '../lib/pwa';
import OpenTime from './day/OpenTime';

const loadScheduleDraft = () => loadScreen(() => import('../components/ScheduleDraftDialog'));
const ScheduleDraftDialog = lazy(() => loadScheduleDraft().then((m) => ({ default: m.ScheduleDraftDialog })));

const FIT_DAY = 'screen and (width > 860px) and (min-height: 600px)';

export function Day({ date }: { date: string }) {
  const T = useT();
  const phone = usePhone();
  const { settings: defaults, update: updateSettings } = useSettings();
  const { value: day, update, status, error, retry } = useDoc<DayDoc>(`day:${date}`, emptyDay);
  const settings = daySettings(defaults, day);
  const { value: inbox, update: updateInbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const unified = !!settings.unifiedTasks && featureOn(settings, 'inbox') && date === today();
  const incoming = unified ? (inbox?.items ?? []).filter(x => inView(x, 'today') && !plannedAmong(day?.tasks, x)) : [];
  const [fitDay, setFitDay] = useState(() => window.matchMedia(FIT_DAY).matches);
  useEffect(() => {
    const media = window.matchMedia(FIT_DAY);
    const onChange = () => setFitDay(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!day) return;
    const changed = day.columns.some(c => c.blocks.some(b => { const task = b.task && day.tasks.find(t => t.id === b.task!.id); return task && !b.taskLabelCustom && b.label === b.taskLabel && b.label !== task.text; }));
    if (changed) update(d => ({...d, columns: d.columns.map(c => ({...c, blocks: c.blocks.map(b => { const task = b.task && d.tasks.find(t => t.id === b.task!.id); return task && !b.taskLabelCustom && b.label === b.taskLabel ? {...b, label: task.text, taskLabel: task.text} : b; })}))}));
  }, [day, update]);
  const [tplOpen, setTplOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => { if (!flash) return; const t = window.setTimeout(() => setFlash(null), 3500); return () => window.clearTimeout(t); }, [flash]);
  // a task being dragged onto the grid: where the pointer is, and the slot it would take
  const [drag, setDrag] = useState<{ item: Item; x: number; y: number; slot: { start: number; end: number } | null } | null>(null);
  const dragLen = useRef(30);
  const [pickInbox, setPickInbox] = useState(false);
  const isToday = date === today();
  // Settings and blocks define the range. The fitted view may also need room for the current hour.
  const blocks = day?.columns.flatMap(c => c.blocks) ?? [];
  const [h0, h1] = gridHours(settings);
  const planStart = Math.min(h0 * 60, ...blocks.map(b => b.start));
  const planEnd = Math.max(h1 * 60, ...blocks.map(b => b.end));
  const extraHour = useDayClock(isToday && fitDay && day != null, now => {
    const hour = Math.floor(now / 60) * 60;
    return hour < planStart || hour + 60 > planEnd ? hour : null;
  });
  const r0 = Math.min(planStart, extraHour ?? Infinity);
  const r1 = Math.max(planEnd, extraHour == null ? -Infinity : extraHour + 60);
  const [pixelsPerMinute, scaleRef] = useHourScale(phone ? 1.8 : 1.2, r1 - r0);
  const [draftDays, setDraftDays] = useState<number[]>([]);
  const [draftEvery, setDraftEvery] = useState(1);
  const [draftUntil, setDraftUntil] = useState<string>();
  const [draft, setDraft] = useState<Block | null>(null);
  const [noGapId, setNoGapId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(new URLSearchParams(location.search).get('block'));
  useEffect(() => { const on = () => setOpenId(new URLSearchParams(location.search).get('block')); window.addEventListener('popstate', on); return () => window.removeEventListener('popstate', on); }, []);
  const [revising, setRevising] = useState(false);
  // Load on the first open, then keep the dialog mounted for its exit animation.
  const [draftOpen, setDraftOpen] = useState<boolean | null>(null);
  const revisionMinute = useDayClock(isToday && revising, now => Math.floor(now / 15) * 15);
  const draftMinute = useDayClock(isToday && draftOpen === true);
  const [gapsOpen, setGapsOpen] = useState(false);
  const gapTrigger = useRef<HTMLButtonElement>(null);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const reviseTrigger = useRef<HTMLButtonElement>(null);
  const draftTrigger = useRef<HTMLButtonElement>(null);
  const [shownCol, setShownCol] = useState(-1);
  const shortcut = useShortcut();
  const swipe = useSwipeNav(`/day/${addDays(date, -1)}`, `/day/${addDays(date, 1)}`);

  const t = today();
  const title = isToday ? T.todayTitle(longDate(date)) : longDate(date);
  const hasCalendars = useHasCalendars();
  const cal = useCalendar(date, date);
  // blocks made from a calendar event are compared with the event as the calendar has it now (today and later days only)
  const watching = !!day && date >= t && activeColumn(day).blocks.some((b) => b.source?.start != null);
  const watch = useCalendar(addDays(date, -DRIFT_SPAN), addDays(date, DRIFT_SPAN), watching);
  const weekId = weekOf(date);
  const { value: weekDoc } = useDoc<WeekDoc>(`week:${weekId}`, emptyWeek);
  // the week's items a task can serve
  const weekChoices = choicesOf(`week:${weekId}`, planItems(`week:${weekId}`, weekDoc), whereOf(`week:${weekId}`, T));
  const [weekNudgeOff, setWeekNudgeOff] = useState(() => { try { return localStorage.getItem(`sc-weekplan-${weekId}`) === 'later'; } catch { return false; } });
  const weekNudge = isToday && weekDoc && !weekDoc.plannedAt && !weekNudgeOff && weekdayIndex(date) <= 1;
  // the weekly schedule: its blocks are placed on a day (today or later) the first time it opens
  useEffect(() => {
    if (day && placeRepeats(day, date, settings.schedule, settings.exceptions)) update((d) => placeRepeats(d, date, settings.schedule, settings.exceptions) ?? d);
  }, [day != null, date, settings.schedule, settings.exceptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const carry = useCarry(isToday ? date : null, settings.carryTasks ?? 'ask');
  const calDay = cal?.days[date] ?? [];
  const timedEvents = calDay.filter((e) => !e.allDay);
  const allDayEvents = calDay.filter((e) => e.allDay);

  function jumpToCurrentBlock(id: string) {
    if (shownCol >= 0) flushSync(() => setShownCol(-1));
    const block = swipe.current?.querySelector<HTMLElement>(`.col.active [data-block-id="${CSS.escape(id)}"]`);
    block?.focus({ preventScroll: true });
    block?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  const weekValue = isToday && featureOn(settings, 'values') ? valueOfWeek(settings, weekId) : undefined;

  // on a phone ⋯ at the end, so that the actions stay on one row
  const canPlan = !!day && date >= t && !day.shutdown.done;
  const dayMenu = <MenuButton label={T.dayOptions} title={T.dayOptions} icon={phone ? <IconMore /> : undefined} disabled={!day} items={[
          // a phone's title has one row for its actions: planning is the first thing in the menu there
          ...(phone && canPlan ? [{ key: 'plan', label: T.planFlow.day.start, onSelect: () => navigate(`/plan/${date}`) }] : []),
          { key: 'hours', label: settings.wholeDay ? T.showWorkHours : T.showWholeDay,
            onSelect: () => update(d => ({ ...d, wholeDay: !settings.wholeDay })) },
          ...(day?.wholeDay == null ? [] : [{ key: 'default-hours', label: T.resetDayHours,
            onSelect: () => update(d => ({ ...d, wholeDay: undefined })) }]),
          { key: 'day-off', separator: true, label: (settings.exceptions ?? []).some(e => e.from <= date && date <= e.to) ? T.dayOff.remove : T.dayOff.make, onSelect: () => updateSettings(s => {
          const matches = (s.exceptions ?? []).filter(e => e.from <= date && date <= e.to);
          return { ...s, exceptions: matches.length ? (s.exceptions ?? []).flatMap(e => !matches.includes(e) ? [e] : [...(e.from < date ? [{ ...e, to: addDays(date, -1) }] : []), ...(date < e.to ? [{ ...e, id: uid(), from: addDays(date, 1) }] : [])]) : [...(s.exceptions ?? []), { id: uid(), from: date, to: date, label: '', applies: 'all' }] };
        }) }]} />;

  const head = (
    <div key="day-title" className="title-row day-title">
      <div>
        <h1>{title}</h1><time className="meta" dateTime={date}>{numericDate(date)}</time>
        <p className="sub">{day ? <Finding day={day} isToday={isToday} past={date < t} onJump={jumpToCurrentBlock} /> : <SkText w={180} />}</p>
        {weekValue && <a className="vl-line" href={`/values/${weekId}`} onClick={onLinkClick}><span>{T.values.thisWeek}: </span><b>{weekValue.name}</b>{noteOf(weekValue, T.values) && <span> · {noteOf(weekValue, T.values)}</span>}</a>}
      </div>
      <div className="title-actions"><span className="day-view"><CalendarView view="day" date={date} /></span>
        <SaveStamp status={status} />
        {!phone && dayMenu}
        <div className="stepper">
          <a className="btn icon" href={`/day/${addDays(date, -1)}`} onClick={onLinkClick} aria-label={T.prevDay}><IconLeft /></a>
          <a className="btn" href={`/day/${t}`} onClick={onLinkClick} aria-disabled={isToday}>{T.todayBtn}</a>
          <a className="btn icon" href={`/day/${addDays(date, 1)}`} onClick={onLinkClick} aria-label={T.nextDay}><IconRight /></a>
        </div>
        <button type="button" className="btn icon hide-phone" onClick={() => window.print()} aria-label={T.printTitle} title={T.printTitle}><IconPrint /></button>
        {!phone && canPlan && <a className="btn day-plan-link" href={`/plan/${date}`} onClick={onLinkClick}>{T.planFlow.day.start}</a>}
        {day && <PlanActions day={day} onAdd={opener => addBlock(undefined, opener)} onRevise={openRevise} />}
        {phone && dayMenu}
      </div>
    </div>
  );

  if (!day) {
    return (
      <div className="swipe-area day-screen" ref={swipe}>
        {head}
      

        {status === 'error' ? <DocNotice status={status} error={error} retry={retry} /> : <DaySkeleton />}
      </div>
    );
  }

  const col = activeColumn(day);
  const activeIndex = day.columns.length - 1;
  // a whole day is taller than the screen: it opens at now (today), the first block, or the usual start of the day
  const focusAt = settings.wholeDay ? (isToday ? nowMinutes() : blocks.length ? Math.min(...blocks.map((b) => b.start)) : settings.startHour * 60) : null;
  const fitFocusAt = fitDay ? (isToday ? nowMinutes() : blocks.length ? Math.min(...blocks.map((b) => b.start)) : Math.min(r1, Math.max(r0, settings.startHour * 60 + 120))) : null; // an empty day opens on the workday, not at midnight
  const floor = Math.max(r0, col.from ?? r0);
  const openBlock = draft ?? col.blocks.find((b) => b.id === openId) ?? null;
  const linked = [...(settings.calendars ?? []).map((c) => c.id), ...(watch?.cloud ?? [])];
  const calendarStatus = !hasCalendars ? 'ready' : cal == null ? 'loading' : cal.failed || cal.errors.length > 0 ? 'failed' : 'ready';
  const drifts = watch && date >= t ? col.blocks.flatMap((b) => driftOf(b, date, watch.days, watch.errors, linked) ?? []) : [];
  const driftKinds = new Map(drifts.map((d) => [d.block.id, d.kind] as const));
  const openDrift = openBlock ? drifts.find((d) => d.block.id === openBlock.id) ?? null : null;

  const setCols = (fn: (c: DayDoc['columns']) => DayDoc['columns']) => update((d) => ({ ...d, columns: fn(d.columns) }));
  const patchBlock = (id: string, patch: Partial<Block>) => {
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1
      ? { ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)).sort((a, z) => a.start - z.start) }
      : c)));
    // a repeating block carries its changes to the weeks ahead
    const rid = col.blocks.find((b) => b.id === id)?.repeatId;
    if (rid) {
      const keep: (keyof Block)[] = ['label', 'note', 'kind', 'subject', 'start', 'end'];
      const p = Object.fromEntries(Object.entries(patch).filter(([k]) => keep.includes(k as keyof Block)));
      if (Object.keys(p).length) updateSettings((s) => ({ ...s, schedule: (s.schedule ?? []).map((r) => (r.id === rid ? { ...r, ...p } : r)) }));
    }
  };
  const repeatOf = openBlock?.repeatId ? (settings.schedule ?? []).find((r) => r.id === openBlock.repeatId) : undefined;
  function deleteBlock(gone: Block) {
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: c.blocks.filter((b) => b.id !== gone.id) } : c)));
    offerUndo(T.deleted(gone.label || T.untitledBlock), () =>
      setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: [...c.blocks, gone].sort((a, z) => a.start - z.start) } : c))));
  }
  function splitOpenBlock(target: Block, at: number) {
    const parts = splitBlock(target, at, uid());
    if (!parts) return;
    const [first, second] = parts;
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1
      ? { ...c, blocks: c.blocks.flatMap((b) => (b.id === target.id ? [first, second] : [b])).sort((a, z) => a.start - z.start) }
      : c)));
    offerUndo(T.blockSplitDone(target.label || T.untitledBlock), () =>
      setCols((cols) => cols.map((c, i) => (i === cols.length - 1
        ? { ...c, blocks: c.blocks.filter((b) => b.id !== second.id).map((b) => (b.id === first.id ? target : b)).sort((a, z) => a.start - z.start) }
        : c))));
    closeEditor();
  }
  function insertBreakBetween(laterId: string) {
    const prev = col.blocks;
    const res = shiftTouchingBlocks(prev, laterId, 15, r1);
    if (!res.ok) return;
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: res.blocks.sort((a, z) => a.start - z.start) } : c)));
    offerUndo(T.insertBreakDone, () =>
      setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: prev } : c))));
    closeEditor();
  }
  async function addSuggestedBreak(blocks: Block[]) {
    let applied = false;
    await update(d => {
      if (d.shutdown.done || d.columns.length - 1 !== activeIndex || activeColumn(d).blocks !== col.blocks) return d;
      applied = true;
      return { ...d, columns: d.columns.map((c, i) => i === activeIndex ? { ...c, blocks } : c) };
    });
    if (!applied) return;
    const original = new Map(col.blocks.map(b => [b.id, b]));
    const changed = blocks.filter(b => original.get(b.id) !== b);
    offerUndo(T.focusBreakAdded, () => setCols(cols => cols.map((c, i) => {
      if (i !== activeIndex || c.from !== col.from) return c;
      if (!changed.every(b => c.blocks.some(current => current.id === b.id && current.start === b.start && current.end === b.end))) return c;
      const ids = new Set(changed.map(b => b.id));
      return { ...c, blocks: c.blocks.map(b => {
        const previous = ids.has(b.id) ? original.get(b.id) : undefined;
        return previous ? { ...b, start: previous.start, end: previous.end } : b;
      }).sort((a, b) => a.start - b.start) };
    })));
  }
  // The calendar moved or dropped the event behind a block. Only the plan changes, and only its active column, never before
  // that column's start (as with every other edit); nothing is written to the calendar.
  function driftAct(act: 'update' | 'keep' | 'remove') {
    const d = openDrift, src = d?.block.source;
    if (!d || !src) return;
    const b = d.block;
    if (act === 'remove') { deleteBlock(b); setOpenId(null); return; }
    const n = d.now;
    if (act === 'keep') {
      // a changed time is accepted as it stands; an event that moved to another day or left lets go of the block
      patchBlock(b.id, { source: n && n.date === date ? { ...src, start: n.start, end: n.end } : undefined });
      return;
    }
    if (!n) return;
    if (n.date === date) {
      const s0 = Math.max(floor, n.start), e0 = Math.min(r1, n.end);
      const start = e0 - s0 >= 5 ? s0 : Math.min(s0, r1 - 15), end = e0 - s0 >= 5 ? e0 : Math.min(r1, start + 15);
      patchBlock(b.id, { start, end, source: { ...src, start: n.start, end: n.end } });
    } else {
      const carried: Block = { ...b, source: { ...src, date: n.date, start: n.start, end: n.end } };
      updateKey<DayDoc>(`day:${n.date}`, emptyDay, (dd) => {
        if (dd.columns.some((c) => c.blocks.some((x) => x.source?.calendar === src.calendar && x.source.uid === src.uid && x.source.date === n.date))) return dd;
        const last = dd.columns.length - 1, from = dd.columns[last].from ?? 0;
        const start = Math.min(Math.max(from, n.start), 24 * 60 + (settings.dayStart ?? 0) - 15), end = Math.min(24 * 60 + (settings.dayStart ?? 0), Math.max(n.end, start + 15));
        return { ...dd, columns: dd.columns.map((c, i) => (i === last ? { ...c, blocks: [...c.blocks, { ...carried, start, end }].sort((a, z) => a.start - z.start) } : c)) };
      });
      setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: c.blocks.filter((x) => x.id !== b.id) } : c)));
      setOpenId(null);
    }
    setFlash(T.calDrift.updated);
  }
  function setRepeat(days: number[]) {
    if (!openBlock) return;
    if (!days.length) {
      // only this day from now on: the schedule entry goes, the block stays
      updateSettings((s) => ({ ...s, schedule: (s.schedule ?? []).filter((r) => r.id !== openBlock.repeatId) }));
      patchBlock(openBlock.id, { repeatId: undefined });
    } else if (repeatOf) {
      updateSettings((s) => ({ ...s, schedule: (s.schedule ?? []).map((r) => (r.id === repeatOf.id ? { ...r, days } : r)) }));
    } else {
      const r = repeatFromBlock(openBlock, days, date);
      updateSettings((s) => ({ ...s, schedule: [...(s.schedule ?? []), r] }));
      update((d) => ({ ...d, repeats: [...(d.repeats ?? []), r.id] }));
      patchBlock(openBlock.id, { repeatId: r.id });
    }
  }
  function dismissEditor() {
    setDraft(null);
    setNoGapId(null);
    setOpenId(null);
  }

  // Only remember a subject after saving a draft or closing a live edit.
  function closeEditor() {
    const subj = openBlock?.subject?.trim();
    if (subj && !(settings.subjects ?? []).includes(subj)) updateSettings((s) => ({ ...s, subjects: [...(s.subjects ?? []), subj].slice(-40) }));
    dismissEditor();
  }

  function saveNewBlock(block: Block) {
    const rule = draftDays.length ? repeatFromBlock(block, draftDays, date, draftEvery, draftUntil) : null;
    if (rule) updateSettings(s => ({ ...s, schedule: [...(s.schedule ?? []), rule] }));
    const saved = rule ? { ...block, repeatId: rule.id } : block;
    update(d => ({
      ...d,
      ...(rule ? { repeats: [...(d.repeats ?? []), rule.id] } : {}),
      columns: d.columns.map((c, i) => i === d.columns.length - 1
        ? { ...c, blocks: [...c.blocks, saved].sort((a, b) => a.start - b.start) } : c),
    }));
    closeEditor();
  }

  const buffer = settings.appointmentBuffer ?? 0;
  const busy = busyCalendarIntervals(calDay, floor, r1, col.blocks.flatMap(b => b.source ? [b.source] : []), date, buffer);
  const occupied = buffer > 0
    ? col.blocks.map(b => b.source ? { start: b.start - buffer, end: b.end + buffer } : b)
    : col.blocks;
  const gaps = freeIntervals([...occupied, ...busy], floor, r1, 15);
  const freeMinutes = gaps.reduce((sum, gap) => sum + gap.end - gap.start, 0);
  const suggestedSlot = (task?: Item) => {
    const start = isToday ? floor : Math.max(floor, settings.startHour * 60);
    return suggestBlockStart(occupied, start, r1, isToday ? nowMinutes() : undefined, task?.estimate ?? settings.defaultBlockMinutes, busy);
  };

  function addBlock(task?: Item, opener?: HTMLButtonElement, chosen?: Interval) {
    const { noGap, ...slot } = chosen ? { ...chosen, noGap: false } : suggestedSlot(task);
    const b: Block = task
      ? { id: uid(), ...slot, label: task.text, taskLabel: task.text, task: { id: task.id, day: date, list: 'day' }, note: '', kind: 'shallow' }
      : { id: uid(), ...slot, label: '', note: '', kind: 'deep' };
    openDraft(b, opener, noGap);
  }

  function openDraft(b: Block, opener?: HTMLButtonElement, noGap = false) {
    addTrigger.current = opener ?? null;
    setNoGapId(noGap ? b.id : null);
    setDraftDays([]);
    setDraftEvery(1);
    setDraftUntil(undefined);
    setDraft(b);
    setOpenId(b.id);
  }

  function openRevise(opener?: HTMLButtonElement) {
    reviseTrigger.current = opener ?? null;
    setRevising(true);
  }

  async function scheduleTask(task: Item, opener?: HTMLButtonElement) {
    if (!task.waiting || await confirmAction(T.addBlock, T.waitingBlockConfirm, T.addBlock, T.cancel)) addBlock(task, opener);
  }

  // the keyboard's N (a new block) and R (revise from now), passed on by the shell
  shortcut.current = (a) => {
    if (a === 'new-block') addBlock();
    if (a === 'revise' && (col.blocks.length > 0 || day.columns.length > 1) && day.columns.length < MAX_COLUMNS) openRevise();
  };

  const reviseDefault = Math.min(r1 - 15, Math.max(floor + 15, revisionMinute ?? floor + 60));
  const draftAt = draftRevisionPoint(date, t, draftMinute ?? nowMinutes(), col, settings);
  const { eligible: eligibleDraftTasks, allTasks: allDraftTasks } = collectEligibleDraftTasks(date, day.tasks, inbox?.items ?? [], col.blocks);
  const canDraft = date >= t && !day.shutdown.done && eligibleDraftTasks.length > 0;
  async function applyDraft(review: DraftReview) {
    const { applyReviewedDraft, updateDraftDay } = await loadScheduleDraft();
    const result = await updateDraftDay(review.input.date, retry, (d) => applyReviewedDraft(d, review));
    if (result.status !== 'saved') return result.status;
    setDraftOpen(false);
    setShownCol(-1);
    const revision = activeColumn(result.day);
    offerUndo(T.draftApplied(review.plan.placed.length), () => {
      void updateDraftDay(review.input.date, retry, (d) => {
        const current = activeColumn(d);
        // Undo removes this entire column, including any edits made on another device.
        const sameRevision = d.columns.length === result.day.columns.length && sameDocumentValue(current, revision);
        return sameRevision ? { ...d, columns: undoRevision(d.columns) } : d;
      }).then(({ status }) => {
        if (status !== 'saved') setFlash(T.draftUndoUnavailable);
      }, () => setFlash(T.draftUndoUnavailable));
    });
    return result.status;
  }
  const taskCount = day.tasks.length + incoming.length;
  const doneCount = day.tasks.filter(task => task.done).length;
  const totals = plannedByKind(col);
  const workMinutes = col.blocks.filter(b => b.kind !== 'personal').reduce((sum,b) => sum + Math.max(0,b.end-b.start),0);
  const kindsOnScreen = KIND_IDS.filter((k) => blocks.some((b) => b.kind === k));
  // what was really done shows next to the plan on a day that has begun, never on one still to come
  const actual = date <= t ? day.focus?.sessions ?? [] : [];
  const templates = settings.templates ?? [];
  const weekday = weekdayIndex(date);
  const suggested = col.blocks.length === 0 ? templates.find((t) => t.days.includes(weekday) && !isExcepted(settings.exceptions, date, t.id)) : undefined;

  // the first days of a new planner: an example day to begin from, instead of an empty grid
  const starter = starterOffered(settings, date, t);
  const starterFrom = Math.max(floor, isToday ? nowMinutes() : 0);
  const canStart = starter && !suggested && col.blocks.length === 0 && day.columns.length === 1 && !day.shutdown.done && r1 - starterFrom >= 120;
  function beginWithStarter() {
    const added = starterBlocks({ uses: settings.profile?.uses ?? [], from: starterFrom, to: r1, words: T.starterDay.labels });
    const ids = new Set(added.map((b) => b.id));
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: [...c.blocks, ...added] } : c)));
    offerUndo(T.starterDay.added, () => setCols((cols) => cols.map((c) => ({ ...c, blocks: c.blocks.filter((b) => !ids.has(b.id)) }))));
  }

  // a calendar event becomes a meeting block, kept inside the column's hours
  const asBlock = (e: CalEvent): Block | null => {
    const start = Math.max(floor, e.start), end = Math.min(r1, e.end);
    return end - start >= 5 ? { id: uid(), start, end, label: e.title, note: [e.location, e.description].filter(Boolean).join('\n').slice(0, 1000), kind: 'shallow', source: { calendar: e.cal, uid: eventUid(e), date, start: e.start, end: e.end } } : null;
  };
  const overlaps = (s: number, e: number) => col.blocks.some((b) => b.start < e && b.end > s);
  const isPlanned = (e: CalEvent) => blocks.some((b) => b.source?.calendar === e.cal && b.source.uid === eventUid(e) && b.source.date === date);
  const uncovered = timedEvents.filter((e) => e.end > floor && !isPlanned(e));
  function blockOutEvent(e: CalEvent, edit = false) {
    if (isPlanned(e)) { setFlash(T.calAlreadyPlanned); return; }
    const b = asBlock(e);
    if (!b) return;
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: [...c.blocks, b].sort((a, z) => a.start - z.start) } : c)));
    if (edit) setOpenId(b.id);
  }
  function blockOutAll() {
    const add: Block[] = [];
    for (const e of uncovered) { const b = asBlock(e); if (b && !overlaps(b.start, b.end) && !add.some((x) => x.start < b.end && x.end > b.start)) add.push(b); }
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: [...c.blocks, ...add].sort((a, z) => a.start - z.start) } : c)));
    setFlash(T.calBatchResult(add.length, uncovered.length - add.length));
  }

  function applyTpl(t: DayTemplate) {
    if (isExcepted(settings.exceptions, date, t.id)) return;
    let added = 0;
    setCols((cols) => {
      const last = cols[cols.length - 1];
      const res = applyTemplate(last, t, Math.max(r0, last.from ?? r0));
      added = res.added;
      return cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: res.blocks } : c));
    });
    setTplOpen(false);
    setFlash(T.tplApplied(added));
  }

  // where on the active column a pointer is, as a quarter-hour slot of half an hour
  function slotAt(x: number, y: number) {
    const body = document.elementFromPoint(x, y)?.closest('.col.active .col-body');
    if (!body) return null;
    const r = body.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const m = Math.floor((r0 + (y - r.top) / pixelsPerMinute) / 15) * 15;
    const len = Math.max(15, Math.min(240, dragLen.current));
    const start = Math.min(r1 - len, Math.max(floor, m));
    return { start, end: start + len };
  }

  async function placeTask(item: Item, slot: { start: number; end: number; noGap?: true }, from?: Item) {
    if (item.waiting && !await confirmAction(T.addBlock, T.waitingBlockConfirm, T.addBlock, T.cancel)) return;
    const taskId = from ? (await toDay([from], date))[0] : item.id;
    const b: Block = { id: uid(), start: slot.start, end: slot.end, label: item.text, taskLabel: item.text, task: { id: taskId, list: 'day', day: date }, note: '', kind: 'shallow' };
    setNoGapId(slot.noGap ? b.id : null);
    setCols((cols) => cols.map((c, i) => (i === cols.length - 1 ? { ...c, blocks: [...c.blocks, b].sort((a, z) => a.start - z.start) } : c)));
    setOpenId(b.id);
  }

  // A task from the lists also joins the day's tasks and a repeating one rolls on.
  function grabTask(item: Item, e: React.PointerEvent, from?: Item) {
    dragLen.current = item.estimate ?? settings.defaultBlockMinutes ?? 30;
    setDrag({ item, x: e.clientX, y: e.clientY, slot: null });
    const move = (ev: PointerEvent) => setDrag((d) => (d ? { ...d, x: ev.clientX, y: ev.clientY, slot: slotAt(ev.clientX, ev.clientY) } : d));
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const slot = slotAt(ev.clientX, ev.clientY);
      setDrag(null);
      if (slot) void placeTask(item, slot, from);
    };
    const cancel = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); setDrag(null); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }

  return (
    <div className={`swipe-area day-screen${settings.metrics.filter(m => !m.archived).length > 8 ? " day-dense" : ""}`} ref={swipe}>
      <PrintHeader date={date} />{settings.dailyWorkloadHours && workMinutes > settings.dailyWorkloadHours * 60 ? <p className="meta" role="status" data-testid="workload-warning">{T.researchSettings.warning}</p> : null}
      {head}
      {(settings.exceptions ?? []).filter(e => e.from <= date && date <= e.to).map(e => <p className="muted" role="note" key={e.id}>{T.scheduleExceptions.noClasses}: {e.label}</p>)}
      <DocNotice status={status} error={error} retry={retry} />
      {isToday && <ReviewPrompt />}
      {weekNudge && (
        <div className="week-nudge" role="note">
          <span>{T.weekPlan.nudge}</span>
          <a className="btn primary" href={`/plan/${weekId}`} onClick={onLinkClick}>{T.weekPlan.start}</a>
          <button type="button" className="btn ghost" onClick={() => { try { localStorage.setItem(`sc-weekplan-${weekId}`, 'later'); } catch { /* private mode */ } setWeekNudgeOff(true); }}>{T.weekPlan.later}</button>
        </div>
      )}
      {carry.offer && (
        <div className="week-nudge" role="note">
          <span>{T.carryOffer(carry.offer.count, carry.offer.from === addDays(date, -1) ? T.yesterday : T.fromDay(shortDate(carry.offer.from)))}</span>
          <button type="button" className="btn primary" onClick={carry.bring}>{T.carryBring}</button>
          <button type="button" className="btn ghost" onClick={carry.dismiss}>{T.carryLeave}</button>
        </div>
      )}
      {drifts.length > 1 && (
        <div className="week-nudge" role="note">
          <span>{T.calDrift.summary(drifts.length)}</span>
          <button type="button" className="btn" onClick={() => setOpenId(drifts[0].block.id)}>{T.calDrift.review}</button>
        </div>
      )}
      <nav className="day-jumps" aria-label={T.sectionNav}>
        {([['tasks-h', T.tasks], ['metrics-h', T.nav.metrics], ['notes-h', T.notes]] as const).map(([id, label]) => {
          if (id === 'metrics-h' && settings.views?.day?.metrics === false) return null;
          if (id === 'notes-h' && settings.views?.day?.notes === false) return null;
          return <button key={id} type="button" onClick={() => {
            const heading = document.getElementById(id);
            heading?.focus({ preventScroll: true });
            heading?.scrollIntoView({ block: 'start' });
          }}>{label}<IconRight /></button>;
        })}
      </nav>
      <div className="spread">
        <div className="page-left">
          <section className="panel capture" data-tour="capture" data-anim>
            <section className="day-tasks" aria-labelledby="tasks-h" style={settings.views?.day?.notes === false ? { gridColumn: '1 / -1' } : undefined}>
              <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 id="tasks-h" tabIndex={-1}>{T.tasks}</h2>
                <span className="meta num">{taskCount ? T.tasksDone(doneCount, taskCount) : ''}</span>
              </header>
              {taskCount > 0 && <span className="day-progress" aria-hidden="true"><i style={{ width: `${doneCount / taskCount * 100}%` }} /></span>}
              <Overload day={day} date={date} events={calDay} floor={floor} isToday={isToday} past={date < t}
                gridEnd={r1} occupied={busy} onAddBreak={addSuggestedBreak} />
              <Checklist label={T.tasks} items={day.tasks} placeholder={T.captureTask} onChange={(tasks) => { syncCards(day.tasks, tasks); update((d) => ({ ...d, tasks })); syncChain(`day:${date}`, day.tasks, tasks); }} onGrab={grabTask}
                onSchedule={scheduleTask}
                steps
                meta={(it) => it.estimate ? <span className="day-estimate num">{duration(it.estimate)}</span> : null}
                line={(it, change) => (it.due || it.card || it.up) && <>
                  {it.due && <TaskMeta item={it} onChange={change} />}
                  <PartOf up={it.up} choices={weekChoices} onChange={(up) => change({ up, same: undefined })} level={T.levels.week} place="line" text={it.text} />
                  {it.card && <CardChip link={it.card} />}
                </>}
                tools={(it, change) => <>
                  <button type="button" className="btn ghost icon day-schedule-task" aria-label={T.scheduleTask(it.text || T.untitled)} title={T.scheduleTask(it.text || T.untitled)} onClick={(e) => void scheduleTask(it, e.currentTarget)}><IconCalendar /></button>
                  <button type="button" className="card-link key-task" title={T.keyTask} aria-label={`${T.keyTask}: ${it.text}`} aria-pressed={day.keyTaskId === it.id} onClick={() => update(d => ({ ...d, keyTaskId: d.keyTaskId === it.id ? undefined : it.id }))}>1</button>
                  {!it.due && <TaskMeta item={it} onChange={change} />}
                  <PartOf up={it.up} choices={weekChoices} onChange={(up) => change({ up, same: undefined })} level={T.levels.week} place="tool" />
                </>}
                age={(it) => (it.since && it.since < date ? T.waitingDays(daysBetween(it.since, date)) : null)}
              />
              {featureOn(settings, 'longTerm') && <FromWeek date={date} week={weekDoc} tasks={day.tasks} onTake={(x) => update((d) => ({ ...d, tasks: [...d.tasks, x] }))} />}
              {unified && <ListedRows items={incoming} inbox={inbox ?? emptyInbox()} update={updateInbox} onGrab={(item, e) => grabTask(item, e, item)}
                onSchedule={(item) => void placeTask(item, suggestedSlot(item), item)} />}
              {!unified && featureOn(settings, 'inbox') && date >= t && <FromLists date={date} tasks={day.tasks} onGrab={(item, from, e) => grabTask(item, e, from)}
                onSchedule={(item, from) => void placeTask(item, suggestedSlot(item), from)} />}
              {featureOn(settings, 'inbox') && <button type="button" className="card-link quiet inbox-pull" onClick={() => setPickInbox(true)}>{T.fromInbox}</button>}
              <InboxPicker open={pickInbox} tasks={day.tasks} onClose={() => setPickInbox(false)}
                onTake={(items) => update((d) => ({ ...d, tasks: [...d.tasks, ...items] }))} />
            </section>
            {settings.views?.day?.notes !== false && <section className="day-notes" aria-labelledby="notes-h">
              <h2 id="notes-h" tabIndex={-1}>{T.notes}</h2>
              <ProseArea className="notes-area" aria-labelledby="notes-h" value={day.notes}
                placeholder={T.notesPh}
                onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))} />
            </section>}
          </section>
          {settings.views?.day?.metrics !== false && <MetricsBox day={day} date={date} defs={settings.metrics.filter(m => !m.archived)} update={update} />}
        </div>

        <section className="panel plan page-right" aria-labelledby="plan-h" data-tour="grid" data-anim>
          <div className="plan-head">
            <h2 id="plan-h">{T.timeBlocks}</h2>
            <button type="button" className="btn ghost tpl-btn" onClick={() => setTplOpen(true)}><IconTemplate />{T.tplButton}</button>
            {canDraft && (
              <button ref={draftTrigger} type="button" className="btn ghost draft-btn" onClick={() => setDraftOpen(true)}>{T.draftButton}</button>
            )}
            <div className="plan-summary">
              <div className="plan-totals num" aria-label={T.plannedInColumn}>
                <span>{T.deep} <b>{duration(totals.deep)}</b></span>
                <span>{T.shallow} <b>{duration(totals.shallow)}</b></span>
                <button type="button" className="day-free" ref={gapTrigger} aria-haspopup="dialog"
                  onClick={() => setGapsOpen(true)}>
                  {T.open} <b>{duration(freeMinutes)}</b><IconRight />
                </button>
              </div>
              <details className="plan-guide">
                <summary>{T.dayGuide}<IconRight /></summary>
                <div className="plan-guide-body">
                  <p className="meta plan-actual-help">{T.planActualHelp}</p>
                  {(kindsOnScreen.length > 0 || actual.length > 0) && (
                    <div className="legend" aria-label={T.kindsOfBlock}>
                      {kindsOnScreen.map(k => <span key={k}><i style={kindSwatch(k)} />{T.kinds[k].name}
                        {totals[k] > 0 && <b className="num">{duration(totals[k])}</b>}</span>)}
                      {actual.length > 0 && <span><i className="lg-actual" />{T.actualLegend}</span>}
                    </div>
                  )}
                </div>
              </details>
            </div>
            {day.columns.length > 1 && (
              <div className="phone-only">
                <Segmented className="sm" role="group" aria-label={T.column}>
                  {day.columns.map((_, i) => (
                    <button key={i} type="button" aria-pressed={i === day.columns.length - 1 ? shownCol < 0 || shownCol === i : shownCol === i}
                      onClick={() => setShownCol(i === day.columns.length - 1 ? -1 : i)}>
                      {i === 0 ? T.plan : T.revShort(i)}
                    </button>
                  ))}
                </Segmented>
              </div>
            )}
            {isToday && (day.focus?.active
              ? <a className="card-link" href="/focus" onClick={onLinkClick}>{T.openFocus}</a>
              : <FocusCurrentBlock blocks={col.blocks} minutes={settingsFocus(settings).focusMin} />)}
            {canStart && <button type="button" className="btn" title={T.starterDay.about} onClick={beginWithStarter}><IconTemplate />{T.starterDay.offer}</button>}
            {suggested && <button type="button" className="btn" onClick={() => applyTpl(suggested)}><IconTemplate />{T.tplApplyNamed(suggested.name)}</button>}
            {uncovered.length > 0 && date >= t && <button type="button" className="btn" onClick={blockOutAll}><IconCalendar />{T.calBlockOut(uncovered.length)}</button>}
            {day.columns.length > 1 && (
              <button type="button" className="card-link hide-phone" style={{ fontWeight: 400 }}
                onClick={() => setCols(undoRevision)}>{T.undoRevision}</button>
            )}
            {flash && <span className="stamp flash" role="status" key={flash}>{flash}</span>}
          </div>
          {date >= t && <CapacityNote scope="day" id={date} from={date} planned={minutesOfKind(day, 'deep')} thisOne={isToday} />}
          {allDayEvents.length > 0 && (
            <div className="all-day" aria-label={T.allDay}>
              <span className="lbl">{T.allDay}</span>
              {allDayEvents.map((e, k) => <span key={k} className="chip">{e.title}</span>)}
            </div>
          )}
          <TimeGrid day={day} pixelsPerMinute={pixelsPerMinute} scaleRef={scaleRef} range={[r0, r1]} isToday={isToday} onColumns={setCols} onOpen={setOpenId} onChange={patchBlock} shownCol={shownCol}
            focusAt={focusAt} fitFocusAt={fitFocusAt} focusKey={date} sessions={actual} drifts={driftKinds}
            preview={drag?.slot ? { ...drag.slot, label: drag.item.text } : null} events={timedEvents} buffer={settings.appointmentBuffer ?? 0} onEvent={blockOutEvent} />
        </section>
      </div>

      {gapsOpen && <OpenTime day={day} date={date} isToday={isToday} triggerRef={gapTrigger} gaps={gaps}
          candidates={canDraft ? eligibleDraftTasks.filter(ref => ref.list === 'day' || featureOn(settings, 'inbox')) : []}
          allTasks={allDraftTasks} calendarStatus={calendarStatus} retry={refreshCalendars}
          onClose={() => setGapsOpen(false)}
          onBlank={gap => {
            setGapsOpen(false);
            addBlock(undefined, gapTrigger.current ?? undefined, {
              start: gap.start, end: Math.min(gap.end, gap.start + (settings.defaultBlockMinutes ?? 60)),
            });
          }}
          onTask={block => {
            setGapsOpen(false);
            openDraft(block, gapTrigger.current ?? undefined);
          }} />}

      <BlockEditor
        triggerRef={draft ? addTrigger : undefined}
        noFreeSlot={!!openBlock && openBlock.id === noGapId}
        date={date} day={day} block={openBlock} min={floor} max={r1}
        subjects={settings.subjects} repeatDays={draft ? draftDays : repeatOf?.days ?? []} onRepeat={date >= t ? (draft ? setDraftDays : setRepeat) : undefined}
        repeatEvery={draft ? draftEvery : repeatOf?.every ?? 1} repeatSince={repeatOf?.since} exceptions={settings.exceptions}
        onRepeatEvery={draft ? setDraftEvery : repeatOf ? (n) => updateSettings((s) => ({
          ...s, schedule: (s.schedule ?? []).map(r => r.id === repeatOf.id ? changeFrequency(r, n, date) : r),
        })) : undefined}
        repeatUntil={draft ? draftUntil : repeatOf?.until}
        onRepeatUntil={draft ? setDraftUntil : repeatOf ? (until) => updateSettings((s) => ({
          ...s, schedule: (s.schedule ?? []).map(r => r.id === repeatOf.id ? { ...r, until } : r),
        })) : undefined}
        onChange={(p) => draft ? setDraft({ ...draft, ...p }) : openBlock && patchBlock(openBlock.id, p)}
        onSave={draft ? () => saveNewBlock(draft) : undefined}
        drift={openDrift} onDrift={driftAct}
        onDelete={() => {
          if (openBlock && !draft) deleteBlock(openBlock);
          dismissEditor();
        }}
        onSplit={!draft && openBlock ? (at) => splitOpenBlock(openBlock, at) : undefined}
        onInsertBreak={!draft && openBlock ? insertBreakBetween : undefined}
        onClose={draft ? dismissEditor : closeEditor}
      />
      <TemplatesDialog
        open={tplOpen} date={date} templates={templates} column={col} floor={floor} isOff={(t) => isExcepted(settings.exceptions, date, t.id)} canSave={col.blocks.length > 0} weekday={weekday}
        onApply={applyTpl} onClose={() => setTplOpen(false)}
        onSave={(name, days) => {
          updateSettings((s) => ({ ...s, templates: [...(s.templates ?? []), templateFromBlocks(name, days, col.blocks)] }));
          setTplOpen(false);
        }}
      />
      {draftOpen !== null && (
        <Suspense fallback={<ScreenLoading />}>
          <ScheduleDraftDialog
            open={draftOpen}
            date={date}
            from={draftAt}
            dayEnd={r1}
            blocks={col.blocks}
            eligibleTasks={eligibleDraftTasks}
            allTasks={allDraftTasks}
            events={timedEvents}
            settings={settings}
            atColumnLimit={day.columns.length >= MAX_COLUMNS}
            calendarStatus={calendarStatus}
            onRetryCalendar={refreshCalendars}
            triggerRef={draftTrigger}
            onApply={applyDraft}
            onClose={() => setDraftOpen(false)}
          />
        </Suspense>
      )}
      {drag && <div className="drag-chip" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 10}px)` }} aria-hidden="true">{drag.item.text}</div>}
      <ReviseDialog
        triggerRef={reviseTrigger}
        open={revising} defaultAt={reviseDefault} min={floor + 15} max={r1}
        remaining={MAX_COLUMNS - day.columns.length - 1}
        blocks={col.blocks}
        onClose={() => setRevising(false)}
        preview={(at) => {
          const r = revise(day.columns, at, 'shift', r1);
          return { moved: r.moved, leftover: r.leftover.filter(b => !sourceDayTask(b, day, date)).length };
        }}
        onConfirm={(at, mode, resumeNote) => {
          // what no longer fits in the day comes back as tasks, with the time it needed, so nothing is lost
          update((d) => {
            const cols = resumeNote === undefined ? d.columns : d.columns.map((c, idx) => idx !== d.columns.length - 1 ? c : {
              ...c,
              blocks: c.blocks.map((b) => {
                if (!(b.start < at && b.end > at)) return b;
                const trimmed = resumeNote.trim();
                if (!trimmed) { const { resumeNote: _, ...rest } = b; return rest; }
                return { ...b, resumeNote: trimmed };
              }),
            });
            const r = revise(cols, at, mode, r1);
            const back = r.leftover.filter(b => !sourceDayTask(b, d, date)).map((b) => ({ id: uid(), text: b.label || T.untitledBlock, done: false, estimate: b.end - b.start }));
            return { ...d, columns: r.cols, tasks: [...d.tasks, ...back] };
          });
          setRevising(false); setShownCol(-1);
        }}
      />
    </div>
  );
}
