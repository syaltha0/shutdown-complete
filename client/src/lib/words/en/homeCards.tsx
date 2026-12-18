// Overview card gallery.

export const homeCards = {
  homeCards: {
    open: 'Open', timeWeek: 'This week', note: 'Quick note', notePlaceholder: 'Anything you want to keep in sight…',
    routinesNone: 'No routine planned for today.', routinesDone: (n: number) => `${n} done today.`,
    billsPaid: 'paid', billsLeft: 'still to pay this month', billsNone: 'Nothing due in the next 30 days.',
    gradesNone: 'Add a course to see your averages here.', timeFocus: (d: string) => `${d} of focus`,
    nextDate: 'Next date', today: 'Today', daysLeft: (n: number) => n === 1 ? '1 day' : `${n} days`, nextDateNone: 'No exam or countdown ahead.',
    metricChart: 'Metric chart', metricAverage: (n: number) => `average of the last ${n} days`, metricNone: 'Nothing logged in this period yet.', metricNoMetrics: 'Add a number metric to chart it here.',
  },
};
