import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get as httpGet } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { client } from '../../tools/lib/server.mjs';
import { demoAccount } from '../../tools/lib/demo.mjs';
import { backups, prepareRestoreInWorker } from '../src/backup.mjs';
import { openDb } from '../src/db.mjs';
import { migrate, SCHEMA_VERSION } from '../src/migrate-sql.mjs';

const freePort = () => new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});

/** Builds a valid planner DB large enough that integrity_check + foreign_key_check takes well over 150 ms. */
function buildLargeDb(file, rowCount = 240_000) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;');
    migrate(db);
    db.prepare(
      "INSERT INTO users (id, email, name, password, is_admin, created_at) VALUES ('u1', 'owner@example.com', 'Owner', 'hash', 1, '2026-01-01T00:00:00.000Z')"
    ).run();
    const payload = JSON.stringify({ notes: 'x'.repeat(512), blocks: [{ s: 540, e: 600, t: 'Deep work' }] });
    const ins = db.prepare('INSERT INTO user_docs (user_id, key, value, version, updated_at, fmt) VALUES (?, ?, ?, 1, ?, 1)');
    db.exec('BEGIN');
    for (let i = 0; i < rowCount; i++) {
      ins.run('u1', `day:row-${i}`, payload, '2026-01-01T00:00:00.000Z');
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

test('prepareRestoreInWorker validates a large backup without blocking the event loop', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-worker-loop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const dbFile = join(dir, 'large.db');
  buildLargeDb(dbFile);

  let last = performance.now();
  let maxGap = 0;
  let ticks = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    const gap = now - last;
    if (gap > maxGap) maxGap = gap;
    last = now;
    ticks++;
  }, 20);

  const started = performance.now();
  try {
    await prepareRestoreInWorker(dbFile);
  } finally {
    clearInterval(timer);
  }
  const elapsed = performance.now() - started;

  // long enough that running it on the main thread would itself break the gap limit below (fast CI machines finish in ~250 ms)
  assert.ok(elapsed >= 150, `expected validation to take >=150 ms so the test exercises real work, took ${elapsed.toFixed(1)} ms`);
  assert.ok(ticks >= 5, `expected interval ticks during validation, got ${ticks}`);
  assert.ok(maxGap < 150, `expected max event-loop gap <150 ms during validation, got ${maxGap.toFixed(1)} ms`);
});

test('/api/health stays responsive while a large backup upload is validated in the worker', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-worker-http-'));
  const workDir = mkdtempSync(join(tmpdir(), 'backup-worker-src-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'),
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dir,
      STATIC_DIR: join(dir, 'unused'),
      NODE_ENV: 'development',
      SMTP_URL: '',
      APP_URL: '',
      BACKUP_HOUR: '-1',
      BACKUP_UPLOAD_MAX_MB: '256',
      BACKUP_EXPAND_MAX_MB: '256',
    },
  });
  t.after(async () => {
    const gone = new Promise((r) => child.once('exit', r));
    child.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const api = await demoAccount(client(url));

  const dbFile = join(workDir, 'large.db');
  buildLargeDb(dbFile);
  const gzBytes = gzipSync(readFileSync(dbFile), { level: 1 });

  let uploading = true;
  const healthTimes = [];
  const uploadPromise = fetch(`${url}/api/admin/backups/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', cookie: api.cookie },
    body: gzBytes,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))
    .finally(() => { uploading = false; });

  while (uploading) {
    const t0 = performance.now();
    const status = await new Promise((resolve, reject) => {
      const req = httpGet(`${url}/api/health`, { agent: false }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
    });
    const dt = performance.now() - t0;
    assert.equal(status, 200);
    healthTimes.push(dt);
    await new Promise((r) => setTimeout(r, 25));
  }

  const uploaded = await uploadPromise;
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  assert.match(uploaded.body?.name, /^planner-upload-.*\.db\.gz$/);
  assert.ok(healthTimes.length >= 3, `expected multiple /api/health checks during upload, got ${healthTimes.length}`);
  const maxHealthMs = Math.max(...healthTimes);
  assert.ok(maxHealthMs < 150, `expected /api/health to stay responsive (<150 ms), max was ${maxHealthMs.toFixed(1)} ms; samples=${healthTimes.map((x) => Math.round(x)).join(',')}`);
});

test('corrupt, broken-FK and future-schema backups preserve exact error parity and timeout terminates cleanly', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-worker-err-'));
  const app = openDb(join(dir, 'planner.db'));
  t.after(() => {
    app.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const bk = backups({ db: app, dataDir: dir, hour: -1, log: () => {} });

  // Corrupt non-SQLite bytes
  const corruptFile = join(dir, 'corrupt.db');
  writeFileSync(corruptFile, Buffer.from('not a sqlite database at all'));
  await assert.rejects(prepareRestoreInWorker(corruptFile), { message: 'Backup is damaged or has an unsupported schema.' });
  assert.deepEqual(await bk.upload(readFileSync(corruptFile)), { error: 'damaged' });

  // Valid SQLite schema with a foreign-key violation
  const badFkFile = join(dir, 'bad-fk.db');
  const badFk = new DatabaseSync(badFkFile);
  migrate(badFk);
  badFk.exec('PRAGMA foreign_keys = OFF');
  badFk.prepare("INSERT INTO user_docs (user_id, key, value, version, updated_at, fmt) VALUES ('ghost', 'settings', '{}', 1, '2026-01-01', 1)").run();
  badFk.close();
  await assert.rejects(prepareRestoreInWorker(badFkFile), { message: 'Backup is damaged or has an unsupported schema.' });
  assert.deepEqual(await bk.upload(readFileSync(badFkFile)), { error: 'damaged' });

  // Future schema version keeps its explicit error string
  const futureFile = join(dir, 'future.db');
  const future = new DatabaseSync(futureFile);
  migrate(future);
  future.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  future.close();
  await assert.rejects(prepareRestoreInWorker(futureFile), /Unsupported database schema version/);
  const upFuture = await bk.upload(readFileSync(futureFile));
  assert.match(upFuture.error, /Unsupported database schema version/);

  // Timeout terminates the worker cleanly and releases the file
  const largeFile = join(dir, 'timeout.db');
  buildLargeDb(largeFile, 80_000);
  await assert.rejects(prepareRestoreInWorker(largeFile, 5), /timed out/i);
});
