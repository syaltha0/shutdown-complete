import { useRef, useState, type FormEvent } from 'react';
import { confirmAction } from '../components/ConfirmDialog';
import { IconArchive, IconLeft, IconPencil, IconPlus, IconRight, IconTrash, IconUnarchive } from '../components/Icons';
import { Segmented } from '../components/Segmented';
import { OverlayDialog } from '../components/OverlayDialog';
import {
  addBillDays, defaultBillCurrency, dueIn, dueTotals, isAutopaid, isOverdue, isPaid, occurrences,
  parseBillAmount, paymentCutoff, recurringTotals, trimPayments,
  type Bill, type BillDue, type BillsDoc,
} from '../lib/bills';
import { addMonths, fmtDay, monthOf, monthRange, shortDate, toISODate } from '../lib/dates';
import { T, useT } from '../lib/i18n';
import { uid } from '../lib/model';
import { useDoc } from '../lib/useDoc';
import { useListMotion } from '../lib/motion';

const emptyBills = (): BillsDoc => ({ currency: defaultBillCurrency(T().locale), items: [] });
const currencies = Intl.supportedValuesOf('currency');
const cycles = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
const kinds = ['bill', 'subscription'] as const;
type BillFields = Omit<Bill, 'id' | 'paid' | 'archived'>;

function BillEditor({ bill, today, currency, onSave, onClose }: {
  bill: Bill | null;
  today: string;
  currency: string;
  onSave: (fields: BillFields) => void;
  onClose: () => void;
}) {
  const t = useT();
  const w = t.bills;
  const [initialDate] = useState(() => bill
    ? occurrences({ ...bill, archived: false }, today, addBillDays(today, 366))[0] ?? bill.anchor
    : today);
  const [nextDue, setNextDue] = useState(initialDate);
  const [cycle, setCycle] = useState(bill?.cycle ?? 'monthly');
  const [error, setError] = useState('');
  // Editing an amount or note must not turn a short month's due date into the recurring anchor.
  const anchor = bill && cycle === bill.cycle && nextDue === initialDate ? bill.anchor : nextDue;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name')).trim();
    const amount = parseBillAmount(String(form.get('amount')));
    if (!name || amount == null) {
      setError(!name ? w.nameRequired : w.invalidAmount);
      return;
    }
    onSave({
      name, amount, cycle, anchor,
      kind: form.get('kind') as Bill['kind'],
      autopay: form.has('autopay'),
      note: String(form.get('note')).trim() || undefined,
      endsOn: String(form.get('endsOn')) || undefined,
    });
  }

  return <OverlayDialog title={bill ? w.editBill : w.addBill} onClose={onClose} className="bills-dialog"
    form={{ onSubmit: submit }} footer={<>
      <button className="btn" type="button" onClick={onClose}>{t.cancel}</button>
      <button className="btn primary" type="submit">{w.save}</button>
    </>}>
    <div className="bills-fields">
      <label className="bills-wide">{w.name}
        <input className="input" name="name" defaultValue={bill?.name} required maxLength={120} data-overlay-focus />
      </label>
      <label>{w.amount(currency)}
        <input className="input" name="amount" inputMode="decimal" defaultValue={bill?.amount} required />
      </label>
      <label>{w.kind}
        <select className="input" name="kind" aria-label={w.kind} defaultValue={bill?.kind ?? 'bill'}>
          {kinds.map(kind => <option value={kind} key={kind}>{w.kinds[kind]}</option>)}
        </select>
      </label>
      <label>{w.cycle}
        <select className="input" aria-label={w.cycle} value={cycle}
          onChange={event => setCycle(event.target.value as Bill['cycle'])}>
          {cycles.map(cycle => <option value={cycle} key={cycle}>{w.cycles[cycle]}</option>)}
        </select>
      </label>
      <label>{w.nextDue}
        <input className="input" type="date" name="anchor" required min="0001-01-01" max="9999-12-31"
          value={nextDue} onChange={event => setNextDue(event.target.value)} />
      </label>
      <label>{w.endsOn}
        <input className="input" type="date" name="endsOn" max="9999-12-31"
          min={anchor || '0001-01-01'} defaultValue={bill?.endsOn} />
      </label>
      <label className="bills-check bills-autopay">
        <input type="checkbox" name="autopay" defaultChecked={bill?.autopay} />{w.autopay}
      </label>
      <label className="bills-wide">{w.note}
        <textarea className="input" name="note" rows={2} maxLength={1000} defaultValue={bill?.note} />
      </label>
      {error && <p className="bills-wide bills-error" role="alert">{error}</p>}
    </div>
  </OverlayDialog>;
}

