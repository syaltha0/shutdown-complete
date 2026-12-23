import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { openDb } from '../src/db.mjs';
import { authRoutes } from '../src/routes/auth.mjs';

test('first-account setup can be retried if legacy data cannot be transferred', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sc-setup-test-'));
  const file = join(dir, 'planner.db');
  const legacy = new DatabaseSync(file);
  legacy.exec(`CREATE TABLE docs (key TEXT PRIMARY KEY, value TEXT, version INTEGER, updated_at TEXT);
    INSERT INTO docs VALUES ('week:2026-W50', '{"notes":"Legacy plan"}', 2, '2026-12-10');`);
  legacy.close();
  const db = openDb(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const claimLegacy = db.claimLegacy;
  db.claimLegacy = () => { throw new Error('Simulated database write failure'); };
  const app = new Hono();
  app.onError((_error, c) => c.json({ error: 'test-database-error' }, 500));
  authRoutes(app, {
    db, body: (c) => c.req.json(), fail: (c, error, status) => c.json({ error }, status),
    startSession: () => {}, lang: () => 'en', weakness: () => null, MODES: new Set(['open']),
    auditRequests: (_c, next) => next(),
  });
  const setup = () => app.request('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ email: 'owner@example.test', password: 'Example-planner-password', signupMode: 'open' }),
  });

  assert.equal((await setup()).status, 500);
  assert.equal(db.users.count(), 0);
  assert.equal(db.meta.get('signups'), null);

  db.claimLegacy = claimLegacy;
  const result = await setup();
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, claimed: 1 });
  assert.equal(db.users.count(), 1);
  assert.equal(db.meta.get('signups'), 'open');
  const owner = db.users.byEmail('owner@example.test');
  assert.equal(db.docs.get(owner.id, 'week:2026-W50').value.notes, 'Legacy plan');
  assert.equal((await setup()).status, 409);
});
