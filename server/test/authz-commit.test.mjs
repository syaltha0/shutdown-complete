import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { client } from '../../tools/lib/server.mjs';
import { openDb } from '../src/db.mjs';
import { hashPassword } from '../src/password.mjs';
import { Hono } from 'hono';
import { teamRoutes } from '../src/teams.mjs';
import { accountIntegrationRoutes } from '../src/routes/account.mjs';
import { adminRoutes } from '../src/routes/admin.mjs';
import { DatabaseSync } from 'node:sqlite';

const password = 'Polar-Drift-Canvas-97';

async function response(api, status, path, body, method) {
  const result = await api.call(path, body, method);
  assert.equal(result.status, status, `${method ?? ''} ${path}: ${JSON.stringify(result.body)}`);
  return result.body;
}

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'authz-commit-'));
  const child = spawn(process.execPath, ['server/src/index.mjs'], {
    cwd: join(import.meta.dirname, '../..'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STATIC_DIR: join(dir, 'unused'), NODE_ENV: 'development', SMTP_URL: '', APP_URL: '', COOKIE_SECURE: 'false', BACKUP_HOUR: '-1' },
  });
  const closed = once(child, 'close');
  t.after(async () => {
    child.kill();
    await closed;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  let errors = '';
  child.stderr.on('data', (data) => { errors += data; });
  const url = await Promise.race([
    new Promise((resolve) => {
      let output = '';
      const onData = (data) => {
        output += data;
        const port = output.match(/listening on :(\d+)/)?.[1];
        if (!port) return;
        child.stdout.off('data', onData);
        child.stdout.resume();
        resolve(`http://127.0.0.1:${port}`);
      };
      child.stdout.on('data', onData);
    }),
    closed.then(() => null),
  ]);
  assert.ok(url, errors);
  const admin = client(url);
  await response(admin, 200, '/api/auth/setup', { email: 'admin@authz.test', password });

  async function account(name) {
    const email = `${name.toLowerCase()}@authz.test`;
    const db = openDb(join(dir, 'planner.db'));
    let user;
    try {
      user = db.users.create({ email, name, password: hashPassword(password), verified: true });
    } finally {
      db.close();
    }
    const api = client(url);
    const login = () => response(api, 200, '/api/auth/login', { email, password });
    await login();
    return { api, id: user.id, email, login };
  }

  return { admin, account, anonymous: client(url), url, dir };
}

async function makeFriends(first, second) {
  await response(first.api, 200, '/api/friends', { email: second.email });
  await response(second.api, 200, `/api/friends/${first.id}/accept`, {});
}

test('JSON routes reject non-object bodies with a private client error', async (t) => {
  const { url } = await fixture(t);
  for (const body of ['null', '[]', '{']) {
    const result = await fetch(url + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body,
    });
    assert.equal(result.status, 400);
    assert.deepEqual(await result.json(), { error: 'invalid-json' });
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
  }
});

test('calendar publication requires actual booleans for its options', async (t) => {
  const { admin } = await fixture(t);
  assert.equal((await admin.call('/api/account/calendar-feed', { timezone: 'UTC', tasks: 'false' })).status, 400);
  assert.equal(await response(admin, 200, '/api/account/calendar-feed'), null);
  assert.equal((await admin.call('/api/account/calendar-feed', { timezone: 'UTC', tasks: false })).status, 200);
  const feed = await response(admin, 200, '/api/account/calendar-feed');
  assert.equal(feed.tasks, 0);
});

test('planner imports and exports have independent per-account budgets', async (t) => {
  const { admin, account } = await fixture(t);
  const second = await account('Second');
  const data = { docs: [] };
  for (let i = 0; i < 12; i++) {
    await response(admin, 200, '/api/export');
  }
  assert.deepEqual(await response(admin, 429, '/api/export'), { error: 'too-many' });
  await response(second.api, 200, '/api/export');

  for (let i = 0; i < 12; i++) {
    await response(admin, 200, '/api/import', data);
  }
  assert.deepEqual(await response(admin, 429, '/api/import', data), { error: 'too-many' });
  await response(second.api, 200, '/api/import', data);
});

