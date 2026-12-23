import { T } from './i18n';

const formats = new Map<string, Intl.NumberFormat>();
/** An amount as the language writes it (1.5 / 1,5; 1,200 / 1.200), with its unit when it has one. For reading only: inputs keep plain numbers. */
export function amount(value: number, unit = '') {
  const { locale } = T();
  let f = formats.get(locale);
  if (!f) formats.set(locale, f = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
  return `${f.format(value)} ${unit}`.trim();
}
