// Constants and small helpers shared by the task screen and its parts.
import { toDay } from '../DayTaskLists';
import {  emptyDay, emptyInbox, uid, type DayDoc, type InboxDoc, type Item, type LabelColor, type TaskTemplateItem } from '../../lib/model';
import {  offerUndo } from '../../lib/undo';
import { updateKey } from '../../lib/useDoc';


export const TINTS: LabelColor[] = ['blue', 'green', 'amber', 'red', 'grey'];
export const noTasks: Item[] = [];
/** reminders, in minutes before the due time */
export const REMINDS = [0, 5, 15, 30, 60, 120, 1440];
export function safeUrl(v?: string): string | undefined {
  const s = (v ?? '').trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : undefined;
  } catch {
    return undefined;
  }
}
export const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };

/** One task put on a day, with an undo that takes it back off and returns the task as it was. */
export async function planOn(t: Item, date: string, message: string, T: import('../../lib/words/en').Words, onUndone?: () => void) {
  const ids = await toDay([t], date, T);
  if (!ids.length) return;
  offerUndo(message, () => {
    updateKey<DayDoc>(`day:${date}`, emptyDay, (d) => ({ ...d, tasks: d.tasks.filter((x) => !ids.includes(x.id)) }));
    updateKey<InboxDoc>('inbox', emptyInbox, (b) => ({ ...b, items: b.items.some((x) => x.id === t.id) ? b.items.map((x) => (x.id === t.id ? t : x)) : [...b.items, t] }));
    onUndone?.();
  });
}
export const forTemplate = ({ text, estimate, tags, notes, priority, steps }: Item): TaskTemplateItem => ({
  text, estimate, tags: tags?.slice(), notes, priority, steps: steps?.map(forTemplate),
});

export const fromTemplate = ({ text, estimate, tags, notes, priority, steps }: TaskTemplateItem): Item => ({
  id: uid(), text, done: false, estimate, tags: tags?.slice(), notes, priority, steps: steps?.map(fromTemplate),
});

