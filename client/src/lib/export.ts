import type { DayDoc, InboxDoc, Settings, WeekDoc, MonthDoc } from './model';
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
  const blocks: unknown[][] = [[P.date, P.start, P.end, P.kind, P.label, P.subject]];
  const metrics: unknown[][] = [[P.date, P.name, P.value]];
  const out = ['# Shutdown Complete', ''];
  for (const { key, value } of [...docs].sort((a, b) => a.key.localeCompare(b.key))) {
    if (!value) continue;
    if (key.startsWith('day:')) {
      const d = value as DayDoc, date = key.slice(4);
      out.push(`## ${date}`, '');
      for (const b of d.columns?.findLast((c) => c.closedAt == null)?.blocks ?? []) {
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
      out.push('');
    } else if (/^(week|month|quarter):/.test(key) || key === 'inbox') {
      const d = value as MonthDoc & WeekDoc & InboxDoc;
      out.push(`## ${key}`, '');
      for (const t of d.goals ?? d.items ?? []) out.push(`- [${t.done ? 'x' : ' '}] ${md(t.text)}`);
      if (d.notes) out.push(d.notes);
      out.push('');
    }
  }
  return format === 'markdown' ? out.join('\n') : csv(format === 'blocks' ? blocks : metrics);
}

/** Saves text as a file in the browser; nothing leaves the device. */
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
export function weekReviewMarkdown(r: ReviewForExport, labels: { title: string; span: string; experiment?: string; day: (date: string) => string; hours: (m: number) => string }, T: Words) {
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
  if (r.habits.length) { out.push('', `## ${W.habits}`, ''); for (const h of r.habits) out.push(`- ${md(h.name)}: ${h.days}/7`); }
  // one line, as typed in its field; an imported multi-line value must not turn into Markdown rules or headings
  if (labels.experiment?.trim()) out.push('', `## ${T.experiment.label}`, '', md(labels.experiment.replace(/\s+/g, ' ').trim()).replace(/^([-+=]|\d+\.)/, '\\$1'));
  return out.join('\n') + '\n';
}
