// Calendars to plan around: an account can link the read-only subscription (ICS) address of a Google, Outlook or iCloud
// calendar, and the day's grid shows its events so the plan is drawn around them (fixed appointments first).
// The server fetches the feed (a browser cannot, across sites), reads it, unrolls repeating events, and hands back the
// events of a few days in the person's own time zone, as minutes of each day. Nothing is ever written to a calendar.
//
// A feed address comes from a user, so the fetch is careful: http(s) only, no addresses on this machine or its private
// network (the planner must not become a way to reach them), a short timeout, a size cap, a few redirects at most.
import { clockParts, wallInstant, zoneFormat } from './zone-format.mjs';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { guardedFetch, privateAddress } from './safefetch.mjs';

const TIMEOUT = 10_000, MAX_BYTES = 5 * 1024 * 1024, CACHE_MS = 10 * 60_000, MAX_DAYS = 62;

// ---------------- fetching, safely ----------------
const hostOf = (u) => u.hostname.replace(/^\[|\]$/g, '');
/** Whether the owner allowed this host on a private network (CALENDAR_PRIVATE_HOSTS, or everything with CALENDAR_ALLOW_PRIVATE=on). */
export function privateAllowed(host) {
  if (process.env.CALENDAR_ALLOW_PRIVATE === 'on') return true; // Explicit server-wide opt-in; prefer the host allowlist.
  return (process.env.CALENDAR_PRIVATE_HOSTS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).includes(String(host).toLowerCase());
}

/** Why a feed address cannot be used ('url', 'private'), or null. Connections are checked again where they are made (safefetch.mjs). */
export async function feedProblem(raw) {
  let u;
  try { u = new URL(String(raw).trim().replace(/^webcals?:\/\//i, 'https://')); } catch { return 'url'; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return 'url';
  const host = hostOf(u);
  if (privateAllowed(host)) return null;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'private';
  try {
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => privateAddress(a.address))) return 'private';
  } catch { return 'unreachable'; }
  return null;
}

async function fetchFeed(raw) {
  let url = String(raw).trim().replace(/^webcals?:\/\//i, 'https://');
  for (let hop = 0; hop < 4; hop++) {
    const problem = await feedProblem(url);
    if (problem) throw Object.assign(new Error(problem), { code: problem });
    let res;
    try {
      res = await guardedFetch(url, { timeoutMs: TIMEOUT, maxBytes: MAX_BYTES, allowPrivate: privateAllowed(hostOf(new URL(url))), headers: { accept: 'text/calendar, text/plain;q=0.8, */*;q=0.1', 'user-agent': 'ShutdownComplete-calendar/1' } });
    } catch (e) { throw Object.assign(new Error(e.code || 'unreachable'), { code: ['private', 'too-big'].includes(e.code) ? e.code : 'unreachable' }); }
    if (res.status >= 300 && res.status < 400 && res.headers.location) { url = new URL(res.headers.location, url).href; continue; }
    if (res.status < 200 || res.status >= 300) throw Object.assign(new Error('unreachable'), { code: res.status === 401 || res.status === 403 || res.status === 404 ? 'denied' : 'unreachable' });
    const text = res.body.toString('utf8');
    if (!/BEGIN:VCALENDAR/i.test(text)) throw Object.assign(new Error('not-calendar'), { code: 'not-calendar' });
    return text;
  }
  throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
}

// ---------------- reading the feed ----------------
const unescape = (v) => v.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c)).trim();

