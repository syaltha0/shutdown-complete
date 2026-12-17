import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api, ApiError, type Doc } from './api';
import { keepPending, openOutbox, type PendingDoc } from './outbox';
import { applyHomeField, clearDrafts, readDrafts, same, saveDraft, setDraftOwner, type DraftScope, type HomeField } from './drafts';

export type SaveStatus = 'loading' | 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict' | 'offline';

const DEBOUNCE = 600;
const REFRESH_INTERVAL = 15_000;

/**
 * One shared store of documents. Every screen, the focus timer and the habit grid read and write the same entry
 * for a key, so the day open on Today and the timer ticking in the corner never overwrite each other.
 * A save carries the version it was based on; if another device wrote in between, the server refuses (409) and the
 * latest version replaces the local one, with status "conflict" so the screen can say so. What was refused is not
 * thrown away: it is kept as a draft (lib/drafts.ts) that the person can look at and put back.
 */
interface Entry {
  value: unknown;
  version: number;
  loaded: boolean;
  status: SaveStatus;
  error: string | null;
  pending: unknown | null; // the value waiting to be saved
  pendingScope?: DraftScope;
  sentScope?: DraftScope;
  sentValue?: unknown;
  inflight: boolean;
  sentAt?: number; // when the save in flight left
  timer?: number;
  loading?: Promise<void>;
  edits?: number; // invalidates reads started before a local edit
  lastRefresh?: number;
  refreshQueued?: boolean;
  listeners: Set<() => void>;
  snap: { value: unknown; version: number | null; status: SaveStatus; error: string | null };
}

const entries = new Map<string, Entry>();
const queueListeners = new Set<() => void>();
function combineScopes(earlier?: DraftScope, later?: DraftScope): DraftScope | undefined {
  if (!earlier && !later) return undefined;
  return { fields: { ...earlier?.fields, ...later?.fields }, other: !earlier || !later || earlier.other || later.other };
}

function keepQueued(key: string, e: Entry) {
  const value = e.pending ?? e.sentValue;
  const scope = e.pending == null ? e.sentScope : e.sentValue === undefined ? e.pendingScope : combineScopes(e.sentScope, e.pendingScope);
  const doc: (PendingDoc & { scope?: DraftScope }) | null = value === undefined ? null : { key, value, version: e.version, scope };
  keepPending(doc, key);
}

export async function restorePending(user: string) {
  setDraftOwner(user);
  for (const doc of await openOutbox(user)) {
    const e = entry(doc.key);
    e.edits = (e.edits ?? 0) + 1;
    e.pendingScope = (doc as PendingDoc & { scope?: DraftScope }).scope;
    e.value = e.pending = doc.value; e.version = doc.version; e.loaded = true; e.status = 'offline'; emit(e);
  }
  if (navigator.onLine) retryPending();
}
function retryPending() { entries.forEach((e, k) => { if (e.pending != null) { e.status = 'unsaved'; void flush(k); } }); }

/**
 * A server that cannot be reached while the browser itself is online (5xx, a dropped connection, no answer). A short
 * wait is normal and stays silent; once saves have failed for OUTAGE_AFTER (or three times in a row for OUTAGE_REPEAT),
 * `useOutage` turns true, and false again with the next save the server accepts.
 */
