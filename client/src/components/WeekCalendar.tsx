import { Sk } from './Skeleton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { eventUid, useCalendar } from '../lib/calendar';
import { dragBlock } from '../lib/blockDrag';
import { clock, gridHours, shortDate, weekdayShort } from '../lib/dates';
import { useT } from '../lib/i18n';
import { executeCrossDayMove, layoutBlocks, moveBlockAcrossDays, undoCrossDayMove } from '../lib/layout';
import { activeColumn, effectivePlan, emptyDay, type Block, type DayDoc, type Settings } from '../lib/model';
import { placeRepeats } from '../lib/repeat';
import { onLinkClick } from '../lib/router';
import { reducedMotion } from '../lib/theme';
import { dropKey, saveKey, updateKey } from '../lib/useDoc';
import { Pop } from './Pop';
import { usePhone } from './MiniTimerPrefs';

const HOLD_MS = 320;
/** Where the shapes of a day still loading stand, in per cent of its column. */
const GHOST_BLOCKS = [[4, 20], [32, 9], [47, 16], [73, 12]];

interface DragState {
  block: Block;
  sourceDate: string;
  targetDate: string;
  start: number;
  end: number;
  x0: number;
  y0: number;
  pointerId: number;
  moved: boolean;
}

interface UndoEntry {
  sourceDate: string;
  targetDate: string;
  blockId: string;
  originalStart: number;
  originalEnd: number;
  movedStart: number;
  movedEnd: number;
}

function replaceActiveBlocks(doc: DayDoc, blocks: Block[]): DayDoc {
  const cols = doc.columns.length ? doc.columns.slice() : [{ from: null, closedAt: null, blocks: [] }];
  const last = cols[cols.length - 1];
  cols[cols.length - 1] = { ...last, blocks };
  return { ...doc, columns: cols };
}

