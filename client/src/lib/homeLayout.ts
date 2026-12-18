// The stock overview's cards (in their default order) and the ones only added from the gallery.
const stockSizes = {
  hello: ['medium', 'wide'],
  habits: ['medium', 'wide', 'tall'],
  timeline: ['wide', 'medium'],
  today: ['tall', 'medium', 'wide'],
  focus: ['small', 'medium'],
  streak: ['small', 'medium'],
  ahead: ['tall', 'medium', 'wide'],
  recent: ['medium', 'wide'],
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

export const stockHomeIds = Object.keys(stockSizes) as HomeCardId[];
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