export const OUTAGE_AFTER = 20_000;
export const OUTAGE_REPEAT = 10_000;
const outageListeners = new Set<() => void>();
let outage: { since: number; fails: number } | null = null;
let stuck = false;
let outageTimer: number | undefined;
const unreachable = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500);
function judgeOutage() {
  window.clearTimeout(outageTimer);
  const now = Date.now();
  const hungSince = [...entries.values()].reduce((t, e) => (e.inflight && e.sentAt != null ? Math.min(t, e.sentAt) : t), Infinity); // a save that never answers
  const since = Math.min(outage?.since ?? Infinity, hungSince);
  const next = since !== Infinity && (now - since >= OUTAGE_AFTER || (!!outage && outage.fails >= 3 && now - since >= OUTAGE_REPEAT));
  if (!next && since !== Infinity) outageTimer = window.setTimeout(judgeOutage, Math.max(200, Math.min(since + OUTAGE_AFTER, outage && outage.fails >= 3 ? since + OUTAGE_REPEAT : Infinity) - now));
  if (next !== stuck) { stuck = next; outageListeners.forEach((l) => l()); }
}
function saveFailed() { outage = outage ?? { since: Date.now(), fails: 0 }; outage.fails++; judgeOutage(); }
let lastSaved: number | null = null;
const savedListeners = new Set<() => void>();
function saveWorked() { lastSaved = Date.now(); savedListeners.forEach((l) => l()); if (outage) { outage = null; judgeOutage(); } }
/** When the server last took a change from this tab (ms), or null before the first save. */
export function useLastSaved() {
  return useSyncExternalStore((l) => { savedListeners.add(l); return () => { savedListeners.delete(l); }; }, () => lastSaved);
}
/** Whether saves have been failing long enough to say so. */
export function useOutage() {
  return useSyncExternalStore((l) => { outageListeners.add(l); return () => { outageListeners.delete(l); }; }, () => stuck);
}
/** Send everything waiting again now (the "Retry" of the notice). */
export const retryNow = () => { if (outage) outage.fails = 0; retryPending(); };
export function usePendingCount() {
  return useSyncExternalStore((l) => { queueListeners.add(l); return () => { queueListeners.delete(l); }; }, () => [...entries.values()].filter((e) => e.pending != null || e.inflight).length);
}

function entry(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = { value: null, version: 0, loaded: false, status: 'loading', error: null, pending: null, inflight: false, listeners: new Set(), snap: { value: null, version: null, status: 'loading', error: null } };
    entries.set(key, e);
  }
  return e;
}

function emit(e: Entry) {
  queueListeners.forEach((l) => l());
  e.snap = { value: e.value, version: e.loaded ? e.version : null, status: e.status, error: e.error };
  e.listeners.forEach((l) => l());
}

function load(key: string, force = false, background = false): Promise<void> {
  const e = entry(key);
  if (e.loading) return e.loading;
  if (e.pending != null || e.inflight || (e.loaded && !force)) return Promise.resolve();
  const edits = e.edits;
  e.loading = api.get(key).then((doc) => {
    // A read may finish after an edit (even after its PUT). Never replace that edit or regress a version.
    if (e.pending != null || e.inflight || e.edits !== edits || doc.version < e.version) return;
    const changed = !e.loaded || doc.version > e.version;
    if (changed) { e.value = doc.value; e.version = doc.version; }
    e.loaded = true;
    // Keep the conflict notice until the user acts or a newer server version arrives.
    if (changed || e.status !== 'conflict') e.status = 'saved';
    e.error = null;
    emit(e);
  }).catch((err) => {
    if (e.pending != null || e.inflight || e.edits !== edits) return;
    // Background failures are silent; initial loads and explicit retries expose their error.
    if (background) return;
    e.status = 'error';
    e.error = err instanceof Error ? err.message : 'Could not load';
    emit(e);
  }).finally(() => { e.loading = undefined; });
  return e.loading;
}

