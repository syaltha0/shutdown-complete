import { chainTicks } from './chain.mjs';
import { migrate, assertSchemaVersion } from './migrate-sql.mjs';
import { documentMigrations, upgradeDocument } from './migrate-docs.mjs';
import { validateDocument } from './doc-validate.mjs';
import { planningDay, dayStartOf } from './planday.mjs';
import { rollOn } from './recur.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mailEnabled } from './mail.mjs';

export const accountCanSignIn = (user) => !!user?.approved && !user.suspended && (!mailEnabled || !!user.email_verified);
export const activeAdminFilter = `is_admin = 1 AND suspended = 0 AND approved = 1${mailEnabled ? ' AND email_verified = 1' : ''}`;

export function addSecurityLog(db, { kind, actor = null, target = null, ip = '', ua = '', detail = {} }) {
  const at = new Date().toISOString();
  pruneSecurityLog(db);
  if (kind === 'login.failed' && db.prepare('SELECT COUNT(*) AS n FROM security_log WHERE ip=? AND kind=? AND at>=?')
    .get(ip, kind, new Date(Date.now() - 60_000).toISOString()).n >= 20) return;
  db.prepare('INSERT INTO security_log(at,kind,actor_id,target_id,ip,ua,detail) VALUES (?,?,?,?,?,?,?)')
    .run(at, kind, actor, target, ip, ua, JSON.stringify(detail));
  db.prepare('DELETE FROM security_log WHERE id NOT IN (SELECT id FROM security_log ORDER BY id DESC LIMIT 1000)').run();
}

const securityLogCutoff = () => new Date(Date.now() - 90 * 86400_000).toISOString();
const pruneSecurityLog = (db) => db.prepare('DELETE FROM security_log WHERE at < ?').run(securityLogCutoff());

