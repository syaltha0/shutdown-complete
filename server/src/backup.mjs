// Backups of the whole server: the database copied whole (SQLite's VACUUM INTO gives a consistent copy while the
// planner runs) and gzipped into DATA_DIR/backups, once a day after BACKUP_HOUR (default 3, the server's time) and
// whenever the owner asks; the newest BACKUP_KEEP (default 7) are kept. A restore puts the chosen copy in place at the
// next start (the copy is checked first, and what is there now is kept as a backup of its own); the server then stops,
// so Docker's restart policy (or whoever runs it) starts it again.
import { constants as fsConstants, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, lstatSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { assertSchemaVersion } from './migrate-sql.mjs';
import { prepareRestore } from './backup-check-worker.mjs';
const appVersion = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const CHECK_WORKER_URL = new URL('./backup-check-worker.mjs', import.meta.url);
const VALIDATE_TIMEOUT_MS = 10 * 60_000;

const activeWorkers = new Set();
let exitHooked = false;
function terminateActiveWorkers() {
  for (const w of activeWorkers) {
    try { w.terminate().catch(() => {}); } catch { /* already gone */ }
  }
  activeWorkers.clear();
}
function onExitSignal(sig) {
  terminateActiveWorkers();
  if (process.listenerCount(sig) === 0) process.exit(sig === 'SIGINT' ? 130 : 143);
}
function trackWorker(worker) {
  if (!exitHooked) {
    exitHooked = true;
    process.on('exit', terminateActiveWorkers);
  }
  if (activeWorkers.size === 0) {
    process.once('SIGINT', onExitSignal);
    process.once('SIGTERM', onExitSignal);
  }
  activeWorkers.add(worker);
}
function untrackWorker(worker) {
  activeWorkers.delete(worker);
  if (activeWorkers.size === 0) {
    process.off('SIGINT', onExitSignal);
    process.off('SIGTERM', onExitSignal);
  }
}

/** Validates and migrates a staged backup inside a worker thread, terminating it on timeout or server exit. */
export function prepareRestoreInWorker(file, options = VALIDATE_TIMEOUT_MS) {
  const { timeoutMs = VALIDATE_TIMEOUT_MS, manifestAppVersion } = typeof options === 'number' ? { timeoutMs: options } : (options || {});
  return new Promise((resolve, reject) => {
    const worker = new Worker(CHECK_WORKER_URL, { workerData: { file, manifestAppVersion } });
    trackWorker(worker);
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      untrackWorker(worker);
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    };
    const finish = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      worker.unref();
      if (err) reject(err);
      else resolve();
    };
    const onMessage = (msg) => {
      if (msg?.ok) finish(null);
      else finish(new Error(msg?.error || 'Backup is damaged or has an unsupported schema.'));
    };
    const onError = (err) => finish(err instanceof Error ? err : new Error(String(err)));
    const onExit = (code) => {
      if (!settled) finish(new Error(`Backup validation worker exited unexpectedly (${code}).`));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      worker.terminate().catch(() => {}).finally(() => reject(new Error('Backup validation timed out.')));
    }, timeoutMs);
    timer.unref?.();
    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', onExit);
  });
}

