// Metric logging and reports.
import type { ReactNode } from 'react';
import { s } from '../plural';

export const metrics = {
  // metrics
  metricsTitle: 'Metrics', metric: 'Metric', period: 'Period', eightWeeks: '8 weeks',
  noMetricsDefined: 'No metrics are defined.',
  addOneInSettings: 'Add one in Settings',
  daysThisWeek: 'Days this week', thisWeekKpi: 'This week',
  againstFive: (v: string) => `against ${v} for the week`,
  daysLogged: 'Days logged', dailyAverage: 'Daily average',
  overLogged: (n: number) => `over ${n} logged ${s(n, 'day', 'days')}`,
  nothingLogged: 'nothing logged this week',
  daysOnTarget: 'Days on target',
  targetADay: (v: string) => `target ${v} a day`,
  noTarget: 'no target set',
  streak: 'Shutdown streak',
  workdays: (n: number) => s(n, 'day', 'days'),
  inARow: 'in a row, up to today',
  daysPerWeek: (name: string) => `${name}, days per week`,
  perWorkday: (name: string) => `${name} per day`,
  thisWeekInBlue: 'this week in blue',
  wk: (n: number) => `Wk ${n}`,
  byWeek: 'By week', newestFirst: 'Newest first',
  vsLastWeek: (d: string) => `${d} vs same days last week`,
  sameAsLastWeek: 'same as last week',
  logToday: 'Log today', doneToday: 'Done today', markDoneToday: 'Mark as done',
  logTodayHint: (name: string) => `Today's ${name.toLowerCase()}`,
  clearToday: 'Clear',
  byWeekday: 'By weekday',
  weekdayBest: (day: string, v: string) => `${day}s are your strongest: ${v} on average.`,
  weekdayAvgNote: 'average per day of the week',
  focusByHour: 'When you focus',
  focusByHourNote: 'last 28 days · timer sessions',
  focusPeakWindow: (from: string, to: string) => `Most of your focus falls between ${from} and ${to}.`,
  shareOfDays: (p: number) => `${p}% of days`,
  checkGridHead: (name: string) => `${name}, week by week`,
  gridLegend: 'Filled: done · outlined: not done · blank: not logged',
  gridRow: (wk: string, n: number, d: number) => `${wk}: ${n} of ${d} days`,
  daysCol: 'Days', totalCol: 'Total', averageCol: 'Average', onTargetCol: 'On target',
  checkFinding: (name: string, n: number, d: number): ReactNode => <><strong>{name}</strong> on {n} of {d} days this week</>,
  sumFinding: (val: string, name: string): ReactNode => <><strong>{val}</strong> of {name.toLowerCase()} this week</>,
  gapFinding: (val: string, name: string, gap: number, gapVal: string, due: string): ReactNode => (
    <><strong>{val}</strong> of {name.toLowerCase()} this week, {gap >= 0 ? `${gapVal} ahead of` : `${gapVal} behind`} the {due} due by today</>
  ),
};
