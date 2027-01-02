import { useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { IconCaret, IconOk } from '../components/Icons';
import { OverlayDialog } from '../components/OverlayDialog';
import { Segmented } from '../components/Segmented';
import {
  addBillDays, monthlyEquivalent, occurrences, parseBillAmount, paymentCutoff, paymentPreview, type Bill,
} from '../lib/bills';
import { fmtDay } from '../lib/dates';
import { useT } from '../lib/i18n';
import '../styles/bills.css';
import '../styles/bill-editor.css';

const cycles = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
const kinds = ['bill', 'subscription'] as const;
export type BillFields = Omit<Bill, 'id' | 'paid' | 'archived'>;
type Problem = 'name' | 'amount' | 'date' | 'end';

function DateBox({ id, value, min, label, empty, error, onChange }: {
  id: string; value: string; min?: string; label: string; empty?: string; error?: string; onChange: (value: string) => void;
}) {
  return <span className="bill-date">
    <input className="input" type="date" id={id} min={min ?? '0001-01-01'} max="9999-12-31" aria-label={label} value={value}
      aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={e => onChange(e.target.value)} />
    {(value || empty) && <span aria-hidden="true">{value ? fmtDay(value, { day: 'numeric', month: 'long', year: 'numeric' }) : empty}</span>}
  </span>;
}

function Field({ id, label, error, children }: { id: string; label: ReactNode; error?: string; children: ReactNode }) {
  return <div className="bill-field">
    <label htmlFor={id}>{label}</label>
    {children}
    {error && <p className="bills-error" id={`${id}-error`} role="alert">{error}</p>}
  </div>;
}

/** Adds or edits a bill. What is wrong is said beside its field, and what the bill comes to shows while it is typed. */
export function BillEditor({ bill, start, taken, today, currency, onSave, onClose }: {
  bill: Bill | null;
  /** a new bill begun from a suggestion */
  start?: Pick<Bill, 'name' | 'kind'>;
  /** names already in the list: not suggested again */
  taken: string[];
  today: string;
  currency: string;
  /** `another`: the form stays open for the next one */
  onSave: (fields: BillFields, another: boolean) => void;
  onClose: () => void;
}) {
  const t = useT(), w = t.bills;
  const [initialDate] = useState(() => bill
    ? occurrences({ ...bill, archived: false }, today, addBillDays(today, 366))[0] ?? bill.anchor
    : today);
  const [kind, setKind] = useState(bill?.kind ?? start?.kind ?? 'bill');
  const [name, setName] = useState(bill?.name ?? start?.name ?? '');
  const [amount, setAmount] = useState(bill ? String(Number(bill.amount.toFixed(2))) : '');
  const [cycle, setCycle] = useState(bill?.cycle ?? 'monthly');
  const [nextDue, setNextDue] = useState(initialDate);
  const [autopay, setAutopay] = useState(!!bill?.autopay);
  const [endsOn, setEndsOn] = useState(bill?.endsOn ?? '');
  const [note, setNote] = useState(bill?.note ?? '');
  const [extras, setExtras] = useState(!!(bill?.endsOn || bill?.note));
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState('');
  const nameBox = useRef<HTMLInputElement>(null), amountBox = useRef<HTMLInputElement>(null), another = useRef(false);

  // Editing an amount or note must not turn a short month's due date into the recurring anchor.
  const anchor = bill && cycle === bill.cycle && nextDue === initialDate ? bill.anchor : nextDue;
  const dated = nextDue.length === 10, value = parseBillAmount(amount);
  const problems: Partial<Record<Problem, string>> = {
    ...(!name.trim() ? { name: w.nameRequired } : {}),
    ...(value == null ? { amount: amount.trim() ? w.invalidAmount : w.amountRequired } : {}),
    ...(!dated ? { date: w.dateRequired } : {}),
    ...(endsOn && dated && endsOn < anchor ? { end: w.endsBefore } : {}),
  };
  const shown = tried ? problems : { end: problems.end };

  const preview = dated && !problems.end ? paymentPreview({ anchor, cycle, endsOn }, today) : [];
  const begins = paymentCutoff(today);
  const late = dated && !problems.end && !autopay && anchor !== bill?.anchor
    ? occurrences({ anchor, cycle, endsOn }, begins, addBillDays(today, -1)).filter(date => !bill?.paid.includes(date)).length : 0;
  const shortMonths = dated && cycle !== 'weekly' && Number(anchor.slice(8)) > 28;
  const money = new Intl.NumberFormat(t.locale, { style: 'currency', currency });
  const parts = money.formatToParts(0), symbol = parts.find(part => part.type === 'currency')?.value ?? currency;
  const monthly = value ? monthlyEquivalent({ amount: value, cycle } as Bill) : 0;
  const comesTo = value ? [
    ...(cycle !== 'monthly' ? [w.perMonth(money.format(monthly))] : []),
    ...(cycle !== 'yearly' ? [w.perYear(money.format(monthly * 12))] : []),
  ].join(' · ') : '';
  const names = bill ? [] : w.suggestions[kind].filter(x => x === name || !taken.includes(x));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const more = another.current;
    another.current = false;
    const first = (['name', 'amount', 'date', 'end'] as const).find(key => problems[key]);
    if (first) {
      setTried(true); setSaved('');
      if (first === 'end') setExtras(true);
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>(`#bill-${first}`)?.focus());
      return;
    }
    onSave({ name: name.trim(), amount: value!, cycle, anchor, kind, autopay, note: note.trim() || undefined, endsOn: endsOn || undefined }, more);
    if (!more) return;
    setSaved(w.addedOne(name.trim()));
    setName(''); setAmount(''); setNote(''); setEndsOn(''); setAutopay(false); setExtras(false); setTried(false);
    nameBox.current?.focus();
  }

  return <OverlayDialog title={bill ? w.editKind[kind] : w.addKind[kind]} onClose={onClose} className="bills-dialog"
    form={{ onSubmit: submit, noValidate: true }} footer={<>
      {/* not a submit button: Enter goes to the form's first one, and it should save and close */}
      {!bill && <button className="btn ghost bill-another" type="button" onClick={e => { another.current = true; e.currentTarget.form?.requestSubmit(); }}>{w.saveAnother}</button>}
      <button className="btn" type="button" onClick={onClose}>{t.cancel}</button>
      <button className="btn primary" type="submit">{w.save}</button>
    </>}>
    <div className="bills-fields">
      <p className="bills-wide bill-saved" role="status">{saved && <><IconOk />{saved}</>}</p>
      <Segmented className="bills-wide" role="group" aria-label={w.kind}>
        {kinds.map(k => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{w.kinds[k]}</button>)}
      </Segmented>

      <Field id="bill-name" label={w.name} error={shown.name}>
        <input className="input" id="bill-name" name="name" ref={nameBox} value={name} maxLength={120} autoComplete="off" required aria-invalid={!!shown.name || undefined}
          aria-describedby={shown.name ? 'bill-name-error' : undefined} placeholder={w.nameHint[kind]} data-overlay-focus={start ? undefined : true}
          onChange={e => setName(e.target.value)} />
      </Field>
      <Field id="bill-amount" label={w.amountShort} error={shown.amount}>
        <span className={`bill-money${parts[0].type === 'currency' ? '' : ' after'}`} style={{ '--symbol': `${Math.max(1, symbol.length)}ch` } as CSSProperties}>
          <span aria-hidden="true">{symbol}</span>
          <input className="input num" id="bill-amount" name="amount" ref={amountBox} inputMode="decimal" autoComplete="off" required aria-label={w.amount(currency)} value={amount}
            aria-invalid={!!shown.amount || undefined} aria-describedby={shown.amount ? 'bill-amount-error' : undefined} data-overlay-focus={start ? true : undefined}
            placeholder={new Intl.NumberFormat(t.locale, { minimumFractionDigits: 2 }).format(0)} onChange={e => setAmount(e.target.value)} />
        </span>
      </Field>
      {names.length > 0 && <div className="bills-wide bill-names" role="group" aria-label={w.suggested}>
        {names.map(x => <button type="button" key={x} aria-pressed={name === x} onClick={() => { setName(x); amountBox.current?.focus(); }}>{x}</button>)}
      </div>}

      <div className="bill-field bills-wide">
        <span>{w.cycle}</span>
        <Segmented role="group" aria-label={w.cycle}>
          {cycles.map(c => <button type="button" key={c} aria-pressed={cycle === c} onClick={() => setCycle(c)}>{w.cycles[c]}</button>)}
        </Segmented>
      </div>

      <Field id="bill-date" label={w.nextDue} error={shown.date}>
        <DateBox id="bill-date" label={w.nextDue} value={nextDue} error={shown.date} onChange={setNextDue} />
      </Field>
      <label className="bills-autopay">
        <span>{w.autopay}<small className="bills-muted">{w.autopayHint}</small></span>
        <input className="switch" type="checkbox" aria-label={w.autopay} checked={autopay} onChange={e => setAutopay(e.target.checked)} />
      </label>

      <div className="bills-wide bill-preview" aria-live="polite">
        <div className="bill-preview-head"><span className="bills-muted">{w.preview}</span>{comesTo && <b className="num">{comesTo}</b>}</div>
        {preview.length ? <ol>{preview.map(date => <li key={date}>
          <time dateTime={date}>{fmtDay(date, { day: 'numeric', month: 'short', year: 'numeric' })}</time>
          <small className="bills-muted">{w.dueInDays((Date.parse(date) - Date.parse(today)) / 86400000)}</small>
        </li>)}</ol> : <span>{w.noDates}</span>}
        {late > 0 && <p className="bill-late">{w.lateHint(late)}</p>}
        {shortMonths && <p className="bills-muted">{w.shortMonths}</p>}
      </div>

      <details className="bills-wide bill-extras" open={extras} onToggle={e => setExtras(e.currentTarget.open)}>
        <summary>{w.extraFields}<IconCaret /></summary>
        <Field id="bill-end" label={w.endsOn} error={shown.end}>
          <DateBox id="bill-end" label={w.endsOn} value={endsOn} min={anchor || undefined} empty={w.noEnd} error={shown.end} onChange={setEndsOn} />
        </Field>
        <Field id="bill-note" label={w.note}>
          <textarea className="input" id="bill-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
        </Field>
      </details>
    </div>
  </OverlayDialog>;
}
