import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { usePicked, useScene } from '../../components/FirstUse';
import { IconOk } from '../../components/Icons';
import { addDays, today } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import type { Card } from '../../lib/model';
import { measure, prefersMotion } from '../../lib/motion';
import { CardFace } from './CardFace';
import { Faces } from './shared';

/** The ways to begin on the boards page, in their order. */
const TEAM = 1, TEMPLATE = 2;

export function BoardSample() {
  const at = usePicked() ?? 0;
  return at === TEMPLATE ? <BoardTemplate key={at} /> : <BoardScene key={at} team={at === TEAM} />;
}

const card = (title: string, more: Partial<Card> = {}): Card => ({ id: title, title, description: '', labels: [], checklist: [], created: '', ...more });
const steps = (done: number, all: number) => Array.from({ length: all }, (_, i) => ({ id: String(i), text: '', done: i < done }));

function Lists({ lists }: { lists: { name: string; cards: Card[] }[] }) {
  const labels = useT().firstUse.boards.labels.map((name, i) => ({ id: String(i), name, color: (['blue', 'grey', 'green'] as const)[i] }));
  return <>{lists.map((list, i) => <section key={list.name} style={{ '--i': i } as CSSProperties}>
    <h3>{list.name}<span className="num">{list.cards.length}</span></h3>
    {list.cards.map((c) => <div key={c.id} className="kb-card" data-card={c.id} data-last={i === 2 || undefined}>
      <CardFace board={{ labels }} c={c} />{i === 2 && <IconOk />}
    </div>)}
  </section>)}</>;
}

/** A project's board: the last step of the card under way is ticked, and it is carried over to the last list. */
function BoardScene({ team }: { team: boolean }) {
  const T = useT(), W = T.firstUse.boards, moment = useScene([1300, 2000]), stepped = moment > 0, moved = moment > 1;
  const board = useRef<HTMLDivElement>(null), before = useRef<ReturnType<typeof measure>>(undefined);
  const t = today(), [todo, doing, done] = W.lists;
  const carried = card(doing.cards[0], { labels: ['1'], due: moved ? undefined : addDays(t, 1), checklist: steps(stepped ? 4 : 3, 4) });
  const lists = [
    { name: todo.name, cards: [card(todo.cards[0], { labels: ['0'], due: addDays(t, 6) }), card(todo.cards[1], { labels: ['2'], estimate: 90 })] },
    { name: doing.name, cards: [...(moved ? [] : [carried]), card(doing.cards[1], { labels: ['0'], checklist: steps(1, 5) })] },
    { name: done.name, cards: [...(moved ? [carried] : []), card(done.cards[0], { labels: ['1'] }), card(done.cards[1])] },
  ];
  const all = lists.reduce((n, list) => n + list.cards.length, 0), finished = lists[2].cards.length;
  useLayoutEffect(() => {
    const host = board.current!, cards = [...host.querySelectorAll<HTMLElement>('[data-card]')];
    const was = before.current, now = before.current = measure(host, 'data-card', cards);
    if (!was || !moved || !prefersMotion()) return;
    // the example may be zoomed: page pixels are turned back into its own
    const zoom = (host as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    for (const el of cards) {
      const a = was.get(el.dataset.card!), z = now.get(el.dataset.card!);
      if (!a || !z) continue;
      const x = (a.x - z.x) / zoom, y = (a.y - z.y) / zoom;
      if (el.dataset.card !== carried.id) {
        if (x || y) el.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: 420, delay: 180, fill: 'backwards', easing: 'cubic-bezier(0.76, 0, 0.24, 1)' });
        continue;
      }
      const held = { rotate: '2.5deg', scale: 1.04, boxShadow: '0 16px 30px rgb(0 0 0 / 20%)', zIndex: 2 }, down = { rotate: '0deg', scale: 1, boxShadow: '0 0 0 rgb(0 0 0 / 0%)', zIndex: 2 };
      el.animate([{ translate: `${x}px ${y}px`, ...down }, { translate: `${x}px ${y - 8}px`, offset: .22, ...held }, { translate: '0 -8px', offset: .78, ...held }, { translate: '0 0', ...down }],
        { duration: 1000, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' });
    }
  }, [moved, carried.id]);
  return <>
    <div className="fu-board-head">
      <p className="fu-figure"><span>{T.kbProgress(finished, all)}</span><b>{W.project}</b></p>
      {team && <Faces members={W.people.map((name) => ({ id: name, name }))} />}
    </div>
    <div className="fu-progress"><i style={{ width: `${finished / all * 100}%` }} /></div>
    <div className="fu-board" ref={board}><Lists lists={lists} /></div>
  </>;
}

/** A template: the lists, and the cards every new board begins with. */
function BoardTemplate() {
  const T = useT(), W = T.firstUse.boards;
  return <>
    <p className="fu-figure"><span>{T.kbTplOne}</span><b>{W.project}</b></p>
    <div className="fu-board"><Lists lists={W.lists.map((list, i) => ({ name: list.name, cards: i ? [] : [...list.cards, ...W.lists[1].cards].map((title, at) => card(title, { labels: [['0'], ['2'], ['1'], ['0']][at] })) }))} /></div>
  </>;
}
