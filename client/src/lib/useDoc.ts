import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { api, ApiError, isActiveAccount, type Doc } from './api';
import { forgetPending, keepPending, openOutbox, type PendingWrite } from './outbox';
import { mergeDocs } from './merge';
import { applyHomeField, retireDraft, same, saveDrafts, setDraftOwner, type HomeField } from './drafts';

export type SaveStatus = 'loading' | 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict' | 'offline';

const DEBOUNCE = 600;
const REFRESH_INTERVAL = 15_000;
const IDLE_LIMIT = 256;
const emptySnapshot = { value: null, version: null, status: 'loading', error: null } as const;

/**
 * One shared store of documents. Every screen, the focus timer and the habit grid read and write the same entry
 * for a key, so the day open on Today and the timer ticking in the corner never overwrite each other.
 * A save carries the version it was based on; if another device wrote in between, the server refuses (409) and the
 * edits of both sides are merged when they touch different things (lib/merge.ts) and saved again. Otherwise the
 * latest version replaces the local one, with status "conflict" so the screen can say so. What was refused is not
 * thrown away: it is kept as a draft (lib/drafts.ts) that the person can look at and put back.
 */
interface Entry {
  key: string;
  value: unknown;
  version: number;
  loaded: boolean;
  status: SaveStatus;
  error: string | null;
  pending: PendingWrite | null;
  base?: { value: unknown; version: number }; // the last version the server is known to have had
  recovered?: PendingWrite[]; // independent journal entries for this document
  // which top-level fields the unsaved edits touched (Home layout/note), and whether anything else changed too
  scopeFields?: Set<HomeField>;
  scopeOther?: boolean;
  inflight: boolean;
  sentAt?: number; // when the save in flight left
  timer?: number;
  rateLimited?: { until: number; attempts: number };
  tooLarge?: boolean;
  loading?: Promise<void>;
  updating?: number;
  edits?: number; // invalidates reads started before a local edit
  lastRefresh?: number;
  refreshQueued?: boolean;
  listeners: Set<() => void>;
  snap: { value: unknown; version: number | null; status: SaveStatus; error: string | null };
}

const entries = new Map<string, Entry>();
// The sorted index seeds a range with a binary search and a walk over its matching entries.
const orderedEntries: Entry[] = [];
// Set order is recency order. Reads, writes, and live subscriptions pin entries until they settle.
const idleEntries = new Set<Entry>();
const observedEntries = new Set<Entry>();
const pendingEntries = new Set<Entry>();

interface RangeObserver {
  from: string;
  to: string;
  accept: (e: Entry) => void;
  visits?: () => number;
}
const rangeObservers = new Map<string, Set<RangeObserver>>();
const kindOf = (key: string) => key.split(':', 1)[0];

function lowerBound(key: string) {
  let low = 0;
  let high = orderedEntries.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (orderedEntries[mid].key < key) low = mid + 1;
    else high = mid;
  }
  return low;
}

function* cachedRange({ from, to }: RangeObserver) {
  const kind = kindOf(from);
  for (let i = lowerBound(from); i < orderedEntries.length && orderedEntries[i].key <= to; i++) {
    const e = orderedEntries[i];
    if (kindOf(e.key) === kind) yield e;
  }
}

function* matchingRanges(key: string) {
  for (const range of rangeObservers.get(kindOf(key)) ?? []) {
    if (range.from <= key && key <= range.to) yield range;
  }
}

function removeEntry(e: Entry) {
  idleEntries.delete(e);
  entries.delete(e.key);
  orderedEntries.splice(lowerBound(e.key), 1);
}

function hasWrite(e: Entry) {
  return e.pending != null || e.inflight || !!e.recovered?.length;
}

function settleCache(e: Entry) {
  const observed = e.listeners.size > 0 || !matchingRanges(e.key).next().done;
  if (observed) observedEntries.add(e);
  else observedEntries.delete(e);
  idleEntries.delete(e);
  if (!observed && !hasWrite(e) && !e.loading && !e.updating) {
    idleEntries.add(e);
    if (idleEntries.size > IDLE_LIMIT) removeEntry(idleEntries.values().next().value!);
  }
}

