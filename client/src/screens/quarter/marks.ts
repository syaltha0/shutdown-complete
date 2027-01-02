import { nextCountdownDate } from '../../lib/countdown';
import { featureOn, type MonthDoc, type Settings } from '../../lib/model';

export interface Mark { from: string; to: string; text: string }

/** What a stretch of weeks has to be planned around: exams, days off, countdowns and the dates kept with its months. */
export function marksIn(from: string, to: string, settings: Settings, months: Map<string, MonthDoc> | null, dayOff: string): Mark[] {
  const on = (date: string, text: string): Mark => ({ from: date, to: date, text });
  const all = [
    ...(featureOn(settings, 'exams') ? settings.exams ?? [] : []).map((x) => on(x.date, x.name)),
    ...(settings.exceptions ?? []).map((x) => ({ from: x.from, to: x.to, text: x.label || dayOff })),
    ...(featureOn(settings, 'countdown') ? settings.countdowns ?? [] : []).map((x) => on(nextCountdownDate(x, from), x.name)),
    ...[...(months?.values() ?? [])].flatMap((m) => m.dates ?? []).map((x) => on(x.date, x.text)),
  ];
  return all.filter((x, i) => x.text.trim() && x.to >= from && x.from <= to
    && all.findIndex((y) => y.from === x.from && y.text.trim() === x.text.trim()) === i)
    .sort((a, b) => a.from.localeCompare(b.from));
}
