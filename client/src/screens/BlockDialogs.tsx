import { OverlayDialog } from '../components/OverlayDialog';
import { ProseArea } from '../components/ProseArea';
import { BlockTaskLink } from '../components/TaskBlockLink';
import { FocusLog } from '../components/FocusLog';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { addDays, clock, duration, fmtDay, shortDate } from '../lib/dates';
import { useT } from '../lib/i18n';
import type { Drift } from '../lib/drift';
import { activeColumn, KIND_IDS, type Block, type DayDoc, type ScheduleException } from '../lib/model';
import { canSplitBlock, defaultSplitAt, splitOptions } from '../lib/blockSplit';
import { shiftTouchingBlocks } from '../lib/layout';
import { kindSwatch, type ReviseMode } from './TimeGrid';
import { Segmented } from '../components/Segmented';
import { DayChips } from '../components/TemplatesDialog';
import { RepeatEnd } from '../components/RepeatEnd';
import { repeatPreview } from '../lib/repeat';
import { estimateFor, insights } from '../lib/insights';
import { useRange } from '../lib/useDoc';

function times(min: number, max: number) {
  const out: number[] = [];
  for (let m = Math.ceil(min / 15) * 15; m <= max; m += 15) out.push(m);
  return out;
}

/** Edits one block of the active column. Every change applies at once; Done closes. */
export function BlockEditor({
  onSave, date, day, block, min, max, onChange, onDelete, onSplit, onInsertBreak, onClose, subjects = [],
  repeatDays = [], onRepeat, repeatEvery = 1, onRepeatEvery, repeatSince = date, repeatUntil, onRepeatUntil, exceptions, drift, onDrift, noFreeSlot, triggerRef,
}: {
  onSave?: () => void;
  noFreeSlot?: boolean;
  date: string;
  day: DayDoc;
  block: Block | null;
  min: number;
  max: number;
  onChange: (patch: Partial<Block>) => void;
  onDelete: () => void;
  onSplit?: (at: number) => void;
  onInsertBreak?: (laterBlockId: string) => void;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  /** subjects given before, offered as suggestions */
  subjects?: string[];
  /** the weekdays (Monday = 0) this block comes back on; empty for a one-off */
  repeatDays?: number[];
  onRepeat?: (days: number[]) => void;
  /** every how many weeks the repeat comes (1 or 2) */
  repeatEvery?: number;
  repeatSince?: string;
  /** the last day the repeat comes on, when it has one */
  repeatUntil?: string;
  onRepeatUntil?: (until?: string) => void;
  exceptions?: ScheduleException[];
  onRepeatEvery?: (n: number) => void;
  /** the block's calendar event changed: what happened, and what to do about it (never written to the calendar) */
  drift?: Drift | null;
  onDrift?: (act: 'update' | 'keep' | 'remove') => void;
}) {
  const T = useT();
  const kind = block ? T.kinds[block.kind] : null;
  const repeatId = block?.repeatId;
  const preview = useMemo(() => repeatDays.length ? repeatPreview({
    id: repeatId ?? '', days: repeatDays, every: repeatEvery, since: repeatSince, until: repeatUntil,
  }, date, exceptions) : null, [date, exceptions, repeatDays, repeatEvery, repeatSince, repeatUntil, repeatId]);
  const previewRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = previewRef.current;
    if (el?.parentElement?.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest' });
  }, [preview]);
  const canSplit = !!block && !!onSplit && canSplitBlock(block);
  const splitChoices = canSplit ? splitOptions(block) : [];
  const defaultAt = canSplit ? defaultSplitAt(block) : null;
  const [splitAt, setSplitAt] = useState<number | null>(defaultAt);
  useEffect(() => { setSplitAt(defaultAt); }, [block?.id, block?.start, block?.end, defaultAt]);
  const effectiveSplitAt = splitAt !== null && splitChoices.includes(splitAt) ? splitAt : (defaultAt ?? splitChoices[0]);
  const colBlocks = day ? activeColumn(day).blocks : [];
  const topicOf = (b: Block) => (b.subject?.trim() || b.label.trim()).toLowerCase();
  const touchingLater = block && onInsertBreak && block.kind === 'deep'
    ? (() => {
        const t = topicOf(block);
        const diffTopic = (o: Block) => { const ot = topicOf(o); return (t !== '' || ot !== '') && t !== ot; };
        const next = colBlocks.find((b) => b.id !== block.id && b.kind === 'deep' && b.start === block.end && diffTopic(b));
        if (next) return next;
        const prev = colBlocks.find((b) => b.id !== block.id && b.kind === 'deep' && b.end === block.start && diffTopic(b));
        return prev ? block : null;
      })()
    : null;
  const breakFits = touchingLater ? shiftTouchingBlocks(colBlocks, touchingLater.id, 15, max).ok : false;
  return (
    block && kind && <OverlayDialog className="sheet block-editor-sheet" labelledBy="be-title"
      title={onSave ? T.newBlock : T.editBlock} onClose={onClose} triggerRef={triggerRef}
      form={{ onSubmit: event => { event.preventDefault(); (onSave ?? onClose)(); } }}
      footer={<>
          {!onSave && <button type="button" className="btn danger" onClick={onDelete}>{T.deleteBlock}</button>}
          <div className="right">{onSave && <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>}<button type="submit" className="btn primary">{onSave ? T.saveBlock : T.done}</button></div>
        </>}>
        {drift && onDrift && <DriftNote drift={drift} onAct={onDrift} />}
        {day && activeColumn(day).blocks.filter(b => b.id !== block.id && b.start < block.end && b.end > block.start).map(b => <p className="meta" role="status" key={b.id}>{T.blockOverlap(b.label || T.untitledBlock)}</p>)}
        <FocusLog day={day} date={date} block={block} />
        <BlockTaskLink block={block} day={day} date={date} />
        <div className="field">
          <label htmlFor="be-label">{T.whatFor}</label>
          <input id="be-label" className="input" data-overlay-focus value={block.label} placeholder={T.labelPh}
            onChange={(e) => onChange({ label: e.target.value, taskLabelCustom: true })} />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="be-start">{T.starts}</label>
            <select id="be-start" className="input num" value={block.start}
              onChange={(e) => { const s = Number(e.target.value); onChange({ start: s, end: Math.max(block.end, s + 15) }); }}>
              {times(min, max - 15).map((m) => <option key={m} value={m}>{clock(m)}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="be-end">{T.ends}</label>
            <select id="be-end" className="input num" value={block.end} onChange={(e) => onChange({ end: Number(e.target.value) })}>
              {times(block.start + 15, max).map((m) => <option key={m} value={m}>{clock(m)}</option>)}
            </select>
          </div>
        </div>
        {noFreeSlot && <p className="meta" role="status">{T.blockNoFreeSlot}</p>}
        <EstimateHint date={date} block={block} max={max} onChange={onChange} />
        {canSplit && splitChoices.length > 0 && (
          <div className="field">
            <label htmlFor="be-split-at">{T.splitBlockAt}</label>
            <div className="row2">
              <select id="be-split-at" className="input num" value={effectiveSplitAt} onChange={(e) => setSplitAt(Number(e.target.value))}>
                {splitChoices.map((m) => <option key={m} value={m}>{clock(m)}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => onSplit!(effectiveSplitAt)}>{T.splitBlock}</button>
            </div>
          </div>
        )}
        {touchingLater && (
          <div className="field">
            <button type="button" className="btn" disabled={!breakFits} onClick={() => onInsertBreak!(touchingLater.id)}>{T.insertBreakBetween}</button>
            {!breakFits && <span className="kind-hint">{T.insertBreakNoRoom}</span>}
          </div>
        )}
        <div className="field">
          <span className="label" id="be-kind">{T.kind}</span>
          <div className="kind-pick" role="group" aria-labelledby="be-kind">
            {KIND_IDS.map((k) => (
              <button key={k} type="button" aria-pressed={block.kind === k} onClick={() => onChange({ kind: k })}>
                <i style={kindSwatch(k)} />{T.kinds[k].name}
              </button>
            ))}
          </div>
          <span className="kind-hint">{kind.hint}</span>
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="be-subject">{T.subject}</label>
            <input id="be-subject" className="input" list="be-subjects" value={block.subject ?? ''} placeholder={T.subjectPh}
              onChange={(e) => onChange({ subject: e.target.value || undefined })} />
            <datalist id="be-subjects">{subjects.map((x) => <option key={x} value={x} />)}</datalist>
          </div>
        </div>
        {onRepeat && (
          <div className="field be-repeat">
            <span className="label" id="be-repeat">{T.repeatWeekly}</span>
            <DayChips days={repeatDays} onChange={onRepeat} label={T.repeatWeekly} />
            {repeatDays.length > 0 && onRepeatEvery && (
              <Segmented className="sm" role="group" aria-label={T.repeatEveryLabel}>
                <button type="button" aria-pressed={repeatEvery <= 1} onClick={() => onRepeatEvery(1)}>{T.everyWeek}</button>
                <button type="button" aria-pressed={repeatEvery === 2} onClick={() => onRepeatEvery(2)}>{T.everyOtherWeek}</button>
              </Segmented>
            )}
            {repeatDays.length > 0 && onRepeatUntil && <RepeatEnd key={block.id} value={repeatUntil}
              min={repeatUntil && repeatUntil < date ? repeatSince : date} onChange={onRepeatUntil} />}
            {preview ? <div className="repeat-preview" ref={previewRef} role="status" aria-atomic="true">
              {preview.dates.length > 0 && <span className="kind-hint">{T.repeatNext}</span>}
              {!preview.dates.length && !preview.skipped && <span className="kind-hint">{T.repeatOver}</span>}
              <div className="repeat-dates num">{preview.dates.map(d => <time dateTime={d} key={d}>
                {fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== date.slice(0, 4) ? { year: 'numeric' } : {}) })}
              </time>)}</div>
              {preview.skipped && <span className="kind-hint">{T.repeatSkipped(shortDate(preview.skipped.date), preview.skipped.label)}</span>}
              {!onSave && <span className="kind-hint">{T.repeatChanges}</span>}
            </div> : <span className="kind-hint">{T.repeatNone}</span>}
          </div>
        )}
        <div className="field">
          <label htmlFor="be-note">{T.note}</label>
          <ProseArea id="be-note" className="input" rows={2} value={block.note}
            placeholder={block.kind === 'overflow' ? T.notePhOverflow : T.notePh}
            onChange={(e) => onChange({ note: e.target.value })} />
        </div>
    </OverlayDialog>
  );
}