/** The lines of a feed, unfolded, as { name, params, value }. */
function* lines(text) {
  const raw = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  for (const line of raw) {
    // the name and its parameters end at the first colon outside quotes: Outlook's zones are named "(UTC+01:00) Berlin"
    const m = /^((?:[^":]|"[^"]*")*):/.exec(line) ?? /^([^:]*):/.exec(line);
    if (!m) continue;
    const head = m[1], value = line.slice(m[0].length);
    const [name, ...ps] = head.match(/(?:[^";]|"[^"]*"|")+/g) ?? [''];
    const params = {};
    for (const p of ps) { const [k, v = ''] = p.split('='); params[k.toUpperCase()] = v.replace(/^"|"$/g, ''); }
    yield { name: name.toUpperCase(), params, value };
  }
}

// Outlook and Exchange name zones the Windows way
const WINDOWS_ZONES = {
  'turkey standard time': 'Europe/Istanbul', 'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik',
  'w. europe standard time': 'Europe/Berlin', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw',
  'romance standard time': 'Europe/Paris', 'e. europe standard time': 'Europe/Chisinau', 'fle standard time': 'Europe/Kiev',
  'gtb standard time': 'Europe/Bucharest', 'russian standard time': 'Europe/Moscow', 'eastern standard time': 'America/New_York',
  'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'pacific standard time': 'America/Los_Angeles',
  'india standard time': 'Asia/Kolkata', 'china standard time': 'Asia/Shanghai', 'tokyo standard time': 'Asia/Tokyo',
  'aus eastern standard time': 'Australia/Sydney', 'arabian standard time': 'Asia/Dubai', 'arab standard time': 'Asia/Riyadh',
  'israel standard time': 'Asia/Jerusalem', 'egypt standard time': 'Africa/Cairo', 'south africa standard time': 'Africa/Johannesburg',
  'utc': 'UTC', 'coordinated universal time': 'UTC',
};
function zone(tzid) {
  if (!tzid) return null;
  const t = tzid.replace(/^\/[^/]*\/[^/]*\//, ''); // "/mozilla.org/20050126_1/Europe/Istanbul" style prefixes
  const key = t.toLowerCase();
  const name = Object.hasOwn(WINDOWS_ZONES, key) ? WINDOWS_ZONES[key] : t;
  try { zoneFormat(name); return name; } catch { return null; }
}

// ---- zones only the feed itself describes ----
const PLACES = ['UTC', 'Europe/Istanbul', 'Europe/London', 'Europe/Berlin', 'Europe/Athens', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Australia/Brisbane', 'Pacific/Auckland', 'America/Sao_Paulo', 'America/Halifax'];
const offsetAt = (ms, tz) => { const p = partsIn(ms, tz); return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - ms) / 60_000); };
const alike = new Map(); // "standard|summer|south" -> zone
/** A place whose clocks stand as a feed says: its hours from UTC in winter and (when it changes them) in summer. */
function placeOf(std, summer, south) {
  const key = `${std}|${summer}|${south}`;
  if (alike.has(key)) return alike.get(key);
  const y = new Date().getUTCFullYear(), jan = Date.UTC(y, 0, 15), jul = Date.UTC(y, 6, 15);
  const [atJan, atJul] = south ? [summer, std] : [std, summer];
  const fits = (tz) => offsetAt(jan, tz) === atJan && offsetAt(jul, tz) === atJul;
  const found = PLACES.find(fits) ?? Intl.supportedValuesOf('timeZone').find(fits) ?? null;
  if (alike.size >= 200) alike.clear();
  alike.set(key, found);
  return found;
}
/** The zones a feed describes (VTIMEZONE), as places with the same hours: name -> zone. */
function describedZones(text) {
  const zones = new Map(), minutes = (v) => { const m = /^([+-])(\d{2})(\d{2})/.exec(v.trim()); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : null; };
  let z = null, part = null;
  for (const { name, value } of lines(text)) {
    const v = value.trim();
    if (name === 'BEGIN' && /^VTIMEZONE$/i.test(v)) z = { id: '', STANDARD: null, DAYLIGHT: null };
    else if (!z) continue;
    else if (name === 'END' && /^VTIMEZONE$/i.test(v)) {
      const std = z.STANDARD ?? z.DAYLIGHT, day = z.DAYLIGHT;
      // a summer time without a rule that goes on is history: the clocks no longer change
      const changes = !!z.STANDARD && !!day?.rule && !/UNTIL=/i.test(day.rule);
      if (z.id && std?.to != null) zones.set(z.id, zone(z.place) ?? placeOf(std.to, changes ? day.to : std.to, changes && ['9', '10', '11', '09'].includes(/BYMONTH=(\d+)/i.exec(day.rule)?.[1])));
      z = null;
      if (zones.size >= 50) break;
    } else if (name === 'BEGIN') part = { from: '', to: null, rule: '' };
    // of several, the one that began last is how the clocks stand now
    else if (name === 'END' && part) { const k = v.toUpperCase(); if (!z[k] || part.from >= z[k].from) z[k] = part; part = null; }
    else if (!part) { if (name === 'TZID') z.id = v; else if (name === 'X-LIC-LOCATION') z.place = v; }
    else if (name === 'DTSTART') part.from = v;
    else if (name === 'TZOFFSETTO') part.to = minutes(v);
    else if (name === 'RRULE') part.rule = v;
  }
  return zones;
}

/** Wall-clock parts of an instant in a zone. */
function partsIn(ms, tz) {
  const p = clockParts(ms, tz);
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
/** The instant of a wall-clock time in a zone. */
function zonedToUtc(w, tz) {
  return wallInstant(wallMs(w), tz, 2);
}

/** A DTSTART/DTEND/EXDATE value (floating times take the viewer's zone later). */
function when(value, params, described) {
  const v = value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const wall = { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  if (!m[4] || params.VALUE === 'DATE') return { wall, allDay: true };
  if (m[7]) return { wall, tz: 'UTC', utc: true, allDay: false };
  const tz = zone(params.TZID) ?? (params.TZID ? described?.(params.TZID) ?? null : null);
  return { wall, tz, unknownZone: !tz && Object.hasOwn(params, 'TZID'), allDay: false };
}

/** The events of a feed: { uid, title, start, end, rrule, rdates, exdates, recurrenceId, cancelled } */
export function parseFeed(text) {
  const events = [];
  let zones = null; // read only when an event names a zone that is not a known one
  const described = (id) => (zones ??= describedZones(text)).get(id.trim());
  let ev = null, inner = 0; // inside an event's alarm, whose words and length are not the event's
  for (const { name, params, value } of lines(text)) {
    if (name === 'BEGIN' && value.toUpperCase() === 'VEVENT') { if (events.length >= MAX_EVENTS) break; ev = { exdates: [] }; inner = 0; continue; }
    if (name === 'END' && value.toUpperCase() === 'VEVENT') { if (ev && (ev.start || (ev.cancelled && ev.recurrenceId))) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    if (name === 'BEGIN') inner++;
    else if (name === 'END') inner = Math.max(0, inner - 1);
    if (inner) continue;
    if (name === 'UID') ev.uid = value.trim();
    else if (name === 'LOCATION') ev.location = unescape(value);
    else if (name === 'DESCRIPTION') ev.description = unescape(value);
    else if (name === 'SUMMARY') ev.title = unescape(value);
    else if (name === 'DTSTART') ev.start = when(value, params, described);
    else if (name === 'DTEND') ev.end = when(value, params, described);
    else if (name === 'DURATION') ev.duration = value.trim();
    else if (name === 'RRULE') ev.rrule = Object.fromEntries(value.split(';').map((kv) => { const [k, v] = kv.split('='); return [k.toUpperCase(), v]; }));
    else if (name === 'RDATE') {
      for (const entry of value.split(',')) {
        const [date, finish] = entry.split('/');
        const start = when(date, params, described);
        if (!start) continue;
        const extra = { start };
        if (finish !== undefined) {
          if (/^P/.test(finish) && parseDuration(finish) > 0) extra.duration = finish;
          else if (finish && when(finish, params, described)) extra.end = when(finish, params, described);
          else continue;
        }
        (ev.rdates ||= []).push(extra);
      }
    }
    else if (name === 'EXDATE') for (const x of value.split(',')) { const w = when(x, params, described); if (w) ev.exdates.push(w); }
    else if (name === 'RECURRENCE-ID') {
      ev.recurrenceId = when(value, params, described);
      if (params.RANGE) ev.recurrenceRange = params.RANGE.trim().toUpperCase();
    }
    else if (name === 'STATUS') ev.cancelled = value.trim().toUpperCase() === 'CANCELLED';
    // who said no: an invitation the person declined is no plan of theirs
    else if (name === 'ATTENDEE') { if (params.PARTSTAT?.toUpperCase() === 'DECLINED') (ev.declined ||= []).push(value.trim().replace(/^mailto:/i, '').toLowerCase()); }
    else if (name === 'TRANSP') ev.free = value.trim().toUpperCase() === 'TRANSPARENT';
  }
  return events;
}

// ---------------- unrolling repeats ----------------
const DAY = 86_400_000;
const MAX_EVENTS = 20_000, BUDGET_MS = 1_000;
const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const wallMs = (w) => Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s || 0); // a wall time read as if it were UTC, for stepping
const fromWallMs = (ms) => { const d = new Date(ms); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; };
const iso = (p) => `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
function parseDuration(s) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(s || '').trim());
  if (!m) return null;
  return ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 86400 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
}

/** The wall-clock starts of an event's occurrences that may touch [fromWall, toWall] (wall ms, in the event's zone). */
function occurrences(ev, fromWall, toWall) {
  const first = wallMs(ev.start.wall);
  if (!ev.rrule) return [first];
  const r = ev.rrule, freq = r.FREQ, interval = Math.max(1, +(r.INTERVAL || 1));
  const count = r.COUNT ? +r.COUNT : Infinity;
  let until = Infinity;
  if (r.UNTIL) { const u = when(r.UNTIL, {}); if (u) until = u.tz === 'UTC' && ev.start.tz && ev.start.tz !== 'UTC' ? wallMs(partsIn(wallMs(u.wall), ev.start.tz)) : wallMs(u.wall) + (u.allDay ? DAY - 1 : 0); }
  const numbers = (v) => (v ? v.split(',').map(Number).filter((n) => Number.isInteger(n) && n !== 0) : null);
  const byDay = r.BYDAY ? r.BYDAY.split(',').map((x) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x.trim()); return m ? { n: m[1] ? +m[1] : 0, dow: DOW.indexOf(m[2]) } : null; }).filter(Boolean) : null;
  const byMonth = numbers(r.BYMONTH), byMonthDay = numbers(r.BYMONTHDAY), byYearDay = numbers(r.BYYEARDAY), bySetPos = numbers(r.BYSETPOS);
  const start = new Date(first), hms = ((first % DAY) + DAY) % DAY, day0 = first - hms;
  const y0 = start.getUTCFullYear(), m0 = start.getUTCMonth(), dow0 = start.getUTCDay();
  const weekFrom = day0 - ((dow0 - Math.max(0, r.WKST ? DOW.indexOf(r.WKST) : 1) + 7) % 7) * DAY;
  // the parts of the rule that only keep days (a day of the month counted from its end when negative)
  const keeps = (t) => {
    const d = new Date(t), date = d.getUTCDate(), dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return (!byMonth || byMonth.includes(d.getUTCMonth() + 1)) && (!byMonthDay || byMonthDay.includes(date) || byMonthDay.includes(date - dim - 1));
  };
  const span = (from, to) => Array.from({ length: Math.round((to - from) / DAY) }, (_, i) => from + i * DAY);
  /** The days of a month or a year on the rule's weekdays: all of them, or the first, the last and so on of each. */
  const weekdaysOf = (days) => days.filter((t, i) => byDay.some((b) => new Date(t).getUTCDay() === b.dow
    && (!b.n || (b.n > 0 ? Math.floor(i / 7) + 1 === b.n : Math.floor((days.length - 1 - i) / 7) + 1 === -b.n))));
  /** Where the `step`th day, week, month or year begins, and the days the rule names in it. */
  const period = (step) => {
    if (freq === 'DAILY') { const t = day0 + step * DAY; return [t, keeps(t) && (!byDay || byDay.some((b) => b.dow === new Date(t).getUTCDay())) ? [t] : []]; }
    if (freq === 'WEEKLY') { const from = weekFrom + step * 7 * DAY; return [from, span(from, from + 7 * DAY).filter((t) => { const w = new Date(t).getUTCDay(); return keeps(t) && (byDay ? byDay.some((b) => b.dow === w) : w === dow0); })]; }
    if (freq === 'MONTHLY') {
      const from = Date.UTC(y0, m0 + step, 1), days = span(from, Date.UTC(y0, m0 + step + 1, 1));
      return [from, byDay ? weekdaysOf(days).filter(keeps) : days.filter((t) => keeps(t) && (byMonthDay || new Date(t).getUTCDate() === start.getUTCDate()))];
    }
    const from = Date.UTC(y0 + step, 0, 1), days = span(from, Date.UTC(y0 + step + 1, 0, 1));
    if (byYearDay) return [from, days.filter((t, i) => byYearDay.includes(i + 1) || byYearDay.includes(i - days.length))];
    if (byDay) return [from, (byMonth ? byMonth.flatMap((m) => weekdaysOf(days.filter((t) => new Date(t).getUTCMonth() === m - 1))) : weekdaysOf(days)).filter(keeps)];
    return [from, days.filter((t) => keeps(t) && (byMonth || byMonthDay || new Date(t).getUTCMonth() === m0) && (byMonthDay || new Date(t).getUTCDate() === start.getUTCDate()))];
  };
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [first];
  const out = [];
  let n = 0;
  // Start near the window unless COUNT requires counting earlier occurrences.
  const unit = { DAILY: DAY, WEEKLY: 7 * DAY, MONTHLY: 31 * DAY, YEARLY: 366 * DAY }[freq];
  let skip = Math.max(0, Math.floor((fromWall - first) / (unit * interval)) - 2) * interval;
  if (r.COUNT && skip) {
    // Without month filters, seven daily steps or one weekly step repeat
    // the same weekdays. Count full cycles, excluding days before DTSTART.
    const cycle = freq === 'DAILY' ? 7 : freq === 'WEEKLY' ? 1 : 0;
    if (!cycle || byMonth || byMonthDay || bySetPos) skip = 0;
    else {
      const cycles = Math.floor(skip / (cycle * interval));
      skip = cycles * cycle * interval;
      if (cycles) {
        for (let i = 0; i < cycle; i++) {
          const days = period(i * interval)[1];
          n += cycles * days.length - days.filter(day => day < day0).length;
        }
        if (n >= count) return [];
      }
    }
  }
  for (let step = skip, guard = 0; guard < 5000; step += interval, guard++) {
    const [from, named] = period(step);
    if (from > toWall || from > until) break;
    let days = named.sort((a, b) => a - b);
    if (bySetPos) days = days.filter((_, i) => bySetPos.includes(i + 1) || bySetPos.includes(i - days.length));
    for (const day of days) {
      const t = day + hms;
      if (t < first) continue;
      if (t > until || n >= count) return out.filter((x) => x >= fromWall - 2 * DAY);
      n++;
      if (t <= toWall) out.push(t);
    }
  }
  return out.filter((t) => t >= fromWall - 2 * DAY);
}

function recurrenceWallMs(rec, masterTz) {
  if (rec.allDay || !masterTz || !rec.tz || rec.tz === masterTz) return wallMs(rec.wall);
  return wallMs(partsIn(zonedToUtc(rec.wall, rec.tz), masterTz));
}

function eventLengthMs(ev, viewerTz) {
  if (!ev.start) return 0;
  if (ev.start.allDay) return ev.end ? Math.max(0, wallMs(ev.end.wall) - wallMs(ev.start.wall)) : parseDuration(ev.duration) ?? DAY;
  const startTz = ev.start.tz || viewerTz;
  if (ev.end) {
    const endTz = ev.end.tz || viewerTz;
    return Math.max(0, zonedToUtc(ev.end.wall, endTz) - zonedToUtc(ev.start.wall, startTz));
  }
  return parseDuration(ev.duration) ?? 0;
}

// Most of a subscription can be years of past appointments. The query already
// allows a day for the viewer's offset. Pad again for the event's own zones
// (the start and end can use different ones) before doing any Intl conversions.
function outsideWindow(ev, fromMs, toMs) {
  const start = wallMs(ev.start.wall);
  if (start > toMs + DAY) return true;
  if (start >= fromMs - DAY) return false;
  const end = ev.end ? wallMs(ev.end.wall) : start + (parseDuration(ev.duration) ?? 0);
  return end < fromMs - DAY;
}

/**
 * The events between two dates (inclusive), in the viewer's zone, split by day:
 * { 'YYYY-MM-DD': [{ title, start, end, allDay }] } with start/end in minutes of that day. What one of `mine` (the
 * person's own addresses) declined is left out.
 */
export function eventsBetween(feed, from, to, viewerTz, onInstance, mine = []) {
  const declined = (ev) => !!ev.declined?.some((who) => mine.includes(who));
  const out = {};
  const put = (date, e) => { (out[date] ||= []).push(e); };
  const fromMs = Date.parse(`${from}T00:00:00Z`) - DAY, toMs = Date.parse(`${to}T23:59:59Z`) + DAY;
  const deadline = Date.now() + BUDGET_MS; // a feed made to be slow to unroll gets what fits in this time
  let incomplete = false;

  const masterUids = new Set();
  for (const ev of feed) if (!ev.recurrenceId && ev.uid && (ev.rrule || ev.rdates)) masterUids.add(ev.uid);

  const singleOverrides = new Map(); // uid -> [ev]
  const futureOverrides = new Map(); // uid -> [ev]
  for (const ev of feed) {
    if (!ev.recurrenceId || !ev.uid) continue;
    if (!ev.recurrenceRange) {
      if (!singleOverrides.has(ev.uid)) singleOverrides.set(ev.uid, []);
      singleOverrides.get(ev.uid).push(ev);
    } else if (ev.recurrenceRange === 'THISANDFUTURE') {
      if (!futureOverrides.has(ev.uid)) futureOverrides.set(ev.uid, []);
      futureOverrides.get(ev.uid).push(ev);
    } else {
      incomplete = true;
    }
  }

  const emitInstance = (ev, startWall, lengthMs, fallbackEv) => {
    const start = ev.start ?? fallbackEv?.start;
    if (!start) return;
    const title = ev.title ?? fallbackEv?.title ?? '';
    const location = ev.location ?? fallbackEv?.location;
    const description = ev.description ?? fallbackEv?.description;
    const uid = ev.uid ?? fallbackEv?.uid;
    if (start.allDay) {
      onInstance?.(startWall, start);
      // only the days that can be asked for: an event "lasting" thousands of years must not be walked day by day
      const first = startWall < fromMs ? startWall + Math.floor((fromMs - startWall) / DAY) * DAY : startWall;
      for (let d = first; d < Math.min(startWall + Math.max(DAY, lengthMs), toMs + DAY); d += DAY) {
        const date = new Date(d).toISOString().slice(0, 10);
        if (date >= from && date <= to) put(date, { uid, location, description, title, start: 0, end: 1440, allDay: true });
      }
      return;
    }
    const tz = start.tz || viewerTz;
    // timed: the instant, then the viewer's wall clock, cut at real local midnights
    const s = zonedToUtc(fromWallMs(startWall), tz), e = s + lengthMs;
    onInstance?.(s, start, tz);
    for (let cur = Math.max(s, fromMs); cur < Math.max(e, s + 1) && cur <= toMs;) {
      const p = partsIn(cur, viewerTz), date = iso(p);
      const startMin = p.h * 60 + p.mi;
      const nextDate = fromWallMs(Date.UTC(p.y, p.mo - 1, p.d + 1));
      let dayEnd = zonedToUtc({ y: nextDate.y, mo: nextDate.mo, d: nextDate.d, h: 0, mi: 0, s: 0 }, viewerTz);
      if (dayEnd <= cur) dayEnd = cur + 60_000;
      const endMs = Math.min(e, dayEnd);
      let endMin;
      if (endMs >= dayEnd) {
        endMin = 1440;
      } else {
        const pe = partsIn(endMs, viewerTz);
        endMin = pe.h * 60 + pe.mi + Math.round(pe.s / 60);
      }
      if (date >= from && date <= to) put(date, { uid, location, description, title, start: startMin, end: Math.max(endMin, startMin), allDay: false });
      if (e <= dayEnd) break;
      cur = dayEnd;
    }
  };

  for (const ev of feed) {
    if (Date.now() > deadline) { incomplete = true; break; }
    if (ev.recurrenceRange && ev.recurrenceRange !== 'THISANDFUTURE') continue;
    // THISANDFUTURE overrides are applied via their master series (unless orphaned)
    if (ev.recurrenceRange === 'THISANDFUTURE' && ev.uid && masterUids.has(ev.uid)) continue;
    if (ev.cancelled || ev.free || !ev.start || (ev.recurrenceId && declined(ev))) continue;

    // The preview callback observes starts outside the window too. Series and
    // shifted occurrences need the full expansion below.
    if (!onInstance && !ev.start.allDay && !ev.rrule && !ev.rdates && !futureOverrides.has(ev.uid)
        && outsideWindow(ev, fromMs, toMs)) continue;

    const masterTz = ev.start.allDay ? null : ev.start.tz || viewerTz;
    const baseLengthMs = eventLengthMs(ev, viewerTz);
    const skip = new Set(ev.exdates.map((x) => recurrenceWallMs(x, masterTz)));
    const moved = !ev.recurrenceId && ev.uid && singleOverrides.has(ev.uid)
      ? new Set(singleOverrides.get(ev.uid).map((o) => recurrenceWallMs(o.recurrenceId, masterTz)))
      : null;
    const futures = !ev.recurrenceId && ev.uid && futureOverrides.has(ev.uid)
      ? futureOverrides.get(ev.uid)
        .map((o) => {
          const recWall = recurrenceWallMs(o.recurrenceId, masterTz);
          const deltaWall = o.start ? wallMs(o.start.wall) - recWall : 0;
          const len = o.end || o.duration ? eventLengthMs(o, viewerTz) : baseLengthMs;
          return { ev: o, recWall, deltaWall, lengthMs: len };
        })
        .sort((a, b) => a.recWall - b.recWall)
      : null;

    // Search for the original starts, including events already in progress
    // and starts moved into view from either side of the requested window.
    let earliest = fromMs - baseLengthMs, latest = toMs;
    for (const f of futures ?? []) {
      earliest = Math.min(earliest, fromMs - f.deltaWall - f.lengthMs);
      latest = Math.max(latest, toMs - f.deltaWall);
    }
    // Explicit dates add to the rule after COUNT. A PERIOD can replace the
    // length at an existing start without adding a second copy of the event.
    const starts = new Set(occurrences(ev, earliest, latest));
    const lengths = new Map();
    for (const extra of ev.rdates ?? []) {
      if (Date.now() > deadline) { incomplete = true; break; }
      if (extra.start.allDay !== ev.start.allDay) continue;
      const t = recurrenceWallMs(extra.start, masterTz);
      starts.add(t);
      if (extra.end || extra.duration) lengths.set(t, eventLengthMs(extra, viewerTz));
    }
    for (const t of starts) {
      if (Date.now() > deadline) { incomplete = true; break; }
      if (skip.has(t) || (moved && moved.has(t))) continue;
      let activeFuture = null;
      if (futures) {
        for (const f of futures) if (f.recWall <= t) activeFuture = f;
      }
      if (activeFuture) {
        if (activeFuture.ev.cancelled || activeFuture.ev.free || declined(activeFuture.ev)) continue;
        emitInstance(activeFuture.ev, t + activeFuture.deltaWall, activeFuture.lengthMs, ev);
      } else if (!declined(ev)) {
        emitInstance(ev, t, lengths.get(t) ?? baseLengthMs, null);
      }
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.start - b.start || b.end - a.end);
  if (incomplete) Object.defineProperty(out, 'incomplete', { value: true, enumerable: false });
  return out;
}

/** Check a feed without populating or invalidating the linked-calendar cache. */
export async function checkFeed(url, viewerTz, now = Date.now()) {
  const feed = parseFeed(await fetchFeed(url));
  const from = iso(partsIn(now, viewerTz));
  const to = new Date(Date.parse(`${from}T00:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
  const todayWall = Date.parse(`${from}T00:00:00Z`);
  const sample = [];
  const days = eventsBetween(feed, from, to, viewerTz, (ms, start, tz) => {
    if (ms < (start.allDay ? todayWall : now)) return;
    const p = start.allDay ? fromWallMs(ms) : partsIn(ms, viewerTz);
    const date = iso(p);
    if (date > to) return;
    const minute = start.allDay ? null : p.h * 60 + p.mi;
    const order = wallMs(p);
    if (sample.length === 5 && order >= sample.at(-1).order) return;
    const treatment = start.allDay ? 'all-day' : start.utc ? 'utc' : start.tz ? 'named' : start.unknownZone ? 'unknown' : 'floating';
    // Only interpretation data crosses this boundary. Feed text can contain private addresses or tokens.
    sample.push({ order, event: { date, minute, treatment, ...(treatment === 'named' || treatment === 'unknown' ? { zone: tz } : {}) } });
    sample.sort((a, b) => a.order - b.order);
    if (sample.length > 5) sample.pop();
  });
  const upcoming = Object.values(days).reduce((n, list) => n + list.length, 0);
  return { ok: true, upcoming, preview: sample.map(({ event }) => event) };
}

// ---------------- the feeds of an account, cached ----------------
const cache = new Map(); // url -> { at, feed?, error? }
const fetched = new Map(); // url -> when it last loaded successfully

export async function loadFeed(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) { if (hit.error) throw Object.assign(new Error(hit.error), { code: hit.error }); return hit.feed; }
  try {
    const feed = parseFeed(await fetchFeed(url));
    cache.set(url, { at: Date.now(), feed });
    fetched.set(url, Date.now());
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    if (fetched.size > 200) fetched.delete(fetched.keys().next().value);
    return feed;
  } catch (e) {
    const code = e.code || 'unreachable';
    cache.set(url, { at: Date.now() - CACHE_MS + 60_000, error: code }); // try a failing feed again after a minute
    throw Object.assign(new Error(code), { code });
  }
}
export const forgetFeed = (url) => cache.delete(url);
export const RANGE_DAYS = MAX_DAYS;

export { zonedToUtc, partsIn as zoneParts };
/** When a timed event starts and ends (ms), or null for one that lasts whole days. */
export function eventSpan(ev, viewerTz) {
  if (!ev.start || ev.start.allDay) return null;
  const start = zonedToUtc(ev.start.wall, ev.start.tz || viewerTz);
  return { start, end: start + eventLengthMs(ev, viewerTz) };
}

/** When a feed last loaded, and why it fails now (if it does); nothing is fetched. */
export const feedState = (url) => ({ fetchedAt: fetched.get(url) ?? null, error: cache.get(url)?.error ?? null });

export const feedStatus = () => ({ checked: cache.size, errors: [...cache.values()].filter(x => x.error).length });
