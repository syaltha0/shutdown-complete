// fmt is metadata, separate from both document content and the optimistic write counter.
// Each type owns its history: index 0 is the pure v1 -> v2 transformer.
export const documentMigrations = Object.freeze(Object.fromEntries(
  ['day', 'week', 'month', 'quarter', 'year', 'settings', 'inbox', 'boards', 'courses', 'routines', 'bills', 'team'].map(type => [type, Object.freeze([])]),
));
export class DocumentFormatError extends Error {}

export function upgradeDocument(key, value, fmt = 1, registry = documentMigrations) {
  const type = key.split(':')[0];
  if (!Object.hasOwn(registry, type)) throw new DocumentFormatError(`Unknown document type: ${type}`);
  const steps = registry[type];
  const current = steps.length + 1;
  if (!Number.isInteger(fmt) || fmt < 1 || fmt > current) {
    const received = typeof fmt === 'object' && fmt !== null ? 'object' : fmt;
    throw new DocumentFormatError(`Unsupported ${type} document format ${received}; supported format is ${current}.`);
  }
  let next = structuredClone(value);
  for (let version = fmt; version < current; version++) next = steps[version - 1](next);
  return { value: next, fmt: current };
}

// Older writes could leave a day without a plan (an empty column list) or without fields added later. Readers
// dereference all of them, so the stored day always gets the defaults; existing values are kept as they are.
export function completeEmptyDay(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const day = { tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} }, ...value };
  if (day.columns === undefined || (Array.isArray(day.columns) && day.columns.length === 0)) day.columns = [{ from: null, closedAt: null, blocks: [] }];
  // one level deeper too: a column without blocks or a shutdown without steps is dereferenced the same way
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (Array.isArray(day.columns)) day.columns = day.columns.map((col) => (isObject(col) ? { from: null, closedAt: null, blocks: [], ...col } : col));
  if (isObject(day.shutdown)) day.shutdown = { done: false, at: null, steps: {}, ...day.shutdown };
  return day;
}
