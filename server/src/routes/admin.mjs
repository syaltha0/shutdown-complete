import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { passwordProblem, randomToken, sha256, validEmail } from '../auth.mjs';
import { uploadLimit } from '../backup.mjs';
import { feedStatus } from '../calendar.mjs';
import { appOrigin as APP_URL, mailEnabled, sendApproved, sendInvite, sendPasswordChanged, sendTestMail } from '../mail.mjs';
import { hashPassword, verifyPassword } from '../password.mjs';
import { releaseChecker, storage, warnings } from '../server-status.mjs';

/** @param {import('hono').Hono} app */
export function adminRoutes(app, {
  db, me, uid, fail, body, limited, baseUrl, lang, mailBaseUrl, bk, syncer, push, DATA_DIR, SOURCE_URL,
  signupMode, signupsOpen, signupDomains, signupNote, announcement, MODES, passwordPolicy,
  checkSignupMode, securityEvent,
}) {
  app.use('/api/admin/*', async (c, next) => {
    const { user } = me(c);
    if (!user.is_admin || user.suspended) return fail(c, 'forbidden', 403);
    await next();
  });

  const DOMAIN = /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;
  const domainsFrom = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/))
    .map((d) => String(d).trim().toLowerCase().replace(/^@+/, '')).filter((d) => DOMAIN.test(d)))].slice(0, 50);

  function adminWrite(c, write) {
    return db.adminWrite(uid(c), me(c).session.id, write) ?? fail(c, 'forbidden', 403);
  }
  const inviteRow = (i) => ({ id: i.id, created: i.created_at, expires: i.expires_at, maxUses: i.max_uses, uses: i.uses, note: i.note, email: i.email || '',
    live: (!i.expires_at || i.expires_at > new Date().toISOString()) && (i.max_uses == null || i.uses < i.max_uses) });
  const userRows = () => db.users.list(true).map((u) => ({ id: u.id, email: u.email, name: u.name, isAdmin: !!u.is_admin, verified: !!u.email_verified,
    totp: !!u.totp_enabled, approved: !!u.approved, mustChange: !!u.must_change, created: u.created_at, suspended: !!u.suspended, lastSeen: u.last_seen, bytes: u.bytes }));
  app.get('/api/admin/security-log', c => {
    const limit = Math.min(50, Math.max(1, Math.floor(Number(c.req.query('limit')) || 50)));
    const cursor = Number(c.req.query('before'));
    const before = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : Number.MAX_SAFE_INTEGER;
    const group = ['login.', 'admin.', 'settings.'].includes(c.req.query('group')) ? c.req.query('group') : '';
    return c.json({items: db.securityLog.list(limit, before, group)});
  });
  app.get('/api/admin/state', (c) => c.json({
    signups: signupsOpen(), mode: signupMode(), domains: signupDomains(), note: signupNote(), mail: mailEnabled, users: userRows(), invites: db.invites.list().map(inviteRow),
    requests: requestRows(), policy: passwordPolicy(), announcement: announcement(false),
  }));

  /**
   * Choose the password rules. Turning the strong rules on asks the owner for their current password and, unless it
   * already meets them, a new one that does. Everyone else picks a new password at their next sign-in (one that already
   * meets the rules is accepted then without a change). Going back to the basic rules lets everyone be.
   */
  app.put('/api/admin/password-policy', async (c) => {
    const { session } = me(c);
    const b = await body(c);
    let changedUser;
    const result = adminWrite(c, (user) => {
      if (b.policy !== 'strong') {
        db.meta.set('password_policy', 'basic');
        db.users.forgetPolicyFlags();
        return c.json({ policy: 'basic' });
      }
      if (limited(`pw:${user.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
      if (!verifyPassword(b.current || '', user.password)) return fail(c, 'wrong', 401);
      const fits = !passwordProblem(b.current, user.email, user.name, 'strong');
      if (!fits) {
        if (!b.password) return fail(c, 'own-password', 409);
        const weak = passwordProblem(b.password, user.email, user.name, 'strong');
        if (weak) return fail(c, `weak-${weak}`);
        db.users.set(user.id, { password: hashPassword(b.password) });
        db.sessions.removeOthers(user.id, session.id);
        db.apiTokens.revokeAll(user.id);
        changedUser = user;
      }
      db.meta.set('password_policy', 'strong');
      db.users.askNewPasswords(user.id);
      return c.json({ policy: 'strong', changed: !fits });
    });
    if (changedUser) sendPasswordChanged(changedUser);
    return result;
  });
  app.put('/api/admin/announcement', async (c) => {
    const b = await body(c);
    if (typeof b.text !== 'string' || b.text.length > 200 || (b.until != null && (typeof b.until !== 'string' || !Number.isFinite(Date.parse(b.until))))) return fail(c, 'invalid');
    const text = b.text.replace(/[\r\n]+/g, ' ').trim();
    const value = text ? { text, until: b.until ? new Date(b.until).toISOString() : null } : null;
    return adminWrite(c, () => {
      db.meta.set('announcement', JSON.stringify(value));
      return c.json({ announcement: value });
    });
  });
  app.put('/api/admin/state', async (c) => {
    const b = await body(c);
    return adminWrite(c, () => {
      if (typeof b.signups === 'boolean') db.meta.set('signups', b.signups ? 'open' : 'closed');
      if (MODES.has(b.mode)) db.meta.set('signups', b.mode);
      if (b.domains !== undefined) db.meta.set('signup_domains', domainsFrom(b.domains).join(','));
      if (typeof b.note === 'string') db.meta.set('signup_note', b.note.replace(/\r/g, '').trim().slice(0, 400));
      return c.json({ signups: signupsOpen(), mode: signupMode(), domains: signupDomains(), note: signupNote() });
    });
  });
  const requestRows = () => db.requests.list().map((r) => ({ id: r.id, email: r.email, note: r.note, created: r.created_at }));
  /** Say yes to an invite request: an invite for that address (one use, a week), sent by e-mail when it is set up. */
  app.post('/api/admin/requests/:id/invite', async (c) => {
    const r = db.requests.get(c.req.param('id'));
    if (!r) return fail(c, 'gone', 404);
    const token = randomToken();
    db.invites.create({ tokenHash: sha256(token), createdBy: uid(c), note: '', email: r.email, maxUses: 1, expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString() });
    db.requests.remove(r.id);
    const link = `${baseUrl(c)}/register?invite=${token}`;
    const sent = !!(mailEnabled && await sendInvite(r.email, r.lang, me(c).user.name, token, 7));
    return c.json({ link, sent, email: r.email, requests: requestRows(), invites: db.invites.list().map(inviteRow) });
  });
  app.delete('/api/admin/requests/:id', (c) => { db.requests.remove(c.req.param('id')); return c.json({ requests: requestRows() }); });

  /** Let a waiting account in (and tell its owner, when there is e-mail). */
  app.post('/api/admin/users/:id/approve', async (c) => {
    const u = db.users.byId(c.req.param('id'));
    if (!u) return fail(c, 'gone', 404);
    if (!u.approved) {
      db.users.set(u.id, { approved: 1 });
      adminAction(c, 'approve', uid(c), u.id);
      if (mailEnabled) await sendApproved(u, `${mailBaseUrl}/login`);
    }
    return c.json({ users: userRows() });
  });
  // Single integration point for the upcoming administrative audit log.
  function adminAction(c, kind, actor, target) { securityEvent(c, 'admin.' + kind, actor, target); }
  async function manageAccount(c, kind) {
    const b = await body(c);
    return adminWrite(c, (actor) => {
      const target = db.users.byId(c.req.param('id'));
      if (!target) return fail(c, 'gone', 404);
      if (kind === 'delete' && !target.approved && !target.is_admin && !db.docs.all(target.id).length) {
        db.users.remove(target.id);
        return c.json({ users: userRows() });
      }
      if (['delete', 'suspend', 'demote'].includes(kind)) {
        if (db.users.lastActiveAdmin(target.id)) return fail(c, 'last-admin', 409);
        if (actor.id === target.id) return fail(c, 'invalid');
      }
      if (['delete', 'promote', 'demote'].includes(kind)) {
        if (limited(`pw:${actor.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
        if (!verifyPassword(b.current || '', actor.password)) return fail(c, 'wrong', 403);
      }
      if (kind === 'delete') db.users.remove(target.id, actor.id);
      if (kind === 'suspend' || kind === 'resume') db.users.set(target.id, { suspended: kind === 'suspend' ? 1 : 0 });
      if (kind === 'promote' || kind === 'demote') db.users.set(target.id, { is_admin: kind === 'promote' ? 1 : 0 });
      if (kind === 'reset-password') {
        db.users.set(target.id, { must_change: 2 });
        db.apiTokens.revokeAll(target.id);
      }
      if (['suspend', 'logout', 'reset-password'].includes(kind)) db.sessions.removeAll(target.id);
      adminAction(c, kind, actor.id, target.id);
      return c.json({ users: userRows() });
    });
  }
  for (const kind of ['suspend', 'resume', 'logout', 'reset-password', 'promote', 'demote']) app.post(`/api/admin/users/:id/${kind}`, c => manageAccount(c, kind));
  app.delete('/api/admin/users/:id', c => manageAccount(c, 'delete'));
  /** A new invite link: for one person or several, for a few days or until it is revoked. The link is shown only now. */
  app.post('/api/admin/invites', async (c) => {
    const b = await body(c);
    const days = Number(b.days), uses = Number(b.uses);
    const email = String(b.email || '').trim().toLowerCase();
    if (email && !validEmail(email)) return fail(c, 'invalid-email');
    const token = randomToken();
    const result = db.adminWrite(uid(c), me(c).session.id, (user) => {
      if (email && db.users.byEmail(email)) return { error: fail(c, 'taken', 409) };
      const id = db.invites.create({
        tokenHash: sha256(token), createdBy: user.id, note: b.note || '', email,
        expiresAt: days > 0 ? new Date(Date.now() + Math.min(days, 365) * 24 * 3600_000).toISOString() : null,
        maxUses: uses > 0 ? Math.min(Math.floor(uses), 1000) : null,
      });
      return { id, name: user.name };
    });
    if (!result) return fail(c, 'forbidden', 403);
    if (result.error) return result.error;
    const link = `${baseUrl(c)}/register?invite=${token}`;
    // with e-mail set up, an invite for an address goes out by itself
    const sent = !!(email && mailEnabled && await sendInvite(email, lang(b.lang), result.name, token, days > 0 ? Math.min(days, 365) : 0));
    return c.json({ id: result.id, link, sent, invites: db.invites.list().map(inviteRow) });
  });
  const runningVersion = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
  const fetchRelease = releaseChecker(SOURCE_URL, runningVersion);
  let releasePending;
  const checkRelease = async () => {
   let saved; try { saved = JSON.parse(db.meta.get('status_release', 'null')); } catch {}
   if(saved && saved.source === SOURCE_URL && Date.now()-saved.at < 86400000) return saved.value;
   if(releasePending) return releasePending;
   releasePending = (async () => { const value = await fetchRelease(); db.meta.set('status_release', JSON.stringify({source:SOURCE_URL,at:Date.now(),value})); return value; })();
   try { return await releasePending; } finally { releasePending = null; }
  };
  app.get('/api/admin/server-status', async (c) => {
   if (limited(`status:${uid(c)}`, 30, 60000)) return fail(c, 'too-many', 429);
   const list = bk.list(), users = db.users.list(), links = users.map(u => syncer.status(u.id)).filter(x => x?.url);
   const next = new Date(); next.setHours(bk.hour,0,0,0); if(next <= new Date()) next.setDate(next.getDate()+1);
   const result = { version: runningVersion, release: await checkRelease(), uptime: Math.floor(process.uptime()),
   backup: { last: list[0] ? {at:list[0].at,size:list[0].size} : null, attempt: bk.status(), count:list.length, keep:bk.keep, next:bk.hour>=0?next.toISOString():null },
   storage:await storage(DATA_DIR), accounts:users.length, pending:db.requests.count()+users.filter(u=>!u.approved).length,
   push:db.push.all().length, config:{vapid:!!push.publicKey,smtp:mailEnabled,appUrl:!!APP_URL},
   nextcloud:{count:links.length, last:links.map(x=>x.lastSync).filter(Boolean).sort().at(-1)??null,errors:links.filter(x=>x.error).length}, calendars:feedStatus() };
   const signupModeProblem = checkSignupMode();
   const statusWarnings = warnings(result);
   if (signupModeProblem) statusWarnings.push('signupModeInvalid');
   return c.json({...result,warnings:statusWarnings});
  });
  // Both connection tests share one per-account limit, including unsuccessful attempts.
  app.post('/api/admin/test-email', async (c) => {
   if (limited(`connection-test:${uid(c)}`, 3, 60000)) return fail(c, 'too-many', 429);
   if (!mailEnabled) return fail(c, 'smtp-disabled', 409);
   if (!await sendTestMail(me(c).user)) return fail(c, 'mail-failed', 502);
   return c.json({ ok: true });
  });
  app.post('/api/admin/test-push', async (c) => {
   if (limited(`connection-test:${uid(c)}`, 3, 60000)) return fail(c, 'too-many', 429);
   const error = await push.test(uid(c));
   if (error) return fail(c, error, error === 'push-failed' ? 502 : 409);
   return c.json({ ok: true });
  });
  // ---- backups of the whole server (backup.mjs) ----
  app.get('/api/admin/backups', (c) => { c.header('Cache-Control', 'no-store'); return c.json({ list: bk.list(), keep: bk.keep, hour: bk.hour }); });
  app.post('/api/admin/backups', async (c) => {
    if (limited(`backup:${uid(c)}`, 12, 3600_000)) return fail(c, 'too-many', 429);
    await bk.make('manual');
    return c.json({ list: bk.list(), keep: bk.keep, hour: bk.hour });
  });
  app.get('/api/admin/backups/:name', async (c) => {
    const name = c.req.param('name');
    const stream = await bk.open(name);
    if (!stream) return fail(c, 'not-found', 404);
    return new Response(stream, { headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${name}"` } });
  });
  app.post('/api/admin/backups/upload', async (c) => {
    if (limited(`backup:${uid(c)}`, 12, 3600_000)) return fail(c, 'too-many', 429);
    const declared = Number(c.req.header('content-length'));
    if (declared > uploadLimit()) return c.json({ error: 'too-large' }, 413, { Connection: 'close' });
    if (!c.req.raw.body) return fail(c, 'damaged');
    const r = await bk.upload(Readable.fromWeb(c.req.raw.body));
    if (r.error) return r.error === 'too-large' ? c.json({ error: r.error }, 413, { Connection: 'close' }) : fail(c, r.error, 400);
    return c.json({ list: bk.list(), keep: bk.keep, hour: bk.hour, name: r.name });
  });
  // Confirm the administrator before preparing the restore, then recheck authority before publishing it.
  app.post('/api/admin/backups/:name/restore', async (c) => {
    const b = await body(c);
    const actor = db.users.adminSession(uid(c), me(c).session.id);
    if (!actor) return fail(c, 'forbidden', 403);
    if (limited(`pw:${actor.id}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    if (!verifyPassword(b.password || '', actor.password)) return fail(c, 'wrong', 403);
    const r = await bk.restore(c.req.param('name'), (publish) =>
      db.adminWrite(actor.id, me(c).session.id, (current) => current.password === actor.password ? publish() : null));
    if (r.error) {
      const status = { 'not-found': 404, 'too-large': 413, 'restore-pending': 409, forbidden: 403 };
      return fail(c, r.error, status[r.error] ?? 400);
    }
    console.log(`Restore of ${c.req.param('name')} asked for by account ${uid(c)}: stopping so it is put in place at the next start.`);
    setTimeout(() => process.exit(0), 800);
    return c.json({ ok: true, restarting: true });
  });
  app.delete('/api/admin/invites/:id', (c) => { db.invites.remove(c.req.param('id')); return c.json({ invites: db.invites.list().map(inviteRow) }); });
}
