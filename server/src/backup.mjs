// Backups of the whole server: the database copied whole (SQLite's VACUUM INTO gives a consistent copy while the
// planner runs) and gzipped into DATA_DIR/backups, once a day after BACKUP_HOUR (default 3, the server's time) and
// whenever the owner asks; the newest BACKUP_KEEP (default 7) are kept. A restore puts the chosen copy in place at the
// next start (the copy is checked first, and what is there now is kept as a backup of its own); the server then stops,
// so Docker's restart policy (or whoever runs it) starts it again.
import { constants as fsConstants, closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, realpathSync, renameSync, rmSync, statSync, lstatSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { assertSchemaVersion, migrateFile } from './migrate-sql.mjs';
import { prepareRestore } from './backup-check-worker.mjs';
import { activeAdminFilter, addSecurityLog, openDb } from './db.mjs';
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
const STARTUP_COPY = /^before-restore-\d+\.db$/;
const RESTORE_LOCK = '.restore-lock';
const RESTORE_STAGE = '.restore-staging.db';
const backupKeepExtra = () => {
  const n = Number(process.env.BACKUP_KEEP_EXTRA);
  return Number.isSafeInteger(n) && n > 0 ? n : 3;
};

function pruneStartupCopies(dataDir, keep, log) {
  if (!existsSync(dataDir)) return;
  const copies = readdirSync(dataDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && STARTUP_COPY.test(entry.name))
    .map(({ name }) => name)
    .sort((a, b) => Number(a.slice(15, -3)) - Number(b.slice(15, -3)));
  for (const name of copies.slice(0, Math.max(0, copies.length - keep))) {
    try { rmSync(join(dataDir, name), { force: true }); }
    catch (error) { log(`Could not prune backup ${name}: ${error.message}`); }
  }
}
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

// Both databases have been migrated before account rows are copied. Keep the merge and
// session invalidation in one transaction on the staged file, before it can serve requests.
function reconcileRestore(pending, previous) {
  const restored = new DatabaseSync(pending);
  try {
    restored.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON');
    if (previous) restored.prepare('ATTACH DATABASE ? AS previous').run(previous);
    restored.exec('BEGIN IMMEDIATE');
    try {
      if (previous) {
        const sharedUsers = 'SELECT id FROM previous.users';
        const previousColumns = new Set(restored.prepare('PRAGMA previous.table_info(users)').all().map(({ name }) => name));
        const columns = restored.prepare('PRAGMA main.table_info(users)').all()
          .filter(({ name }) => name !== 'id' && previousColumns.has(name))
          .map(({ name }) => '"' + name.replaceAll('"', '""') + '"').join(', ');
        // Reserve temporary addresses so shared accounts can exchange addresses without violating uniqueness.
        restored.prepare(`UPDATE main.users SET email = ? || id WHERE id IN (${sharedUsers})`)
          .run(`restore-${randomBytes(16).toString('hex')}:`);
        // Update in place so cascades cannot delete the backup's planner documents.
        restored.exec(`UPDATE main.users AS u SET (${columns}) =
          (SELECT ${columns} FROM previous.users WHERE id = u.id)
          WHERE u.id IN (${sharedUsers})`);
        const accounts = restored.prepare(`SELECT id, name, email FROM main.users
          WHERE id NOT IN (${sharedUsers}) ORDER BY id`).all();
        restored.exec(`UPDATE main.users SET suspended = 1, is_admin = 0, password = '', must_change = 2,
          totp_secret = NULL, totp_enabled = 0, totp_last_step = 0, recovery = '[]'
          WHERE id NOT IN (${sharedUsers})`);
        const credentialTables = {
          passkeys: 'id, user_id, public_key, alg, sign_count, transports, name, created_at, last_used',
          api_tokens: 'id, user_id, name, scope, hash, created_at, last_used',
          calendar_feeds: 'user_id, token_hash, timezone, tasks, busy, bills, assessments',
          app_passwords: 'id, user_id, name, hash, created_at, last_used',
        };
        for (const [table, columns] of Object.entries(credentialTables)) {
          restored.exec(`DELETE FROM main.${table};
            INSERT INTO main.${table} (${columns})
            SELECT ${columns} FROM previous.${table} WHERE user_id IN (SELECT id FROM main.users)`);
        }
        if (restored.prepare(`SELECT 1 FROM previous.users WHERE ${activeAdminFilter} LIMIT 1`).get() &&
            !restored.prepare(`SELECT 1 FROM main.users WHERE ${activeAdminFilter} LIMIT 1`).get()) {
          throw new Error('The backup does not contain a current active administrator.');
        }
        restored.exec(`DELETE FROM main.security_log;
          INSERT INTO main.security_log (id, at, kind, actor_id, target_id, ip, ua, detail)
            SELECT id, at, kind, actor_id, target_id, ip, ua, detail FROM previous.security_log;
          DELETE FROM main.sqlite_sequence WHERE name = 'security_log';
          INSERT INTO main.sqlite_sequence (name, seq)
            SELECT name, seq FROM previous.sqlite_sequence WHERE name = 'security_log';`);
        addSecurityLog(restored, { kind: 'admin.restore' });
        if (accounts.length) addSecurityLog(restored, {
          kind: 'admin.restore-accounts', detail: { accountIds: accounts.map(({ id }) => id), accounts },
        });
      }
      restored.exec('DELETE FROM user_sessions; DELETE FROM tokens');
      if (restored.prepare('PRAGMA main.foreign_key_check').get()) throw new Error('The restored database has invalid references.');
      restored.exec('COMMIT');
    } catch (error) {
      restored.exec('ROLLBACK');
      throw error;
    }
  } finally { restored.close(); }
}

/** Before the database is opened: a restore asked for at the last run is put in place. */
export function applyPendingRestore(dataDir, log = console.log, keepExtra = backupKeepExtra()) {
  const pending = join(dataDir, 'restore-pending.db');
  // Startup owns DATA_DIR. A stopped process may have left unpublished staging files behind.
  remove(join(dataDir, RESTORE_STAGE));
  remove(join(dataDir, RESTORE_LOCK));
  if (!existsSync(pending)) {
    pruneStartupCopies(dataDir, keepExtra, log);
    return false;
  }
  const file = join(dataDir, 'planner.db');
  try {
    prepareRestore(pending);
    let previous;
    if (existsSync(file)) {
      previous = join(dataDir, `before-restore-${Date.now()}.db`);
      const current = new DatabaseSync(file);
      try {
        current.prepare('VACUUM INTO ?').run(previous);
        if (current.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) {
          throw new Error('Close the running database before activating a restore.');
        }
      } finally { current.close(); }
      migrateFile(previous);
      writeManifest(previous);
    }
    reconcileRestore(pending, previous);
    for (const suffix of ['-wal', '-shm']) rmSync(file + suffix, { force: true });
    renameSync(pending, file);
  } catch (error) {
    log(`Could not activate the staged restore: ${error.message}`);
    let timestamp = Date.now();
    let failed = `restore-failed-${timestamp}.db`;
    while (existsSync(join(dataDir, failed))) failed = `restore-failed-${++timestamp}.db`;
    try { renameSync(pending, join(dataDir, failed)); }
    catch (quarantineError) {
      log(`Could not quarantine the staged restore: ${quarantineError.message}`);
      failed = null;
    }
    if (existsSync(file)) {
      try {
        const db = openDb(file);
        try { db.securityLog.add({ kind: 'admin.restore-failed', detail: { file: failed } }); }
        finally { db.close(); }
      } catch (auditError) { log(`Could not record the failed restore: ${auditError.message}`); }
    }
    return false;
  }
  pruneStartupCopies(dataDir, keepExtra, log);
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
    reconcileRestore(pending);
    renameSync(pending, join(target, 'planner.db'));
  } catch (e) { remove(pending); throw e; }
}

