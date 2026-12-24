import { useEffect, useMemo, useState, type RefObject } from 'react';
import { OverlayDialog } from './OverlayDialog';
import { IconRight } from './Icons';
import { addDays, clock, clockText, duration, nowMinutes, numericDate, today } from '../lib/dates';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import type { BusyCalendarEvent } from '../lib/layout';
import { activeColumn, emptyDay, type Block, type DayDoc, type InboxDoc, type Item } from '../lib/model';
import { refreshSavedDoc, restoreDraft } from '../lib/useDoc';
import {
  applyScheduleDraft,
  draftRevisionPoint,
  planScheduleDraft,
  type DraftPlacement,
  type DraftSettings,
  type DraftTaskRef,
  type DraftUnplaced,
  type ScheduleDraftOptions,
  type ScheduleDraftPlan,
  type ScheduleDraftInput,
} from '../lib/scheduleDraft';

const DEFAULT_DRAFT_OPTIONS: ScheduleDraftOptions = {
  useCalibration: false,
  applyReserve: true,
  deepThreshold: 45,
  keepExisting: true,
};

type DraftWrite = { status: 'saved' | 'changed' | 'failed'; day: DayDoc };
export type DraftReview = {
  input: ScheduleDraftInput;
  plan: ScheduleDraftPlan;
  estimates: Readonly<Record<string, string>>;
};

/** A reviewed revision uses the same compare-and-swap save as restoring a reviewed document. */
export async function updateDraftDay(
  date: string,
  refresh: () => Promise<unknown>,
  revise: (day: DayDoc) => DayDoc | Promise<DayDoc>,
): Promise<DraftWrite> {
  const key = `day:${date}`;
  await refresh();
  const doc = await api.get<DayDoc>(key);
  const day = doc.value ?? emptyDay();
  const next = await revise(day);
  if (next === day) {
    await refresh();
    return { status: 'changed', day };
  }
  const status = await restoreDraft(key, next, doc.version);
  if (status === 'changed') {
    await refresh();
    return { status, day: (await api.get<DayDoc>(key)).value ?? emptyDay() };
  }
  return { status, day: status === 'saved' ? next : day };
}

export async function applyReviewedDraft(
  day: DayDoc,
  { input, plan, estimates }: DraftReview,
): Promise<DayDoc> {
  if (day.shutdown.done || input.date < today()) return day;
  const needsInbox = input.tasks.some(ref => ref.list === 'inbox') || day.tasks.some(task => task.after?.length);
  const inboxItems = needsInbox ? (await refreshSavedDoc<InboxDoc>('inbox'))?.items ?? [] : [];
  const column = activeColumn(day);
  const at = draftRevisionPoint(input.date, today(), nowMinutes(), column, input.settings);
  const tasks = input.tasks.flatMap((ref) => {
    const task = (ref.list === 'day' ? day.tasks : inboxItems).find((item) => item.id === ref.task.id);
    if (!task) return [];
    const estimate = Number(estimates[task.id]);
    return [{ ...ref, task: Number.isFinite(estimate) && estimate > 0 ? { ...task, estimate } : task }];
  });
  const fresh = planScheduleDraft({ ...input, from: at, blocks: column.blocks, tasks, allTasks: [...day.tasks, ...inboxItems] });
  const unchanged = fresh.placed.length === plan.placed.length && plan.placed.every((p, i) => {
    const next = fresh.placed[i];
    return p.task.id === next.task.id && p.list === next.list && p.start === next.start && p.end === next.end
      && p.task.due === next.task.due && p.task.dueTime === next.task.dueTime && p.task.start === next.task.start
      && !!p.task.waiting === !!next.task.waiting && !!p.task.someday === !!next.task.someday
      && p.kind === next.kind && p.block.label === next.block.label && p.block.subject === next.block.subject;
  });
  return unchanged ? applyScheduleDraft(day, fresh, at) : day;
}

type TimelineRow =
  | { kind: 'fixed'; key: string; start: number; end: number; block: Block }
  | { kind: 'placed'; key: string; start: number; end: number; placement: DraftPlacement };

