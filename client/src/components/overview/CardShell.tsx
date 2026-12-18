import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { HomeCardId, HomeEntry } from '../../lib/homeLayout';
import { useT } from '../../lib/i18n';
import { IconGrip, IconMore } from '../Icons';
import { Pop } from '../Pop';
import type { useHomeEditor } from './HomeEditor';
import { homeRegistry } from './registry';

export function CardShell({ card, title, children, className = '', controls, scrollLabel }: {
  card: HomeEntry; title: string; children?: ReactNode; className?: string; controls?: ReactNode; scrollLabel?: string;
}) {
  const surface = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const body = surface.current?.querySelector<HTMLElement>('.b-today-content, .b-habit-list')
      ?? surface.current?.querySelector<HTMLElement>('.home-card-body > .panel');
    if (!body || !scrollLabel) return;
    const refresh = () => {
      const scrolls = getComputedStyle(body).overflowY === 'auto' && body.scrollHeight > body.clientHeight;
      if (scrolls) {
        body.tabIndex = 0;
        body.setAttribute('role', 'region');
        body.setAttribute('aria-label', scrollLabel);
      } else {
        body.removeAttribute('tabindex');
        body.removeAttribute('role');
        body.removeAttribute('aria-label');
      }
    };
    refresh();
    const observer = new ResizeObserver(refresh);
    observer.observe(body);
    const mutations = new MutationObserver(refresh);
    mutations.observe(body, { subtree: true, childList: true, characterData: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [scrollLabel, children]);
  return <section ref={surface} className={`panel home-card ${className}`} data-home-card={card.id}
    data-home-size={card.size} aria-label={title}>
    {controls}
    {children && <div className="home-card-body" inert={!!controls}>{children}</div>}
  </section>;
}

export function HomeCardControls({ card, editor }: {
  card: HomeEntry & { id: HomeCardId }; editor: ReturnType<typeof useHomeEditor>;
}) {
  const T = useT(), W = T.homeEdit;
  const def = homeRegistry[card.id], title = def.title(T, card.options);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const visible = editor.visible(editor.layout ?? editor.seed);
  const index = visible.findIndex(entry => entry.id === card.id);
  const run = (action: () => void) => { setOpen(false); action(); };
  const target = editor.dragging?.target;
  const marker = target?.id === card.id ? `${target.axis}-${target.after ? 'after' : 'before'}` : undefined;
  return <div className="home-card-controls" data-home-drop={marker} data-home-grabbed={editor.dragging?.id === card.id || undefined}>
    <button type="button" className="btn ghost sm icon home-move" data-home-move aria-label={W.moveCard(title)}
      aria-describedby="home-move-help" aria-pressed={editor.move?.id === card.id}
      {...editor.handlePointer(card.id)}
      onKeyDown={event => editor.moveKeys(card.id, event)} onBlur={event => {
        if (event.relatedTarget && editor.move?.id === card.id) editor.cancelMove();
      }}><IconGrip /></button>
    <button ref={trigger} type="button" className="btn ghost sm icon home-card-menu" aria-label={W.editCard(title)}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><IconMore /></button>
    <Pop open={open} onClose={() => setOpen(false)} title={W.editCard(title)} triggerRef={trigger} floating align="right" className="home-card-pop">
      <div className="home-card-actions">
        <button type="button" className="btn ghost sm" disabled={index <= 0}
          onClick={() => run(() => editor.moveRelative(card.id, -1))}>{W.earlier}</button>
        <button type="button" className="btn ghost sm" disabled={index >= visible.length - 1}
          onClick={() => run(() => editor.moveRelative(card.id, 1))}>{W.later}</button>
        <fieldset>
          <legend>{W.size}</legend>
          {def.sizes.map(size => <label key={size}>
            <input type="radio" name={`home-size-${card.id}`} checked={card.size === size}
              onChange={() => run(() => editor.resize(card.id, size))} />{W.sizes[size]}
          </label>)}
        </fieldset>
        {def.OptionEditor && <fieldset className="home-card-options">
          <legend>{T.homeOptions.title}</legend>
          <def.OptionEditor options={card.options} update={options => editor.setOptions(card.id, options)} />
        </fieldset>}
        <button type="button" className="btn ghost sm" onClick={() => run(() => editor.hide(card.id))}>{W.hide}</button>
      </div>
    </Pop>
  </div>;
}