test('calendar reads have a per-account budget', async (t) => {
  const { admin, account } = await fixture(t);
  const second = await account('Second');
  const calendar = '/api/calendar?from=2026-12-23&to=2026-12-24';
  for (let i = 0; i < 60; i++) await response(admin, 200, calendar);
  assert.deepEqual(await response(admin, 429, calendar), { error: 'too-many' });
  await response(second.api, 200, calendar);
});

test('document writes with an account header must match the session account', { timeout: 15_000 }, async (t) => {
  const { account, url } = await fixture(t);
  const first = await account('First');
  const second = await account('Second');
  const path = '/api/doc/week:2026-W50';
  const original = await response(first.api, 200, path);
  const otherOriginal = await response(second.api, 200, path);
  const put = (owner, notes, version) => fetch(url + path, {
    method: 'PUT',
    headers: { cookie: first.api.cookie, 'content-type': 'application/json', 'x-sc-account': owner },
    body: JSON.stringify({ value: { items: [], notes }, version }),
  });

  for (const owner of [second.id, '']) {
    const denied = await put(owner, 'Rejected edit', original.version);
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: 'signed-out' });
  }
  assert.deepEqual(await response(first.api, 200, path), original);
  assert.deepEqual(await response(second.api, 200, path), otherOriginal);

  const accepted = await put(first.id, 'Matching account', original.version);
  assert.equal(accepted.status, 200);
  const saved = await accepted.json();
  assert.equal(saved.version, original.version + 1);
  assert.equal(saved.value.notes, 'Matching account');

  const legacy = await response(first.api, 200, path, {
    value: { items: [], notes: 'No account header' }, version: saved.version,
  }, 'PUT');
  assert.equal(legacy.version, saved.version + 1);
  assert.deepEqual(await response(first.api, 200, path), legacy);
  assert.deepEqual(await response(second.api, 200, path), otherOriginal);
});

test('write guards use current authority even when the caller holds an earlier account snapshot', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const owner = db.users.create({ email: 'owner@example.test', name: 'Owner', password: '' });
  const actor = db.users.create({ email: 'actor@example.test', name: 'Actor', password: '', isAdmin: true });
  const sessionId = 'fixture-session';
  db.sessions.create({
    id: sessionId, tokenHash: 'fixture-hash', userId: actor.id,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), ua: '', ip: '',
  });
  const team = db.teams.create(owner.id, { name: 'Unchanged' });
  db.teams.add(team, actor.id);
  const original = db.teams.doc(team);
  assert.equal(db.teams.role(team, actor.id), 'member');
  assert.equal(db.users.adminSession(actor.id, sessionId).id, actor.id);

  db.teams.drop(team, actor.id);
  assert.equal(db.teams.putAsMember(team, actor.id, sessionId, { name: 'Changed' }, original.version), null);
  assert.equal(db.teams.putAsMember(team, actor.id, sessionId, { name: 'Stale' }, 0), null);
  assert.deepEqual(db.teams.doc(team), original);

  for (const revoked of [{ is_admin: 0 }, { suspended: 1 }]) {
    db.users.set(actor.id, { is_admin: 1, suspended: 0 });
    assert.equal(db.adminWrite(actor.id, sessionId, (user) => user.id), actor.id);
    db.users.set(actor.id, revoked);
    assert.equal(db.adminWrite(actor.id, sessionId, () => assert.fail('Unauthorized write')), null);
  }
});

test('shared writes require membership and report conflicts only to members', { timeout: 15_000 }, async (t) => {
  const { account } = await fixture(t);
  const owner = await account('Owner');
  const member = await account('Member');
  await makeFriends(owner, member);
  const team = await response(owner.api, 200, '/api/teams', { name: 'Shared project' });
  const members = `/api/teams/${team.id}/members`;
  const doc = `/api/doc/team:${team.id}`;
  await response(owner.api, 200, members, { id: member.id });
  const edit = { value: { ...team.value, name: 'Member edit' }, version: team.version };
  const saved = await response(member.api, 200, doc, edit, 'PUT');
  assert.equal(saved.version, team.version + 1);
  const conflict = await response(member.api, 409, doc, edit, 'PUT');
  assert.deepEqual(conflict.current, saved);
  await response(owner.api, 200, `${members}/${member.id}`, null, 'DELETE');
  for (const version of [team.version, saved.version]) {
    assert.deepEqual(await response(member.api, 404, doc, { ...edit, version }, 'PUT'), { error: 'not-a-member' });
  }
  assert.deepEqual(await response(owner.api, 200, doc), saved);
});

