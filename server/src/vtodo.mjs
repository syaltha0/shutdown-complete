// Tasks as iCalendar VTODOs (RFC 5545), for the CalDAV server (caldav.mjs) and the Nextcloud link (davsync.mjs).
// A task of the planner is one VTODO; each of its subtasks is a VTODO of its own pointing at it with RELATED-TO, as
// the calendar servers' task apps keep them. What iCalendar has no word for (an estimate, "count from the day it is
// done") rides along in X- properties.
import { createHash } from 'node:crypto';
import { rollOn } from './recur.mjs';

export const DEFAULT_LIST = 'inbox';
export const listOf = (t) => t.list ?? DEFAULT_LIST;
const hash = (s) => createHash('sha256').update(s).digest('base64url').slice(0, 22);

// ---------- reading ----------
const unescape = (v) => v.replace(/\\(.)/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
/** The lines of a calendar object, unfolded, as {name, params, value}. */
function lines(ics) {
  return String(ics).replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(Boolean).map((l) => {
    // the name and its parameters end at the first colon outside quotes
    let i = 0, q = false;
    for (; i < l.length; i++) { if (l[i] === '"') q = !q; else if (l[i] === ':' && !q) break; }
    const [name, ...ps] = l.slice(0, i).split(';');
    const params = Object.fromEntries(ps.map((p) => { const [k, ...v] = p.split('='); return [k.toUpperCase(), v.join('=').replace(/^"|"$/g, '')]; }));
    return { name: name.toUpperCase(), params, value: l.slice(i + 1), raw: l };
  });
}
/** Validate an IANA time zone name. Omitted, it is the server's zone (the TZ setting, as the planner's day uses);
 *  unknown, UTC. Callers that do not pass one (CalDAV, sync) used to get UTC, writing a 20:30 task as 20:30Z. */
const serverTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
function accountTz(tz) {
  if (!tz) return serverTz();
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}
/** Wall-clock parts of an instant in a specific IANA zone (never the process timezone). */
function partsInTz(ms, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}
/** Convert a wall-clock YYYY-MM-DD + HH:MM in an IANA zone to a UTC instant (ms). */
function wallToUtc(dateStr, timeStr, tz) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [h, mi] = timeStr.split(':').map(Number);
  const target = Date.UTC(y, mo - 1, d, h, mi, 0);
  const zone = accountTz(tz);
  if (zone === 'UTC') return target;
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const p = partsInTz(instant, zone);
    instant += target - Date.UTC(+p.y, +p.mo - 1, +p.d, +p.h, +p.mi, +p.s);
  }
  return instant;
}
/** Parse a UTC DATE-TIME (YYYYMMDDTHHMMSSZ) as epoch ms, or null for floating/DATE values. */
const utcMs = (v) => (/^\d{8}T\d{6}Z$/.test(v) ? Date.UTC(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8), +v.slice(9, 11), +v.slice(11, 13), +v.slice(13, 15)) : null);
/** A DATE or DATE-TIME as the planner's day in the account's time zone. */
const day = (v, tz = 'UTC') => {
  const ms = utcMs(v);
  if (ms != null) { const p = partsInTz(ms, tz); return `${p.y}-${p.mo}-${p.d}`; }
  return /^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : undefined;
};
/** The hour of a DATE-TIME (none for a DATE) in the account's time zone. */
const time = (v, params, tz = 'UTC') => {
  if (params.VALUE === 'DATE' || !/^\d{8}T\d{4}/.test(v)) return undefined;
  const ms = utcMs(v);
  if (ms != null) { const p = partsInTz(ms, tz); return `${p.h}:${p.mi}`; }
  return `${v.slice(9, 11)}:${v.slice(11, 13)}`;
};
// Resolve an IANA TZID without depending on the process's local timezone.
function zonedValue(v, params) {
  if (!params.TZID || !/^\d{8}T\d{6}$/.test(v)) return v;
  const target = Date.UTC(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8), +v.slice(9, 11), +v.slice(11, 13), +v.slice(13, 15));
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: params.TZID, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    let instant = target;
    for (let i = 0; i < 3; i++) {
      const p = Object.fromEntries(fmt.formatToParts(instant).map(x => [x.type, x.value]));
      instant += target - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    }
    return new Date(instant).toISOString().replace(/[-:]/g, '').replace('.000', '');
  } catch { return v; } // Preserve unknown/custom zones verbatim on export.
}
/** An alarm's trigger as minutes before (-PT15M -> 15, -P1D -> 1440, PT0S -> 0); null when it is not before. */
function beforeMinutes(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const mins = (+(m[2] || 0)) * 10080 + (+(m[3] || 0)) * 1440 + (+(m[4] || 0)) * 60 + (+(m[5] || 0)) + Math.round((+(m[6] || 0)) / 60);
  return m[1] === '-' || mins === 0 ? mins : null;
}
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const UNITS = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
function safeUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : undefined;
  } catch {
    return undefined;
  }
}

