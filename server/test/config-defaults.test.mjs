import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { client } from '../../tools/lib/server.mjs';

function start(t, cookieSecure, nodeEnv = 'production') {
  const dir = mkdtempSync(join(tmpdir(), 'config-defaults-'));
  const env = {
    ...process.env, NODE_ENV: nodeEnv, PORT: '0', HOST: '127.0.0.1',
    DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), BACKUP_HOUR: '-1',
    SMTP_URL: '', APP_URL: '', SOURCE_URL: 'https://example.test/source',
  };
  delete env.COOKIE_SECURE;
  if (cookieSecure !== undefined) env.COOKIE_SECURE = cookieSecure;
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  const listening = new Promise(resolve => {
    child.stdout.on('data', chunk => {
      stdout += chunk;
      const port = /listening on :(\d+)/.exec(stdout)?.[1];
      if (port) resolve(`http://127.0.0.1:${port}`);
    });
  });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const closed = once(child, 'close');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
    rmSync(dir, { recursive: true, force: true });
  });
  const outcome = Promise.race([
    listening.then(url => ({ url })),
    closed.then(([code]) => ({ code })),
    delay(8000, { timeout: true }, { ref: false }),
  ]);
  return { dir, outcome, stderr: () => stderr };
}

async function setup(url) {
  const response = await fetch(`${url}/api/auth/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.test', password: 'Example-Test-Password!7' }),
  });
  assert.equal(response.status, 200, await response.text());
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie;
}

test('a mistyped COOKIE_SECURE prevents the server from listening', async t => {
  const server = start(t, 'ture');
  const { code } = await server.outcome;
  assert.equal(typeof code, 'number', 'server should exit before listening');
  assert.notEqual(code, 0);
  assert.match(server.stderr(), /COOKIE_SECURE.*true.*false/i);
});

for (const [value, secure, nodeEnv] of [
  [undefined, true], ['', true], [undefined, false, 'development'],
  ['TrUe', true], ['1', true], ['YeS', true],
  ['false', false], ['0', false], ['nO', false],
]) {
  test(`COOKIE_SECURE=${JSON.stringify(value)} in ${nodeEnv ?? 'production'} sets Secure=${secure}`, async t => {
    const server = start(t, value, nodeEnv);
    const { url } = await server.outcome;
    assert.ok(url, server.stderr());
    assert.equal(/;\s*Secure(?:;|$)/i.test(await setup(url)), secure);
  });
}

test('invalid and missing stored signup modes require an invite and warn the owner', async t => {
  const server = start(t);
  const { url } = await server.outcome;
  assert.ok(url, server.stderr());
  const guest = client(url);
  assert.equal((await guest.call('/api/auth/state')).body.setup, true);
  const owner = client(url);
  owner.cookie = (await setup(url)).split(';')[0];
  assert.equal((await owner.call('/api/admin/state')).body.mode, 'invite');
  const status = async () => {
    const response = await owner.call('/api/admin/server-status');
    assert.equal(response.status, 200);
    return response.body.warnings;
  };
  assert.ok(!(await status()).includes('signupModeInvalid'));
  const { form } = (await guest.call('/api/auth/state')).body;
  assert.ok(form);
  await delay(3100);

  const db = new DatabaseSync(join(server.dir, 'planner.db'));
  try {
    db.prepare("UPDATE meta SET value = ? WHERE key = 'signups'").run('bogus');
    const register = () => guest.call('/api/auth/register', {
      email: 'guest@example.test', password: 'Another-Test-Password!7', form,
    });
    assert.deepEqual(await register(), { status: 403, body: { error: 'invite-invalid' } });
    assert.ok((await status()).includes('signupModeInvalid'));

    db.prepare("DELETE FROM meta WHERE key = 'signups'").run();
    assert.deepEqual(await register(), { status: 403, body: { error: 'invite-invalid' } });
    assert.ok((await status()).includes('signupModeInvalid'));
    assert.match(server.stderr(), /stored signup mode is invalid.*invite-only/i);
    assert.match(server.stderr(), /stored signup mode is missing.*invite-only/i);

    assert.equal((await owner.call('/api/admin/state', { mode: 'open' }, 'PUT')).body.mode, 'open');
    assert.ok(!(await status()).includes('signupModeInvalid'));
  } finally {
    db.close();
  }
});
