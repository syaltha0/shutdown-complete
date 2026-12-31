// The names of weekdays and months in Turkish and English, as foldSearch leaves them (lower case, no marks), for the
// lines people type: the command palette (paletteParse.ts) and quick add (taskQuickAdd.ts).

const WEEKDAYS = [
  ['pazartesi', 'monday'], ['sali', 'tuesday'], ['carsamba', 'wednesday'],
  ['persembe', 'thursday'], ['cuma', 'friday'], ['cumartesi', 'saturday'], ['pazar', 'sunday'],
];
/** Monday = 0; -1 for any other word. */
export const weekdayNamed = (w: string) => WEEKDAYS.findIndex((names) => names.includes(w));

const MONTHS = [
  ['ocak', 'oca', 'january', 'jan'], ['subat', 'sub', 'february', 'feb'], ['mart', 'mar', 'march'], ['nisan', 'nis', 'april', 'apr'],
  ['mayis', 'may'], ['haziran', 'haz', 'june', 'jun'], ['temmuz', 'tem', 'july', 'jul'], ['agustos', 'agu', 'august', 'aug'],
  ['eylul', 'eyl', 'september', 'sept', 'sep'], ['ekim', 'eki', 'october', 'oct'], ['kasim', 'kas', 'november', 'nov'], ['aralik', 'ara', 'december', 'dec'],
];
/** January = 0; -1 for any other word. */
export const monthNamed = (w: string) => MONTHS.findIndex((names) => names.includes(w.replace(/\.$/, '')));
