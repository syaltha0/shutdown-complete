import { effectivePlan, KIND_IDS, type Block, type DayDoc, type Kind } from './model';

export type ReportRange = { from: string; to: string };
export type ReportNow = { day: string; minutes: number };

type ReportBlock = Pick<Block, 'start' | 'end' | 'label' | 'kind'> & {
  date: string;
  subject: string;
  minutes: number;
  focusMinutes: number;
};

type Totals = { minutes: number; focusMinutes: number };
type LabelTotal = Totals & { subject: string; label: string };
const sum = () => ({ minutes: 0, focusMinutes: 0 });

function add(total: Totals, row: Totals) {
  total.minutes += row.minutes;
  total.focusMinutes += row.focusMinutes;
}

export function groupLabels(rows: readonly ReportBlock[], limit = 10) {
  const labels = new Map<string, LabelTotal>();
  for (const row of rows) {
    const key = JSON.stringify([row.subject, row.label]);
    const entry = labels.get(key) ?? { ...sum(), subject: row.subject, label: row.label };
    add(entry, row);
    labels.set(key, entry);
  }
  const ranked = [...labels.values()].sort((a, b) => b.minutes - a.minutes);
  const rest = ranked.slice(limit);
  const other = rest.length ? sum() : null;
  if (other) for (const row of rest) add(other, row);
  return { top: ranked.slice(0, limit), other };
}

export function aggregate(days: ReadonlyMap<string, DayDoc>, range: ReportRange, now: ReportNow) {
  const rows: ReportBlock[] = [];
  const byKind = new Map<Kind, number>(KIND_IDS.map((kind) => [kind, 0]));
  const bySubject = new Map<string, Totals>();
  const byDay = new Map<string, number>();
  let total = 0;
  let focusMinutes = 0;
  let planned: number | null = null;

  for (const key of [...days.keys()].sort()) {
    const date = key.slice(4);
    if (!key.startsWith('day:') || date < range.from || date > range.to || date > now.day) continue;
    const day = days.get(key)!;
    // of today, only what was planned up to now: the actual time stops there too
    const until = date === now.day ? now.minutes : Infinity;
    const first = day.columns[0];
    if (first) planned = (planned ?? 0) + first.blocks.reduce((minutes, block) => minutes + Math.max(0, Math.min(block.end, until) - block.start), 0);

    const focusByBlock = new Map<string, number>();
    for (const session of day.focus?.sessions ?? []) {
      focusMinutes += session.minutes;
      if (session.blockId) focusByBlock.set(session.blockId, (focusByBlock.get(session.blockId) ?? 0) + session.minutes);
    }

    let dayMinutes = 0;
    for (const block of effectivePlan(day)) {
      const end = Math.min(block.end, until);
      if (end <= block.start) continue;
      const row = {
        date, start: block.start, end, kind: block.kind, label: block.label,
        subject: block.subject?.trim() ?? '', minutes: end - block.start,
        focusMinutes: focusByBlock.get(block.id) ?? 0,
      };
      rows.push(row);
      dayMinutes += row.minutes;
      byKind.set(row.kind, (byKind.get(row.kind) ?? 0) + row.minutes);
      const project = bySubject.get(row.subject) ?? sum();
      add(project, row);
      bySubject.set(row.subject, project);
    }
    if (dayMinutes) byDay.set(date, dayMinutes);
    total += dayMinutes;
  }

  return {
    total, focusMinutes, byKind, bySubject, byLabel: groupLabels(rows), byDay, rows,
    plan: planned === null ? null : { planned, actual: total, difference: total - planned },
  };
}

export function csv(rows: ReadonlyArray<ReadonlyArray<string | number>>) {
  return '\uFEFF' + rows.map((row) => row.map((value) => {
    const field = String(value);
    // Keep user-entered projects and labels from being interpreted as spreadsheet formulas.
    const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(field) ? "'" + field : field;
    return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  }).join(',')).join('\r\n') + '\r\n';
}
