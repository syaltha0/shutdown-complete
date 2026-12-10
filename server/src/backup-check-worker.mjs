// Runs backup integrity, schema and migration checks inside a worker thread so large backups do not stall the server event loop.
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { assertSchemaVersion, migrateFile } from './migrate-sql.mjs';

/** Whether a file is a planner database (it opens and has accounts). */
export function isPlannerDb(file) {
  let d = null;
  try {
    d = new DatabaseSync(file, { readOnly: true });
    if (d.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') return false;
    const schemaVersion = assertSchemaVersion(d);
    const rawManifest = d.prepare("SELECT value FROM meta WHERE key='backup_manifest'").get()?.value;
    if (rawManifest) {
      const manifest = JSON.parse(rawManifest);
      if (manifest.schemaVersion !== schemaVersion || typeof manifest.appVersion !== 'string' || !Number.isFinite(Date.parse(manifest.createdAt))) return false;
    }
    d.prepare('SELECT id, email, password FROM users LIMIT 0').all();
    d.prepare('SELECT user_id, key, value, version FROM user_docs LIMIT 0').all();
    d.prepare('SELECT key, value FROM meta LIMIT 0').all();
    const hasLinks = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dav_links'").get();
    if (hasLinks && d.prepare('SELECT 1 FROM dav_links LIMIT 1').get()) {
      if (!/^[a-f0-9]{64}$/i.test(d.prepare("SELECT value FROM meta WHERE key='dav_key'").get()?.value || '')) return false;
    }
    return d.prepare('PRAGMA foreign_key_check').all().length === 0;
  } catch (error) { if (error.message.startsWith('Unsupported database schema version')) throw error; return false; } finally { try { d?.close(); } catch { /* not open */ } }
}

export function prepareRestore(file) {
  if (!isPlannerDb(file)) throw new Error('Backup is damaged or has an unsupported schema.');
  const before = new DatabaseSync(file, { readOnly: true });
  let version;
  try { version = assertSchemaVersion(before); } finally { before.close(); }
  migrateFile(file);
  // Preserve a manifest on same-version restores; update it only after an upgrade.
  const after = new DatabaseSync(file);
  try {
    const schemaVersion = assertSchemaVersion(after);
    if (version !== schemaVersion) {
      const raw = after.prepare("SELECT value FROM meta WHERE key='backup_manifest'").get()?.value;
      if (raw) {
        const manifest = { ...JSON.parse(raw), sourceSchemaVersion: version, schemaVersion };
        after.prepare("UPDATE meta SET value=? WHERE key='backup_manifest'").run(JSON.stringify(manifest));
      }
    }
  } finally { after.close(); }
}

if (!isMainThread && parentPort) {
  try {
    prepareRestore(workerData.file);
    if (workerData.manifestAppVersion) {
      const copy = new DatabaseSync(workerData.file);
      try {
        const manifest = { appVersion: workerData.manifestAppVersion, schemaVersion: assertSchemaVersion(copy), createdAt: new Date().toISOString() };
        copy.prepare("INSERT INTO meta (key, value) VALUES ('backup_manifest', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(manifest));
      } finally { copy.close(); }
    }
    parentPort.postMessage({ ok: true });
  } catch (error) {
    parentPort.postMessage({ ok: false, error: error?.message || 'Backup is damaged or has an unsupported schema.' });
  }
}
