// The three lists of a plan above the day (week, month, quarter): what it is for, what comes first and what is to be
// done. Each list offers what the plan above still has open, so a quarter's to-do can be taken into a month, a week and
// a day; what is taken stays tied to where it came from (lib/links.ts, server/src/chain.mjs).
import { SkRows } from './Skeleton';
import { useState, type ReactNode } from 'react';
import { displayWeekOf as weekOf, monthOf, quarterOf, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import {
  aboveKeys, belowRange, choicesOf, offersFrom, planItems, PLAN_LISTS, sameLink, servingOf, syncChain, takenFrom, type Choice, type Offer, type PlanList,
} from '../lib/links';
import type { DayDoc, Item } from '../lib/model';
import { useDoc, useRange } from '../lib/useDoc';
import { Checklist } from './Checklist';
import { IconCaret, IconPlus } from './Icons';
import { BrokenDown, PartOf, whereOf } from './Links';

const SHOWN = 4;

/** What a plan above still has open and this one has not taken: one press brings it here. */
export function FromAbove({ offers, onTake }: { offers: Offer[]; onTake: (o: Offer) => void }) {
  const T = useT();
  const [all, setAll] = useState(false);
  if (!offers.length) return null;
  const shown = all ? offers : offers.slice(0, SHOWN);
  return (
    <div className="from-above">
      <h3>{T.planLists.fromAbove}</h3>
      <ul>
        {shown.map((o) => (
          <li key={`${o.key}/${o.item.id}`}>
            <button type="button" aria-label={T.planLists.take(`${o.item.text} ${whereOf(o.key, T)}`)} onClick={() => onTake(o)}>
              <IconPlus /><span>{o.item.text}</span>{' '}<small className="muted">{whereOf(o.key, T)}</small>
            </button>
          </li>
        ))}
      </ul>
      {offers.length > SHOWN && <button type="button" className="card-link quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? T.planLists.less : T.planLists.more(offers.length - SHOWN)}</button>}
    </div>
  );
}

const isPast = (key: string) => {
  const [kind, id] = key.split(':'), t = today();
  return id < (kind === 'week' ? weekOf(t) : kind === 'month' ? monthOf(t) : quarterOf(t));
};

export function PlanLists<D extends object>({ planKey, doc, setItems, goals, choices, below, collapsible }: {
  collapsible?: boolean;
  planKey: string;
  doc: D | null | undefined;
  setItems: (list: PlanList, items: Item[]) => void;
  /** the goals card: its words, what stands beside its title, and what else a goal's row says */
  goals: { title: string; label: string; placeholder: string; aside?: ReactNode; line?: (g: Item, change: (p: Partial<Item>) => void) => ReactNode };
  /** what its goals can serve when that is not a list of the plan above (the year's intention) */
  choices?: Choice[];
  /** the documents one scale down */
  below: Map<string, object> | null | undefined;
}) {
  const T = useT();
  const [folded, setFolded] = useState<PlanList[]>([]);
  const [aKey = planKey, bKey = aKey] = aboveKeys(planKey);
  const { value: a } = useDoc<object>(aKey, () => ({}));
  const { value: b } = useDoc<object>(bKey, () => ({}));
  const above = aKey === planKey ? [] : aKey === bKey ? [{ key: aKey, doc: a }] : [{ key: aKey, doc: a }, { key: bKey, doc: b }];
  const kind = planKey.split(':')[0] as 'week' | 'month' | 'quarter';
  const level = kind === 'week' ? T.levels.month : kind === 'month' ? T.levels.quarter : T.levels.year;
  const every = planItems(planKey, doc);
  const past = isPast(planKey);
  const words = {
    goals,
    priorities: { title: T.planLists.priorities, label: T.planLists.priorities, placeholder: T.planLists.addPriority, aside: undefined, line: undefined },
    todos: { title: T.planLists.todos, label: T.planLists.todos, placeholder: T.planLists.addTodo, aside: undefined, line: undefined },
  };
  return <>
    {PLAN_LISTS.map((list) => {
      const w = words[list], items = planItems(planKey, doc, list), id = `plan-${list}`;
      const named = items.filter((x) => x.text.trim()), done = named.filter((x) => x.done).length;
      const serves = list === 'goals' && choices ? choices
        : above.flatMap((p) => (list === 'goals' ? ['goals' as const] : list === 'priorities' ? ['priorities' as const, 'goals' as const] : PLAN_LISTS)
          .flatMap((l) => choicesOf(p.key, planItems(p.key, p.doc, l), whereOf(p.key, T))));
      const servingFor = (g: Item) => [...(below?.entries() ?? [])].flatMap(([k, d]) => servingOf(planItems(k, d), planKey, g.id).map((item) => ({ key: k, item })));
      const offers = past ? [] : offersFrom(above, list, every);
      const change = (next: Item[]) => { setItems(list, next); syncChain(planKey, items, next); };
      const setUp = (put: (p: Partial<Item>) => void) => (up: Item['up']) => put({ up, same: undefined });
      return (
        <section className={`panel plan-list plan-${list}`} aria-labelledby={id} key={list} data-anim>
          <header>
            <h2 id={id}>{collapsible ? (
              <button type="button" className="plan-fold" aria-expanded={!folded.includes(list)}
                onClick={() => setFolded(current => current.includes(list) ? current.filter(l => l !== list) : [...current, list])}>
                {w.title}<IconCaret />
              </button>
            ) : w.title}</h2>
            {named.length > 0 && <span className="meta num">{T.of(done, named.length)}</span>}
            {w.aside}
          </header>
          {doc ? <Checklist label={w.label} items={items} placeholder={w.placeholder} steps onChange={change}
            line={(g, put) => <>
              <PartOf up={g.up} text={g.text} choices={serves} onChange={setUp(put)} level={level} place="line" />
              <BrokenDown parent={{ key: planKey, item: g }} serving={servingFor(g)} place="line" list={list} />
              {w.line?.(g, put)}
            </>}
            tools={(g, put) => <>
              <PartOf up={g.up} choices={serves} onChange={setUp(put)} level={level} place="tool" />
              <BrokenDown parent={{ key: planKey, item: g }} serving={servingFor(g)} place="tool" list={list} />
            </>} /> : <SkRows n={3} check />}
          {doc && <FromAbove offers={offers} onTake={(o) => setItems(list, [...items, takenFrom(o.key, o.item, o.list)])} />}
        </section>
      );
    })}
  </>;
}

/** On a day: the open priorities and to-dos of its week, each put among the day's tasks with one press. */
export function FromWeek({ date, week, tasks, onTake }: { date: string; week: object | null | undefined; tasks: Item[]; onTake: (t: Item) => void }) {
  const key = `week:${weekOf(date)}`;
  const open = (['priorities', 'todos'] as const).flatMap((list) => planItems(key, week, list)
    .filter((x) => !x.done && !x.cancelled && x.text.trim()).map((item) => ({ key, item, list })));
  if (!open.length || date < today()) return null;
  return <WeekOffers open={open} weekKey={key} date={date} tasks={tasks} onTake={onTake} />;
}
function WeekOffers({ open, weekKey, date, tasks, onTake }: { open: { key: string; item: Item; list: PlanList }[]; weekKey: string; date: string; tasks: Item[]; onTake: (t: Item) => void }) {
  const [from, to] = belowRange(weekKey)!;
  const { docs } = useRange<DayDoc>(from, to);
  if (!docs) return null;
  // a priority can take part in every day; a to-do is on one day of the week only
  const others = [...docs.entries()].filter(([k]) => k !== `day:${date}`).flatMap(([, d]) => d.tasks ?? []);
  const offers = open.filter((o) => !(o.list === 'todos' ? [...tasks, ...others] : tasks).some((t) => sameLink(t.up, { key: o.key, id: o.item.id })));
  return <FromAbove offers={offers} onTake={(o) => onTake(takenFrom(o.key, o.item, o.list))} />;
}