// Accounts, their sessions, one-time tokens and each account's planner documents.
// Documents are JSON keyed by scope (day:2026-10-21, week:2026-W43, month:2026-10, quarter:2026-Q4, settings);
// `version` increases on every write so two devices cannot silently overwrite each other.
export function openDb(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    assertSchemaVersion(db);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;');
    migrate(db);
  } catch (error) { db.close(); throw error; }

  const now = () => new Date().toISOString();

  const q = {
    metaGet: db.prepare('SELECT value FROM meta WHERE key = ?'),
    metaSet: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    users: db.prepare('SELECT id, email, name, is_admin, email_verified, totp_enabled, approved, must_change, suspended, last_seen, (SELECT COALESCE(SUM(length(CAST(value AS BLOB))),0) FROM user_docs WHERE user_id=users.id) AS bytes, created_at FROM users ORDER BY created_at'),
    // the online parts start off: a new account shares nothing until it says so (Focus -> friends)
    userInsert: db.prepare('INSERT INTO users (id, email, name, password, is_admin, email_verified, approved, lang, created_at, share_focus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)'),
    userDelete: db.prepare('DELETE FROM users WHERE id = ?'),

    sessionInsert: db.prepare('INSERT INTO user_sessions (id, token_hash, user_id, created_at, last_seen, expires_at, remember, ua, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    sessionByHash: db.prepare('SELECT * FROM user_sessions WHERE token_hash = ?'),
    sessionActive: db.prepare('SELECT 1 FROM user_sessions WHERE id = ? AND user_id = ? AND expires_at >= ?'),
    sessionTouch: db.prepare('UPDATE user_sessions SET last_seen = ?, expires_at = ?, ip = ? WHERE id = ?'),
    sessionsOf: db.prepare('SELECT id, created_at, last_seen, expires_at, remember, ua, ip FROM user_sessions WHERE user_id = ? ORDER BY last_seen DESC'),
    sessionDelete: db.prepare('DELETE FROM user_sessions WHERE id = ? AND user_id = ?'),
    sessionDeleteOthers: db.prepare('DELETE FROM user_sessions WHERE user_id = ? AND id <> ?'),
    sessionDeleteAll: db.prepare('DELETE FROM user_sessions WHERE user_id = ?'),
    sessionPrune: db.prepare('DELETE FROM user_sessions WHERE expires_at < ?'),

    tokenInsert: db.prepare('INSERT INTO tokens (token_hash, kind, user_id, expires_at, data) VALUES (?, ?, ?, ?, ?)'),
    tokenGet: db.prepare('SELECT * FROM tokens WHERE token_hash = ? AND kind = ?'),
    tokenDelete: db.prepare('DELETE FROM tokens WHERE token_hash = ?'),
    tokenDeleteKind: db.prepare('DELETE FROM tokens WHERE user_id = ? AND kind = ?'),
    tokenPrune: db.prepare('DELETE FROM tokens WHERE expires_at < ?'),

    pkInsert: db.prepare('INSERT INTO passkeys (id, user_id, public_key, alg, sign_count, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    pkGet: db.prepare('SELECT * FROM passkeys WHERE id = ?'),
    pkOf: db.prepare('SELECT id, name, created_at, last_used, transports FROM passkeys WHERE user_id = ? ORDER BY created_at'),
    pkUse: db.prepare('UPDATE passkeys SET sign_count = ?, last_used = ? WHERE id = ?'),
    pkDelete: db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?'),
    pkRename: db.prepare('UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ?'),
    apRevokeAll: db.prepare('DELETE FROM app_passwords WHERE user_id = ?'),
    inviteInsert: db.prepare('INSERT INTO invites (id, token_hash, created_by, created_at, expires_at, max_uses, note, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    inviteByHash: db.prepare('SELECT * FROM invites WHERE token_hash = ?'),
    invites: db.prepare('SELECT id, created_at, expires_at, max_uses, uses, note, email FROM invites ORDER BY created_at DESC'),
    inviteUse: db.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ? AND (max_uses IS NULL OR uses < max_uses)'),
    inviteDelete: db.prepare('DELETE FROM invites WHERE id = ?'),
    reqUpsert: db.prepare(`INSERT INTO invite_requests (id, email, note, lang, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET note = excluded.note, lang = excluded.lang, created_at = excluded.created_at`),
    reqList: db.prepare('SELECT * FROM invite_requests ORDER BY created_at DESC'),
    reqGet: db.prepare('SELECT * FROM invite_requests WHERE id = ?'),
    reqDelete: db.prepare('DELETE FROM invite_requests WHERE id = ?'),
    reqDeleteEmail: db.prepare('DELETE FROM invite_requests WHERE email = ?'),
    reqCount: db.prepare('SELECT COUNT(*) AS n FROM invite_requests'),
    frOf: db.prepare(`SELECT f.status, f.requested_by, CASE WHEN f.a = ?1 THEN f.b ELSE f.a END AS other, u.name, u.email
      FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ?1 THEN f.b ELSE f.a END
      WHERE (f.a = ?1 OR f.b = ?1) AND u.suspended = 0 ORDER BY u.name`),
    frGet: db.prepare('SELECT * FROM friends WHERE a = ? AND b = ?'),
    frInsert: db.prepare('INSERT INTO friends (a, b, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?)'),
    frAccept: db.prepare("UPDATE friends SET status = 'accepted' WHERE a = ? AND b = ? AND status = 'pending' AND requested_by != ?"),
    frDelete: db.prepare('DELETE FROM friends WHERE a = ? AND b = ?'),
    prGet: db.prepare('SELECT * FROM presence WHERE user_id = ?'),
    prSet: db.prepare(`INSERT INTO presence (user_id, state, label, ends_at, room_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, label = excluded.label, ends_at = excluded.ends_at, room_id = excluded.room_id, updated_at = excluded.updated_at`),
    prDelete: db.prepare('DELETE FROM presence WHERE user_id = ?'),
    roomInsert: db.prepare('INSERT INTO rooms (id, host, minutes, starts_at, label, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    roomGet: db.prepare('SELECT r.* FROM rooms r JOIN users host ON host.id = r.host WHERE r.id = ? AND host.suspended = 0'),
    rpInsert: db.prepare('INSERT OR IGNORE INTO room_people (room_id, user_id, joined) VALUES (?, ?, ?)'),
    rpOf: db.prepare('SELECT p.* FROM room_people p JOIN users u ON u.id = p.user_id WHERE p.room_id = ? AND u.suspended = 0'),
    rpGet: db.prepare('SELECT * FROM room_people WHERE room_id = ? AND user_id = ?'),
    rpJoin: db.prepare('UPDATE room_people SET joined = 1 WHERE room_id = ? AND user_id = ?'),
    rpDelete: db.prepare('DELETE FROM room_people WHERE room_id = ? AND user_id = ? AND joined = 0'),
    teamInsert: db.prepare('INSERT INTO teams (id, owner, value, version, created_at, updated_at, fmt) VALUES (?, ?, ?, 1, ?, ?, ?)'),
    teamGet: db.prepare('SELECT * FROM teams WHERE id = ?'),
    teamOf: db.prepare('SELECT t.*, m.role FROM teams t JOIN team_members m ON m.team_id = t.id WHERE m.user_id = ? ORDER BY t.created_at'),
    teamUpdate: db.prepare('UPDATE teams SET value = ?, version = version + 1, updated_at = ?, fmt = ? WHERE id = ? AND version = ?'),
    teamDelete: db.prepare('DELETE FROM teams WHERE id = ?'),
    tmInsert: db.prepare('INSERT OR IGNORE INTO team_members (team_id, user_id, role, added_at) VALUES (?, ?, ?, ?)'),
    tmGet: db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?'),
    tmOf: db.prepare('SELECT m.user_id AS id, m.role, u.name, u.email FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? ORDER BY m.added_at'),
    tmDelete: db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?'),
    teamOwner: db.prepare("SELECT t.owner FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = t.owner AND m.role = 'owner' WHERE t.id = ?"),
    teamIdsOf: db.prepare('SELECT team_id AS id FROM team_members WHERE user_id = ? AND role = ?'),
    thInsert: db.prepare('INSERT INTO team_history (team_id, action, actor_id, actor_name, subject_id, subject_name, at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    thRead: db.prepare(`SELECT id, action, actor_id AS actorId, actor_name AS actorName,
      subject_id AS subjectId, subject_name AS subjectName, at FROM team_history WHERE team_id = ? ORDER BY id DESC LIMIT 50`),
    thTrim: db.prepare(`DELETE FROM team_history WHERE team_id = ? AND id <=
      (SELECT id FROM team_history WHERE team_id = ? ORDER BY id DESC LIMIT 1 OFFSET 50)`),
    rpInvites: db.prepare(`SELECT r.* FROM rooms r JOIN room_people p ON p.room_id = r.id JOIN users host ON host.id = r.host
      WHERE p.user_id = ? AND p.joined = 0 AND host.suspended = 0 ORDER BY r.starts_at DESC`),
    apInsert: db.prepare('INSERT INTO app_passwords (id, user_id, name, hash, created_at) VALUES (?, ?, ?, ?, ?)'),
    apOf: db.prepare('SELECT id, name, created_at, last_used FROM app_passwords WHERE user_id = ? ORDER BY created_at'),
    apByHash: db.prepare('SELECT * FROM app_passwords WHERE hash = ?'),
    apUse: db.prepare('UPDATE app_passwords SET last_used = ? WHERE id = ?'),
    apDelete: db.prepare('DELETE FROM app_passwords WHERE id = ? AND user_id = ?'),
    atRevokeAll: db.prepare('DELETE FROM api_tokens WHERE user_id = ?'),
    atInsert: db.prepare('INSERT INTO api_tokens (id, user_id, name, scope, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    atOf: db.prepare('SELECT id, name, scope, created_at, last_used FROM api_tokens WHERE user_id = ? ORDER BY created_at'),
    atByHash: db.prepare('SELECT * FROM api_tokens WHERE hash = ?'),
    atUse: db.prepare('UPDATE api_tokens SET last_used = ? WHERE id = ?'),
    atDelete: db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?'),
    dlGet: db.prepare('SELECT * FROM dav_links WHERE user_id = ?'),
    dlAll: db.prepare('SELECT d.user_id FROM dav_links d JOIN users u ON u.id=d.user_id WHERE u.suspended=0'),
    dlSet: db.prepare(`INSERT INTO dav_links (user_id, url, username, secret, state, created_at) VALUES (?, ?, ?, ?, '{}', ?)
      ON CONFLICT(user_id) DO UPDATE SET url = excluded.url, username = excluded.username, secret = excluded.secret, state = '{}', last_sync = NULL, last_error = NULL`),
    dlState: db.prepare('UPDATE dav_links SET state = ?, last_sync = ?, last_error = ? WHERE user_id = ?'),
    dlDelete: db.prepare('DELETE FROM dav_links WHERE user_id = ?'),
    docGet: db.prepare('SELECT key, value, version, updated_at, fmt FROM user_docs WHERE user_id = ? AND key = ?'),
    // Compare this compact snapshot before fetching any plans for task reminders.
    dayVersions: db.prepare("SELECT json_group_object(key, version ORDER BY key) AS versions FROM user_docs WHERE user_id = ? AND key >= 'day:' AND key < 'day;'"),
    docVersion: db.prepare('SELECT version FROM user_docs WHERE user_id = ? AND key = ?'),
    docStamp: db.prepare("SELECT version || ' ' || updated_at AS stamp FROM user_docs WHERE user_id = ? AND key = ?"),
    changes: db.prepare('SELECT total_changes() AS own, data_version AS others FROM pragma_data_version'),
    docRange: db.prepare('SELECT key, value, version, updated_at, fmt FROM user_docs WHERE user_id = ? AND key >= ? AND key <= ? ORDER BY key'),
    // Transfer one SQLite value instead of creating a JS object per row. Keep stored JSON quoted
    // so it is decoded by the same parser as a single document and can have arbitrary JSON depth.
    docRangeBatch: db.prepare(`SELECT json_group_array(json_array(key, value, fmt, version, updated_at)) AS batch
      FROM (SELECT key, value, fmt, version, updated_at FROM user_docs WHERE user_id = ? AND key >= ? AND key <= ? ORDER BY key)`),
    docMention: db.prepare('SELECT key FROM user_docs WHERE user_id = ? AND key >= ? AND key < ? AND instr(value, ?) > 0'),
    docAll: db.prepare('SELECT key, value, version, updated_at, fmt FROM user_docs WHERE user_id = ? ORDER BY key'),
    docInsert: db.prepare('INSERT INTO user_docs (user_id, key, value, version, updated_at, fmt) VALUES (?, ?, ?, 1, ?, ?)'),
    docUpdate: db.prepare('UPDATE user_docs SET value = ?, version = version + 1, updated_at = ?, fmt = ? WHERE user_id = ? AND key = ? AND version = ?'),
    docUpsert: db.prepare(`INSERT INTO user_docs (user_id, key, value, version, updated_at, fmt) VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, version = user_docs.version + 1, updated_at = excluded.updated_at, fmt = excluded.fmt`),
  };

  // Upgrades are pure reads: counters and timestamps change only on a user write.
  const upToDate = (key, fmt) => {
    const type = key.split(':', 1)[0];
    return Object.hasOwn(documentMigrations, type) && documentMigrations[type].length + 1 === fmt;
  };
  const readFormat = (key, value, fmt) => {
    // A freshly parsed value already belongs to this read.
    if (upToDate(key, fmt)) return { value, fmt };
    return upgradeDocument(key, value, fmt);
  };
  const row = (r) => r ? { key: r.key, ...readFormat(r.key, JSON.parse(r.value), r.fmt), version: r.version, updatedAt: r.updated_at } : null;
  const tx = (fn, immediate = false) => { db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const membershipWrite = (write) => db.isTransaction ? write() : tx(write, true);
  // Snapshot display names: the audit row outlives the accounts but belongs to the team.
  const recordMembership = (team, action, actor, subject) => {
    const actorName = q.userById.get(actor).name;
    const subjectName = actor === subject ? actorName : q.userById.get(subject).name;
    q.thInsert.run(team, action, actor, actorName, subject, subjectName, now());
    q.thTrim.run(team, team);
  };
  const activeUser = (id, sessionId) => {
    const user = q.userById.get(id);
    return user && !user.suspended && !user.must_change && q.sessionActive.get(sessionId, id, now()) ? user : null;
  };
  const adminSession = (id, sessionId) => {
    const user = activeUser(id, sessionId);
    return user?.is_admin && accountCanSignIn(user) ? user : null;
  };

  return {
    transaction: tx,
    adminWrite: (id, sessionId, write) => tx(() => {
      const user = adminSession(id, sessionId);
      return user ? write(user) : null;
    }, true),
    securityLog: {
      prune: () => pruneSecurityLog(db),
      add: (event) => addSecurityLog(db, event),
      list(limit, before, group = '') {
        return db.prepare(`SELECT l.*, a.name AS actor_name, t.name AS target_name FROM security_log l
          LEFT JOIN users a ON a.id=l.actor_id LEFT JOIN users t ON t.id=l.target_id
          WHERE l.at >= ? AND l.id < ? AND (? = '' OR l.kind LIKE ?) ORDER BY l.id DESC LIMIT ?`)
          .all(securityLogCutoff(), before, group, group + '%', limit).map(r => ({...r, detail: JSON.parse(r.detail)}));
      },
    },
    close: () => db.close(),
    tx,
    feeds: {
      get: (u) => db.prepare('SELECT timezone, tasks, busy, bills, assessments FROM calendar_feeds WHERE user_id = ?').get(u),
      find: (h) => db.prepare('SELECT * FROM calendar_feeds WHERE token_hash = ?').get(h),
      set: (u, hash, zone, { tasks, busy, bills, assessments }) => db.prepare(`INSERT OR REPLACE INTO calendar_feeds
        (user_id, token_hash, timezone, tasks, busy, bills, assessments) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(u, hash, zone, Number(!busy && tasks), Number(busy), Number(!busy && bills), Number(!busy && assessments)),
      remove: (u) => db.prepare('DELETE FROM calendar_feeds WHERE user_id = ?').run(u),
    },
    push: {
      all: () => db.prepare('SELECT p.* FROM push_subscriptions p JOIN users u ON u.id=p.user_id WHERE u.suspended=0').all(),
      forUser: (u) => db.prepare('SELECT p.* FROM push_subscriptions p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.suspended=0').all(u),
      has: (u, e) => !!db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id=? AND endpoint=?').get(u, e),
      put: (u, b) => db.prepare(`INSERT INTO push_subscriptions VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, keys=excluded.keys, timezone=excluded.timezone
        WHERE push_subscriptions.user_id=excluded.user_id
          OR EXISTS (SELECT 1 FROM users o WHERE o.id=push_subscriptions.user_id AND o.suspended=1)`).run(b.endpoint, u, JSON.stringify(b.keys), b.timeZone, now()),
      remove: (u, e) => db.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').run(u, e),
      claim: (e, id, at) => db.prepare('INSERT OR IGNORE INTO push_sent VALUES (?, ?, ?)').run(e, id, at).changes > 0,
      release: (e, id) => db.prepare('DELETE FROM push_sent WHERE endpoint=? AND id=?').run(e, id),
      prune: (at) => db.prepare('DELETE FROM push_sent WHERE at < ?').run(at),
    },
    meta: {
      get: (k, fallback = null) => q.metaGet.get(k)?.value ?? fallback,
      set: (k, v) => q.metaSet.run(k, String(v)),
    },
    users: {
      count: () => q.userCount.get().n,
      byId: (id) => q.userById.get(id) ?? null,
      byEmail: (email) => q.userByEmail.get(String(email).trim()) ?? null,
      activeSession: activeUser,
      adminSession,
      lastActiveAdmin(id) {
        return !!db.prepare(`SELECT 1 FROM users WHERE id = ? AND ${activeAdminFilter}
          AND NOT EXISTS (SELECT 1 FROM users WHERE id <> ? AND ${activeAdminFilter})`).get(id, id);
      },
      list: (withBytes = false) => withBytes ? q.users.all() : db.prepare('SELECT id, email, name, is_admin, email_verified, totp_enabled, approved, must_change, suspended, last_seen, created_at FROM users ORDER BY created_at').all(),
      create({ email, name, password, isAdmin = false, verified = false, approved = true, lang = 'en' }) {
        const id = randomUUID();
        q.userInsert.run(id, String(email).trim(), String(name).trim(), password, isAdmin ? 1 : 0, verified ? 1 : 0, approved ? 1 : 0, lang, now());
        return q.userById.get(id);
      },
      set(id, fields) {
        const cols = Object.keys(fields);
        if (!cols.length) return;
        db.prepare(`UPDATE users SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => fields[c]), id);
      },
      // actor: who deleted the account (an administrator, or the user themselves); history names them
      remove(id, actor = id) {
        const remove = () => {
          for (const team of q.teamIdsOf.all(id, 'member')) recordMembership(team.id, actor === id ? 'member-left' : 'member-removed', actor, id);
          for (const team of db.prepare('SELECT id FROM teams WHERE owner=?').all(id)) {
            const next = db.prepare('SELECT user_id FROM team_members WHERE team_id=? AND user_id!=? ORDER BY added_at, user_id LIMIT 1').get(team.id, id);
            if (next) {
              db.prepare('UPDATE teams SET owner=? WHERE id=?').run(next.user_id, team.id);
              db.prepare("UPDATE team_members SET role='owner' WHERE team_id=? AND user_id=?").run(team.id, next.user_id);
              recordMembership(team.id, 'ownership-transferred', actor, next.user_id);
            }
          }
          for (const room of db.prepare('SELECT id FROM rooms WHERE host=?').all(id)) {
            const next = db.prepare('SELECT user_id FROM room_people WHERE room_id=? AND user_id!=? AND joined != 0 AND joined IS NOT NULL ORDER BY joined DESC, user_id LIMIT 1').get(room.id, id);
            if (next) db.prepare('UPDATE rooms SET host=? WHERE id=?').run(next.user_id, room.id);
          }
          db.prepare('DELETE FROM invites WHERE created_by=?').run(id);
          db.prepare('DELETE FROM invite_requests WHERE email=(SELECT email FROM users WHERE id=?)').run(id);
          q.userDelete.run(id);
        };
        return db.isTransaction ? remove() : tx(remove, true);
      },
      // stricter password rules: everyone but the owner who chose them picks a new password at their next sign-in
      // (unless theirs already meets them); back to the basic rules, those flags go (a temporary password's stays)
      askNewPasswords: (exceptId) => db.prepare('UPDATE users SET must_change = 1 WHERE id != ? AND must_change = 0').run(exceptId),
      forgetPolicyFlags: () => db.prepare('UPDATE users SET must_change = 0 WHERE must_change = 1').run(),
    },
    sessions: {
      create: (s) => q.sessionInsert.run(s.id, s.tokenHash, s.userId, now(), now(), s.expiresAt, s.remember ? 1 : 0, s.ua, s.ip),
      byHash: (h) => q.sessionByHash.get(h) ?? null,
      touch: (id, expiresAt, ip) => tx(() => { q.sessionTouch.run(now(), expiresAt, ip, id); db.prepare('UPDATE users SET last_seen=? WHERE id=(SELECT user_id FROM user_sessions WHERE id=?)').run(now(), id); }),
      of: (userId) => q.sessionsOf.all(userId),
      remove: (id, userId) => q.sessionDelete.run(id, userId),
      removeOthers: (userId, keepId) => q.sessionDeleteOthers.run(userId, keepId),
      removeAll: (userId) => q.sessionDeleteAll.run(userId),
      prune: () => { q.sessionPrune.run(now()); q.tokenPrune.run(now()); },
    },
    // invite links: only a hash of each link's secret is kept, so the link itself is shown once, when it is made
    invites: {
      create({ tokenHash, createdBy = null, expiresAt = null, maxUses = null, note = '', email = '' }) {
        const id = randomUUID();
        q.inviteInsert.run(id, tokenHash, createdBy, now(), expiresAt, maxUses, String(note).slice(0, 80), String(email).trim().toLowerCase());
        return id;
      },
      /** The invite behind a link's secret hash, if it can still be used. */
      valid(tokenHash) {
        const i = q.inviteByHash.get(tokenHash);
        if (!i) return null;
        if (i.expires_at && i.expires_at < now()) return null;
        if (i.max_uses != null && i.uses >= i.max_uses) return null;
        return i;
      },
      use: (id) => q.inviteUse.run(id).changes === 1,
      list: () => q.invites.all(),
      remove: (id) => q.inviteDelete.run(id),
    },
    // people asking for an invite while sign-ups are by invitation; one request per address (the latest note wins)
    requests: {
      add: (email, note, lang) => q.reqUpsert.run(randomUUID(), String(email).trim().toLowerCase(), String(note || '').trim().slice(0, 200), lang, now()),
      list: () => q.reqList.all(),
      get: (id) => q.reqGet.get(id) ?? null,
      remove: (id) => q.reqDelete.run(id),
      removeEmail: (email) => q.reqDeleteEmail.run(String(email).trim().toLowerCase()),
      count: () => q.reqCount.get().n,
    },
    // friendships are stored once per pair, the smaller id first
    social: {
      heartbeat: (u) => db.prepare('INSERT INTO social_online VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET seen=excluded.seen').run(u, Date.now()),
      online: (u) => db.prepare('SELECT u.id, u.name FROM users u JOIN social_online o ON o.user_id=u.id WHERE u.share_online=1 AND u.approved=1 AND u.suspended=0 AND o.seen>? AND u.id!=? ORDER BY u.name LIMIT 100').all(Date.now()-70000,u),
      link: (hash, room, expires) => db.prepare('INSERT INTO room_links VALUES (?,?,?)').run(hash,room,expires),
      redeem: (hash, u) => tx(() => {
        if (q.userById.get(u)?.suspended !== 0) return null;
        const l = db.prepare('SELECT * FROM room_links WHERE hash=? AND expires>?').get(hash,Date.now());
        if (!l) return null;
        const r = q.roomGet.get(l.room_id);
        if (!r || r.host===u || Date.parse(r.starts_at)+r.minutes*60000<=Date.now()) return null;
        db.prepare('DELETE FROM room_links WHERE hash=?').run(hash);
        q.rpInsert.run(r.id,u,1); q.rpJoin.run(r.id,u);
        return r;
      }),
      direct: (room,u) => { q.rpInsert.run(room,u,0); db.prepare('INSERT OR IGNORE INTO room_direct VALUES (?,?)').run(room,u); },
      isDirect: (room,u) => !!db.prepare('SELECT 1 FROM room_direct WHERE room_id=? AND user_id=?').get(room,u),
      of: (u) => q.frOf.all(u),
      ask(u, other) {
        const [a, b] = u < other ? [u, other] : [other, u];
        const f = q.frGet.get(a, b);
        if (!f) { q.frInsert.run(a, b, 'pending', u, now()); return 'asked'; }
        if (f.status === 'pending' && f.requested_by !== u) { q.frAccept.run(a, b, u); return 'accepted'; }
        return f.status;
      },
      accept(u, other) {
        const [a, b] = u < other ? [u, other] : [other, u];
        return q.frAccept.run(a, b, u).changes === 1;
      },
      remove(u, other) { const [a, b] = u < other ? [u, other] : [other, u]; q.frDelete.run(a, b); },
      presence: (u) => q.prGet.get(u) ?? null,
      setPresence: (u, state, label, endsAt, roomId) => q.prSet.run(u, state, label, endsAt, roomId, now()),
      clearPresence: (u) => q.prDelete.run(u),
      createRoom(host, minutes, startsAt, label, invite) {
        const id = randomUUID();
        tx(() => {
          q.roomInsert.run(id, host, minutes, startsAt, label, now());
          q.rpInsert.run(id, host, 1);
          for (const u of invite) q.rpInsert.run(id, u, 0);
        });
        return q.roomGet.get(id);
      },
      room: (id) => q.roomGet.get(id) ?? null,
      roomPeople: (id) => q.rpOf.all(id),
      invited: (id, u) => !!q.rpGet.get(id, u),
      inRoom: (id, u) => !!q.rpGet.get(id, u)?.joined,
      join: (id, u) => q.rpJoin.run(id, u),
      decline: (id, u) => { q.rpDelete.run(id, u); db.prepare('DELETE FROM room_direct WHERE room_id=? AND user_id=?').run(id,u); },
      invitesFor: (u) => q.rpInvites.all(u),
    },
    // a team project's document reads like a planner document (key team:<id>), for its members only
    teams: {
      create(owner, value) {
        const upgraded = upgradeDocument('team', value);
        const id = randomUUID().replace(/-/g, '').slice(0, 16);
        tx(() => {
          q.teamInsert.run(id, owner, JSON.stringify(upgraded.value), now(), now(), upgraded.fmt);
          q.tmInsert.run(id, owner, 'owner', now());
          recordMembership(id, 'project-created', owner, owner);
        });
        return id;
      },
      get: (id) => q.teamGet.get(id) ?? null,
      of: (u) => q.teamOf.all(u),
      role: (id, u) => q.tmGet.get(id, u)?.role ?? null,
      members: (id) => q.tmOf.all(id),
      doc(id) { const t = q.teamGet.get(id); return t ? { key: `team:${id}`, ...upgradeDocument(`team:${id}`, JSON.parse(t.value), t.fmt), version: t.version, updatedAt: t.updated_at } : null; },
      put(id, value, version, fmt = 1) {
        ({ value, fmt } = upgradeDocument(`team:${id}`, value, fmt));
        if (q.teamUpdate.run(JSON.stringify(value), now(), fmt, id, version).changes === 0) return { conflict: this.doc(id) };
        return { doc: this.doc(id) };
      },
      putAsMember(id, userId, sessionId, value, version, fmt) {
        return tx(() => {
          if (!activeUser(userId, sessionId) || !q.tmGet.get(id, userId)) return null;
          return this.put(id, value, version, fmt);
        }, true);
      },
      history: (id, viewer) => tx(() => q.teamOwner.get(id)?.owner === viewer ? q.thRead.all(id) : null),
      add: (id, u) => membershipWrite(() => {
        const result = q.tmInsert.run(id, u, 'member', now());
        if (result.changes) recordMembership(id, 'member-added', q.teamOwner.get(id).owner, u);
        return result;
      }),
      drop: (id, u, actor = u) => membershipWrite(() => {
        const result = q.tmDelete.run(id, u);
        if (result.changes) recordMembership(id, actor === u ? 'member-left' : 'member-removed', actor, u);
        return result;
      }),
      remove: (id) => q.teamDelete.run(id),
    },
    tokens: {
      create: (hash, kind, userId, expiresAt, data = {}) => q.tokenInsert.run(hash, kind, userId, expiresAt, JSON.stringify(data)),
      take(hash, kind) {
        const t = q.tokenGet.get(hash, kind);
        if (!t) return null;
        q.tokenDelete.run(hash);
        return t.expires_at > now() ? { ...t, data: JSON.parse(t.data) } : null;
      },
      peek(hash, kind) {
        const t = q.tokenGet.get(hash, kind);
        return t && t.expires_at > now() ? { ...t, data: JSON.parse(t.data) } : null;
      },
      clear: (userId, kind) => q.tokenDeleteKind.run(userId, kind),
      remove: (hash) => q.tokenDelete.run(hash),
    },
    passkeys: {
      add: (userId, p, name) => q.pkInsert.run(p.id, userId, p.publicKey, p.alg, p.signCount, JSON.stringify(p.transports), String(name).slice(0, 80), now()),
      get: (id) => q.pkGet.get(id) ?? null,
      of: (userId) => q.pkOf.all(userId).map((p) => ({ ...p, transports: JSON.parse(p.transports) })),
      use: (id, count) => q.pkUse.run(count, now(), id),
      remove: (id, userId) => q.pkDelete.run(id, userId),
      rename: (id, userId, name) => q.pkRename.run(name, id, userId).changes > 0,
    },
    appPasswords: {
      revokeAll: (u) => q.apRevokeAll.run(u),
      add(u, name, hash) { const id = randomUUID(); q.apInsert.run(id, u, String(name).slice(0, 80), hash, now()); return id; },
      of: (u) => q.apOf.all(u),
      byHash: (hash) => q.apByHash.get(hash) ?? null,
      use: (id) => q.apUse.run(now(), id),
      remove: (id, u) => q.apDelete.run(id, u),
    },
    apiTokens: {
      revokeAll: (u) => q.atRevokeAll.run(u),
      add(u, name, scope, hash) { const id = randomUUID(); q.atInsert.run(id, u, String(name).slice(0, 80), scope, hash, now()); return id; },
      of: (u) => q.atOf.all(u),
      byHash: (hash) => q.atByHash.get(hash) ?? null,
      use: (id) => q.atUse.run(now(), id),
      remove: (id, u) => q.atDelete.run(id, u),
    },
    davLinks: {
      get(u) { const l = q.dlGet.get(u); return l ? { ...l, state: JSON.parse(l.state) } : null; },
      users: () => q.dlAll.all().map((r) => r.user_id),
      set: (u, url, username, secret) => q.dlSet.run(u, url, username, secret, now()),
      saveState: (u, state, error = null) => q.dlState.run(JSON.stringify(state), now(), error, u),
      remove: (u) => q.dlDelete.run(u),
    },
    docs: {
      get: (u, key) => row(q.docGet.get(u, key)),
      dayVersions: (u) => q.dayVersions.get(u).versions,
      version: (u, key) => q.docVersion.get(u, key)?.version ?? 0,
      // unlike the version alone, it also tells a deleted document from one made again under the same key
      stamp: (u, key) => q.docStamp.get(u, key)?.stamp ?? null,
      // moves with every write to the database, by this process or another: while it stands, nothing read before is stale
      changes() { const { own, others } = q.changes.get(); return `${own} ${others}`; },
      range: (u, from, to) => q.docRange.all(u, from, to).map(row),
      rangeForResponse(u, from, to) {
        let batch;
        try { ({ batch } = q.docRangeBatch.get(u, from, to)); }
        catch (error) {
          // A batch can exceed SQLite's single-value size limit even when each document fits.
          if (error.errcode !== 18) throw error;
          return this.range(u, from, to);
        }
        const rows = JSON.parse(batch);
        // Preserve node:sqlite's metadata handling for counters outside the safe numeric range.
        if (rows.some(([, , , version]) => Number.isInteger(version) && !Number.isSafeInteger(version))) {
          return this.range(u, from, to);
        }
        return rows.map(([key, value, fmt, version, updatedAt]) => ({
          key, ...readFormat(key, JSON.parse(value), fmt), version, updatedAt,
        }));
      },
      // those that `worth` turns down by their stored JSON are left out without being parsed
      all: (u, worth) => (worth ? q.docAll.all(u).filter((r) => !upToDate(r.key, r.fmt) || worth(r.key, r.value)) : q.docAll.all(u)).map(row),
      // write only if the caller saw the latest version (0 = "I believe it does not exist yet")
      put(u, key, value, version, fmt = 1, authorize) {
        ({ value, fmt } = upgradeDocument(key, value, fmt));
        return tx(() => {
        // Hold the write lock while checking authorization so it cannot change before commit.
        if (authorize && !authorize()) return { unauthorized: true };
        const previous = /^(day|week|month|quarter):/.test(key) ? row(q.docGet.get(u, key))?.value : null;
        const json = JSON.stringify(value);
        if (version === 0) {
          try { q.docInsert.run(u, key, json, now(), fmt); } catch { return { conflict: row(q.docGet.get(u, key)) }; }
        } else if (q.docUpdate.run(json, now(), fmt, u, key, version).changes === 0) {
          return { conflict: row(q.docGet.get(u, key)) };
        }
        // Tell the writer which other documents changed in this transaction.
        const related = [];
        if (key.startsWith('day:')) {
          // a repeating task planned on a day is one with its task in the lists: ticked here it moves on there, and
          // unticked it comes back, unless it has been done again or given another date since
          const was = new Map((previous?.tasks ?? []).map((t) => [t.id, !!t.done]));
          const planned = (value.tasks ?? []).filter((t) => t.plannedRepeat && !!t.done !== (was.get(t.id) ?? false));
          const inbox = planned.length ? row(q.docGet.get(u, 'inbox')) : null;
          if (inbox?.value) {
            const items = inbox.value.items.map((t) => {
              const copy = t.repeat && planned.find((x) => x.plannedRepeat.id === t.id);
              if (!copy) return t;
              const p = copy.plannedRepeat, count = t.doneCount ?? 0;
              if (copy.done) return p.due === t.due && p.start === t.start && p.doneCount === count
                ? { ...t, ...rollOn(t, planningDay(new Date(), dayStartOf(row(q.docGet.get(u, 'settings'))?.value))) } : t;
              const before = { ...t, due: p.due, start: p.start, doneCount: p.doneCount || undefined, lastDone: undefined, done: false, doneAt: undefined };
              if (count !== p.doneCount + 1 || !t.lastDone) return t;
              const moved = { ...before, ...rollOn(before, t.lastDone) };
              return moved.due === t.due && moved.start === t.start && !!moved.done === !!t.done ? before : t;
            });
            if (items.some((t, n) => t !== inbox.value.items[n])) {
              q.docUpdate.run(JSON.stringify({ ...inbox.value, items }), now(), inbox.fmt, u, 'inbox', inbox.version);
              related.push('inbox');
            }
          }
        }
        // a to-do handed down the plans is one to-do: its other copies follow
        const plans = new Map();
        const plan = (k) => { if (!plans.has(k)) plans.set(k, row(q.docGet.get(u, k))); return plans.get(k)?.value; };
        for (const [k, next] of chainTicks(key, previous, value, {
          get: plan, find: (kind, parent) => q.docMention.all(u, `${kind}:`, `${kind};`, parent).map(({ key: k }) => [k, plan(k)]),
        })) {
          q.docUpdate.run(JSON.stringify(next), now(), plans.get(k).fmt, u, k, plans.get(k).version);
          related.push(k);
        }
        const doc = row(q.docGet.get(u, key));
        if (related.length) doc.related = related;
        return { doc };
        }, !!authorize);
      },
      importAll: (u, docs) => tx(() => {
        for (const { key, value, fmt } of docs) {
          const checked = validateDocument(key, value, fmt);
          q.docUpsert.run(u, key, checked.json, now(), checked.fmt);
        }
      }),
    },
    /** A consistent copy of the whole database into a new file, while it is in use. */
    backupTo: (file) => db.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`),
    /** The first version kept one planner without accounts; the first account to be created takes it over. */
    claimLegacy(userId) {
      if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'docs'").get()) return 0;
      const n = db.prepare('INSERT OR IGNORE INTO user_docs (user_id, key, value, version, updated_at) SELECT ?, key, value, version, updated_at FROM docs').run(userId).changes;
      db.exec('DROP TABLE docs');
      return n;
    },
  };
}
