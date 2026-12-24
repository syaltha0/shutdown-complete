import type { InboxDoc, Settings } from './model';
import type { Item, TaskList } from './model';

const weekdays = [
  ['pazartesi', 'monday'], ['salı', 'tuesday'], ['çarşamba', 'wednesday'],
  ['perşembe', 'thursday'], ['cuma', 'friday'], ['cumartesi', 'saturday'], ['pazar', 'sunday'],
];
const fold = (s: string) => s.toLocaleLowerCase('tr-TR');
const listToken = /(?:^|\s)#(?:"([^"\r\n]+)"|“([^”\r\n]+)”|([^\s#@"“”]+))(?=\s|$)/gu;
const listName = (m: RegExpMatchArray) => (m[1] ?? m[2] ?? m[3]).trim();
function findList(name: string, lists: TaskList[]) {
  const tr = fold(name), en = name.toLowerCase();
  return lists.find(l => l.name === name) ?? lists.find(l => fold(l.name) === tr) ??
    lists.find(l => l.name.toLowerCase() === en);
}

/** Complete only the trailing list token, leaving the rest of the entry byte-for-byte intact. */
export function listCompletions(text: string, lists: TaskList[]) {
  const match = /(?:^|\s)(#(?:"([^"\n]*)|“([^”\n]*)|([^\s#@"“”]*)))$/u.exec(text);
  if (!match) return [];
  const prefix = match[2] ?? match[3] ?? match[4];
  const tr = fold(prefix), en = prefix.toLowerCase();
  const before = text.slice(0, -match[1].length);
  const choices = [];
  for (const { id, name } of lists) {
    if (!fold(name).startsWith(tr) && !name.toLowerCase().startsWith(en)) continue;
    const token = !/[\s#@"“”]/u.test(name) ? name : !name.includes('"') ? '"' + name + '"' : '“' + name + '”';
    if (match[1] === '#' + token || (name.includes('"') && name.includes('”'))) continue;
    choices.push({ id, name, prefix, text: before + '#' + token + ' ' });
    if (choices.length === 5) break;
  }
  return choices;
}
const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Deliberately bounded grammar; unsupported text stays in the title. Never creates lists. */
export function parseTaskDraft(input: string, lists: TaskList[], base: string, enabled = true): Partial<Item> & { text: string } {
  if (!enabled) return { text: input.trim() };
  const result: Partial<Item> & { text: string } = { text: input.trim() };
  let text = result.text;
  const take = (pattern: RegExp, apply: (match: RegExpMatchArray) => boolean | void) => {
    text = text.replace(pattern, (...args) => {
      const match = args.slice(0, -2) as RegExpMatchArray;
      return apply(match) === false ? match[0] : ' ';
    });
  };
  take(listToken, (m) => {
    const name = listName(m);
    if (!name) return false;
    const list = findList(name, lists);
    if (!list) return;
    result.list = list.id;
  });
  take(/(?:^|\s)@([^\s#@]+)/gu, (m) => { result.tags = [...new Set([...(result.tags ?? []), m[1]])]; });
  take(/(?:^|\s)!([159])(?=\s|$)/g, (m) => { result.priority = Number(m[1]) as 1 | 5 | 9; });
  // Keep ordinary quantities in the title. Only a tilde and a duration unit opt in.
  take(/(?:^|\s)~(?:(\d{1,2})\s*(?:h|sa)(?:\s*(\d{1,2})\s*(?:m|dk))?|(\d{1,4})\s*(?:m|dk))(?=\s|$)/giu, m => {
    const minutes = m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] ?? 0);
    if (result.estimate || Number(m[2]) >= 60 || minutes < 1 || minutes > 1440) return false;
    result.estimate = minutes;
  });
  // Parse a clock only as part of a recognized date or repeat expression.
  const timed = (pattern: RegExp, apply: (match: RegExpMatchArray) => boolean | void, bareHour = false) => {
    // "tomorrow 9" is shorthand, but "every day 3 pages" should keep its quantity.
    const prefix = bareHour ? /(?:(?:at|saat)\s+)?/ : /(?:(?:at|saat)\s+|(?=\d{1,2}(?::|\s*(?:am|pm))))/;
    const clock = /(\d{1,2})(?::([0-5]\d))?(?:\s*(am|pm))?/;
    take(new RegExp(pattern.source + '(?:\\s+' + prefix.source + clock.source + ')?(?=\\s|$)', 'giu'), m => {
      const [raw, minute, period] = m.slice(-3);
      const hour = Number(raw);
      if (raw && (period ? hour < 1 || hour > 12 : hour > 23)) return false;
      if (apply(m) === false) return false;
      if (raw) {
        const h = period ? hour % 12 + (period.toLowerCase() === 'pm' ? 12 : 0) : hour;
        result.dueTime = String(h).padStart(2, '0') + ':' + (minute ?? '00');
      }
    });
  };
  // an interval: "4 günde bir", "her 4 günde", "her 4 gün", "every 4 days", "2 haftada bir", "every 3 months"
  const unitOf = (w: string) => (/^(gün|günde|day|days)$/.test(w) ? 'day' : /^(hafta|haftada|week|weeks)$/.test(w) ? 'week' : /^(ay|ayda|month|months)$/.test(w) ? 'month' : null);
  const interval = (n: string, w: string) => {
    const every = Number(n), unit = unitOf(fold(w));
    if (!unit || !(every >= 1 && every <= 365)) return false;
    result.repeat = { every, unit };
    result.due ??= base;
  };
  timed(/(?:^|\s)(\d{1,3})\s+(günde|haftada|ayda)\s+(?:bir|1)/u, (m) => interval(m[1], m[2]));
  timed(/(?:^|\s)(?:her|every)\s+(\d{1,3})\s+([\p{L}]+)/u, (m) => interval(m[1], m[2]));
  timed(/(?:^|\s)(her|every)\s+([\p{L}]+)/u, (m) => {
    const word = fold(m[2]);
    const day = weekdays.findIndex((names) => names.includes(word));
    const unit = ['gün', 'day'].includes(word) ? 'day' : ['hafta', 'week'].includes(word) ? 'week' : ['ay', 'month'].includes(word) ? 'month' : null;
    if (day < 0 && !unit) return false;
    result.repeat = day >= 0 ? { every: 1, unit: 'week', days: [day] } : { every: 1, unit: unit! };
    const d = new Date(`${base}T12:00:00`);
    if (day >= 0) d.setDate(d.getDate() + (day - (d.getDay() + 6) % 7 + 7) % 7);
    result.due = dateKey(d);
  });
  timed(/(?:^|\s)(bugün|yarın|today|tomorrow|\d{4}-\d{2}-\d{2})/u, (m) => {
    const word = fold(m[1]);
    let due = base;
    if (['yarın', 'tomorrow'].includes(word)) { const d = new Date(`${base}T12:00:00`); d.setDate(d.getDate() + 1); due = dateKey(d); }
    else if (/^\d/.test(word)) {
      const d = new Date(`${word}T12:00:00`);
      if (!Number.isFinite(d.getTime()) || dateKey(d) !== word) return false;
      due = word;
    }
    result.due = due;
  }, true);
  // a weekly rule counts from one of its own weekdays: a date beside it moves on to the next such day
  if (result.due && result.repeat?.days?.length) {
    const d = new Date(`${result.due}T12:00:00`);
    for (let i = 0; i < 7 && !result.repeat.days.includes((d.getDay() + 6) % 7); i++) d.setDate(d.getDate() + 1);
    result.due = dateKey(d);
  }
  const title = text.replace(/\s+/g, ' ').trim();
  // A title is mandatory: never turn a metadata-only entry into an unnamed task.
  return title ? { ...result, text: title } : { text: input.trim() };
}

/** Unknown list references are previewed, never persisted as task metadata. */
export function unknownTaskLists(input: string, lists: TaskList[]): string[] {
  const names = [...input.matchAll(listToken)].map(listName);
  return [...new Set(names.filter(name => name && !findList(name, lists)))];
}

/** Resolve capture defaults at save time, including deleted lists. */
export function captureTask(d: InboxDoc, task: Item, settings: Settings, explicitList?: string): Item {
  const chosen = task.list ?? explicitList ?? settings.defaultCaptureList;
  return { ...task, ...(task.due && task.dueTime && task.remind === undefined && settings.defaultTaskReminder != null ? { remind: settings.defaultTaskReminder } : {}), list: chosen && chosen !== 'inbox' && d.lists?.some(l => l.id === chosen) ? chosen : undefined };
}
export function insertCaptured(items: Item[], task: Item, settings: Settings): Item[] {
  return settings.newTaskPosition === 'top' ? [task, ...items] : [...items, task];
}
