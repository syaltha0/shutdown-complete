// The planner's words in English and Turkish. Every visible string comes from here.
// The language lives in the settings document (so every device shows the same one) and in localStorage
// (so the sign-in screen knows it before the settings load).
import { useSyncExternalStore } from 'react';
import type { Words } from './words/en';

export type Lang = 'en' | 'tr';

const loaders = {
  en: () => import('./words/en').then(({ en, url }) => ({ words: en, url })),
  tr: () => import('./words/tr').then(({ tr, url }) => ({ words: tr, url })),
};
const pending: Partial<Record<Lang, ReturnType<(typeof loaders)[Lang]>>> = {};
const dicts: Partial<Record<Lang, Words>> = {};
const listeners = new Set<() => void>();
const KEY = 'sc-lang';

function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'tr') return v;
  } catch { /* private mode */ }
  return navigator.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

let current = initial();

export const getLang = () => current;
export const loadedWords = (l: Lang) => dicts[l];
export function dict(l: Lang): Words {
  const words = dicts[l];
  if (!words) throw Error(`Dictionary ${l} must be loaded before use`);
  return words;
}

function load(l: Lang) {
  return pending[l] ??= loaders[l]().then(module => {
    dicts[l] = module.words;
    return module;
  }).catch(error => {
    delete pending[l];
    throw error;
  });
}

export const loadLang = (l: Lang) => load(l).then(({ words }) => words);

/** Loads the language to start in. If its file cannot be fetched (offline before it was cached), the other language
 * is used for this visit; only when neither loads does this reject. */
export async function initLang() {
  try {
    document.documentElement.lang = (await loadLang(current)).locale;
  } catch (error) {
    const other: Lang = current === 'en' ? 'tr' : 'en';
    try { document.documentElement.lang = (await loadLang(other)).locale; } catch { throw error; }
    current = other; // for this visit only: the saved choice stays, so the next start tries it again
  }
}

/** Warm both assets once the worker controls the page, including early imports. */
export async function warmLanguages() {
  await Promise.all((['en', 'tr'] as const).map(async l => {
    const early = pending[l];
    const { url } = await load(l);
    if (early) await fetch(url);
  }));
}

/** Switches to a loaded dictionary and refreshes the app. */
export function setLang(l: Lang) {
  if (l === current) return;
  document.documentElement.lang = dict(l).locale;
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useLang = () => useSyncExternalStore(subscribe, getLang);
export const T = () => dict(current);
export const useT = T;
