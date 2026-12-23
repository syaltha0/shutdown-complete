// The stock overview's cards (in their default order) and the ones only added from the gallery.
const stockSizes = {
  hello: ['medium', 'wide', 'tall'],
  habits: ['medium', 'wide', 'tall'],
  timeline: ['wide', 'medium', 'tall'],
  today: ['tall', 'medium', 'wide'],
  focus: ['small', 'medium'],
  streak: ['small', 'medium'],
  ahead: ['tall', 'medium', 'wide'],
  recent: ['medium', 'wide', 'tall'],
  weeks: ['medium', 'wide', 'tall'],
} as const;
const gallerySizes = {
  routines: ['medium', 'small', 'tall'],
  bills: ['medium', 'small', 'tall'],
  grades: ['medium', 'small', 'tall'],
  timeWeek: ['medium', 'small', 'wide'],
  note: ['medium', 'tall', 'wide'],
  nextDate: ['small', 'medium'],
  metricChart: ['medium', 'wide'],
} as const;
export const homeSizes = { ...stockSizes, ...gallerySizes } as const;

export type HomeCardId = keyof typeof homeSizes;
export type HomeSize = (typeof homeSizes)[HomeCardId][number];
export type HomeOptions = Record<string, unknown>;
export interface HomeEntry {
  id: string;
  size: string;
  hidden: boolean;
  options: HomeOptions;
  [field: string]: unknown;
}
export interface HomeLayout {
  version: number;
  cards?: HomeEntry[];
  [field: string]: unknown;
}
export interface HomeV1 extends HomeLayout {
  version: 1;
  cards: HomeEntry[];
}

const stockHomeIds = Object.keys(stockSizes) as HomeCardId[];
/** Every card the gallery can offer: the stock ones first, then the extras. */
export const allHomeIds = Object.keys(homeSizes) as HomeCardId[];
const narrowHomeIds: HomeCardId[] = ['hello', 'timeline', 'today', 'habits', 'focus', 'streak', 'ahead', 'recent', 'weeks'];
export const isHomeCard = (id: string): id is HomeCardId => Object.hasOwn(homeSizes, id);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function defaultHome(narrow = false): HomeV1 {
  return { version: 1, cards: (narrow ? narrowHomeIds : stockHomeIds).map(id => ({
    id, size: homeSizes[id][0], hidden: false, options: {},
  })) };
}

export function resolveHome(value: unknown): { layout?: HomeV1; future: boolean } {
  if (!record(value)) return { future: false };
  if (typeof value.version === 'number' && Number.isSafeInteger(value.version) && value.version > 1) return { future: true };
  if (value.version !== 1 || !Array.isArray(value.cards) || value.cards.length > 32) return { future: false };
  const seen = new Set<string>();
  const cards: HomeEntry[] = [];
  for (const card of value.cards) {
    if (!record(card) || typeof card.id !== 'string' || !card.id || card.id.length > 128 ||
        typeof card.hidden !== 'boolean' || !record(card.options) ||
        new TextEncoder().encode(JSON.stringify(card.options)).length > 4096) return { future: false };
    if (!isHomeCard(card.id)) {
      if (typeof card.size !== 'string') return { future: false };
      cards.push({ ...card, id: card.id, size: card.size, hidden: card.hidden, options: card.options });
      continue;
    }
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    const sizes: readonly string[] = homeSizes[card.id];
    const size = typeof card.size === 'string' && sizes.includes(card.size) ? card.size : sizes[0];
    cards.push({ ...card, id: card.id, size, hidden: card.hidden, options: card.options });
  }
  return { layout: { ...value, version: 1, cards }, future: false };
}

export function changeHomeCard(layout: HomeV1, id: HomeCardId, change: Partial<Pick<HomeEntry, 'hidden' | 'size' | 'options'>>): HomeV1 {
  const existing = layout.cards.find(card => card.id === id);
  if (existing) return { ...layout, cards: layout.cards.map(card => card === existing ? { ...card, ...change } : card) };
  if (layout.cards.length >= 32) return layout;
  const card = { id, size: homeSizes[id][0], hidden: false, options: {}, ...change };
  return { ...layout, cards: [...layout.cards, card] };
}

export function moveHomeCard(layout: HomeV1, id: HomeCardId, target: HomeCardId, after: boolean): HomeV1 {
  if (id === target) return layout;
  const moving = layout.cards.find(card => card.id === id);
  if (!moving) return layout;
  const cards = layout.cards.filter(card => card !== moving);
  const index = cards.findIndex(card => card.id === target);
  if (index < 0) return layout;
  cards.splice(index + Number(after), 0, moving);
  return { ...layout, cards };
}

/** Whether two cards can trade places, each in the other's size. */
export function canTrade(layout: HomeV1, id: HomeCardId, target: HomeCardId) {
  const size = (card: HomeCardId) => layout.cards.find(x => x.id === card)?.size;
  const takes = (card: HomeCardId, wanted?: string) => !!wanted && (homeSizes[card] as readonly string[]).includes(wanted);
  return takes(id, size(target)) && takes(target, size(id));
}

/**
 * A card dropped on another trades places with it: each takes the other's position and size, so every other card stays
 * exactly where it is. The menu and the keyboard may also name a card that cannot take the other's size (a chart has no
 * quarter-width form); then the one moves beside the other and the grid is packed anew.
 */