test('only the current owner can add friends after ownership transfers', { timeout: 15_000 }, async (t) => {
  const { admin, account } = await fixture(t);
  const former = await account('Former');
  const successor = await account('Successor');
  const friend = await account('Friend');
  await makeFriends(former, successor);
  await makeFriends(successor, friend);
  const team = await response(former.api, 200, '/api/teams', { name: 'Transferred project' });
  const project = `/api/teams/${team.id}`;
  const members = `${project}/members`;
  await response(former.api, 200, members, { id: successor.id });
  assert.deepEqual(await response(successor.api, 404, members, { id: friend.id }), { error: 'not-the-owner' });
  await response(admin, 200, `/api/admin/users/${former.id}`, { current: password }, 'DELETE');
  assert.deepEqual(await response(former.api, 401, members, { id: friend.id }), { error: 'signed-out' });
  const updated = await response(successor.api, 200, members, { id: friend.id });
  assert.equal(updated.owner, true);
  assert.deepEqual(updated.members.map((member) => member.id).sort(), [friend.id, successor.id].sort());
  await response(successor.api, 400, `${members}/${successor.id}`, null, 'DELETE');
  await response(friend.api, 200, `${members}/${friend.id}`, null, 'DELETE');
  await response(successor.api, 200, project, null, 'DELETE');
});

test('pending membership adds require an active owner after body parsing', async (t) => {
  for (const reason of ['ownership transfers on deletion', 'project disappears on deletion', 'owner is suspended']) {
    await t.test(reason, { timeout: 5000 }, async (t) => {
      const db = openDb(':memory:');
      t.after(() => db.close());
      const owner = db.users.create({ email: 'owner@example.test', name: 'Owner', password: '' });
      const friend = db.users.create({ email: 'friend@example.test', name: 'Friend', password: '' });
      const session = { id: 'owner-session' };
      db.sessions.create({
        ...session, tokenHash: 'owner-fixture', userId: owner.id,
        expiresAt: new Date(Date.now() + 60_000).toISOString(), ua: '', ip: '',
      });
      db.social.ask(owner.id, friend.id);
      db.social.accept(friend.id, owner.id);
      const team = db.teams.create(owner.id, { name: 'Private project' });
      const transfers = reason === 'ownership transfers on deletion';
      const successor = transfers && db.users.create({ email: 'successor@example.test', name: 'Successor', password: '' });
      if (successor) db.teams.add(team, successor.id);

      const app = new Hono();
      const parsing = Promise.withResolvers();
      const parsed = Promise.withResolvers();
      app.use('*', async (c, next) => {
        c.set('me', { user: owner, session });
        await next();
      });
      teamRoutes(app, {
        db, uid: (c) => c.get('me').user.id,
        fail: (c, error, status = 400) => c.json({ error }, status),
        body: async () => { parsing.resolve(); return parsed.promise; },
      });

      const pending = app.request(`/api/teams/${team}/members`, { method: 'POST' });
      await parsing.promise;
      if (reason === 'owner is suspended') db.users.set(owner.id, { suspended: 1 });
      else db.users.remove(owner.id);
      parsed.resolve({ id: friend.id });

      const result = await pending;
      assert.equal(result.status, 404);
      assert.deepEqual(await result.json(), { error: 'not-the-owner' });
      assert.equal(db.teams.role(team, friend.id), null);
      if (successor) assert.equal(db.teams.get(team).owner, successor.id);
      if (reason === 'project disappears on deletion') assert.equal(db.teams.get(team), null);
    });
  }
});

