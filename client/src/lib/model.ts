import { dict, getLang, type Lang } from './i18n';
import { unionMinutes } from './intervals';
import { stoodBlocks } from '../../../server/src/repeat.mjs';
import type { HomeLayout } from './homeLayout';
import type { FocusMode } from './focus';
import type { Collection, Sort } from './tasks';
import { BREAK_AFTER_DEFAULT, type BreakAfter } from './breaks';

// The planner's documents. Each is stored whole under one key on the server (see server/src/db.mjs).

export type Kind = 'deep' | 'shallow' | 'meeting' | 'overflow' | 'personal';

export const KIND_IDS: Kind[] = ['deep', 'shallow', 'meeting', 'overflow', 'personal'];

export interface Block {
  task?: { id: string; list?: 'inbox' | 'day'; day?: string };
  taskLabel?: string;
  taskLabelCustom?: boolean;
  /** the calendar event this block was made from, and when it was (start/end: minutes of that day) at that moment */
  source?: { calendar: string; uid: string; date: string; start?: number; end?: number };
  id: string;
  start: number; // minutes since midnight
  end: number;
  label: string;
  note: string;
  kind: Kind;
  /** what the time is spent on (Maths, Project…), for the time-by-subject report */
  subject?: string;
  /** the weekly schedule entry this block was placed from */
  repeatId?: string;
  /** the exam this block is a study sitting for (lib/exam.ts) */
  examId?: string;
  /** optional one-line bookmark left when a block was stopped early or revised mid-way */
  resumeNote?: string;
}

/** A block that comes back every week on `days` (Monday = 0), placed on each day from `since` on (lib/repeat.ts). */
export interface Repeat {
  id: string;
  label: string;
  note: string;
  kind: Kind;
  subject?: string;
  start: number;
  end: number;
  days: number[];
  since: string;
  /** Optional final calendar date, inclusive. */
  until?: string;
  /** every how many weeks: 1 (every week, the default) or 2 (an A/B timetable), counted from the week of `since` */
  every?: number;
}

/** One column of the day's plan. A revision starts at `from`; a column that was revised has `closedAt`. */
export interface Column {
  from: number | null;
  closedAt: number | null;
  blocks: Block[];
}

export interface Item {
  waiting?: boolean;
  waitingNote?: string;
  review?: string;
  deferCount?: number;
  id: string;
  text: string;
  done: boolean;
  /** for a task carried over from an earlier day: the day it was first written down */
  since?: string;
  plannedRepeat?: { id: string; due?: string; start?: string; doneCount: number };
  /** how long it will take, in minutes (the day warns when the tasks do not fit in its free time) */
  estimate?: number;
  /** the day it is due (homework, a form to send), and the hour on it (HH:MM) */
  due?: string;
  dueTime?: string;
  /** a notification this many minutes before the due time (0 = at it) */
  remind?: number;
  /** what it serves one scale up: a month goal serves a quarter goal, a week's item a month goal, a day's task a week's item */
  up?: ItemLink;
  /** the same to-do as `up`, taken one scale closer: ticking either ticks both (server/src/chain.mjs) */
  same?: true;
  /** optional one-line implementation intention ("If..., then...") for a goal */
  ifThen?: string;
  checkpoints?: { date: string; text: string; progress?: { done: number; total: number } }[];
  /** its smaller steps (one level) */
  steps?: Item[];
  /** the board card this task was put on a day from (it moves to the board's last list when the task is done) */
  card?: CardLink;
  // the task lists (screens/Tasks.tsx) add these
  /** its list (none: the default list) */
  list?: string;
  /** when work on it begins */
  start?: string;
  /** 1 high, 5 medium, 9 low (as in iCalendar); none when not set */
  priority?: 1 | 5 | 9;
  /** kept at the top of its list whatever the sort (CalDAV X-PINNED, as Nextcloud Tasks writes it) */
  pinned?: boolean;
  /** manual position in its list (CalDAV X-APPLE-SORT-ORDER, as Nextcloud Tasks writes it) */
  sortOrder?: number;
  /** shelved in the Someday collection (CalDAV X-SC-SOMEDAY) */
  someday?: boolean;
  /** cancelled without completing the task (CalDAV STATUS:CANCELLED) */
  cancelled?: boolean;
  /** prerequisite task ids that must finish before this task (CalDAV RELATED-TO;RELTYPE=DEPENDS-ON) */
  after?: string[];
  /** visibility (CalDAV CLASS: PUBLIC default, PRIVATE, CONFIDENTIAL) */
  privacy?: 'PUBLIC' | 'PRIVATE' | 'CONFIDENTIAL';
  /** place or room (CalDAV LOCATION) */
  location?: string;
  /** http(s) link (CalDAV URL) */
  url?: string;
  /** how far along, 0-100 */
  percent?: number;
  tags?: string[];
  notes?: string;
  /** comes back when done */
  repeat?: Recur;
  /** times a repeating task was done, and the last day it was */
  doneCount?: number;
  lastDone?: string;
  /** when it was written down (ISO time) and done (a day) */
  created?: string;
  doneAt?: string;
  /** the name a task app gave it on the CalDAV side, when not <id>.ics */
  href?: string;
  /** minutes focused on it with the timer */
  spent?: number;
}

