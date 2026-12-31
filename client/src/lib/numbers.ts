import { T } from './i18n';

const formats = new Map<string, Intl.NumberFormat>();
/** An amount as the language writes it (1.5 / 1,5; 1,200 / 1.200), with its unit when it has one. For reading only: inputs keep plain numbers. */
export function amount(value: number, unit = '') {
  const { locale } = T();
  let f = formats.get(locale);
  if (!f) formats.set(locale, f = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
  return `${f.format(value)} ${unit}`.trim();
}

/** A number for a box it is edited in: whole, with the language's decimal mark, its thousands together. */
export const forInput = (value: number, locale: string) => new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 12 }).format(value);

/** A number as it is typed, "7,5" or "7.5"; with its thousands apart as the language sets them ("10.000" steps in
 *  Turkish and "10,000" in English are ten thousand). Undefined when it is none. */
export function typedNumber(text: string, locale: string): number | undefined {
  const value = text.trim().replace(/(?<=\d)[ \u00a0\u202f](?=\d{3})/g, '');
  const mark = new Intl.NumberFormat(locale).formatToParts(1e6).find((p) => p.type === 'group')?.value;
  const apart = mark === '.' ? /^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/ : /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;
  const plain = (apart.test(value) ? value.replaceAll(mark === '.' ? '.' : ',', '') : value).replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : undefined;
}
