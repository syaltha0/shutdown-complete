// Overview card options.

export const homeOptions = {
  homeOptions: {
    todayParts: { routines: 'Routines', grades: 'Scores to enter', metrics: 'Metrics to log', shutdown: 'Shutdown', inbox: 'Inbox' },
    title: 'Options', days: 'Days', weeks: 'Weeks', show: 'Show', metric: 'Metric',
    sources: { grades: 'Assessments', exams: 'Exams', dates: 'Month dates', countdown: 'Countdowns', bills: 'Bills' },
    look: 'Look', measure: 'Measure', hours: 'Hours', count: 'How many',
    hello: { next: 'Up next', week: 'This week', summary: 'Day summary' },
    timeline: { work: 'Work day', now: 'Around now', day: 'Whole day' },
    focus: { ring: 'Ring', number: 'Number', next: 'Next deep block', sessions: 'Sessions' },
    streak: { days: 'Day squares', stats: 'Month and best', action: 'Shutdown link' },
    recent: { focus: 'Focus', tasks: 'Tasks done', bars: 'Bars', list: 'List' },
    weeksLook: { heat: 'Heat map', bars: 'Weekly bars' },
    habits: { week: 'Last seven days', run: 'Runs', due: 'Only today’s' },
    bills: { list: 'Coming up', total: 'This month' },
    grades: { courses: 'Courses', upcoming: 'Coming up' },
    weekBars: (total: string, best: string) => `Best week ${best} · average ${total}`,
    tasksDone: (n: number) => n === 1 ? '1 task' : `${n} tasks`,
  },
};
