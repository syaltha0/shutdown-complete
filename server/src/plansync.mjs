// The time blocks as a calendar on the linked server, kept in step both ways (davsync.mjs runs this after the tasks).
// Every block between a week ago and two months ahead is one event of a calendar made for them. An event moved, renamed
// or deleted there changes the block here, and an event added there becomes a block. Both sides are compared with what
// they were at the last sync; when both changed the same block, this planner's version wins.
import { createHash } from 'node:crypto';
import { eventSpan, parseFeed, zonedToUtc, zoneParts } from './calendar.mjs';
import { icsEscape as esc, icsFold as fold } from './vtodo.mjs';
import { privateTaskIds } from './publication.mjs';
import { dayStartOf } from './planday.mjs';
import { blankDay, plannedDay, withPlannedDays } from './repeat.mjs';

export const PLAN_SLUG = 'sc-time-blocks';
const PAST = 7, AHEAD = 60, DAY = 86_400_000, SUFFIX = '@shutdown-complete';
const KINDS = ['deep', 'shallow', 'meeting', 'overflow', 'personal'];
const shift = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isoOf = (p) => `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const instant = (date, minute, tz) => {
  const d = shift(date, Math.floor(minute / 1440)), m = minute % 1440;
  return zonedToUtc({ y: +d.slice(0, 4), mo: +d.slice(5, 7), d: +d.slice(8), h: Math.floor(m / 60), mi: m % 60 }, tz);
};
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('base64url').slice(0, 22);
const localHash = (date, b, hidden, tz) => hashOf([date, b.start, b.end, b.label ?? '', b.note ?? '', b.kind, hidden, tz]);
const unescape = (v) => v.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
/** A block id for an event: the one it was sent with, or a stable one for an event made there. */
const blockIdOf = (uid) => (uid.endsWith(SUFFIX) ? uid.slice(0, -SUFFIX.length) : `nc-${hashOf(uid)}`);

/** The properties of a block's event that this planner owns. */
function ownLines(date, b, hidden, tz) {
  return [`DTSTART:${stamp(instant(date, b.start, tz))}`, `DTEND:${stamp(instant(date, b.end, tz))}`, `SUMMARY:${esc(b.label ?? '')}`,
    ...(b.note ? [`DESCRIPTION:${esc(b.note)}`] : []), `CATEGORIES:${esc(b.kind)}`, ...(hidden ? ['CLASS:PRIVATE'] : [])];
}
const OWN = /^(DTSTAMP|LAST-MODIFIED|DTSTART|DTEND|DURATION|SUMMARY|DESCRIPTION|CATEGORIES|CLASS)[;:]/i;

/** The event of a block; what another app added to it (place, alarms, guests) stays. */
export function blockIcs(uid, date, b, hidden, tz, was) {
  const now = stamp(Date.now()), own = [`DTSTAMP:${now}`, `LAST-MODIFIED:${now}`, ...ownLines(date, b, hidden, tz)];
  let out;
  if (was) {
    out = [];
    let depth = 0, inEvent = false;
    for (const line of was.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(Boolean)) {
      if (/^END:/i.test(line)) { if (inEvent && depth === 1) { out.push(...own); inEvent = false; } if (depth) depth--; }
      else if (/^BEGIN:VEVENT\s*$/i.test(line)) { inEvent = true; depth = 1; out.push(line); continue; }
      else if (/^BEGIN:/i.test(line) && inEvent) depth++;
      if (inEvent && depth === 1 && OWN.test(line)) continue;
      out.push(line);
    }
  } else out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shutdown Complete//Planner//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', `UID:${esc(uid)}`, ...own, 'END:VEVENT', 'END:VCALENDAR'];
  return out.map(fold).join('\r\n') + '\r\n';
}

/** An event as a block: { uid, date, start, end, label, note, kind }; `date` is null when it cannot be one (all day, repeating, over several days). */
export function eventBlock(ics, tz, dayStart = 0) {
  const events = parseFeed(ics), ev = events[0];
  if (!ev?.uid) return null;
  const raw = (name) => {
    let depth = 0;
    for (const line of ics.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')) {
      if (/^BEGIN:/i.test(line)) depth++; else if (/^END:/i.test(line)) depth--;
      else if (depth === 2 && new RegExp(`^${name}[;:]`, 'i').test(line)) return unescape(line.slice(line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/) + 1)).trim();
    }
    return '';
  };
  const category = raw('CATEGORIES').toLowerCase();
  const out = { uid: ev.uid, date: null, label: (ev.title ?? '').slice(0, 500), note: raw('DESCRIPTION').slice(0, 10_000), kind: KINDS.includes(category) ? category : null };
  const span = events.length === 1 && !ev.rrule && !ev.rdates && !ev.cancelled ? eventSpan(ev, tz) : null;
  if (!span) return out;
  const p = zoneParts(span.start, tz);
  let date = isoOf(p), start = p.h * 60 + p.mi;
  if (start < dayStart) { date = shift(date, -1); start += 1440; }
  const end = start + Math.round((span.end - span.start) / 60_000);
  if (end <= start || end > 1440 + dayStart) return out;
  return { ...out, date, start, end };
}

/** The blocks of a day as they really stood: a redrawn day keeps what lay before each redraw. */
function blocksOf(day) {
  const cols = day?.columns ?? [], last = cols.length - 1;
  return cols.flatMap((c, i) => (c.blocks ?? []).flatMap((b) => {
    if (i === last) return [{ b, closed: false }];
    const end = Math.min(b.end, c.closedAt ?? b.end);
    return end > b.start ? [{ b: { ...b, end }, closed: true }] : [];
  }));
}

/**
 * One pass. `plan` ({ href, items }) is changed as each step is done on both sides, so an interrupted pass goes on where
 * it stopped. `events(from, to)` lists the calendar, `call` talks to the server, `count` keeps the sync log.
 */
export async function syncPlan({ db, userId, plan, tz, now = Date.now(), events, call, count, onTitle = () => {} }) {
  const settings = db.docs.get(userId, 'settings')?.value, dayStart = dayStartOf(settings);
  const wall = zoneParts(now, tz), today = isoOf(wall), from = shift(today, -PAST), to = shift(today, AHEAD);
  // the day being planned (the small hours may belong to the day before); from it on the weekly schedule fills days nobody opened yet
  const open = wall.h * 60 + wall.mi < dayStart ? shift(today, -1) : today;
  const dayOf = (date) => plannedDay(db.docs.get(userId, `day:${date}`)?.value, date, settings, open);
  const inWindow = (d) => d >= from && d <= to;
  // what has slipped into the past is settled: it stays on both sides and is not looked at again
  for (const [uid, s] of Object.entries(plan.items)) if (s.date < from) delete plan.items[uid];

  const { there, unread } = await events(`${shift(from, -1)}T00:00:00Z`, `${shift(to, 2)}T00:00:00Z`);
  const remote = new Map();
  for (const x of there) { const e = eventBlock(x.ics, tz, dayStart); if (e) remote.set(e.uid, { ...x, ...e }); }

  // the documents are read after the listing arrived, so nothing changed here meanwhile is missed
  const inbox = db.docs.get(userId, 'inbox'), days = withPlannedDays(db.docs.range(userId, `day:${from}`, `day:${to}`), settings, open, to);
  const hidden = privateTaskIds([...(inbox ? [inbox] : []), ...days]);
  const uidOf = new Map([...[...remote.keys()].map((uid) => [blockIdOf(uid), uid]), ...Object.entries(plan.items).map(([uid, s]) => [s.id, uid])]);
  const here = new Map(), ids = new Set();
  for (const { key, value } of days) for (const { b, closed } of blocksOf(value)) {
    // a block drawn from an event of the linked calendars is in that calendar already
    if (b.source?.calendar?.startsWith('nc-') || !(b.end > b.start)) continue;
    const date = key.slice(4), id = ids.has(b.id) ? `${b.id}-${date}` : b.id;
    ids.add(id);
    here.set(uidOf.get(id) ?? `${id}${SUFFIX}`, { id, b, date, closed, hidden: hidden.has(b.task?.id), hash: localHash(date, b, hidden.has(b.task?.id), tz) });
  }

  const editDay = (date, change) => {
    const doc = db.docs.get(userId, `day:${date}`), day = dayOf(date) ?? blankDay(), last = day.columns.length - 1;
    const columns = day.columns.map((c, i) => (i === last ? { ...c, blocks: change(c.blocks ?? []) } : c));
    if (db.docs.put(userId, `day:${date}`, { ...day, columns }, doc?.version ?? 0).conflict) throw Object.assign(new Error('busy'), { code: 'busy' });
  };
  /** A block edited here since it was read must not be overwritten by what came from there: the next pass compares it. */
  const same = (L) => {
    const now = blocksOf(dayOf(L.date)).find((x) => !x.closed && x.b.id === L.b.id);
    if (!now || localHash(L.date, now.b, L.hidden, tz) !== L.hash) throw Object.assign(new Error('busy'), { code: 'busy' });
  };
  const send = async (uid, L, R) => {
    const href = R?.href ?? `${plan.href.replace(/\/?$/, '/')}${encodeURIComponent(L.id)}.ics`;
    const put = await call('PUT', href, blockIcs(uid, L.date, L.b, L.hidden, tz, R?.ics), { 'content-type': 'text/calendar; charset=utf-8', ...(R ? (R.etag ? { 'if-match': R.etag } : {}) : { 'if-none-match': '*' }) });
    count('sent');
    plan.items[uid] = { id: L.id, href, etag: put.etag, hash: L.hash, date: L.date };
  };
  const pull = (uid, R, L, s) => {
    if (L) same(L);
    const id = L?.b.id ?? s?.id ?? blockIdOf(uid);
    const b = { ...(L?.b ?? { id, kind: R.kind ?? 'meeting' }), start: R.start, end: R.end, label: R.label, note: R.note, ...(R.kind ? { kind: R.kind } : {}) };
    if (b.task && L.b.label !== R.label) b.taskLabelCustom = true;
    if (L && L.date !== R.date) editDay(L.date, (list) => list.filter((x) => x.id !== id));
    editDay(R.date, (list) => [...list.filter((x) => x.id !== id), b].sort((a, z) => a.start - z.start));
    count('received');
    plan.items[uid] = { id: L?.id ?? id, href: R.href, etag: R.etag, date: R.date, hash: localHash(R.date, b, hidden.has(b.task?.id), tz) };
  };

  let changed = false;
  for (const uid of new Set([...here.keys(), ...remote.keys(), ...Object.keys(plan.items)])) {
    const s = plan.items[uid], L = here.get(uid);
    let R = remote.get(uid);
    onTitle(L?.b.label ?? R?.label ?? '');
    if (!R && s) {
      if (unread(s.href)) { count('skipped'); continue; }
      // not in the listing: deleted, or only moved beyond the days that were asked for
      const got = await call('GET', s.href);
      if (got.status === 200) {
        const e = eventBlock(got.text, tz, dayStart);
        if (!e) { count('skipped'); continue; }
        R = { href: s.href, etag: got.etag, ics: got.text, ...e };
      } else if (got.status !== 404 && got.status !== 410) throw Object.assign(new Error('report'), { code: 'report', status: got.status });
    }
    if (R && !R.date) { count('skipped'); continue; }
    const lChanged = !s || !L || L.hash !== s.hash, rChanged = !s || !R || R.etag !== s.etag;
    if (L && R) {
      if (s && !lChanged && !rChanged) { count('skipped'); continue; }
      if (!s && localHash(R.date, { ...L.b, start: R.start, end: R.end, label: R.label, note: R.note, kind: R.kind ?? L.b.kind }, L.hidden, tz) === L.hash) {
        plan.items[uid] = { id: L.id, href: R.href, etag: R.etag, hash: L.hash, date: L.date }; count('skipped'); continue;
      }
      if (rChanged && !lChanged && !L.closed) { pull(uid, R, L, s); changed = true; } else await send(uid, L, R);
    } else if (L) {
      if (s && !lChanged && !L.closed) { // deleted there
        same(L);
        editDay(L.date, (list) => list.filter((x) => x.id !== L.b.id));
        count('deleted'); delete plan.items[uid]; changed = true;
      } else {
        try { await send(uid, L, null); } catch (e) { if (e.code !== 'conflict') throw e; count('skipped'); }
      }
    } else if (R) {
      if (s && !rChanged) { // deleted here
        try { await call('DELETE', R.href, undefined, R.etag ? { 'if-match': R.etag } : {}); } catch (e) { if (e.status !== 404) throw e; }
        count('deleted'); delete plan.items[uid];
      } else if (inWindow(R.date)) { pull(uid, R, null, s); changed = true; }
    } else delete plan.items[uid];
  }
  return changed;
}
