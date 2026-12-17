import { addDays } from './dates';
import { weekdayIndex } from './templates';

export interface Step {
  id: string;
  text: string;
  minutes?: number;
}

export interface Routine {
  id: string;
  name: string;
  steps: Step[];
  days?: number[]; // Monday = 0
  time?: string; // HH:MM
}

export interface RoutinesDoc {
  routines: Routine[];
  log: Record<string, string[]>;
}

export const emptyRoutines = (): RoutinesDoc => ({ routines: [], log: {} });

export const routineMinutes = (routine: Routine) => routine.steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);

export const routineRunHref = (id: string) => `/routines?run=${encodeURIComponent(id)}`;

export function routinesDueToday(doc: RoutinesDoc | null, day: string): Routine[] {
  if (!doc) return [];
  const weekday = weekdayIndex(day);
  const completed = new Set(doc.log[day]);
  return doc.routines.filter(routine => routine.steps.length && routine.days?.includes(weekday) && !completed.has(routine.id));
}

export function moveStep(steps: Step[], from: number, to: number): Step[] {
  if (from < 0 || to < 0 || from >= steps.length || to >= steps.length || from === to) return steps;
  const ordered = [...steps];
  const [step] = ordered.splice(from, 1);
  ordered.splice(to, 0, step);
  return ordered;
}

export function trimRoutineLog(log: RoutinesDoc['log'], day: string): RoutinesDoc['log'] {
  const cutoff = addDays(day, -119);
  return Object.fromEntries(Object.entries(log).filter(([date, ids]) => date >= cutoff && ids.length));
}

export function completeRoutine(doc: RoutinesDoc, id: string, day: string): RoutinesDoc {
  if (!doc.routines.some(routine => routine.id === id)) return doc;
  const completed = doc.log[day] ?? [];
  return { ...doc, log: trimRoutineLog({ ...doc.log, [day]: [...new Set([...completed, id])] }, day) };
}

export function removeRoutine(doc: RoutinesDoc, id: string, day: string): RoutinesDoc {
  const log = Object.fromEntries(Object.entries(doc.log).map(([date, ids]) => [date, ids.filter(done => done !== id)]));
  return { routines: doc.routines.filter(routine => routine.id !== id), log: trimRoutineLog(log, day) };
}