const queueListeners = new Set<() => void>();
let pendingRevision = 0;
export const pendingDocRevision = () => pendingRevision;
export const subscribePendingDocs = (listener: () => void) => {
  queueListeners.add(listener);
  return () => { queueListeners.delete(listener); };
};

/** One summary per affected document in the signed-in page's store, including recovered writes. */
export function pendingDocs() {
  return [...pendingEntries].map((e) => {
    const team = e.key.startsWith('team:') ? e.value as { name?: string } | null : null;
    return { key: e.key, status: e.status, error: e.error, name: team?.name };
  });
}

let docOwner: string | undefined;
let restored: Promise<void> | undefined;

export function restorePending(user: string) {
  return restored ??= restoreOutbox(user);
}

async function restoreOutbox(user: string) {
  docOwner = user;
  setDraftOwner(user);
  const affected = new Set<Entry>();
  const writes = await openOutbox(user);
  if (!isActiveAccount(user)) return;
  for (const write of writes) {
    const e = entry(write.key);
    idleEntries.delete(e);
    (e.recovered ??= []).push(write);
    affected.add(e);
  }
  for (const e of affected) { nextRecovered(e); emit(e); }
  if (navigator.onLine) retryPending();
}

function nextRecovered(e: Entry) {
  if (e.pending || e.inflight) return false;
  const write = e.recovered?.shift();
  if (!write) return false;
  e.edits = (e.edits ?? 0) + 1;
  e.pending = write;
  e.value = write.value;
  e.version = write.version;
  if ('base' in write) e.base = { value: write.base, version: write.version };
  e.scopeFields = write.fields?.length ? new Set(write.fields as HomeField[]) : undefined;
  e.scopeOther = write.fields?.length ? !!write.other : undefined;
  e.loaded = true;
  e.status = navigator.onLine ? 'unsaved' : 'offline';
  return true;
}
function retryPending(manual = false) {
  pendingEntries.forEach((e) => { if (e.pending != null) void flush(e.key, false, undefined, manual); });
}

/**
 * A server that cannot be reached while the browser itself is online (5xx, a dropped connection, no answer). A short
 * wait is normal and stays silent; once saves have failed for OUTAGE_AFTER (or three times in a row for OUTAGE_REPEAT),
 * `useOutage` turns true, and false again with the next save the server accepts.
 */
const OUTAGE_AFTER = 20_000;
const OUTAGE_REPEAT = 10_000;
const outageListeners = new Set<() => void>();
let outage: { since: number; fails: number } | null = null;
let stuck = false;
let outageTimer: number | undefined;
const unreachable = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500);
function judgeOutage() {
  window.clearTimeout(outageTimer);
  const now = Date.now();
  const hungSince = [...pendingEntries].reduce((t, e) => Math.min(t, e.sentAt ?? Infinity), Infinity);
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
export const retryNow = () => { if (outage) outage.fails = 0; retryPending(true); };
export function usePendingCount() {
  return useSyncExternalStore(subscribePendingDocs, () => pendingEntries.size);
}

function entry(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = { key, value: null, version: 0, loaded: false, status: 'loading', error: null, pending: null, inflight: false, listeners: new Set(), snap: emptySnapshot };
    entries.set(key, e);
    orderedEntries.splice(lowerBound(key), 0, e);
  }
  return e;
}

function emit(e: Entry) {
  e.snap = { value: e.value, version: e.loaded ? e.version : null, status: e.status, error: e.error };
  const wasPending = pendingEntries.has(e);
  if (hasWrite(e)) pendingEntries.add(e);
  else pendingEntries.delete(e);
  if (wasPending || pendingEntries.has(e)) {
    pendingRevision++;
    queueListeners.forEach((l) => l());
  }
  e.listeners.forEach((l) => l());
  for (const range of matchingRanges(e.key)) range.accept(e);
  settleCache(e);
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
    if (changed) { e.value = doc.value; e.version = doc.version; e.base = { value: doc.value, version: doc.version }; }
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
  }).finally(() => { e.loading = undefined; settleCache(e); });
  idleEntries.delete(e);
  return e.loading;
}

