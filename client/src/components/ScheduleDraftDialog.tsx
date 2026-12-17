import { useEffect, useMemo, useState, type RefObject } from 'react';
import { OverlayDialog } from './OverlayDialog';
import { clock, duration, nowMinutes, today } from '../lib/dates';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import type { BusyCalendarEvent } from '../lib/layout';
import { activeColumn, emptyDay, type Block, type DayDoc, type Item } from '../lib/model';
import { restoreDraft } from '../lib/useDoc';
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

export const DEFAULT_DRAFT_OPTIONS: ScheduleDraftOptions = {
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
  revise: (day: DayDoc) => DayDoc,
): Promise<DraftWrite> {
  const key = `day:${date}`;
  await refresh();
  const doc = await api.get<DayDoc>(key);
  const day = doc.value ?? emptyDay();
  const next = revise(day);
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

export function applyReviewedDraft(
  day: DayDoc,
  { input, plan, estimates }: DraftReview,
  inboxItems: readonly Item[],
): DayDoc {
  if (day.shutdown.done || input.date < today()) return day;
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
      && p.kind === next.kind && p.block.label === next.block.label && p.block.subject === next.block.subject;
  });
  return unchanged ? applyScheduleDraft(day, fresh, at) : day;
}

type TimelineRow =
  | { kind: 'fixed'; key: string; start: number; end: number; block: Block }
  | { kind: 'placed'; key: string; start: number; end: number; placement: DraftPlacement };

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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => (initialSelectedIds ? new Set(initialSelectedIds) : new Set(eligibleTasks.map((t) => t.task.id))),
  );
  const [estimateOverrides, setEstimateOverrides] = useState<Record<string, string>>({});
  const [applying, setApplying] = useState(false);
  const [applyNotice, setApplyNotice] = useState<'changed' | 'failed' | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedIds(initialSelectedIds ? new Set(initialSelectedIds) : new Set(eligibleTasks.map((t) => t.task.id)));
      setEstimateOverrides({});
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
        options: DEFAULT_DRAFT_OPTIONS,
      }),
    [date, from, dayEnd, blocks, selectedTasks, allTasks, events, settings],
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

  const toggleTask = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const reasonText = (u: DraftUnplaced) => {
    switch (u.reason) {
      case 'no-estimate':
        return T.draftReasonNoEstimate;
      case 'blocked':
        return T.draftReasonBlocked;
      case 'prereq-unplaced':
        return T.draftReasonPrereqUnplaced;
      case 'too-long':
        return T.draftReasonTooLong(duration(u.required ?? 0), duration(u.largestGap ?? 0));
      case 'past-closing':
        return T.draftReasonPastClosing;
      case 'already-scheduled':
        return T.draftReasonAlreadyScheduled;
    }
  };

  const windowLine = T.draftWindow(clock(plan.windowStart), clock(plan.windowEnd), plan.reserveMinutes);
  const summaryLine = T.draftSummary(
    plan.placed.length,
    plan.unplaced.length,
    plan.finish != null ? clock(plan.finish) : null,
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
        <span className="muted num" data-testid="draft-window">
          {windowLine}
        </span>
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
              const overrideVal = estimateOverrides[ref.task.id];
              const est = overrideVal && Number(overrideVal) > 0 ? Number(overrideVal) : ref.task.estimate;
              return (
                <label className="draft-task-row" key={ref.task.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={applying}
                    onChange={() => toggleTask(ref.task.id)}
                  />
                  <span className="draft-task-text">{ref.task.text}</span>
                  {est ? <small className="muted num">{duration(est)}</small> : null}
                </label>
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
          <div className="tpl-list" data-testid="draft-blocks">
            {timeline.map((row) =>
              row.kind === 'fixed' ? (
                <div className="tpl-row draft-fixed" key={row.key} data-draft-kind="fixed">
                  <span>
                    <b className="muted">{row.block.label || T.untitledBlock}</b>
                    <small className="muted num">
                      {clock(row.start)}–{clock(row.end)}
                    </small>
                  </span>
                  <small className="muted">{T.draftFixed}</small>
                </div>
              ) : (
                <div className="tpl-row" key={row.key} data-draft-kind="placed">
                  <span>
                    <b>{row.placement.block.label || T.untitledBlock}</b>
                    <small className="muted num">
                      {clock(row.start)}–{clock(row.end)}
                    </small>
                  </span>
                  <small className="muted">{T.kinds[row.placement.kind].name}</small>
                </div>
              ),
            )}
          </div>
        )}
      </section>

      {plan.unplaced.length > 0 && (
        <section className="draft-section" aria-label={T.draftUnplacedHeading}>
          <h3 className="draft-heading">{T.draftUnplacedHeading}</h3>
          <div className="tpl-list" data-testid="draft-unplaced">
            {plan.unplaced.map((u) => (
              <div className="tpl-row" key={u.task.id} data-reason={u.reason}>
                <span>
                  <b>{u.task.text}</b>
                  <small className="muted">{reasonText(u)}</small>
                </span>
                {u.reason === 'no-estimate' && (
                  <input
                    type="number"
                    className="input draft-min-input num"
                    min={15}
                    step={15}
                    inputMode="numeric"
                    placeholder={T.draftMinutesPh}
                    aria-label={T.draftEstimateLabel(u.task.text)}
                    value={estimateOverrides[u.task.id] ?? ''}
                    disabled={applying}
                    onChange={(e) =>
                      setEstimateOverrides((prev) => ({ ...prev, [u.task.id]: e.target.value }))
                    }
                  />
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </OverlayDialog>
  );
}
