// What a planning flow (day, week, month, quarter, year) holds until it is saved: its lists, what was carried over from
// the plan before, and where each item goes. Nothing reaches a document before "Save the plan"; a plan left half-way
// waits in this tab, so looking something up on another screen does not lose it.
import { useCallback, useState } from 'react';
import { carriedInto, leftOpen, planItems, PLAN_LISTS, sameLink, takenFrom, type Offer, type PlanList } from './links';
import { mergeDocs } from './merge';
import type { Item } from './model';

export type Lists = Record<PlanList, Item[]>;
export interface PlanDraft {
  step: number;
  /** the lists as the document had them when planning began: what the person's changes are measured against */
  base: Lists;
  lists: Lists;
  /** an item of the plan before (or of the task lists) -> the item made from it here */
  carried: Record<string, string>;
  /** item -> the places it goes (days, weeks, months, quarters or free hours, by their id) */
  assign: Record<string, string[]>;
  /** other answers of the flow (an intention, a season, the key task) */
  answers: Record<string, string>;
}
export type Left = { list: PlanList; item: Item };

const norm = (s: string) => s.trim().toLocaleLowerCase();
export const sameWords = (a: string, b: string) => norm(a) === norm(b);

/** The three lists a document holds (a day keeps all its tasks in one: the to-dos). */
export const listsOfPlan = (key: string, doc: object | null | undefined): Lists => (key.startsWith('day:')
  ? { goals: [], priorities: [], todos: planItems(key, doc, 'todos') }
  : { goals: planItems(key, doc, 'goals'), priorities: planItems(key, doc, 'priorities'), todos: planItems(key, doc, 'todos') });

/** What the plan before left open and this one does not hold yet. */
export function leftFor(key: string, doc: object | null | undefined, prevKey: string, prev: object | null | undefined): Left[] {
  const held = planItems(key, doc);
  return leftOpen(prevKey, prev).filter(({ item }) => !held.some((x) => sameWords(x.text, item.text)
    // a to-do of the plan above taken into this one already is there under its own words
    || (!!carriedInto(key, item).same && !!x.same && sameLink(x.up, item.up))));
}

/** Brings an item of the plan before along, or leaves it behind again. */
export function carry(d: PlanDraft, { list, item }: Left, on: boolean, make: (item: Item) => Item): PlanDraft {
  const was = d.carried[item.id];
  if (on === !!was) return d;
  if (on) {
    const made = make(item);
    return { ...d, lists: { ...d.lists, [list]: [...d.lists[list], made] }, carried: { ...d.carried, [item.id]: made.id } };
  }
  const { [item.id]: _, ...carried } = d.carried;
  const { [was]: _gone, ...assign } = d.assign;
  return { ...d, lists: { ...d.lists, [list]: d.lists[list].filter((x) => x.id !== was) }, carried, assign };
}
/** Whether a carried item is still in the plan (it can be deleted while writing). */
export const isCarried = (d: PlanDraft, id: string) => !!d.carried[id] && PLAN_LISTS.some((l) => d.lists[l].some((x) => x.id === d.carried[id]));

export function begin(key: string, doc: object | null | undefined, left: Left[] = [], make: (item: Item) => Item = (i) => carriedInto(key, i)): PlanDraft {
  const lists = listsOfPlan(key, doc);
  return left.reduce((d, x) => carry(d, x, true, make), { step: 0, base: lists, lists, carried: {}, assign: {}, answers: {} } as PlanDraft);
}

/** Takes an item of a plan above into this one, or puts it back (an item the document already had stays). */
export function take(d: PlanDraft, o: Offer, list: PlanList = o.list): PlanDraft {
  const link = { key: o.key, id: o.item.id }, held = d.lists[list].find((x) => sameLink(x.up, link));
  if (!held) return { ...d, lists: { ...d.lists, [list]: [...d.lists[list], takenFrom(o.key, o.item, o.list)] } };
  if (d.base[list].some((x) => x.id === held.id)) return d;
  const { [held.id]: _, ...assign } = d.assign;
  return { ...d, lists: { ...d.lists, [list]: d.lists[list].filter((x) => x.id !== held.id) }, assign };
}

/** The list to write: the person's changes on top of what the document has now (another device may have added to it). */
export function joined(base: Item[], mine: Item[], now: Item[]): Item[] {
  const written = mine.filter((x) => x.text.trim());
  const merged = mergeDocs({ items: base }, { items: written }, { items: now });
  if (merged) return (merged.value as { items: Item[] }).items;
  // the same item was changed on both sides: what was decided here stands, and nothing the other side added is lost
  return [...written, ...now.filter((x) => !base.some((b) => b.id === x.id) && !written.some((y) => y.id === x.id))];
}

/** What a place (a day, a week, a month) already holds, with the items that came from this plan under the plan's own ids. */
export function heldAt(key: string, rows: Item[], placeKey: string, doc: object | null | undefined): Item[] {
  return planItems(placeKey, doc).map((x) => {
    const row = rows.find((r) => sameLink(x.up, { key, id: r.id }) || (placeKey.startsWith('day:') && sameWords(x.text, r.text)));
    return row ? { ...x, id: row.id } : x;
  });
}

const HOURS = 24;
type Kept = { at: number; draft: PlanDraft };
const nameOf = (user: string, key: string) => `sc-plan:${user}:${key}`;
function read(name: string): PlanDraft | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(name) ?? 'null') as Kept | null;
    return kept && Date.now() - kept.at < HOURS * 3600e3 && kept.draft?.lists && kept.draft.base ? kept.draft : null;
  } catch { return null; }
}

/** The draft of one plan. `start` makes a new one and is null while the documents it needs are still on their way. */
export function usePlanDraft(user: string, key: string, start: (() => PlanDraft) | null) {
  const name = nameOf(user, key);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [resumed, setResumed] = useState(false);
  let now = draft;
  if (!now && start) {
    const kept = read(name);
    now = kept ?? start();
    setDraft(now);
    if (kept) setResumed(true);
  }
  const keep = (d: PlanDraft) => { try { sessionStorage.setItem(name, JSON.stringify({ at: Date.now(), draft: d } satisfies Kept)); } catch { /* private mode: it lasts as long as the screen */ } };
  const change = useCallback((fn: (d: PlanDraft) => PlanDraft) => setDraft((d) => {
    if (!d) return d;
    const next = fn(d);
    if (next !== d) keep(next);
    return next;
  }), [name]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Only moves between the steps: nothing worth keeping changed, unless something already is kept. */
  const go = useCallback((step: number) => { setResumed(false); setDraft((d) => {
    if (!d) return d;
    const next = { ...d, step };
    if (read(name)) keep(next);
    return next;
  }); }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  const forget = useCallback(() => { try { sessionStorage.removeItem(name); } catch { /* private mode */ } }, [name]);
  const restart = () => { forget(); setResumed(false); setDraft(null); };
  return { draft: now, change, go, forget, restart, resumed };
}
