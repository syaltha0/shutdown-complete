// The list column of the task screen: own lists, collections and their counts.
import {  useState } from 'react';
import {  IconMore } from '../../components/Icons';
import { Pop } from '../../components/Pop';
import { useT } from '../../lib/i18n';
import {  uid, type InboxDoc, type TaskList } from '../../lib/model';
import {
  DEFAULT_LIST, listOf,
} from '../../lib/tasks';
import { backInPlace, offerUndo } from '../../lib/undo';
import {  trashTasks, restoreTasks } from '../../lib/taskTrash';
import { downloadText, tasksCsv } from '../../lib/export';

import { TINTS } from './shared';

export function ListsPart({ lists, view, count, go, doc, update, target }: {
  lists: TaskList[]; view: string; count: (v: string) => number; go: (v: string) => void; doc: InboxDoc | null; update: (f: (d: InboxDoc) => InboxDoc) => void;
  target: (v: string) => string;
}) {
  const T = useT();
  const [menu, setMenu] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const setList = (id: string, p: Partial<TaskList>) => update((d) => ({ ...d, lists: (d.lists ?? []).map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  const drop = (l: TaskList) => {
    const before = doc!;
    update((d) => ({ ...trashTasks(d, d.items.filter((t) => listOf(t) === l.id).map((t) => t.id)), lists: (d.lists ?? []).filter((x) => x.id !== l.id) }));
    setMenu(null);
    if (view === l.id) go('all');
    const gone = new Set(before.items.filter((t) => listOf(t) === l.id).map((t) => t.id));
    offerUndo(T.tkListDeleted(l.name), () => update((d) => ({ ...d, ...restoreTasks(d, [...gone]), lists: backInPlace(d.lists ?? [], before.lists ?? [], new Set([l.id])), items: backInPlace(d.items, before.items, gone) })));
  };
  return (
    <>
      <h3 className="tk-side-h">{T.tkLists}</h3>
      <ul className="tk-views tk-lists">
        {lists.map((l) => (
          <li key={l.id} className="kb-pop-wrap">
            <button type="button" className={target(l.id)} data-drop={l.id} aria-current={view === l.id ? 'page' : undefined} onClick={() => go(l.id)}>
              <span><i className={`tk-dot c-${l.color ?? 'none'}`} />{l.name}</span><span className="num">{count(l.id) || ''}</span>
            </button>
            {l.id !== DEFAULT_LIST && (
              <button type="button" className="btn ghost icon tk-list-menu" aria-label={T.tkListMenu(l.name)} aria-expanded={menu === l.id} onClick={() => setMenu(menu === l.id ? null : l.id)}><IconMore /></button>
            )}
            <Pop open={menu === l.id} onClose={() => setMenu(null)} title={l.name} align="right">
              <label className="field"><span>{T.tkRename}</span>
                <input className="input" value={l.name} maxLength={60} onChange={(e) => setList(l.id, { name: e.target.value })} />
              </label>
              <span className="label">{T.tkColour}</span>
              <div className="tk-tints">
                {[undefined, ...TINTS].map((c) => (
                  <button key={c ?? 'none'} type="button" className={`tk-tint c-${c ?? 'none'}`} aria-pressed={l.color === c} aria-label={c ? T.tkTints[c] : T.tkNoColour} onClick={() => setList(l.id, { color: c })} />
                ))}
              </div>
              <button type="button" className="btn ghost" onClick={() => {
                const items = (doc?.items ?? []).filter((t) => listOf(t) === l.id);
                downloadText(`${l.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'tasks'}.csv`, tasksCsv(items, l.name), 'text/csv;charset=utf-8');
                setMenu(null);
              }}>{T.tkExportList}</button>
              <button type="button" className="btn ghost danger" onClick={() => drop(l)}>{T.tkDeleteList}</button>
            </Pop>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="tk-new-list" onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          const id = `l${uid().slice(0, 8)}`;
          update((d) => ({ ...d, lists: [...(d.lists ?? []), { id, name: n }] }));
          setName(''); setAdding(false); go(id);
        }}>
          <label htmlFor="tk-list-name" className="sr-only">{T.tkListPh}</label>
          <input id="tk-list-name" className="input" autoFocus maxLength={60} placeholder={T.tkListPh} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false); }} />
          <button type="submit" className="btn" disabled={!name.trim()}>{T.tkAdd}</button>
        </form>
      ) : <button type="button" className="card-link quiet tk-add-list" onClick={() => setAdding(true)}>+ {T.tkNewList}</button>}
    </>
  );
}

/** A task's details beside the list (over it on narrow screens): everything it can hold, changed as typed. */
