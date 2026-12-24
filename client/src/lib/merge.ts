/**
 * Three-way merge of a planner document: `base` is what both sides started from, `mine` the edit the server refused,
 * `theirs` what another device saved meanwhile. Returns null when the same thing was changed on both sides (or the
 * result would not make sense as a plan): then the person decides, through the kept draft.
 */
export function mergeDocs(base: unknown, mine: unknown, theirs: unknown): { value: unknown } | null {
  try {
    const value = merge(base, mine, theirs, '');
    return sound(value, mine, theirs) ? { value } : null;
  } catch (e) {
    if (e === CONFLICT) return null;
    throw e;
  }
}

const CONFLICT = Symbol('conflict');
type Obj = Record<string, unknown>;
type Row = Obj & { id: string };
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRows = (v: unknown): v is Row[] => Array.isArray(v) && v.every((x) => isObject(x) && typeof x.id === 'string') && new Set(v.map((x) => x.id)).size === v.length;
const isNames = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string') && new Set(v).size === v.length;

export { equal as sameDocumentValue };
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  // a field set to undefined is a field that is not there: JSON drops it on the way to the server
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!equal(a[k], b[k])) return false;
  return true;
}

/** Things that only make sense whole: half of one device's timer and half of another's is neither. */
const WHOLE = new Set(['active', 'repeat', 'frequency', 'plannedRepeat']);

function merge(base: unknown, mine: unknown, theirs: unknown, field: string): unknown {
  if (equal(mine, theirs) || equal(base, theirs)) return mine;
  if (equal(base, mine)) return theirs;
  if (WHOLE.has(field)) throw CONFLICT;
  if (isObject(mine) && isObject(theirs)) {
    const from = isObject(base) ? base : {};
    const next: Obj = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge(from[k], mine[k], theirs[k], k);
      if (v !== undefined) next[k] = v;
    }
    return next;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const from = base ?? [];
    if (!mine.length && !theirs.length) return mine;
    // plain names first: an empty list counts as either kind
    if (isNames(from) && isNames(mine) && isNames(theirs)) return order(from, mine, theirs, (x) => x, (x) => mine.includes(x) === from.includes(x) ? theirs.includes(x) : mine.includes(x));
    if (isRows(from) && isRows(mine) && isRows(theirs)) return mergeRows(from, mine, theirs);
    // a day's plan versions have no id; they line up as long as nobody started a new one
    if (field === 'columns' && Array.isArray(from) && from.length === mine.length && mine.length === theirs.length) return mine.map((x, i) => merge(from[i], x, theirs[i], 'column'));
  }
  throw CONFLICT;
}

function mergeRows(base: Row[], mine: Row[], theirs: Row[]): Row[] {
  const [b, m, t] = [base, mine, theirs].map((list) => new Map(list.map((x) => [x.id, x])));
  const kept = new Map<string, Row>();
  for (const id of new Set([...b.keys(), ...m.keys(), ...t.keys()])) {
    const was = b.get(id), my = m.get(id), their = t.get(id);
    if (my && their) kept.set(id, merge(was, my, their, 'row') as Row);
    else if (!was) kept.set(id, (my ?? their)!); // added on one side
    else if (my || their) { if (!equal(was, my ?? their)) throw CONFLICT; } // deleted on one side, edited on the other
  }
  return order(base.map((x) => x.id), mine.map((x) => x.id), theirs.map((x) => x.id), (id) => kept.get(id)!, (id) => kept.has(id));
}

/** Keep the order of the side that moved things, and put what only the other side has after the neighbour it had there. */
function order<T>(base: string[], mine: string[], theirs: string[], pick: (id: string) => T, keep: (id: string) => boolean): T[] {
  const shared = (list: string[], other: string[]) => list.filter((id) => base.includes(id) && other.includes(id));
  const was = base.filter((id) => mine.includes(id) && theirs.includes(id));
  const moved = !equal(shared(mine, theirs), was), theyMoved = !equal(shared(theirs, mine), was);
  if (moved && theyMoved && !equal(shared(mine, theirs), shared(theirs, mine))) throw CONFLICT;
  const [lead, rest] = moved ? [mine, theirs] : [theirs, mine];
  const ids = [...lead];
  rest.forEach((id, i) => {
    if (ids.includes(id)) return;
    const before = rest.slice(0, i).reverse().find((x) => ids.includes(x));
    let at = before === undefined ? 0 : ids.indexOf(before) + 1;
    // both sides added at the same place: the other device's first, then these
    while (at < ids.length && !base.includes(ids[at]) && !rest.includes(ids[at])) at++;
    ids.splice(at, 0, id);
  });
  return ids.filter(keep).map(pick);
}

/** Edits that are fine apart can clash together: two blocks over the same hour, one card moved to two lists. */
function sound(value: unknown, mine: unknown, theirs: unknown): boolean {
  const all = count(value), a = count(mine), b = count(theirs);
  for (const [id, n] of all.ids) if (n > Math.max(1, a.ids.get(id) ?? 0, b.ids.get(id) ?? 0)) return false;
  if (all.inverted) return false;
  // settings: a workday whose start came from one device and its end from another
  if (isObject(value) && typeof value.startHour === 'number' && typeof value.endHour === 'number' && value.startHour >= value.endHour) return false;
  for (const pair of all.overlaps) if (!a.overlaps.has(pair) && !b.overlaps.has(pair)) return false;
  return true;
}

function count(value: unknown) {
  const ids = new Map<string, number>(), overlaps = new Set<string>();
  let inverted = false;
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) {
      const blocks = v.filter((x): x is Row & { start: number; end: number } => isObject(x) && typeof x.id === 'string' && typeof x.start === 'number' && typeof x.end === 'number').sort((x, y) => x.start - y.start);
      inverted ||= blocks.some((x) => x.end <= x.start);
      blocks.forEach((x, i) => { for (let j = i + 1; j < blocks.length && blocks[j].start < x.end; j++) overlaps.add([x.id, blocks[j].id].sort().join()); });
      // versions of a plan repeat the ids of the blocks they carry over, so ids are counted per list of versions
      v.forEach((x, i) => { if (isObject(x) && typeof x.id === 'string') { const k = `${path}#${x.id}`; ids.set(k, (ids.get(k) ?? 0) + 1); } walk(x, path.endsWith('columns') ? `${path}${i}` : path); });
    } else if (isObject(v)) for (const [k, x] of Object.entries(v)) walk(x, k === 'columns' ? 'columns' : path.startsWith('columns') ? path : '');
  };
  walk(value, '');
  return { ids, overlaps, inverted };
}
