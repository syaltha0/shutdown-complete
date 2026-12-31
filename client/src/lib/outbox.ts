// Account-scoped durable writes. localStorage is also a synchronous journal for pagehide.
// `fields`/`other`: which top-level fields the edit touched (Home layout/note) and whether anything else changed,
// so a conflict after a reload can still offer to restore only those fields
// `base`: what the server had at `version`, so an edit another device overtook can be merged even after a reload
interface PendingDoc { key: string; value: unknown; version: number; base?: unknown; fields?: string[]; other?: boolean }
export interface PendingWrite extends PendingDoc { id: string; owner: string }
let database: Promise<IDBDatabase> | undefined;
const pageId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
let sequence = 0;
function db() {
  return database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('sc-outbox', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('writes');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Serialize a storage mutation on origins that do not have Web Locks. */
export async function withJournalLock(key: string, change: () => void) {
  const d = await db().catch(() => undefined);
  if (!d) { change(); return; }
  await new Promise<void>((resolve, reject) => {
    const req = d.transaction('writes', 'readwrite').objectStore('writes').get(key);
    const apply = () => {
      try { change(); resolve(); } catch (err) { reject(err); }
    };
    req.onsuccess = apply;
    req.onerror = apply;
  });
}

let chain = Promise.resolve();
export function keepPending(owner: string, doc: PendingDoc): PendingWrite {
  const id = `sc-outbox:${owner}:write:${pageId}:${++sequence}`;
  record(id, doc);
  return { ...doc, id, owner };
}

export function forgetPending(write: PendingWrite) {
  if (write.id) record(write.id, null);
}

function record(id: string, doc: PendingDoc | null) {
  const raw = JSON.stringify(doc);
  let journaled = false;
  try { localStorage.setItem(id, raw); journaled = true; } catch { /* IndexedDB below */ }
  chain = chain.then(async () => {
    const d = await db();
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction('writes', 'readwrite');
      const writes = tx.objectStore('writes');
      // A replay in another page can acknowledge this ID before its IndexedDB mirror is queued.
      if (!doc) writes.delete(id);
      else if (!journaled || localStorage.getItem(id) === raw) writes.put(doc, id);
      tx.oncomplete = () => { if (!doc) { try { if (localStorage.getItem(id) === 'null') localStorage.removeItem(id); } catch { /* unavailable */ } } resolve(); }; tx.onerror = () => reject(tx.error);
    });
  }).catch(() => { /* localStorage fallback */ });
}
export async function openOutbox(user: string): Promise<PendingWrite[]> {
  const prefix = `sc-outbox:${user}:`;
  const result = new Map<string, PendingWrite>();
  try {
    const d = await db();
    await new Promise<void>((resolve, reject) => {
      const req = d.transaction('writes').objectStore('writes').openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) { resolve(); return; }
        if (typeof c.key === 'string' && c.key.startsWith(prefix)) result.set(c.key, { ...c.value, id: c.key, owner: user });
        c.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch { /* unavailable in some private contexts */ }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(k);
      if (raw === null) continue;
      // A damaged journal entry must not mask its IndexedDB copy or later writes.
      try {
        const doc = JSON.parse(raw);
        if (doc === null) result.delete(k);
        else if (typeof doc.key === 'string' && Number.isInteger(doc.version) && 'value' in doc) {
          result.set(k, { ...doc, id: k, owner: user });
        }
      } catch { /* keep the mirror */ }
    }
  } catch { /* storage disabled */ }
  return [...result.values()];
}
