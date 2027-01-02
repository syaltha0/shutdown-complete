import { foldSearch } from '../../../server/src/search-text.mjs';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { FirstUse } from '../components/FirstUse';
import { BillsSample } from '../components/firstUseSamples';
import { confirmAction } from '../components/ConfirmDialog';
import { IconArchive, IconCaret, IconOk, IconSearch, IconX, IconLeft, IconPencil, IconPlus, IconRight, IconTrash, IconUnarchive } from '../components/Icons';
import { Segmented } from '../components/Segmented';
import { OverlayDialog } from '../components/OverlayDialog';
import {
  addBillDays, defaultBillCurrency, dueIn, dueTotals, isAutopaid, isOverdue, isPaid, occurrences,
  parseBillAmount, paymentCutoff, paymentPreview, recurringTotals, trimPayments,
  type Bill, type BillDue, type BillsDoc,
} from '../lib/bills';
import { addMonths, fmtDay, monthOf, monthRange, shortDate, toISODate } from '../lib/dates';
import { T, useT } from '../lib/i18n';
import { offerUndo } from '../lib/undo';
import { uid } from '../lib/model';
import { useDoc } from '../lib/useDoc';
import { useListMotion } from '../lib/motion';
import '../styles/bills.css';

const emptyBills = (): BillsDoc => ({ currency: defaultBillCurrency(T().locale), items: [] });
const currencies = Intl.supportedValuesOf('currency');
const cycles = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
const kinds = ['bill', 'subscription'] as const;
type BillFields = Omit<Bill, 'id' | 'paid' | 'archived'>;

const scopes = ['all', 'bill', 'subscription', 'archive'] as const;

function CurrencyPicker({ currency, select, close }: {
  currency: string;
  select: (code: string) => void;
  close: () => void;
}) {
  const { locale, bills: w } = useT();
  const [query, setQuery] = useState('');
  const names = useMemo(() => {
    const display = new Intl.DisplayNames(locale, { type: 'currency' });
    return [...new Set([currency, 'TRY', 'EUR', 'USD', 'GBP', ...currencies])]
      .map(code => ({ code, name: display.of(code) ?? code }));
  }, [currency, locale]);
  const term = foldSearch(query.trim());
  const matches = names.filter(({ code, name }) => foldSearch(code + ' ' + name).includes(term));
  return <OverlayDialog title={w.currency} onClose={close} className="currency-picker">
    <div className="currency-query">
      <IconSearch />
      <input type="search" className="input" data-overlay-focus autoComplete="off"
        aria-label={w.searchCurrency} placeholder={w.searchCurrency} value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && matches.length === 1) { e.preventDefault(); select(matches[0].code); }
        }} />
    </div>
    <p className="bills-muted">{w.currencyHelp}</p>
    <div className="currency-list" key={term}>
      {matches.map(({ code, name }) => <button key={code} type="button" aria-pressed={currency === code}
        onClick={() => select(code)}>
        <b>{code}</b><span>{name}</span>{currency === code && <IconOk />}
      </button>)}
      {!matches.length && <p role="status">{w.noCurrency}</p>}
    </div>
  </OverlayDialog>;
}

