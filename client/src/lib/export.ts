import type { DayDoc, InboxDoc, Item, Recur, Settings, WeekDoc, MonthDoc } from './model';
import { stoodBlocks } from '../../../server/src/repeat.mjs';
import type { Words } from './words/en';
type ExportDoc = { key: string; value: unknown };
const time = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
// Quote every field and neutralise spreadsheet formulas, including after leading whitespace.
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map((v) => {
  const s = String(v ?? '');
  return '"' + (/^\s*[=+@-]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"';
}).join(',')).join('\r\n') + '\r\n';
const md = (s: string) => s.replaceAll('\\', '\\\\').replace(/([\[\]*_`<>#])/g, '\\$1');
export function exportText(docs: ExportDoc[], format: 'markdown' | 'blocks' | 'metrics', T: Words) {
  const P = T.publication;
  const settings = docs.find((d) => d.key === 'settings')?.value as Settings | undefined;
  const names = new Map(settings?.metrics?.map((m) => [m.id, m.name]));
  const values = new Map(settings?.values?.map((v) => [v.id, v.name]));
  const blocks: unknown[][] = [[P.date, P.start, P.end, P.kind, P.label, P.subject]];
  const metrics: unknown[][] = [[P.date, P.name, P.value]];
  const out = ['# Shutdown Complete', ''];
  for (const { key, value } of [...docs].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!value) continue;
    if (key.startsWith('day:')) {
      const d = value as DayDoc, date = key.slice(4);
      out.push(`## ${date}`, '');
      for (const b of stoodBlocks(d)) {
        blocks.push([date, time(b.start), time(b.end), b.kind, b.label, b.subject]);
        out.push(`- ${time(b.start)}–${time(b.end)} ${md(b.label)} (${b.kind})${b.subject ? ' — ' + md(b.subject) : ''}`);
        if (b.note) out.push(`  ${md(b.note)}`);
      }
      for (const t of d.tasks ?? []) out.push(`- [${t.done ? 'x' : ' '}] ${md(t.text)}`);
      if (d.notes) out.push(`### ${P.notes}`, '', d.notes);
      for (const [id, v] of Object.entries(d.metrics ?? {})) {
        if (v == null) continue;
        metrics.push([date, names.get(id) ?? id, v]);
        out.push(`- ${md(names.get(id) ?? id)}: ${v}`);
      }
      // a value deleted since has no name left to write
      const kept = (d.values ?? []).flatMap((id) => values.get(id) ?? []);
      if (kept.length) out.push(`- ${T.nav.values}: ${kept.map(md).join(', ')}`);
      out.push('');
    } else if (/^(week|month|quarter):/.test(key) || key === 'inbox') {
      const d = value as MonthDoc & WeekDoc & InboxDoc;
      out.push(`## ${key}`, '');
      const rows = (items: Item[] = []) => { for (const t of items) out.push(`- [${t.done ? 'x' : ' '}] ${md(t.text)}`); };
      rows(d.goals ?? d.items);
      for (const list of ['priorities', 'todos'] as const) if (d[list]?.length) { out.push('', `### ${T.planLists[list]}`, ''); rows(d[list]); }
      if (d.notes) out.push(d.notes);
      out.push('');
    }
  }
  return format === 'markdown' ? out.join('\n') : csv(format === 'blocks' ? blocks : metrics);
}

const clock = (v?: string) => {
  if (!v) return '';
  if (/^\d{2}:\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : time(d.getHours() * 60 + d.getMinutes());
};

interface FocusCsvHeaders {
  date: string;
  start: string;
  end: string;
  minutes: string;
  label: string;
  subject: string;
  task: string;
  source: string;
  reason: string;
}

/** Builds tabular rows for individual focus sessions in an inclusive YYYY-MM-DD date range. */
export function focusSessionsRows(
  docs: ExportDoc[],
  range: { from?: string; to?: string },
  headers: FocusCsvHeaders,
): unknown[][] {
  const rows: unknown[][] = [[
    headers.date, headers.start, headers.end, headers.minutes,
    headers.label, headers.subject, headers.task, headers.source, headers.reason,
  ]];
  const from = range.from?.trim() || '';
  const to = range.to?.trim() || '';
  for (const { key, value } of [...docs].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!value || !key.startsWith('day:')) continue;
    const date = key.slice(4);
    if (from && date < from) continue;
    if (to && date > to) continue;
    const d = value as DayDoc;
    for (const s of d.focus?.sessions ?? []) {
      const manual = s.source === 'manual';
      rows.push([
        date,
        manual ? '' : clock(s.start),
        manual ? '' : clock(s.end),
        s.minutes,
        s.label ?? '',
        s.subject ?? '',
        s.taskText ?? '',
        manual ? 'manual' : 'timer',
        s.reason ?? '',
      ]);
    }
  }
  return rows;
}

