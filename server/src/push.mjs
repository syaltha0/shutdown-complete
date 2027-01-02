import { plannedDay } from './repeat.mjs';
import { billsToPay } from './bill-recur.mjs';
import { habitDue, reminderTimes } from './habit-rules.mjs';
import { inQuietHours } from './quiet.mjs';
import { dayStartOf, onPlanningScale, planningParts } from './planday.mjs';
import { zonedToUtc } from './calendar.mjs';
import { createECDH, createCipheriv, hkdfSync, createPrivateKey, sign, randomBytes } from 'node:crypto';

const decode = (s) => Buffer.from(s, 'base64url');
export function vapidKeys() {
  const e = createECDH('prime256v1'); e.generateKeys();
  return { publicKey: e.getPublicKey().toString('base64url'), privateKey: e.getPrivateKey().toString('base64url') };
}
export function authorization(endpoint, keys, subject, now = Date.now()) {
  const pub = decode(keys.publicKey);
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url'), d: keys.privateKey } });
  const enc = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const data = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 3600, sub: subject })}`;
  return `vapid t=${data}.${sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${keys.publicKey}`;
}
// RFC 8291 / RFC 8188: one final aes128gcm record, fresh ephemeral ECDH key and salt.
export function encryptPush(payload, keys, salt = randomBytes(16), privateKey) {
  const e = createECDH('prime256v1');
  if (privateKey) e.setPrivateKey(privateKey); else e.generateKeys();
  const pub = e.getPublicKey(), ua = decode(keys.p256dh);
  const hk = (ikm, s, info, len) => Buffer.from(hkdfSync('sha256', ikm, s, info, len));
  const ikm = hk(e.computeSecret(ua), decode(keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const cek = hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);
  if (plain.length > 3993) throw new Error('Push payload too large');
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([65]), pub, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

// Restrict endpoints to browser push services, preventing arbitrary outbound requests.
export function validSubscription(b) {
  try {
    const u = new URL(b.endpoint);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || b.endpoint.length > 2048) return false;
    // Chrome and most others, Firefox, Safari, and Edge on Windows (whose hosts carry a region: wns2-par02p.notify.windows.com)
    if (!['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(u.hostname)
      && !['.web.push.apple.com', '.notify.windows.com'].some((h) => u.hostname.endsWith(h))) return false;
    const p = decode(b.keys.p256dh), auth = decode(b.keys.auth);
    if (p.length !== 65 || p[0] !== 4 || auth.length !== 16) return false;
    const e = createECDH('prime256v1'); e.generateKeys(); e.computeSecret(p);
    new Intl.DateTimeFormat('en', { timeZone: b.timeZone });
    return typeof b.timeZone === 'string';
  } catch { return false; }
}

// ---- what is sent, and when: pure helpers (unit tested) ----
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_PLANNED = 240;           // the longest a focus phase can run (client/src/lib/focus.ts)
const LATE = 15 * 60_000;          // a phase that ended longer ago than this is not announced any more
const DAILY_WINDOW = 20;           // minutes after its time that a morning or evening reminder may still go out
const PER_USER_HOUR = 240;         // pushes one account may cause per hour, over all its devices
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** When the running focus or break phase ends (ms), or null when nothing is running (none, paused, malformed). */
export function phaseEnd(active) {
  if (!active || typeof active !== 'object' || active.pausedLeft != null) return null;
  const start = Date.parse(active.startedAt), planned = Number(active.plannedMin);
  if (!Number.isFinite(start) || !Number.isFinite(planned) || planned <= 0 || planned > MAX_PLANNED) return null;
  return start + planned * 60_000;
}

/** The shutdown time to remind at when none was chosen: the end of the workday set up in Settings, otherwise 17:30. */
export function closingTime(settings) {
  const h = settings?.endHour;
  return settings?.setupDone && !settings.wholeDay && Number.isInteger(h) && h >= 12 && h <= 23 ? `${String(h).padStart(2, '0')}:00` : '17:30';
}

/** The work days (0 = Sunday … 6): the chosen ones, else every day for an account that had asked for weekend reminders, else Monday to Friday. */
function workDaysOf(settings) {
  if (Array.isArray(settings?.workDays)) return [...new Set(settings.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
  return settings?.notify?.weekends === true ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
}

/** The notification choices of an account, with the defaults filled in. */
export function notifyChoices(settings) {
  const n = settings?.notify && typeof settings.notify === 'object' ? settings.notify : {};
  const time = (t, fallback) => (typeof t === 'string' && TIME.test(t) ? t : fallback);
  return { focus: n.focus !== false, morning: n.morning === true, morningAt: time(n.morningAt, '08:30'), evening: n.evening === true, eveningAt: time(n.eveningAt, closingTime(settings)), workDays: workDaysOf(settings) };
}

/** What to send when the running phase ends: the kind, a stable id (a longer phase is a new announcement), and whether to offer the next phase's button. */
export function focusPlan(active, settings) {
  if (active?.countUp && active.phase === 'focus') return null;
  const at = phaseEnd(active);
  if (at == null) return null;
  const focus = active.phase === 'focus', f = settings?.focus ?? {};
  return { at, id: `focus:${active.startedAt}:${active.plannedMin}`, type: focus ? 'focus-end' : 'break-end', act: focus ? f.autoBreak === false : !f.autoFocus };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const zones = new Map();
function localParts(ms, timeZone) {
  let fmt = zones.get(timeZone);
  if (!fmt) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }); zones.set(timeZone, fmt); }
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute), weekday: WEEKDAYS.indexOf(p.weekday) };
}
/** The device's local time as the planning day (one that begins after midnight counts the small hours to the day before). */
function planningLocal(ms, timeZone, settings) {
  const l = localParts(ms, timeZone), p = planningParts(l.date, l.minute, dayStartOf(settings));
  if (p.date === l.date) return l;
  const wd = new Date(`${p.date}T12:00:00Z`).getUTCDay();
  return { date: p.date, minute: p.minute, weekday: wd };
}
const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** Habits to remind of now: one entry per habit and reminder time that has come, due on this day, not yet done, skipped or paused (pure; unit tested).
 *  A habit may have several times (remindAt plus reminders); within the window only the latest time that has passed counts, so two close times do not ping twice.
 *  Each entry carries the time it is for as remindAt; an hour before the planning day begins belongs to its end. Weekday 0 is Monday. A "days" habit is due on its days; a weekly quota is due every day until the week's count is met. */
export function habitsDue(settings, date, minute, dayOf) {
  const out = [], ds = dayStartOf(settings);
  for (const h of settings?.metrics ?? []) {
    if (!h || typeof h !== 'object') continue;
    const now = reminderTimes(h).map((t) => ({ t, d: minute - onPlanningScale(minutes(t), ds) })).filter((x) => x.d >= 0 && x.d < DAILY_WINDOW).sort((a, b) => a.d - b.d)[0];
    if (now && habitDue(h, date, dayOf)) out.push({ ...h, remindAt: now.t });
  }
  return out;
}

/** Routines to remind of now: suggested for this weekday (Monday = 0) at a time that has just come, not yet done today (pure; unit tested). */
function routinesDue(doc, date, minute, weekday, dayStart) {
  const done = new Set(Array.isArray(doc?.log?.[date]) ? doc.log[date] : []);
  return (Array.isArray(doc?.routines) ? doc.routines : []).filter((r) => {
    if (!r || typeof r.time !== 'string' || !/^\d{2}:\d{2}$/.test(r.time) || !Array.isArray(r.days) || !r.days.includes(weekday)) return false;
    if (!Array.isArray(r.steps) || !r.steps.length || done.has(r.id)) return false;
    const d = minute - onPlanningScale(minutes(r.time), dayStart);
    return d >= 0 && d < DAILY_WINDOW;
  });
}

/** Whether a task's own reminder may go out at all: open, due at an hour, and a reminder chosen. */
const reminds = (t) => !!t && typeof t === 'object' && !t.done && !t.cancelled && !t.someday && Number.isFinite(t.remind) && t.remind >= 0
  && typeof t.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.due) && typeof t.dueTime === 'string' && TIME.test(t.dueTime);

// The same few tasks around today are asked about every minute and for every device, and when one is due never changes.
const dueTimes = new Map();
function dueAt(due, dueTime, timeZone) {
  const key = `${due}T${dueTime} ${timeZone}`;
  let at = dueTimes.get(key);
  if (at === undefined) {
    at = zonedToUtc({ y: +due.slice(0, 4), mo: +due.slice(5, 7), d: +due.slice(8), h: +dueTime.slice(0, 2), mi: +dueTime.slice(3) }, timeZone);
    if (dueTimes.size >= 5000) dueTimes.clear();
    dueTimes.set(key, at);
  }
  return at;
}

/** Tasks whose reminder time has come and that are not due longer ago than a quarter of an hour (pure; unit tested). A
 *  repeating task of the lists that is also on the day is reminded of once, as the day has it. */
export function tasksDue(listed, planned, at, timeZone) {
  const own = (planned ?? []).filter((t) => t && typeof t === 'object');
  const occurrence = (t) => JSON.stringify([t.id, t.due, t.start]);
  const plannedRepeats = new Set(own.filter((x) => x.plannedRepeat).map((x) => occurrence(x.plannedRepeat)));
  return [...(listed ?? []).filter((t) => reminds(t) && !(t.repeat && plannedRepeats.has(occurrence(t)))), ...own.filter(reminds)].filter((t) => {
    // Exclude distant tasks before doing the two time-zone conversions. Even at the extremes a
    // local date is within a day of UTC, and a reminder has at most one day to be delivered.
    const estimate = Date.parse(`${t.due}T${t.dueTime}:00Z`) - t.remind * 60000;
    if (estimate > at + 86400_000 || estimate < at - 2 * 86400_000 - LATE) return false;
    const due = dueAt(t.due, t.dueTime, timeZone);
    const first = due - t.remind * 60_000;
    // what was sent is remembered for two days, so one set a week ahead has its say on its own day only
    return at >= first && at < Math.min(due + LATE, first + 86400_000 + LATE);
  });
}

export function pushService(db, { subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com', send = fetch, clock = Date.now, timers = true } = {}) {
  let keys = db.meta.get('vapid');
  if (!keys) { keys = JSON.stringify(vapidKeys()); db.meta.set('vapid', keys); }
  keys = JSON.parse(keys);
  let running = false;
  const sent = new Map();   // user -> times of recent pushes (the per-account limit)
  const armed = new Map();  // user -> timer for that account's next focus end

  const allowed = (user, at) => {
    const recent = (sent.get(user) ?? []).filter((t) => t > at - 3600_000);
    if (recent.length >= PER_USER_HOUR) { sent.set(user, recent); return false; }
    recent.push(at); sent.set(user, recent); return true;
  };

  // One push to one device, once: the claim is the deduplication, an expired subscription is dropped.
  // Only a short type (with a count, or the id of a block or task, never its name) leaves here, encrypted for that
  // device; no endpoint or key is ever logged.
  async function deliver(sub, id, payload, ttl, at) {
    if (db.users.byId(sub.user_id)?.suspended) return;
    if (!db.push.claim(sub.endpoint, id, at)) return;
    if (!allowed(sub.user_id, at)) { db.push.release(sub.endpoint, id); return; }
    try {
      const res = await send(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: authorization(sub.endpoint, keys, subject), TTL: String(ttl), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body: encryptPush(JSON.stringify(payload), JSON.parse(sub.keys)) });
      if (res.status === 404 || res.status === 410) db.push.remove(sub.user_id, sub.endpoint);
      else if (res.status === 429 || res.status >= 500) db.push.release(sub.endpoint, id);
      await res.body?.cancel();
    } catch { /* keep the claim after an ambiguous delivery to avoid duplicates */ }
  }

  async function test(user) {
    if (db.users.byId(user)?.suspended) return 'no-subscriptions';
    if (!keys.publicKey || !keys.privateKey) return 'push-disabled';
    const subscriptions = db.push.forUser(user);
    if (!subscriptions.length) return 'no-subscriptions';
    const results = await Promise.all(subscriptions.map(async (sub) => {
      try {
        const res = await send(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: authorization(sub.endpoint, keys, subject), TTL: '60', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body: encryptPush(JSON.stringify({ type: 'test' }), JSON.parse(sub.keys)) });
        if (res.status === 404 || res.status === 410) db.push.remove(user, sub.endpoint);
        await res.body?.cancel();
        return res.ok;
      } catch { return false; }
    }));
    return results.every(Boolean) ? null : 'push-failed';
  }

  // The minute check asks for the same few documents for every device and every kind of reminder. Each is parsed again
  // only when it has changed; what a whole minute did not ask for is let go. The values are shared: never change one.
  const parsed = new Map();   // user -> key -> { stamp, value, used }
  let round = 0;
  function docOf(user, key) {
    const stamp = db.docs.stamp(user, key);
    if (stamp == null) { parsed.get(user)?.delete(key); return undefined; }
    let own = parsed.get(user);
    if (!own) parsed.set(user, own = new Map());
    let entry = own.get(key);
    if (entry?.stamp !== stamp) own.set(key, entry = { stamp, value: db.docs.get(user, key)?.value });
    entry.used = round;
    return entry.value;
  }
  function forget() {
    for (const [user, own] of parsed) {
      for (const [key, entry] of own) if (entry.used < round) own.delete(key);
      if (!own.size) parsed.delete(user);
    }
    round++;
  }

  const dayDoc = (user, date) => docOf(user, `day:${date}`);
  /** Today with the blocks of the weekly schedule, which the day itself gets only when it is opened. */
  const blocksOf = (user, settings, date, today = date) => plannedDay(dayDoc(user, date), date, settings, today)?.columns?.at(-1)?.blocks ?? [];

  async function blocks(sub, settings, local, at) {
    const before = settings?.reminders?.before;
    if (!Number.isFinite(before) || before < 0 || before > 1440) return;
    // The lead can cross the planning-day boundary. The claim and link belong to the block's day.
    const boundary = dayStartOf(settings);
    const ahead = local.minute + before >= 1440 + boundary;
    for (const offset of ahead ? [0, 1] : [0]) {
      const day = offset ? addDays(local.date, 1) : local.date;
      const minute = local.minute - offset * 1440;
      for (const b of blocksOf(sub.user_id, settings, day, local.date)) {
        if (!Number.isFinite(b.start) || (offset && b.start < boundary) || minute < b.start - before || minute >= b.start + 5) continue;
        await deliver(sub, `${day}:${b.id}:${b.start}`, { type: 'block', id: b.id, day }, 300, at);
      }
    }
  }

  // A task can be on Monday's plan and due on Friday. Keep only the scheduling fields
  // in memory, reading each document again only when its version changes.
  const reminders = new Map();
  function remindersOf(user) {
    const previous = reminders.get(user);
    // the day versions are a walk over every day there is: the next device of the same minute does without it
    const changes = db.docs.changes();
    if (previous?.changes === changes) return previous;
    const version = db.docs.version(user, 'inbox');
    const days = db.docs.dayVersions(user);
    if (previous?.version === version && previous.days === days) { previous.changes = changes; return previous; }
    const docs = new Map();
    const planned = [];
    function read(key, version, field) {
      let entry = previous?.docs.get(key);
      if (entry?.version !== version) {
        const rows = db.docs.get(user, key)?.value?.[field];
        const items = [];
        for (const t of Array.isArray(rows) ? rows : []) {
          if (!reminds(t) && !t?.plannedRepeat) continue;
          const { id, due, dueTime, remind, start, repeat, plannedRepeat, done, cancelled, someday } = t;
          items.push({ id, due, dueTime, remind, start, repeat, plannedRepeat, done, cancelled, someday,
            day: field === 'tasks' ? key.slice(4) : undefined });
        }
        entry = { version, items };
      }
      docs.set(key, entry);
      return entry.items;
    }
    const listed = version ? read('inbox', version, 'items') : [];
    for (const [key, version] of Object.entries(JSON.parse(days))) {
      for (const t of read(key, version, 'tasks')) planned.push(t);
    }
    const current = { changes, version, days, docs, listed, planned };
    reminders.set(user, current);
    return current;
  }
  async function tasks(sub, local, at) {
    const { listed, planned } = remindersOf(sub.user_id);
    for (const t of tasksDue(listed, planned, at, sub.timezone)) {
      const id = t.plannedRepeat?.id ?? t.id;
      await deliver(sub, `task:${id}:${t.due}T${t.dueTime}:${t.remind}`, { type: 'task', id: t.id, day: t.day ?? local.date }, 900, at);
    }
  }

  /** What a block or task reminder is about, asked for by the device it reached (its name never goes through a push service). */
  function about(user, type, id, date) {
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const day = dayDoc(user, date);
    if (type === 'block') {
      const b = (plannedDay(day, date, docOf(user, 'settings'), date)?.columns?.at(-1)?.blocks ?? []).find((x) => x.id === id);
      return b ? { name: String(b.label ?? ''), start: b.start, end: b.end } : null;
    }
    const t = type === 'task' ? [...(day?.tasks ?? []), ...(db.docs.get(user, 'inbox')?.value?.items ?? [])].find((x) => x?.id === id) : null;
    return t ? { name: String(t.text ?? ''), due: t.due, time: t.dueTime, listed: !day?.tasks?.includes(t) } : null;
  }

  /** The focus or break phase running for this device's day: today's document, or yesterday's for a session begun before midnight. */
  function plansFor(sub, settings, local) {
    if (!notifyChoices(settings).focus) return [];
    return [local.date, addDays(local.date, -1)].map((d) => focusPlan(dayDoc(sub.user_id, d)?.focus?.active, settings)).filter(Boolean);
  }
  async function focus(sub, settings, local, at) {
    for (const p of plansFor(sub, settings, local)) {
      if (p.at > at || at - p.at > LATE) continue;
      await deliver(sub, p.id, { type: p.type, ...(p.act ? { act: 1 } : {}) }, 600, at);
    }
  }

  async function daily(sub, settings, local, at) {
    const n = notifyChoices(settings);
    if (!n.workDays.includes(local.weekday)) return;
    const ds = dayStartOf(settings);
    const due = (t, morning = false) => { const minute = minutes(t); const d = local.minute - (morning ? Math.max(ds, minute) : onPlanningScale(minute, ds)); return d >= 0 && d < DAILY_WINDOW; };
    const day = dayDoc(sub.user_id, local.date);
    if (n.morning && local.minute < 1440 && due(n.morningAt, true)) {
      const count = blocksOf(sub.user_id, settings, local.date).length;
      const tasks = settings.notify?.morningTasks === false ? [] : [...(docOf(sub.user_id, 'inbox')?.items ?? []), ...(day?.tasks ?? [])];
      const dueTasks = new Set(tasks.filter(t => !t.done && !t.cancelled && !t.someday && t.due === local.date).map(t => t.plannedRepeat?.id ?? t.id)).size;
      // bills due today that still need paying by hand, when the Bills part is on (it is off unless turned on)
      const bills = settings.features?.bills === true ? billsToPay(docOf(sub.user_id, 'bills')?.items, local.date) : 0;
      await deliver(sub, `morning:${local.date}`, { type: 'morning', ...(count > 0 ? { n: Math.min(count, 99) } : {}), ...(dueTasks > 0 ? { tasks: dueTasks } : {}), ...(bills > 0 ? { bills: Math.min(bills, 99) } : {}) }, 1800, at);
    }
    if (n.evening && due(n.eveningAt) && !day?.shutdown?.done) await deliver(sub, `evening:${local.date}`, { type: 'evening', ...(local.minute >= 1440 ? { day: local.date } : {}) }, 1800, at);
  }

  /** A habit's own reminder goes out on every day it is due, weekends included: one push per reminder time, only the count leaves the server. */
  async function habits(sub, settings, local, at) {
    if (settings?.features?.habits === false) return;
    const groups = new Map();
    for (const h of habitsDue(settings, local.date, local.minute, (d) => dayDoc(sub.user_id, d))) groups.set(h.remindAt, (groups.get(h.remindAt) ?? 0) + 1);
    for (const [time, count] of groups) await deliver(sub, `habit:${local.date}:${time}`, { type: 'habit', n: Math.min(count, 99) }, 1800, at);
  }

  /** Routines with a suggested time: one push per time when their feature is on (only the count leaves the server). */
  async function routines(sub, settings, local, at) {
    if (settings?.features?.routines !== true) return;
    const due = routinesDue(docOf(sub.user_id, 'routines'), local.date, local.minute, (local.weekday + 6) % 7, dayStartOf(settings));
    const groups = new Map();
    for (const r of due) groups.set(r.time, (groups.get(r.time) ?? 0) + 1);
    for (const [time, count] of groups) await deliver(sub, `routine:${local.date}:${time}`, { type: 'routine', n: Math.min(count, 99) }, 1800, at);
  }

  async function check(sub, at) {
    try {
      const settings = docOf(sub.user_id, 'settings');
      if (inQuietHours(settings, at, sub.timezone)) return;
      const local = planningLocal(at, sub.timezone, settings);
      // the day is closed and the person chose quiet: until the next planning day begins, only a running focus or break may speak
      if (settings?.quietAfterShutdown && dayDoc(sub.user_id, local.date)?.shutdown?.done) { await focus(sub, settings, local, at); return; }
      await blocks(sub, settings, local, at);
      await tasks(sub, local, at);
      await focus(sub, settings, local, at);
      await daily(sub, settings, local, at);
      await habits(sub, settings, local, at);
      await routines(sub, settings, local, at);
    } catch { /* one malformed document must not stop reminders for other accounts */ }
  }

  /** The focus announcements waiting for this account: what, and when each goes out (arms the timer; the tests read it). */
  function pending(user, at = clock()) {
    const settings = docOf(user, 'settings'), out = [];
    for (const sub of db.push.forUser(user)) {
      try { for (const p of plansFor(sub, settings, planningLocal(at, sub.timezone, settings))) if (p.at > at - LATE) out.push({ ...p, endpoint: sub.endpoint }); } catch { /* ignore */ }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  function arm(user, at = clock()) {
    clearTimeout(armed.get(user)); armed.delete(user);
    if (!timers) return;
    const next = pending(user, at).find((p) => p.at > at);
    if (!next) return;
    // the phase is read again when its time comes, so a pause, extension, skip or stop in between cannot send a stale push
    const t = setTimeout(() => { armed.delete(user); refresh(user).catch(() => {}); }, Math.min(next.at - at + 300, 2 ** 31 - 1));
    t.unref(); armed.set(user, t);
  }

  /** The account's documents changed (or a timer fired): send what is due and arm the next focus end. */
  async function refresh(user, at = clock()) {
    for (const sub of db.push.forUser(user)) await check(sub, at);
    arm(user, at);
  }

  async function tick(now = new Date()) {
    if (running) return;
    running = true;
    try {
      db.push.prune(now.getTime() - 2 * 86400_000);
      const users = new Set();
      for (const sub of db.push.all()) { users.add(sub.user_id); await check(sub, now.getTime()); }
      for (const u of reminders.keys()) if (!users.has(u)) reminders.delete(u);
      for (const u of users) arm(u, now.getTime());
      forget();
    } finally { running = false; }
  }
  return { publicKey: keys.publicKey, test, about, tick, refresh, pending, start() { const t = setInterval(() => void tick(), 60000); t.unref(); void tick(); return t; } };
}