test('administrator routes require administrator authority and keep protected state after revocation', { timeout: 15_000 }, async (t) => {
  const { admin, account, anonymous } = await fixture(t);
  const other = await account('Alternate');
  const user = (kind) => `/api/admin/users/${other.id}${kind ? '/' + kind : ''}`;
  const routes = [
    ['/api/admin/state'], ['/api/admin/security-log'], ['/api/admin/server-status'],
    ['/api/admin/password-policy', 'PUT', { policy: 'basic' }],
    ['/api/admin/announcement', 'PUT', { text: 'Protected' }],
    ['/api/admin/state', 'PUT', { note: 'Protected' }],
    ['/api/admin/requests/missing/invite', 'POST', {}], ['/api/admin/requests/missing', 'DELETE'],
    ...['approve', 'suspend', 'resume', 'logout', 'reset-password', 'promote', 'demote'].map((kind) => [user(kind), 'POST', {}]),
    [user(), 'DELETE', {}], ['/api/admin/invites', 'POST', {}], ['/api/admin/invites/missing', 'DELETE'],
    ['/api/admin/test-email', 'POST', {}], ['/api/admin/test-push', 'POST', {}],
    ['/api/admin/backups'], ['/api/admin/backups', 'POST', {}], ['/api/admin/backups/missing'],
    ['/api/admin/backups/upload', 'POST', {}], ['/api/admin/backups/missing/restore', 'POST', {}],
  ];
  for (const [path, method, body] of routes) {
    await response(anonymous, 401, path, body, method);
    await response(other.api, 403, path, body, method);
  }

  await response(admin, 200, user('promote'), { current: password });
  await response(other.api, 401, '/api/admin/password-policy', { policy: 'strong', current: 'incorrect' }, 'PUT');
  await response(other.api, 200, '/api/admin/announcement', { text: 'Before revocation' }, 'PUT');
  const before = await response(admin, 200, '/api/admin/state');
  await response(admin, 200, user('demote'), { current: password });
  for (const [path, method, body] of routes.filter(([, method]) => method === 'PUT')) {
    await response(other.api, 403, path, body, method);
  }
  await response(admin, 200, user('promote'), { current: password });
  await response(admin, 200, user('suspend'), {});
  await response(other.api, 401, '/api/admin/invites', {});
  const after = await response(admin, 200, '/api/admin/state');
  for (const key of ['announcement', 'note', 'policy', 'invites']) assert.deepEqual(after[key], before[key], key);
});

