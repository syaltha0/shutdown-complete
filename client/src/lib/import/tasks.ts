import type { InboxDoc, Item, Recur } from '../model';
import { parseTaskDraft } from '../taskQuickAdd.ts';
export type Source = 'todoist' | 'ticktick';
export interface Parsed { tasks: (Item & { listName: string })[]; skipped: { row: number; reason: 'completed' | 'empty' | 'unsupported' }[] }
export function csv(text: string): string[][] {
  // one line ending everywhere: a file saved on Windows keeps \r\n inside quoted multi-line fields too
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = text.split(/\r?\n/).find(l => /TYPE|Title/.test(l)) ?? text.split(/\r?\n/)[0];
  const delimiter = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === delimiter || c === '\n' || c === '\r')) {
      row.push(cell); cell = '';
      if (c !== delimiter) { rows.push(row); row = []; if (c === '\r' && text[i + 1] === '\n') i++; }
    } else cell += c;
  }
  if (quoted) throw new Error('CSV');
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}
type When = { due?: string; dueTime?: string };
/** A moment with its distance to UTC, as the clock of a zone has it (TickTick writes 9 a.m. in Istanbul as 06:00:00+0000). */
function moment(value: string, zone: string): When {
  const at = new Date(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (Number.isNaN(at.getTime())) return {};
  const parts = (timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  let list; try { list = parts(zone || undefined); } catch { list = parts(); }
  const p = Object.fromEntries(list.map((x) => [x.type, x.value]));
  return { due: `${p.year}-${p.month}-${p.day}`, dueTime: `${p.hour}:${p.minute}` };
}
function date(value: string, zone = ''): When {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return moment(value, zone);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value);
  if (!m) return {};
  const due = `${m[1]}-${m[2]}-${m[3]}`;
  const timestamp = new Date(due + 'T00:00:00Z');
  if (!Number.isFinite(timestamp.getTime()) || timestamp.toISOString().slice(0, 10) !== due) return {};
  return { due, ...(m[4] && Number(m[4]) < 24 && Number(m[5]) < 60 ? { dueTime: `${m[4]}:${m[5]}` } : {}) };
}
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQ: Record<string, Recur['unit']> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
/** TickTick's recurrence rule, or null for one the planner has no words for (it stays readable in the notes then). */
function ruleOf(rrule: string): Recur | null {
  const r = Object.fromEntries(rrule.replace(/^RRULE:/i, '').split(';').filter(Boolean).map((p) => { const [k, v = ''] = p.split('='); return [k.toUpperCase(), v.toUpperCase()]; }));
  const { FREQ: freq, INTERVAL = '1', BYDAY: by, BYMONTHDAY: md, COUNT, UNTIL, WKST = 'MO', ...rest } = r;
  const unit = Object.hasOwn(FREQ, freq ?? '') ? FREQ[freq] : null, every = Number(INTERVAL);
  if (!unit || Object.keys(rest).length || !(Number.isInteger(every) && every >= 1 && every <= 365)) return null;
  const days = by ? by.split(',').map((d) => BYDAY.indexOf(d)) : null;
  if (days && (unit !== 'week' || days.includes(-1))) return null;
  if (md && (unit !== 'month' || !/^([1-9]|[12]\d|3[01])$/.test(md))) return null;
  if (unit === 'week' && every > 1 && WKST !== 'MO') return null;
  const until = UNTIL && date(`${UNTIL.slice(0, 4)}-${UNTIL.slice(4, 6)}-${UNTIL.slice(6, 8)}`).due;
  if (UNTIL && !until) return null;
  return { every, unit, ...(days ? { days: days.sort() } : {}), ...(md ? { monthDay: Number(md) } : {}), ...(Number(COUNT) > 0 ? { count: Number(COUNT) } : {}), ...(until ? { until } : {}) };
}
/** Todoist writes dates as they were typed: "every monday", "5 Jan 14:00", "every! 3 days" (counted from when it is done). */
function typedDate(value: string, today: string): Pick<Item, 'due' | 'dueTime' | 'repeat'> | null {
  const { text, due, dueTime, repeat } = parseTaskDraft(`x ${value.replace(/^(every|her)!/i, '$1')}`, [], today);
  if (text !== 'x' || !due) return null;
  return { due, ...(dueTime ? { dueTime } : {}), ...(repeat ? { repeat: /^(every|her)!/i.test(value) ? { ...repeat, after: true } : repeat } : {}) };
}
const localToday = () => { const d = new Date(), pad = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** The steps this planner writes under a task's notes ("- [x] Milk"), and the notes without them. */
function stepsIn(content: string): { notes: string; steps: Item[] } {
  const lines = content.split('\n'), steps: Item[] = [];
  for (let m; (m = /^- \[([ x])\] (.*\S)/.exec(lines.at(-1) ?? '')); lines.pop()) steps.unshift({ id: '', text: m[2], done: m[1] === 'x' });
  return { notes: lines.join('\n').trim(), steps };
}
export function parseImport(text: string, source: Source, name: string, completed = false, today = localToday()): Parsed {
  const rows = csv(text), header = rows.findIndex(r => source === 'todoist' ? r.includes('TYPE') && r.includes('CONTENT') : r.includes('Title') && r.includes('Status'));
  if (header < 0) throw new Error('CSV');
  const tasks: Parsed['tasks'] = [], skipped: Parsed['skipped'] = []; let section = '', parent: Item | undefined;
  for (let i = header + 1; i < rows.length; i++) {
    const r = rows[i]; if (r.every(v => !v.trim())) continue;
    // a leading ' that a spreadsheet-safe export put before =, +, - or @ is not part of the text
    const get = (key: string) => (r[rows[header].indexOf(key)] ?? '').trim().replace(/^'(?=\s*[=+@-])/, '');
    const title = get(source === 'todoist' ? 'CONTENT' : 'Title');
    if (source === 'todoist' && get('TYPE') === 'section') { section = title; parent = undefined; continue; }
    if (source === 'todoist' && get('TYPE') === 'note') { if (parent) parent.notes = [parent.notes, title].filter(Boolean).join('\n'); continue; }
    if (source === 'todoist' && get('TYPE') !== 'task') { skipped.push({ row: i + 1, reason: 'unsupported' }); continue; }
    if (source === 'todoist' && Number(get('INDENT') || 1) <= 1) parent = undefined;
    const done = source === 'ticktick' ? get('Status') === '2' : /^(1|true|2)$/i.test(get('COMPLETED'));
    const cancelled = source === 'ticktick' && get('Status') === '-1';
    if (!completed && done) { skipped.push({ row: i + 1, reason: 'completed' }); continue; }
    if (!title) { skipped.push({ row: i + 1, reason: 'empty' }); continue; }
    const rawDate = get(source === 'todoist' ? 'DATE' : 'Due Date');
    const zone = source === 'ticktick' ? get('Timezone') : '';
    let parsedDate: Pick<Item, 'due' | 'dueTime' | 'repeat' | 'start' | 'remind'> = date(rawDate, zone);
    if (source === 'todoist' && !parsedDate.due && rawDate) parsedDate = typedDate(rawDate, today) ?? {};
    let rule = get('Repeat');
    if (source === 'ticktick') {
      if (get('Is All Day').toLowerCase() === 'true') delete parsedDate.dueTime;
      const start = date(get('Start Date'), zone).due;
      if (start && (!parsedDate.due || start < parsedDate.due)) parsedDate.start = start;
      const repeat = parsedDate.due || parsedDate.start ? ruleOf(rule) : null;
      if (repeat) { parsedDate.repeat = repeat; rule = ''; }
      // the first of its reminders, when it is minutes, hours or days before
      const m = /TRIGGER:(?:-?PT0S|-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:0S)?)?)(?=$|[\s,;])/.exec(get('Reminder'));
      if (m && parsedDate.dueTime) parsedDate.remind = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    }
    if (done) delete parsedDate.repeat;
    const p = get(source === 'todoist' ? 'PRIORITY' : 'Priority');
    // Todoist's 4 and TickTick's 0 are what a task has when no priority was given
    const priority = (source === 'todoist' ? { 1: 1, 2: 5, 3: 9 } : { 5: 1, 3: 5, 1: 9 } as Record<string, number>)[p as '1'] as Item['priority'];
    const content = source === 'todoist' ? { notes: get('DESCRIPTION'), steps: [] } : stepsIn(get('Content'));
    const notes = [content.notes, rule, !parsedDate.due ? rawDate : '', get('DEADLINE')].filter(Boolean).join('\n');
    const item: Parsed['tasks'][number] = { id: String(i), text: title, done, ...(cancelled ? { cancelled } : {}), ...parsedDate, ...(priority ? { priority } : {}), notes, ...(content.steps.length ? { steps: content.steps } : {}), tags: [section, ...get('Tags').split(',').map((tag) => tag.trim())].filter(Boolean), listName: get(source === 'todoist' ? 'PROJECT' : 'List Name') || name.replace(/\.csv$/i, '') };
    if (source === 'todoist' && Number(get('INDENT')) > 1 && parent) { (parent.steps ??= []).push(item); }
    else { tasks.push(item); parent = item; }
  }
  return { tasks, skipped };
}
export async function fileIdentity(text: string, source: Source) {
  return source + ':' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'))))).map(n => n.toString(16).padStart(2, '0')).join('');
}
export function mergeImport(doc: InboxDoc, parsed: Parsed, identity: string): InboxDoc {
  const lists = [...(doc.lists ?? [])], items = [...doc.items];
  const assign = (item: Item, id: string): Item => ({ ...item, id, steps: item.steps?.map((s, i) => assign(s, `${id}:${i}`)) });
  parsed.tasks.forEach((task) => {
    const id = `${identity}:${task.id}`;
    if (items.some(t => t.id === id)) return;
    // the other apps' first list is this one's, unless there is a list of that name
    let list = lists.find(l => l.name === task.listName);
    const first = !list && /^(inbox|gelen kutusu)$/i.test(task.listName);
    if (!list && !first) { list = { id: `${identity}:list:${lists.length}`, name: task.listName }; lists.push(list); }
    const { listName: _name, ...item } = task;
    items.push({ ...assign(item, id), ...(list ? { list: list.id } : {}) });
  });
  return { ...doc, items, lists };
}