function BillEditor({ bill, start, today, currency, onSave, onClose }: {
  bill: Bill | null;
  /** a new bill begun from one of the suggestions */
  start?: Pick<Bill, 'name' | 'kind'>;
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
  const [kind, setKind] = useState(bill?.kind ?? start?.kind ?? 'bill');
  const [endsOn, setEndsOn] = useState(bill?.endsOn ?? '');
  const [nextDue, setNextDue] = useState(initialDate);
  const [cycle, setCycle] = useState(bill?.cycle ?? 'monthly');
  const [error, setError] = useState('');
  // Editing an amount or note must not turn a short month's due date into the recurring anchor.
  const anchor = bill && cycle === bill.cycle && nextDue === initialDate ? bill.anchor : nextDue;

  const preview = nextDue.length === 10 ? paymentPreview({ anchor, cycle, endsOn }, today) : [];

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
      kind,
      autopay: form.has('autopay'),
      note: String(form.get('note')).trim() || undefined,
      endsOn: endsOn || undefined,
    });
  }

  return <OverlayDialog title={bill ? w.editBill : w.addBill} onClose={onClose} className="bills-dialog"
    form={{ onSubmit: submit }} footer={<>
      <button className="btn" type="button" onClick={onClose}>{t.cancel}</button>
      <button className="btn primary" type="submit">{w.save}</button>
    </>}>
    <div className="bills-fields">
      <Segmented className="bills-wide" role="group" aria-label={w.kind}>
        {kinds.map(k => <button type="button" key={k} aria-pressed={kind === k}
          onClick={() => setKind(k)}>{w.kinds[k]}</button>)}
      </Segmented>
      <label className="bill-field">{w.name}
        <input className="input" name="name" defaultValue={bill?.name ?? start?.name} required maxLength={120}
          placeholder={w.nameHint[kind]} data-overlay-focus={start ? undefined : true} />
      </label>
      <label className="bill-field">{w.amount(currency)}
        <input className="input num" name="amount" inputMode="decimal" data-overlay-focus={start ? true : undefined} defaultValue={bill ? Number(bill.amount.toFixed(2)) : undefined}
          placeholder={new Intl.NumberFormat(t.locale, { minimumFractionDigits: 2 }).format(0)} required />
      </label>
      <div className="bill-field bills-wide">
        <span>{w.cycle}</span>
        <Segmented role="group" aria-label={w.cycle}>
          {cycles.map(c => <button type="button" key={c} aria-pressed={cycle === c}
            onClick={() => setCycle(c)}>{w.cycles[c]}</button>)}
        </Segmented>
      </div>
      <label className="bill-field">{w.nextDue}
        <span className="bill-date">
          <input className="input" type="date" name="anchor" required min="0001-01-01" max="9999-12-31"
            aria-label={w.nextDue} value={nextDue} onChange={e => setNextDue(e.target.value)} />
          {nextDue && <span aria-hidden="true">{fmtDay(nextDue, { day: 'numeric', month: 'long', year: 'numeric' })}</span>}
        </span>
      </label>
      <label className="bills-autopay">
        {w.autopay}<input className="switch" type="checkbox" name="autopay" defaultChecked={bill?.autopay} />
      </label>
      <div className="bills-wide bill-preview" aria-live="polite">
        <span className="bills-muted">{w.preview}</span>
        {preview.length ? <ol>{preview.map(date => <li key={date}>
          <time dateTime={date}>{fmtDay(date, { day: 'numeric', month: 'short', year: 'numeric' })}</time>
        </li>)}</ol> : <span>{w.noDates}</span>}
      </div>
      <details className="bills-wide bill-extras" open={!!(bill?.endsOn || bill?.note)}>
        <summary>{w.extraFields}<IconCaret /></summary>
        <label className="bill-field">{w.endsOn}
          <span className="bill-date">
            <input className="input" type="date" name="endsOn" max="9999-12-31" aria-label={w.endsOn}
              min={anchor || '0001-01-01'} value={endsOn} onChange={e => setEndsOn(e.target.value)} />
            <span aria-hidden="true">{endsOn ? fmtDay(endsOn, { day: 'numeric', month: 'long', year: 'numeric' }) : w.noEnd}</span>
          </span>
        </label>
        <label className="bill-field">{w.note}
          <textarea className="input" name="note" rows={2} maxLength={1000} defaultValue={bill?.note} />
        </label>
      </details>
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
  onToggle: (due: BillDue, input: HTMLInputElement) => void;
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
      const label = fmtDay(date, { weekday: 'short', day: 'numeric', month: 'short',
        year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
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
                  aria-label={w.paidFor(bill.name, label)} onChange={event => onToggle(row, event.currentTarget)} />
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
  const searchInput = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<typeof scopes[number]>('all');
  const [query, setQuery] = useState('');
  function resetFilters() { setQuery(''); setScope('all'); }
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [view, setView] = useState<'month' | 'upcoming' | 'overdue'>('month');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [selectedMonth, setMonth] = useState<string>();
  const [editor, setEditor] = useState<{ bill: Bill | null; start?: Pick<Bill, 'name' | 'kind'> }>();
  const month = selectedMonth ?? currentMonth;
  const currency = value?.currency ?? defaultBillCurrency(t.locale);
  const format = useMemo(() => new Intl.NumberFormat(t.locale, { style: 'currency', currency }).format, [t.locale, currency]);
  const cutoff = paymentCutoff(today);
  const items = value?.items ?? [];
  const term = foldSearch(query.trim());
  const managed = items.filter(bill => {
    if (scope === 'archive' && !bill.archived) return false;
    if ((scope === 'bill' || scope === 'subscription') && (bill.archived || bill.kind !== scope)) return false;
    return !term || foldSearch(bill.name + ' ' + (bill.note ?? '')).includes(term);
  });
  const rows = useRef<HTMLDivElement>(null);
  const animateRows = useListMotion(rows, value ? items.map(bill => bill.id) : undefined);
  const currentRows = useMemo(() => dueIn(value?.items ?? [], ...monthRange(currentMonth)), [value?.items, currentMonth]);
  const current = dueTotals(currentRows, today);
  const recurring = recurringTotals(items, today);
  const end = addBillDays(today, 29);
  const upcoming = useMemo(() => dueIn(value?.items ?? [], today, end), [value?.items, today, end]);
  const next = upcoming.find(row => !isPaid(row, today));
  const overdue = useMemo(() => dueIn(value?.items ?? [], cutoff, addBillDays(today, -1))
    .filter(row => isOverdue(row, today)), [value?.items, cutoff, today]);
  const periodRows = view === 'overdue' ? overdue : view === 'upcoming' ? upcoming
    : month === currentMonth ? currentRows : dueIn(items, ...monthRange(month));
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

  function togglePaid({ bill, date }: BillDue, input: HTMLInputElement) {
    // A paid row disappears immediately in these views. Keep keyboard users in the list.
    if ((view === 'overdue' || unpaidOnly) && input.matches(':focus-visible')) {
      const panel = input.closest('.bills-schedule');
      const checks = [...(panel?.querySelectorAll<HTMLInputElement>('.bills-dates input:enabled') ?? [])];
      const index = checks.indexOf(input);
      const target = checks[index + 1] ?? checks[index - 1] ?? panel?.querySelector<HTMLElement>('[aria-pressed="true"]');
      target?.focus();
    }
    const wasPaid = bill.paid.includes(date);
    function setPaid(paid: boolean) {
      void updateItems(list => list.map(item => {
        if (item.id !== bill.id || item.paid.includes(date) === paid) return item;
        return { ...item, paid: paid ? [...item.paid, date] : item.paid.filter(day => day !== date) };
      }));
    }
    setPaid(!wasPaid);
    offerUndo(w.paymentChanged(bill.name, shortDate(date), !wasPaid), () => setPaid(wasPaid));
  }

  function save(fields: BillFields) {
    const id = editor?.bill?.id;
    void updateItems(list => id
      ? list.map(item => item.id === id ? { ...item, ...fields } : item)
      : [...list, { ...fields, id: uid(), paid: [] }]);
    if (!id) resetFilters();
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

  const currencyField = <button type="button" className="btn bills-currency" aria-haspopup="dialog"
    aria-label={`${w.currency} · ${currency}`} onClick={() => setCurrencyOpen(true)}>
    {currency}<IconCaret />
  </button>;

  return <div className="bills-page m-list" ref={rows}>
    <div className="title-row bills-title">
      <div>
        <h1>{w.title}</h1>
        {next && <p className="sub">{w.nextPayment(shortDate(next.date), next.bill.name, format(next.bill.amount))}</p>}
      </div>
      {value && <div className="bills-toolbar">
        {currencyField}
        {items.length > 0 && <button id="bills-add" type="button" className="btn primary" onClick={openAdd}><IconPlus />{w.add}</button>}
      </div>}
    </div>
    {status === 'loading' && <p className="empty" role="status">{t.save.loading}</p>}
    {status === 'error' && <div className="notice error" role="status">
      {value ? t.save.error : w.loadError} <button type="button" className="btn ghost sm" onClick={retry}>{t.retry}</button>
    </div>}
    {value && (items.length === 0 ? <FirstUse title={t.firstUse.bills.title} text={w.empty}
      starters={t.firstUse.bills.starters.map(start => ({ label: start.name, onPick: () => setEditor({ bill: null, start }) }))}
      actions={<button id="bills-add" type="button" className="btn primary" onClick={openAdd}>{w.addFirst}</button>}
      sample={<BillsSample currency={currency} format={format} />} /> : <>
      <dl className="panel bills-summary">
        <div className="bills-primary"><dt>{w.remaining}</dt><dd>{format(current.remaining)}</dd></div>
        <div><dt>{w.paidMonth}</dt><dd>{format(current.paid)}</dd></div>
        <div><dt>{w.monthlySubscriptions}</dt><dd>{format(recurring.monthlySubscriptions)}</dd></div>
        <div><dt>{w.yearly}</dt><dd>{format(recurring.yearly)}</dd></div>
      </dl>

      {/* wide screens: what is due on the left, the bills themselves on the right */}
      <div className="bills-columns">
        <section className="panel bills-section bills-schedule" aria-labelledby={`bills-${view}`}>
          <div className="bills-section-head">
            <Segmented className="sm" role="group" aria-label={w.monthSchedule}>
              <button id="bills-month" type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}>{w.monthView}</button>
              <button id="bills-upcoming" type="button" aria-pressed={view === 'upcoming'} onClick={() => setView('upcoming')} aria-label={w.upcoming}>{w.next30}</button>
              <button id="bills-overdue" type="button" aria-pressed={view === 'overdue'} onClick={() => setView('overdue')}>
                {w.late}{overdue.length > 0 && <span className="num"> ({overdue.length})</span>}
              </button>
            </Segmented>
            {view === 'overdue' ? <span className="bills-muted">{w.historyRange}</span>
              : view === 'upcoming' ? <span className="bills-muted num">{shortDate(today)} – {shortDate(end)}</span> :
              <div className="bills-month-nav">
                <button type="button" className="btn ghost icon" aria-label={w.previousMonth} onClick={() => setMonth(addMonths(month, -1))}><IconLeft /></button>
                <span aria-live="polite">{monthLabel}</span>
                <button type="button" className="btn ghost icon" aria-label={w.nextMonth} onClick={() => setMonth(addMonths(month, 1))}><IconRight /></button>
              </div>}
          </div>
          <div className="bills-progress-head">
            <p className="bills-muted bills-month-total" aria-live="polite">
              {view === 'overdue' ? (overdue.length > 0 && w.lateTotal(format(totals.remaining)))
                : incompleteHistory ? w.historyLimit : periodRows.length > 0 && w.monthSummary(format(totals.due), paidCount, periodRows.length)}
            </p>
            {view === 'month' && month !== currentMonth && <button type="button" className="card-link" onClick={() => setMonth(undefined)}>{w.thisMonth}</button>}
          </div>
          {view !== 'overdue' && periodRows.length > 0 && !incompleteHistory && <>
            <div className="bills-progress" aria-hidden="true">
              <i style={{ width: `${100 * paidCount / periodRows.length}%` }} />
            </div>
            <div className="bills-progress-head">
              <span className="bills-balance num">{w.balance(format(totals.remaining))}</span>
              <label className="bills-check"><input type="checkbox" checked={unpaidOnly}
                onChange={e => setUnpaidOnly(e.target.checked)} />{w.unpaidOnly}</label>
            </div>
          </>}
          <DueList key={view === 'month' ? month : view} rows={visibleRows} today={today} cutoff={cutoff} format={format}
            empty={view === 'overdue' ? w.noLate : periodRows.length ? w.allPaid : view === 'upcoming' ? w.noUpcoming : w.noMonth} onToggle={togglePaid} />
        </section>

        <section className="panel bills-section bills-directory" aria-labelledby="bills-all">
          <div className="bills-section-head">
            <h2 id="bills-all">{w.all}</h2>
            <span className="bills-muted num" role="status">{w.records(managed.length)}</span>
          </div>
          <div className="bills-filter">
            <div className="bills-find">
              <IconSearch />
              <input ref={searchInput} type="search" placeholder={w.searchBills} aria-label={w.searchBills}
                autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
              {query && <button type="button" className="btn ghost icon sm" aria-label={w.clearSearch}
                onClick={() => { setQuery(''); searchInput.current?.focus(); }}><IconX /></button>}
            </div>
            <Segmented className="sm" role="group" aria-label={w.filter}>
              {scopes.map(key => <button type="button" key={key} aria-pressed={scope === key}
                onClick={() => setScope(key)}>{w.scopes[key]}</button>)}
            </Segmented>
          </div>
          {!managed.length && <div className="bills-none bills-muted" role="status">
            <p>{w.noMatches}</p>
            <button className="btn ghost sm" type="button" onClick={() => { resetFilters(); searchInput.current?.focus(); }}>{w.resetFilters}</button>
          </div>}
          {managed.length > 0 && <ul className="bills-list bills-management">
            {managed.map(bill => <li className="bills-row bills-managed-row" key={bill.id} data-motion-row={bill.id}>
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
          </ul>}
        </section>
      </div>
    </>)}
    {currencyOpen && <CurrencyPicker currency={currency} close={() => setCurrencyOpen(false)} select={code => {
      if (code !== currency) void update(doc => ({ ...doc, currency: code, items: trimPayments(doc.items, cutoff) }));
      setCurrencyOpen(false);
    }} />}
    {editor && <BillEditor bill={editor.bill} start={editor.start} today={today} currency={currency} onSave={save} onClose={() => setEditor(undefined)} />}
  </div>;
}
