import { search } from './search.mjs';
import { DocumentValidationError, validateDocument } from './doc-validate.mjs';
import { plannerIcs } from './publication.mjs';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { getMimeType } from 'hono/utils/mime';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { metrics } from './metrics.mjs';
import { openDb } from './db.mjs';
import { pushService, validSubscription } from './push.mjs';
import { describeAgent, limited, passwordProblem, randomToken, sha256 } from './auth.mjs';
import { clientIp, requestOrigin } from './net.mjs';
import { bodyLimits, securityHeaders } from './hardening.mjs';
import { socialRoutes } from './social.mjs';
import { teamRoutes } from './teams.mjs';
import { davRoutes } from './caldav.mjs';
import { davSync } from './davsync.mjs';
import { leftOrigins, withOrigin, withoutOrigin } from './vtodo.mjs';
import { applyPendingRestore, backups } from './backup.mjs';
import { review, WEEK, weeklyMails } from './weekly.mjs';
import { appOrigin as APP_URL, mailEnabled, sendMail } from './mail.mjs';
import { newChallenge } from './webauthn.mjs';
import { checkFeed, eventsBetween, feedProblem, feedState, forgetFeed, loadFeed, parseFeed, RANGE_DAYS } from './calendar.mjs';
import { authRoutes, signupForm } from './routes/auth.mjs';
import { accountRoutes, accountIntegrationRoutes } from './routes/account.mjs';
import { adminRoutes } from './routes/admin.mjs';
import { taskApiRoutes } from './routes/task-api.mjs';
import { listenProblem, stopOnSignal } from './stop.mjs';

const PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const mailBaseUrl = APP_URL || `http://localhost:${PORT}`;
const DATA_DIR = process.env.DATA_DIR || resolve('data');
// the built client: next to this file's repository, so it is found from any working directory (`npm start` runs in server/)
const STATIC_DIR = process.env.STATIC_DIR || resolve(import.meta.dirname, '../../client/dist');
const COOKIE = 'sc_session';
const SHORT = 12 * 3600_000; // a session without "remember me": twelve hours from the last use
const LONG = 30 * 24 * 3600_000; // with "remember me": thirty days from the last use
const cookieSecureSetting = process.env.COOKIE_SECURE?.toLowerCase();
if (cookieSecureSetting && !['true', 'false', '1', '0', 'yes', 'no'].includes(cookieSecureSetting)) {
  console.error('[config] Invalid COOKIE_SECURE: expected true, false, 1, 0, yes, or no (case-insensitive).');
  process.exit(1);
}
const COOKIE_SECURE = cookieSecureSetting ? ['true', '1', 'yes'].includes(cookieSecureSetting) : PROD;
const LANGS = new Set(['en', 'tr']);
// AGPL-3.0: people using a modified copy over a network must be offered its source. Point this at your fork.
const SOURCE_URL = process.env.SOURCE_URL || 'https://github.com/syaltha0/shutdown-complete';

// a restore asked for at the last run is put in place before the database opens (backup.mjs)
applyPendingRestore(DATA_DIR);
const db = openDb(resolve(DATA_DIR, 'planner.db'));
const bk = backups({ db, dataDir: DATA_DIR });
function pruneExpiredRecords() {
  db.sessions.prune();
  db.securityLog.prune();
}
pruneExpiredRecords();
setInterval(pruneExpiredRecords, 3600_000).unref();

// Keys an account may store.
const KEY = /^(day:\d{4}-\d{2}-\d{2}|week:\d{4}-W\d{2}|month:\d{4}-\d{2}|quarter:\d{4}-Q[1-4]|year:\d{4}|settings|inbox|boards|courses|routines|bills)$/;

