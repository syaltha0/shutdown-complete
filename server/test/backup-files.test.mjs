import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { client } from '../../tools/lib/server.mjs';
import { openDb } from '../src/db.mjs';
import { DatabaseSync } from 'node:sqlite';
import { applyPendingRestore, backups, restoreInto } from '../src/backup.mjs';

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

async function startServer(t, dir = mkdtempSync(join(tmpdir(), 'backup-files-')), setupAccount = true) {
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
    assert.equal(child.exitCode, null, 'server exited before becoming healthy');
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const api = client(url);
  if (setupAccount) {
    const setup = await api.call('/api/auth/setup', { name: 'Owner', email: 'owner@example.test', password: PASSWORD, signupMode: 'closed', lang: 'en' });
    assert.equal(setup.status, 200, JSON.stringify(setup.body));
  }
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

test('in-place restore keeps current credentials, clears sessions and restores planner data', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'backup-credentials-'));
  const file = join(dataDir, 'planner.db');
  let db = openDb(file);
  try {
    const owner = db.users.create({ email: 'owner@example.test', name: 'Owner', password: 'snapshot-password-hash', isAdmin: true });
    const id = owner.id;
    const expiresAt = '9999-01-01T00:00:00.000Z';
    db.docs.put(id, 'week:2026-W51', { items: [], notes: 'From the snapshot' }, 0);
    db.apiTokens.add(id, 'Old read token', 'read', 'old-token-hash');
    db.appPasswords.add(id, 'Old calendar client', 'old-app-hash');
    db.feeds.set(id, 'old-feed-hash', 'UTC', { tasks: false, busy: false, bills: false, assessments: false });
    db.passkeys.add(id, { id: 'old-passkey', publicKey: 'fixture', alg: -7, signCount: 0, transports: [] }, 'Old key');
    db.sessions.create({ id: 'old-session', userId: id, tokenHash: 'old-session-hash', expiresAt, ip: '', ua: '' });
    db.tokens.create('old-pending-hash', 'reset', id, expiresAt);
    const bk = backups({ db, dataDir, hour: -1, log: () => {} });
    const name = await bk.make();
    const fields = { password: 'live-password-hash', totp_secret: 'fixture-totp', totp_enabled: 1,
      totp_last_step: 42, recovery: '["fixture-recovery-hash"]', must_change: 1 };
    db.users.set(id, fields);
    db.docs.put(id, 'week:2026-W51', { items: [], notes: 'Current planner data' }, 1);
    db.apiTokens.revokeAll(id);
    db.apiTokens.add(id, 'Current read token', 'read', 'live-token-hash');
    db.appPasswords.revokeAll(id);
    db.feeds.set(id, 'live-feed-hash', 'Europe/Istanbul', { tasks: true, busy: false, bills: true, assessments: false });
    db.passkeys.remove('old-passkey', id);
    db.passkeys.add(id, { id: 'live-passkey', publicKey: 'fixture', alg: -7, signCount: 5, transports: [] }, 'Current key');
    db.sessions.create({ id: 'live-session', userId: id, tokenHash: 'live-session-hash', expiresAt, ip: '', ua: '' });
    assert.deepEqual(await bk.restore(name), { ok: true });
    db.close();
    db = null;
    assert.equal(applyPendingRestore(dataDir, () => {}), true);
    db = openDb(file);

    assert.equal(db.docs.get(id, 'week:2026-W51').value.notes, 'From the snapshot');
    const user = db.users.byId(id);
    for (const [key, value] of Object.entries(fields)) assert.ok(user[key] === value, `keeps current ${key}`);
    assert.deepEqual(db.apiTokens.of(id).map(t => t.name), ['Current read token']);
    assert.ok(db.apiTokens.byHash('live-token-hash'));
    assert.equal(db.apiTokens.byHash('old-token-hash'), null);
    assert.equal(db.appPasswords.of(id).length, 0);
    assert.equal(db.feeds.find('old-feed-hash'), undefined);
    assert.equal(db.feeds.find('live-feed-hash').bills, 1);
    assert.deepEqual(db.passkeys.of(id).map(t => t.id), ['live-passkey']);
    assert.deepEqual(db.sessions.of(id), []);
    const raw = new DatabaseSync(file, { readOnly: true });
    try { assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM tokens').get().n, 0); } finally { raw.close(); }
  } finally {
    db?.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

async function restoreFixture(t, { before, after }) {
  const dir = mkdtempSync(join(tmpdir(), 'restore-regression-'));
  const file = join(dir, 'planner.db');
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const db = openDb(file);
  try {
    const create = (name, isAdmin = false) => db.users.create({ name, email: `${name}@example.test`, password: 'fixture-hash', verified: true, isAdmin });
    const owner = create('owner', true);
    const other = create('other');
    before(db, owner, other);
    db.backupTo(join(dir, 'restore-pending.db'));
    after(db, owner, other, file);
    return { dir, file, owner, other };
  } finally { db.close(); }
}

test('in-place restore keeps every current account column including swapped email addresses', async (t) => {
  let rows;
  const { dir, file, owner, other } = await restoreFixture(t, {
    before(db, owner) { db.docs.put(owner.id, 'week:2026-W51', { items: [], notes: 'Snapshot' }, 0); },
    after(db, owner, other) {
      db.users.set(other.id, { email: 'temporary@example.test' });
      db.users.set(owner.id, { email: other.email, name: 'New name', is_admin: 0, suspended: 1, approved: 0, email_verified: 0, lang: 'tr', share_focus: 1 });
      db.users.set(other.id, { email: owner.email, is_admin: 1 });
      rows = [db.users.byId(owner.id), db.users.byId(other.id)];
    },
  });
  assert.equal(applyPendingRestore(dir, () => {}), true);
  const restored = openDb(file);
  try {
    assert.deepEqual([restored.users.byId(owner.id), restored.users.byId(other.id)], rows);
    assert.equal(restored.docs.get(owner.id, 'week:2026-W51').value.notes, 'Snapshot');
  } finally { restored.close(); }
});

test('backup-only accounts stay suspended without credentials and are named in the restore audit event', async (t) => {
  const { dir, file, other } = await restoreFixture(t, {
    before(db, _owner, { id }) {
      db.users.set(id, { is_admin: 1, totp_enabled: 1, totp_secret: 'fixture-totp', recovery: '["fixture-recovery"]' });
      db.docs.put(id, 'week:2026-W51', { items: [], notes: 'Former account data' }, 0);
      db.passkeys.add(id, { id: 'fixture-passkey', publicKey: 'fixture', alg: -7, signCount: 0, transports: [] }, 'Old key');
      db.apiTokens.add(id, 'Old token', 'read', 'old-token-hash');
      db.feeds.set(id, 'old-feed-hash', 'UTC', { tasks: false, busy: false, bills: false, assessments: false });
      db.appPasswords.add(id, 'Old calendar client', 'old-app-hash');
    },
    after(db, _owner, other) { db.users.remove(other.id); },
  });
  assert.equal(applyPendingRestore(dir, () => {}), true);
  const restored = openDb(file);
  try {
    const account = restored.users.byId(other.id);
    assert.equal(account.suspended, 1);
    assert.equal(account.is_admin, 0);
    assert.equal(account.password, '');
    assert.equal(account.totp_secret, null);
    assert.equal(account.recovery, '[]');
    assert.deepEqual(restored.passkeys.of(other.id), []);
    assert.deepEqual(restored.apiTokens.of(other.id), []);
    assert.deepEqual(restored.appPasswords.of(other.id), []);
    assert.equal(restored.feeds.find('old-feed-hash'), undefined);
    assert.equal(restored.docs.get(other.id, 'week:2026-W51').value.notes, 'Former account data');
    assert.deepEqual(restored.securityLog.list(10, Number.MAX_SAFE_INTEGER, 'admin.restore-accounts')[0].detail,
      { accountIds: [other.id], accounts: [{ id: other.id, name: other.name, email: other.email }] });
  } finally { restored.close(); }
});

test('startup quarantines a failed merge and serves the unchanged live database', async (t) => {
  const { dir, file, owner } = await restoreFixture(t, {
    before(db, owner) { db.docs.put(owner.id, 'week:2026-W51', { items: [], notes: 'Snapshot' }, 0); },
    after(db, owner, other) {
      // The shared account now uses the address of a backup-only account.
      db.users.remove(other.id);
      db.users.set(owner.id, { email: other.email });
      db.docs.put(owner.id, 'week:2026-W51', { items: [], notes: 'Live' }, 1);
    },
  });
  await t.test('server opens the live data and records the failure', async (serverTest) => {
    const server = await startServer(serverTest, dir, false);
    assert.equal((await fetch(server.url + '/api/health')).status, 200);
    assert.equal(existsSync(join(dir, 'restore-pending.db')), false);
    assert.equal(readdirSync(dir).filter(name => /^restore-failed-\d+\.db$/.test(name)).length, 1);
    const live = openDb(file);
    try {
      assert.equal(live.docs.get(owner.id, 'week:2026-W51').value.notes, 'Live');
      assert.equal(live.securityLog.list(10, Number.MAX_SAFE_INTEGER, 'admin.restore-failed').length, 1);
    } finally { live.close(); }
  });
});

test('in-place restore keeps the live security history and appends a restore event', async (t) => {
  const { dir, file } = await restoreFixture(t, {
    before(db) { db.securityLog.add({ kind: 'admin.snapshot-only' }); },
    after(db, _owner, _other, file) {
      const raw = new DatabaseSync(file);
      try { raw.exec("DELETE FROM security_log WHERE kind = 'admin.snapshot-only'"); } finally { raw.close(); }
      db.securityLog.add({ kind: 'admin.live-only' });
    },
  });
  assert.equal(applyPendingRestore(dir, () => {}), true);
  const db = openDb(file);
  try { assert.deepEqual(db.securityLog.list(10, Number.MAX_SAFE_INTEGER).map(e => e.kind), ['admin.restore', 'admin.live-only']); }
  finally { db.close(); }
});

test('rotation keeps a new upload even when an older file has a future timestamp', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'restore-upload-'));
  const db = openDb(join(dir, 'planner.db'));
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const bk = backups({ db, dataDir: dir, keepExtra: 1, hour: -1, log: () => {} });
  const fixture = await bk.make();
  const source = readFileSync(bk.file(fixture));
  const { name: older } = await bk.upload(source);
  utimesSync(bk.file(older), new Date('2099-01-01'), new Date('2099-01-01'));
  const { name } = await bk.upload(source);
  assert.deepEqual(bk.list().filter(row => row.kind === 'upload').map(row => row.name), [name]);
});