/** What the calendar did to the event behind a block, with the two ways forward. */
function DriftNote({ drift, onAct }: { drift: Drift; onAct: (act: 'update' | 'keep' | 'remove') => void }) {
  const T = useT();
  const title = drift.block.label || T.untitledBlock;
  const span = (x: { start: number; end: number }) => `${clock(x.start)}–${clock(x.end)}`;
  const now = drift.now && (drift.now.date === drift.was.date ? span(drift.now) : `${shortDate(drift.now.date)} ${span(drift.now)}`);
  return (
    <div className="drift-note" role="group" aria-label={T.calDrift.mark}>
      <p role="status">{drift.kind === 'moved' && now ? T.calDrift.moved(title, span(drift.was), now) : `${title}: ${T.calDrift.gone}`}</p>
      <div className="drift-acts">
        {drift.kind === 'moved'
          ? <>
              <button type="button" className="btn" onClick={() => onAct('update')}>{T.calDrift.update}</button>
              <button type="button" className="btn" onClick={() => onAct('keep')}>{T.calDrift.keep}</button>
            </>
          : <>
              <button type="button" className="btn" onClick={() => onAct('remove')}>{T.calDrift.remove}</button>
              <button type="button" className="btn" onClick={() => onAct('keep')}>{T.calDrift.keepGone}</button>
            </>}
      </div>
    </div>
  );
}