// Who may create an account: anyone ('open'), anyone but the owner approves each new account ('approve'), only
// people with an invite link ('invite'), or nobody ('closed'). An invite link works in every mode but 'closed', and
// an account made with one needs no approval.
const MODES = new Set(['open', 'approve', 'invite', 'closed']);
let signupModeProblem = null;
function signupMode() {
  const mode = db.meta.get('signups');
  if (MODES.has(mode) || db.users.count() === 0) {
    signupModeProblem = null;
    return MODES.has(mode) ? mode : 'open';
  }
  const problem = mode === null ? 'missing' : 'invalid';
  if (signupModeProblem !== problem) {
    console.warn(`[config] Stored signup mode is ${problem}. Using invite-only signups. Choose a mode in Settings > Server.`);
    signupModeProblem = problem;
  }
  return 'invite';
}
signupMode();
const checkSignupMode = () => {
  signupMode();
  return signupModeProblem;
};
/** The password rules: 'basic' (8 characters, a capital, a symbol) unless the owner chose 'strong' in Settings > Server. */
const passwordPolicy = () => (db.meta.get('password_policy', 'basic') === 'strong' ? 'strong' : 'basic');
const weakness = (pw, email, name) => passwordProblem(pw, email, name, passwordPolicy());
const signupsOpen = () => ['open', 'approve'].includes(signupMode());
// With sign-ups open, they can be kept to some e-mail domains (a company, a school); others then need an invite.
const signupDomains = () => (db.meta.get('signup_domains', '') || '').split(',').filter(Boolean);

const { formToken, formProblem } = signupForm(db);
// A few lines from the owner, shown above the sign-up form ("This server is for our family", "Data stays at home").
const announcement = (active = true) => {
  const value = JSON.parse(db.meta.get('announcement', 'null'));
  return value && (!active || !value.until || Date.parse(value.until) > Date.now()) ? value : null;
};
const signupNote = () => db.meta.get('signup_note', '') || '';
const baseUrl = (c) => APP_URL || `${c.req.header('x-forwarded-proto') || (COOKIE_SECURE ? 'https' : 'http')}://${c.req.header('x-forwarded-host') || c.req.header('host')}`;
const lang = (l) => (LANGS.has(l) ? l : 'en');
const fail = (c, error, status = 400) => c.json({ error }, status);
async function body(c) {
  // a request without a body still carries an (empty) stream here, so its text decides
  const text = await c.req.text();
  if (!text.trim()) return {};
  let value = null;
  try { value = JSON.parse(text); } catch { /* refused below */ }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HTTPException(400, { res: fail(c, 'invalid-json') });
  }
  return value;
}

const recoveryWindow = 3600_000;
const recoveryExpiry = () => new Date(Date.now() + recoveryWindow).toISOString();

// ---------------- passkeys: the site they belong to, and short-lived challenges ----------------
const rpIdOf = (c) => (APP_URL ? new URL(APP_URL).hostname : (c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost').replace(/:\d+$/, ''));
const challenges = new Map(); // challenge -> { userId, until }
function rememberChallenge(userId = null) {
  const ch = newChallenge();
  challenges.set(ch, { userId, until: Date.now() + 5 * 60_000 });
  for (const [k, v] of challenges) if (v.until < Date.now() || challenges.size > 5000) challenges.delete(k);
  return ch;
}
function takeChallenge(clientDataB64) {
  try {
    const ch = JSON.parse(Buffer.from(clientDataB64 || '', 'base64url').toString('utf8')).challenge;
    const v = challenges.get(ch);
    challenges.delete(ch);
    return v && v.until > Date.now() ? { challenge: ch, ...v } : null;
  } catch { return null; }
}

function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, isAdmin: !!u.is_admin, verified: !!u.email_verified,
    totp: !!u.totp_enabled, recoveryLeft: u.totp_enabled ? JSON.parse(u.recovery || '[]').length : 0, mustChange: u.must_change || 0, cloudCalendar: syncer.shows(u.id),
  };
}

function securityEvent(c, kind, actor = null, target = null) {
  db.securityLog.add({kind, actor, target, ip: clientIp(c), ua: describeAgent(c.req.header('user-agent') || '')});
}

