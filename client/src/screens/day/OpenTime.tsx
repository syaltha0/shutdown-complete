import { useState, type RefObject } from 'react';
import { IconCaret, IconPlus, IconRight } from '../../components/Icons';
import { OverlayDialog } from '../../components/OverlayDialog';
import { clock, duration } from '../../lib/dates';
import { ceilDraftStep, draftTaskBlock, openingTasks, tasksThatFit, type DraftTaskRef } from '../../lib/draftEligibility';
import { useT } from '../../lib/i18n';
import type { Interval } from '../../lib/layout';
import { effectivePlan, type Block, type DayDoc, type Item } from '../../lib/model';
import { useDayClock } from '../TimeGrid';

export default function OpenTime({ date, day, isToday, gaps, candidates, allTasks, calendarStatus, retry,
  triggerRef, onBlank, onTask, onClose }: {
  date: string; day: DayDoc; isToday: boolean; gaps: Interval[];
  candidates: DraftTaskRef[]; allTasks: Item[];
  calendarStatus: 'loading' | 'failed' | 'ready';
  retry: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onBlank: (gap: Interval) => void;
  onTask: (block: Block) => void;
  onClose: () => void;
}) {
  const T = useT();
  const now = useDayClock(isToday, ceilDraftStep) ?? 0;
  const [expanded, setExpanded] = useState<number | null>(null);
  const tasks = openingTasks(date, candidates, allTasks, effectivePlan(day));
  const rows = gaps.map(gap => ({ gap, choices: tasksThatFit(tasks, gap, now) }));
  const hasChoices = rows.some(row => row.choices.length > 0);
  return <OverlayDialog title={T.dayFreeTitle} onClose={onClose} className="day-gaps" triggerRef={triggerRef}>
    {calendarStatus === 'loading' ? <p role="status">{T.draftCalendarLoading}</p>
      : calendarStatus === 'failed' ? <>
        <p role="status">{T.draftCalendarFailed}</p>
        <button type="button" className="btn" onClick={retry}>{T.draftCalendarRetry}</button>
      </> : <>
        <p className="muted">{!rows.length ? T.dayFull : hasChoices ? T.gapTaskHint : T.dayFreeHint}</p>
        {rows.length > 0 && <ul className="gap-list">
          {rows.map(({ gap, choices }) => {
            const label = `${clock(gap.start)}–${clock(gap.end)}`;
            const open = expanded === gap.start && !!choices.length;
            return <li key={gap.start}>
              <div className="gap-row">
                <button type="button" className="gap-blank num" onClick={() => onBlank(gap)}>
                  <span>{label}</span>
                  <span className="muted">{duration(gap.end - gap.start)}</span>
                  <IconPlus /><span className="sr-only">{T.addBlock}</span>
                </button>
                {choices.length > 0 && <button type="button" className="gap-choices" aria-expanded={open}
                  onClick={() => setExpanded(open ? null : gap.start)}>
                  {T.gapMatches(choices.length)}<span className="sr-only"> · {label}</span><IconCaret />
                </button>}
              </div>
              {open && <ul className="gap-matches" aria-label={label}>
                {choices.map(({ ref, start, end }) => <li key={ref.task.id}>
                  <button type="button" className="gap-task" onClick={() => onTask(draftTaskBlock(ref, date, start, end))}>
                    <span>{ref.task.text}
                      <small className="muted num">{clock(start)}–{clock(end)} · {ref.list === 'day' ? T.gapDaySource : T.gapListSource}</small>
                    </span>
                    <span className="num">{duration(ref.task.estimate!)}</span><IconRight />
                  </button>
                </li>)}
              </ul>}
            </li>;
          })}
        </ul>}
      </>}
  </OverlayDialog>;
}
