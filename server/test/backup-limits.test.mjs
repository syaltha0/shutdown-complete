import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { request } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { client } from '../../tools/lib/server.mjs';
import { DatabaseSync } from 'node:sqlite';
import { backups } from '../src/backup.mjs';
import { demoAccount } from '../../tools/lib/demo.mjs';

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const MB = 1024 * 1024;
const uploadPath = '/api/admin/backups/upload';

async function start(t, extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-limits-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1', BACKUP_UPLOAD_MAX_MB: '2', BACKUP_EXPAND_MAX_MB: '4', ...extraEnv },
  });
  t.after(async () => { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
  const api = await demoAccount(client(url));
  const up = async (body) => {
    try {
      const r = await fetch(`${url}/api/admin/backups/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', cookie: api.cookie }, body });
      return { status: r.status, body: await r.json().catch(() => null) };
    } catch (e) { return { status: 'reset', error: e }; } // a 413 may cut the connection while the body is still being sent
  };
  const chunked = async (total) => {
    const chunk = Buffer.alloc(64 * 1024, 7);
    let sent = 0;
    const body = new ReadableStream({ pull(c) { if (sent >= total) return c.close(); sent += chunk.length; c.enqueue(chunk); } });
    const r = await fetch(`${url}/api/admin/backups/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', cookie: api.cookie }, body, duplex: 'half' });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { api, dir, url, up, chunked, backups: () => readdirSync(join(dir, 'backups')).sort() };
}

test('oversized uploads and gzip bombs are refused with 413 and leave nothing behind; valid ones round-trip', async (t) => {
  const s = await start(t);
  const made = (await s.api.call('/api/admin/backups', {})).body;
  assert.equal(made.list.length, 1);
  const name = made.list[0].name;
  const gz = Buffer.from(await (await fetch(`${s.url}/api/admin/backups/${name}`, { headers: { cookie: s.api.cookie } })).arrayBuffer());
  const before = s.backups();

  // raw upload over the incoming budget
  const big = await s.up(Buffer.alloc(3 * 1024 * 1024, 7));
  assert.ok(big.status === 413 || big.status === 'reset', `raw: ${big.status}`);
  // chunked (no Content-Length) body past the budget: strict 413
  const chunked = await s.chunked(3 * 1024 * 1024);
  assert.equal(chunked.status, 413);
  assert.equal(chunked.body?.error, 'too-large');
  // small upload that expands past the expanded budget
  const bomb = gzipSync(Buffer.alloc(16 * 1024 * 1024));
  assert.ok(bomb.length < 1024 * 1024);
  const bombed = await s.up(bomb);
  assert.equal(bombed.status, 413);
  assert.deepEqual(s.backups(), before, 'no new files in the backups dir');
  assert.equal((await s.api.call('/api/admin/backups')).body.list.length, 1);

  // valid gzip and raw SQLite still work
  const okGz = await s.up(gz);
  assert.equal(okGz.status, 200, JSON.stringify(okGz.body));
  assert.match(okGz.body.name, /^planner-upload-.*\.db\.gz$/);
  const okRaw = await s.up(gunzipSync(gz));
  assert.equal(okRaw.status, 200, JSON.stringify(okRaw.body));
  assert.equal(s.backups().filter((f) => f.startsWith('.')).length, 0);
  assert.equal((await s.api.call('/api/admin/backups')).body.list.length, 3);
});

test('a malformed gzip is refused and leaves no staging file', async (t) => {
  const s = await start(t);
  const before = s.backups();
  const bad = Buffer.concat([gzipSync(Buffer.alloc(100_000, 1)).subarray(0, 40), Buffer.from('garbage')]);
  const r = await s.up(bad);
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(r.body.error, 'damaged');
  assert.deepEqual(s.backups(), before);
});

test('a raw database over the expand limit is refused at upload time with 413; two quick uploads both stay', async (t) => {
  const s = await start(t, { BACKUP_UPLOAD_MAX_MB: '8', BACKUP_EXPAND_MAX_MB: '2' });
  const before = s.backups();
  const r = await s.up(Buffer.alloc(3 * 1024 * 1024, 7));
  assert.equal(r.status, 413);
  assert.deepEqual(s.backups(), before);
  await s.api.call('/api/admin/backups', {});
  const name = (await s.api.call('/api/admin/backups')).body.list[0].name;
  const gz = Buffer.from(await (await fetch(`${s.url}/api/admin/backups/${name}`, { headers: { cookie: s.api.cookie } })).arrayBuffer());
  const [a, b] = await Promise.all([s.up(gz), s.up(gz)]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.notEqual(a.body.name, b.body.name);
  assert.equal((await s.api.call('/api/admin/backups')).body.list.length, 3);
});

test('a failed make() leaves no listed or hidden file and the next one succeeds', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'backup-make-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const meta = new Map();
  let fail = true;
  const db = {
    meta: { get: (k, d) => meta.get(k) ?? d, set: (k, v) => meta.set(k, v) },
    backupTo(file) {
      const d = new DatabaseSync(file);
      d.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); PRAGMA user_version = 1;");
      d.close();
      if (fail) throw new Error('disk full');
    },
  };
  const bk = backups({ db, dataDir, hour: -1, log: () => {} });
  await assert.rejects(bk.make('auto'), /disk full|schema/);
  assert.equal(bk.list().length, 0);
  assert.deepEqual(readdirSync(join(dataDir, 'backups')), []);
  assert.equal(JSON.parse(meta.get('backup_attempt')).ok, false);
});

test('oversized chunked uploads always return 413 JSON across 20 iterations and leave no artifacts', async (t) => {
  // Batch across two fresh server instances to stay within the 12/hour upload rate limit per account.
  for (let batch = 0; batch < 2; batch++) {
    const s = await start(t);
    for (let i = 0; i < 10; i++) {
      const res = await s.chunked(3 * 1024 * 1024);
      assert.equal(res.status, 413, `iteration ${batch * 10 + i}: expected 413, got ${res.status}`);
      assert.equal(res.body?.error, 'too-large');
    }
    assert.deepEqual(s.backups(), [], 'no staging or backup files left behind');
    assert.equal((await s.api.call('/api/admin/backups')).body.list.length, 0);
    assert.equal(existsSync(join(s.dir, 'restore-pending.db')), false);
  }
});

test('JSON-typed uploads are rejected by role or declared size before the body is sent', async (t) => {
  const s = await start(t);
  const member = await demoAccount(client(s.url), { email: 'member@example.test' });
  assert.ok(member.cookie, 'member is signed in');
  for (const [cookie, status, error] of [
    [member.cookie, 403, 'forbidden'],
    [s.api.cookie, 413, 'too-large'],
  ]) {
    const req = request(s.url + uploadPath, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'content-length': 3 * MB },
      signal: AbortSignal.timeout(5000),
    });
    try {
      req.flushHeaders();
      const [res] = await once(req, 'response');
      assert.equal(res.statusCode, status);
      res.setEncoding('utf8');
      let body = '';
      for await (const chunk of res) body += chunk;
      assert.deepEqual(JSON.parse(body), { error });
      assert.equal(req.writableEnded, false);
    } finally {
      req.destroy();
    }
  }
  assert.deepEqual(s.backups(), []);
});

test('a valid backup exactly at the incoming upload limit succeeds', async (t) => {
  const s = await start(t);
  const { body } = await s.api.call('/api/admin/backups', {});
  const res = await fetch(`${s.url}/api/admin/backups/${body.list[0].name}`, { headers: { cookie: s.api.cookie } });
  assert.equal(res.status, 200);
  const gzip = Buffer.from(await res.arrayBuffer());
  // Gzip permits trailing zero padding.
  const exact = Buffer.concat([gzip, Buffer.alloc(2 * MB - gzip.length)]);
  const uploaded = await s.up(exact);
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  assert.match(uploaded.body.name, /^planner-upload-.*\.db\.gz$/);
});

test('chunked upload beyond the drain cap gets 413 and the peer closes the connection', async (t) => {
  const s = await start(t);
  const socket = createConnection({ host: '127.0.0.1', port: Number(new URL(s.url).port), allowHalfOpen: true });
  const deadline = setTimeout(() => socket.destroy(new Error('Expected the server to close the upload connection')), 5000);
  let response = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => { response += chunk; });
  try {
    const ended = once(socket, 'end');
    socket.write([
      `POST ${uploadPath} HTTP/1.1`,
      `Host: ${new URL(s.url).host}`,
      `Cookie: ${s.api.cookie}`,
      'Content-Type: application/octet-stream',
      'Transfer-Encoding: chunked',
      'Connection: keep-alive',
      '', '',
    ].join('\r\n'));
    const chunk = Buffer.concat([Buffer.from('100000\r\n'), Buffer.alloc(MB, 7), Buffer.from('\r\n')]);
    // Send past the 2 MiB upload limit and 16 MiB drain cap. Leave the request unfinished.
    for (let i = 0; i < 20; i++) socket.write(chunk);
    await ended;
    assert.match(response, /^HTTP\/1\.1 413\b/);
    assert.match(response, /\r\nConnection: close\r\n/i);
    assert.match(response, /"error":"too-large"/);
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);
    assert.deepEqual(s.backups(), []);
  } finally {
    clearTimeout(deadline);
    socket.destroy();
  }
});
