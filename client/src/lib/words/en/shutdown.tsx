// The shutdown ritual and handoff to the next day.
import type { ReactNode } from 'react';
import { s } from '../plural';

export const shutdown = {
  // shutdown
  shutdownTitle: (d: string | null) => (d ? `Shutdown, ${d}` : 'Shutdown'),
  completeSub: (t: string | null, next: string): ReactNode => <><strong>Shutdown complete</strong>{t ? ` at ${t}` : ''}. The rest can wait until {next}.</>,
  stepsDone: (a: number, b: number, open: number) => `${a} of ${b} steps done · ${open} ${s(open, 'task', 'tasks')} still open today`,
  backToToday: 'Back to today', openTheDay: 'Open the day',
  dayInNumbers: 'The day in numbers',
  todayLower: 'today',
  tasksDoneKpi: 'Tasks done', capturedToday: 'captured today',
  targetLower: (v: string) => `target ${v}`,
  theRitual: 'The ritual', editSteps: 'Edit the steps',
  noSteps: 'No steps yet. Use Edit steps to write your ritual.',
  reopen: 'Reopen the day',
  stepsLeft: (n: number) => `${n} ${s(n, 'step', 'steps')} left`,
  allClosed: 'Every loop is closed.',
  scheduleShutdown: 'Schedule shutdown, complete',
  stillOpen: 'Open loops',
  openLoopCount: (n: number) => `${n} remaining`,
  noOpenLoops: 'No open loops',
  openLoopLaterThisWeek: 'Later this week', openLoopTaskList: 'Task list', openLoopDrop: 'Drop',
  openLoopDeferred: 'Postponed repeatedly', openLoopReviewDue: 'Review overdue',
  openLoopMoveFailed: 'Could not move the task. Try again.',
  handoffTarget: 'Planning day', handoffTomorrow: 'Tomorrow', handoffDate: 'Choose date',
  handoffSuggestion: (d: string) => `Suggested weekday: ${d}`,
  moveTo: (d: string) => `Move to ${d}`,
  andMoreOnDay: (n: number) => `and ${n} more on the day`,
  firstBlocks: (d: string) => `${d}, first blocks`,
  leftInWeek: 'Left in this week’s plan',
  andMore: (n: number) => `and ${n} more`,
  weekAllDone: 'Everything in this week’s plan is done',
  noWeeklyPlan: 'No weekly plan yet',
  nothingBlockedFor: (d: string) => `Nothing blocked for ${d} yet`,
  planDay: (d: string) => `Plan ${d}`,
};
