import { completeEmptyDay, DocumentFormatError, upgradeDocument } from './migrate-docs.mjs';

const MAX_DOCUMENT_CHARS = 512 * 1024;
// the task lists hold every task ever done, and here also the objects tasks came in from other apps as (vtodo.mjs)
const MAX_INBOX_CHARS = 4 * 1024 * 1024;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = (value) => typeof value === 'string';
const number = Number.isFinite;
const boolean = (value) => typeof value === 'boolean';
const array = (check) => (value) => Array.isArray(value) && value.every(check);
const optional = (check) => (value) => value === undefined || check(value);
const nullable = (check) => (value) => value === null || check(value);
// A missing field passes: older stored documents may lack fields added later, and the server never required them.
// A present field must have the type readers dereference, so a wrong type cannot reach other devices.
const shape = (fields) => {
  const entries = Object.entries(fields);
  return (value) => object(value) && entries.every(([field, check]) => value[field] === undefined || check(value[field]));
};

// Check fields used by readers and leave other fields intact for round trips.
const strings = array(string);
const named = shape({ id: string, name: string });
const valueDefinition = (value) => object(value) && string(value.id) && string(value.name) && (value.note === undefined || string(value.note))
  && (value.archived === undefined || boolean(value.archived));
const textItem = { id: string, text: string };
const calendarDate = (value) => {
  if (!string(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const checkpoint = (value) => {
  if (!object(value) || !calendarDate(value.date)
    || !string(value.text) || !value.text.trim() || /[\r\n]/.test(value.text)) return false;
  const { progress } = value;
  return progress === undefined || (object(progress) && Number.isSafeInteger(progress.done)
    && Number.isSafeInteger(progress.total) && progress.done >= 0 && progress.total > 0 && progress.done <= progress.total);
};
const item = shape({
  ...textItem, done: boolean, notes: optional(string), tags: optional(strings),
  privacy: optional(string), location: optional(string), url: optional(string),
  steps: optional(array((step) => item(step))), repeat: optional(object), plannedRepeat: optional(object),
});
const items = array(item);
const checkpoints = optional(array(checkpoint));
const goals = array((value) => item(value) && checkpoints(value.checkpoints));
const blockFields = { start: number, end: number, label: string, note: string, kind: string };
const column = shape({ blocks: array(shape({ id: string, ...blockFields })) });
const shutdown = shape({ done: boolean, at: nullable(string), steps: object });
const focus = shape({ active: optional(nullable(object)), sessions: array(shape({ id: string, label: string, start: string, end: string, minutes: number })) });

const card = shape({ id: string, title: string, description: string, labels: strings, checklist: items });
const board = shape({ id: string, name: string, lists: array(shape({ id: string, name: string, cards: array(card) })), labels: array(named) });
const project = { name: string, description: optional(string), boards: array(board) };
const templateCard = shape({ title: string, description: optional(string), labels: optional(strings), checklist: optional(strings) });
const boardTemplate = shape({
  id: string, name: string, labels: array(shape({ name: string })),
  lists: array(shape({ name: string, cards: optional(array(templateCard)) })),
});
const taskTemplateItem = shape({ text: string, tags: optional(strings), steps: optional(array((step) => taskTemplateItem(step))) });

const homeEntry = (value) => object(value) && string(value.id) && value.id.length > 0 &&
  value.id.length <= 128 && string(value.size) && boolean(value.hidden) && object(value.options) &&
  Buffer.byteLength(JSON.stringify(value.options)) <= 4096;
const home = (value) => object(value) && Number.isSafeInteger(value.version) && (
  value.version > 1 ||
  (value.version === 1 && Array.isArray(value.cards) && value.cards.length <= 32 && value.cards.every(homeEntry))
);

const validators = {
  day: shape({
    columns: array(column), tasks: items, notes: string, metrics: object, shutdown,
    focus: optional(nullable(focus)), skippedHabits: optional(strings), habitNotes: optional(object), values: optional(strings), repeats: optional(strings),
  }),
  week: shape({ items, priorities: optional(items), todos: optional(items), notes: string, experiment: optional(string) }),
  month: shape({ goals, priorities: optional(items), todos: optional(items), notes: string, dates: optional(array(shape({ ...textItem, date: string }))), carried: optional(object) }),
  quarter: shape({ goals, priorities: optional(items), todos: optional(items), notes: string, checkin: optional(shape({ choices: object })), carried: optional(object) }),
  year: shape({ good: string, change: string, less: optional(string), intention: optional(string) }),
  settings: shape({
    home, homeScratchpad: (value) => string(value) && value.length <= 8000,
    // The client overlays settings on the defaults, including the original metric and ritual lists.
    metrics: optional(array(shape({ id: string, name: string, unit: string, kind: string }))),
    ritual: optional(array(shape(textItem))), focus: optional(nullable(shape({ breaks: optional(array(object)) }))),
    values: optional(array(valueDefinition)), valueWeeks: optional((value) => object(value) && Object.values(value).every(string)), workDays: optional(array(number)), subjects: optional(strings), calendars: optional(array(shape({ id: string, name: string, url: string }))),
    schedule: optional(array(shape({ id: string, ...blockFields, days: array(number), since: string, until: optional(calendarDate) }))),
    templates: optional(array(shape({ id: string, name: string, days: array(number), blocks: array(shape(blockFields)) }))),
    exceptions: optional(array(object)), countdowns: optional(array(object)), exams: optional(array(object)),
    profile: optional(shape({ uses: strings, activities: strings })),
  }),
  inbox: shape({
    items, lists: optional(array(named)), filters: optional(array(named)),
    trash: optional(array(shape({ item, deletedAt: string }))),
    templates: optional(array(shape({ id: string, name: string, items: array(taskTemplateItem) }))),
  }),
  boards: shape({ projects: optional(array(shape({ id: string, ...project }))), boards: optional(array(board)), favorites: optional(strings), templates: optional(array(boardTemplate)) }),
  courses: object,
  routines: object,
  bills: object,
  team: shape(project),
};

export class DocumentValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function validateDocument(key, value, fmt) {
  const type = key.split(':')[0];
  try {
    const upgraded = upgradeDocument(key, value, fmt);
    if (type === 'day') upgraded.value = completeEmptyDay(upgraded.value);
    const json = JSON.stringify(upgraded.value);
    // counted in UTF-16 units as before, so documents with non-ASCII text keep the same allowance
    if (json !== undefined && json.length > (type === 'inbox' ? MAX_INBOX_CHARS : MAX_DOCUMENT_CHARS)) {
      throw new DocumentValidationError('Document too large', 413);
    }
    if (!validators[type](upgraded.value)) throw new DocumentValidationError(`Invalid document shape: ${key}`);
    return { ...upgraded, json };
  } catch (error) {
    if (error instanceof DocumentFormatError) throw new DocumentValidationError(error.message);
    if (error instanceof RangeError) throw new DocumentValidationError(`Invalid document shape: ${key}`);
    throw error;
  }
}