function DueList({ rows, today, cutoff, format, empty, onToggle }: {
  rows: BillDue[];
  today: string;
  cutoff: string;
  format: (amount: number) => string;
  empty: string;
  onToggle: (due: BillDue) => void;
}) {
  const w = useT().bills;
  if (!rows.length) return <p className="bills-muted bills-none">{empty}</p>;
  const groups = new Map<string, BillDue[]>();
  for (const row of rows) {
    const group = groups.get(row.date);
    if (group) group.push(row);
    else groups.set(row.date, [row]);
  }
  return <div className="bills-dates">
    {[...groups].map(([date, group]) => {
      const overdue = date >= cutoff && group.some(row => isOverdue(row, today));
      const showDueDate = date >= cutoff && group.some(row => !isPaid(row, today));
      const days = (Date.parse(date) - Date.parse(today)) / 86400000;
      const label = fmtDay(date, { weekday: 'short', day: 'numeric', month: 'short' });
      return <div className="bills-date-group" key={date}>
        <h3><time className={overdue ? 'bills-overdue' : undefined} dateTime={date}>{label}</time>
          {showDueDate && <span className={overdue ? 'bills-overdue' : undefined}>{w.dueInDays(days)}</span>}
        </h3>
        <ul className="bills-list">
          {group.map(row => {
            const { bill } = row;
            const auto = isAutopaid(row, today);
            return <li className="bills-row" key={bill.id}>
              <div className="bills-detail">
                <span className="bills-name">{bill.name}</span>
                <span className="bills-muted">{w.cycles[bill.cycle]}{bill.autopay && <> · {auto ? w.autopaid : w.autopay}</>}</span>
              </div>
              <span className="bills-amount">{format(bill.amount)}</span>
              <label className="bills-check" title={auto ? w.autopaid : date < cutoff ? w.historyLimit : undefined}>
                <input type="checkbox" checked={isPaid(row, today)} disabled={auto || date < cutoff}
                  aria-label={w.paidFor(bill.name, label)} onChange={() => onToggle(row)} />
                <span className="bills-check-text">{date < cutoff ? '—' : isPaid(row, today) ? w.paid : w.pending}</span>
              </label>
            </li>;
          })}
        </ul>
      </div>;
    })}
  </div>;
}

