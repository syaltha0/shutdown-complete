/** A 24-hour time picker as a select (every 15 minutes), so times read the same on every device and locale. */
const STEPS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

export function TimeSelect({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const options = STEPS.includes(value) ? STEPS : [...STEPS, value].sort();
  return (
    <select {...rest} className={'input num time' + (rest.className ? ' ' + rest.className : '')} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}
