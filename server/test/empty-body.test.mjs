// Requests without a body (every plain DELETE the client sends) are fine; a malformed one is refused. And the page that
// confirms an e-mail change can post its form: a no-referrer page sends "Origin: null", which the origin check refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
test('empty, malformed and private-link requests', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-body-'));
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1' },
  });
  let db;
  t.after(async () => { db?.close(); const gone = new Promise((ok) => child.once('exit', ok)); child.kill(); await gone; rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const port = await new Promise((ok) => { let log = ''; child.stdout.on('data', (d) => { log += d; const m = /listening on :(\d+)/.exec(log); if (m) ok(m[1]); }); });
  const url = `http://127.0.0.1:${port}`;
  const setup = await fetch(url + '/api/auth/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Owner', email: 'owner@example.test', password: 'Demo-password-1' }) });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0], headers = { cookie, 'content-type': 'application/json' };

  db = openDb(join(dir, 'planner.db'));
  const pending = db.users.create({ email: 'new@example.test', name: 'New', password: 'unused', approved: false });
  const declined = await fetch(`${url}/api/admin/users/${pending.id}`, { method: 'DELETE', headers });
  assert.equal(declined.status, 200, 'a DELETE without a body');
  assert.ok(!db.users.byId(pending.id));
  assert.equal((await fetch(url + '/api/push', { method: 'DELETE', headers })).status, 200);
  for (const body of ['{', '[]', 'null', '"x"']) assert.equal((await fetch(url + '/api/friends', { method: 'POST', headers, body })).status, 400, body);

  const owner = db.users.byEmail('owner@example.test'), token = randomBytes(32).toString('base64url');
  db.tokens.create(createHash('sha256').update(token).digest('hex'), 'email-change', owner.id, new Date(Date.now() + 60_000).toISOString(), { email: 'moved@example.test' });
  const page = await fetch(`${url}/api/auth/email-change?token=${token}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'same-origin', 'its form can send its own origin, and no other site learns the link');
});