/** Serialises individual focus sessions in a date range as a formula-safe CSV string. */
export function focusSessionsCsv(
  docs: ExportDoc[],
  range: { from?: string; to?: string },
  T: { publication: FocusCsvHeaders },
) {
  const P = T.publication;
  return csv(focusSessionsRows(docs, range, {
    date: P.date,
    start: P.start,
    end: P.end,
    minutes: P.minutes,
    label: P.label,
    subject: P.subject,
    task: P.task,
    source: P.source,
    reason: P.reason,
  }));
}

/** Saves text as a file in the browser; nothing leaves the device. */
/** Every assessment of every course, one row each, for a spreadsheet (the scale says what the scores are out of). */
export function gradesCsv(doc: { scale?: { kind?: string; max?: number }; courses?: { name?: string; credits?: number; target?: number; archived?: boolean; parts?: { name?: string; weight?: number; score?: number; date?: string }[] }[] } | null, columns: string[]) {
  const rows: unknown[][] = [columns];
  for (const c of doc?.courses ?? []) for (const p of c.parts ?? []) {
    rows.push([c.name ?? '', p.name ?? '', p.weight ?? '', p.score ?? '', doc?.scale?.max ?? '', p.date ?? '', c.credits ?? '', c.target ?? '', c.archived ? 'archived' : '']);
  }
  return csv(rows);
}

/** Bills and subscriptions with their cycle and what has been marked paid. */
export function billsCsv(doc: { currency?: string; items?: { name?: string; amount?: number; cycle?: string; anchor?: string; kind?: string; autopay?: boolean; endsOn?: string; archived?: boolean; paid?: string[] }[] } | null, columns: string[]) {
  const rows: unknown[][] = [columns];
  for (const b of doc?.items ?? []) rows.push([b.name ?? '', b.amount ?? '', doc?.currency ?? '', b.kind ?? '', b.cycle ?? '', b.anchor ?? '', b.autopay ? 'yes' : '', b.endsOn ?? '', b.archived ? 'archived' : '', (b.paid ?? []).join(' ')]);
  return csv(rows);
}

/** One task list as a TickTick-style CSV: the columns TickTick's own export has, so the file can go back into TickTick
 * or into this planner's importer (Tasks → Import → TickTick). Steps go into the content as a check list. */
/** A repeat as TickTick writes it. */
function ruleText(r: Recur | undefined) {
  if (!r) return '';
  const freq = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[r.unit];
  return [`RRULE:FREQ=${freq}`, `INTERVAL=${Math.max(1, r.every || 1)}`, ...(r.unit === 'week' && r.days?.length ? [`BYDAY=${r.days.map((d) => ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'][d]).join(',')}`] : []),
    ...(r.unit === 'month' && r.monthDay ? [`BYMONTHDAY=${r.monthDay}`] : []), ...(r.count ? [`COUNT=${r.count}`] : r.until ? [`UNTIL=${r.until.replaceAll('-', '')}`] : [])].join(';');
}
export function tasksCsv(items: readonly Item[], listName: string) {
  const header = ['Folder Name', 'List Name', 'Title', 'Kind', 'Tags', 'Content', 'Is Check list', 'Start Date', 'Due Date', 'Reminder', 'Repeat', 'Priority', 'Status', 'Created Time', 'Completed Time', 'Order', 'Timezone', 'Is All Day', 'Is Floating', 'Column Name', 'Column Order', 'View Mode', 'taskId', 'parentId'];
  const priority = (p?: number) => p == null ? '0' : p <= 4 ? '5' : p <= 6 ? '3' : '1';
  const when = (d?: string, t?: string) => d ? `${d}T${t ?? '00:00'}:00` : '';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const rows = items.map((t, i) => [
    '', listName, t.text, 'TEXT', (t.tags ?? []).join(','),
    [t.notes ?? '', ...(t.steps ?? []).map((s) => `${s.done ? '[x]' : '[ ]'} ${s.text}`)].filter(Boolean).join('\n'),
    'N', when(t.start), when(t.due, t.dueTime), t.remind != null && t.dueTime ? `TRIGGER:${t.remind ? `-PT${t.remind}M` : 'PT0S'}` : '', ruleText(t.repeat), priority(t.priority),
    t.cancelled ? '-1' : t.done ? '2' : '0', '', '', String(i), zone, t.dueTime ? 'false' : 'true', 'false', '', '', 'list', t.id, '',
  ]);
  return csv([header, ...rows]);
}