/** The properties of the VTODO itself: not those of its alarms, nor of the time zone beside it, which has rules of its own. */
function ownLines(all) {
  const own = [], open = [];
  for (const l of all) {
    if (l.name === 'BEGIN') open.push(l.value.toUpperCase());
    else if (l.name === 'END') { if (open.pop() === 'VTODO') break; }
    else if (open.at(-1) === 'VTODO') own.push(l);
  }
  return own;
}
/** Whether a task comes back in a way the planner cannot work out. */
const beyondUs = (ics, unit) => ownLines(lines(ics)).some(({ name, value }) => ['EXDATE', 'EXRULE', 'RDATE', 'RECURRENCE-ID'].includes(name)
  || (name === 'RRULE' && (/(?:BYSETPOS|BYMONTH|BYYEARDAY|BYWEEKNO|BYHOUR|BYMINUTE|BYSECOND)=/i.test(value)
    // the day a week begins on counts only when weeks are skipped
    || (/WKST=(?!MO)/i.test(value) && /INTERVAL=(?!1(?:;|$))/i.test(value)) || /BYDAY=[^;]*\d/i.test(value) || (unit !== 'week' && /BYDAY=/i.test(value)))));

/** The first VTODO of a calendar object, read into the planner's terms (null when there is none). */
export function parseTodo(ics, tz) {
  const zone = accountTz(tz);
  const ls = lines(ics);
  const from = ls.findIndex((l) => l.name === 'BEGIN' && l.value.toUpperCase() === 'VTODO');
  if (from < 0) return null;
  const t = { categories: [] };
  let depth = 0;
  for (const l of ls.slice(from + 1)) {
    if (l.name === 'BEGIN') { depth++; continue; }
    if (l.name === 'END') { if (depth-- === 0) break; continue; }
    // of an alarm inside, only when it rings (the first one, before the due time)
    if (depth === 1 && l.name === 'TRIGGER' && t.remind == null) { const m = beforeMinutes(l.value); if (m != null) t.remind = m; continue; }
    if (depth > 0) continue;
    const v = ['DUE', 'DTSTART'].includes(l.name) ? zonedValue(l.value, l.params) : l.value;
    switch (l.name) {
      case 'UID': t.uid = v; break;
      case 'SUMMARY': t.text = unescape(v); break;
      case 'DESCRIPTION': t.notes = unescape(v); break;
      case 'LOCATION': { const loc = unescape(v); if (loc) t.location = loc; break; }
      case 'URL': { const u = safeUrl(v); if (u) t.url = u; break; }
      case 'CLASS': { const c = v.trim().toUpperCase(); if (c === 'PRIVATE' || c === 'CONFIDENTIAL') t.privacy = c; break; }
      case 'DUE': t.due = day(v, zone); t.dueTime = time(v, l.params, zone); break;
      case 'DTSTART': t.start = day(v, zone); t.startTime = time(v, l.params, zone); break;
      case 'PRIORITY': { const p = Number(v); t.priority = p >= 1 && p <= 4 ? 1 : p === 5 ? 5 : p >= 6 && p <= 9 ? 9 : undefined; break; }
      case 'PERCENT-COMPLETE': t.percent = Math.max(0, Math.min(100, Number(v) || 0)) || undefined; break;
      case 'STATUS': t.status = v.toUpperCase(); break;
      case 'COMPLETED': t.completed = day(v, zone); break;
      case 'CATEGORIES': t.categories.push(...(v.match(/(?:\\.|[^,\\])+/g) ?? []).map((x) => unescape(x).trim()).filter(Boolean)); break;
      case 'CREATED': t.created = /^\d{8}T\d{6}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(9, 11)}:${v.slice(11, 13)}:${v.slice(13, 15)}Z` : undefined; break;
      case 'RELATED-TO': {
        const rel = l.params.RELTYPE?.toUpperCase();
        if (!rel || rel === 'PARENT') t.parent = v;
        else if (rel === 'DEPENDS-ON') {
          if (!t.after) t.after = [];
          if (v && !t.after.includes(v)) t.after.push(v);
        }
        break;
      }
      case 'RRULE': {
        const r = Object.fromEntries(v.split(';').map((p) => p.split('=')).map(([k, x]) => [k.toUpperCase(), x]));
        const unit = UNITS[r.FREQ?.toUpperCase()];
        if (!unit) break;
        t.repeat = { every: Math.max(1, Number(r.INTERVAL) || 1), unit };
        if (unit === 'week' && r.BYDAY) {
          const days = r.BYDAY.split(',').map((d) => BYDAY.indexOf(d.replace(/^[+-]?\d+/, '').toUpperCase())).filter((d) => d >= 0);
          if (days.length) t.repeat.days = [...new Set(days)].sort();
        }
        if ((unit === 'month' || unit === 'year') && /^\d+$/.test(r.BYMONTHDAY || '')) t.repeat.monthDay = Number(r.BYMONTHDAY);
        if (Number(r.COUNT) > 0) t.repeat.count = Number(r.COUNT);
        if (/^\d{8}/.test(r.UNTIL || '')) t.repeat.until = day(r.UNTIL, zone);
        break;
      }
      case 'X-SC-DEFER-COUNT': t.deferCount = Math.max(0, Number(v) || 0); break;
      case 'X-SC-WAITING': t.waiting = v === '1'; break;
      // Nextcloud Tasks pins a task to the top of its list with X-PINNED:TRUE
      case 'X-PINNED': t.pinned = v.toUpperCase() === 'TRUE'; break;
      // Nextcloud Tasks and Apple Reminders store manual list order as an integer in X-APPLE-SORT-ORDER
      case 'X-APPLE-SORT-ORDER': {
        const s = v.trim();
        if (s === '') t.sortOrder = null;
        else { const n = Number(s); if (Number.isInteger(n)) t.sortOrder = n; }
        break;
      }
      case 'X-SC-SOMEDAY': t.someday = v.toUpperCase() === 'TRUE'; break;
      case 'X-SC-WAITING-NOTE': t.waitingNote = unescape(v); break;
      case 'X-SC-REVIEW': t.review = day(v); break;
      case 'X-SC-ESTIMATE': t.estimate = Number(v) || undefined; break;
      case 'X-SC-SPENT': t.spent = Number(v) || undefined; break;
      case 'X-SC-AFTER': t.repeatAfter = v === '1'; break;
      case 'X-SC-DONE-COUNT': t.doneCount = Number(v) || undefined; break;
      case 'X-SC-LAST-DONE': t.lastDone = day(v); break;
    }
  }
  if (t.repeat && t.repeatAfter) t.repeat.after = true;
  if (t.status === 'CANCELLED') t.cancelled = true;
  t.done = t.status === 'COMPLETED' || (!t.cancelled && !!t.completed && t.status !== 'NEEDS-ACTION' && t.status !== 'IN-PROCESS');
  return t.uid ? t : null;
}

// ---------- writing ----------
const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
const dateVal = (d) => d.replace(/-/g, '');
const stamp = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');
/** Lines longer than 75 octets folded, as RFC 5545 asks. */
function fold(line) {
  const b = Buffer.from(line, 'utf8');
  if (b.length <= 75) return line;
  const parts = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; }
    cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}
function rrule(r) {
  const parts = [`FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[r.unit]}`];
  if (r.every > 1) parts.push(`INTERVAL=${r.every}`);
  if (r.unit === 'week' && r.days?.length) parts.push(`BYDAY=${r.days.map((d) => BYDAY[d]).join(',')}`);
  if ((r.unit === 'month' || r.unit === 'year') && r.monthDay) parts.push(`BYMONTHDAY=${r.monthDay}`);
  if (r.count) parts.push(`COUNT=${r.count}`);
  else if (r.until) parts.push(`UNTIL=${dateVal(r.until)}`);
  return parts.join(';');
}
const wrap = (body) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shutdown Complete//Tasks//EN', ...body, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';

// Omission preserves these fields on update. A supplied value replaces the field,
// including the explicit empty, false or zero forms below.
const plannerClears = {
  after: 'RELATED-TO;RELTYPE=DEPENDS-ON:', deferCount: 'X-SC-DEFER-COUNT:0',
  waiting: 'X-SC-WAITING:0', pinned: 'X-PINNED:FALSE', sortOrder: 'X-APPLE-SORT-ORDER:',
  someday: 'X-SC-SOMEDAY:FALSE', waitingNote: 'X-SC-WAITING-NOTE:', review: 'X-SC-REVIEW:',
  estimate: 'X-SC-ESTIMATE:0', spent: 'X-SC-SPENT:0', doneCount: 'X-SC-DONE-COUNT:0',
  lastDone: 'X-SC-LAST-DONE:',
};
function plannerValue(key, value) {
  if (key === 'sortOrder') return value ?? undefined;
  if (key === 'after') return value?.length ? value : undefined;
  return value || undefined;
}

/** A task as a calendar object. */
export function taskIcs(t, tz) {
  const zone = accountTz(tz);
  const L = ['BEGIN:VTODO', `UID:${t.id}`, `DTSTAMP:${stamp(t.created ?? '2026-01-01T00:00:00Z')}`];
  if (t.created) L.push(`CREATED:${stamp(t.created)}`);
  L.push(`SUMMARY:${esc(t.text)}`);
  if (t.notes) L.push(`DESCRIPTION:${esc(t.notes)}`);
  if (t.location) L.push(`LOCATION:${esc(t.location)}`);
  const url = safeUrl(t.url);
  if (url) L.push(`URL:${url}`);
  if (t.privacy === 'PRIVATE' || t.privacy === 'CONFIDENTIAL') L.push(`CLASS:${t.privacy}`);
  if (t.start) L.push(t.startTime ? `DTSTART:${stamp(new Date(wallToUtc(t.start, t.startTime, zone)).toISOString())}` : `DTSTART;VALUE=DATE:${dateVal(t.start)}`);
  if (t.due) L.push(t.dueTime ? `DUE:${stamp(new Date(wallToUtc(t.due, t.dueTime, zone)).toISOString())}` : `DUE;VALUE=DATE:${dateVal(t.due)}`);
  if (t.priority) L.push(`PRIORITY:${t.priority}`);
  if (t.percent && !t.done) L.push(`PERCENT-COMPLETE:${t.percent}`);
  if (t.done) L.push('STATUS:COMPLETED', 'PERCENT-COMPLETE:100', `COMPLETED:${dateVal(t.doneAt ?? '2026-01-01')}T120000Z`);
  else if (t.cancelled) L.push('STATUS:CANCELLED');
  else L.push(`STATUS:${t.percent ? 'IN-PROCESS' : 'NEEDS-ACTION'}`);
  if (t.tags?.length) L.push(`CATEGORIES:${t.tags.map(esc).join(',')}`);
  for (const dep of t.after ?? []) if (dep) L.push(`RELATED-TO;RELTYPE=DEPENDS-ON:${dep}`);
  if (t.repeat) L.push(`RRULE:${rrule(t.repeat)}`);
  if (t.deferCount) L.push(`X-SC-DEFER-COUNT:${t.deferCount}`);
  if (t.waiting) L.push('X-SC-WAITING:1');
  if (t.pinned) L.push('X-PINNED:TRUE');
  if (Number.isInteger(t.sortOrder)) L.push(`X-APPLE-SORT-ORDER:${t.sortOrder}`);
  if (t.someday) L.push('X-SC-SOMEDAY:TRUE');
  if (t.waitingNote) L.push(`X-SC-WAITING-NOTE:${esc(t.waitingNote)}`);
  if (t.review) L.push(`X-SC-REVIEW;VALUE=DATE:${dateVal(t.review)}`);
  if (t.estimate) L.push(`X-SC-ESTIMATE:${t.estimate}`);
  if (t.spent) L.push(`X-SC-SPENT:${t.spent}`);
  if (t.repeat?.after) L.push('X-SC-AFTER:1');
  else if (t.repeat && t.davBase?.repeat?.after) L.push('X-SC-AFTER:0');
  if (t.doneCount) L.push(`X-SC-DONE-COUNT:${t.doneCount}`);
  if (t.lastDone) L.push(`X-SC-LAST-DONE;VALUE=DATE:${dateVal(t.lastDone)}`);
  for (const [key, clear] of Object.entries(plannerClears)) {
    if (plannerValue(key, t[key]) === undefined && plannerValue(key, t.davBase?.[key]) !== undefined) L.push(clear);
  }
  if (t.remind != null && t.dueTime && !t.done) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.text)}`, `TRIGGER;RELATED=END:${t.remind ? `-PT${t.remind}M` : 'PT0S'}`, 'END:VALARM');
  L.push('END:VTODO');
  return preserved(t, L, zone);
}
/** A subtask as a calendar object of its own, pointing at its task. */
export function stepIcs(step, parent) {
  return preserved(step, ['BEGIN:VTODO', `UID:${step.id}`, `DTSTAMP:${stamp(parent.created ?? '2026-01-01T00:00:00Z')}`, `SUMMARY:${esc(step.text)}`,
    `STATUS:${step.done ? 'COMPLETED' : 'NEEDS-ACTION'}`, ...(step.done ? ['PERCENT-COMPLETE:100'] : []), `RELATED-TO;RELTYPE=PARENT:${parent.id}`, 'END:VTODO']);
}

