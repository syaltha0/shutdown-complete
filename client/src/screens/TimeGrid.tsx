import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type RefObject } from 'react';
import { dragBlock, type BlockDragMode } from '../lib/blockDrag';
import { offerUndo } from '../lib/undo';
import { layoutBlocks, makeRoom } from '../lib/layout';
import { clock, clockHour, duration, getTimeFormat, minutesOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { IconRepeat } from '../components/Icons';
import { lockSwipe } from '../lib/swipe';
import { MAX_COLUMNS, uid, type Block, type Column, type DayDoc, type FocusSession, type Kind } from '../lib/model';
import { findResumeNote } from '../lib/focus';
import { eventUid, type CalEvent } from '../lib/calendar';
import { Pop } from '../components/Pop';
import { useSettings } from '../App';

const SNAP = 15;
const snap = (m: number) => Math.round(m / SNAP) * SNAP;
const floorSnap = (m: number) => Math.floor(m / SNAP) * SNAP;

type EditDrag = { mode: BlockDragMode; id: string; original: Block; start: number; end: number; moved: boolean; x0: number; y0: number; pointerId: number };
type Drag = { mode: 'create'; anchor: number; start: number; end: number; pointerId: number } | EditDrag;

// Edits replace a column's blocks array, so unchanged columns can reuse their lanes.
const columnLayouts = new WeakMap<Block[], ReturnType<typeof layoutBlocks>>();
function columnLayout(blocks: Block[]) {
  let layout = columnLayouts.get(blocks);
  if (!layout) {
    layout = layoutBlocks(blocks);
    columnLayouts.set(blocks, layout);
  }
  return layout;
}

export function TimeGrid({
  day, range, pixelsPerMinute, scaleRef, isToday, onColumns, onOpen, onChange, shownCol, preview, events = [], buffer = 0, onEvent, focusAt = null, fitFocusAt = null, focusKey, sessions = [], drifts,
}: {
  /** blocks whose calendar event changed since they were made (by block id): marked, and told of when opened */
  drifts?: Map<string, 'moved' | 'gone'>;
  /** the focus sessions done on this day (a past day or today): a thin strip on the edge of the active column, where they ran */
  sessions?: FocusSession[];
  /** a minute to bring into view when the day opens (a whole-day grid is taller than the screen) */
  focusAt?: number | null;
  fitFocusAt?: number | null;
  focusKey?: string;
  /** the linked calendars' timed events of this day, drawn faintly behind the blocks; a click blocks one out */
  events?: CalEvent[];
  /** optional buffer in minutes drawn before and after each calendar event */
  buffer?: number;
  onEvent?: (e: CalEvent, edit?: boolean) => void;
  preview?: { start: number; end: number; label: string } | null;
  day: DayDoc;
  range: [number, number];
  pixelsPerMinute: number;
  /** the scrolling grid, for whoever sizes the hours to it */
  scaleRef?: (el: HTMLElement | null) => void;
  isToday: boolean;
  onColumns: (fn: (cols: Column[]) => Column[]) => void;
  onOpen: (blockId: string) => void;
  onChange: (id: string, times: { start: number; end: number }) => void;
  shownCol: number;
}) {
  const T = useT();
  const { settings } = useSettings();
  const alternating = useMemo(() => new Set(settings.schedule?.filter(rule => rule.every === 2).map(rule => rule.id)), [settings.schedule]);
  const [r0, r1] = range;
  const height = (r1 - r0) * pixelsPerMinute;
  const last = day.columns.length - 1;
  const [drag, setDrag] = useState<Drag | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ y: number; x: number; t: number } | null>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const hoursRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    scaleRef?.(gridRef.current);
    return () => scaleRef?.(null);
  }, [scaleRef]);
  useLayoutEffect(() => {
    const grid = gridRef.current, body = bodyRef.current;
    if (fitFocusAt == null || !grid || !body) return;
    // The fitted grid can change height after notices, the plan header or fonts load.
    const go = () => {
      const offset = body.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop;
      if (grid.clientHeight <= offset) return;
      grid.scrollTop = offset + (fitFocusAt - r0) * pixelsPerMinute - (grid.clientHeight + offset) / 2;
    };
    const observer = new ResizeObserver(go);
    const own = () => observer.disconnect();
    observer.observe(grid);
    go();
    window.addEventListener('wheel', own, { passive: true });
    window.addEventListener('touchstart', own, { passive: true });
    window.addEventListener('keydown', own);
    window.addEventListener('pointerdown', own);
    return () => {
      observer.disconnect();
      window.removeEventListener('wheel', own);
      window.removeEventListener('touchstart', own);
      window.removeEventListener('keydown', own);
      window.removeEventListener('pointerdown', own);
    };
  }, [focusKey, fitFocusAt != null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (fitFocusAt != null || focusAt == null) return;
    let moved = false;
    const own = () => { moved = true; };
    const go = () => {
      if (!moved) focusRef.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
    };
    go();
    const frame = requestAnimationFrame(go), soon = window.setTimeout(go, 400), later = window.setTimeout(go, 1200);
    window.addEventListener('wheel', own, { passive: true }); window.addEventListener('touchstart', own, { passive: true }); window.addEventListener('keydown', own);
    window.addEventListener('pointerdown', own);
    return () => {
      cancelAnimationFrame(frame); window.clearTimeout(soon); window.clearTimeout(later);
      window.removeEventListener('wheel', own); window.removeEventListener('touchstart', own); window.removeEventListener('keydown', own);
      window.removeEventListener('pointerdown', own);
    };
  }, [focusKey, focusAt != null, fitFocusAt != null]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = day.columns[last];
  const move = drag && 'id' in drag && drag.moved ? drag : null;
  const moveId = move?.id, moveStart = move?.start, moveEnd = move?.end;
  // while a block is held, its neighbours already show where they would go
  const room = useMemo(() => moveId === undefined || moveStart === undefined || moveEnd === undefined ? null
    : makeRoom(active.blocks, { id: moveId, start: moveStart, end: moveEnd }, r1), [active.blocks, moveId, moveStart, moveEnd, r1]);
  const activeLayout = useMemo(() => {
    if (moveId === undefined || moveStart === undefined || moveEnd === undefined) return columnLayout(active.blocks);
    return layoutBlocks(active.blocks.map(block => block.id === moveId ? { ...block, start: moveStart, end: moveEnd } : { ...block, ...room?.get(block.id) }));
  }, [active.blocks, moveId, moveStart, moveEnd, room]);
  const floor = Math.max(r0, active.from ?? r0);
  const minuteAt = (clientY: number) => {
    const rect = bodyRef.current!.getBoundingClientRect();
    return r0 + (clientY - rect.top) / pixelsPerMinute;
  };
  const clamp = (m: number) => Math.min(r1, Math.max(floor, m));

  const setBlocks = (fn: (b: Block[]) => Block[]) =>
    onColumns((cols) => cols.map((c, i) => (i === last ? { ...c, blocks: fn(c.blocks) } : c)));

  function createAt(start: number, end: number) {
    const b: Block = { id: uid(), start, end, label: '', note: '', kind: 'deep' };
    setBlocks((bs) => [...bs, b].sort((a, z) => a.start - z.start));
    onOpen(b.id);
  }

  // ---- pointer handling on the active column ----
  function onBodyDown(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('.block')) return;
    if (e.pointerType === 'touch') { touchStart.current = { y: e.clientY, x: e.clientX, t: Date.now() }; return; }
    if (e.button !== 0) return;
    const m = clamp(floorSnap(minuteAt(e.clientY)));
    if (m >= r1) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ mode: 'create', anchor: m, start: m, end: Math.min(r1, m + SNAP), pointerId: e.pointerId });
  }
  function onBodyUp(e: React.PointerEvent) {
    if (e.pointerType === 'touch' && touchStart.current) {
      const t = touchStart.current;
      touchStart.current = null;
      if (Math.abs(e.clientY - t.y) < 8 && Math.abs(e.clientX - t.x) < 8 && !(e.target as HTMLElement).closest('.block')) {
        // a tap makes a half-hour block on the slot it landed in
        const start = clamp(Math.floor(minuteAt(e.clientY) / 30) * 30);
        if (start < r1) createAt(start, Math.min(r1, start + (settings.defaultBlockMinutes ?? 30)));
      }
    }
  }

  const suppressTap = useRef(false);
  const cancelTouch = useRef<(() => void) | null>(null);
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { suppressTap.current = true; cancelTouch.current?.(); setDrag(null); }
    };
    window.addEventListener('keydown', cancel);
    return () => { window.removeEventListener('keydown', cancel); cancelTouch.current?.(); };
  }, [day]);

  /** `settle`: neighbours make room. Not for the keyboard, whose five-minute steps would eat a neighbour on the way past it. */
  function commit(d: EditDrag, settle = true) {
    if (d.start === d.original.start && d.end === d.original.end) return;
    const moves = settle ? makeRoom(active.blocks, { id: d.id, start: d.start, end: d.end }, r1) : new Map<string, { start: number; end: number }>();
    const before = new Map(active.blocks.filter((b) => moves.has(b.id)).map((b) => [b.id, { start: b.start, end: b.end }]));
    const put = (times: Map<string, { start: number; end: number }>) => { if (times.size) setBlocks((bs) => bs.map((b) => ({ ...b, ...times.get(b.id) })).sort((a, z) => a.start - z.start)); };
    onChange(d.id, { start: d.start, end: d.end });
    put(moves);
    offerUndo(moves.size ? T.blocksMadeRoom(moves.size) : T.blockChanged, () => { onChange(d.id, { start: d.original.start, end: d.original.end }); put(before); });
  }
  function advance(d: EditDrag, x: number, y: number): EditDrag {
    const moved = d.moved || Math.hypot(x - d.x0, y - d.y0) >= 4;
    return moved ? { ...d, moved, ...dragBlock(d.original, d.mode, (y - d.y0) / pixelsPerMinute, floor, r1) } : d;
  }
  // Native touchmove remains cancellable after the hold, while an early swipe scrolls normally.
  function pressBlock(initial: EditDrag) {
    cancelTouch.current?.();
    let cur: EditDrag | null = null;
    const timer = window.setTimeout(() => {
      lockSwipe(true);
      suppressTap.current = true;
      cur = { ...initial, moved: true };
      setDrag(cur);
    }, 350);
    const move = (te: TouchEvent) => {
      const t = te.touches[0];
      if (!t) return;
      if (!cur) { if (Math.hypot(t.clientX - initial.x0, t.clientY - initial.y0) >= 4) finish(false); return; }
      te.preventDefault();
      cur = advance(cur, t.clientX, t.clientY); setDrag(cur);
    };
    const finish = (save: boolean) => {
      window.clearTimeout(timer);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', cancel);
      cancelTouch.current = null;
      if (cur) { if (save) commit(cur); setDrag(null); }
      lockSwipe(false);
    };
    const end = () => finish(true), cancel = () => finish(false);
    cancelTouch.current = cancel;
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', cancel);
  }
  function onBlockDown(e: React.PointerEvent, b: Block) {
    if (e.button !== 0) return;
    e.stopPropagation();
    suppressTap.current = false;
    const edge = (e.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge;
    const initial: EditDrag = { mode: edge === 'start' ? 'start' : edge === 'end' ? 'end' : 'move', id: b.id, original: b, start: b.start, end: b.end, moved: false, x0: e.clientX, y0: e.clientY, pointerId: e.pointerId };
    if (e.pointerType === 'touch') { pressBlock(initial); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(initial);
  }
  function onMove(e: React.PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId || e.pointerType === 'touch') return;
    if (drag.mode === 'create') {
      const p = clamp(snap(minuteAt(e.clientY)));
      setDrag({ ...drag, start: Math.min(drag.anchor, p), end: Math.min(r1, Math.max(drag.anchor + SNAP, p)) });
    } else setDrag(advance(drag, e.clientX, e.clientY));
  }
  function onUp(e: React.PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId || e.pointerType === 'touch') return;
    const d = drag; setDrag(null);
    if (d.mode === 'create') createAt(d.start, d.end - d.start < 30 ? Math.min(r1, d.start + (settings.defaultBlockMinutes ?? 30)) : d.end);
    else if (d.moved) { suppressTap.current = true; commit(d); }
  }
  const blockHintId = useId();
  const [announce, setAnnounce] = useState('');
  function onBlockKey(e: React.KeyboardEvent, b: Block) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(b.id); return; }
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const times = dragBlock(b, e.shiftKey ? 'end' : 'move', e.key === 'ArrowUp' ? -5 : 5, floor, r1);
    if (times.start === b.start && times.end === b.end) return;
    commit({ mode: 'move', id: b.id, original: b, ...times, moved: true, x0: 0, y0: 0, pointerId: -1 }, false);
    setAnnounce(T.blockMoved(b.label || T.untitledBlock, clock(times.start), clock(times.end)));
  }

  // lines: one per half hour, the hour lines a step darker
  const lines: { top: number; hour: boolean }[] = [];
  for (let m = Math.ceil(r0 / 30) * 30; m < r1; m += 30) if (m > r0) lines.push({ top: (m - r0) * pixelsPerMinute, hour: m % 60 === 0 });
  // every hour is labelled, the end of the day too (the grid ends there; without it the last hour looked open-ended)
  const hourLabels: number[] = [];
  for (let m = Math.ceil(r0 / 60) * 60; m <= r1; m += 60) hourLabels.push(m);

  return (
    <div className="grid-wrap" ref={gridRef}>
      <p id={blockHintId} className="sr-only">{T.blockDragHelp}</p>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>
      <div className="hours" aria-hidden="true" ref={hoursRef}>
        <div className="hours-head" style={{ height: 36, borderBottom: '1px solid var(--border)' }} />
        <div style={{ position: 'relative', height }}>
          {hourLabels.map((m) => (m === r1
            // the end of the day sits just above the last line, inside the grid (nothing hangs below it, so print keeps one page)
            ? <span key={m} className="end">{m === 1440 && getTimeFormat() === '24h' ? '24:00' : clockHour(m)}</span>
            : <span key={m} style={{ top: (m - r0) * pixelsPerMinute }}>{clockHour(m)}</span>))}
        </div>
      </div>
      <div className="cols">
        {day.columns.map((col, ci) => {
          const isActive = ci === last;
          const layout = isActive ? activeLayout : columnLayout(col.blocks);
          const name = ci === 0 ? T.plan : T.revisionN(ci);
          const before = col.from != null && col.from > r0 ? (col.from - r0) * pixelsPerMinute : 0;
          const ghost = drag && drag.mode === 'create' && isActive ? drag : null;
          return (
            <section
              key={ci}
              className={`col${isActive ? ' active' : ' closed'}${ci === shownCol && !isActive ? ' shown' : ''}`}
              aria-label={`${name}${col.from != null ? `, ${T.fromT(clock(col.from))}` : ''}${col.closedAt != null ? T.revisedAt(clock(col.closedAt)) : ''}`}
            >
              <div className="col-head">
                <b>{name}</b>
                <span className="t">
                  {col.from != null ? T.fromT(clock(col.from)) : ''}
                  {col.closedAt != null ? `${col.from != null ? ' · ' : ''}${T.toT(clock(col.closedAt))}` : ''}
                  {isActive && day.columns.length > 1 ? ` · ${T.of(last + 1, MAX_COLUMNS)}` : ''}
                </span>
              </div>
              <div
                className="col-body" ref={isActive ? bodyRef : undefined} style={{ height }}
                onPointerDown={isActive ? onBodyDown : undefined}
                onPointerMove={isActive ? onMove : undefined}
                onPointerUp={isActive ? (e) => { onUp(e); onBodyUp(e); } : undefined}
                onPointerCancel={() => setDrag(null)}
              >
                {before > 0 && <div className="before" style={{ height: before }} />}
                {isActive && focusAt != null && <div ref={focusRef} className="grid-focus" style={{ top: (Math.min(r1, Math.max(r0, focusAt)) - r0) * pixelsPerMinute }} aria-hidden="true" />}
                {lines.map((l) => <div key={l.top} className={`line${l.hour ? ' hour' : ''}`} style={{ top: l.top }} />)}
                {isActive && buffer > 0 && events.filter((ev) => ev.end + buffer > r0 && ev.start - buffer < r1).map((ev, k) => {
                  const bs = Math.max(r0, ev.start - buffer), be = Math.min(r1, ev.start);
                  const as = Math.max(r0, ev.end), ae = Math.min(r1, ev.end + buffer);
                  return (
                    <span key={`buf-${ev.cal}-${k}`}>
                      {be > bs && <div className="cal-buffer" aria-hidden="true" style={{ top: (bs - r0) * pixelsPerMinute, height: (be - bs) * pixelsPerMinute }} />}
                      {ae > as && <div className="cal-buffer" aria-hidden="true" style={{ top: (as - r0) * pixelsPerMinute, height: (ae - as) * pixelsPerMinute }} />}
                    </span>
                  );
                })}
                {isActive && events.filter((ev) => ev.end > r0 && ev.start < r1).map((ev, k) => {
                  const s = Math.max(r0, ev.start), e = Math.min(r1, ev.end);
                  return (
                    <CalendarEvent key={ev.cal + k} event={ev} top={(s - r0) * pixelsPerMinute + 1} height={Math.max(14, (e - s) * pixelsPerMinute - 2)} planned={day.columns.some((c) => c.blocks.some((b) => b.source?.calendar === ev.cal && b.source.uid === eventUid(ev)))} onEvent={onEvent} />
                  );
                })}
                {isActive && drag && 'id' in drag && drag.moved && <div className="block ghost drag-origin" aria-hidden="true" style={{ top: (drag.original.start - r0) * pixelsPerMinute + 1, height: (drag.original.end - drag.original.start) * pixelsPerMinute - 2 }} />}
                {col.blocks.map((b) => {
                  const { lane, lanes } = layout.get(b.id)!;
                  const live = drag && 'id' in drag && drag.id === b.id && isActive && drag.moved ? drag : null;
                  const given = isActive ? room?.get(b.id) : undefined;
                  const { start, end } = live ?? given ?? b;
                  const crossed = col.closedAt != null && b.end > col.closedAt;
                  const h = (end - start) * pixelsPerMinute;
                  const short = h < 44;
                  // a quarter hour is 16px tall: one line of smaller type, centred
                  const tiny = h < 26;
                  const drift = isActive ? drifts?.get(b.id) : undefined;
                  const driftText = drift ? (drift === 'gone' ? T.calDrift.goneMark : T.calDrift.mark) : '';
                  // the visible text, reused for the accessible name so it starts with what is on screen (WCAG 2.5.3)
                  const label = b.label || T.untitled;
                  const done = day.tasks.find(t => b.task ? t.id === b.task.id : t.text === b.label)?.done;
                  const deleted = b.task?.list === 'day' && b.task.day && !day.tasks.some(t => t.id === b.task!.id);
                  const status = done ? ` ${T.taskBlock.done}` : deleted ? ` ${T.taskBlock.deleted}` : '';
                  const timeText = `${lanes === 1 && b.subject ? `${b.subject} · ` : ''}${clock(start)}–${clock(end)}${short || lanes > 1 ? '' : ` · ${duration(end - start)}`}`;
                  return (
                    <GridBlock
                      key={b.id}
                      trackCurrent={isActive && isToday} start={b.start} end={b.end}
                      role={isActive ? 'button' : 'group'}
                      tabIndex={isActive ? 0 : undefined}
                      aria-label={T.blockAria(label + status, timeText, T.kinds[b.kind].name, crossed) + (driftText ? `. ${driftText}` : '')}
                      aria-describedby={isActive ? blockHintId : undefined}
                      aria-keyshortcuts={isActive ? 'Enter Space Alt+ArrowUp Alt+ArrowDown Alt+Shift+ArrowUp Alt+Shift+ArrowDown' : undefined}
                      title={driftText || undefined}
                      className={`block k-${b.kind}${crossed ? ' crossed' : ''}${short ? ' short' : ''}${tiny ? ' tiny' : ''}${b.label ? '' : ' untitled'}${drift ? ' drifted' : ''}${live && (live.mode !== 'move' || live.moved) ? ' dragging' : ''}`}
                      data-block-id={b.id}
                      data-lanes={lanes}
                      style={{ top: (start - r0) * pixelsPerMinute + 1, height: Math.max(14, h - 2), left: `calc(var(--block-space, 100%) * ${lane / lanes} + 6px)`, right: 'auto', width: `calc(var(--block-space, 100%) / ${lanes} - 12px)` }}
                      onPointerDown={isActive ? (e) => onBlockDown(e, b) : undefined}
                      onClick={() => {
                        if (suppressTap.current) { suppressTap.current = false; return; } // the end of a long-press move, not a tap
                        if (isActive) onOpen(b.id);
                      }}
                      onKeyDown={isActive ? (e) => onBlockKey(e, b) : undefined}
                    >
                      <span className="bl">{b.repeatId && <span className="rep" title={alternating.has(b.repeatId) ? T.everyOtherWeek : T.repeatsWeekly}><IconRepeat /></span>}{b.label || T.untitled}{day.tasks.find(t => b.task ? t.id === b.task.id : t.text === b.label)?.done && <span aria-label={T.taskBlock.done}> {T.taskBlock.done}</span>}{b.task?.list === 'day' && b.task.day && !day.tasks.some(t => t.id === b.task!.id) && <span>{T.taskBlock.deleted}</span>}</span>
                      {/* a space between the two lines keeps "name hours" as words for assistive tech that reads them run together */}{" "}<span className="bt">{lanes === 1 && b.subject && <span className="subj">{b.subject} · </span>}{clock(start)}–{clock(end)}{short || lanes > 1 ? '' : ` · ${duration(end - start)}`}</span>
                      {!short && b.note && h >= 64 && <span className="bn">{b.note}</span>}
                      {(() => { const rn = !tiny ? findResumeNote(b, day) : undefined; return rn ? <span className="br" data-resume-note-display title={rn}>{rn}</span> : null; })()}
                      {driftText && !tiny && <span className="bd">{driftText}</span>}
                      {isActive && <><span className="grip grip-start" data-edge="start" aria-hidden="true" /><span className="grip" data-edge="end" aria-hidden="true" /></>}
                      {live && <span className="block-drag-time" role="status">{clock(start)}–{clock(end)}</span>}
                    </GridBlock>
                  );
                })}
                {isActive && preview && (
                  <div className={`block ghost drop short${(preview.end - preview.start) * pixelsPerMinute < 26 ? ' tiny' : ''}`} style={{ top: (preview.start - r0) * pixelsPerMinute + 1, height: Math.max(14, (preview.end - preview.start) * pixelsPerMinute - 2) }}>
                    <span className="bl">{preview.label}</span><span className="bt">{clock(preview.start)}–{clock(preview.end)}</span>
                  </div>
                )}
                {ghost && (
                  <div className={`block ghost short${(ghost.end - ghost.start) * pixelsPerMinute < 26 ? ' tiny' : ''}`} style={{ top: (ghost.start - r0) * pixelsPerMinute + 1, height: Math.max(14, (ghost.end - ghost.start) * pixelsPerMinute - 2) }}>
                    <span className="bt">{clock(ghost.start)}–{clock(ghost.end)}</span>
                  </div>
                )}
                {isActive && col.blocks.length === 0 && !ghost && (
                  // the hint fills its first hour with the same air above and below
                  // (on a whole day it sits in the hour after the one the grid opens at, so it is seen and the now line stays clear)
                  <div className="col-empty" style={{ top: Math.min(height - 60 * pixelsPerMinute, Math.max(before, focusAt != null ? (Math.ceil(focusAt / 60) * 60 - r0) * pixelsPerMinute : 0)) + 12, height: 60 * pixelsPerMinute - 24 }}>
                    {ci === 0 ? T.dragHint : T.redrawFrom(clock(col.from ?? r0))}
                  </div>
                )}
                {isActive && sessions.map((s) => <ActualStrip key={s.id} session={s} r0={r0} r1={r1} pixelsPerMinute={pixelsPerMinute} />)}
                {isToday && isActive && <NowLine r0={r0} r1={r1} pixelsPerMinute={pixelsPerMinute} />}
              </div>
            </section>
          );
        })}
      </div>
      {isToday && <NowTag r0={r0} r1={r1} pixelsPerMinute={pixelsPerMinute} hoursRef={hoursRef} />}
    </div>
  );
}

