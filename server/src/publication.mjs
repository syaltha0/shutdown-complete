import { createHmac } from 'node:crypto';
import { zonedToUtc } from './calendar.mjs';
import { icsEscape as esc, icsFold as fold } from './vtodo.mjs';
import { occurrences } from './bill-recur.mjs';
import { stoodBlocks, withPlannedDays } from './repeat.mjs';
const date = (d) => d.replaceAll('-', '');
const shift = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const clock = (d, min, zone) => {
  const day = shift(d, Math.floor(min / 1440));
  return new Date(zonedToUtc({ y: +day.slice(0, 4), mo: +day.slice(5, 7), d: +day.slice(8), h: Math.floor(min % 1440 / 60), mi: min % 60 }, zone)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};
const busyTitle = (lang) => (lang === 'tr' ? 'Meşgul' : 'Busy');
export const isPrivateTask = (task) => task.privacy === 'PRIVATE' || task.privacy === 'CONFIDENTIAL';

/** The tasks kept out of sight elsewhere: the private ones, their steps, and the copies a private repeating task left on days. */
export function privateTaskIds(docs) {
  const ids = new Set(), copies = [];
  const collect = (items, inherited = false) => {
    for (const task of items) {
      const hidden = inherited || isPrivateTask(task);
      if (hidden) ids.add(task.id);
      if (!hidden && task.plannedRepeat?.id) copies.push(task);
      collect(task.steps ?? [], hidden);
    }
  };
  for (const { key, value } of docs) {
    if (key === 'inbox') collect(value?.items ?? []);
    else if (key.startsWith('day:')) collect(value?.tasks ?? []);
  }
  for (const copy of copies) if (ids.has(copy.plannedRepeat.id)) collect([copy], true);
  return ids;
}

/** Active plans in the account's zone. Busy-only UIDs are scoped to the feed token. */
export function plannerIcs(docs, zone, tasks = false, now = new Date(), { busy = false, bills = false, assessments = false, lang = 'en', uidSecret } = {}) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (k) => parts.find((p) => p.type === k).value;
  const today = `${part('year')}-${part('month')}-${part('day')}`, from = shift(today, -7), to = shift(today, 30);
  docs = withPlannedDays(docs, docs.find((x) => x.key === 'settings')?.value, today, to);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shutdown Complete//Planner//EN', 'CALSCALE:GREGORIAN', `X-WR-TIMEZONE:${zone}`];
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const event = (uid, title, fields) => lines.push('BEGIN:VEVENT', `UID:${esc(uid)}`, `DTSTAMP:${stamp}`, `SUMMARY:${esc(title)}`, ...fields, 'END:VEVENT');
  const privateIds = busy ? new Set() : privateTaskIds(docs);
  const seen = new Set();
  // the lists' own of a repeating task that is on a day stands there already
  const onDays = new Set(docs.flatMap(({ key, value }) => (key.startsWith('day:') ? (value?.tasks ?? []).filter((t) => t.plannedRepeat).map((t) => `${t.plannedRepeat.id} ${t.plannedRepeat.due}`) : [])));
  for (const { key, value: v } of docs) {
    if (!v) continue;
    const d = key.slice(4);
    if (key.startsWith('day:') && d >= from && d <= to) {
      for (const b of stoodBlocks(v)) {
        const internalUid = `${key}-${b.id}@shutdown-complete`;
        const uid = busy ? `${createHmac('sha256', uidSecret).update(internalUid).digest('base64url')}@shutdown-complete` : internalUid;
        const hidden = busy || privateIds.has(b.task?.id);
        event(uid, hidden ? busyTitle(lang) : b.label, [
          `DTSTART:${clock(d, b.start, zone)}`, `DTEND:${clock(d, b.end, zone)}`,
          ...(hidden ? ['CLASS:PRIVATE', 'TRANSP:OPAQUE'] : [`CATEGORIES:${esc(b.kind)}`, ...(b.note ? [`DESCRIPTION:${esc(b.note)}`] : [])]),
        ]);
      }
    }
    if (!busy && tasks && (key === 'inbox' || key.startsWith('day:'))) for (const t of v.tasks ?? v.items ?? []) {
      if (t.done || t.cancelled || t.someday || (key === 'inbox' && t.repeat && onDays.has(`${t.id} ${t.due}`))) continue;
      if (privateIds.has(t.id) || !t.due || t.due < from || t.due > to || seen.has(t.id)) continue;
      seen.add(t.id);
      event(`task-${t.id}@shutdown-complete`, t.text, [`DTSTART;VALUE=DATE:${date(t.due)}`, `DTEND;VALUE=DATE:${date(shift(t.due, 1))}`]);
    }
  }
  if (!busy && (bills || assessments)) {
    const doc = (k) => docs.find((x) => x.key === k)?.value;
    const features = doc('settings')?.features ?? {};
    const allDay = (uid, title, d, description) => event(uid, title, [`DTSTART;VALUE=DATE:${date(d)}`, `DTEND;VALUE=DATE:${date(shift(d, 1))}`,
      'TRANSP:TRANSPARENT', ...(description ? [`DESCRIPTION:${esc(description)}`] : [])]);
    const billsDoc = bills && features.bills === true ? doc('bills') : null;
    for (const bill of Array.isArray(billsDoc?.items) ? billsDoc.items : []) {
      if (!bill || typeof bill.anchor !== 'string' || typeof bill.name !== 'string') continue;
      for (const d of occurrences(bill, today, to)) {
        if ((bill.paid ?? []).includes(d)) continue;
        const amount = Number.isFinite(bill.amount) && billsDoc.currency ? new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { style: 'currency', currency: billsDoc.currency }).format(bill.amount) : '';
        allDay(`bill-${bill.id}-${d}@shutdown-complete`, bill.name, d, amount);
      }
    }
    const courses = assessments && features.grades === true ? doc('courses')?.courses : null;
    for (const course of Array.isArray(courses) ? courses : []) {
      if (!course || course.archived) continue;
      for (const part of Array.isArray(course.parts) ? course.parts : []) {
        if (!part?.date || part.score != null || part.date < today || part.date > to) continue;
        allDay(`grade-${course.id}-${part.id}@shutdown-complete`, `${course.name || ''} · ${part.name || ''}`.trim(), part.date);
      }
    }
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
