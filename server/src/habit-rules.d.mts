import type { MetricDef, DayDoc } from '../../client/src/lib/model';
export function isHabit(h: MetricDef): boolean;
export function ruleAt(h: MetricDef, date: string): Pick<MetricDef,'target' | 'frequency'>;
export function planned(h: MetricDef, date: string): boolean;
export function habitState(h: MetricDef, doc?: DayDoc | null, date?: string): 'done' | 'skipped' | 'empty';
export function habitDue(h: MetricDef,date: string,get: (date: string) => DayDoc | null | undefined): boolean;
export function isAvoid(h: MetricDef): boolean;
export function reminderTimes(h: MetricDef): string[];
