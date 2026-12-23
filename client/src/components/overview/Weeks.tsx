import { CardHead } from "./CardHead";
﻿import { addDays, duration, fmtDay, monthOf } from "../../lib/dates";
import { featureOn } from "../../lib/model";
import { onLinkClick } from "../../lib/router";
import { heatLevel } from "../../lib/year";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { pick, pickView, WEEKS, WEEKS_LOOKS } from "./options";
import { displayWeekOf as weekOf } from "../../lib/dates";
export function Weeks({ settings, t, docOf, deep, B, T, monday, options }: OverviewData & { options?: HomeOptions }) {
  const weeks = pick(options, 'weeks', WEEKS, 12);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(monday, i - (weeks - 1) * 7));
  const minutes = days.map(d => d > t ? 0 : deep(docOf(d)));
  const totals = Array.from({ length: weeks }, (_, w) => minutes.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0));
  const total = totals.reduce((a, b) => a + b, 0);
  const look = pickView(options, "look", WEEKS_LOOKS, "heat"), most = Math.max(1, ...totals);
  return <section className="panel b-heat" style={weeks === 12 ? undefined : { "--weeks": weeks } as React.CSSProperties}>
    <CardHead title={weeks === 12 ? B.weeks : B.weeksN(weeks)} aside={featureOn(settings, 'longTerm') && <a className="b-act" href={`/year/${t.slice(0, 4)}`} onClick={onLinkClick}>{B.weeksYear} ›</a>} />
    {total && look === "bars" ? <>
    <div className="b-weekbars">{totals.map((m, w) => {
      const start = days[w * 7], label = `${fmtDay(start, { day: "numeric", month: "short" })} · ${duration(m)}`;
      return <a key={start} href={`/week/${weekOf(start)}`} onClick={onLinkClick} title={label} aria-label={label} aria-current={w === weeks - 1 ? "true" : undefined}>
        <span className="b-weekbars-track"><i style={{ height: `${m / most * 100}%` }} /></span>
        <small>{fmtDay(start, { day: "numeric", month: "short" })}</small>
      </a>;
    })}</div>
    <footer className="b-heat-foot b-number-sm"><p>{T.homeOptions.weekBars(duration(Math.round(total / weeks)), duration(Math.max(...totals)))}</p></footer>
    </> : total ? <>
    <div className="b-heat-scroll">
    <div className="b-heat-months">{totals.map((_, w) => <span key={w}>{w === 0 || monthOf(days[w * 7]) !== monthOf(days[(w - 1) * 7]) ? fmtDay(days[w * 7], { month: "short" }) : ""}</span>)}</div>
    <div className="b-heat-body">
      <div className="b-heat-days" aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6].map(i => <small key={i} style={{ gridRow: i + 1 }}>{fmtDay(addDays(monday, i), { weekday: "narrow" })}</small>)}</div>
      <div className="b-heatmap">{days.map((d, i) => {
        const label = `${fmtDay(d, { weekday: "short", day: "numeric", month: "short" })} · ${d > t ? T.year.future : duration(minutes[i])}`;
        return <a key={d} href={`/day/${d}`} onClick={onLinkClick} className={`heat-${heatLevel(minutes[i])}${d === t ? " b-heat-today" : ""}${d > t ? " b-heat-future" : ""}`} title={label} aria-label={label} aria-current={d === t ? "date" : undefined} data-date={d} data-minutes={minutes[i]}/>;
      })}</div>
    </div>
    </div>
    <footer className="b-heat-foot b-number-sm"><p>{total ? B.weeksSummary(duration(total), duration(Math.round(total / weeks)), duration(Math.max(...totals))) : B.noHistory}</p><div className="b-heat-legend" aria-label={T.year.heat}>{T.year.legend.map((label, i) => <span key={label} title={label}><i className={`heat-${i}`} aria-hidden="true"/><span>{label}</span></span>)}</div></footer>
    </> : <p className="b-heat-empty">{B.noHistory}</p>}
  </section>;
}
