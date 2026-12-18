// Countdowns and approaching dates.
import { s } from '../plural';

export const countdown = {
  cdTitle: 'Countdown', cdNone: 'Add a date to count down to: an exam, a trip, a birthday.',
  cdNext: (name: string, n: number) => (n === 0 ? `${name} is today` : `${n} ${s(n, 'day', 'days')} to ${name}`),
  cdAdd: 'Add', cdName: 'What', cdNamePh: 'Maths exam, holiday, Ece’s birthday', cdTime: 'Time (optional)',
  cdToday: 'Today', cdDays: (n: number) => s(n, 'day left', 'days left'), cdHours: (n: number) => s(n, 'hour left', 'hours left'),
  cdWeeks: (w: number, d: number) => `${w} ${s(w, 'week', 'weeks')}${d ? ` ${d} ${s(d, 'day', 'days')}` : ''}`,
  cdPassed: 'Passed', examWord: 'Exam',
  cdNew: 'New countdown', cdEditTitle: 'Change the countdown', cdEdit: 'Change', cdSave: 'Save', cdDelete: 'Delete',
  cdFirst: 'Count down to something', cdFirstBody: 'An exam, a deadline, a trip, a birthday: add the date and see how many days are left, every time you look.',
  cdKind: 'Kind', cdKinds: { exam: 'Exam', due: 'Deadline', event: 'Event', birthday: 'Birthday', trip: 'Trip' } as Record<string, string>,
  cdYearly: 'Comes back every year', cdEveryYear: 'every year',
  cdPrepare: 'Prepare for it', cdPlanned: 'Study plan',
  cdPassedMeta: 'Clear them away when you like.', cdAgo: (n: number) => (n === 1 ? 'yesterday' : `${n} days ago`),
};