// Keep opaque properties, parameters and nested components. Only fields actually changed by
// the planner replace their original lines; a title edit must not rewrite recurrence or alarms.
function preserved(t, generated, tz) {
  if (!t.davRaw) return wrap(generated);
  let original = lines(t.davRaw);
  const parsed = parseTodo(t.davRaw, tz);
  if (!parsed) return wrap(generated);
  if (t.remind !== t.davBase?.remind) {
    let replaced = false;
    for (let i = 0; i < original.length; i++) {
      if (original[i].name !== 'BEGIN' || original[i].value !== 'VALARM') continue;
      const end = original.findIndex((l, j) => j > i && l.name === 'END' && l.value === 'VALARM');
      if (end < 0) break;
      const alarm = original.slice(i, end + 1);
      const trigger = alarm.find(l => l.name === 'TRIGGER');
      if (replaced || !alarm.some(l => l.name === 'ACTION' && l.value === 'DISPLAY') || !trigger || beforeMinutes(trigger.value) == null || (trigger.params.RELATED && trigger.params.RELATED !== 'END') || trigger.params.VALUE === 'DATE-TIME') { i = end; continue; }
      if (t.remind == null) original.splice(i, end - i + 1);
      else trigger.raw = `TRIGGER;RELATED=END:${t.remind ? `-PT${t.remind}M` : 'PT0S'}`;
      replaced = true;
      break;
    }
    if (!replaced && t.remind != null) {
      const begin = generated.indexOf('BEGIN:VALARM');
      if (begin >= 0) original.splice(original.findIndex(l => l.name === 'END' && l.value === 'VTODO'), 0, ...lines(generated.slice(begin, generated.indexOf('END:VALARM') + 1).join('\n')));
    }
  }
  const fields = { 'X-SC-DEFER-COUNT': ['deferCount'], 'X-SC-WAITING': ['waiting'], 'X-PINNED': ['pinned'], 'X-APPLE-SORT-ORDER': ['sortOrder'], 'X-SC-SOMEDAY': ['someday'], 'X-SC-WAITING-NOTE': ['waitingNote'], 'X-SC-REVIEW': ['review'], UID: ['id'], SUMMARY: ['text'], DESCRIPTION: ['notes'], LOCATION: ['location'], URL: ['url'], CLASS: ['privacy'], DUE: ['due', 'dueTime'], DTSTART: ['start', 'startTime'], PRIORITY: ['priority'], 'PERCENT-COMPLETE': ['percent', 'done'], STATUS: ['done', 'cancelled', 'percent'], COMPLETED: ['done', 'doneAt', 'cancelled'], CATEGORIES: ['tags'], RRULE: ['repeat'], 'RELATED-TO': ['parent', 'after'], 'X-SC-ESTIMATE': ['estimate'], 'X-SC-SPENT': ['spent'], 'X-SC-AFTER': ['repeat'], 'X-SC-DONE-COUNT': ['doneCount'], 'X-SC-LAST-DONE': ['lastDone'] };
  const changed = new Set(Object.entries(fields).filter(([, keys]) => keys.some(k => JSON.stringify(t[k]) !== JSON.stringify(t.davBase?.[k]))).map(([k]) => k));
  const parentChanged = JSON.stringify(t.parent) !== JSON.stringify(t.davBase?.parent);
  const afterChanged = JSON.stringify(t.after) !== JSON.stringify(t.davBase?.after);
  const relDropped = (l) => {
    const rel = l.params.RELTYPE?.toUpperCase();
    if (rel === 'DEPENDS-ON') return afterChanged;
    if (!rel || rel === 'PARENT') return parentChanged;
    return false;
  };
  const out = []; let todo = false, depth = 0;
  for (const l of original) {
    if (l.name === 'BEGIN' && l.value === 'VTODO') { todo = true; out.push(l.raw); continue; }
    if (todo && l.name === 'END' && l.value === 'VTODO' && depth === 0) {
      let nested = 0;
      for (const g of generated.slice(1, -1)) {
        const n = g.split(/[;:]/)[0];
        if (n === 'BEGIN') nested++;
        if (!nested && changed.has(n)) {
          if (n === 'RELATED-TO') {
            if (g.startsWith('RELATED-TO;RELTYPE=DEPENDS-ON:') ? afterChanged : parentChanged) out.push(g);
          } else if (n === 'RRULE') {
            const oldParts = ownLines(original).find(l => l.name === 'RRULE')?.value.split(';') ?? [];
            const keys = { FREQ: 'unit', INTERVAL: 'every', BYDAY: 'days', BYMONTHDAY: 'monthDay', COUNT: 'count', UNTIL: 'until' };
            const keep = oldParts.filter(p => {
              const field = keys[p.split('=')[0].toUpperCase()];
              return !field || JSON.stringify(t.repeat?.[field]) === JSON.stringify((t.davBase?.repeat ?? parsed.repeat)?.[field]);
            });
            const keptKeys = new Set(keep.map(p => p.split('=')[0].toUpperCase()));
            out.push([...g.slice(6).split(';').filter(p => !keptKeys.has(p.split('=')[0])), ...keep].join(';').replace(/^/, 'RRULE:'));
          } else out.push(g);
        }
        if (n === 'END') nested--;
      }
      todo = false;
    }
    if (todo && l.name === 'BEGIN') depth++;
    if (!todo || depth || !changed.has(l.name) || (l.name === 'RELATED-TO' && !relDropped(l))) out.push(l.raw);
    if (todo && l.name === 'END') depth--;
  }
  return out.map(fold).join('\r\n') + '\r\n';
}

