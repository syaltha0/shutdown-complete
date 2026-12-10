import { emptyDay, emptyInbox, type DayDoc, type InboxDoc, type Item } from './model';
import { isActive } from './tasks';
import { saveKey, updateKey } from './useDoc';

export function clearOpenLoops(date: string, ids: string[]) {
  return updateKey<DayDoc>(`day:${date}`, emptyDay, day => ({ ...day,
    tasks: day.tasks.filter(t => !isActive(t) || !ids.includes(t.id)),
  }));
}

export async function saveHandoffToLists(items: Item[], deleted: Item[] = []) {
  if (!items.length && !deleted.length) return;
  const deletedAt = new Date().toISOString();
  await updateKey<InboxDoc>('inbox', emptyInbox, inbox => ({ ...inbox,
    items: [...inbox.items, ...items.filter(t => !inbox.items.some(x => x.id === t.id))],
    trash: [...(inbox.trash ?? []), ...deleted.filter(t => !(inbox.trash ?? []).some(x => x.item.id === t.id)).map(item => ({ item, deletedAt }))],
  }));
  await saveKey('inbox');
}

/** Destination first; retries retain the existing task, including its original due date. */
export async function handoffTasks(from: string, to: string, tasks: Item[], selected: string[]) {
  if (to <= from) return;
  if (tasks.length) {
    const destination = `day:${to}`;
    await updateKey<DayDoc>(destination, emptyDay, day => ({ ...day,
      tasks: [...day.tasks, ...tasks.filter(t => !day.tasks.some(x => x.id === t.id)).map(t => ({ ...t, since: t.since ?? from }))],
    }));
  }
  await clearOpenLoops(from, selected);
}