function GridBlock({ trackCurrent, start, end, className, ...props }: ComponentProps<'div'> & {
  trackCurrent: boolean; start: number; end: number;
}) {
  const current = useDayClock(trackCurrent, now => now >= start && now < end);
  return <div {...props} className={`${className}${current ? ' current' : ''}`} />;
}

function NowLine({ r0, r1, pixelsPerMinute }: { r0: number; r1: number; pixelsPerMinute: number }) {
  const now = useDayClock(true);
  return now != null && now >= r0 && now <= r1 ? <div className="now-line" style={{ top: (now - r0) * pixelsPerMinute }} /> : null;
}

function NowTag({ r0, r1, pixelsPerMinute, hoursRef }: { r0: number; r1: number; pixelsPerMinute: number; hoursRef: RefObject<HTMLDivElement | null> }) {
  const now = useDayClock(true);
  const shown = now != null && now >= r0 && now <= r1;
  const T = useT();
  const { settings } = useSettings();
  useLayoutEffect(() => {
    if (!shown) return;
    const labels = hoursRef.current?.querySelectorAll<HTMLElement>('span');
    labels?.forEach(label => {
      const [hour, minute] = (label.textContent ?? '').split(':').map(Number);
      label.style.visibility = Math.abs(hour * 60 + minute - now) <= 15 ? 'hidden' : '';
    });
    return () => labels?.forEach(label => { label.style.visibility = ''; });
  }, [shown, now, r0, r1, hoursRef, T, settings]);
  return shown ? <span className="now-tag" style={{ left: 2, right: 'auto', top: (now - r0) * pixelsPerMinute + 36 }} aria-hidden="true">{clock(now)}</span> : null;
}