export function dropHomeCard(layout: HomeV1, id: HomeCardId, target: HomeCardId, after: boolean): HomeV1 {
  const a = layout.cards.find(card => card.id === id), b = layout.cards.find(card => card.id === target);
  if (!a || !b || a === b) return layout;
  if (!canTrade(layout, id, target)) return moveHomeCard(layout, id, target, after);
  return { ...layout, cards: layout.cards.map(card => card === a ? { ...b, size: a.size } : card === b ? { ...a, size: b.size } : card) };
}

// The stock overview's places on twelve columns: row start / column start / row end / column end.
const stockSlots = ['1 / 1 / 2 / 8', '1 / 8 / 2 / 13', '2 / 1 / 3 / 13', '3 / 1 / 5 / 5', '3 / 5 / 4 / 8', '4 / 5 / 5 / 8', '3 / 8 / 5 / 13', '5 / 1 / 6 / 7', '5 / 7 / 6 / 13'];
const stockShape = Object.values(stockSizes).map(sizes => sizes[0] as string);
/** The stock places for a layout whose cards have the stock sizes in the stock order, whichever cards they are (so trading two keeps the whole arrangement); null for any other. */
export function stockPlaces(cards: readonly { id: string; size: string }[]): Map<string, string> | null {
  if (cards.length !== stockShape.length || cards.some((card, i) => card.size !== stockShape[i])) return null;
  return new Map(cards.map((card, i) => [card.id, stockSlots[i]]));
}

/** Where a card sits in the packed grid: how many columns it spans and on how many rows; `at` when it cannot follow from the order. */
interface HomePlace { span: number; rows: 1 | 2; at?: { row: number; col: number } }

/**
 * Packs the visible cards into full rows, whatever their sizes and order: cards keep their order and fill a row while
 * their usual widths fit (small a quarter, medium and tall a half, wide the whole row); the columns a row leaves over
 * are shared out among its cards, so every row ends flush and the grid stays symmetric. A tall card covers two rows;
 * when nothing would stand beside it on the second one, its neighbours fill that too: two of them stand one over the
 * other, one grows as tall as it (or, alone, it stays one row high) instead of leaving a hole.
 */
export function packHome(cards: readonly { id: string; size: string }[], cols: number): Map<string, HomePlace> {
  const places = new Map<string, HomePlace>();
  if (cols <= 1) {
    for (const card of cards) places.set(card.id, { span: 1, rows: 1 });
    return places;
  }
  const base = (size: string) => size === 'wide' ? cols : size === 'small' ? Math.max(1, Math.round(cols / 4)) : Math.round(cols / 2);
  // each row: free columns, the cards that start on it, the tall cards that reach into it from the row above
  type Row = { free: number; own: string[]; from: string[] };
  const rows: Row[] = [];
  const row = (i: number) => (rows[i] ??= { free: cols, own: [], from: [] });
  let current = 0;
  /**
   * Ends row i. When it holds only the lower halves of tall cards, their neighbours on the row above grow two rows high
   * beside them, which fills it; with no neighbours the tall cards stay one row high instead, and the row is free again
   * (false).
   */
  const close = (i: number) => {
    const r = row(i);
    if (!r.own.length && r.from.length) {
      const beside = (rows[i - 1]?.own ?? []).filter(id => places.get(id)!.rows === 1);
      if (beside.length === 2 && r.from.length === 1) {
        // two narrow cards twice as high as wide would be mostly empty
        const own = rows[i - 1].own, [top, bottom] = beside, tall = places.get(r.from[0])!;
        places.get(top)!.span = cols - tall.span;
        places.set(bottom, { span: cols - tall.span, rows: 1, at: { row: i + 1, col: own.indexOf(top) < own.indexOf(r.from[0]) ? 1 : tall.span + 1 } });
        r.free = 0; r.own.push(bottom);
        return true;
      }
      if (beside.length) {
        for (const id of beside) { places.get(id)!.rows = 2; r.free -= places.get(id)!.span; r.from.push(id); }
        return true;
      }
      for (const id of r.from) places.get(id)!.rows = 1;
      rows[i] = { free: cols, own: [], from: [] };
      return false;
    }
    if (r.free <= 0) return true;
    // share the rest among the cards that start here, one-row cards first (a tall card's width also binds the row below)
    const flat = r.own.filter(id => places.get(id)!.rows === 1);
    const takers = flat.length ? flat : r.own;
    // in proportion to their widths (small beside medium stays one to two); the remainder goes to the widest first
    const total = takers.reduce((sum, id) => sum + places.get(id)!.span, 0), extra = r.free;
    const grow = (id: string, by: number) => {
      const place = places.get(id)!;
      place.span += by; r.free -= by;
      if (place.rows === 2) row(i + 1).free -= by;
    };
    for (const id of takers) grow(id, Math.floor(extra * places.get(id)!.span / total));
    const widest = [...takers].sort((x, y) => places.get(y)!.span - places.get(x)!.span);
    for (let k = 0; r.free > 0 && widest.length; k = (k + 1) % widest.length) grow(widest[k], 1);
    return true;
  };
  for (const card of cards) {
    const span = Math.min(cols, base(card.size)), tall = card.size === 'tall' && span < cols;
    while (row(current).free < span || (tall && row(current + 1).free < span)) { if (close(current)) current += 1; }
    places.set(card.id, { span, rows: tall ? 2 : 1 });
    row(current).free -= span; row(current).own.push(card.id);
    if (tall) { row(current + 1).free -= span; row(current + 1).from.push(card.id); }
  }
  for (let i = current; i < rows.length; i += 1) close(i);
  return places;
}
