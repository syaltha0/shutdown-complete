// To-dos handed down the plans (quarter -> month -> week -> day) stay one to-do: a copy taken into the scale below has
// `same: true` beside its `up` link, and ticking any of them ticks the rest. Goals and priorities are only tied (`up`
// without `same`): a week's part of a month's goal does not finish it.

/** The lists of ticks each kind of document holds. */
export const LISTS = { day: ['tasks'], week: ['items', 'priorities', 'todos'], month: ['goals', 'priorities', 'todos'], quarter: ['goals', 'priorities', 'todos'] };
const BELOW = { quarter: 'month', month: 'week', week: 'day' };
const kindOf = (key) => key.split(':')[0];
const rows = (key, value) => (LISTS[kindOf(key)] ?? []).flatMap((list) => value?.[list] ?? []);

/**
 * After `key` was saved: every other copy of what was just ticked (or unticked) there. `get(key)` reads a document's
 * value, `find(kind, id)` gives the [key, value] of the documents of a kind that mention an id. Returns key -> new value.
 */
export function chainTicks(key, previous, value, { get, find }) {
  const changed = new Map();
  if (!LISTS[kindOf(key)]) return changed;
  const was = new Map(rows(key, previous).map((x) => [x.id, !!x.done]));
  const queue = rows(key, value).filter((x) => !!x.done !== (was.get(x.id) ?? false)).map((item) => ({ key, item }));
  const seen = new Set(queue.map((x) => `${x.key}#${x.item.id}`));
  const read = (k) => (k === key ? value : changed.get(k) ?? get(k));
  const set = (k, id, done) => {
    if (k === key || seen.has(`${k}#${id}`)) return;
    seen.add(`${k}#${id}`);
    const doc = read(k), item = rows(k, doc).find((x) => x.id === id);
    if (!item || item.cancelled) return;
    if (!!item.done !== done) {
      const next = { ...doc };
      for (const list of LISTS[kindOf(k)]) if (doc[list]?.some((x) => x.id === id)) next[list] = doc[list].map((x) => (x.id === id ? { ...x, done } : x));
      changed.set(k, next);
    }
    queue.push({ key: k, item: { ...item, done } });
  };
  for (let i = 0; i < queue.length && i < 500; i++) {
    const { key: k, item } = queue[i], done = !!item.done;
    if (item.same && item.up && LISTS[kindOf(String(item.up.key))]) set(item.up.key, item.up.id, done);
    const below = BELOW[kindOf(k)];
    if (below) for (const [at, doc] of find(below, item.id)) for (const x of rows(at, doc)) if (x.same && x.up?.key === k && x.up.id === item.id) set(at, x.id, done);
  }
  return changed;
}
