import { useEffect, useRef, useState } from "react";
import { CardHead } from "./CardHead";
import { clock, duration } from "../../lib/dates";
import { onLinkClick } from "../../lib/router";
import { OverviewTimelineLabel } from "./TimelineLabel";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { pickView, TIMELINE_RANGES } from "./options";
export function Timeline({ T, settings, t, now, day, plan, B, options }: OverviewData & { options?: HomeOptions }) {
  // the hours it spans: the working day (with any block outside it), the whole day, or six hours around now
  const range = pickView(options, 'range', TIMELINE_RANGES, 'work');
  const nowFrom = Math.max(0, Math.min(1440 - 360, Math.floor(now / 60) * 60 - 60));
  const from = range === 'day' ? 0 : range === 'now' ? nowFrom : Math.min(settings.startHour * 60, plan[0]?.start ?? 1440);
  const to = range === 'day' ? 1440 : range === 'now' ? nowFrom + 360 : Math.max(from + 60, settings.endHour * 60, ...plan.map(b => b.end));
  const at = (n: number) =>
    Math.max(0, Math.min(100, ((n - from) / (to - from)) * 100));
  const tick =
    [60, 120, 180, 240, 360].find((m) => (to - from) / m <= 4) ?? 360;
  const visibleSpans = plan.map(b => at(b.end) - at(b.start)).filter(span => span > 0);
  const touchWidth = visibleSpans.length ? Math.ceil(2400 / Math.min(...visibleSpans)) + 2 : 0;
  const showNow = now >= from && now <= to;
  // how wide the axis is, so an hour label too close to the current time (in pixels, not percent) can step aside
  const axis = useRef<HTMLDivElement>(null);
  const [axisWidth, setAxisWidth] = useState(0);
  useEffect(() => {
    const el = axis.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAxisWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const nearNow = (n: number) => showNow && (Math.abs(at(n) - at(now)) / 100) * (axisWidth || 1000) < 44;
  return (
    <section className="panel b-timeline">
      <CardHead title={B.timeline} aside={<>
        {(day?.columns.length ?? 0) > 1 && <span>{B.timelineRevision(day!.columns.length - 1)}</span>}
      </>} />
      <div className="b-timeline-scroll" style={{ '--timeline-touch-width': touchWidth + 'px' } as React.CSSProperties}>
      <div className={`b-track${plan.length ? "" : " is-empty"}`} role="group" aria-label={B.timeline}>
        {Array.from({ length: Math.floor(to / tick) - Math.ceil(from / tick) + 1 }, (_, i) => (Math.ceil(from / tick) + i) * tick).map(n => <span key={n} className="b-time-grid" aria-hidden="true" style={{ left: `${at(n)}%` }} />)}
        {/* the empty message sits in the wider stretch beside the now line, so the two never meet */}
        {!plan.length && <a className="b-empty-plan" href={`/day/${t}`} onClick={onLinkClick} style={now >= from && now <= to ? { left: `${at(now) < 50 ? (at(now) + 100) / 2 : at(now) / 2}%` } : undefined}>{B.timelineEmpty}</a>}
        {plan.map((b) => {
          const minutes = (day?.focus?.sessions ?? []).filter(s => s.blockId === b.id).reduce((sum, s) => sum + s.minutes, 0);
          const description = `${T.kinds[b.kind].name} · ${B.timelineBlock(b.label || T.untitledBlock, clock(b.start), clock(b.end), minutes)}`;
          return <a key={b.id} href={`/day/${t}`} onClick={onLinkClick}
            aria-label={description} className={`b-timeline-block ${b.kind} ${b.end <= now ? "past" : b.start <= now ? "current" : ""}`}
            style={{left: `${at(b.start)}%`, width: `${at(b.end) - at(b.start)}%`}}>
            <i><OverviewTimelineLabel text={b.label || T.untitledBlock} /></i>
            <span className="b-timeline-tip" aria-hidden="true"><strong>{b.label || T.untitledBlock}</strong><span>{clock(b.start)}–{clock(b.end)} · {T.kinds[b.kind].name}{minutes > 0 ? ` · ${B.timelineFocused(duration(minutes))}` : ""}</span></span>
          </a>;
        })}
        {now >= from && now <= to && <b aria-hidden="true" style={{ left: `${at(now)}%` }} />}
        {(day?.focus?.sessions ?? []).map((s, i) => {
          const b = plan.find((b) => b.id === s.blockId);
          return b ? (
            <em
              key={i}
              style={{
                left: `${at(b.start)}%`,
                width: `${Math.min(at(b.end) - at(b.start), (s.minutes / (to - from)) * 100)}%`,
              }}
            />
          ) : null;
        })}
      </div>
      <div className="b-ticks" ref={axis}>
        {Array.from(
          { length: Math.floor(to / tick) - Math.ceil(from / tick) + 1 },
          (_, i) => (Math.ceil(from / tick) + i) * tick,
        ).map((n) => (
          // an hour label right beside the current time steps aside for it
          <span key={n} style={{ left: `${at(n)}%` }} className={nearNow(n) ? "is-hidden" : undefined}>
            {clock(Math.round(n))}
          </span>
        ))}
        {/* the current time sits under its line, where the eye already is, not in the card's corner */}
        {showNow && <time className={`b-ticks-now${at(now) < 4 ? " at-start" : at(now) > 96 ? " at-end" : ""}`} style={{ left: `${at(now)}%` }}>{clock(now)}</time>}
      </div>
      </div>
    </section>
  );
}
