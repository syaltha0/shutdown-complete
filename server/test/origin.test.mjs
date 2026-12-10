import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { client } from '../../tools/lib/server.mjs';
import { DEFAULT_LIST } from '../src/vtodo.mjs';

const email = 'owner@origin.test';

async function start(t, appUrl) {
  const dir = mkdtempSync(join(tmpdir(), 'write-origin-'));
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: appUrl, COOKIE_SECURE: 'false', BACKUP_HOUR: '-1' },
  });
  const closed = once(child, 'close');
  t.after(async () => {
    child.kill();
    await closed;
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
  const api = client(url);
  const setup = await api.call('/api/auth/setup', { email, password: 'Polar-Drift-Canvas-97' });
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  return { url, api };
}

async function assertWrite(server, headers, allowed, method = 'PATCH') {
  const body = JSON.stringify({ name: 'Updated owner' });
  const res = await new Promise((resolve, reject) => {
    const req = request(`${server.url}/api/account`, {
      method,
      headers: { ...headers, cookie: server.api.cookie, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, resolve);
    req.on('error', reject);
    req.end(body);
  });
  let response = '';
  for await (const chunk of res) response += chunk;
  assert.equal(res.statusCode, allowed ? 200 : 403, response);
  if (!allowed) assert.deepEqual(JSON.parse(response), { error: 'origin' });
}

test('API writes check the configured origin and fall back to Fetch Metadata', { timeout: 15_000 }, async (t) => {
  const origin = 'https://planner.example.test:8443';
  const server = await start(t, origin);

  await t.test('Origin takes precedence over Fetch Metadata', async () => {
    await assertWrite(server, { origin }, true);
    await assertWrite(server, { origin, 'sec-fetch-site': 'same-site' }, true);
    await assertWrite(server, { origin: 'https://other.example.test:8443', 'sec-fetch-site': 'same-origin' }, false);
    await assertWrite(server, { origin: 'http://planner.example.test:8443', 'x-forwarded-host': 'planner.example.test:8443' }, false);
    await assertWrite(server, { origin: 'https://planner.example.test:9443', 'x-forwarded-host': 'planner.example.test:9443' }, false);
    await assertWrite(server, { origin: server.url }, false);
    await assertWrite(server, { origin: 'null' }, false);
    await assertWrite(server, { origin: '' }, false);
  });

  await t.test('Fetch Metadata applies to POST, PUT, PATCH and DELETE without Origin', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const site of ['cross-site', 'same-site']) {
        await assertWrite(server, { 'sec-fetch-site': site }, false, method);
      }
    }
    await assertWrite(server, { 'sec-fetch-site': 'same-origin' }, true);
    await assertWrite(server, { 'sec-fetch-site': 'none' }, true);
    await assertWrite(server, {}, true);
  });

  await t.test('CalDAV accepts a Basic-auth PUT under its own policy', async () => {
    const key = await server.api.call('/api/account/app-passwords', { name: 'CalDAV test' });
    assert.equal(key.status, 200);
    const account = await server.api.call('/api/account');
    assert.equal(account.status, 200);
    const res = await fetch(`${server.url}/dav/calendars/${account.body.id}/${DEFAULT_LIST}/origin-test.ics`, {
      method: 'PUT',
      headers: {
        authorization: `Basic ${Buffer.from(`${email}:${key.body.password}`).toString('base64')}`,
        'content-type': 'text/calendar',
        'sec-fetch-site': 'cross-site',
      },
      body: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO', 'UID:origin-test', 'SUMMARY:Origin test', 'END:VTODO', 'END:VCALENDAR'].join('\r\n'),
    });
    assert.equal(res.status, 201, await res.text());
  });
});

test('Without APP_URL, API writes use the direct or trusted proxy origin', { timeout: 15_000 }, async (t) => {
  const server = await start(t, '');
  await assertWrite(server, { origin: server.url }, true);
  await assertWrite(server, { origin: 'http://localhost:5173', host: 'localhost:5173' }, true);
  // a proxy that ends TLS without X-Forwarded-Proto: same host, https Origin, plain http upstream
  await assertWrite(server, { origin: server.url.replace('http:', 'https:') }, true);
  await assertWrite(server, { origin: 'https://planner.example.test', host: 'planner.example.test' }, true);
  await assertWrite(server, { origin: 'https://evil.example.test', host: 'planner.example.test' }, false);
  await assertWrite(server, { origin: 'https://planner.example.test:9443', host: 'planner.example.test' }, false);
  // a chain of proxies sends comma-separated lists; the first entry counts
  await assertWrite(server, {
    origin: 'https://planner.example.test', 'x-forwarded-host': 'planner.example.test, inner.local', 'x-forwarded-proto': 'https, http',
  }, true);
  await assertWrite(server, {
    origin: 'https://planner.example.test:8443',
    'x-forwarded-host': 'planner.example.test:8443',
    'x-forwarded-proto': 'https',
  }, true);
});
