import { CardHead } from "./CardHead";
import { IconOk } from "../Icons";
import { useLayoutEffect, useRef, useState } from "react";
import { habitStats, habitsToday, planned, habitState, isHabit, tickToday } from '../../lib/habits';
import { featureOn } from "../../lib/model";
import { addDays, fmtDay, longDate } from "../../lib/dates";
import { onLinkClick } from "../../lib/router";
import { RoundAction } from "./RoundAction";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { chosen, shows } from "./options";

/**
 * Today's habits (user, 2026-11-21): a row each with the tick for today, the name, the last seven days as the small
 * blue squares of the Habits screen (today ringed, days off and skips told apart) and the habit's own run on the
 * right; the weekday letters sit once above the squares. More habits than fit scroll inside the tile.
 */
export function Habits({ T, settings, day, update, B, recent, docOf, t, options }: OverviewData & { options?: HomeOptions }) {
  const every = featureOn(settings, "habits") ? settings.metrics.filter((m) => isHabit(m) && !m.archived) : [];
  // the card's option: only the chosen habits (when some of them still exist), else every habit
  const only = new Set(chosen(options));
  const selected = only.size ? every.filter(h => only.has(h.id)) : [];
  const picked = selected.length ? selected : every;
  // and, when asked, only the ones planned for today; the last seven days and each run can be left out
  const habits = options?.due === true ? picked.filter((h) => planned(h, t)) : picked;
  const showWeek = shows(options, "week"), showRun = shows(options, "run");
  // the same rule as the Habits page and the closing card: done today, or still open (planned, not skipped, quota not yet met)
  const todays = habitsToday(habits, t, docOf), due = todays.list, done = todays.done;
  // as many whole rows as the tile holds; the rest behind one "+n more" row instead of a half-cut row
  const list = useRef<HTMLDivElement>(null);
  // Start with the phone limit so short lists can size naturally before measuring.
  const [fit, setFit] = useState(4);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      if (window.matchMedia("(max-width: 860px)").matches) { setFit(Math.min(4, habits.length)); return; }
      const row = el.querySelector<HTMLElement>('.b-habit-row');
      // with no row shown (the card was too short a moment ago) the usual height stands in, or it could never grow back
      const h = row?.getBoundingClientRect().height || 25, rows = Math.floor((el.clientHeight + 2) / h);
      // otherwise n habit rows, the last one's bottom rule (1px) and the 20px "+n more" row must all fit
      setFit(rows >= habits.length ? habits.length : Math.max(0, Math.floor((el.clientHeight - 21) / h))); // no room for one: only "+n more"
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [habits.length]);
  const shown = habits.slice(0, fit), hidden = habits.length - shown.length;
  const week = showWeek && habits.length ? [...recent].reverse().map(date => ({
    date, doc: docOf(date), label: longDate(date),
  })) : [];
  const history = showRun && shown.length ? Array.from({ length: 60 }, (_, i) => addDays(t, i - 59)) : [];
  return (
    <section className={`panel b-habits${habits.length <= 2 ? " is-sparse" : ""}${habits.length ? "" : " is-empty"}${showWeek ? "" : " no-week"}${showRun ? "" : " no-run"}`}>
      <CardHead title={T.nav.habits} aside={<>{habits.length > 0 && <a className="b-habits-count num" href="/habits" onClick={onLinkClick} aria-label={`${B.habitsToday(done, due.length)} · ${B.habitsOpen}`}><span aria-live="polite">{B.habitsToday(done, due.length)}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></a>}</>} />
      {habits.length > 0 ? <>
        {due.length > 0 && <div className="b-habits-progress" aria-hidden="true"><i style={{ width: `${(done / due.length) * 100}%` }} /></div>}
        <div className="b-habit-days" aria-hidden="true"><span />{week.map(({date}) => <span key={date} className={date === t ? "today" : ""}>{fmtDay(date, { weekday: "narrow" })}</span>)}<span /></div>
        <div className={`b-habit-list${hidden ? "" : " is-all"}`} ref={list} role="group" aria-label={T.nav.habits}>
          {shown.map(m => {
            const state = habitState(m, day), checked = state === "done", due = planned(m, t);
            const weekly = m.frequency?.mode === "weekly";
            const run = showRun ? habitStats(m, history, docOf, t).streak : 0;
            return <div className={`b-habit-row${checked ? " is-done" : ""}`} key={m.id} data-habit={m.id}>
              <button type="button" className={`b-chip${checked ? " on" : ""}${state === "skipped" ? " skipped" : ""}`} disabled={!due} aria-label={m.name} aria-pressed={checked}
                title={!due ? B.habitsOff : state === "skipped" ? B.habitsSkipped : undefined}
                onClick={() => update((d) => tickToday(m, d))}>
                <i aria-hidden="true">{checked ? <svg viewBox="0 0 16 16"><path d="m4 8 3 3 5-6" /></svg> : state === "skipped" ? <svg viewBox="0 0 16 16"><path d="m5 11 6-6" /></svg> : null}</i><span title={m.name}>{m.name}</span>
              </button>
              <div className="b-habit-week" aria-label={B.habitsWeek}>
                {week.map(({date, doc, label: dayLabel}) => {
                  const s = habitState(m, doc, date), value = s === "done";
                  const label = s === "skipped" ? `${dayLabel} · ${B.habitsSkipped}` : B.habitsDay(dayLabel, value);
                  return <span key={date} className={[value ? "done" : "", s === "skipped" ? "skipped" : "", !planned(m, date) ? "off" : "", date === t ? "today" : ""].filter(Boolean).join(" ")} data-date={date} data-done={value} role="img" aria-label={label} title={label} />;
                })}
              </div>
              <span className="b-habit-run num" title={showRun ? B.habitsRun(run, weekly) : undefined}>{showRun && (run ? B.habitsRunShort(run, weekly) : "–")}</span>
            </div>;
          })}
          {hidden > 0 && <a className="b-habit-more" href="/habits" onClick={onLinkClick}>{B.habitsMore(hidden)}<span aria-hidden="true">›</span></a>}
        </div>
        {due.length > 0 && done === due.length && <small className="b-habits-summary b-habits-complete m-settle"><span className="m-settle-tick" aria-hidden="true"><IconOk /></span>{B.habitsComplete}</small>}
      </> : <RoundAction href="/habits" title={B.habitsAdd} hint={B.roundHabits} />}
    </section>
  );
}