/**
 * A task that comes back: every `every` days / weeks / months / years; weeks may name their days (Monday = 0). Counted
 * from its due date, or from the day it is done (`after`).
 */
export interface Recur {
  every: number; unit: 'day' | 'week' | 'month' | 'year'; days?: number[]; after?: boolean;
  /** monthly and yearly: the day of the month it falls on (the 31st stays the 31st after a shorter month) */
  monthDay?: number;
  /** it ends: after this many times done, or after this day */
  count?: number;
  until?: string;
}
/** A list of tasks of one's own, with a colour of the labels' tints. */
export interface TaskList { id: string; name: string; color?: ListColor }

/** An item of another document: its key (quarter:2026-Q4, month:2026-10, week:2026-W43) and its id. */
export interface ItemLink { key: string; id: string }
/** A card on a board: its project ('p:<id>' for one's own, 't:<id>' for a team's), board and card. */
export interface CardLink { project: string; board: string; card: string }

/** Kanban boards: lists of cards, each card a piece of work with labels, a due date, a checklist. */
export type LabelColor = 'grey' | 'blue' | 'green' | 'amber' | 'red';
/** A task list's dot; the calendars it is synced with come in more colours than the boards' labels. */
export type ListColor = LabelColor | 'violet';
export interface Card {
  id: string;
  title: string;
  description: string;
  labels: string[];
  due?: string;
  estimate?: number;
  checklist: Item[];
  created: string;
  /** time spent on it: `total` seconds stopped, plus the run since `startedAt` (ms) while it runs */
  stopwatch?: { total: number; startedAt?: number };
  /** the day's task made from it (the task keeps its id when carried to a later day) */
  planned?: { day: string; task: string };
}
export interface BoardList { id: string; name: string; cards: Card[] }
export type BoardBg = 'ocean' | 'forest' | 'plum' | 'slate' | 'rust' | 'ink';
/** A project's background: one of the tones above, or a colour of the person's own (#rrggbb). */
export type Background = BoardBg | `#${string}`;
export interface Board { id: string; name: string; lists: BoardList[]; labels: { id: string; name: string; color: LabelColor }[]; created: string; background?: Background }
/** A project (Planka's): boards that belong together, with a description and one background for all of them. */
export interface ProjectData { name: string; description?: string; background?: Background; boards: Board[]; created: string }
export interface Project extends ProjectData { id: string }
/** The account's own projects; `boards` is the single list kept before projects existed (moved into one project). */
/** A board template of the account's own: lists (with cards, if it was saved with them) and labels, by name. */
export interface TemplateCard { title: string; description?: string; labels?: string[]; checklist?: string[] }
export interface BoardTemplate { id: string; name: string; lists: { name: string; cards?: TemplateCard[] }[]; labels: { name: string; color: LabelColor }[]; created: string }
export interface BoardsDoc { projects?: Project[]; boards?: Board[]; favorites?: string[]; templates?: BoardTemplate[] }
export const emptyBoards = (): BoardsDoc => ({ projects: [] });
/** A team project: a document shared with its members (key team:<id>). */
export type TeamDoc = ProjectData;
export const emptyTeam = (): TeamDoc => ({ name: '', boards: [], created: '' });

