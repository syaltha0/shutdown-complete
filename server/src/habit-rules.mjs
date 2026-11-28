/** Pure habit eligibility shared by the browser and reminder service. */
export const isHabit = h => h.kind === 'check' || h.trackAsHabit === true;
export function ruleAt(h, date) {
  return [...(h.ruleHistory ?? [])].sort((a,b) => a.from.localeCompare(b.from)).find(r => date < r.from) ?? h;
}
export function planned(h, date) {
  const rule = ruleAt(h,date), f = rule.frequency;
  if (h.since && date < h.since || h.pauseRanges?.some(r => date >= r.from && (!r.to || date <= r.to))) return false;
  if (f?.mode === 'days') return (f.days ?? []).includes((new Date(date+'T12:00:00Z').getUTCDay()+6)%7);
  if (f?.mode === 'interval') return Math.round((Date.parse(date+'T12:00:00Z')-Date.parse((f.anchor ?? h.since ?? date)+'T12:00:00Z'))/86400000) % Math.max(1,f.count ?? 1) === 0;
  return true;
}
export function habitState(h, doc, date = '9999-12-31') {
  const value = doc?.metrics?.[h.id], rule = ruleAt(h,date);
  return (h.kind === 'number' ? typeof value === 'number' && value >= (rule.target ?? 1) : value === true) ? 'done' : doc?.skippedHabits?.includes(h.id) ? 'skipped' : 'empty';
}
export function habitDue(h,date,get) {
  if (!isHabit(h) || h.archived || !planned(h,date) || habitState(h,get(date),date) !== 'empty') return false;
  const f = ruleAt(h,date).frequency;
  if (f?.mode !== 'weekly' && f?.mode !== 'monthly') return true;
  const start = f.mode === 'monthly' ? date.slice(0,7)+'-01' : new Date(Date.parse(date+'T12:00:00Z')-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
  let done = 0;
  for (let d = start; d <= date; d = new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10)) if (planned(h,d) && habitState(h,get(d),d) === 'done') done++;
  return done < Math.max(1,f.count ?? 1);
}
