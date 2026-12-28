import type { DayDoc, ValueDef } from './model';
import { displayWeekStart } from './dates';

/** The value a week looks at most closely: they take turns, one a week, in the list's order. Everyone sees the same turn on every device, so nothing is stored. */
export function valueOfWeek(values: ValueDef[], week: string): ValueDef | undefined {
  // counted from Monday 2024-01-01; the half day absorbs a week that starts on Saturday or Sunday
  const n = Math.round((Date.parse(displayWeekStart(week)) - Date.parse('2024-01-01')) / 604800000);
  return values[((n % values.length) + values.length) % values.length];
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