/** A date to count down to (an exam, a trip); `time` in minutes, `created` the day it was added. */
export type CountdownKind = 'exam' | 'due' | 'event' | 'birthday' | 'trip';
export interface Countdown { id: string; name: string; date: string; time: number | null; created?: string; kind?: CountdownKind; yearly?: boolean }

/** Things to do that belong to no day yet; moved onto a day when there is room for them. */
/** The tasks (the doc keeps its first name, 'inbox'): all lists' tasks in one array, done ones too, and the lists. */
export interface SavedTaskFilter {
  id: string; name: string; list?: string; tag?: string; priority?: string;
  date?: string; from?: string; to?: string; status?: string;
  query?: string;
  estimate?: import('./taskSearch').EstimateFilter;
}
export interface TaskTemplateItem extends Pick<Item, 'text' | 'estimate' | 'tags' | 'notes' | 'priority'> {
  steps?: TaskTemplateItem[];
}
export interface TaskTemplate { id: string; name: string; items: TaskTemplateItem[] }
export interface InboxDoc { items: Item[]; lists?: TaskList[]; filters?: SavedTaskFilter[]; trash?: { item: Item; deletedAt: string }[]; templates?: TaskTemplate[] }
export const emptyInbox = (): InboxDoc => ({ items: [] });

export type FocusPhase = 'focus' | 'short' | 'long';

/** A running focus timer. The time left is worked out from `startedAt`, so a reload or another device carries on. */
export interface FocusActive {
  phase: FocusPhase;
  startedAt: string; // ISO; for a paused timer, when it was paused
  plannedMin: number;
  pausedLeft: number | null; // seconds left while paused
  blockId: string | null;
  label: string;
  /** a shared session with friends (lib/social.ts) this timer belongs to */
  roomId?: string;
  /** the task worked on: one of the day's tasks (`day`) or of the lists; its focused minutes add up on it */
  task?: { id: string; text: string; day?: boolean };
  /** what this session is for, in the person's words (optional) */
  intent?: string;
  /** the break after a focus phase, in minutes, when chosen at the start (else the settings' short break) */
  breakMin?: number;
  /** a break phase: the session it follows, so a note written during the break lands on that session */
  sessionId?: string;
  /** Flowtime count-up focus phase: counts up from 0 with no planned end (auto-finishes at FLOWTIME_MAX_MIN) */
  countUp?: true;
}

/** why a planned block went differently, recorded at the end of the day (optional) */
export type FocusReason = 'interrupted' | 'ranLong' | 'energy' | 'changed';
export interface FocusSession {
  /** 'manual': time worked away from the timer, added afterwards on the end-of-day screen; it counts in every focus total but not in the round cycle */
  source?: 'manual';
  reason?: FocusReason;
  id: string;
  blockId: string | null;
  label: string;
  kind: Kind | null;
  subject?: string;
  start: string;
  end: string;
  minutes: number;
  taskId?: string;
  taskText?: string;
  /** The task's planning day, or null for a task from the lists. Older sessions may omit this. */
  taskDay?: string | null;
  intent?: string;
  /** a short note written after the session */
  note?: string;
}

/** A date can use a different planning window without changing account defaults. */
export function daySettings(settings: Settings, day?: DayDoc | null): Settings {
  return typeof day?.wholeDay === 'boolean' ? { ...settings, wholeDay: day.wholeDay } : settings;
}

export interface DayDoc {
  wholeDay?: boolean;
  columns: Column[];
  keyTaskId?: string;
  tasks: Item[];
  notes: string;
  skippedHabits?: string[];
  habitNotes?: Record<string, string>;
  /** ids of the daily values this day was true to (Settings.values) */
  values?: string[];
  metrics: Record<string, number | boolean | null>;
  /** `ritual`: the steps as they read when the day was closed, so later edits to the ritual do not rewrite the record (absent on days closed before it existed, and on open days) */
  shutdown: { done: boolean; at: string | null; steps: Record<string, boolean>; ritual?: { id: string; text: string }[] };
  /** `cycleFrom`: how many of the day's sessions were logged before the current cycle of rounds began ("Reset cycle"); the dots, "Session n/N" and the long break count from there */
  /** `skippedRounds`: focus rounds of the current cycle that were skipped without counting any time (they still move the cycle on, like any skip). */
  focus?: { active: FocusActive | null; sessions: FocusSession[]; cycleFrom?: number; skippedRounds?: number };
  /** the weekly schedule entries already placed on this day (or deliberately left off it) */
  repeats?: string[];
}