// Share a timer while Day is open. Each subscriber renders only when its selection changes.
const clockListeners = new Set<() => void>();
let clockSample: Date | null = null;
let clockTimer: number;
function subscribeDayClock(listener: () => void) {
  if (!clockListeners.size) {
    clockSample = new Date();
    clockTimer = window.setInterval(() => {
      clockSample = new Date();
      clockListeners.forEach(notify => notify());
    }, 30_000);
  }
  clockListeners.add(listener);
  return () => {
    clockListeners.delete(listener);
    if (!clockListeners.size) {
      window.clearInterval(clockTimer);
      clockSample = null;
    }
  };
}

const noClockSubscription = () => () => {};
export function useDayClock(enabled: boolean): number | null;
export function useDayClock<T>(enabled: boolean, select: (now: number) => T): T | null;
export function useDayClock<T>(enabled: boolean, select?: (now: number) => T) {
  return useSyncExternalStore(enabled ? subscribeDayClock : noClockSubscription, () => {
    if (!enabled) return null;
    const now = minutesOf(clockSample ?? new Date());
    return select ? select(now) : now;
  });
}

/**
 * Revise from a time: the active column is closed there and a new one starts. What comes along:
 * - 'none': nothing, the rest of the day is drawn anew;
 * - 'cut': the unfinished blocks as they were, the running one from now on;
 * - 'shift': the unfinished blocks pushed later in order, each keeping its length (the running one starts again with its
 *   whole length), like dominoes: a block moves only as far as the one before it pushes it, and appointments stay where they
 *   are and are stepped around. Blocks that no longer fit before the end of the day come back as `leftover`.
 */
