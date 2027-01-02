interface LinkableItem {
  id: string;
  text?: string;
  done: boolean;
  /** the same to-do as the one it serves, taken one scale closer */
  same?: true;
  cancelled?: boolean;
  up?: { key: string; id: string };
}

export interface GoalProgress {
  done: number;
  total: number;
  donePct: number;
  weekIndex: number;
  totalWeeks: number;
  elapsedPct: number;
}

interface GoalProgressInput {
  goalKey: string;
  goalId: string;
  weeks: string[];
  currentWeek: string;
  monthDocs?: Map<string, { goals?: LinkableItem[]; priorities?: LinkableItem[]; todos?: LinkableItem[] }> | null;
  weekDocs?: Map<string, { items?: LinkableItem[]; priorities?: LinkableItem[]; todos?: LinkableItem[] }> | null;
  dayDocs?: Map<string, { tasks?: LinkableItem[] }> | null;
}

type GoalDocs = Pick<GoalProgressInput, 'goalKey' | 'goalId' | 'monthDocs' | 'weekDocs' | 'dayDocs'>;
export interface LinkedItem { key: string; item: LinkableItem }

/**
 * The items that serve a goal across the period's month, week, and day documents, each with the document it is in.
 * Supports both direct links to the goal and transitive links (e.g. day task -> week item -> month goal -> quarter goal).
 */
export function linkedItems({ goalKey, goalId, monthDocs, weekDocs, dayDocs }: GoalDocs): LinkedItem[] {
  const matchedParents = new Set<string>([`${goalKey}#${goalId}`]);
  const seen = new Set<string>();
  const linked: LinkedItem[] = [];

  const collect = (
    docs: Map<string, Record<string, LinkableItem[] | undefined>> | undefined,
    ...fields: string[]
  ) => {
    if (!docs) return;
    for (const [docKey, doc] of docs.entries()) {
      const list = fields.flatMap((field) => doc?.[field] ?? []);
      for (const item of list) {
        if (!item.up) continue;
        const parentRef = `${item.up.key}#${item.up.id}`;
        if (!matchedParents.has(parentRef)) continue;
        const itemRef = `${docKey}#${item.id}`;
        if (seen.has(itemRef)) continue;
        seen.add(itemRef);
        if (!item.cancelled) linked.push({ key: docKey, item });
        matchedParents.add(itemRef);
      }
    }
  };

  collect(monthDocs as Map<string, Record<string, LinkableItem[] | undefined>> | undefined, 'goals', 'priorities', 'todos');
  collect(weekDocs as Map<string, Record<string, LinkableItem[] | undefined>> | undefined, 'items', 'priorities', 'todos');
  collect(dayDocs as Map<string, Record<string, LinkableItem[] | undefined>> | undefined, 'tasks');
  return linked;
}

/** Computes goal progress from its linked items. Returns null when no items are linked to the goal. */
export function computeGoalProgress(input: GoalProgressInput): GoalProgress | null {
  const { weeks, currentWeek } = input;
  const linked = linkedItems(input);
  if (linked.length === 0) return null;

  const total = linked.length;
  const done = linked.filter(({ item }) => item.done).length;
  const donePct = Math.round((done / total) * 100);

  const totalWeeks = Math.max(1, weeks.length);
  const idx = weeks.indexOf(currentWeek);
  let weekIndex = 0;
  let elapsedPct = 0;
  if (idx >= 0) {
    weekIndex = idx + 1;
    elapsedPct = Math.round((weekIndex / totalWeeks) * 100);
  } else if (weeks.length > 0 && currentWeek > weeks[weeks.length - 1]) {
    weekIndex = totalWeeks;
    elapsedPct = 100;
  }

  return { done, total, donePct, weekIndex, totalWeeks, elapsedPct };
}
