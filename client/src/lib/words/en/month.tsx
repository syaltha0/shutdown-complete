// Monthly planning, goals, and dates.
import { s } from '../plural';

export const month = {
  // month
  monthFinding: (goalsDone: number, goals: number, shutdowns: number, deep: string) =>
    [goals ? `${goalsDone} of ${goals} goals done` : '', `${shutdowns} ${s(shutdowns, 'shutdown', 'shutdowns')}`, `${deep} of deep focus`].filter(Boolean).join(' · '),
  mustDeliverMonth: 'What this month is for',
  monthGoals: 'Month goals',
  addMonthGoal: 'Add a goal for the month',
  datesToRemember: 'Dates to remember',
  addDate: 'Add',
  datePh: 'Exam, deadline, trip, birthday',
  noDates: 'No dates yet',
  dateLabel: 'Date', whatLabel: 'What',
  monthDatesLess: 'Show fewer dates',
  monthDatesMore: (n: number) => `+${n} more`,
  monthReminderCount: (n: number) => n === 1 ? '1 reminder' : `${n} reminders`,
  monthNotes: 'Notes for the month',
  monthNotesPh: 'What the month is about, what to protect, what to drop',
  prevMonth: 'Previous month', nextMonth: 'Next month', thisMonth: 'This month',
  monthCalendar: 'The month',
  legendShutdown: 'Shutdown complete', legendHabits: 'Habits done', legendDate: 'Date to remember',
};
