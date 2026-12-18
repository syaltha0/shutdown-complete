// Quarterly planning, goals, and checkpoints.

export const quarter = {
  prevQuarter: 'Previous quarter', nextQuarter: 'Next quarter',
  thisQuarter: 'This quarter',
  quarterShort: (id: string) => id.replace('-', ' '),

  // quarter
  quarterTitle: (q: string, y: string) => `Quarter ${q}, ${y}`,
  weekOfN: (a: number, b: number) => `week ${a} of ${b}`,
  goalsDone: (a: number, b: number) => ` · ${a} of ${b} goals done`,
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
  seasonFor: 'What this season is for',
  goalsMeta: 'Three to five goals the weeks are planned against',
  addGoal: 'Add a goal for the season',
  strategy: 'Strategy and notes',
  strategyPh: 'Big deadlines, the projects that serve each goal, what to say no to',
  theWeeks: 'The weeks',
  nWeeks: (n: number) => `${n} weeks`,
  weekCol: 'Week', datesCol: 'Dates', planDoneCol: 'Plan done', shutdownsCol: 'Shutdowns',
  thisWeekSuffix: ' · this week',
};