const JOURNALED_BASE = 100_000;
const baseSizes = new WeakMap<object, number>();
/** The base goes into the journal with the edit, unless it is so long that a few edits would fill the browser's storage. */
function journalBase(e: Entry): { base?: unknown } {
  const base = e.base;
  if (!base || base.version !== e.version) return {};
  if (typeof base.value === 'object' && base.value !== null) {
    let size = baseSizes.get(base.value);
    if (size === undefined) baseSizes.set(base.value, size = JSON.stringify(base.value).length);
    if (size > JOURNALED_BASE) return {};
  }
  return { base: base.value };
}

function retryDelay(err: ApiError, attempts: number) {
  const header = err.retryAfter?.trim();
  const delay = header && /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header ?? '') - Date.now();
  return Number.isFinite(delay) && delay > 0 ? delay : Math.min(30_000, 2_000 * 2 ** Math.min(4, attempts - 1));
}

async function flush(key: string, keepalive = false, restore?: { value: unknown; version: number }, manual = false) {
  const e = entries.get(key);
  if (!e || !docOwner || !isActiveAccount(docOwner)) return;
  const sent = e.pending;
  const write = restore ?? sent;
  if (e.inflight || !write || (sent && sent.owner !== docOwner)) return;
  window.clearTimeout(e.timer);
  if (e.tooLarge && !manual && !restore) return;
  // Keep offline writes in the journal. A keepalive request started at pagehide
  // can outlive the tab and reach the server after the browser reconnects.
  if (!navigator.onLine) {
    if (restore) return 'failed';
    e.status = 'offline';
    e.error = null;
    emit(e);
    return;
  }
  const delay = (e.rateLimited?.until ?? 0) - Date.now();
  if (delay > 0) {
    if (sent) e.timer = window.setTimeout(() => flush(key), Math.min(delay, 2 ** 31 - 1));
    return 'failed';
  }
  e.tooLarge = false;
  const v = write.value;
  const previousStatus = e.status;
  e.pending = null;
  e.inflight = true;
  e.sentAt = Date.now();
  e.status = 'saving';
  emit(e);
  judgeOutage(); // a save that never answers counts too
  try {
    const doc: Doc<unknown> = await api.put(key, v, write.version, keepalive).catch((err: unknown) => {
      // The server may have committed a write whose response never reached this page.
      if (err instanceof ApiError && err.status === 409 && err.body?.current && same(err.body.current.value, v)) return err.body.current;
      throw err;
    });
    e.rateLimited = undefined;
    saveWorked();
    e.loaded = true;
    e.version = doc.version;
    if (entries.get(key) === e) for (const k of doc.related ?? []) refreshRelated(k);
    e.base = { value: v, version: doc.version };
    const next = e.pending as PendingWrite | null; // updates can arrive while the PUT is in flight
    if (next) {
      const { value, fields, other } = next;
      e.pending = keepPending(next.owner, { key, value, version: doc.version, ...journalBase(e), fields, other });
      forgetPending(next);
    }
    if (restore && e.pending == null) e.value = doc.value;
    e.status = e.pending != null ? 'unsaved' : 'saved';
    e.error = null;
    await retireDraft(key, v);
    if (sent) forgetPending(sent);
    if (e.pending == null) { e.scopeFields = undefined; e.scopeOther = undefined; }
    return 'saved';
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.body?.current) {
      e.rateLimited = undefined;
      saveWorked(); // the server answered
      const cur = err.body.current as Doc<unknown>;
      const next = e.pending as PendingWrite | null;
      const base = e.base;
      e.loaded = true;
      e.base = { value: cur.value, version: cur.version };
      const mine = next ?? sent;
      const merged = !restore && mine && base?.version === write.version ? mergeDocs(base.value, mine.value, cur.value) : null;
      if (mine && merged) {
        e.edits = (e.edits ?? 0) + 1;
        e.version = cur.version;
        e.value = merged.value;
        const { fields, other } = mine;
        // the merged edit is written down before the ones it replaces are forgotten
        e.pending = keepPending(mine.owner, { key, value: merged.value, version: cur.version, ...journalBase(e), fields, other });
        if (sent) forgetPending(sent);
        if (next) forgetPending(next);
        e.status = 'unsaved';
        return 'merged';
      }
      e.version = cur.version;
      e.value = cur.value;
      e.pending = null;
      e.status = 'conflict';
      const lost: unknown[] = [];
      for (const edit of [sent, next]) {
        if (edit && !same(edit.value, cur.value)) lost.push(edit.value);
      }
      // edits that only touched the Home layout or note keep just those fields, so restoring them leaves the rest as the server has it
      const fields = e.scopeFields?.size ? [...e.scopeFields] : null, other = !!e.scopeOther;
      e.scopeFields = undefined; e.scopeOther = undefined;
      if (lost.length) await saveDrafts(key, lost, cur.version, fields ? (value) => ({ fields: Object.fromEntries(fields.map((f) => [f, { value: (value as Record<string, unknown>)[f] }])), other }) : undefined);
      if (sent) forgetPending(sent);
      if (next) forgetPending(next);
      return 'changed';
    } else if (restore) {
      // The draft is already stored. A replacement must be retried explicitly.
      e.status = e.pending != null ? 'unsaved' : previousStatus;
      return 'failed';
    } else {
      if (e.pending == null) e.pending = sent; // keep it for the retry
      else if (sent) forgetPending(sent); // a newer edit from this page supersedes it
      const offline = err instanceof ApiError && err.status === 0;
      e.status = offline ? 'offline' : 'error';
      e.error = offline ? null : err instanceof Error ? err.message : 'Could not save';
      if (err instanceof ApiError && err.status === 429) {
        const attempts = (e.rateLimited?.attempts ?? 0) + 1;
        const delay = retryDelay(err, attempts);
        e.rateLimited = { until: Date.now() + delay, attempts };
        e.timer = window.setTimeout(() => flush(key), Math.min(delay, 2 ** 31 - 1));
      } else if (err instanceof ApiError && err.status === 413) {
        e.rateLimited = undefined;
        e.tooLarge = e.pending === sent;
        if (!e.tooLarge) { e.status = 'unsaved'; e.error = null; }
      } else if (unreachable(err)) {
        saveFailed();
        // try again by itself, a little later each time (the browser's own "online" and a click on Retry go straight away)
        if (navigator.onLine) e.timer = window.setTimeout(() => flush(key), Math.min(30_000, 2_000 * 2 ** Math.min(4, (outage?.fails ?? 1) - 1)));
      }
    }
  } finally {
    e.inflight = false;
    e.sentAt = undefined;
    judgeOutage();
    nextRecovered(e);
    emit(e);
    if (e.refreshQueued && e.pending == null && observedEntries.has(e)) refreshKey(key, REFRESH_INTERVAL);
    if (e.pending != null && e.status !== 'error' && e.status !== 'offline') e.timer = window.setTimeout(() => flush(key), DEBOUNCE);
  }
}

