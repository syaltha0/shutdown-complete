import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../server/src/migrate-sql.mjs';

export const range = '/api/docs?from=day:2016-01-01&to=day:2025-12-31';
export const queries = ['sisli calisma', 'Iİıi', 'alışMA', 'sisli absent'];
export const history = (q, limit = 50) => '/api/search?' + new URLSearchParams({ q, limit });

export async function withHistoryFixture(run, root = resolve(import.meta.dirname, '../..')) {
  const dir = mkdtempSync(join(tmpdir(), 'history-scale-'));
  const file = join(dir, 'planner.db');
  let proc;
  try {
    const data = new DatabaseSync(file);
    const cookies = ['a', 'b'].map(() => randomBytes(32).toString('base64url'));
    const stamp = '2025-12-31T00:00:00.000Z';
    let plans;
    try {
      migrate(data);
      const user = data.prepare('INSERT INTO users (id, email, name, password, created_at) VALUES (?, ?, ?, ?, ?)');
      const session = data.prepare('INSERT INTO user_sessions (id, token_hash, user_id, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
      const doc = data.prepare('INSERT INTO user_docs (user_id, key, value, version, updated_at, fmt) VALUES (?, ?, ?, 1, ?, 1)');
      const put = (id, key, value) => doc.run(id, key, JSON.stringify(value), stamp);
      data.exec('BEGIN');
      for (const [i, id] of ['a', 'b'].entries()) {
        user.run(id, id + '@example.test', id, 'unused', stamp);
        const now = new Date().toISOString();
        session.run(id, createHash('sha256').update(cookies[i]).digest('hex'), id, now, now, new Date(Date.now() + 3600_000).toISOString());
      }
      const variants = ['ŞİŞLİ çalışma', 'şışlı ÇALIŞMA', 'S\u0327is\u0327li c\u0327alıs\u0327ma'];
      for (let i = 0; i < 3653; i++) {
        const date = new Date(Date.UTC(2016, 0, 1 + i)).toISOString().slice(0, 10);
        put('a', 'day:' + date, { notes: 'Day ' + i + ' ' + variants[i % variants.length] });
        if (i % 30 === 0) put('b', 'day:' + date, { notes: 'Foreign account ' + variants[0] });
      }
      put('a', 'inbox', { items: Array.from({ length: 5000 }, (_, i) => ({
        id: String(i), text: 'Task ' + i + ' ' + variants[i % variants.length],
        notes: 'Iİıi ' + '🙂'.repeat(i % 90), due: i % 3 ? '2025-12-31' : '2025-12-01',
      })) });
      for (const key of ['week:2026-W01', 'month:2026-01', 'quarter:2026-Q1', 'year:2026']) put('a', key, { notes: variants[0] });
      put('b', 'day:2025-12-31', { notes: 'Foreign account sentinel' });
      data.exec('COMMIT');
      const explain = (sql, ...args) => data.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(row => row.detail);
      const bounds = ['a', 'day:2016-01-01', 'day:2025-12-31'];
      const from = 'FROM user_docs WHERE user_id = ? AND key >= ? AND key <= ? ORDER BY key';
      plans = {
        rangeBefore: explain('SELECT key, value, version, updated_at, fmt ' + from, ...bounds),
        rangeAfter: explain('SELECT json_group_array(json_array(key, value, fmt, version, updated_at)) FROM (SELECT key, value, fmt, version, updated_at ' + from + ')', ...bounds),
        search: explain('SELECT key, value, version, updated_at, fmt FROM user_docs WHERE user_id = ? ORDER BY key', 'a'),
      };
    } finally {
      data.close();
    }
    proc = spawn(process.execPath, ['server/src/index.mjs'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'no-client'), SMTP_URL: '', APP_URL: '', NODE_ENV: 'development' },
    });
    let output = '';
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 10_000);
      proc.stderr.on('data', chunk => { output += chunk; });
      proc.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/listening on :(\d+)/);
        if (match) { clearTimeout(timeout); resolve(match[1]); }
      });
      proc.once('error', error => { clearTimeout(timeout); reject(error); });
      proc.once('exit', () => { clearTimeout(timeout); reject(new Error(output)); });
    });
    async function request(path, account = 0) {
      const start = performance.now();
      const r = await fetch('http://127.0.0.1:' + port + path, { headers: { cookie: 'sc_session=' + cookies[account] } });
      const body = Buffer.from(await r.arrayBuffer());
      assert.equal(r.status, 200, body.length < 500 ? body.toString() : path);
      return { body, ms: performance.now() - start };
    }
    await run(request, plans);
  } finally {
    if (proc?.exitCode === null && proc.pid) {
      const exited = once(proc, 'exit');
      proc.kill();
      await exited;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