/** What every plan above the day holds beside its goals (a week's goals are its `items`). */
export interface PlanDoc { priorities?: Item[]; todos?: Item[] }

export interface MonthDoc extends PlanDoc {
  goals: Item[];
  notes: string;
  dates: { id: string; date: string; text: string }[];
  /** goal id -> the month it was carried to, or 'left' when it was let go */
  carried?: Record<string, string>;
  /** when the month was planned with the planning steps */
  plannedAt?: string;
}

export interface WeekDoc extends PlanDoc {
  items: Item[];
  notes: string;
  experiment?: string;
  experimentResult?: 'worked' | 'change' | 'drop';
  /** when the week was planned with the weekly planning steps */
  plannedAt?: string;
}

export interface QuarterDoc extends PlanDoc {
  goals: Item[];
  notes: string;
  /** how much room the season is expected to have (a plain label: no score, no target) */
  season?: 'light' | 'normal' | 'heavy' | 'rest';
  /** the quarter-end steering check-in, once confirmed: what each goal got and how many goals it added to the next quarter */
  checkin?: { at: string; choices: Record<string, 'keep' | 'change' | 'drop'>; added: number };
  /** when to look at this quarter again (the quarter's last day when not set) */
  nextReview?: string;
  /** the day its goals were last looked over before the quarter's end */
  reviewed?: string;
  /** goal id -> the quarter it was carried forward to */
  carried?: Record<string, string>;
  /** when the quarter was planned with the planning steps */
  plannedAt?: string;
}

/** The year document: the review answers and an optional intention that quarter goals can serve (`up` = key `year:YYYY`, id `intention`). */
export interface YearDoc { good: string; change: string; less?: string; intention?: string; /** when the year was planned with the planning steps */ plannedAt?: string }
export const YEAR_INTENTION = 'intention';

export interface MetricDef {
  since?: string; // First eligible planning day, YYYY-MM-DD.
  frequency?: { mode: "daily" | "days" | "weekly" | "monthly" | "interval"; days?: number[]; count?: number; anchor?: string };
  trackAsHabit?: boolean;
  pauseRanges?: {from: string; to?: string}[];
  ruleHistory?: {from: string; target: number | null; frequency?: MetricDef['frequency']}[];
  archived?: boolean;
  /** a habit's own reminder, "HH:MM" local time: a push when it is due that day and not yet done or skipped */
  remindAt?: string;
  /** further reminder times, "HH:MM"; together with remindAt they are all of the habit's reminders */
  reminders?: string[];
  /** part of the day the habit belongs to; none = any time */
  slot?: 'morning' | 'noon' | 'evening';
  /** "avoid": stay at or under the limit (target); the default builds the habit up */
  direction?: 'build' | 'avoid';
  /** why it matters / who I want to be */
  why?: string;
  /** the cue: what it follows ("After coffee") */
  after?: string;
  /** the smallest version ("1 page") */
  smallest?: string;
  id: string;
  name: string;
  kind: 'number' | 'check';
  unit: string; // "h", "words"; empty for a check
  target: number | null; // per day
}

export interface FocusSettings {
  voice?: boolean;
  bell?: string;
  volume?: number;
  scheduled?: boolean;
  breaks?: { id: string; time: string; minutes: number; label: string }[];
  strict?: boolean;
  fullscreenBreak?: boolean;
  autoBreak?: boolean;
  autoFocus?: boolean;
  /** rain, waves, a fire to focus by: offered unless turned off */
  ambient?: boolean;
  focusMin: number;
  shortMin: number;
  longMin: number;
  longEvery: number;
  sound: boolean;
  metricId: string | null; // the number metric that collects focus time spent in deep blocks (hours)
  /** Flowtime proportional break percentage (default 20) and bounds in minutes (default 5–20) */
  flowBreakPct?: number;
  flowBreakMin?: number;
  flowBreakMax?: number;
}