export function backups({ db, dataDir, keep = Number(process.env.BACKUP_KEEP) || 7, keepExtra = backupKeepExtra(), hour = Number(process.env.BACKUP_HOUR ?? 3), log = console.log }) {
  let attempt = null;
  try { attempt = JSON.parse(db.meta.get('backup_attempt', 'null')); } catch {}
  const record = ok => { attempt = { at: new Date().toISOString(), ok }; db.meta.set('backup_attempt', JSON.stringify(attempt)); };
  const dir = join(dataDir, 'backups');
  const restoreLock = join(dataDir, RESTORE_LOCK);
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
  }).sort((a, b) => b.at.localeCompare(a.at) || b.name.localeCompare(a.name));

  function pruneBackups(kinds, limit, ...protectedNames) {
    try {
      const selected = readFileSync(restoreLock, 'utf8');
      if (!selected) return; // the restore has reserved the lock and is still writing the name
      protectedNames.push(selected);
    } catch (error) {
      if (error.code !== 'ENOENT') { log(`Could not read restore lock: ${error.message}`); return; }
    }
    const candidates = list().filter(({ kind }) => kinds.includes(kind));
    const reserved = candidates.filter(({ name }) => protectedNames.includes(name)).length;
    const excess = candidates.filter(({ name }) => !protectedNames.includes(name)).slice(Math.max(0, limit - reserved));
    for (const { name } of excess.reverse()) {
      try { rmSync(join(dir, name), { force: true }); }
      catch (error) { log(`Could not prune backup ${name}: ${error.message}`); }
    }
  }
  /** Save a complete backup before rotating the oldest files of its kind. */
  async function make(kind = 'manual', rotate = true) {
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
      if (rotate) {
        if (kind === 'before-restore') pruneBackups([kind], keepExtra, name);
        else pruneBackups(['auto', 'manual'], keep, name);
      }
      log(`Backup made: ${name}`);
      record(true);
      return name;
    } catch (e) { record(false); throw e; } finally { remove(tmp); remove(tmpGz); }
  }

  /** The chosen copy checked and set to be put in place at the next start; what is there now is backed up first. */
  async function restore(name, commit = (publish) => publish()) {
    if (!resolveFile(name)) return { error: 'not-found' };
    const pending = join(dataDir, 'restore-pending.db');
    if (existsSync(pending)) return { error: 'restore-pending' };
    let reservation;
    try { reservation = openSync(restoreLock, 'wx', 0o600); }
    catch (error) {
      if (error.code === 'EEXIST') return { error: 'restore-pending' };
      throw error;
    }
    const staged = join(dataDir, RESTORE_STAGE);
    let handle;
    try {
      try { writeFileSync(reservation, name); } finally { closeSync(reservation); }
      if (existsSync(pending)) return { error: 'restore-pending' };
      handle = await openRegular(name);
      if (!handle) return { error: 'not-found' };
      try { await gunzipStream(handle.createReadStream(), staged); }
      catch (e) { return { error: tooLarge(e) ? 'too-large' : 'damaged' }; }
      try { await prepareRestoreInWorker(staged); } catch (error) { return { error: error.message.startsWith('Unsupported database schema version') ? error.message : 'damaged' }; }
      const rollback = await make('before-restore', false);
      const result = commit(() => {
        renameSync(staged, pending);
        return { ok: true };
      });
      pruneBackups(['before-restore'], keepExtra, rollback);
      if (!result) return { error: 'forbidden' };
      pruneBackups(['upload'], keepExtra);
      pruneBackups(['auto', 'manual'], keep);
      return result;
    } finally {
      await handle?.close().catch(() => {});
      remove(staged);
      remove(restoreLock);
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
      pruneBackups(['upload'], keepExtra, name);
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