test('CLI restore pins the selected upload through rotation', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'restore-cli-'));
  const db = openDb(join(dir, 'planner.db'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bk = backups({ db, dataDir: dir, keepExtra: 2, hour: -1, log: () => {} });
  const source = readFileSync(bk.file(await bk.make()));
  const { name: selected } = await bk.upload(source);
  utimesSync(bk.file(selected), new Date('2000-01-01'), new Date('2000-01-01'));
  const { name: other } = await bk.upload(source);
  db.close();
  const result = spawnSync(process.execPath, ['server/src/cli.mjs', 'restore', selected],
    { env: { ...process.env, DATA_DIR: dir, BACKUP_KEEP_EXTRA: '1' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(bk.file(selected) ?? ''));
  assert.equal(bk.file(other), null);
  assert.ok(existsSync(join(dir, 'restore-pending.db')));
});

test('concurrent HTTP restores stage one file and return 409 to the second request', async (t) => {
  const s = await startServer(t);
  const first = (await s.api.call('/api/admin/backups', {})).body.list[0].name;
  const second = (await s.api.call('/api/admin/backups', {})).body.list.find(row => row.name !== first).name;
  const restore = (name) => s.api.call(`/api/admin/backups/${name}/restore`, { password: PASSWORD });
  const results = await Promise.all([restore(first), restore(second)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  assert.equal(await s.exited, 0);
});

test('backup retention rotates uploads and both kinds of pre-restore copies independently', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'backup-retention-'));
  const file = join(dataDir, 'planner.db');
  let db = openDb(file);
  try {
    const opts = { db, dataDir, keep: 1, keepExtra: 1, hour: -1, log: () => {} };
    const bk = backups(opts);
    const makeOld = (path) => utimesSync(path, new Date('2000-01-01'), new Date('2000-01-01'));
    const oldManual = await bk.make('manual');
    makeOld(bk.file(oldManual));
    const regular = await bk.make('auto');
    const source = readFileSync(bk.file(regular));
    const firstUpload = (await bk.upload(source)).name;
    makeOld(bk.file(firstUpload));
    const upload = (await bk.upload(source)).name;
    const olderRollback = await bk.make('before-restore');
    makeOld(bk.file(olderRollback));
    assert.deepEqual(await bk.restore(upload), { ok: true });
    const byKind = kind => bk.list().filter(row => row.kind === kind).map(row => row.name);
    assert.deepEqual(byKind('manual'), []);
    assert.deepEqual(byKind('auto'), [regular]);
    assert.deepEqual(byKind('upload'), [upload]);
    const [rollback] = byKind('before-restore');
    assert.equal(byKind('before-restore').length, 1);
    assert.notEqual(rollback, olderRollback);
    assert.ok(gunzipSync(readFileSync(bk.file(rollback))).length > 0);

    // A live database can carry the manifest of an older snapshot restored before a schema upgrade.
    db.meta.set('backup_manifest', JSON.stringify({
      appVersion: '0.9.0', schemaVersion: 1, createdAt: '2026-01-01T00:00:00.000Z',
    }));
    db.close();
    db = null;
    const oldStartup = join(dataDir, 'before-restore-1.db');
    writeFileSync(oldStartup, 'Older copy');
    makeOld(oldStartup);
    assert.equal(applyPendingRestore(dataDir, opts.log, opts.keepExtra), true);
    assert.equal(existsSync(oldStartup), false);
    const startup = readdirSync(dataDir).filter(name => /^before-restore-\d+\.db$/.test(name));
    assert.equal(startup.length, 1);
    const recoveryDir = join(dataDir, 'recovery');
    await restoreInto(join(dataDir, startup[0]), recoveryDir);
    assert.ok(existsSync(join(recoveryDir, 'planner.db')));
  } finally {
    db?.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