test('suspension hides online friends, room participants, hosts and invitations until resume', { timeout: 15_000 }, async (t) => {
  const { admin, account } = await fixture(t);
  const host = await account('Host');
  const guest = await account('Guest');
  const invited = await account('Invited');
  const outsider = await account('Outsider');
  await makeFriends(host, guest);
  await makeFriends(guest, invited);
  await response(host.api, 200, '/api/friends', { email: outsider.email });
  const friends = (person) => response(person.api, 200, '/api/friends');
  for (const person of [host, guest, invited]) {
    await response(person.api, 200, '/api/friends/share', { online: true, focus: true, label: true }, 'PUT');
    await friends(person);
  }
  const legacyInvite = await response(host.api, 200, '/api/rooms', { minutes: 25, invite: [guest.id] });
  const room = await response(host.api, 200, '/api/rooms', { minutes: 25, invite: [guest.id] });
  const path = `/api/rooms/${room.id}`;
  await response(host.api, 200, `${path}/invite`, { userId: invited.id });
  const link = await response(host.api, 200, `${path}/link`, {});
  const token = link.path.split('=')[1];
  await response(guest.api, 200, `${path}/join`, {});
  for (const person of [host, guest]) {
    await response(person.api, 200, '/api/presence', { roomId: room.id, state: 'focus', label: 'Room activity' }, 'PUT');
  }
  assert.deepEqual((await friends(host)).room.people, ['Guest']);
  assert.equal((await friends(guest)).invites[0].id, legacyInvite.id);
  assert.equal((await friends(invited)).invites[0].id, room.id);
  assert.equal((await friends(outsider)).incoming[0].id, host.id);
  await response(outsider.api, 404, `${path}/join`, {});
  await response(outsider.api, 404, `${path}/invite`, { userId: guest.id });
  await response(outsider.api, 404, `${path}/link`, {});
  await response(outsider.api, 200, `${path}/invite`, null, 'DELETE');
  assert.equal((await friends(invited)).invites[0].id, room.id);

  const setSuspended = (person, suspended) => response(admin, 200, `/api/admin/users/${person.id}/${suspended ? 'suspend' : 'resume'}`, {});
  await setSuspended(guest, true);
  const hiddenGuest = await friends(host);
  assert.deepEqual(hiddenGuest.room.people, []);
  assert.ok(!hiddenGuest.friends.some(({ id }) => id === guest.id));
  assert.ok(!hiddenGuest.online.some(({ id }) => id === guest.id));
  await setSuspended(guest, false);
  const visibleGuest = await friends(host);
  assert.deepEqual(visibleGuest.room.people, ['Guest']);
  assert.equal(visibleGuest.friends.find(({ id }) => id === guest.id).status.roomId, room.id);
  assert.ok(visibleGuest.online.some(({ id }) => id === guest.id));

  await setSuspended(host, true);
  await guest.login();
  const hiddenHost = await friends(guest);
  assert.equal(hiddenHost.room, null);
  assert.ok(!hiddenHost.friends.some(({ id }) => id === host.id));
  assert.deepEqual(hiddenHost.invites, []);
  const hiddenRoom = await friends(invited);
  assert.deepEqual(hiddenRoom.invites, []);
  assert.equal(hiddenRoom.friends.find(({ id }) => id === guest.id).status.roomId, null);
  assert.deepEqual((await friends(outsider)).incoming, []);
  await response(invited.api, 404, `${path}/join`, {});
  await response(outsider.api, 404, '/api/room-links/join', { token });
  await setSuspended(host, false);
  const visibleHost = await friends(guest);
  assert.equal(visibleHost.room.host, 'Host');
  assert.equal(visibleHost.friends.find(({ id }) => id === host.id).status.roomId, room.id);
  assert.equal(visibleHost.invites[0].id, legacyInvite.id);
  assert.equal((await friends(invited)).invites[0].id, room.id);
  assert.equal((await friends(outsider)).incoming[0].id, host.id);
  await response(invited.api, 200, `${path}/join`, {});
  await response(outsider.api, 200, '/api/room-links/join', { token });
});

test('task token creation checks that the session is still active at insertion', async (t) => {
  for (const state of ['revoked', 'expired', 'suspended', 'password change required']) {
    await t.test(state, async (t) => {
      const db = openDb(':memory:');
      t.after(() => db.close());
      const user = db.users.create({ email: 'owner@example.test', name: 'Owner', password: '' });
      const session = { id: 'test-session', userId: user.id, tokenHash: 'fixture', ua: '', ip: '' };
      db.sessions.create({ ...session, expiresAt: '9999-01-01T00:00:00.000Z' });
      const app = new Hono();
      accountIntegrationRoutes(app, {
        db, me: () => ({ user, session }), uid: () => user.id, limited: () => false,
        fail: (c, error, status = 400) => c.json({ error }, status),
        body: async () => {
          if (state === 'revoked' || state === 'expired') db.sessions.remove(session.id, user.id);
          if (state === 'expired') db.sessions.create({ ...session, expiresAt: '2000-01-01T00:00:00.000Z' });
          if (state === 'suspended') db.users.set(user.id, { suspended: 1 });
          if (state === 'password change required') db.users.set(user.id, { must_change: 1 });
          return { name: 'Fixture', scope: 'read' };
        },
        baseUrl: () => 'http://localhost', securityEvent: () => {},
      });
      const result = await app.request('/api/account/api-tokens', { method: 'POST' });
      assert.equal(result.status, 401);
      assert.deepEqual(await result.json(), { error: 'signed-out' });
      assert.deepEqual(db.apiTokens.of(user.id), []);
    });
  }
});

