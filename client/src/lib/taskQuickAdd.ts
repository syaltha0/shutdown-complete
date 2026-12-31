import type { InboxDoc, Settings } from './model';
import type { Item, TaskList } from './model';
import { foldSearch } from '../../../server/src/search-text.mjs';
import { addMonthsKeep } from '../../../server/src/recur.mjs';
import { monthNamed, weekdayNamed } from './dateWords.ts';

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

const dayOf = (s: string) => new Date(`${s}T12:00:00`);
const daysOn = (s: string, n: number) => { const d = dayOf(s); d.setDate(d.getDate() + n); return dateKey(d); };
const realDay = (y: number, m: number, d: number) => {
  const date = new Date(y, m - 1, d, 12);
  return y >= 1900 && y <= 2199 && d >= 1 && date.getMonth() === m - 1 && date.getDate() === d ? dateKey(date) : null;
};
/** A day of a month written without its year is the next one to come (a leap day may take a few years). */
const comingDay = (base: string, m: number, d: number) => {
  for (let y = Number(base.slice(0, 4)), i = 0; i < 9; i++) { const day = realDay(y + i, m, d); if (day && day >= base) return day; }
  return null;
};
/** The place of a name, also as Turkish says "to" it: "cumaya kadar", "5 ocağa". */
const named = (find: (w: string) => number, word: string) => {
  const w = foldSearch(word), at = find(w), stem = w.replace(/y?[ea]$/, '').replace(/g$/, 'k');
  return at >= 0 ? at : stem.length > 3 ? find(stem) : -1; // "2 şube" is two branches, not "şub"
};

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
  const timed = (pattern: RegExp, apply: (match: RegExpMatchArray) => boolean | void, bareHour = false, last = false) => {
    // "tomorrow 9" is shorthand, but "every day 3 pages" should keep its quantity.
    const prefix = bareHour ? /(?:(?:at|saat)\s+)?/ : /(?:(?:at|saat)\s+|(?=\d{1,2}(?::|\s*(?:am|pm))|\d{2}\.[0-5]\d(?:\s|$)))/;
    const clock = /(\d{1,2})(?:[:.]([0-5]\d))?(?:\s*(am|pm))?/;
    take(new RegExp(pattern.source + '(?:\\s+' + prefix.source + clock.source + (last ? ')?\\s*$' : ')?(?=\\s|$)'), 'giu'), m => {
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
  const unitOf = (w: string) => (/^(gün|günde|day|days)$/.test(w) ? 'day' : /^(hafta|haftada|week|weeks)$/.test(w) ? 'week' : /^(ay|ayda|month|months)$/.test(w) ? 'month' : /^(yıl|yılda|sene|senede|years?)$/.test(w) ? 'year' : null);
  const interval = (n: string, w: string) => {
    const every = Number(n), unit = unitOf(fold(w));
    if (!unit || !(every >= 1 && every <= 365)) return false;
    result.repeat = { every, unit };
    result.due ??= base;
  };
  timed(/(?:^|\s)(\d{1,3})\s+(günde|haftada|ayda|yılda|senede)\s+(?:bir|1)/u, (m) => interval(m[1], m[2]));
  timed(/(?:^|\s)(?:her|every)\s+(\d{1,3})\s+([\p{L}]+)/u, (m) => interval(m[1], m[2]));
  // several weekdays: "her salı ve perşembe", "every monday, friday", "her hafta içi", "hafta içi her gün", "every weekend"
  const onDays = (days: number[]) => {
    if (result.repeat || days.some((d) => d < 0)) return false;
    result.repeat = { every: 1, unit: 'week', days: [...new Set(days)].sort() };
    result.due = base;
  };
  timed(/(?:^|\s)(?:her|every)\s+([\p{L}]+(?:(?:\s*,\s*|\s+(?:ve|and|&)\s+)[\p{L}]+)+)/u, (m) => onDays(m[1].split(/\s*,\s*|\s+(?:ve|and|&)\s+/iu).map((w) => weekdayNamed(foldSearch(w)))));
  timed(/(?:^|\s)(?:(?:her|every)\s+(weekday|weekend|hafta\s+(?:içi|sonu))|(hafta\s+(?:içi|sonu))\s+her\s+gün)/u, (m) => onDays(/end$|sonu$/.test(foldSearch(m[1] ?? m[2])) ? [5, 6] : [0, 1, 2, 3, 4]));
  // A day needs an explicit marker. "Every month 3 books" still has a quantity.
  timed(/(?:^|\s)(?:her\s+ayın\s+(\d{1,2})(?:['’]s?[ıiuü](?:nd[ae])?|\.?\s+günü)?|every\s+month\s+on\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?)/u, (m) => {
    const monthDay = Number(m[1] ?? m[2]);
    if (result.repeat || monthDay < 1 || monthDay > 31) return false;
    result.repeat = { unit: 'month', every: 1, monthDay };
    result.due = base;
  });
  timed(/(?:^|\s)(her|every)\s+(?!month\s+on\s+(?:the\s+)?\d)([\p{L}]+)/u, (m) => {
    const word = fold(m[2]);
    const day = weekdayNamed(foldSearch(m[2]));
    const unit = ['gün', 'day'].includes(word) ? 'day' : ['hafta', 'week'].includes(word) ? 'week' : ['ay', 'month'].includes(word) ? 'month' : ['yıl', 'sene', 'year'].includes(word) ? 'year' : null;
    if (day < 0 && !unit) return false;
    result.repeat = day >= 0 ? { every: 1, unit: 'week', days: [day] } : { every: 1, unit: unit! };
    const d = new Date(`${base}T12:00:00`);
    if (day >= 0) d.setDate(d.getDate() + (day - (d.getDay() + 6) % 7 + 7) % 7);
    result.due = dateKey(d);
  });
  let dated = false;
  timed(/(?:^|\s)(?:(?:by|due)\s+)?(bugün|yarına\s+kadar|yarına|yarın|today|tomorrow|\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})/u, (m) => {
    const word = fold(m[1]);
    let due: string | null = base;
    if (/^(yarın|tomorrow)/.test(word)) due = daysOn(base, 1);
    else if (/^\d/.test(word)) {
      const [y, month, d] = word.includes('-') ? word.split('-').map(Number) : word.split('.').map(Number).reverse();
      due = realDay(y, month, d);
      if (!due) return false;
    }
    result.due = due;
    dated = true;
  }, true);
  // A weekday, a day of a month or a number of days is as often a word of the title ("Cuma namazı", "29 Ekim yazısı"):
  // it is the date only where the entry ends.
  const ending = (pattern: RegExp, read: (m: RegExpMatchArray) => string | null) => {
    if (!dated) timed(pattern, (m) => { const due = read(m); if (!due) return false; result.due = due; dated = true; }, true, true);
  };
  const distance = (n: string, w: string) => {
    const unit = foldSearch(w)[0], k = Number(n);
    return k < 1 || k > 365 ? null : unit === 'd' || unit === 'g' ? daysOn(base, k) : unit === 'w' || unit === 'h' ? daysOn(base, 7 * k) : addMonthsKeep(base, k);
  };
  ending(/(?:^|\s)in\s+(\d{1,3})\s+(days?|weeks?|months?)/u, (m) => distance(m[1], m[2]));
  ending(/(?:^|\s)(\d{1,3})\s+(gün|hafta|ay)\s+(?:sonra|içinde)/u, (m) => distance(m[1], m[2]));
  const written = (name: string, d: string, y?: string) => {
    const month = foldSearch(name) === 'ara' ? 0 : named(monthNamed, name) + 1; // "5 ara" is as well five breaks
    return !month ? null : y ? realDay(Number(y), month, Number(d)) : comingDay(base, month, Number(d));
  };
  ending(/(?:^|\s)(?:(?:on|by|due)\s+)?(\d{1,2})\.?\s+([\p{L}]+)(?:['’][ea])?(?:\s+(\d{4}))?(?:\s+(?:günü|kadar))?/u, (m) => written(m[2], m[1], m[3]));
  ending(/(?:^|\s)(?:(?:on|by|due)\s+)?([\p{L}]+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/u, (m) => written(m[1], m[2], m[3]));
  ending(/(?:^|\s)(?:(?:on|by|due)\s+)?(?:(next|this|gelecek|önümüzdeki|bu|haftaya)\s+)?([\p{L}]+)(?:\s+(?:günü|kadar))?/u, (m) => {
    const day = named(weekdayNamed, m[2]);
    if (day < 0) return null;
    const which = foldSearch(m[1]), away = (day - (dayOf(base).getDay() + 6) % 7 + 7) % 7;
    // "haftaya cuma" is the Friday of the week after this one; a bare weekday is the next one to come
    if (which === 'haftaya') return daysOn(base, 7 - (dayOf(base).getDay() + 6) % 7 + day);
    return daysOn(base, away || (which === 'this' || which === 'bu' ? 0 : 7));
  });
  ending(/(?:^|\s)(?:haftaya|next\s+week)/u, () => daysOn(base, 7));
  // a weekly rule counts from one of its own weekdays: a date beside it moves on to the next such day
  if (result.due && result.repeat?.days?.length) {
    const d = new Date(`${result.due}T12:00:00`);
    for (let i = 0; i < 7 && !result.repeat.days.includes((d.getDay() + 6) % 7); i++) d.setDate(d.getDate() + 1);
    result.due = dateKey(d);
  }
  if (result.due && result.repeat?.monthDay) {
    const day = result.repeat.monthDay, first = addMonthsKeep(result.due, 0, day);
    result.due = first >= result.due ? first : addMonthsKeep(result.due, 1, day);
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
