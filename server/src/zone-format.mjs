// Calendars and tasks use the same wall clock. Cache only formatters, never
// offsets (which change with DST) or event data. Feeds supply arbitrary TZIDs.
const formats = new Map();
export function zoneFormat(timeZone) {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    if (formats.size >= 64) formats.clear();
    formats.set(timeZone, format);
  }
  return format;
}

export function clockParts(ms, tz) {
  return Object.fromEntries(zoneFormat(tz).formatToParts(ms).map(x => [x.type, x.value]));
}

// A wall time encoded with Date.UTC, converted to an instant in the named zone.
// Keep each caller's iteration limit: a time inside a DST gap can oscillate.
export function wallInstant(target, tz, attempts) {
  if (tz === 'UTC') return target;
  let instant = target;
  for (let i = 0; i < attempts; i++) {
    const p = clockParts(instant, tz);
    const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - instant;
    if (instant === target - offset) break;
    instant = target - offset;
  }
  return instant;
}
