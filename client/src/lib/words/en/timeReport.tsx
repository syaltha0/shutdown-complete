// Time reports and plan-to-actual comparisons.
import { s } from '../plural';

export const timeReport = {
 planActualHelp: "Planned blocks and actual focus: the narrow strip shows when you focused. Tap it for details.",

  timeReport: {
    weekSummary: 'Where the time went', fullReport: 'Full report',
    title: 'Time report', empty: 'No blocks in this period yet.',
    thisWeek: 'This week', lastWeek: 'Last week', thisMonth: 'This month', lastMonth: 'Last month', custom: 'Custom',
    from: 'From', to: 'To', invalidRange: 'Choose a start and end date in order.',
    total: 'Total hours', focus: 'Focus hours', plan: 'Actual vs. planned',
    planDetail: (planned: string, actual: string) => `${planned} planned · ${actual} actual`,
    byProject: 'By project', byKind: 'By block kind', byDay: 'By day', activeDays: 'Days with blocks',
    byLabel: 'By label', noProject: 'No project', noLabel: 'No label', other: 'Other labels',
    label: 'Label', project: 'Project', hours: 'Hours', share: 'Share',
    clearProject: (project: string) => `Clear filter: ${project}`,
    hoursValue: (value: string) => `${value} h`,
    export: 'Export CSV', csvColumns: ['Date', 'Start', 'End', 'Minutes', 'Hours', 'Kind', 'Project', 'Label', 'Focus minutes'],
  },
  planReal: 'Plan and reality',
  estimateCalibration: 'Task estimates over the last 90 days',
  estimateRatio: 'Median time ÷ estimate',
  planRealEmpty: 'After a few weeks of planning and redrawing, this shows how your plans hold up.',
  revisedDays: (r: number, n: number) => `The plan was redrawn on ${r} of ${n} days`,
  neverRevised: (n: number) => `In ${n} planned days the plan never had to be redrawn.`,
  breakWindow: (a: string, b: string) => `, most often between ${a} and ${b}`,
  overrun: (name: string, pct: number, n: number) => `${name} blocks take ${pct}% longer than planned (${n} ${s(n, 'time', 'times')}).`,
  halves: (m: number, a: number) => `Morning plans held ${m}% of the time, afternoon plans ${a}%.`,
  deepDone: (pct: number, done: string, planned: string) => `${pct}% of the planned deep focus happened (${done} of ${planned}).`,
  estHint: (pct: number, n: number) => `Blocks like this ran ${pct}% long (${n} ${s(n, 'time', 'times')}).`,
  estApply: (d: string) => `Make it ${d}`,
  cardTitle: 'The day’s card', cardAbout: 'A picture of the finished day, to keep or share.', cardSave: 'Save the picture', cardShare: 'Share',
  cardAlt: (d: string) => `The day’s card for ${d}: its blocks, focus time, tasks and habits`,
};