function startSession(c, user, remember) {
  const token = randomToken();
  const ttl = remember ? LONG : SHORT;
  db.sessions.create({
    id: randomUUID(), tokenHash: sha256(token), userId: user.id, remember,
    expiresAt: new Date(Date.now() + ttl).toISOString(), ua: (c.req.header('user-agent') || '').slice(0, 300), ip: clientIp(c),
  });
  securityEvent(c, 'login.success', user.id, user.id);
  db.users.set(user.id, { last_seen: new Date().toISOString() });
  // without "remember me" the cookie ends with the browser session as well
  setCookie(c, COOKIE, token, { httpOnly: true, secure: COOKIE_SECURE, sameSite: 'Lax', path: '/', ...(remember ? { maxAge: LONG / 1000 } : {}) });
}

/** The signed-in account and session, or null. Sliding expiry: every use extends the session. */
function current(c) {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const s = db.sessions.byHash(sha256(token));
  if (!s || s.expires_at < new Date().toISOString()) return null;
  const user = db.users.byId(s.user_id);
  if (!user || user.suspended) return null;
  if (Date.now() - Date.parse(s.last_seen) > 60_000) {
    db.sessions.touch(s.id, new Date(Date.now() + (s.remember ? LONG : SHORT)).toISOString(), clientIp(c));
  }
  return { user, session: s };
}

const app = new Hono();

const stats = metrics({ token: process.env.METRICS_TOKEN || '', db, backups: bk, dbFile: resolve(DATA_DIR, 'planner.db'), version: JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version });
app.use('*', stats.count);
const headers = securityHeaders({ appUrl: APP_URL });
app.use('*', headers);
const isTaskApi = (c) => /^\/api\/v1(?:\/|$)/.test(c.req.path);
const genericBodyLimit = bodyLimits();
// The task API and planner import apply body limits after authentication and their own rate checks.
app.use('*', (c, next) => isTaskApi(c) || c.req.path === '/api/import' ? next() : genericBodyLimit(c, next));

// Without APP_URL the scheme is not compared: a proxy that ends TLS and sends no X-Forwarded-Proto would make
// every https Origin look foreign. The host (with port) still has to match.
const sameHost = (origin, expected) => {
  const o = URL.parse(origin), e = expected && URL.parse(expected);
  return !!o && !!e && (o.protocol === 'http:' || o.protocol === 'https:') && o.host === e.host;
};

// Check write origins in addition to the SameSite session cookie.
// Bearer-authenticated requests on /api/v1/* ignore cookies, so they have no CSRF surface and are exempt here.
app.use('/api/*', async (c, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) {
    const isV1Bearer = isTaskApi(c) && /^Bearer\s+\S+/i.test(c.req.header('authorization') || '');
    if (!isV1Bearer) {
      const origin = c.req.header('origin');
      if (origin !== undefined) {
        if (APP_URL ? origin !== APP_URL : !sameHost(origin, requestOrigin(c))) return fail(c, 'origin', 403);
      } else {
        const site = c.req.header('sec-fetch-site');
        if (site === 'cross-site' || site === 'same-site') return fail(c, 'origin', 403);
      }
    }
  }
  await next();
});

// Prometheus metrics for operators, only when METRICS_TOKEN is set (see server/src/metrics.mjs). Not /metrics: that is
// the planner's own Metrics page. Registered before the session check below; the bearer token is its own check.
app.get('/api/metrics', (c) => stats.route(c));

// Liveness that also proves the database answers (a cheap count), so a container health check notices a broken or
// locked database; it says nothing more, since anyone may call it.

app.get('/api/health', (c) => {
  try { db.users.count(); return c.json({ ok: true }); }
  catch { return c.json({ ok: false }, 503); }
});

// The task lists over CalDAV for phone and desktop task apps (caldav.mjs); they sign in with app passwords.
app.all('/dav', (c) => c.redirect('/dav/', 301));
// The link to a Nextcloud (davsync.mjs); the owner may link one on this server's own network.
const syncer = davSync({ db, feedProblem: async (u, mayPrivate) => { const p = await feedProblem(u); return p === 'private' && mayPrivate ? null : p; }, log: (m) => console.log(`[nextcloud] ${m}`), onDays: (u) => void push.refresh(u).catch(() => {}) });
const dav = davRoutes(app, { db, sha256, clientIp, onChange: (u) => syncer.schedule(u) });