function DraftWindow({ plan, ready }: { plan: ScheduleDraftPlan; ready: boolean }) {
  const T = useT();
  const { windowStart, windowEnd, reserveMinutes, openings, placed } = plan;
  const span = windowEnd - windowStart;
  const windowLine = <span className="muted num" data-testid="draft-window">
    {T.draftWindow(clock(windowStart), clock(windowEnd), reserveMinutes)}
  </span>;
  if (!ready || span <= 0) return windowLine;
  const free = openings.reduce((sum, gap) => sum + gap.end - gap.start, 0);
  const proposed = placed.reduce((sum, block) => sum + block.duration, 0);
  const position = ({ start, end }: { start: number; end: number }) => ({
    left: `${100 * (start - windowStart) / span}%`,
    width: `${100 * (end - start) / span}%`,
  });
  return (
    <details className="draft-capacity num">
      <summary>
        {windowLine}
        <span>{T.draftOpenTime(duration(free))} <IconRight /></span>
        <span className="draft-strip" aria-hidden="true">
          {openings.map(gap => <i key={gap.start} style={position(gap)} />)}
          {placed.map(block => <i className="proposed" key={block.start} style={position(block)} />)}
        </span>
      </summary>
      <div className="draft-key">
        <span>{T.draftProposed} {duration(proposed)}</span>
        <span>{T.draftBusy} {duration(span - proposed - free)}</span>
      </div>
      {openings.length ? <ul aria-label={T.dayFreeTitle}>
        {openings.map(({ start, end }) => <li key={start}>
          <span>{clock(start)}–{clock(end)}</span>
          <span className="muted">{duration(end - start)}</span>
        </li>)}
      </ul> : <p className="muted">{T.dayFull}</p>}
    </details>
  );
}

function heldForLater(task: Item, date: string) {
  return task.waiting || task.someday || (task.start && task.start > date);
}

function DraftDeadline({ task, date, finish }: { task: Item; date: string; finish?: number }) {
  const T = useT();
  if (!task.due || !task.dueTime || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(task.dueTime)) return null;
  const time = clockText(task.dueTime);
  const when = task.due === date ? time : `${numericDate(task.due)} · ${time}`;
  if (finish != null) {
    // A planning day can extend past midnight. Due times use the calendar date.
    const endDate = addDays(date, Math.floor(finish / 1440));
    const [h, m] = task.dueTime.split(':').map(Number);
    const late = finish % 1440 - (h * 60 + m);
    if (endDate > task.due || (endDate === task.due && late > 0)) {
      return <small className="draft-late">{T.draftLate(when, endDate === task.due ? duration(late) : null)}</small>;
    }
  }
  return <small className="muted">{T.tkDue} {when}</small>;
}

