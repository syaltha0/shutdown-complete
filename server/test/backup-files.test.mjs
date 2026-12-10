import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { client } from '../../tools/lib/server.mjs';
import { openDb } from '../src/db.mjs';
import { backups } from '../src/backup.mjs';

const PASSWORD = 'Amber-Lantern-Cedar-4729!';
const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

function trySymlink(target, linkPath) {
  try {
    symlinkSync(target, linkPath);
    return true;
  } catch (e) {
    if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
    throw e;
  }
}

async function startServer(t) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-files-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'),
    stdio: 'ignore',
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1' },
  });
  const exited = new Promise((r) => child.once('exit', (code) => r(code)));
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const api = client(url);
  const setup = await api.call('/api/auth/setup', { name: 'Owner', email: 'owner@example.test', password: PASSWORD, signupMode: 'closed', lang: 'en' });
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  return { api, dir, url, child, exited };
}

test('backups() lookup rejects traversal names, directories and symlinks in both open and restore', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'backup-files-unit-'));
  const db = openDb(join(dataDir, 'planner.db'));
  t.after(() => {
    db.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const bk = backups({ db, dataDir, hour: -1, log: () => {} });
  const realName = await bk.make('manual');
  const backupsDir = join(dataDir, 'backups');

  // Directory disguised as a backup file
  const dirName = 'planner-manual-2026-01-01-000000.db.gz';
  mkdirSync(join(backupsDir, dirName));

  // Symlink disguised as a backup file (skipped gracefully if Windows denies symlink creation)
  const linkName = 'planner-manual-2026-01-02-000000.db.gz';
  const hasSymlink = trySymlink(join(backupsDir, realName), join(backupsDir, linkName));

  const listed = bk.list().map((b) => b.name);
  assert.deepEqual(listed, [realName]);

  const rejected = ['../x', '../planner-manual-2026-01-01-000000.db.gz', '..\\x', 'sub/planner-manual-2026-01-01-000000.db.gz', dirName];
  if (hasSymlink) rejected.push(linkName);

  for (const bad of rejected) {
    assert.equal(bk.file(bad), null, `file() must reject ${bad}`);
    assert.equal(await bk.open(bad), null, `open() must reject ${bad}`);
    assert.deepEqual(await bk.restore(bad), { error: 'not-found' }, `restore() must reject ${bad}`);
  }
  assert.equal(existsSync(join(dataDir, 'restore-pending.db')), false, 'rejected restore must not stage restore-pending.db');
  assert.equal(readdirSync(dataDir).some((f) => f.startsWith('.restore-')), false, 'rejected restore must not leave staging files');

  // Real backup opens and restores cleanly
  const stream = await bk.open(realName);
  assert.ok(stream, 'open() succeeds for a regular backup');
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  assert.ok(gunzipSync(Buffer.concat(chunks)).length > 0);

  const restored = await bk.restore(realName);
  assert.deepEqual(restored, { ok: true });
  assert.equal(existsSync(join(dataDir, 'restore-pending.db')), true);
});

test('HTTP backup download and restore reject traversal names, directories and symlinks without restarting; real backup downloads and restores', async (t) => {
  const s = await startServer(t);
  const made = await s.api.call('/api/admin/backups', {});
  assert.equal(made.status, 200);
  const realName = made.body.list[0].name;
  const backupsDir = join(s.dir, 'backups');

  const dirName = 'planner-manual-2026-01-01-000000.db.gz';
  mkdirSync(join(backupsDir, dirName));

  const linkName = 'planner-manual-2026-01-02-000000.db.gz';
  const hasSymlink = trySymlink(join(backupsDir, realName), join(backupsDir, linkName));

  const listAfter = (await s.api.call('/api/admin/backups')).body.list.map((b) => b.name);
  assert.deepEqual(listAfter, [realName]);

  const cases = [
    encodeURIComponent('../x'),
    encodeURIComponent(`../${realName}`),
    encodeURIComponent('..\\x'),
    dirName,
  ];
  if (hasSymlink) cases.push(linkName);

  for (const seg of cases) {
    const dl = await fetch(`${s.url}/api/admin/backups/${seg}`, { headers: { cookie: s.api.cookie } });
    assert.equal(dl.status, 404, `download must reject ${seg}`);
    assert.equal((await dl.json()).error, 'not-found', `download error for ${seg}`);

    const rs = await fetch(`${s.url}/api/admin/backups/${seg}/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: s.api.cookie },
      body: JSON.stringify({ password: PASSWORD }),
    });
    assert.equal(rs.status, 404, `restore must reject ${seg}`);
    assert.equal((await rs.json()).error, 'not-found', `restore error for ${seg}`);
  }

  // Verify no staged DB, no before-restore backup, and server did not restart
  assert.equal(existsSync(join(s.dir, 'restore-pending.db')), false);
  assert.equal(readdirSync(s.dir).some((f) => f.startsWith('.restore-')), false);
  assert.equal(readdirSync(backupsDir).some((f) => f.includes('-before-restore-')), false);
  assert.equal(s.child.exitCode, null);
  assert.equal((await fetch(`${s.url}/api/health`)).status, 200);

  // Real backup still downloads
  const dlOk = await fetch(`${s.url}/api/admin/backups/${realName}`, { headers: { cookie: s.api.cookie } });
  assert.equal(dlOk.status, 200);
  const gz = Buffer.from(await dlOk.arrayBuffer());
  assert.ok(gunzipSync(gz).length > 0);

  // Real backup still restores and triggers server exit
  const rsOk = await fetch(`${s.url}/api/admin/backups/${realName}/restore`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: s.api.cookie },
    body: JSON.stringify({ password: PASSWORD }),
  });
  assert.equal(rsOk.status, 200);
  assert.deepEqual(await rsOk.json(), { ok: true, restarting: true });
  assert.equal(existsSync(join(s.dir, 'restore-pending.db')), true);
  assert.equal(await s.exited, 0);
});

test('backups rejects a linked directory at startup and after it replaces a regular directory', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'backup-dir-unit-'));
  const outside = mkdtempSync(join(tmpdir(), 'backup-dir-outside-'));
  const db = openDb(join(dataDir, 'planner.db'));
  t.after(() => {
    db.close();
    for (const dir of [dataDir, outside]) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const options = { db, dataDir, hour: -1, log: () => {} };
  const bk = backups(options);
  const name = await bk.make('manual');
  const dir = join(dataDir, 'backups');
  const moved = join(dataDir, 'moved-backups');
  renameSync(dir, moved);

  for (const target of [moved, join(outside, 'moved-backups')]) {
    if (target !== moved) renameSync(moved, target);
    symlinkSync(target, dir, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      assert.throws(() => backups(options), /Invalid backup directory/);
      assert.deepEqual(bk.list(), []);
      assert.equal(bk.file(name), null);
      assert.equal(await bk.open(name), null);
      assert.deepEqual(await bk.restore(name), { error: 'not-found' });
      assert.equal(existsSync(join(dataDir, 'restore-pending.db')), false);
    } finally {
      rmSync(dir);
    }
  }
});