// ---------- a list as resources ----------
/** A list's tasks and subtasks as calendar objects: name (the last part of its address) -> {uid, ics, etag}. */
export function resources(doc, list, tz, names) {
  const out = new Map();
  for (const t of doc?.items ?? []) {
    if (listOf(t) !== list) continue;
    // A single GET or multiget need not serialize and hash every object in the calendar.
    const name = t.href ?? `${t.id}.ics`;
    if (!names || names.has(name)) {
      const ics = taskIcs(t, tz);
      out.set(name, { uid: t.id, ics, etag: `"${hash(ics)}"` });
    }
    for (const s of t.steps ?? []) {
      const stepName = s.href ?? `${s.id}.ics`;
      if (names && !names.has(stepName)) continue;
      const sics = stepIcs(s, t);
      out.set(stepName, { uid: s.id, ics: sics, etag: `"${hash(sics)}"`, parent: t.id });
    }
  }
  return out;
}
/** Where a uid lives in the document: a task, or a subtask of one. */
export function findUid(doc, uid) {
  for (const t of doc?.items ?? []) {
    if (t.id === uid) return { task: t };
    const s = t.steps?.find((x) => x.id === uid);
    if (s) return { task: t, step: s };
  }
  return null;
}

/** What a task can hold and a step cannot. */
const BEYOND_STEP = ['due', 'start', 'notes', 'steps', 'priority', 'tags', 'repeat', 'estimate', 'spent', 'location', 'url', 'waiting', 'someday', 'review', 'pinned', 'after', 'cancelled'];