export function Bills() {
  const t = useT();
  const w = t.bills;
  const { value, status, update, retry } = useDoc<BillsDoc>('bills', emptyBills);
  const today = toISODate(new Date());
  const currentMonth = monthOf(today);
  const [rolling, setRolling] = useState(false);
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [selectedMonth, setMonth] = useState<string>();
  const [editor, setEditor] = useState<{ bill: Bill | null }>();
  const month = selectedMonth ?? currentMonth;
  const currency = value?.currency ?? defaultBillCurrency(t.locale);
  const format = new Intl.NumberFormat(t.locale, { style: 'currency', currency }).format;
  const cutoff = paymentCutoff(today);
  const items = value?.items ?? [];
  const rows = useRef<HTMLDivElement>(null);
  const animateRows = useListMotion(rows, value ? items.map(bill => bill.id) : undefined);
  const currentRows = dueIn(items, ...monthRange(currentMonth));
  const current = dueTotals(currentRows, today);
  const recurring = recurringTotals(items, today);
  const end = addBillDays(today, 29);
  const upcoming = dueIn(items, today, end);
  const next = upcoming.find(row => !isPaid(row, today));
  const periodRows = rolling ? upcoming : month === currentMonth ? currentRows : dueIn(items, ...monthRange(month));
  const totals = periodRows === currentRows ? current : dueTotals(periodRows, today);
  const unpaid = periodRows.filter(row => !isPaid(row, today));
  const paidCount = periodRows.length - unpaid.length;
  const incompleteHistory = periodRows.some(row => row.date < cutoff);
  const visibleRows = unpaidOnly && !incompleteHistory ? unpaid : periodRows;
  const monthLabel = fmtDay(`${month}-01`, { month: 'long', year: 'numeric' });
  const openAdd = () => setEditor({ bill: null });

  function updateItems(change: (items: Bill[]) => Bill[]) {
    return update(doc => ({ ...doc, items: trimPayments(change(doc.items), cutoff) }));
  }

  function togglePaid({ bill, date }: BillDue) {
    void updateItems(list => list.map(item => item.id !== bill.id ? item : {
      ...item, paid: item.paid.includes(date) ? item.paid.filter(day => day !== date) : [...item.paid, date],
    }));
  }

  function save(fields: BillFields) {
    const id = editor?.bill?.id;
    void updateItems(list => id
      ? list.map(item => item.id === id ? { ...item, ...fields } : item)
      : [...list, { ...fields, id: uid(), paid: [] }]);
    setEditor(undefined);
    if (!items.length) requestAnimationFrame(() => document.getElementById('bills-add')?.focus());
  }

  async function remove(bill: Bill) {
    if (await confirmAction(w.deleteQuestion, w.deleteMessage(bill.name), w.delete, t.cancel, true)) {
      animateRows(bill.id);
      await updateItems(list => list.filter(item => item.id !== bill.id));
      requestAnimationFrame(() => document.getElementById('bills-add')?.focus());
    }
  }

  const currencyField = <label className="bills-currency">
    <span>{w.currency}</span>
    <select className="input" value={currency} aria-label={w.currency} title={w.currencyHelp}
      onChange={event => {
        const selected = event.target.value;
        void update(doc => ({ ...doc, currency: selected, items: trimPayments(doc.items, cutoff) }));
      }}>
      {currencies.map(code => <option value={code} key={code}>{code}</option>)}
    </select>
  </label>;

  return <div className="bills-page m-list" ref={rows}>
    <div className="title-row bills-title">
      <div>
        <h1>{w.title}</h1>
        {next && <p className="sub">{w.nextPayment(shortDate(next.date), next.bill.name, format(next.bill.amount))}</p>}
      </div>
      {value && items.length > 0 && <button id="bills-add" type="button" className="btn primary" onClick={openAdd}><IconPlus />{w.add}</button>}
    </div>
    {status === 'loading' && <p className="empty" role="status">{t.save.loading}</p>}
    {status === 'error' && <div className="notice error" role="status">
      {value ? t.save.error : w.loadError} <button type="button" className="btn ghost sm" onClick={retry}>{t.retry}</button>
    </div>}
    {value && (items.length === 0 ? <>
      <div className="empty bills-empty">
        <p>{w.empty}</p>
        <button id="bills-add" type="button" className="btn primary" onClick={openAdd}>{w.addFirst}</button>
      </div>
      <div className="bills-empty-currency">{currencyField}</div>
    </> : <>
      <dl className="panel bills-summary">
        <div className="bills-primary"><dt>{w.remaining}</dt><dd>{format(current.remaining)}</dd></div>
        <div><dt>{w.paidMonth}</dt><dd>{format(current.paid)}</dd></div>
        <div><dt>{w.monthlySubscriptions}</dt><dd>{format(recurring.monthlySubscriptions)}</dd></div>
        <div><dt>{w.yearly}</dt><dd>{format(recurring.yearly)}</dd></div>
      </dl>

      {/* wide screens: what is due on the left, the bills themselves on the right */}
      <div className="bills-columns">
        <section className="panel bills-section bills-schedule" aria-labelledby={rolling ? 'bills-upcoming' : 'bills-month'}>
          <div className="bills-section-head">
            <Segmented className="sm" role="group" aria-label={w.monthSchedule}>
              <button id="bills-month" type="button" aria-pressed={!rolling} onClick={() => setRolling(false)}>{w.monthView}</button>
              <button id="bills-upcoming" type="button" aria-pressed={rolling} onClick={() => setRolling(true)}>{w.upcoming}</button>
            </Segmented>
            {rolling ? <span className="bills-muted num">{shortDate(today)} – {shortDate(end)}</span> :
              <div className="bills-month-nav">
                <button type="button" className="btn ghost icon" aria-label={w.previousMonth} onClick={() => setMonth(addMonths(month, -1))}><IconLeft /></button>
                <span aria-live="polite">{monthLabel}</span>
                <button type="button" className="btn ghost icon" aria-label={w.nextMonth} onClick={() => setMonth(addMonths(month, 1))}><IconRight /></button>
              </div>}
          </div>
          <div className="bills-progress-head">
            <p className="bills-muted bills-month-total" aria-live="polite">
              {incompleteHistory ? w.historyLimit : periodRows.length > 0 && w.monthSummary(format(totals.due), paidCount, periodRows.length)}
            </p>
            {!rolling && month !== currentMonth && <button type="button" className="card-link" onClick={() => setMonth(undefined)}>{w.thisMonth}</button>}
          </div>
          {periodRows.length > 0 && !incompleteHistory && <>
            <div className="bills-progress" aria-hidden="true">
              <i style={{ width: `${100 * paidCount / periodRows.length}%` }} />
            </div>
            <div className="bills-progress-head">
              <span className="bills-balance num">{w.balance(format(totals.remaining))}</span>
              <label className="bills-check"><input type="checkbox" checked={unpaidOnly}
                onChange={e => setUnpaidOnly(e.target.checked)} />{w.unpaidOnly}</label>
            </div>
          </>}
          <DueList rows={visibleRows} today={today} cutoff={cutoff} format={format}
            empty={periodRows.length ? w.allPaid : rolling ? w.noUpcoming : w.noMonth} onToggle={togglePaid} />
        </section>

        <section className="panel bills-section" aria-labelledby="bills-all">
          <div className="bills-section-head"><h2 id="bills-all">{w.all}</h2>{currencyField}</div>
          <ul className="bills-list bills-management">
            {items.map(bill => <li className="bills-row bills-managed-row" key={bill.id} data-motion-row={bill.id}>
              <div className="bills-detail">
                <span className="bills-name">{bill.name}</span>
                <span className="bills-muted">
                  {w.kinds[bill.kind]} · {w.cycles[bill.cycle]}
                  {bill.archived ? <> · {w.archived}</> : bill.endsOn && bill.endsOn < today ? <> · {w.ended}</> : null}
                </span>
              </div>
              <span className="bills-amount">{format(bill.amount)}</span>
              <div className="bills-actions">
                <button type="button" className="btn ghost icon sm" aria-label={w.actionFor(w.edit, bill.name)} title={w.edit}
                  onClick={() => setEditor({ bill })}><IconPencil /></button>
                <button type="button" className="btn ghost icon sm" aria-label={w.actionFor(bill.archived ? w.restore : w.archive, bill.name)}
                  title={bill.archived ? w.restore : w.archive}
                  onClick={() => void updateItems(list => list.map(item => item.id === bill.id ? { ...item, archived: !item.archived } : item))}>
                  {bill.archived ? <IconUnarchive /> : <IconArchive />}
                </button>
                <button type="button" className="btn ghost icon sm" aria-label={w.actionFor(w.delete, bill.name)} title={w.delete}
                  onClick={() => void remove(bill)}><IconTrash /></button>
              </div>
            </li>)}
          </ul>
        </section>
      </div>
    </>)}
    {editor && <BillEditor bill={editor.bill} today={today} currency={currency} onSave={save} onClose={() => setEditor(undefined)} />}
  </div>;
}