export type ReviseMode = 'none' | 'cut' | 'shift';
export function revise(cols: Column[], at: number, mode: ReviseMode, end: number): { cols: Column[]; leftover: Block[]; moved: number } {
  const prev = cols[cols.length - 1];
  const open = prev.blocks.filter((b) => b.end > at).sort((a, z) => a.start - z.start);
  let carried: Block[] = [];
  const leftover: Block[] = [];
  let moved = 0;
  if (mode === 'cut') carried = open.map((b) => ({ ...b, id: uid(), start: Math.max(b.start, at) })).filter((b) => b.end - b.start >= SNAP);
  if (mode === 'shift') {
    // an appointment, also one drawn from a calendar, keeps its hour
    const stays = (b: Block) => b.kind === 'meeting' || !!b.source;
    const fixed = open.filter(stays).map((b) => ({ ...b, id: uid(), start: Math.max(b.start, at) })).filter((b) => b.end - b.start >= SNAP);
    let cursor = at;
    for (const b of open.filter((x) => !stays(x))) {
      // the block the day broke in starts again from here with its whole length: the interruption took its time
      const len = b.end - b.start;
      let s = Math.max(cursor, b.start);
      for (const f of fixed) if (s < f.end && s + len > f.start) s = f.end;
      if (s + len > end) { leftover.push(b); continue; }
      if (s !== Math.max(b.start, at)) moved++;
      carried.push({ ...b, id: uid(), start: s, end: s + len });
      cursor = s + len;
    }
    carried = [...carried, ...fixed].sort((a, z) => a.start - z.start);
  }
  return { cols: [...cols.slice(0, -1), { ...prev, closedAt: at }, { from: at, closedAt: null, blocks: carried }], leftover, moved };
}

