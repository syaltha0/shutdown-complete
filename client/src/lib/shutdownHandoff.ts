import { emptyDay, emptyInbox, type DayDoc, type InboxDoc, type Item } from './model';
import { intoLists, type ListDestination } from './intoLists';
import { isActive } from './tasks';
import { saveKey, updateKey } from './useDoc';

export type { ListDestination };

export async function clearOpenLoops(date: string, ids: string[]) {
  const key = `day:${date}`;
  await updateKey<DayDoc>(key, emptyDay, day => ({ ...day,
    tasks: day.tasks.filter(t => !isActive(t) || !ids.includes(t.id)),
  }));
  await saveKey(key);
}

export async function saveHandoffToLists(items: Item[], deleted: Item[] = [], destination?: ListDestination) {
  if (!items.length && !deleted.length) return [];
  const deletedAt = new Date().toISOString();
  let saved: { task: Item; listName?: string }[] = [];
  await updateKey<InboxDoc>('inbox', emptyInbox, inbox => {
    const next = intoLists(inbox, items, deleted, destination, deletedAt);
    saved = next.saved.map(task => ({ task, listName: inbox.lists?.find(list => list.id === task.list)?.name }));
    return next.inbox;
  });
  await saveKey('inbox');
  return saved;
}

/** Destination first; retries retain the existing task, including its original due date. */
export async function handoffTasks(from: string, to: string, tasks: Item[]) {
  if (to <= from || !tasks.length) return [];
  const destination = `day:${to}`;
  const saved: Item[] = [];
  await updateKey<DayDoc>(destination, emptyDay, day => {
    const updated = [...day.tasks];
    for (const source of tasks) {
      const existing = updated.find(t => t.id === source.id);
      const task = existing ?? { ...source, since: source.since ?? from };
      if (!existing) updated.push(task);
      saved.push(task);
    }
    return { ...day, tasks: updated };
  });
  await saveKey(destination);
  return saved;
}
