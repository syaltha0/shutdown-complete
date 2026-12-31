// Exam planning and study sessions.
import { s } from '../plural';

export const exams = {
  examSessions: 'View study sessions',
  examPlan: 'Plan an exam', examTitle: 'Study for an exam', examReplanTitle: (n: string) => `Spread again: ${n}`,
  examAbout: 'The sittings go into the free time between your blocks and calendar events on the days before the exam, within the hours below; the last days are for review. Spreading again later keeps what is already behind you.',
  examName: 'Exam', examNamePh: 'Physics final', examDate: 'Date',
  examTopics: 'Topics, one per line', examTopicsPh: 'Limits\nDerivatives\nIntegrals',
  examDaily: 'Study a day', examSession: 'One sitting', examFrom: 'Not before', examTo: 'Not after',
  examDays: 'Study on', examReview: 'Review days at the end',
  examFill: 'Name the exam and pick a date after today to see the plan.',
  examNone: 'There is no free time before the exam within these hours and days.',
  examPreview: (n: number, d: number) => `${n} ${s(n, 'sitting', 'sittings')} over ${d} ${s(d, 'day', 'days')}`,
  examTight: 'there is not enough time for one topic a sitting, so some share one. Study longer or on more days.',
  examCreate: 'Put it on the days', examReplan: 'Spread again', examDone: (n: number) => `${n} ${s(n, 'sitting', 'sittings')} planned.`,
  examReviewLabel: 'Review', examAgain: 'again',
  exams: 'Exams', examLeft: (n: number) => (n === 0 ? 'today' : `in ${n} ${s(n, 'day', 'days')}`), examRemove: (n: string) => `Remove ${n}`,
};
