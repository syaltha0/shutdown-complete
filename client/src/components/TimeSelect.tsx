import { clockText, timeValue } from '../lib/dates';

/** A time picker as a select (every 15 minutes). Values are always "HH:MM"; the labels follow Settings → Time format. */
const MINUTES = Array.from({ length: 1440 }, (_, minute) => timeValue(minute));
const QUARTERS = MINUTES.filter((_, minute) => minute % 15 === 0);

export function TimeSelect({ value, onChange, minuteStep = 15, allowEmpty = false, empty = '', ...rest }: {
  value: string;
  onChange: (v: string) => void;
  minuteStep?: 1 | 15;
  allowEmpty?: boolean;
  /** the words of the empty choice */
  empty?: string;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const steps = minuteStep === 1 ? MINUTES : QUARTERS;
  const options = value && !steps.includes(value) ? [...steps, value].sort() : steps;
  return (
    <select {...rest} className={'input num time' + (rest.className ? ' ' + rest.className : '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {(allowEmpty || !value) && <option value="">{empty}</option>}
      {options.map((t) => <option key={t} value={t}>{clockText(t)}</option>)}
    </select>
  );
}