async function auditRequests(c, next) {
  await next();
  if (c.res.status >= 300) {
    if (['/api/auth/login/2fa', '/api/auth/passkey'].includes(c.req.path)) securityEvent(c, 'login.failed');
    return;
  }
  const changes = {
    'POST /api/account/password': 'account.password',
    'POST /api/account/totp/enable': 'account.totp-enable', 'POST /api/account/totp/disable': 'account.totp-disable',
    'POST /api/account/totp/recovery': 'account.recovery', 'POST /api/account/passkeys': 'account.passkey-add',
    'PUT /api/admin/state': 'settings.registration', 'PUT /api/admin/password-policy': 'settings.password-policy',
    'PUT /api/admin/announcement': 'settings.announcement',
  };
  const kind = changes[c.req.method + ' ' + c.req.path] || (c.req.method === 'DELETE' && c.req.path.startsWith('/api/account/passkeys/') ? 'account.passkey-remove' : null);
  if (kind) securityEvent(c, kind, current(c)?.user?.id || null);
  else if (['POST', 'PUT', 'DELETE'].includes(c.req.method) && c.req.path.startsWith('/api/admin/') && !c.req.path.startsWith('/api/admin/users/')) securityEvent(c, 'admin.operation', current(c)?.user?.id || null);
}

authRoutes(app, {
  db, body, fail, limited, current, startSession, publicUser, COOKIE, baseUrl, lang, mailBaseUrl, SOURCE_URL,
  signupMode, signupsOpen, signupDomains, signupNote, announcement, MODES, passwordPolicy, weakness,
  formToken, formProblem, recoveryWindow, recoveryExpiry, rpIdOf, rememberChallenge, takeChallenge,
  securityEvent, auditRequests,
});

app.get('/ics/:file', (c) => {
  const file = c.req.param('file');
  if (!/^[A-Za-z0-9_-]{43}\.ics$/.test(file)) return c.notFound();
  const feedToken = file.slice(0, -4);
  const feed = db.feeds.find(sha256(feedToken));
  const user = feed && db.users.byId(feed.user_id);
  if (!feed || !user || user.suspended) return c.notFound();
  return c.body(plannerIcs(db.docs.all(feed.user_id), feed.timezone, !!feed.tasks, new Date(), {
    busy: !!feed.busy, bills: !!feed.bills, assessments: !!feed.assessments, lang: user.lang, uidSecret: feedToken,
  }), 200, { 'Content-Type': 'text/calendar; charset=utf-8' });
});

// ---------------- scoped task API (/api/v1/*, bearer tokens only, cookies ignored) ----------------
taskApiRoutes(app, { db, fail, limited, syncer });

// ---------------- everything below needs a session ----------------

app.use('/api/*', async (c, next) => {
  const me = current(c);
  if (!me) return fail(c, 'signed-out', 401);
  // a page names the account it was opened for; a request from a page of another account (the cookie changed in a
  // shared browser) is refused here, in the same request, instead of being written under the new session
  const expected = c.req.header('x-sc-account');
  if (expected !== undefined && expected !== me.user.id) return fail(c, 'signed-out', 401);
  c.set('me', me);
  // an account that must pick a new password can see its account, sign out and change the password, nothing else
  if (me.user.must_change && !/^\/api\/(account(\/password)?|session)$/.test(c.req.path)) return fail(c, 'must-change', 403);
  await next();
});

const me = (c) => c.get('me');
const uid = (c) => me(c).user.id;
const push = pushService(db);
push.start();
app.get('/api/push', (c) => c.json({ publicKey: push.publicKey, subscribed: db.push.has(uid(c), c.req.query('endpoint') || '') }));
// the service worker asks what the reminder it just got is about
app.get('/api/push/about', (c) => c.json(push.about(uid(c), c.req.query('type'), c.req.query('id'), c.req.query('day') || '') ?? {}));
app.post('/api/push', async (c) => {
  if (limited(`push:${uid(c)}`, 30, 3600_000)) return fail(c, 'too-many', 429);
  const b = await body(c);
  if (!validSubscription(b)) return fail(c, 'subscription');
  if (db.push.all().filter((s) => s.user_id === uid(c)).length >= 20 && !db.push.has(uid(c), b.endpoint)) return fail(c, 'too-many', 429);
  if (db.push.put(uid(c), b).changes === 0) return fail(c, 'subscription-owned', 409);
  return c.json({ ok: true });
});
app.delete('/api/push', async (c) => { const b = await body(c); db.push.remove(uid(c), String(b.endpoint || '')); return c.json({ ok: true }); });