export function undoRevision(cols: Column[]): Column[] {
  if (cols.length < 2) return cols;
  const prev = cols[cols.length - 2];
  return [...cols.slice(0, -2), { ...prev, closedAt: null }];
}

export function kindSwatch(kind: Kind): React.CSSProperties {
  switch (kind) {
    case 'deep': return { background: 'var(--raised)', borderLeft: '3px solid var(--text)' };
    case 'shallow': return { background: 'var(--surface)', border: '1px solid var(--control)' };
    case 'meeting': return { background: 'var(--surface)', border: '1px solid var(--text)' };
    case 'overflow': return { background: 'var(--surface)', border: '1px dashed var(--line-strong)' };
    case 'personal': return { backgroundColor: 'var(--surface)', backgroundImage: 'var(--hatch)', border: '1px solid var(--border)' };
  }
}

export function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, [enabled]);
  return minutesOf(now);
}

/** Where a focus session actually ran, from its start and end, as a strip the colour of the focus phase; hover or focus tells when and what. */
function ActualStrip({ session: s, r0, r1, pixelsPerMinute }: { session: FocusSession; r0: number; r1: number; pixelsPerMinute: number }) {
  const T = useT();
  const a = new Date(s.start), z = Date.parse(s.end);
  const start = minutesOf(a) + a.getSeconds() / 60;
  const end = start + Math.max(0, (z - a.getTime()) / 60000);
  const from = Math.max(r0, start), to = Math.min(r1, end);
  if (!(to > from)) return null;
  const e = new Date(z);
  const range = `${clock(a.getHours() * 60 + a.getMinutes())}–${clock(e.getHours() * 60 + e.getMinutes())}`;
  const tip = T.actualTip(range, s.minutes, s.label || s.subject || T.freeFocus);
  return (
    <span className="actual" role="img" tabIndex={0} onClick={(e) => e.currentTarget.focus()} aria-label={tip} style={{ top: (from - r0) * pixelsPerMinute, height: Math.max(3, (to - from) * pixelsPerMinute) }}
      onPointerDown={(ev) => ev.stopPropagation()}>
      <span className="tip" aria-hidden="true">{tip}</span>
    </span>
  );
}

