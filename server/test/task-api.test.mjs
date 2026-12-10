import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { client } from '../../tools/lib/server.mjs';
import { sha256 } from '../src/auth.mjs';
import { taskIcs } from '../src/vtodo.mjs';

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../../client/src/lib/tasks.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false,
});
globalThis.document ??= { documentElement: {} };
const { sortTasks } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const ownerEmail = 'owner@example.test';
const memberEmail = 'member@example.test';

async function start(t, appUrl = 'https://planner.example.test:8443') {
  const dir = mkdtempSync(join(tmpdir(), 'task-api-'));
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
  const setup = await api.call('/api/auth/setup', { email: ownerEmail, name: 'Owner', password: 'Password1!' });
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  return { url, dir, api, appUrl };
}

async function rawReq(baseUrl, path, { method = 'GET', headers = {}, body = null } = {}) {
  const payload = body === null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
  const h = { ...headers };
  if (payload !== null) {
    if (!h['content-type']) h['content-type'] = 'application/json';
    h['content-length'] = Buffer.byteLength(payload);
  }
  const res = await new Promise((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, { method, headers: h }, resolve);
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
  let text = '';
  for await (const chunk of res) text += chunk;
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.statusCode, text, body: json };
}

test('Scoped task API (/api/v1/tasks)', { timeout: 30_000 }, async (t) => {
  const server = await start(t);
  const originHeaders = { origin: server.appUrl };

  // 1. Create tokens (shown once, hash stored)
  const capRes = await rawReq(server.url, '/api/account/api-tokens', {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { name: 'Quick capture', scope: 'capture' },
  });
  assert.equal(capRes.status, 201, capRes.text);
  const captureToken = capRes.body.token;
  assert.ok(captureToken && captureToken.startsWith('sc_'));
  assert.equal(capRes.body.tokens.length, 1);
  assert.equal(capRes.body.tokens[0].name, 'Quick capture');
  assert.equal(capRes.body.tokens[0].scope, 'capture');
  assert.equal(capRes.body.tokens[0].token, undefined);
  assert.equal(capRes.body.tokens[0].hash, undefined);

  const readRes = await rawReq(server.url, '/api/account/api-tokens', {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { name: 'Daily digest', scope: 'read' },
  });
  assert.equal(readRes.status, 201, readRes.text);
  const readToken = readRes.body.token;
  assert.ok(readToken && readToken.startsWith('sc_'));

  // Verify token is stored only as SHA-256 hash in SQLite and not returned on GET
  const listRes = await rawReq(server.url, '/api/account/api-tokens', {
    headers: { cookie: server.api.cookie },
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.tokens.length, 2);
  assert.ok(!listRes.text.includes(captureToken));
  assert.ok(!listRes.text.includes(readToken));

  const roDb = new DatabaseSync(join(server.dir, 'planner.db'), { readOnly: true });
  const rows = roDb.prepare('SELECT id, name, scope, hash FROM api_tokens').all();
  roDb.close();
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.scope === 'capture').hash, sha256(captureToken));
  assert.equal(rows.find((r) => r.scope === 'read').hash, sha256(readToken));

  // 2. Capture creates an inbox task visible via normal doc GET (and is exempt from Origin check with Bearer)
  const created1 = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}`, origin: 'https://automation.external.test' },
    body: { text: 'Buy milk', list: 'Errands', due: '2026-12-15', priority: 1, tags: ['home', 'shop'] },
  });
  assert.equal(created1.status, 201, created1.text);
  assert.ok(created1.body.id);

  const created2 = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'Call dentist' },
  });
  assert.equal(created2.status, 201, created2.text);

  // Normal doc GET sees both tasks in inbox
  const inboxDoc = await rawReq(server.url, '/api/doc/inbox', {
    headers: { cookie: server.api.cookie },
  });
  assert.equal(inboxDoc.status, 200, inboxDoc.text);
  assert.equal(inboxDoc.body.value.items.length, 2);
  const milk = inboxDoc.body.value.items.find((i) => i.id === created1.body.id);
  assert.equal(milk.text, 'Buy milk');
  assert.equal(milk.due, '2026-12-15');
  assert.equal(milk.priority, 1);
  assert.deepEqual(milk.tags, ['home', 'shop']);
  assert.equal(milk.done, false);
  assert.equal(inboxDoc.body.value.lists.find((l) => l.id === milk.list)?.name, 'Errands');
  assert.equal(milk.created, new Date(milk.created).toISOString());
  assert.equal(Object.hasOwn(milk, 'createdAt'), false);
  const older = { id: 'older', text: 'Older task', created: '2000-01-01T00:00:00.000Z' };
  assert.deepEqual(sortTasks([older, milk], 'created').map((item) => item.id), [milk.id, older.id]);
  const stamp = milk.created.slice(0, 19).replace(/[-:]/g, '') + 'Z';
  assert.ok(taskIcs(milk).includes(`\r\nCREATED:${stamp}\r\n`));

  // 3. Read lists open tasks and supports ?list= and ?due= filters
  const readAll = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${readToken}` },
  });
  assert.equal(readAll.status, 200, readAll.text);
  assert.equal(readAll.body.tasks.length, 2);
  const readMilk = readAll.body.tasks.find((x) => x.id === created1.body.id);
  assert.deepEqual(readMilk, {
    id: created1.body.id, text: 'Buy milk', list: 'Errands', due: '2026-12-15', priority: 1, tags: ['home', 'shop'], done: false,
  });

  const byList = await rawReq(server.url, '/api/v1/tasks?list=Errands', {
    headers: { authorization: `Bearer ${readToken}` },
  });
  assert.equal(byList.status, 200);
  assert.equal(byList.body.tasks.length, 1);
  assert.equal(byList.body.tasks[0].id, created1.body.id);

  const byDue = await rawReq(server.url, '/api/v1/tasks?due=2026-12-15', {
    headers: { authorization: `Bearer ${readToken}` },
  });
  assert.equal(byDue.status, 200);
  assert.equal(byDue.body.tasks.length, 1);
  assert.equal(byDue.body.tasks[0].id, created1.body.id);

  // 4. Wrong scope -> 403
  const capRead = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${captureToken}` },
  });
  assert.equal(capRead.status, 403);

  const readWrite = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${readToken}` },
    body: { text: 'Should fail' },
  });
  assert.equal(readWrite.status, 403);

  // 5. Cookie-only request to /api/v1 -> 401
  const cookieOnly = await rawReq(server.url, '/api/v1/tasks', {
    headers: { cookie: server.api.cookie },
  });
  assert.equal(cookieOnly.status, 401);

  // 6. Browser cross-site request without bearer still blocked elsewhere
  const crossSiteOther = await rawReq(server.url, '/api/account', {
    method: 'PATCH',
    headers: { cookie: server.api.cookie, origin: 'https://evil.example.test', authorization: `Bearer ${captureToken}` },
    body: { name: 'Hacked' },
  });
  assert.equal(crossSiteOther.status, 403);
  assert.deepEqual(crossSiteOther.body, { error: 'origin' });

  // 7. Invalid payloads -> 400
  const emptyText = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: '   ' },
  });
  assert.equal(emptyText.status, 400);

  const longText = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'a'.repeat(501) },
  });
  assert.equal(longText.status, 400);

  const badDue = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'Bad date', due: '2026-02-30' },
  });
  assert.equal(badDue.status, 400);

  const badPriority = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'Bad priority', priority: 3 },
  });
  assert.equal(badPriority.status, 400);

  const legacyTimestamp = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'Client-supplied timestamp', createdAt: older.created },
  });
  assert.equal(legacyTimestamp.status, 400);

  // 8. Oversize payload (> 16 KB) -> 413
  const oversize = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: JSON.stringify({ text: 'ok', pad: 'x'.repeat(17 * 1024) }),
  });
  assert.equal(oversize.status, 413);

  // 9. Unknown & revoked token -> 401
  const unknown = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: 'Bearer sc_doesnotexist' },
  });
  assert.equal(unknown.status, 401);

  const capId = capRes.body.tokens[0].id;
  const delRes = await rawReq(server.url, `/api/account/api-tokens/${capId}`, {
    method: 'DELETE',
    headers: { ...originHeaders, cookie: server.api.cookie },
  });
  assert.equal(delRes.status, 200);
  const afterRevoke = await rawReq(server.url, '/api/v1/tasks', {
    method: 'POST',
    headers: { authorization: `Bearer ${captureToken}` },
    body: { text: 'After revoke' },
  });
  assert.equal(afterRevoke.status, 401);

  // 10. Suspended account's token -> 401
  const invRes = await rawReq(server.url, '/api/admin/invites', {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { uses: 1 },
  });
  assert.equal(invRes.status, 200, invRes.text);
  const inviteToken = new URL(invRes.body.link).searchParams.get('invite');
  const memberApi = client(server.url);
  const state = await memberApi.call('/api/auth/state');
  await new Promise((r) => setTimeout(r, 3100));
  const reg = await memberApi.call('/api/auth/register', {
    email: memberEmail, name: 'Member', password: 'Password1!', invite: inviteToken, form: state.body.form,
  });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  const memberTokRes = await rawReq(server.url, '/api/account/api-tokens', {
    method: 'POST',
    headers: { ...originHeaders, cookie: memberApi.cookie },
    body: { name: 'Member read', scope: 'read' },
  });
  assert.equal(memberTokRes.status, 201, memberTokRes.text);
  const memberToken = memberTokRes.body.token;
  const okBeforeSuspend = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(okBeforeSuspend.status, 200);

  const adminState = await rawReq(server.url, '/api/admin/state', {
    headers: { cookie: server.api.cookie },
  });
  const memberUser = adminState.body.users.find((u) => u.email === memberEmail);
  assert.ok(memberUser);
  const suspendRes = await rawReq(server.url, `/api/admin/users/${memberUser.id}/suspend`, {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { suspended: true },
  });
  assert.equal(suspendRes.status, 200, suspendRes.text);

  const afterSuspend = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(afterSuspend.status, 401);

  // 11. Per-token rate limit (60/min) -> 429
  let hit429 = false;
  for (let i = 0; i < 65; i++) {
    const r = await rawReq(server.url, '/api/v1/tasks', {
      headers: { authorization: `Bearer ${readToken}` },
    });
    if (r.status === 429) { hit429 = true; break; }
    assert.equal(r.status, 200);
  }
  assert.ok(hit429, 'expected 429 after 60 requests in a minute');

  // 12. Changing your password revokes your own tokens.
  const newPassword = 'Fjord!Quartz57-Hammock';
  const change = await rawReq(server.url, '/api/account/password', {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { current: 'Password1!', password: newPassword },
  });
  assert.equal(change.status, 200, change.text);
  const afterChange = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${readToken}` },
  });
  assert.equal(afterChange.status, 401);

  // 13. The strong password policy gates members' existing tokens.
  const resume = await rawReq(server.url, `/api/admin/users/${memberUser.id}/resume`, {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: {},
  });
  assert.equal(resume.status, 200, resume.text);
  const afterResume = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(afterResume.status, 200);
  const policy = await rawReq(server.url, '/api/admin/password-policy', {
    method: 'PUT',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: { policy: 'strong', current: newPassword },
  });
  assert.equal(policy.status, 200, policy.text);
  const gated = await rawReq(server.url, '/api/v1/tasks', {
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(gated.status, 401);

  // 14. An admin-forced reset removes the gated tokens permanently.
  const reset = await rawReq(server.url, `/api/admin/users/${memberUser.id}/reset-password`, {
    method: 'POST',
    headers: { ...originHeaders, cookie: server.api.cookie },
    body: {},
  });
  assert.equal(reset.status, 200, reset.text);
  const tokensDb = new DatabaseSync(join(server.dir, 'planner.db'), { readOnly: true });
  try {
    assert.equal(tokensDb.prepare('SELECT COUNT(*) AS count FROM api_tokens WHERE user_id = ?').get(memberUser.id).count, 0);
  } finally {
    tokensDb.close();
  }
});