export function downloadText(name: string, text: string, type = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type ReviewRow = { date: string; planned: number; focused: number; shutdown: boolean; tasksDone: number; tasksAll: number };
type ReviewForExport = {
  from: string; to: string; days: ReviewRow[];
  totals: { planned: number; deep: number; focused: number; shutdowns: number; tasksDone: number; tasksAll: number; listDone: number };
  plan: { done: number; total: number }; focusOn: { name: string; minutes: number }[]; habits: { name: string; days: number }[];
};
/** One week's review as Markdown, from the numbers already shown on the Week Review screen. */
export function weekReviewMarkdown(r: ReviewForExport, labels: { title: string; span: string; experiment?: string; day: (date: string) => string; hours: (m: number) => string;
  /** where the week's time went (Time report on): total, plan against it, the largest projects */
  time?: { total: number; planned?: number; projects: { name: string; minutes: number }[] } }, T: Words) {
  const W = T.review, M = W.md;
  const out = [`# ${md(labels.title)}`, '', labels.span, ''];
  out.push(`- ${M.focused}: ${labels.hours(r.totals.focused)} (${M.deepPlanned}: ${labels.hours(r.totals.deep)})`);
  out.push(`- ${M.planned}: ${labels.hours(r.totals.planned)}`);
  out.push(`- ${W.shutdowns}: ${r.totals.shutdowns}/7`);
  out.push(`- ${W.tasksDone}: ${r.totals.tasksDone + r.totals.listDone}${r.totals.tasksAll ? ` (${W.ofDayTasks(r.totals.tasksDone, r.totals.tasksAll)})` : ''}`);
  if (r.plan.total) out.push(`- ${W.weekPlan}: ${r.plan.done}/${r.plan.total}`);
  out.push('', `## ${W.byDay}`, '', `| ${M.day} | ${M.planned} | ${M.focused} | ${M.closed} |`, '|---|---|---|---|');
  for (const d of r.days) out.push(`| ${labels.day(d.date)} | ${labels.hours(d.planned)} | ${labels.hours(d.focused)} | ${d.shutdown ? T.yes : '—'} |`);
  if (r.focusOn.length) { out.push('', `## ${W.where}`, ''); for (const x of r.focusOn) out.push(`- ${md(x.name)}: ${labels.hours(x.minutes)}`); }
  if (labels.time && labels.time.total > 0) {
    const R = T.timeReport;
    out.push('', `## ${R.weekSummary}`, '', `- ${R.total}: ${labels.hours(labels.time.total)}`);
    if (labels.time.planned != null) out.push(`- ${R.plan}: ${R.planDetail(labels.hours(labels.time.planned), labels.hours(labels.time.total))}`);
    for (const p of labels.time.projects) out.push(`- ${md(p.name || R.noProject)}: ${labels.hours(p.minutes)}`);
  }
  if (r.habits.length) { out.push('', `## ${W.habits}`, ''); for (const h of r.habits) out.push(`- ${md(h.name)}: ${h.days}/7`); }
  // one line, as typed in its field; an imported multi-line value must not turn into Markdown rules or headings
  if (labels.experiment?.trim()) out.push('', `## ${T.experiment.label}`, '', md(labels.experiment.replace(/\s+/g, ' ').trim()).replace(/^([-+=]|\d+\.)/, '\\$1'));
  return out.join('\n') + '\n';
}