/** A day's recurring blocks, suggested on the weekdays in `days` (Monday = 0). */
export interface DayTemplate {
  id: string;
  name: string;
  days: number[];
  blocks: { start: number; end: number; label: string; note: string; kind: Kind; subject?: string }[];
}

/** The parts of the planner one can turn off (Personalize -> Features); the day, its scales, focus and shutdown stay. */
export const FEATURE_GROUPS = {
  core: ['inbox', 'longTerm', 'habits', 'values', 'metrics', 'routines', 'friends'],
  study: ['exams', 'grades', 'countdown'],
  work: ['boards', 'timeReport'],
  life: ['bills'],
} as const;
export type Feature = typeof FEATURE_GROUPS[keyof typeof FEATURE_GROUPS][number];
export type Persona = Exclude<keyof typeof FEATURE_GROUPS, 'core'>;
export const FEATURES: Feature[] = Object.values(FEATURE_GROUPS).flat();
export const PERSONA_PRESETS: Record<Persona, readonly Feature[]> = {
  study: FEATURE_GROUPS.study,
  work: FEATURE_GROUPS.work,
  life: ['bills', 'habits', 'metrics', 'routines'],
};
type FeatureFlags = Partial<Record<Feature, boolean>>;
export function applyPreset(features: FeatureFlags | undefined, preset: Persona): FeatureFlags {
  const next = { ...features };
  for (const feature of PERSONA_PRESETS[preset]) next[feature] = true;
  return next;
}
/** The daily flow profile of a new account: the day, the week, tasks, habits and metrics; the rest can be turned on later. */
const DAILY_ON = new Set<Feature>(['inbox', 'habits', 'metrics']);
export const dailyFeatures = (everything = false) => Object.fromEntries(FEATURES.map(f => [f, everything || DAILY_ON.has(f)])) as Record<Feature, boolean>;
const OPT_IN = new Set<Feature>(['grades', 'timeReport', 'routines', 'bills', 'values']);
export const featureOn = (s: { features?: FeatureFlags }, f: Feature) => OPT_IN.has(f) ? s.features?.[f] === true : s.features?.[f] !== false;

export interface NotifyChoices {
  focus?: boolean;
  morning?: boolean;
  morningTasks?: boolean;
  /** "HH:MM" in the device's time zone; missing = 08:30 */
  morningAt?: string;
  evening?: boolean;
  /** "HH:MM"; missing = the end of the workday set in Settings, else 17:30 */
  eveningAt?: string;
  /** @deprecated replaced by `Settings.workDays`; read only (true = reminders on all seven days) */
  weekends?: boolean;
}

/** The weekly review day: the chosen one, else the day before the week starts (Sunday when the week begins on Monday). */
export function reviewDayOf(s: { reviewDay?: number; weekStart?: number }): number {
  return Number.isInteger(s.reviewDay) && s.reviewDay! >= 0 && s.reviewDay! <= 6 ? s.reviewDay! : ((s.weekStart ?? 1) + 6) % 7;
}

/** Weekdays as `Date#getDay` numbers: 0 = Sunday … 6 = Saturday. */
const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];
/**
 * The work days: the chosen ones, else (an account from before the setting) every day when it had asked for weekend
 * reminders, else Monday to Friday. The server reads the same rule (server/src/push.mjs: workDaysOf).
 */
export function workDaysOf(s: Pick<Settings, 'workDays' | 'notify'>): number[] {
  const own = s.workDays?.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (Array.isArray(s.workDays) && own) return [...new Set(own)].sort((a, b) => a - b);
  return s.notify?.weekends === true ? [0, 1, 2, 3, 4, 5, 6] : DEFAULT_WORK_DAYS;
}

export interface ScheduleException { id: string; from: string; to: string; label: string; applies: 'all' | string[] }
export interface NavigationPreferences {
  order?: string[];
  hidden?: string[];
  phone?: string[];
  capsule?: boolean;
  /** the desktop sidebar: icons only (default; its toggle or [ opens it), open with names, or opening over the page on hover */
  rail?: RailMode;
  /** earlier form of rail: 'open' */
  labels?: boolean;
}

type RailMode = 'icons' | 'hover' | 'open';
export const railMode = (s: { nav?: NavigationPreferences }): RailMode => s.nav?.rail ?? (s.nav?.labels ? 'open' : 'icons');