export async function saveKey(key: string) {
  const e = entries.get(key);
  // a save merged with another device's is only written once it has been sent again
  for (let i = 0; i < 5 && await flush(key) === 'merged'; i++);
  if (e?.status !== 'saved') throw new Error('Document was not saved');
}

/** Refresh a mounted document before committing a change that depends on its contents. */
export async function refreshSavedDoc<T>(key: string): Promise<T | null> {
  const owner = docOwner;
  const e = entries.get(key);
  if (!owner || !e || !isActiveAccount(owner)) throw new Error('Document is unavailable');
  // A failed read has nothing to flush. Let Retry make another request.
  if (e.pending || e.inflight || e.status === 'conflict') await saveKey(key);
  if (owner !== docOwner || !isActiveAccount(owner)) throw new Error('Account changed');
  await load(key, true);
  if (owner !== docOwner || !isActiveAccount(owner) || entries.get(key) !== e || e.status !== 'saved') {
    throw new Error('Document could not be refreshed');
  }
  return (e.value as T | null) ?? null;
}

/** Change a document from anywhere (the habit grid writes days it never opened). */
/** Change a document; `field` names the one top-level field the change is about (the Home editor's layout or note),
 *  so a change that leaves that field as it was writes nothing. */
export async function updateKey<T>(key: string, fallback: () => T, fn: (v: T) => T, field?: HomeField) {
  const owner = docOwner;
  if (!owner || !isActiveAccount(owner)) return;
  const e = entry(key);
  idleEntries.delete(e);
  e.updating = (e.updating ?? 0) + 1;
  try {
    if (!e.loaded) await load(key);
    if (!isActiveAccount(owner)) return;
    // a document this browser never saw (opened first without a connection) is edited as an empty one: that is what the
    // edit is measured against when the server turns out to have it, so the two are joined
    if (!e.loaded && !e.base && e.value == null) e.base = { value: fallback(), version: e.version };
    e.loaded = true; // what is written shows at once, as it does after a reload
    const current = (e.value as T | null) ?? fallback();
    const next = fn(current);
    if (field && same((current as Record<string, unknown>)[field], (next as Record<string, unknown>)[field])) return;
    if (field) (e.scopeFields ??= new Set()).add(field); else e.scopeOther = true;
    e.edits = (e.edits ?? 0) + 1;
    e.value = next;
    e.tooLarge = false;
    const previous = e.pending;
    e.pending = keepPending(owner, { key, value: next, version: e.version, ...journalBase(e), ...(e.scopeFields?.size ? { fields: [...e.scopeFields], other: !!e.scopeOther } : {}) });
    if (previous) forgetPending(previous);
    if (e.status !== 'error' && e.status !== 'offline') e.status = 'unsaved';
    emit(e);
    window.clearTimeout(e.timer);
    e.timer = window.setTimeout(() => flush(key), DEBOUNCE);
  } finally {
    e.updating--;
    settleCache(e);
  }
}

