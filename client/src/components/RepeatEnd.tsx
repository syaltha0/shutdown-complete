import { useEffect, useRef, useState } from 'react';
import { shortDate } from '../lib/dates';
import { useT } from '../lib/i18n';
import { IconX } from './Icons';

/** The optional last day of a weekly repeat. A half-typed or too early date stays here and is never handed up. */
export function RepeatEnd({ value, min, onChange }: { value?: string; min: string; onChange: (until?: string) => void }) {
  const T = useT();
  const [text, setText] = useState<string | null>(value ?? null);
  const input = useRef<HTMLInputElement>(null), opener = useRef<HTMLButtonElement>(null);
  const focus = useRef<'input' | 'opener' | null>(null);
  useEffect(() => setText(value ?? null), [value]);
  useEffect(() => {
    if (focus.current) (focus.current === 'input' ? input : opener).current?.focus();
    focus.current = null;
  }, [text]);
  if (text === null) {
    return <div className="repeat-end">
      <button type="button" className="btn ghost" ref={opener} onClick={() => { focus.current = 'input'; setText(''); }}>{T.repeatEndAdd}</button>
    </div>;
  }
  const early = text !== '' && text < min;
  return (
    <div className="repeat-end">
      <label><span className="muted">{T.repeatEnd}</span>
        <input ref={input} type="date" className="input num" required min={min} value={text} aria-invalid={early || undefined}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            if (next >= min) onChange(next);
          }} />
      </label>
      <button type="button" className="btn ghost icon" aria-label={T.repeatEndClear} title={T.repeatEndClear}
        onClick={() => { focus.current = 'opener'; setText(null); if (value) onChange(undefined); }}><IconX /></button>
      {early && <span className="kind-hint" role="status">{T.repeatEndEarly(shortDate(min))}</span>}
    </div>
  );
}