/**
 * A calendar object written into a list: a new task or subtask, or a change to one. A repeating task sent back as
 * completed by an app that does not roll it on itself comes back on its next date instead. Returns the new document
 * (unchanged when the object holds no task).
 */
export function upsert(doc, list, name, ics, today, tz) {
  const v = parseTodo(ics, tz);
  if (!v) return { doc, error: 'no-vtodo' };
  let items = [...(doc.items ?? [])];
  const at = findUid(doc, v.uid);
  const href = name === `${v.uid}.ics` ? undefined : name;
  // a subtask: its own object, pointing at a task of this list
  const parent = v.parent && v.parent !== v.uid && items.find((x) => x.id === v.parent && listOf(x) === list);
  // A task put under another one becomes its step, unless it holds what a step has no place for: then it goes on as a
  // task here, still pointing at the other in its object.
  const owner = at?.task && !at.step && BEYOND_STEP.some((k) => (Array.isArray(at.task[k]) ? at.task[k].length : at.task[k])) ? null
    // one whose task is not (or not yet) in this list stays where it is
    : parent || (at?.step && v.parent ? at.task : null);
  // it leaves where it was: another task, or the top of the list
  if (at && (at.step ? owner?.id !== at.task.id : owner)) {
    items = at.step ? items.map((x) => (x.id === at.task.id ? { ...x, steps: x.steps.filter((s) => s.id !== v.uid) } : x)) : items.filter((x) => x.id !== v.uid);
  }
  if (owner) {
    const done = v.status || v.completed ? v.done : at?.step?.done ?? v.done;
    const step = { id: v.uid, text: v.text ?? '', done, ...(href ? { href } : {}) };
    step.davRaw = ics;
    step.davBase = { ...step, done: v.done, parent: v.parent };
    delete step.davBase.davRaw;
    const steps = owner.steps?.some((s) => s.id === v.uid) ? owner.steps.map((s) => (s.id === v.uid ? step : s)) : [...(owner.steps ?? []), step];
    return { doc: { ...doc, items: items.map((x) => (x.id === owner.id ? { ...x, steps } : x)) } };
  }
  const old = at?.step ? null : at?.task;
  // A client may retry the same completed PUT after losing the response.
  // Keep the next occurrence (including any progress since then) untouched.
  const alreadyDone = v.done && old?.repeat && old.done && old.due === v.due && old.start === v.start;
  if (v.done && old?.repeat && old.lastDone && old.davRaw === ics && listOf(old) === list &&
      (old.href ?? `${old.id}.ics`) === name && (old.done || old.due !== v.due || old.start !== v.start)) return { doc };
  const hasStatus = v.status || v.completed;
  const done = hasStatus ? v.done : (at?.step ?? old)?.done ?? v.done;
  const repeat = v.repeat && v.repeatAfter === undefined && old?.repeat?.after ? { ...v.repeat, after: true } : v.repeat;
  let t = {
    ...(old ?? {}),
    id: v.uid, text: v.text ?? '', done, cancelled: hasStatus ? v.cancelled : old?.cancelled, list: list === DEFAULT_LIST ? undefined : list,
    due: v.due, dueTime: v.due ? v.dueTime : undefined, remind: v.due && v.dueTime ? v.remind : undefined, start: v.start, startTime: v.startTime, priority: v.priority,
    percent: done ? undefined : !hasStatus && !Object.hasOwn(v, 'percent') ? old?.percent : v.percent,
    tags: v.categories.length ? v.categories : undefined, notes: v.notes || undefined, location: v.location || undefined, url: v.url || undefined, privacy: v.privacy, repeat,
    created: old?.created ?? v.created ?? new Date().toISOString(), doneAt: done ? (old?.doneAt ?? v.completed ?? today) : undefined,
    ...(href ? { href } : {}),
  };
  const incomingPlannerFields = {};
  for (const key of Object.keys(plannerClears)) {
    incomingPlannerFields[key] = plannerValue(key, v[key]);
    if (Object.hasOwn(v, key)) t[key] = incomingPlannerFields[key];
  }
  // The planner cannot calculate arbitrary RFC recurrence sets. Keep their completion and
  // full recurrence untouched rather than moving them to an incorrect date.
  const complex = beyondUs(ics, t.repeat?.unit);
  // Do not expose a lossy approximation to the UI's recurrence calculator either.
  if (complex) t.repeat = undefined;
  if (v.done && !alreadyDone && t.repeat && !complex) { const p = rollOn(t, today); t = { ...t, ...p, done: !!p.done, doneAt: p.done ? today : undefined }; }
  t.davRaw = ics;
  t.davBase = { ...t, ...incomingPlannerFields, due: v.due, dueTime: v.dueTime, start: v.start, done: v.done, cancelled: v.cancelled, percent: v.done ? undefined : v.percent, doneAt: v.done ? v.completed ?? today : undefined, repeat: complex ? undefined : v.repeat };
  delete t.davBase.davRaw;
  delete t.davBase.davBase;
  for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];
  return { doc: { ...doc, items: old ? items.map((x) => (x.id === old.id ? t : x)) : [...items, t] } };
}

