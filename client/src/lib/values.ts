import type { DayDoc, Settings, ValueDef } from './model';
import { addWeeks, displayWeekOf, displayWeekStart, today } from './dates';

type ValueSettings = Pick<Settings, 'values' | 'valueWeeks'>;

/** Weeks remembered when the list changes for the first time. */
const BACK = 11;

export const activeValues = (s: ValueSettings) => (s.values ?? []).filter((v) => !v.archived);

// counted from Monday 2024-01-01; the half day absorbs a week that starts on Saturday or Sunday
const weekNumber = (week: string) => Math.round((Date.parse(displayWeekStart(week)) - Date.parse('2024-01-01')) / 604800000);

/** The value a week looks at most closely: they take turns, one a week, in the list's order. Until the list changes the
 *  turn is counted from the date, the same on every device; a change writes the weeks so far down (`changeValues`), and
 *  the turn goes on from there. Nothing for a list of one, or for a past week whose value is deleted. */
export function valueOfWeek(s: ValueSettings, week: string, now = displayWeekOf(today())): ValueDef | undefined {
  const list = activeValues(s), turns = s.valueWeeks ?? {}, past = week < now;
  const written = (past ? s.values ?? [] : list).find((v) => v.id === turns[week]);
  if (written || (past && turns[week])) return written;
  if (list.length < 2) return undefined;
  const last = Object.keys(turns).filter((w) => w < week && list.some((v) => v.id === turns[w])).sort().at(-1);
  // earlier than anything written down: the list of that time is not known
  if (!last && past && Object.keys(turns).length) return undefined;
  const n = last ? list.findIndex((v) => v.id === turns[last]) + weekNumber(week) - weekNumber(last) : weekNumber(week);
  return list[((n % list.length) + list.length) % list.length];
}

/** Changes the list without changing which value this week and the weeks before it had. When this week's own value leaves
 *  the list, the one after it takes its place. */
export function changeValues<S extends ValueSettings>(s: S, change: (list: ValueDef[]) => ValueDef[], now = displayWeekOf(today())): S {
  const turns = { ...s.valueWeeks }, last = Object.keys(turns).filter((w) => w < now).sort().at(-1);
  for (let w = last ?? addWeeks(now, -BACK); w <= now; w = addWeeks(w, 1)) {
    const value = valueOfWeek(s, w, now);
    if (value) turns[w] = value.id;
  }
  const values = change(s.values ?? []), before = activeValues(s), after = activeValues({ values });
  const at = before.findIndex((v) => v.id === turns[now]);
  const stays = [...before.slice(Math.max(0, at)), ...before.slice(0, Math.max(0, at))].find((v) => after.some((x) => x.id === v.id));
  if (stays && turns[now]) turns[now] = stays.id; else delete turns[now];
  return { ...s, values, valueWeeks: turns };
}

/** The list with its values in the order of `ids`; archived ones keep their place between them. */
export function orderValues(list: ValueDef[], ids: string[]): ValueDef[] {
  const byId = new Map(list.map((v) => [v.id, v])), listed = new Set(ids), next = ids.filter((id) => byId.has(id));
  let i = 0;
  return list.map((v) => listed.has(v.id) ? byId.get(next[i++])! : v);
}

/** Gives a week another value; the weeks after it go on from that one. What was before stays as it was. */
export function setWeekValue<S extends ValueSettings>(s: S, week: string, id: string, now = displayWeekOf(today())): S {
  const kept = changeValues(s, (list) => list, now);
  return { ...kept, valueWeeks: { ...kept.valueWeeks, [week]: id } };
}

/** What a value means: its owner's own words, or for one of Franklin's virtues the precept he gave it. */
export function noteOf(value: ValueDef, words: { franklin: readonly string[]; precepts: readonly string[] }): string {
  return value.note ?? words.precepts[words.franklin.indexOf(value.name.trim())] ?? '';
}

export const valueKept = (day: DayDoc | null | undefined, id: string) => !!day?.values?.includes(id);

export function toggleValue(day: DayDoc, id: string): DayDoc {
  const rest = (day.values ?? []).filter((x) => x !== id);
  return { ...day, values: valueKept(day, id) ? rest : [...rest, id] };
}
