export const homeSizes = {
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

export const stockHomeIds = Object.keys(homeSizes) as HomeCardId[];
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
