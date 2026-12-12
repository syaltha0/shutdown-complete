import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Hono } from 'hono';
import { openDb } from '../src/db.mjs';
import { teamRoutes } from '../src/teams.mjs';

test('team history records committed membership changes, stays private and expires with the team', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'team-history-'));
  const file = join(dir, 'planner.db');
  const db = openDb(file);
  const inspect = new DatabaseSync(file, { readOnly: true });
  t.after(() => {
    inspect.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const app = new Hono();
  const accounts = new Map();
  function account(name) {
    const user = db.users.create({ email: `${name}@example.test`, name, password: '' });
    const session = { id: `session-${name}` };
    db.sessions.create({
      ...session, tokenHash: `hash-${name}`, userId: user.id,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), ua: '', ip: '',
    });
    const result = { user, session };
    accounts.set(user.id, result);
    return user;
  }
  const owner = account('Owner');
  const member = account('Member');
  const successor = account('Successor');
  const outsider = account('Outsider');
  for (const person of [member, successor, outsider]) {
    db.social.ask(owner.id, person.id);
    db.social.accept(person.id, owner.id);
  }
  db.social.ask(successor.id, member.id);
  db.social.accept(member.id, successor.id);

  const parsing = Promise.withResolvers();
  const parsed = Promise.withResolvers();
  app.use('*', async (c, next) => {
    c.set('me', accounts.get(c.req.header('test-account')));
    await next();
  });
  teamRoutes(app, {
    db, uid: (c) => c.get('me').user.id,
    fail: (c, error, status = 400) => c.json({ error }, status),
    body: (c) => {
      if (!c.req.header('hold-body')) return c.req.json();
      parsing.resolve();
      return parsed.promise;
    },
    limited: () => false,
  });
  async function call(user, path, { status = 200, method = 'GET', value } = {}) {
    const response = await app.request(path, {
      method, headers: { 'test-account': user.id }, body: value && JSON.stringify(value),
    });
    assert.equal(response.status, status, `${method} ${path}`);
    return response.json();
  }

  const { id } = await call(owner, '/api/teams', { method: 'POST', value: { name: 'Private project', description: 'Private planner notes' } });
  const path = `/api/teams/${id}`;
  const members = `${path}/members`;
  const history = (viewer = owner, status = 200) => call(viewer, `${path}/history`, { status });
  const add = (actor, subject, status) => call(actor, members, { method: 'POST', value: { id: subject.id }, status });
  const drop = (actor, subject, status) => call(actor, `${members}/${subject.id}`, { method: 'DELETE', status });
  const storedCount = () => inspect.prepare('SELECT count(*) AS n FROM team_history WHERE team_id = ?').get(id).n;
  const denial = { error: 'not-the-owner' };
  const expected = [];
  function event(action, actor, subject = actor) {
    expected.unshift({ action, actorId: actor.id, actorName: actor.name, subjectId: subject.id, subjectName: subject.name });
  }
  async function check(viewer = owner) {
    const entries = await history(viewer);
    assert.deepEqual(entries.map(({ id, at, ...fields }) => {
      assert.ok(Number.isInteger(id));
      assert.equal(new Date(at).toISOString(), at);
      return fields;
    }), expected);
    return entries;
  }

  event('project-created', owner);
  await check();
  await add(owner, member);
  event('member-added', owner, member);
  await add(owner, member);
  assert.deepEqual(await add(member, outsider, 404), denial);
  assert.deepEqual(await history(member, 404), denial);
  assert.deepEqual(await history(outsider, 404), denial);
  await check();
  await drop(owner, member);
  event('member-removed', owner, member);
  await drop(owner, member);
  assert.deepEqual(await history(member, 404), denial);
  await check();
  await add(owner, member);
  event('member-added', owner, member);
  await drop(member, member);
  event('member-left', member);
  assert.deepEqual(await history(member, 404), denial);

  const doc = db.teams.doc(id);
  db.teams.put(id, {
    ...doc.value, boards: [{ id: 'board', name: 'Board', lists: [{ id: 'list', name: 'List', cards: [
      { id: 'card', title: 'Private card text', created: '2026-12-12' },
    ] }] }],
  }, doc.version);
  await add(owner, successor);
  event('member-added', owner, successor);
  const pending = app.request(members, { method: 'POST', headers: { 'test-account': owner.id, 'hold-body': '1' } });
  await parsing.promise;
  db.users.remove(owner.id);
  event('ownership-transferred', owner, successor);
  parsed.resolve({ id: outsider.id });
  assert.equal((await pending).status, 404);
  assert.deepEqual(await history(owner, 404), denial);
  assert.doesNotMatch(JSON.stringify(await check(successor)), /Private project|Private planner notes|Private card text/);

  for (let i = 0; i < 26; i++) {
    await add(successor, member);
    event('member-added', successor, member);
    await drop(successor, member);
    event('member-removed', successor, member);
  }
  expected.length = 50;
  await check(successor);
  assert.equal(storedCount(), 50);
  await call(successor, path, { method: 'DELETE' });
  assert.deepEqual(await history(successor, 404), denial);
  assert.equal(storedCount(), 0);
});

test('an administrator deleting an owner is named as the actor of the transfer and removal', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'team-history-admin-'));
  const db = openDb(join(dir, 'planner.db'));
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const user = (name, isAdmin = false) => db.users.create({ email: `${name}@example.test`, name, password: '', isAdmin });
  const admin = user('Admin', true), owner = user('Owner'), next = user('Next'), other = user('Other');
  const owned = db.teams.create(owner.id, { name: 'Owned', boards: [] });
  db.teams.add(owned, next.id);
  const joined = db.teams.create(other.id, { name: 'Joined', boards: [] });
  db.teams.add(joined, owner.id);
  db.users.remove(owner.id, admin.id);
  const rows = (team, viewer) => db.teams.history(team, viewer).map((r) => [r.action, r.actor_name ?? r.actorName, r.subject_name ?? r.subjectName]);
  assert.ok(rows(owned, next.id).some(([a, by, who]) => a === 'ownership-transferred' && by === 'Admin' && who === 'Next'), JSON.stringify(rows(owned, next.id)));
  assert.ok(rows(joined, other.id).some(([a, by, who]) => a === 'member-removed' && by === 'Admin' && who === 'Owner'), JSON.stringify(rows(joined, other.id)));
});
