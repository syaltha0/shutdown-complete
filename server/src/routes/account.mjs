import { randomBytes } from 'node:crypto';
import { deleteCookie } from 'hono/cookie';
import QRCode from 'qrcode';
import { describeAgent, newRecoveryCodes, newTotpSecret, otpauthUrl, randomToken, sha256, validEmail, verifyTotp } from '../auth.mjs';
import { mailEnabled, sendEmailChange, sendPasswordChanged } from '../mail.mjs';
import { hashPassword, verifyPassword } from '../password.mjs';
import { b64url, verifyRegistration } from '../webauthn.mjs';

/** @param {import('hono').Hono} app */
export function accountRoutes(app, {
  db, me, uid, fail, body, limited, publicUser, LANGS, recoveryWindow, recoveryExpiry, weakness,
  rpIdOf, rememberChallenge, takeChallenge, baseUrl, securityEvent, COOKIE,
}) {
  app.get('/api/account/calendar-feed', (c) => c.json(db.feeds.get(uid(c)) ?? null));
  app.post('/api/account/calendar-feed', async (c) => {
    const b = await body(c);
    if (typeof b.timezone !== 'string' || !/^[A-Za-z0-9_+\-/]+$/.test(b.timezone)) return fail(c, 'invalid-timezone');
    try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { return fail(c, 'invalid-timezone'); }
    const options = [b.tasks, b.busy, b.bills, b.assessments];
    if (options.some((value) => value !== undefined && typeof value !== 'boolean')) return fail(c, 'invalid-options');
    const token = randomBytes(32).toString('base64url');
    db.feeds.set(uid(c), sha256(token), b.timezone, {
      tasks: b.tasks === true, busy: b.busy === true, bills: b.bills === true, assessments: b.assessments === true,
    });
    c.header('Cache-Control', 'no-store');
    return c.json({ path: `/ics/${token}.ics` });
  });
  app.delete('/api/account/calendar-feed', (c) => { db.feeds.remove(uid(c)); return c.json(null); });

  app.get('/api/account', (c) => c.json({ ...publicUser(me(c).user), mail: mailEnabled }));

  app.patch('/api/account', async (c) => {
    const b = await body(c);
    const fields = {};
    if (typeof b.name === 'string' && b.name.trim()) fields.name = b.name.trim().slice(0, 80);
    if (LANGS.has(b.lang)) fields.lang = b.lang;
    db.users.set(uid(c), fields);
    return c.json(publicUser(db.users.byId(uid(c))));
  });

  app.post('/api/account/email', async (c) => {
    if (!mailEnabled) return fail(c, 'smtp-disabled', 409);
    const b = await body(c);
    const user = db.users.byId(uid(c));
    if (!user || user.suspended || user.must_change) return fail(c, 'signed-out', 401);
    if (limited(`email-change:${user.id}`, 5, recoveryWindow)) return fail(c, 'too-many', 429);
    if (typeof b?.current !== 'string' || !verifyPassword(b.current, user.password)) return fail(c, 'wrong', 401);
    if (typeof b.email !== 'string' || !validEmail(b.email) || /[<>,;:"()\x00-\x1f\x7f]/.test(b.email)) return fail(c, 'invalid-email');
    const email = b.email.trim();
    const existing = db.users.byEmail(email);
    if (existing?.id === user.id) return fail(c, 'email-same');
    if (existing) return fail(c, 'taken', 409);

    const token = randomToken();
    const hash = sha256(token);
    db.transaction(() => {
      db.tokens.clear(user.id, 'email-change');
      db.tokens.create(hash, 'email-change', user.id, recoveryExpiry(), {
        email, from: user.email, password: sha256(user.password),
      });
    });
    if (!await sendEmailChange(user, email, token)) {
      db.tokens.remove(hash);
      return fail(c, 'email-send-failed', 502);
    }
    return c.json({ ok: true });
  });

  app.post('/api/account/password', async (c) => {
    const { user, session } = me(c);
    const b = await body(c);
    if (limited(`pw:${user.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    if (!verifyPassword(b.current || '', user.password)) return fail(c, 'wrong', 401);
    const weak = weakness(b.password, user.email, user.name);
    if (weak) return fail(c, `weak-${weak}`);
    if (user.must_change && verifyPassword(b.password, user.password)) return fail(c, 'same');
    db.tx(() => {
      db.users.set(user.id, { password: hashPassword(b.password), must_change: 0 });
      db.sessions.removeOthers(user.id, session.id);
      db.apiTokens.revokeAll(user.id);
    });
    sendPasswordChanged(user);
    return c.json({ ok: true });
  });

  app.get('/api/account/sessions', (c) => {
    const { user, session } = me(c);
    return c.json(db.sessions.of(user.id).map((s) => ({
      id: s.id, device: describeAgent(s.ua), ip: s.ip, created: s.created_at, lastSeen: s.last_seen, remember: !!s.remember, current: s.id === session.id,
    })));
  });
  app.delete('/api/account/sessions/:id', (c) => { db.sessions.remove(c.req.param('id'), uid(c)); return c.json({ ok: true }); });
  app.post('/api/account/sessions/others', (c) => { db.sessions.removeOthers(uid(c), me(c).session.id); return c.json({ ok: true }); });

  // two-step sign-in: start (a new secret and its QR code), confirm with a code, turn off with the password
  app.post('/api/account/totp/start', async (c) => {
    const { user } = me(c);
    if (user.totp_enabled) return fail(c, 'already', 409);
    const secret = newTotpSecret();
    db.users.set(user.id, { totp_secret: secret, totp_last_step: 0 });
    const uri = otpauthUrl(secret, user.email);
    const qr = await QRCode.toString(uri, { type: 'svg', margin: 0, color: { dark: '#0a0a0a', light: '#ffffff' } });
    return c.json({ secret, uri, qr });
  });

  const stillSignedIn = (userId, sessionId) => db.sessions.of(userId).some((s) => s.id === sessionId);

  app.post('/api/account/totp/enable', async (c) => {
    const { user, session } = me(c);
    const b = await body(c);
    if (user.totp_enabled || !user.totp_secret) return fail(c, 'not-started', 409);
    const step = verifyTotp(user.totp_secret, b.code);
    if (step == null) return fail(c, 'bad-code', 401);
    const { codes, hashes } = newRecoveryCodes();
    // the body was awaited: another request may have revoked this session or finished the same change meanwhile
    const done = db.transaction(() => {
      if (!stillSignedIn(user.id, session.id) || db.users.byId(user.id)?.totp_enabled) return false;
      db.users.set(user.id, { totp_enabled: 1, totp_last_step: step, recovery: JSON.stringify(hashes) });
      db.sessions.removeOthers(user.id, session.id);
      return true;
    });
    if (!done) return fail(c, 'not-started', 409);
    return c.json({ ok: true, recoveryCodes: codes });
  });

  app.post('/api/account/totp/disable', async (c) => {
    const { user, session } = me(c);
    const b = await body(c);
    if (limited(`pw:${user.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    if (!verifyPassword(b.password || '', user.password)) return fail(c, 'wrong', 401);
    const done = db.transaction(() => {
      if (!stillSignedIn(user.id, session.id)) return false;
      db.users.set(user.id, { totp_enabled: 0, totp_secret: null, recovery: '[]', totp_last_step: 0 });
      db.sessions.removeOthers(user.id, session.id);
      return true;
    });
    if (!done) return fail(c, 'signed-out', 401);
    return c.json({ ok: true });
  });

  app.post('/api/account/totp/recovery', async (c) => {
    const { user } = me(c);
    const b = await body(c);
    if (!user.totp_enabled) return fail(c, 'not-enabled', 409);
    if (limited(`pw:${user.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    if (!verifyPassword(b.password || '', user.password)) return fail(c, 'wrong', 401);
    const { codes, hashes } = newRecoveryCodes();
    db.users.set(user.id, { recovery: JSON.stringify(hashes) });
    return c.json({ recoveryCodes: codes });
  });

  // the account's passkeys
  app.get('/api/account/passkeys', (c) => c.json(db.passkeys.of(uid(c)).map((p) => ({ id: p.id, name: p.name, created: p.created_at, lastUsed: p.last_used }))));

  app.post('/api/account/passkeys/options', (c) => {
    const { user } = me(c);
    return c.json({
      challenge: rememberChallenge(user.id),
      rp: { name: 'Shutdown Complete', id: rpIdOf(c) },
      user: { id: b64url(Buffer.from(user.id)), name: user.email, displayName: user.name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -8 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
      excludeCredentials: db.passkeys.of(user.id).map((p) => ({ type: 'public-key', id: p.id, transports: p.transports })),
      attestation: 'none',
      timeout: 120000,
    });
  });

  app.post('/api/account/passkeys', async (c) => {
    const { user } = me(c);
    const b = await body(c);
    const ch = takeChallenge(b.credential?.response?.clientDataJSON);
    if (!ch || ch.userId !== user.id) return fail(c, 'expired', 410);
    try {
      const p = verifyRegistration(b.credential, { challenge: ch.challenge, origin: baseUrl(c), rpId: rpIdOf(c) });
      if (db.passkeys.get(p.id)) return fail(c, 'already', 409);
      db.passkeys.add(user.id, p, String(b.name || '').trim() || 'Passkey');
      return c.json({ ok: true });
    } catch {
      return fail(c, 'bad-passkey', 400);
    }
  });

  app.delete('/api/account/passkeys/:id', (c) => { db.passkeys.remove(c.req.param('id'), uid(c)); return c.json({ ok: true }); });
  app.patch('/api/account/passkeys/:id', async (c) => {
    const { name } = await body(c);
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) return fail(c, 'name', 400);
    if (!db.passkeys.rename(c.req.param('id'), uid(c), name.trim())) return fail(c, 'missing', 404);
    securityEvent(c, 'account.passkey-rename', uid(c));
    return c.json({ ok: true });
  });

  app.post('/api/account/delete', async (c) => {
    const { user, session } = me(c);
    const b = await body(c);
    if (limited(`pw:${user.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    const result = db.transaction(() => {
      const current = db.users.activeSession(user.id, session.id);
      if (!current) return 'signed-out';
      if (!verifyPassword(b.password || '', current.password)) return 'wrong';
      if (db.users.lastActiveAdmin(user.id) && db.users.count() > 1) return 'last-admin';
      db.users.remove(user.id);
      return null;
    }, true);
    if (result) return fail(c, result, result === 'last-admin' ? 409 : 401);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
}

/** @param {import('hono').Hono} app */
export function accountIntegrationRoutes(app, { db, me, uid, fail, body, limited, dav, syncer, baseUrl, securityEvent }) {
  // app passwords for CalDAV apps: listed, made (shown once), revoked
  const davInfo = (c) => ({ passwords: dav.list(uid(c)), url: `${baseUrl(c)}/dav/`, user: me(c).user.email });
  app.get('/api/account/app-passwords', (c) => c.json(davInfo(c)));
  app.delete('/api/account/app-passwords', (c) => {
    db.appPasswords.revokeAll(uid(c));
    securityEvent(c, 'account.app-passwords-revoke', uid(c));
    return c.json(davInfo(c));
  });
  app.post('/api/account/app-passwords', async (c) => {
    if (limited(`app-pw:${uid(c)}`, 20, 3600_000)) return fail(c, 'too-many', 429);
    const name = String((await body(c)).name || '').trim().slice(0, 80);
    if (!name) return fail(c, 'name');
    const password = dav.create(uid(c), name);
    return c.json({ ...davInfo(c), password });
  });
  // the link to a Nextcloud: its state, made (after the address and password are tried), synced now, undone
  app.get('/api/account/nextcloud', (c) => { if (limited(`nextcloud-read:${uid(c)}`, 120, 60_000)) return fail(c, 'too-many', 429); return c.json(syncer.status(uid(c))); });
  app.put('/api/account/nextcloud/lists/:id', async (c) => {
    const b = await body(c);
    if (typeof b.published !== 'boolean' || !syncer.publish(uid(c), c.req.param('id'), b.published)) return fail(c, 'missing', 400);
    return c.json(syncer.status(uid(c)));
  });
  app.put('/api/account/nextcloud/calendars', async (c) => {
    if (limited(`nextcloud-choice:${uid(c)}`, 60, 60_000)) return fail(c, 'too-many', 429);
    if (!syncer.choose(uid(c), await body(c))) return fail(c, 'missing', 400);
    return c.json(syncer.status(uid(c)));
  });
  app.put('/api/account/nextcloud', async (c) => {
    if (limited(`nextcloud:${uid(c)}`, 20, 3600_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    if (!b.url || !b.username || !b.password) return fail(c, 'missing');
    const r = await syncer.connect(uid(c), { url: b.url, username: String(b.username).trim(), password: String(b.password).trim(), timezone: b.timezone }, !!me(c).user.is_admin);
    if (r.error) return fail(c, r.error, 400);
    return c.json(syncer.status(uid(c)));
  });
  app.post('/api/account/nextcloud/sync', async (c) => { if (limited(`nextcloud-sync:${uid(c)}`, 30, 60_000)) return fail(c, 'too-many', 429); const result = await syncer.sync(uid(c)); return c.json({ ...syncer.status(uid(c)), result }); });
  app.delete('/api/account/nextcloud', (c) => { syncer.disconnect(uid(c)); return c.json(null); });
  app.delete('/api/account/app-passwords/:id', (c) => { dav.remove(uid(c), c.req.param('id')); return c.json(davInfo(c)); });

  // scoped API tokens for self-hosted automations: listed, made (shown once), revoked
  const API_TOKEN_SCOPES = new Set(['capture', 'read']);
  const apiTokensInfo = (c) => ({
    tokens: db.apiTokens.of(uid(c)).map((t) => ({ id: t.id, name: t.name, scope: t.scope, created: t.created_at, lastUsed: t.last_used })),
    url: `${baseUrl(c)}/api/v1/tasks`,
  });
  app.get('/api/account/api-tokens', (c) => c.json(apiTokensInfo(c)));
  app.delete('/api/account/api-tokens', (c) => {
    db.apiTokens.revokeAll(uid(c));
    securityEvent(c, 'account.api-tokens-revoke', uid(c));
    return c.json(apiTokensInfo(c));
  });
  app.post('/api/account/api-tokens', async (c) => {
    if (limited(`api-tok-add:${uid(c)}`, 20, 3600_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const name = String(b.name || '').trim().slice(0, 80);
    const scope = String(b.scope || '').trim();
    if (!name) return fail(c, 'name');
    if (!API_TOKEN_SCOPES.has(scope)) return fail(c, 'scope');
    const token = `sc_${randomToken()}`;
    const { user, session } = me(c);
    const created = db.transaction(() => {
      if (!db.users.activeSession(user.id, session.id)) return false;
      db.apiTokens.add(user.id, name, scope, sha256(token));
      return true;
    }, true);
    if (!created) return fail(c, 'signed-out', 401);
    securityEvent(c, 'account.api-token-add', uid(c));
    return c.json({ ...apiTokensInfo(c), token }, 201);
  });
  app.delete('/api/account/api-tokens/:id', (c) => {
    db.apiTokens.remove(c.req.param('id'), uid(c));
    return c.json(apiTokensInfo(c));
  });
}
