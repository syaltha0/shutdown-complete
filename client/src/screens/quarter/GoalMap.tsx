// The quarter's goals against its weeks: which weeks had work for each goal, how much of it is done, and which goals
// nothing serves. The work is what the links between the plans already say (lib/goalProgress.ts); nothing is stored here.
import { useState } from 'react';
import { IconRight } from '../../components/Icons';
import { monthName, displayWeekOf as weekOf, weekNumber } from '../../lib/dates';
import { linkedItems, type LinkedItem } from '../../lib/goalProgress';
import { useT } from '../../lib/i18n';
import type { DayDoc, Item, MonthDoc, WeekDoc } from '../../lib/model';
import { onLinkClick } from '../../lib/router';

export interface GoalDocs {
  monthDocs: Map<string, MonthDoc> | null;
  weekDocs: Map<string, WeekDoc> | null;
  dayDocs: Map<string, DayDoc> | null;
}

/** A goal's work by week. A to-do taken into a day is the same one as in its week: it counts once. */
export function goalWeeks(goalKey: string, goal: Item, docs: GoalDocs) {
  const linked = linkedItems({ goalKey, goalId: goal.id, ...docs });
  const refs = new Set(linked.map(({ key, item }) => `${key}#${item.id}`));
  const months: LinkedItem[] = [], weeks = new Map<string, LinkedItem[]>();
  for (const entry of linked) {
    const [kind, id] = entry.key.split(':');
    if (kind === 'month') { months.push(entry); continue; }
    const { up, same } = entry.item;
    if (kind === 'day' && same && up && refs.has(`${up.key}#${up.id}`)) continue;
    const week = kind === 'day' ? weekOf(id) : id;
    weeks.set(week, [...(weeks.get(week) ?? []), entry]);
  }
  return { linked, months, weeks };
}

const IDLE = 2;

export function GoalMap({ goalKey, goals, weeks, own, current, docs }: {
  goalKey: string;
  goals: Item[];
  /** every week shown, with the ones shared with the quarters beside */
  weeks: string[];
  /** the weeks counted in this quarter */
  own: string[];
  current: string;
  docs: GoalDocs;
}) {
  const T = useT(), W = T.quarterMap;
  const [open, setOpen] = useState<string | null>(null);
  const columns = { gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` };
  const side = (w: string) => `${w === current ? ' is-current' : ''}${own.includes(w) ? '' : ' is-edge'}`;
  // only whole weeks that have gone by, and the one under way, can be idle
  const elapsed = own.filter((w) => w <= current);

  return <div className="q-map">
    <div className="q-map-row q-map-head" aria-hidden="true">
      <span />
      <span className="q-map-cells num" style={columns}>{weeks.map((w) => <span key={w} className={side(w).trim()}>{weekNumber(w)}</span>)}</span>
    </div>
    <ul>{goals.map((goal) => {
      const work = goalWeeks(goalKey, goal, docs);
      const done = work.linked.filter(({ item }) => item.done).length;
      const last = elapsed.findLastIndex((w) => work.weeks.has(w));
      const idle = elapsed.length - 1 - last;
      const ended = !own.includes(current) && own[own.length - 1] < current;
      const warn = goal.done ? null : !work.linked.length ? W.unplanned : !work.weeks.size ? W.monthOnly : !ended && idle >= IDLE ? W.idle(idle) : null;
      const note = warn ?? (work.linked.length ? W.linked(done, work.linked.length) : '');
      const shown = open === goal.id;
      return <li key={goal.id}>
        <button type="button" className="q-map-row" aria-expanded={shown}
          onClick={() => setOpen(shown ? null : goal.id)}>
          <span className="q-map-goal"><IconRight /><span>
            {goal.done ? <s>{goal.text}</s> : goal.text}
            {note && <small className={warn ? 'is-warn' : undefined}>{note}</small>}
            <span className="sr-only">{W.inWeeks(work.weeks.size)}</span>
          </span></span>
          <span className="q-map-cells" style={columns} aria-hidden="true">{weeks.map((w) => {
            const items = work.weeks.get(w) ?? [], part = items.length ? items.filter(({ item }) => item.done).length / items.length : 0;
            return <span key={w} className={side(w).trim()}><i className={items.length ? 'has-work' : undefined}>{part > 0 && <b style={{ height: `${part * 100}%` }} />}</i></span>;
          })}</span>
        </button>
        {shown && <div className="q-map-work">
          {work.weeks.size === 0 && <p className="muted">{W.none}</p>}
          {work.months.length > 0 && <ul>{work.months.map(({ key, item }) => <li key={`${key}/${item.id}`}>
            <a className="card-link" href={`/month/${key.slice(6)}`} onClick={onLinkClick}>{monthName(key.slice(6))}</a>
            <span>{item.done ? <s>{item.text}</s> : item.text}</span>
          </li>)}</ul>}
          {work.weeks.size > 0 && <ul>{[...work.weeks.keys()].sort().flatMap((w) => work.weeks.get(w)!.map(({ key, item }, i) => <li key={`${key}/${item.id}`}>
            {i === 0 ? <a className="card-link" href={`/week/${w}`} onClick={onLinkClick}>{T.weekN(weekNumber(w))}</a> : <span />}
            <span>{item.done ? <s>{item.text}</s> : item.text}</span>
          </li>))}</ul>}
        </div>}
      </li>;
    })}</ul>
    <p className="q-map-legend" aria-hidden="true">
      <span><i className="has-work" />{W.legend.planned}</span>
      <span><i className="has-work"><b style={{ height: '50%' }} /></i>{W.legend.part}</span>
      <span><i className="has-work"><b style={{ height: '100%' }} /></i>{W.legend.done}</span>
    </p>
  </div>;
}
