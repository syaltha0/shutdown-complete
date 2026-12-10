import { fmtDay, today, weekDays, weekOf } from './dates';
import { uid, type Block, type Column, type DayTemplate } from './model';

/** Monday-first short weekday names in the current language. */
export function weekdayNames() {
  return weekDays(weekOf(today())).map((d) => fmtDay(d, { weekday: 'short' }));
}

/** Monday = 0 … Sunday = 6 */
export const weekdayIndex = (date: string) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7;

export type TemplateBlockStatus = 'add' | 'before-floor' | 'overlap';

export interface TemplateBlockOutcome {
  block: DayTemplate['blocks'][number];
  status: TemplateBlockStatus;
}

export interface TemplatePlan {
  outcomes: TemplateBlockOutcome[];
  toAdd: DayTemplate['blocks'][number][];
}

/**
 * Pure evaluation of applying a template to a column at a given floor:
 * classifies each template block as added, before the revision point/floor, or overlapping.
 * Shared by both the preview and applyTemplate so they stay identical.
 */
export function planTemplate(col: Column, tpl: DayTemplate, floor: number): TemplatePlan {
  const occupied: { start: number; end: number }[] = col.blocks.map((b) => ({ start: b.start, end: b.end }));
  const outcomes: TemplateBlockOutcome[] = [];
  const toAdd: DayTemplate['blocks'][number][] = [];
  for (const t of tpl.blocks) {
    if (t.start < floor) {
      outcomes.push({ block: t, status: 'before-floor' });
      continue;
    }
    if (occupied.some((b) => b.start < t.end && b.end > t.start)) {
      outcomes.push({ block: t, status: 'overlap' });
      continue;
    }
    occupied.push({ start: t.start, end: t.end });
    outcomes.push({ block: t, status: 'add' });
    toAdd.push(t);
  }
  return { outcomes, toAdd };
}

/**
 * The template's blocks added to a column: only those after the column's revision point, and none on top of a block
 * that is already there. Returns the new list of blocks and how many were added.
 */
export function applyTemplate(col: Column, tpl: DayTemplate, floor: number): { blocks: Block[]; added: number } {
  const { toAdd } = planTemplate(col, tpl, floor);
  const blocks = [
    ...col.blocks,
    ...toAdd.map((t) => ({
      id: uid(),
      start: t.start,
      end: t.end,
      label: t.label,
      note: t.note,
      kind: t.kind,
      ...(t.subject ? { subject: t.subject } : {}),
    })),
  ];
  return { blocks: blocks.sort((a, z) => a.start - z.start), added: toAdd.length };
}

export const templateFromBlocks = (name: string, days: number[], blocks: Block[]): DayTemplate => ({
  id: uid(), name, days, blocks: blocks.map(({ start, end, label, note, kind, subject }) => ({ start, end, label, note, kind, subject })),
});