async function flush(key: string, keepalive = false, restore?: { value: unknown; version: number; field?: HomeField }) {
  const e = entry(key);
  window.clearTimeout(e.timer);
  if (e.inflight || (!restore && e.pending == null)) return;
  const v = restore ? restore.value : e.pending;
  const scope = restore ? undefined : e.pendingScope;
  const previousStatus = e.status;
  e.pending = null;
  e.pendingScope = undefined;
  if (!restore) { e.sentScope = scope; e.sentValue = v; }
  e.inflight = true;
  e.sentAt = Date.now();
  e.status = 'saving';
  emit(e);
  judgeOutage(); // a save that never answers counts too
  try {
    const doc: Doc<unknown> = await api.put(key, v, restore?.version ?? e.version, keepalive);
    saveWorked();
    if (!restore?.field && readDrafts(key).some((d) => same(d.value, v))) clearDrafts(key);
    e.version = doc.version;
    if (restore && e.pending == null) e.value = doc.value;
    if (restore?.field && e.pending != null && !entry(key).pendingScope?.fields[restore.field]) {
      e.value = e.pending = applyHomeField(e.pending, restore.field, { value: (doc.value as Record<string, unknown>)[restore.field] });
    }
    e.status = e.pending != null ? 'unsaved' : 'saved';
    e.error = null;
    return 'saved';
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.body?.current) {
      saveWorked(); // the server answered
      const cur = err.body.current as Doc<unknown>;
      const mine = e.pending ?? v; // the newest local text (edits made while the save was out sit on top of it)
      const mineScope = e.pending == null ? scope : restore ? e.pendingScope : combineScopes(scope, e.pendingScope);
      if (!restore && !mineScope && !same(v, mine) && !same(v, cur.value)) saveDraft(key, v, cur.version);
      if ((!restore || e.pending != null) && !same(mine, cur.value)) saveDraft(key, mine, cur.version, mineScope);
      e.version = cur.version;
      e.value = cur.value;
      e.pending = null;
      e.pendingScope = undefined;
      e.status = 'conflict';
      return 'changed';
    } else if (restore) {
      // The draft is already stored. A replacement must be retried explicitly.
      e.status = e.pending != null ? 'unsaved' : previousStatus;
      return 'failed';
    } else {
      if (e.pending == null) {
        e.pending = v;
        e.pendingScope = scope;
      } else e.pendingScope = combineScopes(scope, e.pendingScope);
      const offline = err instanceof ApiError && err.status === 0;
      e.status = offline ? 'offline' : 'error';
      e.error = offline ? null : err instanceof Error ? err.message : 'Could not save';
      if (unreachable(err)) {
        saveFailed();
        // try again by itself, a little later each time (the browser's own "online" and a click on Retry go straight away)
        if (navigator.onLine) e.timer = window.setTimeout(() => flush(key), Math.min(30_000, 2_000 * 2 ** Math.min(4, (outage?.fails ?? 1) - 1)));
      }
    }
  } finally {
    e.inflight = false;
    e.sentAt = undefined;
    judgeOutage();
    e.sentScope = undefined;
    e.sentValue = undefined;
    keepQueued(key, e);
    emit(e);
    if (e.refreshQueued && e.pending == null && e.listeners.size) refreshKey(key, REFRESH_INTERVAL);
    if (e.pending != null && e.status !== 'error' && e.status !== 'offline') e.timer = window.setTimeout(() => flush(key), DEBOUNCE);
  }
}

/** Change a document from anywhere (the habit grid writes days it never opened). */
export async function saveKey(key: string) {
  await flush(key);
  if (entry(key).status !== 'saved') throw new Error('Document was not saved');
}

export async function updateKey<T>(key: string, fallback: () => T, fn: (v: T) => T, field?: HomeField) {
  const e = entry(key);
  if (!e.loaded) await load(key);
  const current = ((e.pending ?? e.value) as T | null) ?? fallback();
  const next = fn(current);
  if (field && same((current as Record<string, unknown>)[field], (next as Record<string, unknown>)[field])) return;
  const scope: DraftScope | undefined = field ? { fields: { [field]: { value: (next as Record<string, unknown>)[field] } }, other: false } : undefined;
  e.pendingScope = e.pending == null ? scope : combineScopes(e.pendingScope, scope);
  e.edits = (e.edits ?? 0) + 1;
  e.value = next;
  e.pending = next;
  keepQueued(key, e);
  if (e.status !== 'error' && e.status !== 'offline') e.status = 'unsaved';
  emit(e);
  window.clearTimeout(e.timer);
  e.timer = window.setTimeout(() => flush(key), DEBOUNCE);
}

/**
 * Fetch a document again if nothing local is waiting to be saved (a shared document others edit too); listeners
 * hear of it only when its version moved.
 */
export function refreshKey(key: string, interval = REFRESH_INTERVAL) {
  const e = entry(key);
  if (document.visibilityState !== 'visible' || !navigator.onLine) return;
  if (e.pending != null || e.inflight) { e.refreshQueued = true; return; }
  if (e.loading || (e.lastRefresh != null && Date.now() - e.lastRefresh < interval)) return;
  e.refreshQueued = false;
  e.lastRefresh = Date.now();
  void load(key, true, true);
}

