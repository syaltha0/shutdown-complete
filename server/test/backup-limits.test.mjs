import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { client } from '../../tools/lib/server.mjs';
import { demoAccount } from '../../tools/lib/demo.mjs';

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

async function start(t) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-limits-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1', BACKUP_UPLOAD_MAX_MB: '2', BACKUP_EXPAND_MAX_MB: '4' },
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
  return { api, dir, url, up, backups: () => readdirSync(join(dir, 'backups')).sort() };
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
  await new Promise((r) => setTimeout(r, 1100)); // upload names carry a one-second stamp
  const okRaw = await s.up(gunzipSync(gz));
  assert.equal(okRaw.status, 200, JSON.stringify(okRaw.body));
  assert.equal(s.backups().filter((f) => f.startsWith('.')).length, 0);
  assert.equal((await s.api.call('/api/admin/backups')).body.list.length, 3);
});
