import { CardHead } from "./CardHead";
import { addDays, clockOf, fmtDay, longDate } from "../../lib/dates";
import { onLinkClick } from "../../lib/router";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { pick, shows, STREAK_DAYS } from "./options";
export function Streak({ T, day, t, docOf, B, now, plan, monday, options, size }: OverviewData & { options?: HomeOptions; size?: string }) {
  // a small card shows a week of squares and leaves the month figures out; each part can also be turned off
  const shown = size === 'small' ? 7 : pick(options, 'days', STREAK_DAYS, 14);
  const showDays = shows(options, 'days'), showStats = shows(options, 'stats') && size !== 'small', showAction = shows(options, 'action');
  let streak = 0;
  for (let d = day?.shutdown.done ? t : addDays(t, -1);
    streak < 60 && docOf(d)?.shutdown.done; d = addDays(d, -1)) streak++;
  let best = 0, run = 0;
  for (let i = 89; i >= 0; i--) {
    run = docOf(addDays(t, -i))?.shutdown.done ? run + 1 : 0;
    best = Math.max(best, run);
  }
  const elapsed = Number(t.slice(8));
  const count = Array.from({ length: elapsed }, (_, i) => addDays(t, -i)).filter(d => docOf(d)?.shutdown.done).length;
  const closed = !!day?.shutdown.done;
  const at = day?.shutdown.at ? new Date(day.shutdown.at) : null;
  const square = (d: string) => {
    const done = !!docOf(d)?.shutdown.done;
    const weekend = [0, 6].includes(new Date(d + "T12:00:00").getDay());
    const label = `${longDate(d)} · ${done ? B.streakClosed : B.streakPending}`;
    return <a key={d} href={`/day/${d}`} onClick={onLinkClick} title={label} aria-label={label} aria-current={d === t ? "date" : undefined}
      className={[done ? "on" : "", weekend ? "weekend" : "", d === t ? "today" : ""].join(" ")} />;
  };
  // five whole weeks ending with this one: they stand in for the row of squares where the card is tall enough
  const weeks = Array.from({ length: 35 }, (_, i) => addDays(monday, i - 28));
  const nearEnd = now >= (plan.length ? Math.max(...plan.map(b => b.end)) - 30 : 17 * 60);
  return <section className={`panel b-streak${closed ? " is-closed" : ""}`}>
    <CardHead title={<>{T.streak}</>} />
    <div className="b-streak-top">
      <div className="b-streak-summary"><strong className="b-streak-number num b-number-lg">{streak}</strong><span>{B.streakUnit(streak)}</span></div>

    </div>
    {showDays && <div className="b-streak-room">
      <div className="b-streak-days" aria-label={B.streakRecent}>{Array.from({ length: shown }, (_, i) => addDays(t, i - shown + 1)).map(square)}</div>
      <div className="b-streak-weeks" aria-label={B.streakRecent}>
        {weeks.slice(0, 7).map(d => <small key={d} aria-hidden="true">{fmtDay(d, { weekday: "narrow" })}</small>)}
        {weeks.filter(d => d <= t).map(square)}
      </div>
    </div>}
      {showStats && <dl className="b-streak-stats b-number-sm">
        <div><dt>{B.streakMonthLabel}</dt><dd className="num">{count}<small>/{elapsed}</small></dd></div>
        <div title={B.streakWindow}><dt>{B.streakBestLabel}</dt><dd className="num">{best}</dd></div>
      </dl>}
    {!showAction ? null : closed ? <span className="b-streak-status">{at && Number.isFinite(at.getTime()) ? B.streakDoneAt(clockOf(at)) : B.streakClosed}</span>
      : <a className="b-act" href={`/shutdown/${t}`} onClick={onLinkClick}><span>{!streak ? B.streakStart : nearEnd ? B.streakRun : B.streakTonight}</span><span aria-hidden="true">›</span></a>}
  </section>;
}