app.get('/api/session', (c) => c.json({ ok: true }));
accountRoutes(app, {
  db, me, uid, fail, body, limited, publicUser, LANGS, recoveryWindow, recoveryExpiry, weakness,
  rpIdOf, rememberChallenge, takeChallenge, baseUrl, securityEvent, COOKIE,
});

socialRoutes(app, { db, me, uid, fail, body, limited });

accountIntegrationRoutes(app, { db, me, uid, fail, body, limited, dav, syncer, baseUrl, securityEvent });
teamRoutes(app, { db, uid, fail, body, limited });

adminRoutes(app, {
  db, me, uid, fail, body, limited, baseUrl, lang, mailBaseUrl, bk, syncer, push, DATA_DIR, SOURCE_URL,
  signupMode, signupsOpen, signupDomains, signupNote, announcement, MODES, passwordPolicy,
  checkSignupMode, securityEvent,
});

// ---------------- calendars to plan around (read-only subscription feeds, kept in the settings document) ----------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const validZone = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

/** The events of the account's calendars from one date to another, in the viewer's zone, by day. */
app.post('/api/calendar/refresh', async (c) => {
  if (limited(`calrefresh:${uid(c)}`, 20, 15 * 60_000)) return fail(c, 'too-many', 429);
  const b = await body(c);
  const settings = db.docs.get(uid(c), 'settings')?.value || {};
  const cals = (Array.isArray(settings.calendars) ? settings.calendars : []).filter(x => x?.url).slice(0, 10).filter(x => !b.id || x.id === b.id);
  if (!b.id) syncer.forgetEvents(uid(c));
  const errors = [];
  await Promise.all(cals.map(async cal => { forgetFeed(cal.url); try { await loadFeed(cal.url); } catch (e) { errors.push({ id: cal.id, error: e.code || 'unreachable' }); } }));
  return c.json({ updatedAt: Date.now(), errors, feeds: cals.map(cal => ({ id: cal.id, ...feedState(cal.url) })) });
});
/** Each linked calendar's last successful load, without fetching anything. */
app.get('/api/calendar/feeds', (c) => {
  const settings = db.docs.get(uid(c), 'settings')?.value || {};
  const cals = (Array.isArray(settings.calendars) ? settings.calendars : []).filter(x => x?.url).slice(0, 10);
  return c.json({ feeds: cals.map(cal => ({ id: cal.id, ...feedState(cal.url) })) });
});
app.get('/api/calendar', async (c) => {
  if (limited(`calendar-read:${uid(c)}`, 60, 60_000)) return fail(c, 'too-many', 429);
  const from = c.req.query('from') || '', to = c.req.query('to') || '', tz = c.req.query('tz') || 'UTC';
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || to < from) return fail(c, 'range');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > RANGE_DAYS) return fail(c, 'range');
  const settings = db.docs.get(uid(c), 'settings')?.value || {};
  const cals = (Array.isArray(settings.calendars) ? settings.calendars : []).filter((x) => x && x.url).slice(0, 10);
  const days = {}, errors = [], cloud = [];
  const mine = [c.get('me').user.email, db.davLinks.get(uid(c))?.username ?? ''].map((x) => x.toLowerCase());
  const add = (feed, cal) => {
    for (const [date, list] of Object.entries(eventsBetween(feed, from, to, validZone(tz) ? tz : 'UTC', undefined, mine))) for (const e of list) (days[date] ||= []).push({ ...e, ...cal });
  };
  await Promise.all([...cals.map(async (cal) => {
    try { add(await loadFeed(cal.url), { cal: cal.id }); } catch (e) { errors.push({ id: cal.id, error: e.code || 'unreachable' }); }
  }), syncer.eventsBetween(uid(c), from, to).then((linked) => {
    // the calendars of the linked Nextcloud; they are not in the settings, so each event brings its calendar's name
    for (const x of linked) cloud.push(x.id);
    for (const x of linked) if (x.error) errors.push({ id: x.id, error: x.error }); else add(parseFeed(x.ics), { cal: x.id, calName: x.name });
  })]);
  for (const list of Object.values(days)) list.sort((a, b) => a.start - b.start);
  return c.json({ days, errors, ...(cloud.length ? { cloud } : {}) });
});

