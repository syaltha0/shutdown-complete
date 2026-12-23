import { useRef, useState } from 'react';
import { OverlayDialog } from '../components/OverlayDialog';
import { addMonths, monthName, monthOf, quarterOf, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { emptyMonth, uid, type Item, type MonthDoc } from '../lib/model';
import { offerUndo } from '../lib/undo';
import { updateKey, useDoc } from '../lib/useDoc';
import './yearPlanning.css';

/**
 * The goals last month left open, offered to this month (or one still to come) as weeks and quarters already do.
 * Each is offered once: the month it came from remembers where it went, also when the person leaves it behind.
 */
export function MonthCarry({ id }: { id: string }) {
  const T = useT(), C = T.monthCarry;
  const from = addMonths(id, -1), { value: before } = useDoc<MonthDoc>(`month:${from}`, emptyMonth);
  const [open, setOpen] = useState(false), trigger = useRef<HTMLButtonElement>(null);
  if (id < monthOf(today())) return null;
  const left = (before?.goals ?? []).filter((g) => !g.done && g.text.trim() && !before?.carried?.[g.id]);
  if (!left.length) return null;
  return <>
    <button type="button" ref={trigger} className="card-link" onClick={() => setOpen(true)}>{C.offer(monthName(from), left.length)}</button>
    {open && <CarryDialog from={from} to={id} left={left} triggerRef={trigger} onClose={() => setOpen(false)} />}
  </>;
}

function CarryDialog({ from, to, left, triggerRef, onClose }: { from: string; to: string; left: Item[]; triggerRef: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const T = useT(), C = T.monthCarry;
  const [picked, setPicked] = useState(() => new Set(left.map((g) => g.id)));
  const toggle = (id: string) => setPicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const confirm = async () => {
    const chosen = left.filter((g) => picked.has(g.id));
    // what it serves stays known within the same quarter; steps already done stay behind with the month they were done in
    const sameQuarter = quarterOf(`${from}-01`) === quarterOf(`${to}-01`);
    const added: Item[] = chosen.map((g) => ({
      id: uid(), text: g.text.trim(), done: false, ...(g.ifThen ? { ifThen: g.ifThen } : {}), ...(g.up && sameQuarter ? { up: g.up } : {}),
      ...(g.steps?.some((s) => !s.done) ? { steps: g.steps.filter((s) => !s.done).map((s) => ({ ...s, id: uid() })) } : {}),
    }));
    const ids = new Set(added.map((g) => g.id)), went = Object.fromEntries(left.map((g) => [g.id, picked.has(g.id) ? to : 'left']));
    if (added.length) await updateKey<MonthDoc>(`month:${to}`, emptyMonth, (m) => ({ ...m, goals: [...m.goals, ...added] }));
    await updateKey<MonthDoc>(`month:${from}`, emptyMonth, (m) => ({ ...m, carried: { ...m.carried, ...went } }));
    onClose();
    offerUndo(added.length ? C.done(added.length) : C.leftBehind, () => {
      if (ids.size) void updateKey<MonthDoc>(`month:${to}`, emptyMonth, (m) => ({ ...m, goals: m.goals.filter((g) => !ids.has(g.id)) }));
      void updateKey<MonthDoc>(`month:${from}`, emptyMonth, (m) => ({ ...m, carried: Object.fromEntries(Object.entries(m.carried ?? {}).filter(([g]) => !(g in went))) }));
    });
  };
  return <OverlayDialog variant="utility" className="year-dialog year-carry" title={C.title(monthName(from))} onClose={onClose} triggerRef={triggerRef}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
      <button type="button" className="btn primary" onClick={() => void confirm()}>{picked.size ? C.confirm(picked.size) : C.leave}</button>
    </>}>
    <p className="meta">{C.help(monthName(from))}</p>
    <ul className="year-carry-list">{left.map((g, i) => <li key={g.id}>
      <input type="checkbox" className="check" id={`mc-${g.id}`} checked={picked.has(g.id)} data-overlay-focus={i === 0 ? true : undefined} onChange={() => toggle(g.id)} />
      <label htmlFor={`mc-${g.id}`}>{g.text}</label>
    </li>)}</ul>
  </OverlayDialog>;
}