test('administrator removal actions preserve one active administrator', { timeout: 15_000 }, async (t) => {
  const { admin, account } = await fixture(t);
  const other = await account('Alternate');
  const actor = await response(admin, 200, '/api/account');
  const path = '/api/admin/users/' + actor.id;
  await response(admin, 200, '/api/admin/users/' + other.id + '/promote', { current: password });
  await response(admin, 200, '/api/admin/users/' + other.id + '/suspend', {});
  assert.deepEqual(await response(admin, 409, '/api/account/delete', { password }), { error: 'last-admin' });
  for (const [suffix, method] of [['', 'DELETE'], ['/suspend', 'POST'], ['/demote', 'POST']]) {
    assert.deepEqual(await response(admin, 409, path + suffix, { current: password }, method), { error: 'last-admin' });
  }
  await response(admin, 200, '/api/admin/state');
  await response(admin, 200, '/api/admin/users/' + other.id, { current: password }, 'DELETE');
  await response(admin, 200, '/api/account/delete', { password });
});

test('waiting administrators cannot satisfy the removal guard or be promoted by the CLI', async (t) => {
  const { admin, dir } = await fixture(t);
  const db = openDb(join(dir, 'planner.db'));
  const waiting = db.users.create({ email: 'waiting@example.test', name: 'Waiting', password: '', approved: false, verified: true });
  db.users.set(waiting.id, { is_admin: 1 });
  db.close();
  assert.deepEqual(await response(admin, 409, '/api/account/delete', { password }), { error: 'last-admin' });
  const result = spawnSync(process.execPath, ['server/src/cli.mjs', 'make-admin', waiting.email],
    { env: { ...process.env, DATA_DIR: dir, SMTP_URL: '' }, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /approved/);
});

test('HTTP restore rechecks the session and administrator state at publication', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const user = db.users.create({ email: 'actor@example.test', name: 'Actor', password: hashPassword(password), isAdmin: true, verified: true });
  const session = { id: 'session', userId: user.id, tokenHash: 'hash', expiresAt: '9999-01-01T00:00:00.000Z', ip: '', ua: '' };
  for (const revoke of [
    () => db.sessions.remove(session.id, user.id),
    () => db.users.set(user.id, { is_admin: 0 }),
    () => db.users.set(user.id, { approved: 0 }),
  ]) {
    db.users.set(user.id, { is_admin: 1, approved: 1 });
    db.sessions.remove(session.id, user.id);
    db.sessions.create(session);
    const app = new Hono();
    let published = false;
    adminRoutes(app, {
      db, me: () => ({ user, session }), uid: () => user.id, limited: () => false,
      fail: (c, error, status) => c.json({ error }, status), body: async () => ({ password }),
      bk: {
        async restore(_name, commit) {
          await Promise.resolve();
          revoke();
          const publish = () => { published = true; return { ok: true }; };
          if (!commit) { publish(); return { error: 'damaged' }; }
          return commit(publish) ?? { error: 'forbidden' };
        },
      },
    });
    const result = await app.request('/api/admin/backups/fixture/restore', { method: 'POST' });
    assert.equal(result.status, 403);
    assert.equal(published, false);
  }
});

test('security log reads exclude expired entries before pruning removes them', { timeout: 15_000 }, async (t) => {
  const { admin, dir } = await fixture(t);
  const file = join(dir, 'planner.db');
  const raw = new DatabaseSync(file);
  const db = openDb(file);
  try {
    const expiredAt = new Date(Date.now() - 91 * 86400_000).toISOString();
    raw.prepare("INSERT INTO security_log(at, kind, ip, ua) VALUES (?, 'admin.fixture', '', '')").run(expiredAt);
    const rows = await response(admin, 200, '/api/admin/security-log?group=admin.');
    assert.ok(!rows.items.some(row => row.kind === 'admin.fixture'));
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM security_log WHERE at = ?').get(expiredAt).n, 1);
    db.securityLog.prune();
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM security_log WHERE at = ?').get(expiredAt).n, 0);
  } finally { raw.close(); db.close(); }
});
