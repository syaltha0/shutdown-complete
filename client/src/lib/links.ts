// How the plans hang together. The scales serve each other: a month goal serves a season (quarter) goal, a week's
// item a month goal, a day's task an item of its week (Item.up). Each item can hold smaller steps (Item.steps). A task
// put on a day from a board card stays tied to it (Item.card / Card.planned): ticking the task moves the card to its
// board's last list, and a card moved there ticks the task.
import { api } from './api';
import { monthDays, monthOf, displayMonthWeeks as monthWeeks, quarterMonths, quarterOf, today, displayWeekDays as weekDays, displayWeekOf as weekOf } from './dates';
import {
  emptyBoards, emptyDay, emptyTeam, uid, type Board, type BoardsDoc, type CardLink, type DayDoc, type Item, type ItemLink, type ProjectData, type TeamDoc,
} from './model';
import { refreshKey, saveKey, updateKey } from './useDoc';

/** The items of `items` that serve the item `id` of the document `key`. */
export const servingOf = (items: Item[], key: string, id: string) => items.filter((x) => x.up?.key === key && x.up.id === id);

/** One of the plans an item can serve, as offered in the "serves" picker. */
export interface Choice { key: string; id: string; text: string; done: boolean; where: string }
export const choicesOf = (key: string, items: Item[] | undefined, where: string): Choice[] =>
  (items ?? []).filter((x) => x.text.trim()).map((x) => ({ key, id: x.id, text: x.text, done: x.done, where }));
export const linkOf = (c: Choice): ItemLink => ({ key: c.key, id: c.id });
export const sameLink = (a: ItemLink | undefined, b: ItemLink | undefined) => !!a && !!b && a.key === b.key && a.id === b.id;

/** Where an item that breaks a plan down goes: the scale below, at its current part if that lies inside, else its first. */
export function belowKey(key: string): string | null {
  const t = today();
  const [kind, id] = key.split(':');
  if (kind === 'quarter') { const ms = quarterMonths(id); return `month:${ms.includes(monthOf(t)) ? monthOf(t) : ms[0]}`; }
  if (kind === 'month') { const ws = monthWeeks(id); return `week:${ws.includes(weekOf(t)) ? weekOf(t) : ws.find((w) => weekDays(w).some((d) => monthDays(id).includes(d))) ?? ws[0]}`; }
  if (kind === 'week') { const ds = weekDays(id); return `day:${ds.includes(t) ? t : ds[0]}`; }
  return null;
}
/** The three lists of a plan: what it is for, what comes first, and what is to be done. */
export type PlanList = 'goals' | 'priorities' | 'todos';
export const PLAN_LISTS: PlanList[] = ['goals', 'priorities', 'todos'];
/** The field a document keeps a list in (a week's goals are its `items`; a day has one list for all). */
export const fieldOf = (key: string, list: PlanList) => (key.startsWith('day:') ? 'tasks' : list === 'goals' && key.startsWith('week:') ? 'items' : list);
/** One list of a plan, or all of them together. */
export const planItems = (key: string, doc: object | null | undefined, list?: PlanList): Item[] =>
  [...new Set((list ? [list] : PLAN_LISTS).map((l) => fieldOf(key, l)))].flatMap((f) => (doc as Record<string, Item[] | undefined> | null | undefined)?.[f] ?? []);
/** An item for the scale below made from one above: a to-do stays the same to-do, a goal or a priority is only served. */
export const takenFrom = (key: string, item: Item, list: PlanList): Item =>
  ({ id: Math.random().toString(36).slice(2, 10), text: item.text, done: false, up: { key, id: item.id }, ...(list === 'todos' ? { same: true as const } : {}), ...(item.estimate ? { estimate: item.estimate } : {}) });

/** Whether a day already has this task: the same one, or its own copy of the same item of a plan (a week's priority taken every day). */
export const alreadyOn = (tasks: Item[], t: Item) => tasks.some((x) => x.id === t.id || (sameLink(x.up, t.up) && x.text.trim() === t.text.trim()));

/** What a plan left open: its rows by list, without the ones done, dropped or empty. */
export const leftOpen = (key: string, doc: object | null | undefined): { list: PlanList; item: Item }[] =>
  PLAN_LISTS.flatMap((list) => planItems(key, doc, list).filter((x) => !x.done && !x.cancelled && x.text.trim()).map((item) => ({ list, item })));
/** An unfinished item as it goes on in the next plan: with its open steps, and tied to what it serves while that is still the plan above. */
export function carriedInto(key: string, { id: _, done: _done, steps, up, same, ...item }: Item): Item {
  const open = steps?.filter((s) => !s.done).map((s) => ({ ...s, id: uid() }));
  return { ...item, id: uid(), text: item.text.trim(), done: false, ...(open?.length ? { steps: open } : {}),
    ...(up && aboveKeys(key).includes(up.key) ? { up, ...(same ? { same } : {}) } : {}) };
}

export interface Offer { key: string; item: Item; list: PlanList }
/** What the plans above still have open in a list that a plan holding `held` has not taken yet. */
export const offersFrom = (above: { key: string; doc: object | null | undefined }[], list: PlanList, held: Item[]): Offer[] =>
  above.flatMap((p) => planItems(p.key, p.doc, list)
    .filter((x) => !x.done && !x.cancelled && x.text.trim() && !held.some((y) => sameLink(y.up, { key: p.key, id: x.id })))
    .map((item) => ({ key: p.key, item, list })));

