import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { client } from '../../tools/lib/server.mjs';

const boot = `
  import nodemailer from 'nodemailer';
  const messages = [];
  const errors = [];
  nodemailer.createTransport = () => ({ sendMail: async (message) => { messages.push(message.text); } });
  console.error = (message) => errors.push(message);
  console.log = (message) => {
    const listening = /^Shutdown Complete listening on :(\\d+)/.exec(message);
    if (listening) process.send(Number(listening[1]));
  };
  process.on('message', () => process.send({ messages, errors }));
  await import('./server/src/index.mjs');
`;

async function responseFrom(child) {
  const signal = AbortSignal.timeout(10_000);
  const [message] = await Promise.race([
    once(child, 'message', { signal }),
    once(child, 'exit', { signal }).then(([code]) => { throw new Error(`Test server exited (${code})`); }),
  ]);
  return message;
}

async function start(t, appUrl) {
  const dataDir = mkdtempSync(join(tmpdir(), 'token-mail-'));
  const env = {
    ...process.env, APP_URL: appUrl, SMTP_URL: 'smtp://mail.test', NODE_ENV: 'development',
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir, STATIC_DIR: join(dataDir, 'unused'),
  };
  if (appUrl === undefined) delete env.APP_URL;
  const child = spawn(process.execPath, ['--input-type=module', '-e', boot], {
    env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    rmSync(dataDir, { recursive: true, force: true });
  });
  const port = await responseFrom(child);
  const api = client(`http://127.0.0.1:${port}`);
  const email = 'owner@example.test';
  const setup = await api.call('/api/auth/setup', { email, password: 'Example-Test-Password!', signupMode: 'open' });
  assert.equal(setup.status, 200);
  return {
    register: async () => {
      const guest = client(`http://127.0.0.1:${port}`);
      const { form } = (await guest.call('/api/auth/state')).body;
      await new Promise((resolve) => setTimeout(resolve, 3100));
      return guest.call('/api/auth/register', { email: 'new@example.test', password: 'Another-Test-Password!7', form });
    },
    forgot: (address = email) => new Promise((resolve, reject) => {
      const req = request(`http://127.0.0.1:${port}/api/auth/forgot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Host: 'other.example.test',
          'X-Forwarded-Host': 'proxy.example.test',
          'X-Forwarded-Proto': 'http',
        },
      }, async (res) => {
        try {
          let data = '';
          for await (const chunk of res) data += chunk;
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (error) { reject(error); }
      });
      req.on('error', reject);
      req.end(JSON.stringify({ email: address }));
    }),
    capture: () => {
      const result = responseFrom(child);
      child.send('capture');
      return result;
    },
  };
}

for (const origin of ['https://planner.example.test', 'http://localhost:3000']) {
  test(`password reset mail uses APP_URL ${origin} despite request host headers`, async (t) => {
    const server = await start(t, origin + '/');
    assert.deepEqual(await server.forgot(), { status: 200, body: { ok: true, mail: true } });
    const { messages, errors } = await server.capture();
    assert.equal(messages.length, 1);
    const link = messages[0].split('\n').find((line) => line.startsWith('http'));
    assert.equal(new URL(link).origin, origin);
    assert.equal(new URL(link).pathname, '/reset');
    assert.ok(new URL(link).searchParams.get('token'));
    assert.deepEqual(errors, []);
  });
}

for (const [label, appUrl] of [['missing', undefined], ['invalid', 'https://planner.example.test/path']]) {
  test(`password reset mail stays off with SMTP when APP_URL is ${label}`, async (t) => {
    const server = await start(t, appUrl);
    const known = await server.forgot();
    const unknown = await server.forgot('unknown@example.test');
    assert.deepEqual(known, { status: 200, body: { ok: true, mail: true } });
    assert.deepEqual(unknown, known);
    const { messages, errors } = await server.capture();
    assert.deepEqual(messages, []);
    assert.ok(errors.some((error) => /SMTP_URL.*APP_URL.*missing or invalid/.test(error)));
  });
}

test('sign-up with SMTP but no usable APP_URL is refused before an account is made', async (t) => {
  const server = await start(t, undefined);
  const first = await server.register();
  assert.deepEqual(first, { status: 503, body: { error: 'mail-setup' } });
  const { messages } = await server.capture();
  assert.deepEqual(messages, []);
});

test('an APP_URL with a path is reported as ignored at startup', async (t) => {
  const server = await start(t, 'https://planner.example.test/path');
  const { errors } = await server.capture();
  assert.ok(errors.some((error) => /\[config\] APP_URL/.test(error)));
});
