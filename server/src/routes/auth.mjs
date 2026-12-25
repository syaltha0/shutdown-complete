import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { deleteCookie } from 'hono/cookie';
import { clearLimit, randomToken, sha256, useRecoveryCode, validEmail, verifyTotp } from '../auth.mjs';
import { appOrigin as APP_URL, mailEnabled, sendEmailChanged, sendPasswordChanged, sendRequest, sendReset, sendVerify, sendWaiting } from '../mail.mjs';
import { clientIp } from '../net.mjs';
import { hashPassword, verifyPassword } from '../password.mjs';
import { verifyAssertion } from '../webauthn.mjs';

// Bots: a sign-up form carries a signed note of when it was handed out, and a field people never see. A form sent back
// within a few seconds, or with that field filled in, is not from a person. No third-party service is involved.
export function signupForm(db) {
  const FORM_MIN = 3000, FORM_MAX = 24 * 3600_000;
  const formSecret = db.meta.get('form_secret') || (() => { const k = randomBytes(32).toString('hex'); db.meta.set('form_secret', k); return k; })();
  const formSign = (ts) => createHmac('sha256', formSecret).update(`signup:${ts}`).digest('base64url');
  const formToken = () => { const ts = Date.now(); return `${ts}.${formSign(ts)}`; };
  /** null when the form looks human; otherwise why not ('too-fast' comes with how long to wait). */
  function formProblem(b) {
    if (String(b.website || '').trim()) return { error: 'try-again' };
    const [ts, sig] = String(b.form || '').split('.');
    const t = Number(ts), want = formSign(t);
    if (!t || !sig || sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return { error: 'try-again' };
    const age = Date.now() - t;
    if (age < FORM_MIN) return { error: 'too-fast', wait: FORM_MIN - age };
    if (age > FORM_MAX) return { error: 'try-again' };
    return null;
  }

  return { formToken, formProblem };
}

/** @param {import('hono').Hono} app */
export function authRoutes(app, {
  db, body, fail, limited, current, startSession, publicUser, COOKIE, baseUrl, lang, mailBaseUrl, SOURCE_URL,
  signupMode, signupsOpen, signupDomains, signupNote, announcement, MODES, passwordPolicy, weakness,
  formToken, formProblem, recoveryWindow, recoveryExpiry, rpIdOf, rememberChallenge, takeChallenge,
  securityEvent, auditRequests,
}) {
  const domainOk = (email) => {
    const list = signupDomains(), host = String(email).trim().toLowerCase().split('@')[1] || '';
    return !list.length || list.some((d) => host === d || host.endsWith(`.${d}`));
  };
  const inviteOf = (token) => (token ? db.invites.valid(sha256(String(token))) : null);

  app.get('/api/auth/state', (c) => {
    const me = current(c);
    const mode = signupMode();
    // the owner sees a dot on Settings while accounts wait for approval or people ask for an invite
    const attention = me?.user.is_admin ? db.requests.count() + db.users.list().filter((u) => !u.approved).length : undefined;
    return c.json({ setup: db.users.count() === 0, signups: signupsOpen(), invites: mode === 'invite', approval: mode === 'approve', attention,
      domains: mode === 'open' ? signupDomains() : [], note: me ? undefined : signupNote() || undefined, form: me ? undefined : formToken(),
      announcement: me ? announcement() : undefined, policy: passwordPolicy(), mail: mailEnabled, source: SOURCE_URL, user: me ? publicUser(me.user) : null });
  });

  // Auth state is registered before the audit middleware, which also covers signed-in routes.
  app.use('/api/*', auditRequests);

  /**
   * Someone asks for an invite while sign-ups are by invitation. The same bot checks as a sign-up; the answer is the same
   * whether or not the address already has an account, so this cannot be used to find out who is here.
   */
  app.post('/api/auth/request-invite', async (c) => {
    if (signupMode() !== 'invite') return fail(c, 'not-invite', 409);
    const b = await body(c);
    const bot = formProblem(b);
    if (bot) return c.json(bot, bot.error === 'too-fast' ? 425 : 400);
    if (limited(`request:${clientIp(c)}`, 5, 3600_000)) return fail(c, 'too-many', 429);
    if (!validEmail(b.email)) return fail(c, 'invalid-email');
    const email = String(b.email).trim().toLowerCase();
    if (!db.users.byEmail(email)) {
      db.requests.add(email, b.note, lang(b.lang));
      if (mailEnabled) {
        for (const a of db.users.list().filter((x) => x.is_admin)) void sendRequest(db.users.byId(a.id), email, String(b.note || '').trim().slice(0, 200), `${mailBaseUrl}/settings/server`);
      }
    }
    return c.json({ ok: true, mail: mailEnabled });
  });

  /** Whether an invite link can still be used (the sign-up page asks before showing its form). */
  app.get('/api/auth/invite', (c) => {
    if (limited(`invite:${clientIp(c)}`, 30, 15 * 60_000)) return fail(c, 'too-many', 429);
    const inv = signupMode() !== 'closed' ? inviteOf(c.req.query('token')) : null;
    // an invite made for one address hands it to the form, which shows it filled in
    return c.json({ valid: !!inv, email: inv?.email || undefined });
  });

  /** The first account: the owner. It takes over the planner of the first version, if there is one. */
  app.post('/api/auth/setup', async (c) => {
    if (db.users.count() > 0) return fail(c, 'done', 409);
    const b = await body(c);
    if (!validEmail(b.email)) return fail(c, 'invalid-email');
    // like a sign-up, the setup asks only for an address and a password; the name comes in the first-run setup
    b.name = String(b.name || '').trim().slice(0, 80) || String(b.email).trim().split('@')[0].slice(0, 80);
    const weak = weakness(b.password, b.email, b.name);
    if (weak) return fail(c, `weak-${weak}`);
    const setup = db.transaction(() => {
      // The body was awaited. The final check and writes share a database transaction.
      if (db.users.count() > 0) return null;
      const user = db.users.create({ email: b.email, name: b.name, password: hashPassword(b.password), isAdmin: true, verified: true, lang: lang(b.lang) });
      // A new server takes only invited people until its owner chooses otherwise in Settings > Server.
      db.meta.set('signups', MODES.has(b.signupMode) ? b.signupMode : 'invite');
      return { user, claimed: db.claimLegacy(user.id) };
    }, true);
    if (!setup) return fail(c, 'done', 409);
    startSession(c, setup.user, true);
    return c.json({ ok: true, claimed: setup.claimed });
  });

  app.post('/api/auth/register', async (c) => {
    const mode = signupMode();
    if (mode === 'closed') return fail(c, 'signups-closed', 403);
    const b = await body(c);
    // turned-away bots and a person who was a moment too quick do not use up the hourly allowance
    const bot = formProblem(b);
    if (bot) return c.json(bot, bot.error === 'too-fast' ? 425 : 400);
    if (limited(`register:${clientIp(c)}`, 10, 3600_000)) return fail(c, 'too-many', 429);
    const invite = inviteOf(b.invite);
    if (mode === 'invite' && !invite) return fail(c, 'invite-invalid', 403);
    if (!validEmail(b.email)) return fail(c, 'invalid-email');
    // the sign-up form asks only for an address and a password; the name is asked in the first-run setup
    b.name = String(b.name || '').trim().slice(0, 80) || String(b.email).trim().split('@')[0].slice(0, 80);
    if (mode === 'open' && !invite && !domainOk(b.email)) return c.json({ error: 'domain', domains: signupDomains() }, 403);
    if (invite?.email && invite.email !== String(b.email).trim().toLowerCase()) return fail(c, 'invite-email', 403);
    const weak = weakness(b.password, b.email, b.name);
    if (weak) return fail(c, `weak-${weak}`);
    if (db.users.byEmail(b.email)) return fail(c, 'taken', 409);
    // with SMTP on, the account needs a confirmation link; without a usable APP_URL none can be sent
    if (mailEnabled && !APP_URL) return fail(c, 'mail-setup', 503);
    // the invite is spent when the account is made; a link used up a moment ago by someone else turns this one away
    if (invite && !db.invites.use(invite.id) && mode === 'invite') return fail(c, 'invite-invalid', 403);
    const approved = mode !== 'approve' || !!invite;
    const user = db.users.create({ email: b.email, name: b.name, password: hashPassword(b.password), verified: !mailEnabled, approved, lang: lang(b.lang) });
    if (!approved && mailEnabled) {
      for (const a of db.users.list().filter((x) => x.is_admin)) void sendWaiting(db.users.byId(a.id), `${user.name} <${user.email}>`, `${mailBaseUrl}/settings/server`);
    }
    if (mailEnabled) {
      const token = randomToken();
      db.tokens.create(sha256(token), 'verify', user.id, new Date(Date.now() + 24 * 3600_000).toISOString());
      await sendVerify(user, token);
      return c.json({ verify: true, pending: !approved });
    }
    db.requests.removeEmail(user.email);
    if (!approved) return c.json({ pending: true });
    startSession(c, user, true);
    return c.json({ ok: true });
  });

  app.post('/api/auth/verify', async (c) => {
    const b = await body(c);
    const t = db.tokens.take(sha256(b.token || ''), 'verify');
    if (!t) return fail(c, 'expired', 410);
    db.users.set(t.user_id, { email_verified: 1 });
    const u = db.users.byId(t.user_id);
    if (!u || u.suspended) return fail(c, 'expired', 410);
    if (!u.approved) return c.json({ pending: true });
    startSession(c, u, true);
    return c.json({ ok: true });
  });

  app.post('/api/auth/resend', async (c) => {
    if (limited(`resend:${clientIp(c)}`, 5, 3600_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const u = db.users.byEmail(b.email || '');
    if (mailEnabled && u && !u.email_verified) {
      db.tokens.clear(u.id, 'verify');
      const token = randomToken();
      db.tokens.create(sha256(token), 'verify', u.id, new Date(Date.now() + 24 * 3600_000).toISOString());
      void sendVerify(u, token); // as above: not waited for
    }
    return c.json({ ok: true });
  });

  app.post('/api/auth/login', async (c) => {
    const b = await body(c);
    const email = String(b.email || '').trim().toLowerCase();
    if (limited(`login-ip:${clientIp(c)}`, 20, 15 * 60_000) || limited(`login:${email}`, 8, 15 * 60_000)) return fail(c, 'too-many', 429);
    const u = db.users.byEmail(email);
    // the same answer and roughly the same work whether or not the account exists
    const ok = verifyPassword(b.password || '', u?.password || 'scrypt$00$00');
    if (!u || u.suspended || !ok) { securityEvent(c, 'login.failed', null, u?.id); return fail(c, 'wrong', 401); }
    if (mailEnabled && !u.email_verified) return fail(c, 'unverified', 403);
    if (!u.approved) return fail(c, 'pending', 403);
    clearLimit(`login:${email}`);
    // the rules got stricter since this password was set: one that already meets them needs no change
    if (u.must_change === 1 && !weakness(b.password, u.email, u.name)) db.users.set(u.id, { must_change: 0 });
    if (u.totp_enabled) {
      const ticket = randomToken();
      db.tokens.create(sha256(ticket), 'login2fa', u.id, new Date(Date.now() + 5 * 60_000).toISOString(), { remember: !!b.remember });
      return c.json({ twoFactor: true, ticket });
    }
    startSession(c, u, !!b.remember);
    return c.json({ ok: true });
  });

  app.post('/api/auth/login/2fa', async (c) => {
    const b = await body(c);
    if (limited(`2fa:${clientIp(c)}`, 10, 15 * 60_000)) return fail(c, 'too-many', 429);
    const hash = sha256(b.ticket || '');
    const t = db.tokens.peek(hash, 'login2fa');
    if (!t) return fail(c, 'expired', 410);
    const u = db.users.byId(t.user_id);
    if (!u || u.suspended) return fail(c, 'expired', 410);
    // a code is six digits: a ticket allows a few tries, and an account a few more however many tickets it is given
    if (limited(`2fa-ticket:${hash}`, 5, 5 * 60_000)) { db.tokens.take(hash, 'login2fa'); return fail(c, 'too-many', 429); }
    if (limited(`2fa-user:${u.id}`, 15, 15 * 60_000)) return fail(c, 'too-many', 429);
    const code = String(b.code || '').trim();
    const step = verifyTotp(u.totp_secret, code, u.totp_last_step);
    if (step != null) {
      db.users.set(u.id, { totp_last_step: step });
    } else {
      const left = useRecoveryCode(JSON.parse(u.recovery || '[]'), code);
      if (!left) return fail(c, 'bad-code', 401);
      db.users.set(u.id, { recovery: JSON.stringify(left) });
    }
    db.tokens.take(hash, 'login2fa');
    startSession(c, u, !!t.data.remember);
    return c.json({ ok: true });
  });

  // sign in with a passkey: any passkey of this site (discoverable), no e-mail needed
  app.post('/api/auth/passkey/options', (c) => {
    if (limited(`pk-opt:${clientIp(c)}`, 30, 15 * 60_000)) return fail(c, 'too-many', 429);
    return c.json({ challenge: rememberChallenge(), rpId: rpIdOf(c), timeout: 120000, userVerification: 'preferred' });
  });

  app.post('/api/auth/passkey', async (c) => {
    if (limited(`pk:${clientIp(c)}`, 20, 15 * 60_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const ch = takeChallenge(b.credential?.response?.clientDataJSON);
    if (!ch) return fail(c, 'expired', 410);
    const stored = db.passkeys.get(String(b.credential?.id || ''));
    if (!stored) return fail(c, 'unknown-passkey', 401);
    try {
      const count = verifyAssertion(b.credential, stored, { challenge: ch.challenge, origin: baseUrl(c), rpId: rpIdOf(c) });
      db.passkeys.use(stored.id, count);
    } catch {
      return fail(c, 'bad-passkey', 401);
    }
    const u = db.users.byId(stored.user_id);
    if (!u || u.suspended) return fail(c, 'bad-passkey', 401);
    if (mailEnabled && !u.email_verified) return fail(c, 'unverified', 403);
    if (!u.approved) return fail(c, 'pending', 403);
    startSession(c, u, b.remember !== false);
    return c.json({ ok: true });
  });

  // The Android app signs in through the browser too, where passkeys of any server's address work. The app keeps a
  // secret and opens the site with its hash; a person signed in there agrees, and the site hands back a code. Only the
  // app that holds the secret can turn the code into a session (PKCE), once and within two minutes.
  app.post('/api/auth/app-code', async (c) => {
    const me = current(c);
    if (!me) return fail(c, 'signed-out', 401);
    if (me.user.must_change) return fail(c, 'must-change', 403);
    if (limited(`app-code:${me.user.id}`, 20, 15 * 60_000)) return fail(c, 'too-many', 429);
    const { challenge } = await body(c);
    if (!/^[A-Za-z0-9_-]{43}$/.test(String(challenge))) return fail(c, 'bad-challenge');
    const code = randomToken();
    db.tokens.clear(me.user.id, 'app-code');
    db.tokens.create(sha256(code), 'app-code', me.user.id, new Date(Date.now() + 2 * 60_000).toISOString(), { challenge });
    return c.json({ code });
  });

  app.post('/api/auth/app-code/exchange', async (c) => {
    if (limited(`app-exchange:${clientIp(c)}`, 20, 15 * 60_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const t = db.tokens.take(sha256(String(b.code || '')), 'app-code');
    const got = Buffer.from(createHash('sha256').update(String(b.verifier || '')).digest('base64url')), want = Buffer.from(t?.data.challenge ?? '');
    if (!t || got.length !== want.length || !timingSafeEqual(got, want)) return fail(c, 'expired', 410);
    const u = db.users.byId(t.user_id);
    if (!u || u.suspended || !u.approved) return fail(c, 'expired', 410);
    startSession(c, u, true);
    return c.json({ ok: true });
  });

  app.post('/api/auth/logout', (c) => {
    const me = current(c);
    if (me) db.sessions.remove(me.session.id, me.user.id);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.post('/api/auth/forgot', async (c) => {
    if (limited(`forgot:${clientIp(c)}`, 5, recoveryWindow)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const u = db.users.byEmail(b.email || '');
    if (mailEnabled && u && !u.suspended) {
      db.tokens.clear(u.id, 'reset');
      const token = randomToken();
      db.tokens.create(sha256(token), 'reset', u.id, recoveryExpiry());
      // not waited for: the time a mail server takes would tell a known address from an unknown one
      void sendReset({ ...u, lang: lang(b.lang || u.lang) }, token);
    }
    // the same answer whether or not the address has an account
    return c.json({ ok: true, mail: mailEnabled });
  });

  app.post('/api/auth/reset', async (c) => {
    const b = await body(c);
    const hash = sha256(b.token || '');
    const t = db.tokens.peek(hash, 'reset');
    if (!t) return fail(c, 'expired', 410);
    const u = db.users.byId(t.user_id);
    if (!u || u.suspended) return fail(c, 'expired', 410);
    const weak = weakness(b.password, u.email, u.name);
    if (weak) return fail(c, `weak-${weak}`);
    db.tx(() => {
      db.tokens.take(hash, 'reset');
      db.users.set(u.id, { password: hashPassword(b.password), email_verified: 1, must_change: 0 });
      db.sessions.removeAll(u.id);
      db.apiTokens.revokeAll(u.id);
    });
    sendPasswordChanged(u);
    securityEvent(c, 'account.password-reset', u.id, u.id);
    return c.json({ ok: true });
  });

  // Opening the link only shows a confirm button: mail scanners that prefetch links must not complete the change.
  app.get('/api/auth/email-change', (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'same-origin'); // no-referrer would make the form below post with "Origin: null", which is refused
    if (c.req.method !== 'GET') return fail(c, 'expired', 410);
    const token = c.req.query('token') || '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !db.tokens.peek(sha256(token), 'email-change')) return fail(c, 'expired', 410);
    const tr = /^tr\b/i.test(c.req.header('accept-language') || '');
    const t = tr
      ? { title: 'E-posta değişikliğini onayla', lead: 'Hesabın bundan sonra bu adresi kullanacak.', go: 'Onayla' }
      : { title: 'Confirm your e-mail change', lead: 'Your account will use this address from now on.', go: 'Confirm' };
    return c.html(`<!doctype html><html lang="${tr ? 'tr' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t.title}</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box;font-family:system-ui,sans-serif;background:#fafafa;color:#111">
<form method="post" action="/api/auth/email-change" style="max-width:360px;padding:24px;border:1px solid #ddd;border-radius:10px;background:#fff">
<h1 style="font-size:20px;font-weight:500;margin:0 0 8px">${t.title}</h1><p style="margin:0 0 18px;color:#555">${t.lead}</p>
<input type="hidden" name="token" value="${token}"><button type="submit" style="font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#111;color:#fff;cursor:pointer">${t.go}</button></form></body></html>`);
  });

  app.post('/api/auth/email-change', async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    const form = await c.req.parseBody().catch(() => ({}));
    const token = typeof form.token === 'string' ? form.token : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return fail(c, 'expired', 410);
    const result = db.transaction(() => {
      const pending = db.tokens.take(sha256(token), 'email-change');
      if (!pending) return { error: 'expired', status: 410 };
      const user = db.users.byId(pending.user_id);
      const { email, from, password } = pending.data;
      if (!user || user.suspended || user.must_change || user.email !== from || sha256(user.password) !== password) {
        return { error: 'expired', status: 410 };
      }
      if (db.users.byEmail(email)) return { error: 'taken', status: 409 };
      db.users.set(user.id, { email, email_verified: 1 });
      // Links delivered to the previous address must no longer grant access.
      db.tokens.clear(user.id, 'reset');
      db.tokens.clear(user.id, 'verify');
      securityEvent(c, 'account.email-change', user.id, user.id);
      return { user };
    });
    if (result.error) return fail(c, result.error, result.status);
    await sendEmailChanged(result.user);
    return c.redirect(current(c)?.user.id === result.user.id ? '/settings/account' : '/login', 303);
  });
}