// Stored inside the snapshot so downloads remain a single portable .db.gz file.
function writeManifest(file) {
  const copy = new DatabaseSync(file);
  try {
    const manifest = { appVersion, schemaVersion: assertSchemaVersion(copy), createdAt: new Date().toISOString() };
    copy.prepare("INSERT INTO meta (key, value) VALUES ('backup_manifest', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(manifest));
  } finally { copy.close(); }
}

const NAME = /^planner-[\w-]+\.db\.gz$/;
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Before the database is opened: a restore asked for at the last run is put in place. */
export function applyPendingRestore(dataDir, log = console.log) {
  const pending = join(dataDir, 'restore-pending.db');
  if (!existsSync(pending)) return false;
  prepareRestore(pending);
  const file = join(dataDir, 'planner.db');
  if (existsSync(file)) {
    const current = new DatabaseSync(file);
    try { current.exec(`VACUUM INTO '${join(dataDir, `before-restore-${Date.now()}.db`).replace(/'/g, "''")}'`); }
    finally { current.close(); }
  }
  for (const x of ['', '-wal', '-shm']) rmSync(file + x, { force: true });
  renameSync(pending, file);
  log('Restored the planner from a backup.');
  return true;
}

const MB = 1024 * 1024;
/** Byte budgets: what an upload may send (BACKUP_UPLOAD_MAX_MB) and what a gzip may expand to (BACKUP_EXPAND_MAX_MB). */
export const uploadLimit = () => (Number(process.env.BACKUP_UPLOAD_MAX_MB) || 512) * MB;
export const expandLimit = () => (Number(process.env.BACKUP_EXPAND_MAX_MB) || 2048) * MB;
/** Passes bytes through and fails with code 'too-large' once more than `max` have gone by. */
function budget(max) {
  let n = 0;
  return new Transform({ transform(chunk, _enc, done) {
    n += chunk.length;
    if (n > max) { const e = new Error('Backup is larger than the configured limit.'); e.code = 'too-large'; return done(e); }
    done(null, chunk);
  } });
}
const tooLarge = (e) => e?.code === 'too-large';
const DRAIN_MAX_BYTES = 16 * MB;
const DRAIN_TIMEOUT_MS = 1000;
/** Discards remaining bytes from `source` up to a byte/time cap so an HTTP 413 can be sent cleanly without resetting the socket. */
function drain(source, maxBytes = DRAIN_MAX_BYTES, timeoutMs = DRAIN_TIMEOUT_MS) {
  if (source.readableEnded || source.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    let seen = 0;
    let settled = false;
    const finish = (ended) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      source.off('data', onData);
      source.off('end', onDone);
      source.off('close', onDone);
      source.off('error', onDone);
      if (!ended && !source.readableEnded && !source.destroyed) {
        source.pause();
        source.on('error', () => {});
      }
      resolve();
    };
    const onDone = () => finish(true);
    const onData = (chunk) => {
      seen += chunk.length;
      if (seen >= maxBytes) finish(false);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    timer.unref?.();
    source.on('data', onData);
    source.on('end', onDone);
    source.on('close', onDone);
    source.on('error', onDone);
    source.resume();
  });
}
/** Streams `source` into a new private file, within `max` bytes, without destroying `source` on overflow. */
async function stage(source, file, max) {
  if (source.destroyed) throw new Error('Upload stream closed before staging.');
  const out = createWriteStream(file, { flags: 'wx', mode: 0o600 });
  const closed = new Promise((resolve) => out.once('close', resolve));
  let bytes = 0;
  let overflow = false;
  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        source.off('data', onData);
        source.off('end', onEnd);
        source.off('close', onSourceClose);
        source.off('error', onSourceError);
        out.off('drain', onDrain);
        out.off('error', onOutError);
        out.off('finish', onFinish);
        if (err) reject(err);
        else resolve();
      };
      const onDrain = () => source.resume();
      const onData = (chunk) => {
        bytes += chunk.length;
        if (bytes > max) {
          overflow = true;
          source.pause();
          const e = new Error('Backup is larger than the configured limit.');
          e.code = 'too-large';
          return done(e);
        }
        if (!out.write(chunk)) source.pause();
      };
      const onEnd = () => out.end();
      const onSourceClose = () => { if (!source.readableEnded) done(new Error('Upload stream closed before completing.')); };
      const onFinish = () => done();
      const onSourceError = (err) => done(err);
      const onOutError = (err) => done(err);

      source.on('data', onData);
      source.on('end', onEnd);
      source.on('close', onSourceClose);
      source.on('error', onSourceError);
      out.on('drain', onDrain);
      out.on('error', onOutError);
      out.on('finish', onFinish);
      if (source.readableEnded) out.end();
      else source.resume();
    });
  } catch (err) {
    out.on('error', () => {});
    out.destroy();
    await closed;
    if (overflow) await drain(source);
    throw err;
  }
  await closed;
}
const isGzipFile = async (file) => {
  const h = await open(file, 'r');
  try { const b = Buffer.alloc(2); await h.read(b, 0, 2, 0); return b[0] === 0x1f && b[1] === 0x8b; } finally { await h.close(); }
};
// Windows has no O_NOFOLLOW; keep both the lstat and the handle's regular-file check.
// O_NONBLOCK prevents a FIFO swapped in after lstat from blocking open.
const OPEN_BACKUP = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
/** Gunzips `source` into `to` while counting what comes out against `max`. */
const gunzipStream = (source, to, max = expandLimit()) => pipeline(source, createGunzip(), budget(max), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
/** Gunzips `from` into `to` while counting what comes out against `max`. */
const gunzipFile = (from, to, max = expandLimit()) => gunzipStream(createReadStream(from), to, max);
const gzipFile = (from, to) => pipeline(createReadStream(from), createGzip({ level: 6 }), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
const remove = (f) => { try { rmSync(f, { force: true }); } catch { /* held open a moment longer: left for the next tidy-up */ } };

/** Offline recovery into an empty directory only. Never opens or replaces an existing server database. */
export async function restoreInto(source, target) {
  mkdirSync(target, { recursive: true });
  if (readdirSync(target).length) throw new Error('Restore target must be empty; use a new DATA_DIR.');
  const pending = join(target, 'restore-pending.db');
  try {
    if (await isGzipFile(source)) await gunzipFile(source, pending);
    else await pipeline(createReadStream(source), budget(expandLimit()), createWriteStream(pending, { flags: 'wx', mode: 0o600 }));
    prepareRestore(pending);
    renameSync(pending, join(target, 'planner.db'));
  } catch (e) { remove(pending); throw e; }
}

export function backups({ db, dataDir, keep = Number(process.env.BACKUP_KEEP) || 7, hour = Number(process.env.BACKUP_HOUR ?? 3), log = console.log }) {
  let attempt = null;
  try { attempt = JSON.parse(db.meta.get('backup_attempt', 'null')); } catch {}
  const record = ok => { attempt = { at: new Date().toISOString(), ok }; db.meta.set('backup_attempt', JSON.stringify(attempt)); };
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const realDataDir = realpathSync(dataDir);
  function validDir() {
    try {
      if (!lstatSync(dir).isDirectory()) return false;
      const path = relative(realDataDir, realpathSync(dir));
      return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
    } catch { return false; }
  }
  if (!validDir()) throw new Error('Invalid backup directory: expected a regular directory inside DATA_DIR.');

  /** Single validated lookup: basename matches NAME and lstat confirms a regular file. */
  function resolveFile(name) {
    if (typeof name !== 'string' || !NAME.test(name) || !validDir()) return null;
    const full = join(dir, name);
    try { return lstatSync(full).isFile() ? full : null; } catch { return null; }
  }

  /** Opens a validated regular backup file without following symlinks where supported. */
  async function openRegular(name) {
    const full = resolveFile(name);
    if (!full) return null;
    let handle;
    try { handle = await open(full, OPEN_BACKUP); } catch { return null; }
    try {
      if (!(await handle.stat()).isFile()) { await handle.close(); return null; }
      return handle;
    } catch {
      await handle.close().catch(() => {});
      return null;
    }
  }

  const list = () => (validDir() ? readdirSync(dir) : []).flatMap((name) => {
    const full = resolveFile(name);
    if (!full) return [];
    let st;
    try { st = lstatSync(full); } catch { return []; }
    if (!st.isFile()) return [];
    return [{ name, size: st.size, at: st.mtime.toISOString(), kind: name.includes('-auto-') ? 'auto' : name.includes('-before-restore-') ? 'before-restore' : name.includes('-upload-') ? 'upload' : 'manual' }];
  }).sort((a, b) => b.at.localeCompare(a.at));

  /** A copy now: `kind` names it (auto, manual, before-restore). The oldest beyond `keep` go. */
  async function make(kind = 'manual') {
    if (!validDir()) throw new Error('Invalid backup directory: expected a regular directory inside DATA_DIR.');
    const id = `${Date.now()}-${randomBytes(4).toString('hex')}`;
    const tmp = join(dir, `.tmp-${id}.db`), tmpGz = join(dir, `.tmp-${id}.gz`);
    try {
      db.backupTo(tmp);
      writeManifest(tmp);
      // compressed under a hidden name and published only once complete: a failure never leaves a listed partial file
      await gzipFile(tmp, tmpGz);
      const base = `planner-${kind}-${stampOf()}`;
      let name = `${base}.db.gz`;
      if (existsSync(join(dir, name))) name = `${base}-${randomBytes(3).toString('hex')}.db.gz`;
      renameSync(tmpGz, join(dir, name));
      // the ones kept apart from the count: those made before a restore and uploaded ones
      const counted = list().filter((b) => b.kind === 'auto' || b.kind === 'manual');
      for (const old of counted.slice(keep)) rmSync(join(dir, old.name), { force: true });
      log(`Backup made: ${name}`);
      record(true);
      return name;
    } catch (e) { record(false); throw e; } finally { remove(tmp); remove(tmpGz); }
  }

  /** The chosen copy checked and set to be put in place at the next start; what is there now is backed up first. */
  async function restore(name) {
    const handle = await openRegular(name);
    if (!handle) return { error: 'not-found' };
    const staged = join(dataDir, `.restore-${Date.now()}.db`);
    try {
      try { await gunzipStream(handle.createReadStream(), staged); }
      catch (e) { return { error: tooLarge(e) ? 'too-large' : 'damaged' }; }
      try { await prepareRestoreInWorker(staged); } catch (error) { return { error: error.message.startsWith('Unsupported database schema version') ? error.message : 'damaged' }; }
      await make('before-restore');
      renameSync(staged, join(dataDir, 'restore-pending.db'));
      return { ok: true };
    } finally {
      await handle.close().catch(() => {});
      remove(staged);
    }
  }

  /** A copy brought from elsewhere (a .db.gz of this planner, or a plain .db), streamed in: `source` is a Readable. */
  async function upload(source) {
    if (!validDir()) return { error: 'damaged' };
    const id = `${Date.now()}-${randomBytes(4).toString('hex')}`;
    const raw = join(dir, `.up-${id}.raw`), tmp = join(dir, `.up-${id}.db`), out = join(dir, `.up-${id}.gz`);
    try {
      try { await stage(Buffer.isBuffer(source) ? Readable.from([source]) : source, raw, uploadLimit()); }
      catch (e) { return { error: tooLarge(e) ? 'too-large' : 'damaged' }; }
      const rawSize = statSync(raw).size;
      if (!rawSize) return { error: 'damaged' };
      try {
        if (await isGzipFile(raw)) await gunzipFile(raw, tmp);
        else if (rawSize > expandLimit()) return { error: 'too-large' }; // a raw file is its own expanded size
        else renameSync(raw, tmp);
      } catch (e) { return { error: tooLarge(e) ? 'too-large' : 'damaged' }; }
      try { await prepareRestoreInWorker(tmp, { manifestAppVersion: appVersion }); }
      catch (error) { return { error: error.message.startsWith('Unsupported database schema version') ? error.message : 'damaged' }; }
      await gzipFile(tmp, out);
      const name = `planner-upload-${stampOf()}-${randomBytes(3).toString('hex')}.db.gz`;
      renameSync(out, join(dir, name));
      return { name };
    } finally { remove(raw); remove(tmp); remove(out); }
  }

  // once a day, after the hour, if today has no automatic copy yet
  const daily = () => {
    const now = new Date(), today = stampOf(now).slice(0, 10);
    if (now.getHours() < hour || list().some((b) => b.kind === 'auto' && b.name.includes(`-auto-${today}`))) return;
    make('auto').catch((e) => log(`Backup failed: ${e.message}`));
  };
  if (hour >= 0) { setTimeout(daily, 60_000).unref(); setInterval(daily, 30 * 60_000).unref(); }

  async function openStream(name) {
    const handle = await openRegular(name);
    return handle ? handle.createReadStream() : null;
  }

  return { status: () => attempt, list, make, restore, upload, file: resolveFile, open: openStream, keep, hour };
}