export const RAIL_ITEMS = [
  'home', 'inbox', 'day', 'week', 'month', 'year', 'quarter', 'search', 'focus',
  'boards', 'countdown', 'habits', 'values', 'metrics', 'grades', 'timeReport', 'routines', 'bills', 'shutdown', 'settings',
] as const;

const NAV_FEATURE: Readonly<Partial<Record<string, Feature>>> = {
  month: 'longTerm', year: 'longTerm', quarter: 'longTerm',
  inbox: 'inbox', boards: 'boards', countdown: 'countdown', habits: 'habits', metrics: 'metrics',
  grades: 'grades', timeReport: 'timeReport', routines: 'routines', bills: 'bills', values: 'values',
};

export const fixedRailItem = (id: string) => id === 'home' || id === 'settings';

/** The optional feature a screen belongs to, when it is turned off. */
export function featureOff(settings: Settings, id: string): Feature | undefined {
  const feature = NAV_FEATURE[id];
  return feature && !featureOn(settings, feature) ? feature : undefined;
}

export function navItemEnabled(settings: Settings, id: string) {
  if (id === 'capture') return settings.phoneQuickCapture !== false;
  const feature = NAV_FEATURE[id];
  return !feature || featureOn(settings, feature);
}

export function railOrder(settings: Settings) {
  const saved = Array.isArray(settings.nav?.order) ? settings.nav.order : [];
  const known: readonly string[] = RAIL_ITEMS;
  return [...new Set([...saved.filter(id => known.includes(id)), ...known])];
}

export function phoneSlots(settings: Settings) {
  const defaults = ['day', ...(settings.phoneQuickCapture === false ? ['week', 'focus'] : ['capture', 'focus'])];
  const known = [...RAIL_ITEMS.filter(id => id !== 'home'), 'agenda', 'capture'];
  const saved = Array.isArray(settings.nav?.phone) ? settings.nav.phone.slice(0, 3) : [];
  const slots = saved.map((id, index) => known.includes(id) && navItemEnabled(settings, id) && saved.indexOf(id) === index ? id : undefined);
  return defaults.map((_, index) => {
    if (slots[index]) return slots[index]!;
    const fallback = [...defaults, ...known].find(id => !slots.includes(id) && navItemEnabled(settings, id))!;
    slots[index] = fallback;
    return fallback;
  });
}

export const MONTH_LAYOUTS = ['side', 'bottom', 'weeks'] as const;
export type MonthLayout = typeof MONTH_LAYOUTS[number];

export const QUARTER_WEEKS = ['goals', 'table'] as const;
export type QuarterWeeksView = typeof QUARTER_WEEKS[number];

export interface PageViews {
  day?: { notes?: boolean; metrics?: boolean };
  week?: { notes?: boolean; seasonGoals?: boolean };
  month?: { notes?: boolean; layout?: MonthLayout };
  quarter?: { weeks?: QuarterWeeksView };
  tasks?: { collection?: Collection | 'inbox'; sort?: Sort; showCompleted?: boolean };
  focus?: { mode?: FocusMode; history?: boolean };
  habits?: { layout?: 'grid' | 'list'; period?: 'recent' | 'month' | 'chain'; chain?: string; chainStyle?: 'calendar' | 'months' | 'links' };
  projects?: { sort?: ProjectSort };
}

/** How the Boards page orders projects: last opened, by name, or newest first. */
export const PROJECT_SORTS = ['recent', 'name', 'created'] as const;
export type ProjectSort = typeof PROJECT_SORTS[number];

export function setPageView<Page extends keyof PageViews>(settings: Settings, page: Page, change: NonNullable<PageViews[Page]>): Settings {
  return { ...settings, views: { ...settings.views, [page]: { ...settings.views?.[page], ...change } } };
}

