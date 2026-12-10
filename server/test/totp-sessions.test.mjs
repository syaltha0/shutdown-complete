import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { client } from '../../tools/lib/server.mjs';
import { base32Decode } from '../src/auth.mjs';

const USER_A = { email: 'alice@totp-sessions.test', password: 'Strong-Password-1!' };
const USER_B = { email: 'bob@totp-sessions.test', password: 'Strong-Password-2!' };

function totp(secret, now = Date.now()) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}

function wrongCode(secret, now = Date.now()) {
  const valid = new Set([totp(secret, now - 30_000), totp(secret, now), totp(secret, now + 30_000)]);
  for (let n = 0; n < 10; n++) {
    const candidate = String((Number(totp(secret, now)) + n + 1) % 1e6).padStart(6, '0');
    if (!valid.has(candidate)) return candidate;
  }
  throw new Error('Could not find an invalid TOTP code');
}

async function start(t) {
  const dir = mkdtempSync(join(tmpdir(), 'totp-sessions-'));
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      DATA_DIR: dir,
      STATIC_DIR: join(dir, 'unused'),
      NODE_ENV: 'development',
      SMTP_URL: '',
      APP_URL: '',
      COOKIE_SECURE: 'false',
      BACKUP_HOUR: '-1',
    },
  });
  const closed = once(child, 'close');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await closed;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  let log = '';
  child.stderr.on('data', (chunk) => { log += chunk; });
  const url = await Promise.race([
    new Promise((resolve) => {
      let output = '';
      child.stdout.on('data', (chunk) => {
        if (output === null) return;
        output += chunk;
        const port = output.match(/listening on :(\d+)/)?.[1];
        if (port) {
          output = null;
          resolve(`http://127.0.0.1:${port}`);
        }
      });
    }),
    closed.then(() => undefined),
  ]);
  assert.ok(url, log);
  return url;
}

test('TOTP enable and disable revoke other sessions of the same user only', { timeout: 20_000 }, async (t) => {
  const url = await start(t);

  // User A signs up as owner (session A1) and signs in on a second client (session A2).
  const a1 = client(url);
  const setup = await a1.call('/api/auth/setup', { ...USER_A, signupMode: 'open' });
  assert.equal(setup.status, 200, JSON.stringify(setup.body));

  const a2 = client(url);
  const loginA2 = await a2.call('/api/auth/login', USER_A);
  assert.equal(loginA2.status, 200, JSON.stringify(loginA2.body));

  // User B registers a separate account (session B).
  const b = client(url);
  const { form } = (await b.call('/api/auth/state')).body;
  await new Promise((resolve) => setTimeout(resolve, 3100));
  const regB = await b.call('/api/auth/register', { ...USER_B, form, website: '' });
  assert.equal(regB.status, 200, JSON.stringify(regB.body));

  assert.equal((await a1.call('/api/account')).status, 200);
  assert.equal((await a2.call('/api/account')).status, 200);
  assert.equal((await b.call('/api/account')).status, 200);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 2);

  // Start TOTP setup on A1.
  const started = await a1.call('/api/account/totp/start', {});
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const { secret } = started.body;
  assert.ok(secret);

  // Failed TOTP enable leaves all sessions valid.
  const badEnable = await a1.call('/api/account/totp/enable', { code: wrongCode(secret) });
  assert.equal(badEnable.status, 401);
  assert.equal(badEnable.body.error, 'bad-code');
  assert.equal((await a1.call('/api/account')).status, 200);
  assert.equal((await a2.call('/api/account')).status, 200);
  assert.equal((await b.call('/api/account')).status, 200);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 2);

  // Successful TOTP enable keeps A1, revokes A2, and leaves B untouched.
  const enabled = await a1.call('/api/account/totp/enable', { code: totp(secret) });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.equal(enabled.body.ok, true);

  const a1AfterEnable = await a1.call('/api/account');
  assert.equal(a1AfterEnable.status, 200);
  assert.equal(a1AfterEnable.body.totp, true);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 1);
  assert.equal((await a2.call('/api/account')).status, 401);
  assert.equal((await b.call('/api/account')).status, 200);

  // Sign in User A on a new session (A3) using TOTP so A has two active sessions again.
  const a3 = client(url);
  const step1 = await a3.call('/api/auth/login', USER_A);
  assert.equal(step1.status, 200, JSON.stringify(step1.body));
  assert.equal(step1.body.twoFactor, true);
  const step2 = await a3.call('/api/auth/login/2fa', {
    ticket: step1.body.ticket,
    code: totp(secret, Date.now() + 30_000),
  });
  assert.equal(step2.status, 200, JSON.stringify(step2.body));
  assert.equal((await a3.call('/api/account')).status, 200);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 2);

  // Failed TOTP disable (wrong password) leaves all sessions valid.
  const badDisable = await a1.call('/api/account/totp/disable', { password: 'Wrong-Password-9!' });
  assert.equal(badDisable.status, 401);
  assert.equal(badDisable.body.error, 'wrong');
  assert.equal((await a1.call('/api/account')).status, 200);
  assert.equal((await a3.call('/api/account')).status, 200);
  assert.equal((await b.call('/api/account')).status, 200);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 2);

  // Successful TOTP disable keeps A1, revokes A3, and leaves B untouched.
  const disabled = await a1.call('/api/account/totp/disable', { password: USER_A.password });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.body));
  assert.equal(disabled.body.ok, true);

  const a1AfterDisable = await a1.call('/api/account');
  assert.equal(a1AfterDisable.status, 200);
  assert.equal(a1AfterDisable.body.totp, false);
  assert.equal((await a1.call('/api/account/sessions')).body.length, 1);
  assert.equal((await a3.call('/api/account')).status, 401);
  assert.equal((await b.call('/api/account')).status, 200);
});
