import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OverlayDialog } from '../components/OverlayDialog';
import { uid, type Item } from './model';
import type { Words } from './words/en';

/** Whether a change puts a task off. A repeating task moves its date on when it is done (`lastDone`): that is no postponing. */
export const postponed = (t: Item, change?: Partial<Item> | null) => !!t.due && !!change?.due && change.due > t.due && !change.lastDone;
export const deferred = (t: Item): Item => ({ ...t, deferCount: (t.deferCount ?? 0) + 1 });

type Moves = { moving: Item[]; back: Item[]; deleted: Item[] };
type Action = 'split' | 'date' | 'back' | 'delete';
type Decision = { action: Action; date: string; steps: string };
const initial: Decision = { action: 'split', date: '', steps: '' };

function DeferralDialog({ items, candidates, T, finish }: {
  items: Item[]; candidates: Item[]; T: Words; finish: (moves: Moves | null) => void;
}) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const change = (id: string, patch: Partial<Decision>) =>
    setDecisions(current => ({ ...current, [id]: { ...initial, ...current[id], ...patch } }));
  const cancel = () => finish(null);
  const apply = () => {
    const moves: Moves = { moving: items.filter(task => !candidates.includes(task)).map(deferred), back: [], deleted: [] };
    for (const task of candidates) {
      const { action, date, steps } = decisions[task.id] ?? initial;
      const item = { ...task, deferCount: 0 };
      switch (action) {
        case 'delete': moves.deleted.push(item); break;
        case 'back': moves.back.push({ ...item, due: undefined, dueTime: undefined, remind: undefined, start: undefined }); break;
        case 'date':
          if (!date) return;
          moves.back.push({ ...item, due: date });
          break;
        case 'split':
          if (!steps.trim()) return;
          moves.back.push({ ...item, steps: [...(item.steps ?? []), ...steps.split('\n').map(line => line.trim()).filter(Boolean)
            .map(text => ({ id: uid(), text, done: false }))] });
          break;
      }
    }
    finish(moves);
  };
  return <OverlayDialog title={T.tkDeferred} className="task-deferral-dialog" onClose={cancel}
    form={{ onSubmit: event => { event.preventDefault(); apply(); } }}
    footer={<>
      <button type="button" className="btn" onClick={cancel}>{T.cancel}</button>
      <button type="submit" className="btn primary">{T.tkDecisionApply}</button>
    </>}>
    {candidates.map(task => {
      const { action, date, steps } = decisions[task.id] ?? initial;
      return <div className="field" key={task.id}>
        <label>{task.text}
          <select className="input" value={action} onChange={event => change(task.id, { action: event.target.value as Action })}>
            <option value="split">{T.tkSplit}</option>
            <option value="date">{T.tkChooseDay}</option>
            <option value="back">{T.tkBackList}</option>
            <option value="delete">{T.tkDeleteAll}</option>
          </select>
        </label>
        {action === 'date' && <input type="date" className="input" aria-label={T.tkChooseDay} value={date} required
          onChange={event => change(task.id, { date: event.target.value })} />}
        {action === 'split' && <textarea className="input" placeholder={T.tkSubPh} aria-label={T.tkSubtasks} value={steps} required
          onChange={event => change(task.id, { steps: event.target.value })} />}
      </div>;
    })}
  </OverlayDialog>;
}

/** Gather every decision before modifying any tasks. */
export async function decideMoves(items: Item[], T: Words): Promise<Moves | null> {
  const candidates = items.filter(task => (task.deferCount ?? 0) >= 3);
  if (!candidates.length) return { moving: items.map(deferred), back: [], deleted: [] };
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const finish = (moves: Moves | null) => { root.unmount(); host.remove(); resolve(moves); };
    root.render(<DeferralDialog items={items} candidates={candidates} T={T} finish={finish} />);
  });
}