/** Checks reachability and previews how upcoming events appear in the viewer's time zone. */
app.post('/api/calendar/check', async (c) => {
  if (limited(`calcheck:${uid(c)}`, 20, 15 * 60_000)) return fail(c, 'too-many', 429);
  const b = await body(c);
  const url = String(b.url || '').trim();
  if (!url) return fail(c, 'url');
  const tz = typeof b.tz === 'string' && validZone(b.tz) ? b.tz : 'UTC';
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await checkFeed(url, tz));
  } catch (e) {
    return fail(c, `cal-${e.code || 'unreachable'}`);
  }
});

// A timetable from a calendar file, for the weekly schedule: the classes of the first two weeks that have any (within
// half a year), each with its weekdays and hours in the viewer's time zone, its room, its first day and, for one that
// ends within that half year, its last. Nothing is kept.
app.post('/api/schedule/ics', async (c) => {
    if (limited(`schedics:${uid(c)}`, 30, 15 * 60_000)) return fail(c, 'too-many', 429);
    const b = await body(c);
    const text = String(b.ics || '');
    if (!/BEGIN:VCALENDAR/i.test(text) || text.length > 5 * 1024 * 1024) return fail(c, 'not-a-calendar');
    const tz = validZone(b.tz) ? b.tz : 'UTC';
    const day = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const from = new Date().toISOString().slice(0, 10);
    const to = day(from, 183);
    const all = eventsBetween(parseFeed(text), from, to, tz);
    // whole days (a holiday, the week of enrolment) are no classes: the timetable begins with the first that has hours
    const first = Object.keys(all).sort().find((d) => all[d].some((e) => !e.allDay && e.title));
    const slots = [], last = new Map();
    const key = (title, e) => `${title.toLowerCase()}|${e.start}|${e.end}`;
    if (first) {
      for (const [date, list] of Object.entries(all).sort(([x], [y]) => x.localeCompare(y))) {
        for (const e of list) if (!e.allDay && e.title) last.set(key(e.title.slice(0, 120), e), date);
        if (date >= day(first, 14)) continue;
        const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
        for (const e of list) if (!e.allDay && e.title) slots.push({ title: e.title.slice(0, 120), day: weekday, start: e.start, end: e.end, date, place: (e.location ?? '').trim().slice(0, 200) });
      }
    }
    // a file of only a week or two is a sample of the timetable: it says nothing of when a class ends
    const ends = (d) => d >= day(first, 14) && d < day(to, -21);
    const seen = new Map();
    for (const s of slots) {
      const k = key(s.title, s);
      const cur = seen.get(k) ?? { title: s.title, days: [], start: s.start, end: s.end, note: s.place, since: s.date, ...(ends(last.get(k)) ? { until: last.get(k) } : {}) };
      if (s.place && !cur.note.split(', ').includes(s.place)) cur.note = cur.note ? `${cur.note}, ${s.place}` : s.place;
      if (!cur.days.includes(s.day)) cur.days.push(s.day);
      seen.set(k, cur);
    }
    return c.json({ slots: [...seen.values()].map((x) => ({ ...x, days: x.days.sort() })).sort((x, y) => x.days[0] - y.days[0] || x.start - y.start).slice(0, 200) });
});