/**
 * Fetch a document again if nothing local is waiting to be saved (a shared document others edit too); listeners
 * hear of it only when its version moved.
 */
export function refreshKey(key: string, interval = REFRESH_INTERVAL) {
  if (document.visibilityState !== 'visible' || !navigator.onLine) return;
  const e = entry(key);
  if (e.pending != null || e.inflight) { e.refreshQueued = true; return; }
  if (e.loading || (e.lastRefresh != null && Date.now() - e.lastRefresh < interval)) return;
  e.refreshQueued = false;
  e.lastRefresh = Date.now();
  void load(key, true, true);
}

// A linked tick can affect several siblings, even outside the current week.
// Invalidate idle copies without fetching them. An older GET may still be on its way.
function refreshRelated(key: string) {
  const e = entries.get(key);
  if (!e) return;
  if (e.loading) {
    void e.loading.then(() => { if (entries.get(key) === e) refreshRelated(key); });
  } else if (observedEntries.has(e) || hasWrite(e)) {
    refreshKey(key, 0);
  } else {
    dropKey(key);
  }
}

function refreshOpen() {
  if (document.visibilityState !== 'visible' || !navigator.onLine) return;
  observedEntries.forEach((e) => refreshKey(e.key, REFRESH_INTERVAL));
}

/** Replace only the server revision shown when the person opened the confirmation. */
export async function restoreDraft(key: string, value: unknown, reviewedVersion: number, field?: HomeField) {
  const e = entries.get(key);
  if (!e || e.version !== reviewedVersion) return 'changed';
  if (!e.loaded || e.pending != null || e.inflight) return 'failed';
  e.edits = (e.edits ?? 0) + 1;
  // a kept Home layout or note goes back alone: the rest of the document stays as the server has it
  const replacement = field ? applyHomeField(e.value, field, value as { value?: unknown }) : value;
  const result = await flush(key, false, { value: replacement, version: reviewedVersion });
  return result && result !== 'merged' ? result : 'failed';
}

/** Invalidate a server-side change while keeping any live subscriptions attached. */
export function dropKey(key: string) {
  const e = entries.get(key);
  if (!e || hasWrite(e) || e.updating) return;
  if (!observedEntries.has(e) && !e.loading) {
    removeEntry(e);
    return;
  }
  e.edits = (e.edits ?? 0) + 1;
  e.loaded = false;
  e.value = null;
  e.status = 'loading';
  e.error = null;
  emit(e);
  if (observedEntries.has(e)) {
    if (e.loading) void e.loading.then(() => { if (observedEntries.has(e)) void load(key); });
    else void load(key);
  }
}

/** Save everything pending now (the page is being hidden or closed). */
function flushAll() { pendingEntries.forEach((e) => { if (e.pending != null) void flush(e.key, true); }); }
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); else refreshOpen(); });
  window.addEventListener('pagehide', flushAll);
  // back online: send what could not be sent
  const resume = () => { retryPending(); refreshOpen(); };
  window.addEventListener('online', resume);
  window.addEventListener('focus', resume);
  window.setInterval(refreshOpen, REFRESH_INTERVAL);
}