function CalendarEvent({ event: ev, top, height, planned, onEvent }: { event: CalEvent; top: number; height: number; planned: boolean; onEvent?: (e: CalEvent, edit?: boolean) => void }) {
  const T = useT();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); ref.current?.focus(); };
  return <div className="cal-event-wrap" style={{ position: 'absolute', top, height, left: 0, right: 0 }} onPointerDown={(e) => e.stopPropagation()}>
    <button ref={ref} type="button" className="cal-event" style={{ top: 0, height: '100%' }} aria-expanded={open}
      aria-label={T.calEventAria(ev.title, clock(ev.start), clock(ev.end))}
      onKeyDown={(e) => { if (e.key === 'Escape') close(); }} onClick={() => setOpen(!open)}>
      <span className="ct">{ev.title}{planned && <small> {'\u00b7'} {T.calPlanned}</small>}</span><span className="cw num">{clock(ev.start)}{'\u2013'}{clock(ev.end)}</span>
    </button>
    <Pop open={open} onClose={close} title={ev.title} beside>
      <p>{clock(ev.start)}{'\u2013'}{clock(ev.end)} {'\u00b7'} {settings.calendars?.find((c) => c.id === ev.cal)?.name ?? ev.calName ?? ev.cal}</p>
      {planned && <p role="status">{T.calAlreadyPlanned}</p>}
      <button type="button" className="btn" onClick={() => { close(); onEvent?.(ev); }}>{T.calMakeBlock}</button>
      <button type="button" className="btn" onClick={() => { close(); onEvent?.(ev, true); }}>{T.calMakeEdit}</button>
    </Pop>
  </div>;
}
