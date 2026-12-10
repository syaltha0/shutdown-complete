// fmt is metadata, separate from both document content and the optimistic write counter.
// Each type owns its history: index 0 is the pure v1 -> v2 transformer.
export const documentMigrations = Object.freeze(Object.fromEntries(
  ['day', 'week', 'month', 'quarter', 'year', 'settings', 'inbox', 'boards', 'team'].map(type => [type, Object.freeze([])]),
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

// Older writes could represent a day with tasks and no plan using an empty column list.
export function completeEmptyDay(value) {
  if (!Array.isArray(value?.columns) || value.columns.length !== 0) return value;
  return {
    notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} }, ...value,
    columns: [{ from: null, closedAt: null, blocks: [] }],
  };
}
