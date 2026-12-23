import { addDays } from './dates';
import { uid, type Block, type Settings } from './model';

const OFFER_DAYS = 3;
type Part = [label: string, kind: Block['kind'], minutes: number];

/** The first days of a new planner: is an example day worth offering? (Never to an account that was set up before this existed.) */
export const starterOffered = (s: Pick<Settings, 'setupAt' | 'templates'>, date: string, today: string) =>
  !!s.setupAt && !s.templates?.length && date >= today && date <= addDays(s.setupAt, OFFER_DAYS);

/**
 * An example day from what the planner is for: the hardest thing first, a pause, something smaller, a meal, once more.
 * It keeps to the hours left in the day and never sits on what is already there. `words` are the labels (T.starterDay).
 */
export function starterBlocks({ uses, from, to, words }: { uses: string[]; from: number; to: number; words: Record<string, string> }): Block[] {
  const main: Record<string, string> = { school: 'study', work: 'focus', projects: 'project', personal: 'home' };
  const first = uses.map((u) => main[u]).find(Boolean) ?? 'focus';
  const second = uses.map((u) => main[u]).filter(Boolean)[1] ?? 'small';
  const kind = (id: string): Block['kind'] => (id === 'home' ? 'personal' : id === 'small' ? 'shallow' : 'deep');
  const noon = 12 * 60;
  const parts: (Part | number)[] = [[first, kind(first), 90], 15, [second, kind(second), 60], 15, [first, kind(first), 60]];
  const out: Block[] = [];
  let at = Math.ceil(from / 15) * 15, eaten = at > noon + 90;
  for (const part of parts) {
    if (typeof part === 'number') { at += part; continue; }
    const [label, k, minutes] = part;
    // a meal comes before the first block that would run past half past twelve
    if (!eaten && at + minutes > noon + 30 && at >= noon - 60) {
      if (at + 45 > to) break;
      out.push({ id: uid(), start: at, end: at + 45, label: words.meal, note: '', kind: 'personal' });
      at += 45; eaten = true;
    }
    if (at + minutes > to) break;
    out.push({ id: uid(), start: at, end: at + minutes, label: words[label], note: '', kind: k });
    at += minutes;
  }
  return out;
}
