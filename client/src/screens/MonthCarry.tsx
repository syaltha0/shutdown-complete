import { useRef, useState } from 'react';
import { OverlayDialog } from '../components/OverlayDialog';
import { addMonths, monthName, monthOf, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { carriedInto, leftOpen, type PlanList } from '../lib/links';
import { emptyMonth, type Item, type MonthDoc } from '../lib/model';
import { offerUndo } from '../lib/undo';
import { updateKey, useDoc } from '../lib/useDoc';
import './yearPlanning.css';

/**
 * The goals, priorities and to-dos last month left open, offered to this month (or one still to come) as weeks and quarters already do.
 * Each is offered once: the month it came from remembers where it went, also when the person leaves it behind.
 */
export function MonthCarry({ id }: { id: string }) {
  const T = useT(), C = T.monthCarry;
  const from = addMonths(id, -1), { value: before } = useDoc<MonthDoc>(`month:${from}`, emptyMonth);
  const [open, setOpen] = useState(false), trigger = useRef<HTMLButtonElement>(null);
  if (id < monthOf(today())) return null;
  const left = leftOpen(`month:${from}`, before).filter(({ item }) => !before?.carried?.[item.id]);
  if (!left.length) return null;
  return <>
    <button type="button" ref={trigger} className="card-link" onClick={() => setOpen(true)}>{C.offer(monthName(from), left.length)}</button>
    {open && <CarryDialog from={from} to={id} left={left} triggerRef={trigger} onClose={() => setOpen(false)} />}
  </>;
}

function CarryDialog({ from, to, left, triggerRef, onClose }: { from: string; to: string; left: { list: PlanList; item: Item }[]; triggerRef: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const T = useT(), C = T.monthCarry;
  const [picked, setPicked] = useState(() => new Set(left.map(({ item }) => item.id)));
  const toggle = (id: string) => setPicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const confirm = async () => {
    const added = left.filter(({ item }) => picked.has(item.id)).map(({ list, item }) => ({ list, item: carriedInto(`month:${to}`, item) }));
    const ids = new Set(added.map(({ item }) => item.id)), went = Object.fromEntries(left.map(({ item }) => [item.id, picked.has(item.id) ? to : 'left']));
    const change = (fn: (items: Item[], list: PlanList) => Item[]) => updateKey<MonthDoc>(`month:${to}`, emptyMonth, (m) =>
      ({ ...m, ...Object.fromEntries([...new Set(added.map((x) => x.list))].map((list) => [list, fn(m[list] ?? [], list)])) }));
    if (added.length) await change((items, list) => [...items, ...added.filter((x) => x.list === list).map((x) => x.item)]);
    await updateKey<MonthDoc>(`month:${from}`, emptyMonth, (m) => ({ ...m, carried: { ...m.carried, ...went } }));
    onClose();
    offerUndo(added.length ? C.done(added.length) : C.leftBehind, () => {
      if (ids.size) void change((items) => items.filter((x) => !ids.has(x.id)));
      void updateKey<MonthDoc>(`month:${from}`, emptyMonth, (m) => ({ ...m, carried: Object.fromEntries(Object.entries(m.carried ?? {}).filter(([g]) => !(g in went))) }));
    });
  };
  return <OverlayDialog variant="utility" className="year-dialog year-carry" title={C.title(monthName(from))} onClose={onClose} triggerRef={triggerRef}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
      <button type="button" className="btn primary" onClick={() => void confirm()}>{picked.size ? C.confirm(picked.size) : C.leave}</button>
    </>}>
    <p className="meta">{C.help(monthName(from))}</p>
    <ul className="year-carry-list">{left.map(({ item: g }, i) => <li key={g.id}>
      <input type="checkbox" className="check" id={`mc-${g.id}`} checked={picked.has(g.id)} data-overlay-focus={i === 0 ? true : undefined} onChange={() => toggle(g.id)} />
      <label htmlFor={`mc-${g.id}`}>{g.text}</label>
    </li>)}</ul>
  </OverlayDialog>;
}
