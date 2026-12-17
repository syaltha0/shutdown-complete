import { activeColumn, emptyDay, type Block, type DayDoc } from './model';

export function addBlock(
  day: DayDoc,
  block: Omit<Block, 'start' | 'end'>,
  { now, minutes, suggestedStart }: { now: number; minutes: number; suggestedStart?: number },
): { day: DayDoc; overlaps: boolean } {
  const start = suggestedStart != null && suggestedStart > now
    ? suggestedStart
    : (Math.floor(now / 5) + 1) * 5;
  const end = start + Math.max(5, minutes);
  const column = activeColumn(day) ?? activeColumn(emptyDay());
  const overlaps = column.blocks.some(existing => existing.start < end && existing.end > start);
  const blocks = [...column.blocks, { ...block, start, end }].sort((a, b) => a.start - b.start);
  return {
    day: { ...day, columns: [...day.columns.slice(0, -1), { ...column, blocks }] },
    overlaps,
  };
}