// a week in review (weekly.mjs), and every Sunday by e-mail to those who ask for it
app.get('/api/review/:week', (c) => (WEEK.test(c.req.param('week')) ? c.json({ ...review(db, uid(c), c.req.param('week')), mail: mailEnabled }) : fail(c, 'week')));
if (mailEnabled) weeklyMails({ db, send: sendMail, baseUrl: () => mailBaseUrl });

// ---------------- the planner's documents, one set per account ----------------

const TEAM_KEY = /^team:([a-f0-9]{16})$/;

app.get('/api/search', (c) => {
  if (limited(`search:${uid(c)}`, 120, 60_000)) return fail(c, 'too-many', 429);
  const q = (c.req.query('q') || '').trim();
  if (q.length < 2 || q.length > 300) return fail(c, 'query', 400);
  return c.json(search(db, uid(c), q, c.req.query('limit')));
});

const left = leftOrigins(); // what tasks that just went out of the lists came in as
/** A document as the pages and apps get it: the task lists without what only the sync with other apps reads. */
const sent = (doc) => (doc?.key === 'inbox' ? { ...doc, value: withoutOrigin(doc.value) } : doc);

app.get('/api/doc/:key', (c) => {
  const key = c.req.param('key');
  const team = TEAM_KEY.exec(key);
  if (team) return db.teams.role(team[1], uid(c)) ? c.json(db.teams.doc(team[1])) : fail(c, 'not-a-member', 404);
  if (!KEY.test(key)) return fail(c, 'Unknown key');
  return c.json(sent(db.docs.get(uid(c), key)) ?? { key, value: null, version: 0, updatedAt: null });
});

app.put('/api/doc/:key', async (c) => {
  const key = c.req.param('key');
  const team = TEAM_KEY.exec(key);
  if (!team && !KEY.test(key)) return fail(c, 'Unknown key');
  if (team && !db.teams.role(team[1], uid(c))) return fail(c, 'not-a-member', 404);
  const b = await c.req.json().catch(() => null);
  if (!b || !Number.isInteger(b.version)) return fail(c, 'Expected { value, version }');
  let value, fmt;
  try { ({ value, fmt } = validateDocument(key, b.value, b.fmt)); }
  catch (error) {
    if (error instanceof DocumentValidationError) return fail(c, error.message, error.status);
    throw error;
  }
  if (team) {
    const res = db.teams.putAsMember(team[1], uid(c), me(c).session.id, value, b.version, fmt);
    if (!res) return fail(c, 'not-a-member', 403);
    if (res.conflict) return c.json({ error: 'Changed by someone else', current: res.conflict }, 409);
    return c.json(res.doc);
  }
  const over = key === 'inbox' ? db.docs.get(uid(c), key)?.value : null; // the version makes sure it is the one written over
  if (key === 'inbox') value = withOrigin(value, over, left.of(uid(c)));
  const res = db.docs.put(uid(c), key, value, b.version, fmt);
  if (res.conflict) return c.json({ error: 'Changed on another device', current: sent(res.conflict) }, 409);
  if (key === 'inbox') left.note(uid(c), over, value);
  if (key === 'inbox') syncer.schedule(uid(c)); else if (key === 'settings' || key.startsWith('day:')) syncer.schedule(uid(c), 'days');
  // a focus timer or the notification choices changed: send what is due and plan the push for the new end time
  if (key === 'settings' || key.startsWith('day:')) void push.refresh(uid(c)).catch(() => {});
  return c.json(sent(res.doc));
});

app.get('/api/docs', (c) => {
  const from = c.req.query('from') || '', to = c.req.query('to') || '';
  if (!from || !to || from.split(':')[0] !== to.split(':')[0]) return fail(c, 'Expected from and to of one kind');
  return c.json(db.docs.rangeForResponse(uid(c), from, to).map(sent));
});

app.get('/api/export', (c) => {
  if (limited(`planner-export:${uid(c)}`, 12, 3600_000)) return fail(c, 'too-many', 429);
  c.header('Content-Disposition', `attachment; filename="planner-${new Date().toISOString().slice(0, 10)}.json"`);
  return c.json({ app: 'shutdown-complete', exportedAt: new Date().toISOString(), docs: db.docs.all(uid(c)) });
});

