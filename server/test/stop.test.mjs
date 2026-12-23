// Stopping: running requests finish, the database is closed, the exit code is clean; and start-up problems are named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { listenProblem, stopOnSignal } from '../src/stop.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port)));
function setup(handler, graceMs) {
  const server = createServer(handler), calls = [];
  const ended = new Promise((ok) => { setup.exit = (code) => { calls.push(`exit ${code}`); ok(code); }; });
  const stop = stopOnSignal({ server, close: () => calls.push('close'), log: () => {}, exit: setup.exit, graceMs });
  test.after(() => { process.off('SIGTERM', stop); process.off('SIGINT', stop); });
  return { server, stop, calls, ended };
}

test('a running request finishes before the database closes', async () => {
  let release;
  const { server, stop, calls, ended } = setup((_, res) => { release = () => { calls.push('answered'); res.end('ok'); }; }, 5000);
  const port = await listen(server);
  const answer = fetch(`http://127.0.0.1:${port}`).then((r) => r.text());
  while (!release) await new Promise((r) => setTimeout(r, 10));
  stop('SIGTERM');
  await assert.rejects(fetch(`http://127.0.0.1:${port}`), 'no new connection is taken');
  release();
  assert.equal(await answer, 'ok');
  server.closeIdleConnections();
  assert.equal(await ended, 0);
  assert.deepEqual(calls, ['answered', 'close', 'exit 0']);
});

test('a request that never ends does not hold the server past the grace period', async () => {
  let seen;
  const { server, stop, calls, ended } = setup(() => { seen = true; }, 60);
  const port = await listen(server);
  const answer = fetch(`http://127.0.0.1:${port}`).catch(() => 'cut');
  while (!seen) await new Promise((r) => setTimeout(r, 10));
  stop('SIGTERM');
  assert.equal(await ended, 0);
  assert.equal(await answer, 'cut');
  assert.deepEqual(calls, ['close', 'exit 0']);
});

const start = (dir, env, cwd = ROOT) => {
  const child = spawn(process.execPath, [join(ROOT, 'server/src/index.mjs')], {
    cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', DATA_DIR: dir, NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', BACKUP_HOUR: '-1', ...env },
  });
  let log = '';
  const says = (text) => new Promise((ok, no) => { const look = (d) => { log += d; if (log.includes(text)) ok(log); }; child.stdout.on('data', look); child.stderr.on('data', look); child.once('exit', () => (log.includes(text) ? ok(log) : no(new Error(log)))); });
  return { child, says, exited: new Promise((ok) => child.once('exit', ok)) };
};

test('a taken port is named and ends with an error code', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-stop-')), busy = createServer(), port = await listen(busy);
  try {
    const run = start(dir, { PORT: String(port), STATIC_DIR: '' });
    await run.says(`Port ${port} is already in use`);
    assert.equal(await run.exited, 1);
  } finally { busy.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  assert.match(listenProblem({ code: 'EACCES' }, { port: 80, host: '0.0.0.0' }), /above 1024/);
});

test('the built client is found from any working directory, and a missing one is said', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-stop-'));
  try {
    const none = start(dir, { PORT: '0', STATIC_DIR: join(dir, 'none') });
    await none.says('npm run build'); none.child.kill(); await none.exited;
    if (!existsSync(join(ROOT, 'client/dist/index.html'))) return; // only checked when the client is built
    const run = start(dir, { PORT: '0', STATIC_DIR: '' }, dir); // started elsewhere, as `npm start` does
    const port = (await run.says('listening on')).match(/listening on :(\d+)/)[1];
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(page.status, 200); assert.match(await page.text(), /<div id="root">/);
    run.child.kill(); await run.exited;
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
