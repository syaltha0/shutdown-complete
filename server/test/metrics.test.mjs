import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { metrics } from '../src/metrics.mjs';

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

async function start(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'metrics-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1', METRICS_TOKEN: '', ...env },
  });
  const exited = new Promise((r) => child.once('exit', r));
  t.after(async () => { if (child.exitCode === null) child.kill(); await exited; rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  return url;
}

test('/api/metrics does not exist unless METRICS_TOKEN is set', async (t) => {
  const url = await start(t);
  assert.equal((await fetch(`${url}/api/metrics`)).status, 404);
  assert.equal((await fetch(`${url}/api/metrics`, { headers: { authorization: 'Bearer anything' } })).status, 404);
});

test('/api/metrics needs the token and reports only installation totals', async (t) => {
  const url = await start(t, { METRICS_TOKEN: 'scrape-me-0123456789abcdef' });
  assert.equal((await fetch(`${url}/api/metrics`)).status, 401);
  assert.equal((await fetch(`${url}/api/metrics`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  await fetch(`${url}/api/health`);
  await fetch(`${url}/api/does-not-exist`);
  const res = await fetch(`${url}/api/metrics`, { headers: { authorization: 'Bearer scrape-me-0123456789abcdef' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/plain; version=0\.0\.4/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  for (const name of ['shutdown_complete_info', 'shutdown_complete_up_seconds', 'shutdown_complete_accounts 0', 'shutdown_complete_database_bytes', 'shutdown_complete_backups', 'shutdown_complete_backup_last_attempt_ok -1', 'shutdown_complete_http_responses_total{class="2xx"}', 'shutdown_complete_http_responses_total{class="4xx"}']) {
    assert.ok(body.includes(name), `missing ${name}\n${body}`);
  }
  assert.ok(Number(/class="4xx"} (\d+)/.exec(body)[1]) >= 2, 'the 401s and the 404 are counted');
  assert.doesNotMatch(body, /@|127\.0\.0\.1|owner/i, 'no addresses or names');
});

test('metrics() renders NaN instead of failing when the database cannot be read', () => {
  const m = metrics({ token: 't', db: { users: { count: () => { throw new Error('locked'); } } }, backups: null, dbFile: '/nope', version: '1.2.3' });
  const out = m.render();
  assert.match(out, /shutdown_complete_accounts NaN/);
  assert.match(out, /shutdown_complete_info\{version="1\.2\.3"\} 1/);
});

test('a METRICS_TOKEN shorter than 24 characters keeps the endpoint off and says why', () => {
  const said = [];
  const m = metrics({ token: 'short', db: { users: { count: () => 0 } }, backups: null, dbFile: '/nope', version: '1', log: (x) => said.push(x) });
  let status = 0;
  m.route({ notFound: () => { status = 404; }, req: { header: () => 'Bearer short' } });
  assert.equal(status, 404);
  assert.match(said.join(' '), /shorter than 24/);
});
