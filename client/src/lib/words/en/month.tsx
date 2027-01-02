// Monthly planning, goals, and dates.
import { s } from '../plural';

export const month = {
  // month
  monthLayout: {
    goalDetails: 'Details', goalTools: 'Show if-then plans and checkpoint controls for all goals',
    label: 'Month layout', side: 'Side panel', bottom: 'Bottom strip', weeks: 'Week plan', focus: 'Weekly focus', plan: 'Plan week', details: 'Dates and notes', dates: 'Dates'
  },
  monthFinding: (goalsDone: number, goals: number, shutdowns: number, deep: string) =>
    [goals ? `${goalsDone} of ${goals} goals done` : '', `${shutdowns} ${s(shutdowns, 'shutdown', 'shutdowns')}`, `${deep} of deep focus`].filter(Boolean).join(' · '),
  mustDeliverMonth: 'What this month is for',
  monthCarry: {
    offer: (month: string, n: number) => n === 1 ? `1 item left from ${month}` : `${n} items left from ${month}`,
    title: (month: string) => `Left open in ${month}`,
    help: (month: string) => `Choose what still matters this month. What you leave out stays in ${month}.`,
    confirm: (n: number) => n === 1 ? 'Carry over 1 item' : `Carry over ${n} items`,
    leave: 'Leave them all',
    done: (n: number) => n === 1 ? '1 item carried over' : `${n} items carried over`,
    leftBehind: 'Items left behind',
  },
  monthGoals: 'Month goals',
  addMonthGoal: 'Add a goal for the month',
  datesToRemember: 'Dates to remember',
  monthDatesMore: (n: number) => `+${n} more`,
  monthReminderCount: (n: number) => n === 1 ? '1 reminder' : `${n} reminders`,
  monthNotes: 'Notes for the month',
  monthNotesPh: 'What the month is about, what to protect, what to drop',
  prevMonth: 'Previous month', nextMonth: 'Next month', thisMonth: 'This month',
  monthCalendar: 'The month',
  legendShutdown: 'Shutdown complete', legendHabits: 'Habits done', legendDate: 'Event, task or date',
};
