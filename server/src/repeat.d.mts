// Types for repeat.mjs, which the planner imports too (client/src/lib/repeat.ts gives them the planner's own types).
interface Rule { id: string; days: number[]; since: string; until?: string; every?: number }
interface Exception { id: string; from: string; to: string; label: string; applies: 'all' | string[] }
export function weekPhase(rule: Pick<Rule, 'every' | 'since'>, date: string): number;
export function onItsWeek(rule: Pick<Rule, 'every' | 'since'>, date: string): boolean;
export function occursOn(rule: Omit<Rule, 'id'>, date: string): boolean;
export function exceptionOn(exceptions: Exception[] | undefined, date: string, id: string): Exception | undefined;
export function isExcepted(exceptions: Exception[] | undefined, date: string, id: string): boolean;
export function placeRepeats<D extends object, R extends Rule>(day: D, date: string, schedule: R[] | undefined, exceptions: Exception[] | undefined, today: string): D | null;
export function stoodBlocks<B extends { start: number; end: number }>(day: { columns?: { closedAt: number | null; blocks: B[] }[] } | null | undefined): B[];