/** One document, loaded from the server and saved back a moment after each change. */
export function useDoc<T>(key: string, fallback: () => T) {
  const subscribe = useCallback((l: () => void) => {
    const e = entry(key);
    e.listeners.add(l);
    settleCache(e);
    return () => { e.listeners.delete(l); settleCache(e); };
  }, [key]);
  const snap = useSyncExternalStore(subscribe, () => entries.get(key)?.snap ?? emptySnapshot);
  useEffect(() => { load(key); }, [key]);
  const update = useCallback((fn: (v: T) => T, field?: HomeField) => updateKey(key, fallback, fn, field), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = snap.version != null ? ((snap.value as T | null) ?? fallback()) : null;
  return {
    value,
    version: snap.version,
    update,
    status: snap.status,
    error: snap.error,
    retry: () => (entries.get(key)?.pending != null ? flush(key, false, undefined, true) : load(key, true)),
  };
}

function createRange<T>(from: string, to: string) {
  const values = new Map<string, T>();
  let snapshot = new Map<string, T>();
  let listener: (() => void) | undefined;
  let queued = false;
  let visits = 0;

  // Batch cache changes from one range response into a single immutable React snapshot.
  const publish = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!listener) return;
      snapshot = new Map(values);
      listener();
    });
  };
  const observer: RangeObserver = {
    from, to,
    accept: (e) => {
      if (import.meta.env.DEV) visits++;
      if (!e.loaded || e.value == null) {
        if (values.delete(e.key) && listener) publish();
      } else if (values.get(e.key) !== e.value) {
        values.set(e.key, e.value as T);
        if (listener) publish();
      }
    },
    visits: import.meta.env.DEV ? () => visits : undefined,
  };

  const subscribe = (onChange: () => void) => {
    const kind = kindOf(from);
    const observers = rangeObservers.get(kind) ?? new Set<RangeObserver>();
    observers.add(observer);
    rangeObservers.set(kind, observers);
    for (const e of cachedRange(observer)) {
      observer.accept(e);
      settleCache(e);
    }
    snapshot = new Map(values);
    listener = onChange;
    return () => {
      listener = undefined;
      observers.delete(observer);
      if (!observers.size) rangeObservers.delete(kind);
      // Releasing the range can evict entries and change the sorted index.
      for (const e of [...cachedRange(observer)]) settleCache(e);
      values.clear();
      snapshot = new Map();
    };
  };
  return { subscribe, snapshot: () => snapshot };
}

/** Every document of one kind between two keys. They join the shared store, so edits elsewhere show here at once. */
export function useRange<T>(from: string, to: string) {
  const range = useMemo(() => createRange<T>(from, to), [from, to]);
  const snapshot = useSyncExternalStore(range.subscribe, range.snapshot);
  const [result, setResult] = useState<{ range: typeof range; ready: boolean; error: string | null }>();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setResult((prior) => prior?.range === range && prior.error ? { ...prior, error: null } : prior);
    api.range<T>(from, to)
      .then((list) => {
        if (!live) return;
        for (const d of list) {
          const e = entry(d.key);
          if (!hasWrite(e) && d.version >= e.version && (!e.loaded || d.version > e.version)) {
            e.value = d.value;
            e.version = d.version;
            e.base = { value: d.value, version: d.version };
            e.loaded = true;
            e.status = 'saved';
            e.error = null;
            emit(e);
          }
        }
        setResult({ range, ready: true, error: null });
      })
      .catch((e) => {
        if (live) setResult((prior) => ({ range, ready: prior?.range === range && prior.ready, error: e.message }));
      });
    return () => { live = false; };
  }, [from, to, range, n]);
  return {
    docs: result?.range === range && result.ready ? snapshot : null,
    error: result?.range === range ? result.error : null,
    retry: () => setN((x) => x + 1),
  };
}

export const docStoreDebug = import.meta.env.DEV ? {
  load,
  idleSize: () => idleEntries.size,
  has: (key: string) => entries.has(key),
  idleLimit: IDLE_LIMIT,
  rangeVisits: (from: string, to: string) => Array.from(rangeObservers.get(kindOf(from)) ?? [])
    .find((range) => range.from === from && range.to === to)?.visits?.(),
} : undefined;
