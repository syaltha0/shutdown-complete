// Quarterly planning, goals, and checkpoints.

export const quarter = {
  prevQuarter: 'Previous quarter', nextQuarter: 'Next quarter',
  thisQuarter: 'This quarter',
  quarterShort: (id: string) => id.replace('-', ' '),

  // quarter
  quarterTitle: (q: string, y: string) => `Quarter ${q}, ${y}`,
  weekOfN: (a: number, b: number) => `week ${a} of ${b}`,
  goalProgress: (done: number, total: number, week: number, totalWeeks: number) =>
    week > 0 ? `${done} of ${total} linked items done · week ${week} of ${totalWeeks}` : `${done} of ${total} linked items done`,
  goalPaceLabel: (donePct: number, elapsedPct: number) => `${donePct}% done, ${elapsedPct}% of period elapsed`,
  ifThenAdd: 'Add an if-then plan',
  ifThenPh: 'If [obstacle], then [action]…',
  ifThenLabel: 'If-then plan',
  goalCheckpoints: {
    label: (count: number) => count ? `Checkpoints (${count})` : 'Checkpoints',
    add: 'Add checkpoint', date: 'Checkpoint date', note: 'Checkpoint note', edit: 'Edit', remove: 'Remove',
    editEntry: (text: string) => `Edit checkpoint: ${text}`,
    recorded: (done: number, total: number) => `Recorded progress: ${done} of ${total} linked items done`,
  },
  seasonFor: 'Quarter goals',
  goalsMeta: 'Choose three to five goals for the quarter',
  addGoal: 'Add a goal for the season',
  strategy: 'Strategy and notes',
  strategyPh: 'Big deadlines, the projects that serve each goal, what to say no to',
  quarterSummary: 'Quarter summary', quarterTotal: 'Total',
  quarterByMonth: 'By month', quarterByWeekday: 'By weekday', quarterWeekday: 'Weekday', quarterAverage: 'Daily average',
  quarterAverageHint: 'Averages include days with no focus time. Choose a weekday to see the dates you focused.',
  quarterRecordedDays: (active: number, elapsed: number) => `Focus recorded on ${active} of ${elapsed} ${elapsed === 1 ? 'day' : 'days'}`,
  quarterNoFocus: 'No focus time recorded this quarter.',
  quarterTime: (days: number) => days < 0 ? 'Quarter ended' : days === 0 ? 'Last day' : `${days} day${days === 1 ? '' : 's'} left`,
  quarterStarts: (days: number) => `Starts in ${days} day${days === 1 ? '' : 's'}`,
  quarterPlan: 'Plan the week', quarterPreview: (week: string) => `Plan for ${week}`,
  quarterLoadError: 'Could not load weekly data.',
  theWeeks: 'The weeks',
  weekCol: 'Week', datesCol: 'Dates', planDoneCol: 'Plan done', shutdownsCol: 'Shutdowns',
  thisWeekSuffix: ' · this week',
};