/** Device preferences that predate the account's page views. Read them until that option is saved. */
export function readLegacyView(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function readLegacyChoice<T extends string>(key: string, choices: readonly T[]): T | undefined {
  const value = readLegacyView(key);
  return choices.find(choice => choice === value);
}

/** `note` is what the value means to its owner; missing, one of Franklin's virtues shows his own words, and '' shows none */
export interface ValueDef { id: string; name: string; note?: string; /** out of the list, its marks kept */ archived?: boolean }

export interface Settings {
  /** the daily values, in the owner's order */
  values?: ValueDef[];
  /** week id -> the value it looked at most closely, written down when the list changes (lib/values.ts) */
  valueWeeks?: Record<string, string>;
  views?: PageViews;
  home?: HomeLayout;
  homeScratchpad?: string;
  nav?: NavigationPreferences;
  textSize?: 'small' | 'default' | 'large';
  density?: 'comfortable' | 'compact';
  /** the one data colour: blue by default; graphite makes the planner fully achromatic */
  accent?: 'blue' | 'teal' | 'violet' | 'amber' | 'rose' | 'graphite';
  defaultCaptureList?: string;
  smartTaskSyntax?: boolean;
  newTaskPosition?: 'top' | 'bottom';
  dateFormat?: 'language' | 'dmy' | 'mdy' | 'iso';
  dailyWorkloadHours?: number;
  interruptionReserve?: number;
  warnTimeZoneChange?: boolean;
  spellcheckNotes?: boolean;
  quietHours?: { enabled: boolean; from: string; to: string };
  defaultBlockMinutes?: 15 | 30 | 45 | 60 | 90;
  appointmentBuffer?: number;
  suggestBreakAfter?: BreakAfter;
  startScreen?: "home" | "day";
  weekStart: 1 | 0 | 6;
  /** the day of the week the planner suggests reviewing the week and sends the weekly e-mail (0 = Sunday … 6); missing = the day before the first day of the week */
  reviewDay?: number;
  /** how times are shown: the 24-hour clock (missing) or the 12-hour one with AM/PM; stored times stay "HH:MM" */
  timeFormat?: '24h' | '12h';
  /** the days of the week that are work days (0 = Sunday … 6); missing = Monday to Friday. Morning and evening reminders go out only on these. */
  workDays?: number[];
  phoneQuickCapture?: boolean;
  exceptions?: ScheduleException[];
  /** the week in review by e-mail every Sunday (when the server sends e-mail) */
  weeklyMail?: boolean;
  /** parts of the planner turned off (missing = on) */
  features?: Partial<Record<Feature, boolean>>;
  lang?: Lang;
  templates?: DayTemplate[];
  tourDone?: boolean;
  /** the first-run setup (workday, metrics, look) was finished or skipped */
  setupDone?: boolean;
  /** the day the first-run setup ended: what came before it is nobody's missed day */
  setupAt?: string;
  /** the first-run setup opened again from Settings (it then starts from the current settings and can be left unchanged) */
  setupAgain?: boolean;
  /** read-only calendar feeds (ICS) whose events show on the day's grid */
  calendars?: { id: string; name: string; url: string }[];
  focus?: FocusSettings;
  startHour: number;
  endHour: number;
  /** plan all 24 hours instead of startHour..endHour (kept, for switching back) */
  wholeDay?: boolean;
  /** blocks that come back every week */
  schedule?: Repeat[];
  /** dates counted down to on the Countdown screen */
  countdowns?: Countdown[];
  /** exams being studied for, with their study plan's settings */
  exams?: import('./exam').Exam[];
  /** subjects given to blocks so far, offered when naming the next one */
  subjects?: string[];
  /** a notification as a block begins (`before` minutes ahead; null = none) and a focus session started by itself */
  defaultTaskReminder?: number | null;
  reminders?: { before: number | null; autoFocus: boolean };
  /** push notifications while the app is closed: the end of a focus or break phase (on unless turned off), a morning "plan your day" and an evening "time to shut down" reminder (off until turned on) */
  notify?: NotifyChoices;
  /** the first-run answers: what the planner is for, what it is used for, whether to focus with friends */
  profile?: { uses: string[]; activities: string[]; together: boolean };
  /** open tasks of earlier days: offered on today ('ask', the default) or moved by themselves ('auto') */
  unifiedTasks?: boolean;
  carryTasks?: 'ask' | 'auto';
  /** minutes after midnight the planning day begins (0..360; missing = midnight): working past midnight still counts as the day before */
  dayStart?: number;
  /** suppress non-urgent push reminders once today's day is closed until next dayStart (fallback 04:00) */
  quietAfterShutdown?: boolean;
  metrics: MetricDef[];
  ritual: { id: string; text: string }[];
}

export const defaultFocus = (): FocusSettings => ({ focusMin: 25, shortMin: 5, longMin: 15, longEvery: 4, sound: true, metricId: 'deep', flowBreakPct: 20, flowBreakMin: 5, flowBreakMax: 20 });

export const MAX_COLUMNS = 4;

export const uid = () => Math.random().toString(36).slice(2, 10);

export const emptyDay = (): DayDoc => ({
  columns: [{ from: null, closedAt: null, blocks: [] }],
  tasks: [],
  notes: '',
  metrics: {},
  shutdown: { done: false, at: null, steps: {} },
});

export const emptyWeek = (): WeekDoc => ({ items: [], notes: '' });
export const emptyQuarter = (): QuarterDoc => ({ goals: [], notes: '' });
export const emptyMonth = (): MonthDoc => ({ goals: [], notes: '', dates: [] });

// The shutdown ritual, in the language the planner starts in.
export const defaultSettings = (lang: Lang = getLang()): Settings => {
  const d = dict(lang).defaults;
  return {
    lang,
    weekStart: 1,
    unifiedTasks: false,
    textSize: 'default',
    density: 'comfortable',
    focus: defaultFocus(),
    startHour: 9,
    endHour: 17,
    suggestBreakAfter: BREAK_AFTER_DEFAULT,
    metrics: [
      { id: 'deep', name: d.metrics.deep.name, kind: 'number', unit: d.metrics.deep.unit, target: 3 },
      { id: 'exercise', name: d.metrics.exercise.name, kind: 'check', unit: '', target: null },
    ],
    ritual: ['inbox', 'capture', 'calendar', 'week', 'tomorrow'].map((id) => ({ id, text: d.ritual[id] })),
  };
};

/** On a language switch, default words the user never changed follow the new language; their own words stay. */
export function translateDefaults(s: Settings, from: Lang, to: Lang): Settings {
  const a = dict(from).defaults, b = dict(to).defaults;
  const ms = a.metrics as Record<string, { name: string; unit: string }>, mt = b.metrics as Record<string, { name: string; unit: string }>;
  return {
    ...s,
    lang: to,
    metrics: s.metrics.map((m) => (ms[m.id] ? {
      ...m,
      name: m.name === ms[m.id].name ? mt[m.id].name : m.name,
      unit: m.unit === ms[m.id].unit ? mt[m.id].unit : m.unit,
    } : m)),
    ritual: s.ritual.map((r) => (a.ritual[r.id] && r.text === a.ritual[r.id] ? { ...r, text: b.ritual[r.id] } : r)),
  };
}

/** The column being worked in: the last one. */
export const activeColumn = (d: DayDoc) => d.columns[d.columns.length - 1];

/** Minutes of each kind planned in a column, from its start (or revision point) on. */
export function plannedByKind(col: Column): Record<Kind, number> {
  const out = { deep: 0, shallow: 0, meeting: 0, overflow: 0, personal: 0 } as Record<Kind, number>;
  for (const b of col.blocks) out[b.kind] += b.end - b.start;
  return out;
}

/** Blocks of the plan as it stood at the end: each column's blocks up to where it was revised, then the last column. */
/** The day as it stood: each version's blocks up to where it was redrawn, then the last version. What looks back on a day,
 *  or counts it, reads this; the last column alone has lost the hours before the redraw. */
export const effectivePlan = (d: DayDoc): Block[] => stoodBlocks(d).sort((a, b) => a.start - b.start);

export function minutesOfKind(d: DayDoc, kind: Kind): number {
  return unionMinutes(effectivePlan(d).filter((b) => b.kind === kind)); // overlapping blocks count a minute once
}

/** Closes or reopens a day's shutdown. Closing records the ritual as it reads now; reopening drops that record so the day follows the current steps again. */
export function closeShutdown(s: DayDoc['shutdown'], done: boolean, ritual: { id: string; text: string }[]): DayDoc['shutdown'] {
  const { ritual: _record, ...rest } = s;
  return { ...rest, done, at: done ? new Date().toISOString() : null, ...(done ? { ritual: ritual.map(({ id, text }) => ({ id, text })) } : {}) };
}

