import type { Block } from './model';

export const SPLIT_STEP = 15;

/** Interior split times for a block, aligned to the grid step. */
export function splitOptions(block: Pick<Block, 'start' | 'end'>, step = SPLIT_STEP): number[] {
  if (step <= 0 || block.end - block.start < step * 2) return [];
  const first = Math.ceil((block.start + 1) / step) * step;
  const last = Math.floor((block.end - 1) / step) * step;
  const out: number[] = [];
  for (let m = first; m <= last; m += step) out.push(m);
  return out;
}

/** Whether a block can be split: not repeating, not calendar-materialized, and at least two grid steps long. */
export function canSplitBlock(
  block: Pick<Block, 'start' | 'end' | 'repeatId' | 'source'>,
  step = SPLIT_STEP,
): boolean {
  if (block.repeatId || block.source) return false;
  if (block.end - block.start < step * 2) return false;
  return splitOptions(block, step).length > 0;
}

/** Default split time: midpoint snapped to the grid step and clamped to valid interior options. */
export function defaultSplitAt(block: Pick<Block, 'start' | 'end'>, step = SPLIT_STEP): number | null {
  const opts = splitOptions(block, step);
  if (!opts.length) return null;
  const mid = (block.start + block.end) / 2;
  const snapped = Math.round(mid / step) * step;
  return Math.min(opts[opts.length - 1], Math.max(opts[0], snapped));
}

/**
 * Splits a block into [start, at) and [at, end).
 * The first keeps the original id and any task/exam links; the second gets `newId` and copies label/kind/note/subject.
 */
export function splitBlock(
  block: Block,
  at: number,
  newId: string,
  step = SPLIT_STEP,
): [Block, Block] | null {
  if (!canSplitBlock(block, step)) return null;
  if (!Number.isFinite(at) || at <= block.start || at >= block.end) return null;
  const first: Block = { ...block, end: at };
  const second: Block = {
    id: newId,
    start: at,
    end: block.end,
    label: block.label,
    note: block.note,
    kind: block.kind,
    ...(block.subject !== undefined ? { subject: block.subject } : {}),
  };
  return [first, second];
}