/** Adds an item to the scale below that serves `parent` (the same words, to be made smaller there). */
export async function addBelow(parent: { key: string; item: Item }, list: PlanList = 'goals') {
  const key = belowKey(parent.key);
  if (!key) return null;
  const field = fieldOf(key, list);
  const empty = key.startsWith('day:') ? emptyDay() : key.startsWith('week:') ? { items: [], notes: '' } : { goals: [], notes: '', dates: [] };
  const item = takenFrom(parent.key, parent.item, list);
  await updateKey<Record<string, unknown>>(key, () => empty as unknown as Record<string, unknown>, (d) => ({ ...d, [field]: [...((d[field] as Item[]) ?? []), item] }));
  return key;
}

/** The month documents a quarter's goals are served from, the week documents a month's, the day documents a week's. */
export function belowRange(key: string): [string, string] | null {
  const [kind, id] = key.split(':');
  if (kind === 'quarter') { const ms = quarterMonths(id); return [`month:${ms[0]}`, `month:${ms[ms.length - 1]}`]; }
  if (kind === 'month') { const ws = monthWeeks(id); return [`week:${ws[0]}`, `week:${ws[ws.length - 1]}`]; }
  if (kind === 'week') { const ds = weekDays(id); return [`day:${ds[0]}`, `day:${ds[6]}`]; }
  return null;
}
/** The documents one scale up whose items this scale's items can serve. */
export function aboveKeys(key: string): string[] {
  const [kind, id] = key.split(':');
  if (kind === 'month') return [`quarter:${quarterOf(`${id}-01`)}`];
  if (kind === 'week') { const ds = weekDays(id); return [...new Set([`month:${monthOf(ds[0])}`, `month:${monthOf(ds[6])}`])]; }
  if (kind === 'day') return [`week:${weekOf(id)}`];
  return [];
}

/** A tick on a plan may have ticked the same to-do elsewhere (on the server): once it is saved, the plans around it are read again. */
export function syncChain(key: string, before: Item[], after: Item[]) {
  const was = new Map(before.map((x) => [x.id, !!x.done]));
  if (!after.some((x) => was.has(x.id) && was.get(x.id) !== !!x.done)) return;
  const near = new Set<string>();
  for (let up = [key]; up.length;) { up = up.flatMap(aboveKeys); up.forEach((k) => near.add(k)); }
  for (let down = belowKey(key); down; down = belowKey(down)) near.add(down);
  // the tick is in the store only after this change has run
  window.setTimeout(() => { void saveKey(key).then(() => near.forEach((k) => refreshKey(k, 0))).catch(() => {}); }, 0);
}

// ---------------- board cards and the tasks made from them ----------------

const boardDocKey = (project: string) => (project.startsWith('t:') ? `team:${project.slice(2)}` : 'boards');

/** Changes the board a card lives on, in its personal project or its team project. */
async function onBoard(link: Pick<CardLink, 'project' | 'board'>, fn: (b: Board) => Board) {
  const key = boardDocKey(link.project);
  const setBoards = (p: ProjectData): ProjectData => ({ ...p, boards: p.boards.map((b) => (b.id === link.board ? fn(b) : b)) });
  if (key === 'boards') {
    const pid = link.project.slice(2);
    await updateKey<BoardsDoc>('boards', emptyBoards, (d) => ({ ...d, projects: (d.projects ?? []).map((p) => (p.id === pid ? { ...p, ...setBoards(p) } : p)) }));
  } else {
    await updateKey<TeamDoc>(key, emptyTeam, setBoards);
  }
}

/** A task tied to a card was ticked: the card goes to its board's last list (if it is not there already). */
export async function cardDone(link: CardLink) {
  await onBoard(link, (b) => {
    const last = b.lists[b.lists.length - 1];
    const card = b.lists.flatMap((l) => l.cards).find((c) => c.id === link.card);
    if (!last || !card || last.cards.some((c) => c.id === card.id)) return b;
    return { ...b, lists: b.lists.map((l) => (l.id === last.id ? { ...l, cards: [...l.cards, card] } : { ...l, cards: l.cards.filter((c) => c.id !== card.id) })) };
  });
}

/** After a list of tasks changed: cards whose tasks were just ticked move to their boards' last lists. */
export function syncCards(before: Item[], after: Item[]) {
  const was = new Map(before.map((x) => [x.id, x.done]));
  for (const x of after) if (x.card && x.done && was.get(x.id) === false) cardDone(x.card).catch(() => {});
}

/** A card moved into (or out of) its board's last list: the day's task made from it is ticked (or unticked). */
export async function taskOfCard(planned: { day: string; task: string }, done: boolean) {
  const set = (d: DayDoc) => (d.tasks.some((x) => x.id === planned.task) ? { ...d, tasks: d.tasks.map((x) => (x.id === planned.task ? { ...x, done } : x)) } : d);
  // the task may have been carried to a later day: look from the day it was put on up to today
  const end = today() > planned.day ? today() : planned.day;
  const docs = await api.range<DayDoc>(`day:${planned.day}`, `day:${end}`).catch(() => []);
  const hit = docs.find((x) => x.value?.tasks.some((t) => t.id === planned.task));
  await updateKey<DayDoc>(hit ? hit.key : `day:${planned.day}`, emptyDay, set);
}

