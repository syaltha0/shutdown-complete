import { CardHead } from "./CardHead";
import { addDays, duration, fmtDay, longDate } from "../../lib/dates";
import { onLinkClick } from "../../lib/router";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { pick, pickView, RECENT_DAYS, RECENT_LOOKS, RECENT_MEASURES } from "./options";
export function LastDays({ T, t, docOf, recent: week, deep, B, options }: OverviewData & { options?: HomeOptions }) {
  const O = T.homeOptions;
  // what each day shows: its focus time (the stock card) or the tasks it closed; as bars or as a list of rows
  const measure = pickView(options, "measure", RECENT_MEASURES, "focus"), look = pickView(options, "look", RECENT_LOOKS, "bars");
  // seven days by default (the overview's own list); fourteen when the card asks for it
  const span = pick(options, 'days', RECENT_DAYS, 7);
  const recent = span === 7 ? week : Array.from({ length: span }, (_, i) => addDays(t, -i));
  const days = [...recent].reverse().map(date => {
    const doc = docOf(date);
    return { date, minutes: deep(doc), closed: !!doc?.shutdown.done, tasks: doc?.tasks.filter(x => x.done).length ?? 0 };
  });
  const value = (d: { minutes: number; tasks: number }) => measure === "tasks" ? d.tasks : d.minutes;
  const show = (n: number) => measure === "tasks" ? String(n) : duration(n).replace(/(\d) /g, "$1\u00a0");
  const max = Math.max(1, ...days.map(value));
  const total = days.reduce((n, d) => n + value(d), 0);
  const previous = recent.reduce((n, d) => { const doc = docOf(addDays(d, -span)); return n + (measure === "tasks" ? doc?.tasks.filter(x => x.done).length ?? 0 : deep(doc)); }, 0);
  const delta = total - previous;
  const hasData = days.some(d => d.minutes || d.tasks || d.closed);
  return <section className="panel b-recent">
    <CardHead title={span === 7 ? B.recent : B.recentDays(span)} aside={<a className="b-act" href="/focus" onClick={onLinkClick}><span>{B.recentFocus}</span><span aria-hidden="true">›</span></a>} />
    {hasData && look === "list" ? <ul className="b-recent-list">{[...days].reverse().map(d => {
      // starts with the row as shown (short date, then the value) so voice control can name it (WCAG 2.5.3)
      const label = `${fmtDay(d.date, { weekday: "short", day: "numeric" })} ${value(d) ? show(value(d)) : "–"} · ${longDate(d.date)} · ${duration(d.minutes)} · ${B.recentTasks(d.tasks)} · ${d.closed ? B.streakClosed : B.streakPending}`;
      return <li key={d.date}><a href={`/day/${d.date}`} onClick={onLinkClick} aria-label={label} title={label} aria-current={d.date === t ? "date" : undefined}>
        <span className="b-recent-list-day">{fmtDay(d.date, { weekday: "short", day: "numeric" })}</span>{" "}
        <span className="b-recent-list-bar" aria-hidden="true"><i className={d.date === t ? "today" : ""} style={{ width: `${value(d) / max * 100}%` }} /></span>
        {" "}<span className="b-recent-list-value num">{value(d) ? show(value(d)) : "–"}</span>
      </a></li>;
    })}</ul> : hasData ? <div className="b-recent-chart" style={span === 7 ? undefined : { "--recent-days": span } as React.CSSProperties}>
      <div className="b-bars">{days.map(d => {
        // the name starts with what the bar shows (its value, then the day), so voice control can name it (WCAG 2.5.3)
        const label = `${value(d) ? `${show(value(d))} ` : ""}${fmtDay(d.date, {weekday:"short"})} · ${longDate(d.date)} · ${duration(d.minutes)} · ${B.recentTasks(d.tasks)} · ${d.closed ? B.streakClosed : B.streakPending}`;
        const height = `${value(d) / max * 100}%`;
        return <a key={d.date} aria-current={d.date === t ? "date" : undefined} href={`/day/${d.date}`} onClick={onLinkClick} aria-label={label} title={label}>
          <div className="b-recent-track"><i className={d.date === t ? "today" : ""} style={{height}} />{/* a number stays with its unit, so a narrow column breaks "1 sa | 15 dk", never "2 sa 5 | dk" */}<strong className="b-recent-value b-number-sm" style={{bottom:height}}>{value(d) ? show(value(d)) : ""}</strong></div>{" "}
          <span className="b-recent-day">{fmtDay(d.date, {weekday:"short"})}{d.closed && <i className="b-recent-closed" aria-hidden="true" />}</span>
        </a>;
      })}</div>
    </div> : <p className="b-recent-empty">{B.recentEmpty}</p>}
    {hasData && <div className="b-recent-summary b-number-sm"><p>{measure === "tasks"
      ? `${O.tasksDone(total)} · ${B.recentDelta(`${delta < 0 ? '−' : '+'}${Math.abs(delta)}`, span)}`
      : <>{B.recentTotal(duration(total), duration(Math.round(total / span)), days.filter(d => d.closed).length, span)} · {B.recentDelta(`${delta < 0 ? '−' : '+'}${duration(Math.abs(delta))}`, span)}</>}</p></div>}
  </section>;
}
