/** Quiet hours use wall-clock minutes in the notification device's timezone. */
export function inQuietHours(settings, at = Date.now(), timezone = 'UTC') {
  const q = settings?.quietHours;
  if (!q?.enabled || !/^\d{2}:\d{2}$/.test(q.from) || !/^\d{2}:\d{2}$/.test(q.to)) return false;
  const minutes = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const from = minutes(q.from), to = minutes(q.to);
  if (from >= 1440 || to >= 1440 || from === to) return false;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
    const now = Number(parts.find(p => p.type === 'hour').value) * 60 + Number(parts.find(p => p.type === 'minute').value);
    return from < to ? now >= from && now < to : now >= from || now < to;
  } catch { return false; }
}