/** The move when the day breaks: cross out the rest and redraw from now in the next column. */
export function ReviseDialog({
  open, defaultAt, min, max, remaining, blocks, onConfirm, onClose, preview, triggerRef,
}: {
  open: boolean;
  defaultAt: number;
  min: number;
  max: number;
  remaining: number; // columns left after this one
  blocks?: Block[];
  onConfirm: (at: number, mode: ReviseMode, resumeNote?: string) => void;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  /** what pushing the rest later would do from a time: blocks moved, blocks that no longer fit */
  preview?: (at: number) => { moved: number; leftover: number };
}) {
  const T = useT();
  const [at, setAt] = useState(defaultAt);
  const [mode, setMode] = useState<ReviseMode>('cut');
  const underWay = blocks?.find((b) => b.start < at && b.end > at) ?? null;
  const [resumeNote, setResumeNote] = useState('');
  useEffect(() => { if (open) { setAt(defaultAt); setMode('cut'); } }, [open, defaultAt]);
  useEffect(() => { if (open) setResumeNote(underWay?.resumeNote ?? ''); }, [open, underWay?.id]);
  const p = mode === 'shift' && preview ? preview(at) : null;
  return (
    <OverlayDialog open={open} className="sheet" labelledBy="rv-title" title={T.reviseTitle} onClose={onClose} triggerRef={triggerRef}
      form={{ onSubmit: event => { event.preventDefault(); onConfirm(at, mode, underWay ? resumeNote : undefined); } }}
      footer={<>
          <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
          <div className="right"><button type="submit" className="btn primary">{T.reviseFrom(clock(at))}</button></div>
        </>}>
        <p className="muted">
          {T.reviseBody}
          {T.columnsLeft(remaining)}
        </p>
        <div className="field">
          <label htmlFor="rv-at">{T.redrawFromLabel}</label>
          <select id="rv-at" className="input num" data-overlay-focus value={at} onChange={(e) => setAt(Number(e.target.value))}>
            {times(min, max - 15).map((m) => <option key={m} value={m}>{clock(m)}</option>)}
          </select>
        </div>
        {underWay && (
          <div className="field">
            <label htmlFor="rv-resume">{T.resumeNoteLabel}</label>
            <input id="rv-resume" className="input" type="text" data-resume-note value={resumeNote} onChange={(e) => setResumeNote(e.target.value)} placeholder={T.resumeNotePh} />
          </div>
        )}
        <div className="field">
          <span className="label" id="rv-mode">{T.reviseRest}</span>
          <Segmented role="group" aria-labelledby="rv-mode">
            {(['cut', 'shift', 'none'] as ReviseMode[]).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{T.reviseModes[m]}</button>
            ))}
          </Segmented>
          <span className="kind-hint">{T.reviseModeHint[mode]}</span>
          {p && <span className="kind-hint num">{T.shiftPreview(p.moved, p.leftover)}</span>}
        </div>
    </OverlayDialog>
  );
}

/** How long blocks like this one really ran over the last eight weeks. Mounted only while the editor is open, so
 * the Day page does not fetch those weeks until someone edits a block. */
function EstimateHint({ date, block, max, onChange }: { date: string; block: Block; max: number; onChange: (p: Partial<Block>) => void }) {
  const T = useT();
  const { docs } = useRange<DayDoc>(`day:${addDays(date, -56)}`, `day:${addDays(date, -1)}`);
  const estimate = docs ? estimateFor(insights(docs.values()), block) : null;
  // what the block can really grow to before the end of the grid; offered only when that is longer than now
  const end = estimate ? Math.min(max, block.start + estimate.suggested) : 0;
  if (!estimate || end <= block.end) return null;
  return (
    <p className="est-hint">
      {T.estHint(Math.round((estimate.ratio - 1) * 100), estimate.n)}{' '}
      <button type="button" className="card-link" onClick={() => onChange({ end })}>{T.estApply(duration(end - block.start))}</button>
    </p>
  );
}
