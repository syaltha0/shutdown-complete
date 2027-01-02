// The planning flow shared by the day, week, month, quarter and year: one question at a time, steps one can jump
// between, what the plan holds so far beside the steps that gather it, and a board to put its items on days, weeks,
// months or free hours by dragging or with one press.
import { SkRows } from './Skeleton';
import { useRef, useState, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { offersFrom, PLAN_LISTS, sameLink, type Offer, type PlanList } from '../lib/links';
import type { Item } from '../lib/model';
import { isCarried, type Left, type Lists, type PlanDraft } from '../lib/planDraft';
import { onLinkClick } from '../lib/router';
import { IconCheck, IconGrip, IconPlus, IconX } from './Icons';
import { whereOf } from './Links';
import { TaskMeta } from './TaskMeta';
import '../styles/plan-flow.css';

export function PlanFlow({ title, sub, back, steps, step, onStep, ready, saving, onSave, resumed, onRestart, beside, children }: {
  title: string; sub: string; back: { href: string; label: string };
  steps: string[]; step: number; onStep: (n: number) => void;
  ready: boolean; saving: boolean; onSave: () => void;
  /** a plan left half-way was found in this tab */
  resumed: boolean; onRestart: () => void;
  /** what the plan holds so far, beside the steps that gather it */
  beside?: ReactNode;
  children: ReactNode;
}) {
  const T = useT(), F = T.planFlow;
  const last = step === steps.length - 1;
  const [from, setFrom] = useState(step);
  const go = (n: number) => { setFrom(step); onStep(n); };
  return (
    <div className="week-plan-screen">
      <div className="title-row">
        <div>
          <h1>{title}</h1>
          <p className="sub num">{sub} · <a className="card-link" style={{ fontWeight: 400 }} href={back.href} onClick={onLinkClick}>{back.label}</a></p>
        </div>
      </div>
      <section className="panel plan-week" aria-labelledby="pw-h">
        <nav className="welcome-progress plan-steps" aria-label={T.welcome.stepN(step + 1, steps.length)}>
          <ol style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
            {steps.map((name, k) => <li key={name}>
              <button type="button" className={k === step ? 'on' : k < step ? 'done' : ''} aria-current={k === step ? 'step' : undefined} disabled={!ready || saving} onClick={() => go(k)}>
                <i /><span>{name}</span>
              </button>
            </li>)}
          </ol>
        </nav>
        <div className={`welcome-step${step < from ? ' back' : ''}`} key={step}>
          {resumed && ready && <p className="pw-resumed muted" role="status">{F.resumed} <button type="button" className="card-link" onClick={onRestart}>{F.restart}</button></p>}
          <h2 id="pw-h" className="pw-title">{steps[step]}</h2>
          {!ready ? <SkRows n={4} check />
            : beside ? <div className="pw-beside"><div className="pw-main">{children}</div><aside className="pw-sofar" aria-label={F.soFar}>{beside}</aside></div>
              : children}
        </div>
        <footer className="welcome-foot">
          {step > 0 ? <button type="button" className="btn ghost" disabled={saving} onClick={() => go(step - 1)}>{T.welcome.back}</button> : <span />}
          <button type="button" className="btn primary big" disabled={saving || !ready} onClick={() => (last ? onSave() : go(step + 1))}>{last ? T.weekPlan.save : T.welcome.next}</button>
        </footer>
      </section>
    </div>
  );
}

/** The plan as it grows while one looks back and up. */
export function SoFar({ lists, names }: { lists: Lists; names: Partial<Record<PlanList, string>> }) {
  const T = useT(), F = T.planFlow;
  const filled = PLAN_LISTS.map((list) => ({ list, items: lists[list].filter((x) => x.text.trim()) })).filter((x) => x.items.length);
  return <>
    <h3>{F.soFar}</h3>
    {!filled.length && <p className="muted">{F.soFarEmpty}</p>}
    {filled.map(({ list, items }) => <div key={list}>
      {names[list] && <span className="muted num">{names[list]} · {items.length}</span>}
      <ul>{items.map((x) => <li key={x.id} className={x.done ? 'done' : ''}>{x.text}</li>)}</ul>
    </div>)}
  </>;
}

export function Stats({ rows }: { rows: [value: ReactNode, label: string][] }) {
  return <div className="pw-stats num">{rows.map(([value, label]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</div>;
}

/** What the plan before left open: each ticked item joins this plan at once. */
export function CarryList({ label, left, draft, onCarry, tag }: {
  label: string; left: Left[]; draft: PlanDraft; onCarry: (items: Left[], on: boolean) => void; tag: (x: Left) => string | null;
}) {
  const F = useT().planFlow;
  const on = left.filter((x) => isCarried(draft, x.item.id)).length;
  return (
    <div className="pw-carry">
      <div className="pw-carry-head"><span className="label">{label}</span>
        {left.length > 2 && <button type="button" className="card-link quiet" onClick={() => onCarry(left, on < left.length)}>{on < left.length ? F.carryAll : F.carryNone}</button>}
      </div>
      {left.map((x) => (
        <label key={x.item.id} className="check-line">
          <input type="checkbox" className="check" checked={isCarried(draft, x.item.id)} onChange={(e) => onCarry([x], e.target.checked)} />
          <span>{x.item.text}{tag(x) && <>{' '}<small className="muted">{tag(x)}</small></>}</span>
        </label>
      ))}
    </div>
  );
}

/** The items of a plan above, each of them one press away from this plan (and one press back). */
export function Above({ docs, lists, base, onTake, into, where = false, empty }: {
  docs: { key: string; doc: object | null | undefined; items: { list: PlanList; item: Item }[] }[];
  lists: Lists; base: Lists; onTake?: (o: Offer) => void;
  /** the list an item goes into here (its own, unless this plan keeps them all in one) */
  into?: PlanList;
  where?: boolean; empty: string;
}) {
  const T = useT(), F = T.planFlow;
  const rows = docs.flatMap(({ key, doc, items }) => items.map((x) => ({ key, doc, ...x })));
  if (!rows.length) return <p className="muted">{empty}</p>;
  const every = PLAN_LISTS.flatMap((l) => lists[l]);
  return <ul className="pw-goals">{rows.map(({ key, doc, list, item }) => {
    const link = { key, id: item.id }, to = into ?? list;
    const taken = lists[to].find((x) => sameLink(x.up, link));
    const open = taken || offersFrom([{ key, doc }], list, every).some((o) => o.item.id === item.id);
    const fixed = !!taken && base[to].some((x) => x.id === taken.id);
    return <li key={`${key}/${item.id}`} className={item.done ? 'done' : taken ? 'taken' : ''}>
      <span>{item.text}{where && <>{' '}<small className="muted">{whereOf(key, T)}</small></>}</span>
      {onTake && open && !item.done && <button type="button" className="btn ghost icon pw-take" aria-pressed={!!taken} disabled={fixed} aria-label={F.takeIn(item.text)} title={fixed ? F.inPlan : F.takeIn(item.text)}
        onClick={() => onTake({ key, item, list })}>{taken ? <IconCheck /> : <IconPlus />}</button>}
    </li>;
  })}</ul>;
}

export interface Place {
  id: string;
  /** its name on the board and on the chips ("Mon", "Week 3", "09:00") */
  name: string;
  /** its full name, for screen readers and for taking an item off again */
  full: string;
  past?: boolean; over?: boolean;
  /** what the place says about its room or its time */
  info?: ReactNode;
  /** what it already holds */
  holds?: Item[];
  /** an item that does not fit cannot be put here */
  fits?: (item: Item) => boolean;
  /** how the chips name it, when that differs from the board's heading */
  chip?: string;
}
export interface SpreadRow { list: PlanList; item: Item; tag?: string }

const MOVE = 5; // px before a press becomes a drag

/** Puts the plan's items on their places: drag one onto the board, or press the place's chip beside it. */
export function SpreadBoard({ places, rows, assign, onAssign, single = false, board, boardLabel, testId, labelFor, meta = true, onItem, columns, when, children }: {
  places: Place[]; rows: SpreadRow[];
  assign: Record<string, string[]>; onAssign: (item: string, places: string[]) => void;
  /** an item has one place only (a quarter, an hour) */
  single?: boolean;
  board?: ReactNode; boardLabel: string; testId?: string; labelFor: (text: string) => string;
  meta?: boolean; onItem?: (row: SpreadRow, patch: Partial<Item>) => void;
  columns: number;
  /** the time an item gets on its place */
  when?: (item: Item) => string;
  children?: ReactNode;
}) {
  const T = useT(), F = T.planFlow;
  const [drag, setDrag] = useState<{ item: Item; x: number; y: number; over: string | null } | null>(null);
  const dragged = useRef(false);
  const on = (id: string) => assign[id] ?? [];
  const holdsIt = (p: Place, item: Item) => !!p.holds?.some((x) => x.id === item.id);
  const canGo = (p: Place, item: Item) => !holdsIt(p, item) && (on(item.id).includes(p.id) || !p.fits || p.fits(item));
  const put = (item: Item, place: string, from: string | null = null) => {
    const now = on(item.id).filter((x) => x !== from);
    onAssign(item.id, single ? [place] : now.includes(place) ? now : [...now, place]);
  };
  const toggle = (item: Item, place: string) => (on(item.id).includes(place) ? onAssign(item.id, on(item.id).filter((x) => x !== place)) : put(item, place));

  function grab(item: Item, from: string | null, e: React.PointerEvent) {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0 } = e;
    dragged.current = false;
    const at = (ev: PointerEvent) => {
      const id = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null;
      const p = places.find((x) => x.id === id);
      return p && p.id !== from && canGo(p, item) ? p.id : null;
    };
    const move = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < MOVE) return;
      dragged.current = true;
      setDrag({ item, x: ev.clientX, y: ev.clientY, over: at(ev) });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', esc);
      setDrag(null);
      // the click that ends a drag is not a press; it comes before this runs
      window.setTimeout(() => { dragged.current = false; }, 0);
    };
    const up = (ev: PointerEvent) => { const to = dragged.current ? at(ev) : null; stop(); if (to) put(item, to, from); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); stop(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop); window.addEventListener('keydown', esc);
  }

  return <>
    {places.length > 0 && <div className="pw-cap" role="group" aria-label={boardLabel} data-testid={testId}>
      {board}
      <div className="pw-cap-days" style={{ '--places': columns } as React.CSSProperties}>
        {places.map((p) => {
          const here = rows.filter((r) => on(r.item.id).includes(p.id)), holds = (p.holds ?? []).filter((x) => x.text.trim());
          return (
            <div key={p.id} data-date={p.id} data-drop={p.id}
              className={`pw-cap-day${p.past ? ' past' : ''}${p.over ? ' over' : ''}${drag?.over === p.id ? ' drop-on' : ''}${drag && !canGo(p, drag.item) ? ' drop-no' : ''}`}>
              <b>{p.name}</b>
              {p.info}
              {(here.length > 0 || holds.length > 0) && <ul className="pw-here">
                {here.map(({ item }) => <li key={item.id}>
                  <button type="button" title={item.text} aria-label={F.takeOff(item.text, when?.(item) ?? p.full)} onPointerDown={(e) => grab(item, p.id, e)}
                    onClick={() => { if (!dragged.current) toggle(item, p.id); }}>{when && <b className="num">{when(item)}</b>}<span>{item.text}</span><IconX /></button>
                </li>)}
                {holds.slice(0, 2).map((x) => <li key={x.id} className={`held${x.done ? ' done' : ''}`} title={x.text}>{x.text}</li>)}
                {holds.length > 2 && <li className="held" title={holds.slice(2).map((x) => x.text).join(', ')}>{F.more(holds.length - 2)}</li>}
              </ul>}
            </div>
          );
        })}
      </div>
    </div>}
    {children}
    <div className="pw-spread">
      {rows.map((row) => {
        const { item, tag } = row;
        return (
          <div key={item.id} className={`pw-spread-row${drag?.item.id === item.id ? ' dragging' : ''}${meta ? '' : ' no-meta'}`}>
            <span className={`pw-what${item.done ? ' done' : ''}`}>
              {places.length > 0 && <span className="pw-grip" aria-hidden="true" title={T.dragTask(item.text)} onPointerDown={(e) => { e.preventDefault(); grab(item, null, e); }}><IconGrip /></span>}
              <span>{item.text}{tag && <>{' '}<small className="muted">{tag}</small></>}</span>
            </span>
            {meta && onItem && <TaskMeta item={item} onChange={(p) => onItem(row, p)} />}
            <div className="day-chips" role="group" aria-label={labelFor(item.text)}>
              {places.map((p) => {
                const there = holdsIt(p, item);
                return <button key={p.id} type="button" aria-pressed={there || on(item.id).includes(p.id)} disabled={there || !canGo(p, item)}
                  title={there ? F.already(p.full) : p.full} onClick={() => toggle(item, p.id)}>{p.chip ?? p.name}</button>;
              })}
            </div>
          </div>
        );
      })}
    </div>
    {drag && <div className="drag-chip" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 10}px)` }} aria-hidden="true">{drag.item.text}</div>}
  </>;
}
