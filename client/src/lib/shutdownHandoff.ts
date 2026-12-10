import { emptyDay, emptyInbox, type DayDoc, type InboxDoc, type Item } from './model';
import { isActive } from './tasks';
import { saveKey, updateKey } from './useDoc';

export async function clearOpenLoops(date: string, ids: string[]) {
  const key = `day:${date}`;
  await updateKey<DayDoc>(key, emptyDay, day => ({ ...day,
    tasks: day.tasks.filter(t => !isActive(t) || !ids.includes(t.id)),
  }));
  await saveKey(key);
}

export type ListDestination = 'list' | 'someday' | 'drop';

function triageItem(task: Item, destination?: ListDestination): Item {
  if (destination === 'list') {
    const reset = { ...task, someday: undefined, due: undefined, dueTime: undefined, start: undefined,
      startTime: undefined, remind: undefined, waiting: undefined, waitingNote: undefined, review: undefined };
    return reset;
  }
  if (destination === 'someday') return { ...task, someday: true };
  if (destination === 'drop') return { ...task, done: false, doneAt: undefined, cancelled: true };
  return task;
}

export async function saveHandoffToLists(items: Item[], deleted: Item[] = [], destination?: ListDestination) {
  if (!items.length && !deleted.length) return [];
  const deletedAt = new Date().toISOString();
  const saved: { task: Item; listName?: string }[] = [];
  await updateKey<InboxDoc>('inbox', emptyInbox, inbox => {
    const updated = [...inbox.items];
    for (const source of items) {
      const index = updated.findIndex(t => t.id === source.id);
      const task = triageItem(updated[index] ?? source, destination);
      if (index < 0) updated.push(task);
      else updated[index] = task;
      saved.push({ task, listName: inbox.lists?.find(list => list.id === task.list)?.name });
    }
    return { ...inbox, items: updated,
      trash: [...(inbox.trash ?? []), ...deleted.filter(t => !(inbox.trash ?? []).some(x => x.item.id === t.id)).map(item => ({ item, deletedAt }))],
    };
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