/**
 * Tasks taken in while the rules of the time zone beside them were read as their own had lost their repeat: they get it
 * back from the object as it came. As it stands there too, nothing is sent for it.
 */
export function regainRepeats(doc, tz) {
  let any = false;
  const items = (doc?.items ?? []).map((t) => {
    if (!t.davRaw || t.done || t.repeat || !t.davBase || t.davBase.repeat || !/^RRULE[;:]/m.test(t.davRaw)) return t;
    const v = parseTodo(t.davRaw, tz);
    if (!v?.repeat || beyondUs(t.davRaw, v.repeat.unit)) return t;
    any = true;
    return { ...t, repeat: v.repeat, davBase: { ...t.davBase, repeat: v.repeat } };
  });
  return any ? { ...doc, items } : doc;
}

// Beside a task that came from another app stands the object as it came (davRaw) and what was read from it (davBase), so
// that nothing the planner has no word for is lost. They are more than half of a list and only this server reads them:
// the planner's pages and apps are sent the tasks without, and what they save gets them back by the task's id.
const each = (doc, change) => {
  const task = ({ steps, ...t }) => ({ ...change(t), ...(steps ? { steps: steps.map((s) => (s && typeof s === 'object' ? task(s) : s)) } : {}) });
  const known = (x) => x && typeof x === 'object' && !Array.isArray(x);
  return { ...doc, ...(Array.isArray(doc.items) ? { items: doc.items.map((t) => (known(t) ? task(t) : t)) } : {}),
    ...(Array.isArray(doc.trash) ? { trash: doc.trash.map((x) => (known(x?.item) ? { ...x, item: task(x.item) } : x)) } : {}) };
};
/** The task lists as they are sent out. */
export const withoutOrigin = (doc) => (doc && typeof doc === 'object' ? each(doc, ({ davRaw, davBase, ...t }) => t) : doc);
/** Where the tasks of the lists came from, by their ids. */
export function origins(doc) {
  const from = new Map();
  if (doc) each(doc, (t) => { if (t.davRaw && !from.has(t.id)) from.set(t.id, { davRaw: t.davRaw, davBase: t.davBase }); return t; });
  return from;
}
/** Remembers for an hour the origins of tasks that left the lists (put on a day, say), for when that is taken back. */
export function leftOrigins(now = Date.now, HOUR = 3_600_000, MOST = 300) {
  const accounts = new Map(); // account -> task id -> { at, origin }
  const fresh = (id) => { const l = accounts.get(id); if (!l) return new Map(); for (const [k, x] of l) if (now() - x.at > HOUR) l.delete(k); if (!l.size) accounts.delete(id); return l; };
  return {
    of: (id) => new Map([...fresh(id)].map(([k, x]) => [k, x.origin])),
    note(id, before, after) {
      for (const k of accounts.keys()) fresh(k);
      const l = fresh(id), there = origins(after);
      for (const k of there.keys()) l.delete(k);
      for (const [k, origin] of origins(before)) if (!there.has(k)) l.set(k, { at: now(), origin });
      while (l.size > MOST) l.delete(l.keys().next().value);
      if (l.size) accounts.set(id, l); else accounts.delete(id);
    },
  };
}
/** The task lists as they are kept: what `stored` (or `left`, what lately went) holds of each task's origin put back. */
export function withOrigin(doc, stored, left = new Map()) {
  if (!doc || typeof doc !== 'object') return doc;
  const from = new Map([...left, ...origins(stored)]);
  // an app from before still sends them along: what is kept here counts
  return each(doc, ({ davRaw, davBase, ...t }) => ({ ...t, ...(from.get(t.id) ?? (davRaw ? { davRaw, davBase } : {})) }));
}

/** A calendar object taken out of a list (a subtask from its task). */
export function removeUid(doc, uid) {
  const at = findUid(doc, uid);
  if (!at) return doc;
  if (at.step) return { ...doc, items: doc.items.map((x) => (x.id === at.task.id ? { ...x, steps: x.steps.filter((s) => s.id !== uid) } : x)) };
  return { ...doc, items: doc.items.filter((x) => x.id !== uid) };
}

/** A tag of the list's whole state, for clients that ask whether anything changed. */
export const ctagOf = (res) => `"${hash([...res.values()].map((r) => r.etag).sort().join(','))}"`;

export { esc as icsEscape, fold as icsFold };
