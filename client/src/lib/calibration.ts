import type { DayDoc, Item } from './model';

export interface EstimateSample {
  ratio: number;
  count: number;
}

export function calibrationStart(today: string): string {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 89);
  return start.toISOString().slice(0, 10);
}

function summarize(groups: Map<string, number[]>): Map<string, EstimateSample> {
  const samples = new Map<string, EstimateSample>();
  for (const [key, ratios] of groups) {
    if (ratios.length < 5) continue;
    ratios.sort((a, b) => a - b);
    const middle = Math.floor(ratios.length / 2);
    const ratio = ratios.length % 2 ? ratios[middle] : (ratios[middle - 1] + ratios[middle]) / 2;
    samples.set(key, { ratio, count: ratios.length });
  }
  return samples;
}

/** Calibrate over 90 planning dates including today. Day checklists may use the document date for completion. */
export function calibrateEstimates(inbox: readonly Item[], days: ReadonlyMap<string, DayDoc>, today: string) {
  const start = calibrationStart(today);
  const tags = new Map<string, number[]>();
  const lists = new Map<string, number[]>();
  const sampled = new Set<string>();
  const add = (groups: Map<string, number[]>, key: string, ratio: number) => {
    const ratios = groups.get(key);
    if (ratios) ratios.push(ratio);
    else groups.set(key, [ratio]);
  };
  const sample = (task: Item, day?: string) => {
    if (sampled.has(task.id)) return;
    const { estimate, spent } = task;
    if (!task.done || task.cancelled || !estimate || !spent || estimate < 0 || spent < 0) return;
    const completed = task.doneAt?.slice(0, 10) ?? day;
    if (!completed || completed < start || completed > today) return;
    const ratio = spent / estimate;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    sampled.add(task.id);
    for (const tag of new Set(task.tags)) if (tag) add(tags, tag, ratio);
    const list = task.list ?? (day === undefined ? 'inbox' : undefined);
    if (list) add(lists, list, ratio);
  };

  // Prefer a qualifying Inbox copy, then the newest qualifying day checklist.
  for (const task of inbox) sample(task);
  for (const key of [...days.keys()].sort().reverse()) {
    const day = key.slice('day:'.length);
    for (const task of days.get(key)?.tasks ?? []) sample(task, day);
  }
  return { tags: summarize(tags), lists: summarize(lists) };
}

export function estimateCalibration(
  samples: ReturnType<typeof calibrateEstimates>, firstTag: string | undefined, list: string | undefined,
) {
  if (firstTag) {
    const tagged = samples.tags.get(firstTag);
    if (tagged) return { ...tagged, source: 'tag' as const, key: firstTag };
  }
  if (list) {
    const listed = samples.lists.get(list);
    if (listed) return { ...listed, source: 'list' as const, key: list };
  }
}