app.post('/api/import', async (c, next) => {
  if (limited(`planner-import:${uid(c)}`, 12, 3600_000)) return fail(c, 'too-many', 429);
  await next();
}, genericBodyLimit, async (c) => {
  const b = await c.req.json().catch(() => null);
  const docs = b?.docs;
  if (!Array.isArray(docs) || !docs.every((d) => typeof d?.key === 'string' && KEY.test(d.key))) return fail(c, 'not-an-export');
  try { db.docs.importAll(uid(c), docs); }
  catch (error) {
    if (error instanceof DocumentValidationError) return fail(c, error.message, error.status);
    throw error;
  }
  return c.json({ ok: true, count: docs.length });
});

app.all('/api/*', (c) => fail(c, 'Not found', 404));

// The built client, with the SPA fallback to index.html.
if (existsSync(STATIC_DIR)) {
  const index = readFileSync(resolve(STATIC_DIR, 'index.html'), 'utf8');
  headers.setIndex(index);
  const plainAsset = serveStatic({ root: STATIC_DIR });
  const compressedAssets = ['br', 'gzip'].map((encoding) => {
    const suffix = encoding === 'br' ? '.br' : '.gz';
    return { encoding, serve: serveStatic({
      root: STATIC_DIR,
      rewriteRequestPath: (path) => path + suffix,
      onFound: (path, c) => {
        c.header('Content-Type', getMimeType(path.slice(0, -suffix.length)) || 'application/octet-stream');
        c.header('Content-Encoding', encoding);
      },
    }) };
  });
  app.use('/assets/*', async (c) => {
    const weights = new Map();
    for (const entry of (c.req.header('Accept-Encoding') || '').toLowerCase().split(',')) {
      const [encoding, parameter] = entry.trim().split(';');
      const match = parameter?.trim().match(/^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/);
      weights.set(encoding.trim(), parameter === undefined ? 1 : Number(match?.[1] ?? 0));
    }
    const wildcard = weights.get('*');
    const identity = weights.get('identity') ?? (wildcard === 0 ? 0 : undefined);
    const candidates = compressedAssets
      .map(({ encoding, serve }) => ({ serve, weight: weights.get(encoding) ?? wildcard ?? 0 }));
    if (identity === undefined || identity > 0) candidates.push({ serve: plainAsset, weight: identity ?? Number.MIN_VALUE });
    c.header('Vary', 'Accept-Encoding', { append: true });
    for (const { serve, weight } of candidates.sort((a, b) => b.weight - a.weight)) {
      if (!weight) continue;
      const response = await serve(c, () => {});
      if (!response) continue;
      const immutable = response.ok && /-[\w-]{8,}\.[^/]+$/.test(c.req.path);
      response.headers.set('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-store');
      return response;
    }
    c.header('Cache-Control', 'no-store');
    if (identity === 0) {
      const response = await plainAsset(c, () => {});
      if (response) {
        await response.body?.cancel();
        return c.body(null, 406, { 'Content-Length': '0' });
      }
    }
    return c.notFound();
  });
  // .br/.gz copies made at build time (client/scripts/compress.mjs) go to clients that accept them
  app.use('*', serveStatic({ root: STATIC_DIR, precompressed: true }));
  app.get('*', (c) => c.html(index));
} else console.warn(`[config] No built client in ${STATIC_DIR}: only the API is served. Run "npm run build" and start again.`);

const HOST = process.env.HOST || '0.0.0.0';
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  console.log(`Shutdown Complete listening on :${info.port}${db.users.count() === 0 ? ' — open it in a browser to create the first account' : ''}`);
  if (!mailEnabled) console.log('E-mail is off (no SMTP_URL): sign-ups are not verified, and passwords are reset with: node server/src/cli.mjs reset-password <email>');
});
server.on('error', (error) => { console.error(listenProblem(error, { port: PORT, host: HOST })); process.exit(1); });
stopOnSignal({ server, close: () => db.close() });
