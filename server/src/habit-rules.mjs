/** Pure habit eligibility shared by the browser and reminder service. */
export const isHabit = h => h.kind === 'check' || h.trackAsHabit === true;
export function ruleAt(h, date) {
  if (!h.ruleHistory?.length) return h; // asked for every habit on every day of a year
  // Each change records the rule it replaced. Imported changes may be out of order.
  let next;
  for (const rule of h.ruleHistory) {
    if (date < rule.from && (!next || rule.from < next.from)) next = rule;
  }
  return next ?? h;
}
export function planned(h, date) {
  const rule = ruleAt(h,date), f = rule.frequency;
  if (h.since && date < h.since || h.pauseRanges?.some(r => date >= r.from && (!r.to || date <= r.to))) return false;
  if (f?.mode === 'days') return (f.days ?? []).includes((new Date(date+'T12:00:00Z').getUTCDay()+6)%7);
  if (f?.mode === 'interval') return Math.round((Date.parse(date+'T12:00:00Z')-Date.parse((f.anchor ?? h.since ?? date)+'T12:00:00Z'))/86400000) % Math.max(1,f.count ?? 1) === 0;
  return true;
}
/** A habit to stay away from: "at most N" for an amount, an explicit "stayed within the limit" tick for a check. */
export const isAvoid = h => h.direction === 'avoid';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Every valid reminder time of a habit, "HH:MM", ascending and without repeats: the original single time plus the extra list. */
export function reminderTimes(h) {
  return [...new Set([h?.remindAt, ...(Array.isArray(h?.reminders) ? h.reminders : [])].filter(x => typeof x === 'string' && TIME.test(x)))].sort();
}
/** Done means a deliberate record: an amount habit to avoid needs a logged number (0 counts) within its limit; an empty day is never a success. */
export function habitState(h, doc, date = '9999-12-31') {
  const value = doc?.metrics?.[h.id], rule = ruleAt(h,date);
  return (h.kind === 'number' ? typeof value === 'number' && (isAvoid(h) ? value <= (rule.target ?? 0) : value >= (rule.target ?? 1)) : value === true) ? 'done' : doc?.skippedHabits?.includes(h.id) ? 'skipped' : 'empty';
}
export function habitDue(h,date,get) {
  if (!isHabit(h) || h.archived || !planned(h,date) || habitState(h,get(date),date) !== 'empty') return false;
  const f = ruleAt(h,date).frequency;
  if (f?.mode !== 'weekly' && f?.mode !== 'monthly') return true;
  const start = f.mode === 'monthly' ? date.slice(0,7)+'-01' : new Date(Date.parse(date+'T12:00:00Z')-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
  // Today is already known to be empty. Stop reading past days as soon as the quota is met.
  const target = Math.max(1, f.count ?? 1);
  let done = 0;
  for (let d = start; d < date && done < target; d = new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10)) {
    if (planned(h, d) && habitState(h, get(d), d) === 'done') done++;
  }
  return done < target;
}