export function ScheduleDraftDialog({
  open,
  date,
  from,
  dayEnd,
  blocks,
  eligibleTasks,
  allTasks,
  events,
  settings,
  atColumnLimit,
  calendarStatus,
  onRetryCalendar,
  initialSelectedIds,
  triggerRef,
  onApply,
  onClose,
}: {
  open: boolean;
  date: string;
  from: number;
  dayEnd: number;
  blocks: readonly Block[];
  eligibleTasks: readonly DraftTaskRef[];
  allTasks: readonly Item[];
  events: readonly BusyCalendarEvent[];
  settings: DraftSettings;
  atColumnLimit: boolean;
  calendarStatus: 'ready' | 'loading' | 'failed';
  onRetryCalendar?: () => void;
  initialSelectedIds?: readonly string[];
  triggerRef?: RefObject<HTMLElement | null>;
  onApply: (review: DraftReview) => Promise<DraftWrite['status']>;
  onClose: () => void;
}) {
  const T = useT();
  // A selection made on the Tasks screen is explicit. Only automatic picks skip held work.
  const defaultSelection = () => new Set(initialSelectedIds ??
    eligibleTasks.filter(({ task }) => !heldForLater(task, date)).map(({ task }) => task.id));
  const [selectedIds, setSelectedIds] = useState(defaultSelection);
  const [estimateOverrides, setEstimateOverrides] = useState<Record<string, string>>({});
  const [splitTaskIds, setSplitTaskIds] = useState<Set<string>>(() => new Set());
  const [applying, setApplying] = useState(false);
  const [applyNotice, setApplyNotice] = useState<'changed' | 'failed' | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedIds(defaultSelection());
      setEstimateOverrides({});
      setSplitTaskIds(new Set());
      setApplyNotice(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedTasks = useMemo<DraftTaskRef[]>(() => {
    return eligibleTasks
      .filter((ref) => selectedIds.has(ref.task.id))
      .map((ref) => {
        const raw = estimateOverrides[ref.task.id];
        if (raw == null || raw.trim() === '') return ref;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed <= 0) return ref;
        return { ...ref, task: { ...ref.task, estimate: parsed } };
      });
  }, [eligibleTasks, selectedIds, estimateOverrides]);

  const input = useMemo<ScheduleDraftInput>(
    () => ({
        date,
        from,
        dayEnd,
        blocks,
        tasks: selectedTasks,
        allTasks,
        events,
        settings,
        options: { ...DEFAULT_DRAFT_OPTIONS, splitTaskIds },
      }),
    [date, from, dayEnd, blocks, selectedTasks, allTasks, events, settings, splitTaskIds],
  );
  const plan = useMemo(() => planScheduleDraft(input), [input]);
  const apply = async () => {
    setApplying(true);
    setApplyNotice(null);
    try {
      const status = await onApply({ input, plan, estimates: estimateOverrides });
      if (status !== 'saved') setApplyNotice(status);
    } catch {
      setApplyNotice('failed');
    } finally {
      setApplying(false);
    }
  };

  const timeline = useMemo<TimelineRow[]>(() => {
    const rows: TimelineRow[] = [
      ...plan.fixed.map((block, i) => ({
        kind: 'fixed' as const,
        key: `fixed-${block.id}-${i}`,
        start: block.start,
        end: block.end,
        block,
      })),
      ...plan.placed.map((placement, i) => ({
        kind: 'placed' as const,
        key: `placed-${placement.task.id}-${i}`,
        start: placement.start,
        end: placement.end,
        placement,
      })),
    ];
    rows.sort((a, b) => a.start - b.start || a.end - b.end || (a.kind === 'fixed' ? -1 : 1));
    return rows;
  }, [plan.fixed, plan.placed]);

  const toggle = (prev: Set<string>, id: string) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const unplacedById = new Map(plan.unplaced.map(u => [u.task.id, u]));
  // Placements are chronological, so each later part replaces the previous finish.
  const finishes = new Map(plan.placed.map(p => [p.task.id, p.end]));
  const reasonText = (u: DraftUnplaced) => {
    switch (u.reason) {
      case 'no-estimate':
        return T.draftReasonNoEstimate;
      case 'blocked':
        return T.draftReasonBlocked;
      case 'prereq-unplaced':
        return T.draftReasonPrereqUnplaced;
      case 'too-long':
        return T.draftReasonTooLong(duration(u.largestGap ?? 0));
      case 'past-closing':
        return T.draftReasonPastClosing;
      case 'already-scheduled':
        return T.draftReasonAlreadyScheduled;
    }
  };

  const summaryLine = T.draftSummary(
    finishes.size,
    plan.unplaced.length,
    plan.finish != null ? clock(plan.finish) : null,
    plan.placed.length,
  );

  return (
    <OverlayDialog
      open={open}
      busy={applying}
      className="sheet draft-sheet"
      labelledBy="draft-title"
      focusTitle
      title={T.draftTitle}
      triggerRef={triggerRef}
      onClose={() => { if (!applying) onClose(); }}
      footer={
        <>
          <button type="button" className="btn" disabled={applying} onClick={onClose}>
            {T.cancel}
          </button>
          <div className="right">
            <button
              type="button"
              className="btn primary"
              disabled={applying || calendarStatus !== 'ready' || plan.placed.length === 0 || atColumnLimit}
              onClick={() => { void apply(); }}
            >
              {T.draftApply}
            </button>
          </div>
        </>
      }
    >
      <div className="draft-meta">
        <DraftWindow plan={plan} ready={calendarStatus === 'ready'} />
        <p className="draft-summary num" data-testid="draft-summary" role="status" aria-live="polite" aria-atomic="true">
          {summaryLine}
        </p>
        {atColumnLimit && <p className="muted">{T.draftColumnLimit}</p>}
        {applying && <p role="status">{T.draftApplying}</p>}
        {calendarStatus === 'loading' && <p role="status">{T.draftCalendarLoading}</p>}
        {calendarStatus === 'failed' && (
          <div className="draft-status-row" role="status">
            <span>{T.draftCalendarFailed}</span>
            {onRetryCalendar && (
              <button type="button" className="btn" disabled={applying} onClick={onRetryCalendar}>
                {T.draftCalendarRetry}
              </button>
            )}
          </div>
        )}
        {applyNotice && (
          <div className="draft-status-row" role="status">
            <span>{applyNotice === 'changed' ? T.draftDayChanged : T.draftSaveFailed}</span>
            {applyNotice === 'failed' && (
              <button
                type="button"
                className="btn"
                disabled={applying || calendarStatus !== 'ready' || plan.placed.length === 0 || atColumnLimit}
                onClick={() => { void apply(); }}
              >
                {T.draftRetry}
              </button>
            )}
          </div>
        )}
      </div>

      {eligibleTasks.length > 0 && (
        <section className="draft-section" aria-label={T.draftTasksHeading}>
          <h3 className="draft-heading">{T.draftTasksHeading}</h3>
          <div className="draft-tasks" data-testid="draft-tasks">
            {eligibleTasks.map((ref) => {
              const checked = selectedIds.has(ref.task.id);
              const { task } = ref;
              const issue = unplacedById.get(task.id);
              const split = splitTaskIds.has(task.id);
              const action = split ? T.draftWhole : issue?.splitCount ? T.draftSplit(issue.splitCount) : null;
              return (
                <div className="draft-task-row" key={task.id} data-reason={issue?.reason}>
                  <label>
                    <input type="checkbox" checked={checked} disabled={applying}
                      onChange={() => setSelectedIds(prev => toggle(prev, task.id))} />
                    <span className="draft-task-text">
                      {task.text}
                      {task.waiting && <small className="muted">{T.tkWaiting}</small>}
                      {task.someday && <small className="muted">{T.tkViews.someday}</small>}
                      {task.start && task.start > date && <small className="muted">{T.tkStart} {numericDate(task.start)}</small>}
                      <DraftDeadline task={task} date={date} finish={finishes.get(task.id)} />
                      {issue && <small className="muted">{reasonText(issue)}</small>}
                    </span>
                  </label>
                  {task.estimate ? <small className="muted num">{duration(task.estimate)}</small> : (
                    <input
                      type="number"
                      className="input draft-min-input num"
                      min={1}
                      inputMode="numeric"
                      placeholder={T.draftMinutesPh}
                      aria-label={T.draftEstimateLabel(task.text)}
                      value={estimateOverrides[task.id] ?? ''}
                      disabled={applying || !checked}
                      onChange={(e) => {
                        const value = e.target.value;
                        setEstimateOverrides(prev => ({ ...prev, [task.id]: value }));
                      }}
                    />
                  )}
                  {action && checked && (
                    <button className="draft-split" type="button" disabled={applying}
                      aria-label={`${action} · ${task.text}`}
                      onClick={() => setSplitTaskIds(prev => toggle(prev, task.id))}>
                      {action}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="draft-section" aria-label={T.draftBlocksHeading}>
        <h3 className="draft-heading">{T.draftBlocksHeading}</h3>
        {timeline.length === 0 ? (
          <p className="muted">{T.draftNoBlocks}</p>
        ) : (
          <ol className="draft-timeline" data-testid="draft-blocks">
            {timeline.map(row => {
              const block = row.kind === 'fixed' ? row.block : row.placement.block;
              const part = row.kind === 'placed' && row.placement.part;
              return (
                <li key={row.key} data-draft-kind={row.kind}>
                  <span className="num">{clock(row.start)}–{clock(row.end)}</span>
                  <span>{block.label || T.untitledBlock}
                    <small className="muted">
                      {part && <>{T.draftPart(part.index, part.count)} · </>}
                      {row.kind === 'fixed' ? T.draftFixed : T.kinds[block.kind].name}
                    </small>
                  </span>
                  <small className="muted num">{duration(row.end - row.start)}</small>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </OverlayDialog>
  );
}
