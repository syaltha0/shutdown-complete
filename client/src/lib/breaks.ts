import type { Span } from './intervals';
import type { Block } from './model';

export const BREAK_AFTER_DEFAULT = 120;
export const BREAK_AFTER_OPTIONS = [0, 90, BREAK_AFTER_DEFAULT, 150] as const;
export const SUGGESTED_BREAK_MINUTES = 10;
export type BreakAfter = (typeof BREAK_AFTER_OPTIONS)[number];

interface FocusRun extends Span {
  blocks: Block[];
  thresholdMin: number;
}

const byStart = (a: Span, b: Span) => a.start - b.start;
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/** A run needs at least two deep blocks, with gaps shorter than a grid step. */
export function longRuns(blocks: readonly Block[], thresholdMin: number, busy: readonly Span[] = []): FocusRun[] {
  if (thresholdMin <= 0) return [];
  const runs: FocusRun[] = [];
  const ordered = [
    ...blocks.filter(b => b.end > b.start).map(b => ({ start: b.start, end: b.end, focus: b.kind === 'deep' && !b.source ? b : null })),
    ...busy.map(b => ({ ...b, focus: null })),
  ].sort(byStart);
  let run: FocusRun | undefined;
  for (const { start, end, focus } of ordered) {
    if (!focus || !run || start - run.end >= 5) {
      if (run && run.blocks.length > 1 && run.end - run.start > thresholdMin) runs.push(run);
      run = focus ? { start, end, blocks: [focus], thresholdMin } : undefined;
    } else {
      run.blocks.push(focus);
      run.end = Math.max(run.end, end);
    }
  }
  if (run && run.blocks.length > 1 && run.end - run.start > thresholdMin) runs.push(run);
  return runs;
}

/** Open a gap near the threshold while keeping unrelated blocks and calendar events in place. Nothing before `from`
 * (the current minute on today, or where a revision starts) is moved or shortened: time already spent stays as it was. */
export function insertBreak(
  blocks: readonly Block[], run: FocusRun, minutes: number,
  dayEnd = 1440, busy: readonly Span[] = [], from = 0,
): Block[] | null {
  const ids = new Set(run.blocks.map(b => b.id));
  const fixed = [...blocks.filter(b => !ids.has(b.id)), ...busy];
  const target = run.start + run.thresholdMin;
  const boundaries = run.blocks.slice(1).map((b, i) => ({ index: i + 1, distance: Math.abs(b.start - target) }))
    .sort((a, b) => a.distance - b.distance);

  for (const { index } of boundaries) {
    const before = run.blocks.slice(0, index);
    const after = run.blocks.slice(index);
    const rightStart = after[0].start;
    const leftEnd = Math.max(...before.map(b => b.end));
    // A pre-existing overlap needs to be cleared as well as making room for the break.
    const shift = minutes + Math.max(0, leftEnd - rightStart);
    const shiftedEnd = Math.max(...after.map(b => b.end)) + shift;
    if (rightStart >= from && shiftedEnd <= dayEnd && !fixed.some(b => overlaps(b, { start: leftEnd, end: shiftedEnd }))) {
      const shifted = new Set(after.map(b => b.id));
      return blocks.map(b => shifted.has(b.id) ? { ...b, start: b.start + shift, end: b.end + shift } : b).sort(byStart);
    }

    const previous = before[index - 1];
    const trimmedEnd = Math.min(previous.end, rightStart) - minutes;
    if (trimmedEnd >= from && trimmedEnd - previous.start >= 5 && before.slice(0, -1).every(b => b.end <= rightStart - minutes) &&
        !fixed.some(b => overlaps(b, { start: rightStart - minutes, end: rightStart }))) {
      return blocks.map(b => b.id === previous.id ? { ...b, end: trimmedEnd } : b).sort(byStart);
    }
  }
  return null;
}