function refreshOpen() {
  if (document.visibilityState !== 'visible' || !navigator.onLine) return;
  entries.forEach((e, key) => { if (e.listeners.size) refreshKey(key, REFRESH_INTERVAL); });
}

/** Replace only the server revision shown when the person opened the confirmation. */
export async function restoreDraft(key: string, value: unknown, reviewedVersion: number, field?: HomeField) {
  const e = entry(key);
  if (e.version !== reviewedVersion) return 'changed';
  if (!e.loaded || e.pending != null || e.inflight) return 'failed';
  e.edits = (e.edits ?? 0) + 1;
  const replacement = field ? applyHomeField(e.value, field, value as { value?: unknown }) : value;
  return (await flush(key, false, { value: replacement, version: reviewedVersion, field })) ?? 'failed';
}

/** Forget a document (a team project one has left): the next use loads it anew. */
export function dropKey(key: string) { const e = entries.get(key); if (e && e.pending == null) entries.delete(key); }

/** Save everything pending now (the page is being hidden or closed). */
function flushAll() { entries.forEach((e, k) => { if (e.pending != null) flush(k, true); }); }
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); else refreshOpen(); });
  window.addEventListener('pagehide', flushAll);
  // back online: send what could not be sent
  const resume = () => { retryPending(); refreshOpen(); };
  window.addEventListener('online', resume);
  window.addEventListener('focus', resume);
  window.setInterval(refreshOpen, REFRESH_INTERVAL);
}

/** Whether any document is still waiting to be saved. */
export const hasPending = () => [...entries.values()].some((e) => e.pending != null || e.inflight);

/** One document, loaded from the server and saved back a moment after each change. */
export function useDoc<T>(key: string, fallback: () => T) {
  const subscribe = useCallback((l: () => void) => { const en = entry(key); en.listeners.add(l); return () => { en.listeners.delete(l); }; }, [key]);
  const snap = useSyncExternalStore(subscribe, () => entry(key).snap);
  useEffect(() => { load(key); }, [key]);
  const update = useCallback((fn: (v: T) => T, field?: HomeField) => updateKey(key, fallback, fn, field), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = snap.version != null ? ((snap.value as T | null) ?? fallback()) : null;
  return {
    value,
    version: snap.version,
    update,
    status: snap.status,
    error: snap.error,
    retry: () => (entry(key).pending != null ? flush(key) : load(key, true)),
  };
}

/** Every document of one kind between two keys. They join the shared store, so edits elsewhere show here at once. */
export function useRange<T>(from: string, to: string) {
  const [keys, setKeys] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    api.range<T>(from, to)
      .then((list) => {
        if (!live) return;
        for (const d of list) {
          const e = entry(d.key);
          if (e.pending == null && !e.inflight && (!e.loaded || d.version >= e.version)) {
            e.value = d.value; e.version = d.version; e.loaded = true; e.status = 'saved'; emit(e);
          }
        }
        setKeys(list.map((d) => d.key));
      })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [from, to, n]);
  // re-render when any document of this kind and range changes (also ones created after the range loaded)
  useEffect(() => {
    const kind = from.split(':')[0] + ':';
    const ls: (() => void)[] = [];
    const on = () => tick((x) => x + 1);
    const watch = () => {
      entries.forEach((e, k) => { if (k.startsWith(kind) && k >= from && k <= to && !e.listeners.has(on)) { e.listeners.add(on); ls.push(() => e.listeners.delete(on)); } });
    };
    watch();
    const t = window.setInterval(watch, 1000);
    return () => { window.clearInterval(t); ls.forEach((f) => f()); };
  }, [from, to, keys]);
  let docs: Map<string, T> | null = null;
  if (keys) {
    docs = new Map();
    entries.forEach((e, k) => { if (k >= from && k <= to && k.split(':')[0] === from.split(':')[0] && e.loaded && e.value != null) docs!.set(k, e.value as T); });
  }
  return { docs, error, retry: () => setN((x) => x + 1) };
}
