import { useLayoutEffect, useRef } from 'react';
import { useScene } from '../../components/FirstUse';
import { IconOk } from '../../components/Icons';
import { addDays, today } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import type { Card } from '../../lib/model';
import { flip, measure, prefersMotion } from '../../lib/motion';
import { CardFace } from './CardFace';
import { Faces } from './shared';

/**
 * The example on the boards page without a project: a project's board with real cards. The last step of the card under
 * way is ticked, and the card is carried over to the last list.
 */
export function BoardSample() {
  const W = useT().firstUse.boards, moment = useScene([1300, 2000]), stepped = moment > 0, moved = moment > 1;
  const board = useRef<HTMLDivElement>(null), before = useRef<ReturnType<typeof measure>>(undefined);
  const labels = W.labels.map((name, i) => ({ id: String(i), name, color: (['blue', 'grey', 'green'] as const)[i] }));
  const card = (title: string, more: Partial<Card> = {}): Card => ({ id: title, title, description: '', labels: [], checklist: [], created: '', ...more });
  const steps = (done: number, all: number) => Array.from({ length: all }, (_, i) => ({ id: String(i), text: '', done: i < done }));
  const t = today(), [todo, doing, done] = W.lists;
  const carried = card(doing.cards[0], { labels: ['1'], due: moved ? undefined : addDays(t, 1), checklist: steps(stepped ? 4 : 3, 4) });
  const lists: { name: string; cards: Card[] }[] = [
    { name: todo.name, cards: [card(todo.cards[0], { labels: ['0'], due: addDays(t, 6), description: '-' }), card(todo.cards[1], { labels: ['2'], estimate: 90 })] },
    { name: doing.name, cards: [...(moved ? [] : [carried]), card(doing.cards[1], { labels: ['0'], due: addDays(t, 3), checklist: steps(1, 5) })] },
    { name: done.name, cards: [...(moved ? [carried] : []), card(done.cards[0], { labels: ['1'] }), card(done.cards[1])] },
  ];
  useLayoutEffect(() => {
    const host = board.current!, cards = [...host.querySelectorAll<HTMLElement>('[data-card]')], hand = cards.find((el) => el.dataset.card === carried.id)!;
    const was = before.current, now = measure(host, 'data-card', cards);
    before.current = now;
    if (!was || !moved || !prefersMotion()) return;
    flip(host, 'data-card', was, 420, cards.filter((el) => el !== hand), 180);
    const a = was.get(carried.id)!, z = now.get(carried.id)!, x = a.x - z.x, y = a.y - z.y;
    hand.animate([
      { translate: `${x}px ${y}px`, rotate: '0deg', scale: 1, boxShadow: '0 0 0 rgb(0 0 0 / 0%)', zIndex: 2 },
      { translate: `${x}px ${y - 8}px`, rotate: '2.5deg', scale: 1.04, boxShadow: '0 16px 30px rgb(0 0 0 / 20%)', offset: .22, zIndex: 2 },
      { translate: '0 -8px', rotate: '2.5deg', scale: 1.04, boxShadow: '0 16px 30px rgb(0 0 0 / 20%)', offset: .78, zIndex: 2 },
      { translate: '0 0', rotate: '0deg', scale: 1, boxShadow: '0 0 0 rgb(0 0 0 / 0%)', zIndex: 2 },
    ], { duration: 1000, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' });
  }, [moved, carried.id]);
  return <div className="fu-board">
    <header className="has-bg bg-ocean"><b>{W.project}</b><Faces members={W.people.map((name) => ({ id: name, name }))} /></header>
    <div ref={board}>{lists.map((list, i) => <section key={list.name} style={{ '--i': i } as React.CSSProperties}>
      <h3>{list.name}<span className="num">{list.cards.length}</span></h3>
      {list.cards.map((c) => <div key={c.id} className="kb-card" data-card={c.id} data-last={i === 2 || undefined}>
        <CardFace board={{ labels }} c={c} />{i === 2 && <IconOk />}
      </div>)}
    </section>)}</div>
  </div>;
}