export function WeekCalendar({
  days,
  dayDocs,
  loading,
  todayDate,
  settings,
}: {
  days: string[];
  dayDocs: Map<string, DayDoc> | null;
  /** the days are on their way: shapes stand where their blocks will */
  loading?: boolean;
  todayDate: string;
  settings: Settings;
}) {
  const T = useT();
  const phone = usePhone();
  const pixelsPerMinute = phone ? 1.8 : 0.8;
  const minimumBlockHeight = phone ? 24 : 18;
  // All columns share one time axis. Keep every date’s planning window visible.
  const whole = days.some(date => dayDocs?.get(`day:${date}`)?.wholeDay ?? settings.wholeDay);
  const calendar = useCalendar(days[0], days[6]);
  // with the whole day shown, the week keeps to the hours it uses (and the workday) until all of them are asked for
  const [allHours, setAllHours] = useState(false);
  // the hours reach every block, also one outside the workday or (in a day that starts late) after midnight
  const [h0, h1] = gridHours({ ...settings, wholeDay: true });
  const drawn = (d: string): Block[] => {
    const doc = dayDocs?.get(`day:${d}`);
    // only what is still to come can be moved; a day behind shows what stood before it was redrawn too
    return !doc ? [] : d > todayDate ? activeColumn(doc).blocks : effectivePlan(doc);
  };
  const used = days.flatMap((d) => [...drawn(d), ...(whole ? (calendar?.days[d] ?? []).filter((e) => !e.allDay && !e.declined) : [])]);
  const all = whole && allHours;
  const r0 = all ? h0 * 60 : Math.floor(Math.min(settings.startHour * 60, ...used.map((x) => x.start)) / 60) * 60;
  const r1 = all ? h1 * 60 : Math.min(h1 * 60, Math.ceil(Math.max(settings.endHour * 60, ...used.map((x) => x.end)) / 60) * 60);
  const hours = Array.from({ length: Math.max(1, Math.floor((r1 - r0) / 60)) }, (_, i) => r0 + i * 60);
  const bodyHeight = (r1 - r0) * pixelsPerMinute;

  const [overrides, setOverrides] = useState<Map<string, Block[]>>(() => new Map());
  const [drag, setDrag] = useState<DragState | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone?: 'error' } | null>(null);
  const [undo, setUndo] = useState<UndoEntry | null>(null);
  const [selected, setSelected] = useState<{ date: string; block: Block } | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  const colRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollRef = useRef<HTMLDivElement>(null);
  const todayHead = useRef<HTMLDivElement>(null);
  const [todayOffscreen, setTodayOffscreen] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  const holdStart = useRef<{ x: number; y: number } | null>(null);

  const weekKey = days[0];
  const containsToday = days.includes(todayDate);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const head = todayHead.current;
    if (!scroll || !head) {
      if (scroll) scroll.scrollLeft = 0;
      setTodayOffscreen(false);
      return;
    }
    const updateVisibility = () => {
      const view = scroll.getBoundingClientRect();
      const column = head.getBoundingClientRect();
      setTodayOffscreen(column.left < view.left - 1 || column.right > view.left + scroll.clientWidth + 1);
    };
    if (scroll.scrollWidth > scroll.clientWidth && matchMedia('(max-width: 860px)').matches) {
      scroll.scrollLeft += head.getBoundingClientRect().left - scroll.getBoundingClientRect().left;
    }
    updateVisibility();
    const observer = new ResizeObserver(updateVisibility);
    observer.observe(scroll);
    scroll.addEventListener('scroll', updateVisibility, { passive: true });
    return () => { observer.disconnect(); scroll.removeEventListener('scroll', updateVisibility); };
  }, [weekKey, todayDate]);

  function showToday() {
    const scroll = scrollRef.current;
    const head = todayHead.current;
    if (!scroll || !head) return;
    head.querySelector('a')?.focus({ preventScroll: true });
    scroll.scrollBy({ left: head.getBoundingClientRect().left - scroll.getBoundingClientRect().left, behavior: reducedMotion() ? 'instant' : 'smooth' });
  }
  useEffect(() => {
    setOverrides(new Map());
    setSelected(null);
    setNotice(null);
    setUndo(null);
  }, [weekKey]);

  const blocksFor = (d: string): Block[] => {
    return overrides.get(d) ?? drawn(d);
  };

  // the calendars' events, but for those that already have a block of their own; what the hours do not show stands above them
  const eventsFor = (d: string) => {
    const made = new Set(blocksFor(d).flatMap((b) => (b.source ? [`${b.source.calendar}|${b.source.uid}`] : [])));
    return (calendar?.days[d] ?? []).filter((e) => !e.declined && !made.has(`${e.cal}|${eventUid(e)}`));
  };
  const inHours = (e: { start: number; end: number; allDay: boolean }) => !e.allDay && e.end > r0 && e.start < r1;
  const above = days.map((d) => eventsFor(d).filter((e) => !inHours(e)));

  // the hours open where the week begins: at its first block or event, else at the workday (once a week, then left alone)
  const opened = useRef('');
  const first = Math.min(...days.flatMap((d) => [...blocksFor(d), ...eventsFor(d).filter(inHours)].map((x) => x.start)));
  const openAt = Math.max(r0, (Number.isFinite(first) ? first : settings.startHour * 60) - 30);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !dayDocs || opened.current === weekKey) return;
    opened.current = weekKey;
    scroll.scrollTop = (openAt - r0) * pixelsPerMinute;
  }, [weekKey, dayDocs, openAt, r0, pixelsPerMinute]);
  // what stands above the hours stays there, under the names of the days
  const headRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const head = headRef.current, scroll = scrollRef.current;
    if (!head || !scroll) return;
    const measure = () => scroll.style.setProperty('--week-head', `${head.getBoundingClientRect().height}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    measure();
    return () => observer.disconnect();
  }, []);

  function dayAtX(clientX: number, fallback: string): string {
    for (const d of days) {
      const el = colRefs.current.get(d);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right) return d;
    }
    return fallback;
  }

  async function applyMove(sourceDate: string, targetDate: string, blockId: string, desiredStart: number): Promise<boolean> {
    const sourceBlocks = blocksFor(sourceDate);
    const targetBlocks = blocksFor(targetDate);
    const res = moveBlockAcrossDays({
      sourceDate,
      targetDate,
      todayDate,
      sourceBlocks,
      targetBlocks,
      blockId,
      desiredStart,
      dayStart: r0,
      dayEnd: r1,
    });
    if (!res.ok) {
      setNotice({
        text: res.reason === 'not-future' ? T.weekCalendar.cantMovePast : T.weekCalendar.noFreeSlot,
        tone: 'error',
      });
      return false;
    }

    const writeDay = async (date: string, nextBlocks: Block[]) => {
      try {
        await updateKey<DayDoc>(`day:${date}`, emptyDay, (doc) =>
          // a day not opened yet takes its repeating blocks here, or the moved one would come back when it opens
          replaceActiveBlocks(placeRepeats(doc, date, settings.schedule, settings.exceptions) ?? doc, nextBlocks));
        await saveKey(`day:${date}`);
        return true;
      } catch {
        return false;
      }
    };

    const outcome = await executeCrossDayMove({
      sourceDate,
      targetDate,
      prevTargetBlocks: targetBlocks,
      nextSourceBlocks: res.sourceBlocks,
      nextTargetBlocks: res.targetBlocks,
      writeDay,
    });
    if (!outcome.ok) {
      setNotice({ text: T.weekCalendar.moveConflict, tone: 'error' });
      return false;
    }

    setOverrides((prev) => {
      const next = new Map(prev);
      next.set(sourceDate, res.sourceBlocks);
      next.set(targetDate, res.targetBlocks);
      return next;
    });

    const originalBlock = sourceBlocks.find((b) => b.id === blockId);
    setUndo({
      sourceDate,
      targetDate,
      blockId,
      originalStart: originalBlock?.start ?? res.start,
      originalEnd: originalBlock?.end ?? res.end,
      movedStart: res.start,
      movedEnd: res.end,
    });
    const label = res.block.label || T.untitled;
    const dayLabel = `${weekdayShort(targetDate)} ${shortDate(targetDate)}`;
    const timeLabel = clock(res.start);
    setNotice({
      text: res.snapped ? T.weekCalendar.movedSnapped(label, dayLabel, timeLabel) : T.weekCalendar.moved(label, dayLabel, timeLabel),
    });
    return true;
  }

  async function performUndo() {
    if (!undo) return;
    const { sourceDate, targetDate, blockId, originalStart, originalEnd, movedStart, movedEnd } = undo;
    const latestDocs = new Map<string, { doc: DayDoc; version: number }>();

    const readDay = async (date: string): Promise<Block[]> => {
      const res = await api.get<DayDoc>(`day:${date}`);
      const doc = res.value ?? emptyDay();
      latestDocs.set(date, { doc, version: res.version });
      return activeColumn(doc).blocks;
    };

    const writeDay = async (date: string, nextBlocks: Block[]): Promise<boolean> => {
      const entry = latestDocs.get(date);
      if (!entry) return false;
      try {
        const saved = await api.put<DayDoc>(`day:${date}`, replaceActiveBlocks(entry.doc, nextBlocks), entry.version);
        latestDocs.set(date, { doc: saved.value ?? replaceActiveBlocks(entry.doc, nextBlocks), version: saved.version });
        dropKey(`day:${date}`);
        return true;
      } catch {
        return false;
      }
    };

    let outcome;
    try {
      outcome = await undoCrossDayMove({
        sourceDate,
        targetDate,
        blockId,
        originalStart,
        originalEnd,
        movedStart,
        movedEnd,
        // the hours may have closed up behind the block when it moved
        dayStart: Math.min(r0, originalStart),
        dayEnd: Math.max(r1, originalEnd),
        readDay,
        writeDay,
      });
    } catch {
      setNotice({ text: T.weekCalendar.moveConflict, tone: 'error' });
      return;
    }

    if (!outcome.ok) {
      if (outcome.reason === 'changed') setUndo(null);
      setNotice({ text: T.weekCalendar.moveConflict, tone: 'error' });
      return;
    }

    setOverrides((prev) => {
      const next = new Map(prev);
      next.set(sourceDate, outcome.sourceBlocks);
      if (targetDate !== sourceDate) next.set(targetDate, outcome.targetBlocks);
      return next;
    });
    setUndo(null);
    setNotice({ text: T.weekCalendar.undone });
  }

  function clearHold() {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = undefined;
    }
    holdStart.current = null;
  }

  function onBlockPointerDown(e: React.PointerEvent<HTMLButtonElement>, date: string, block: Block) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const isFuture = date > todayDate;
    if (!isFuture) return;

    const initial: DragState = {
      block,
      sourceDate: date,
      targetDate: date,
      start: block.start,
      end: block.end,
      x0: e.clientX,
      y0: e.clientY,
      pointerId: e.pointerId,
      moved: false,
    };

    if (e.pointerType === 'touch') {
      holdStart.current = { x: e.clientX, y: e.clientY };
      const target = e.currentTarget;
      holdTimer.current = window.setTimeout(() => {
        holdTimer.current = undefined;
        try { target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        setDrag({ ...initial, moved: true });
      }, HOLD_MS);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(initial);
  }

  function onBlockPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (holdStart.current && holdTimer.current != null) {
      if (Math.hypot(e.clientX - holdStart.current.x, e.clientY - holdStart.current.y) > 8) clearHold();
      return;
    }
    if (!drag || e.pointerId !== drag.pointerId) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4;
    if (!moved) return;
    const targetDate = dayAtX(e.clientX, drag.targetDate);
    const times = dragBlock(drag.block, 'move', (e.clientY - drag.y0) / pixelsPerMinute, r0, r1);
    setDrag({ ...drag, moved: true, targetDate, start: times.start, end: times.end });
  }

  function onBlockPointerUp(e: React.PointerEvent<HTMLButtonElement>, date: string, block: Block) {
    clearHold();
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    setDrag(null);
    if (d.moved) {
      e.preventDefault();
      if (d.targetDate !== d.sourceDate || d.start !== d.block.start) {
        applyMove(d.sourceDate, d.targetDate, d.block.id, d.start);
      }
      return;
    }
    selectedRef.current = e.currentTarget;
    setSelected({ date, block });
  }

  function onBlockPointerCancel() {
    clearHold();
    setDrag(null);
  }

  const futureDays = days.filter((d) => d > todayDate);

  return (
    <section className="panel flush week-cal-panel" aria-labelledby="wcal-h" data-testid="week-calendar">
      <header className="week-cal-head">
        <div>
          <h2 id="wcal-h">{T.weekCalendar.title}</h2>
          <span className="meta hide-phone">{T.weekCalendar.hint}</span>
        </div>
        <div className="week-cal-actions">
          {whole && <button type="button" className="card-link" aria-pressed={allHours} onClick={() => { opened.current = ''; setAllHours(!allHours); }}>{allHours ? T.weekCalendar.usedHours : T.weekCalendar.allHours}</button>}
          {containsToday && todayOffscreen && <button type="button" className="btn ghost" onClick={showToday}>{T.weekCalendar.showToday}</button>}
          {notice && (
            <span className={`week-cal-notice${notice.tone === 'error' ? ' is-error' : ''}`} role="status" data-testid="week-cal-notice">
              {notice.text}
            </span>
          )}
          {undo && (
            <button type="button" className="btn ghost" onClick={performUndo} data-testid="week-cal-undo">
              {T.undo}
            </button>
          )}
        </div>
      </header>

      <div className="week-cal-scroll" ref={scrollRef}>
        <div className="week-cal-grid">
          <div className="week-cal-corner" aria-hidden="true" ref={headRef} />
          {days.map((d) => {
            const isToday = d === todayDate;
            const isPast = d < todayDate;
            const isTarget = drag?.moved && drag.targetDate === d;
            const targetRefused = isTarget && d <= todayDate;
            return (
              <div
                key={d}
                ref={isToday ? todayHead : undefined}
                className={`week-cal-dayhead${isToday ? ' is-today' : ''}${isPast ? ' is-past' : ''}${isTarget ? ' is-drop' : ''}${targetRefused ? ' is-refused' : ''}`}
              >
                <a href={`/day/${d}`} onClick={onLinkClick}>
                  <b>{weekdayShort(d)}</b>
                  <small className="num">{shortDate(d)}</small>
                </a>
              </div>
            );
          })}

          {above.some((list) => list.length > 0) && <>
            <div className="week-cal-corner week-cal-allday" aria-hidden="true">{T.allDay}</div>
            {days.map((d, i) => (
              <div key={`all-${d}`} className={`week-cal-allday${d < todayDate ? ' is-past' : ''}`} data-all-day={d}>
                {above[i].map((e, n) => {
                  const words = e.allDay ? e.title : `${clock(e.start)} ${e.title}`;
                  return <a key={n} href={`/day/${d}`} onClick={onLinkClick} title={words}>{words}</a>;
                })}
              </div>
            ))}
          </>}

          <div className="week-cal-axis" style={{ height: bodyHeight }} aria-hidden="true">
            {hours.map((m) => (
              <div key={m} className="week-cal-hour num" style={{ top: (m - r0) * pixelsPerMinute }}>
                {clock(m)}
              </div>
            ))}
          </div>

          {days.map((d) => {
            const isFuture = d > todayDate;
            const isToday = d === todayDate;
            const isPast = d < todayDate;
            const blocks = blocksFor(d);
            const lanes = layoutBlocks(blocks);
            const isTarget = drag?.moved && drag.targetDate === d;
            const targetRefused = isTarget && !isFuture;

            return (
              <div
                key={d}
                ref={(el) => {
                  if (el) colRefs.current.set(d, el);
                  else colRefs.current.delete(d);
                }}
                data-week-day={d}
                data-future={isFuture ? 'true' : 'false'}
                data-events={eventsFor(d).some((e) => inHours(e) && blocks.some((b) => b.start < e.end && b.end > e.start)) || undefined}
                className={`week-cal-col${isToday ? ' is-today' : ''}${isPast ? ' is-past' : ''}${isTarget ? ' is-drop' : ''}${targetRefused ? ' is-refused' : ''}`}
                style={{ height: bodyHeight }}
              >
                {hours.map((m) => (
                  <div key={m} className="week-cal-line" style={{ top: (m - r0) * pixelsPerMinute }} aria-hidden="true" />
                ))}
                {loading && GHOST_BLOCKS.map(([top, height], n) => <Sk key={n} className="sk-block" i={n + days.indexOf(d) / 2}
                  style={{ top: `${top + (days.indexOf(d) * 5) % 8}%`, height: `${height}%` }} />)}

                {isTarget && drag && (
                  <div
                    className={`block ghost week-cal-ghost${targetRefused ? ' is-refused' : ''}`}
                    aria-hidden="true"
                    style={{
                      top: (drag.start - r0) * pixelsPerMinute + 1,
                      height: Math.max(minimumBlockHeight, (drag.end - drag.start) * pixelsPerMinute - 2),
                    }}
                  >
                    <span className="bl">{drag.block.label || T.untitled}</span>
                    <span className="bt num">{clock(drag.start)}–{clock(drag.end)}</span>
                  </div>
                )}

                {eventsFor(d).filter(inHours).map((e, n) => {
                  const start = Math.max(e.start, r0), end = Math.min(e.end, r1);
                  const beside = blocks.some((b) => b.start < end && b.end > start);
                  const time = `${clock(e.start)}–${clock(e.end)}`;
                  const height = Math.max(minimumBlockHeight, (end - start) * pixelsPerMinute - 3);
                  return (
                    <a key={`e${n}`} href={`/day/${d}`} onClick={onLinkClick} className={`cal-event week-cal-event${beside ? ' beside' : ''}${height < 42 ? ' short' : ''}`}
                      style={{ top: (start - r0) * pixelsPerMinute + 2, height }} title={`${e.title} · ${time}`} aria-label={`${e.title} ${time}, ${weekdayShort(d)}`}>
                      <span className="ct">{e.title}</span>{' '}{height >= 42 && <span className="cw num">{time}</span>}
                    </a>
                  );
                })}

                {blocks.map((b) => {
                  const top = (b.start - r0) * pixelsPerMinute + 2;
                  const height = Math.max(minimumBlockHeight, (b.end - b.start) * pixelsPerMinute - 3);
                  const showTime = height >= 42;
                  const pos = lanes.get(b.id) ?? { lane: 0, lanes: 1 };
                  const isDraggingThis = drag?.moved && drag.sourceDate === d && drag.block.id === b.id;
                  const widthPct = 100 / pos.lanes;
                  const leftPct = pos.lane * widthPct;

                  return (
                    <button
                      key={b.id}
                      type="button"
                      data-testid="week-block"
                      title={b.label || T.untitled}
                      data-block-id={b.id}
                      data-date={d}
                      className={`block k-${b.kind} week-cal-block${isFuture ? ' is-movable' : ' is-locked'}${isDraggingThis ? ' is-origin' : ''}${showTime ? '' : ' tiny'}`}
                      style={{
                        top,
                        height,
                        left: `calc(${leftPct}% * var(--week-block-space, 1) + 4px)`,
                        width: `calc(${widthPct}% * var(--week-block-space, 1) - 8px)`,
                      }}
                      aria-label={`${b.label || T.untitled}, ${clock(b.start)}–${clock(b.end)}, ${weekdayShort(d)}`} // visible text first (WCAG 2.5.3)
                      onPointerDown={(e) => onBlockPointerDown(e, d, b)}
                      onPointerMove={onBlockPointerMove}
                      onPointerUp={(e) => onBlockPointerUp(e, d, b)}
                      onPointerCancel={onBlockPointerCancel}
                      onClick={(e) => {
                        // Keyboard activation (Enter/Space) triggers click without pointer events.
                        if (e.detail === 0 || !isFuture) {
                          selectedRef.current = e.currentTarget;
                          setSelected({ date: d, block: b });
                        }
                      }}
                    >
                      <span className="bl">{b.label || T.untitled}</span>
                      {showTime && <>{" "}<span className="bt num">{clock(b.start)}–{clock(b.end)}</span></>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <Pop
        triggerRef={selectedRef}
        open={selected != null}
        onClose={() => setSelected(null)}
        title={selected?.block.label || T.untitled}
        className="week-cal-pop"
      >
        {selected && (
          <div className="week-cal-pop-body" data-testid="week-block-pop">
            <div className="week-cal-pop-meta num">
              {weekdayShort(selected.date)} {shortDate(selected.date)} · {clock(selected.block.start)}–{clock(selected.block.end)}
            </div>
            {selected.date > todayDate ? (
              <div className="week-cal-move-list">
                <div className="week-cal-move-label">{T.weekCalendar.moveTo}</div>
                <div className="day-chips">
                  {futureDays.map((target) => (
                    <button
                      key={target}
                      type="button"
                      disabled={target === selected.date}
                      aria-pressed={target === selected.date}
                      data-move-to={target}
                      onClick={async () => {
                        const ok = await applyMove(selected.date, target, selected.block.id, selected.block.start);
                        if (ok) setSelected(null);
                      }}
                    >
                      {weekdayShort(target)} {shortDate(target)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>{T.weekCalendar.pastLocked}</p>
            )}
            <div className="week-cal-pop-foot">
              <a className="card-link" href={`/day/${selected.date}`} onClick={(e) => { setSelected(null); onLinkClick(e); }}>
                {T.weekCalendar.openDay}
              </a>
            </div>
          </div>
        )}
      </Pop>
    </section>
  );
}
