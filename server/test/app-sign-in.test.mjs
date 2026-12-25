import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { client, startServer } from '../../tools/lib/server.mjs';

const hash = (v) => createHash('sha256').update(v).digest('base64url');

test('the app signs in with a code only its own secret fits, once', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const web = client(srv.url);
  await web.call('/api/auth/setup', { email: 'robin@example.test', password: 'Example-planner-1', signupMode: 'closed', lang: 'en' });
  const post = (path, data, cookie) => fetch(srv.url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(data) });
  const verifier = 'a'.repeat(43), code = async () => (await (await post('/api/auth/app-code', { challenge: hash(verifier) }, web.cookie)).json()).code;

  assert.equal((await post('/api/auth/app-code', { challenge: hash(verifier) })).status, 401, 'signed out: no code');
  assert.equal((await post('/api/auth/app-code', { challenge: 'short' }, web.cookie)).status, 400);
  assert.equal((await post('/api/auth/app-code/exchange', { code: await code(), verifier: 'b'.repeat(43) })).status, 410, 'another secret');
  const good = await code(), res = await post('/api/auth/app-code/exchange', { code: good, verifier });
  assert.equal(res.status, 200);
  const session = res.headers.get('set-cookie').split(';')[0];
  assert.equal((await (await fetch(srv.url + '/api/auth/state', { headers: { cookie: session } })).json()).user.email, 'robin@example.test');
  assert.equal((await post('/api/auth/app-code/exchange', { code: good, verifier })).status, 410, 'used up');
});
