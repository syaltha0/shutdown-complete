import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { HomeCardId, HomeEntry } from '../../lib/homeLayout';
import { useT } from '../../lib/i18n';
import { IconEyeOff, IconGripHorizontal, IconLeft, IconMore, IconRight } from '../Icons';
import { Pop } from '../Pop';
import type { useHomeEditor } from './HomeEditor';
import { homeRegistry } from './registry';

export function CardShell({ card, title, children, className = '', controls, scrollLabel, style }: {
  card: HomeEntry; title: string; children?: ReactNode; className?: string; controls?: ReactNode; scrollLabel?: string; style?: CSSProperties;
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
    data-home-size={card.size} data-home-rows={style?.gridRow ? String(style.gridRow).slice(-1) : undefined} aria-label={title} style={style}>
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
  return <div className="home-card-controls" data-home-drop={marker} data-home-grabbed={editor.dragging?.id === card.id || undefined} data-home-blocked={editor.blocked(card.id) || undefined}>
    <button type="button" className="btn ghost sm icon home-move" data-home-move aria-label={W.moveCard(title)}
      aria-describedby="home-move-help" aria-pressed={editor.move?.id === card.id}
      {...editor.handlePointer(card.id)}
      onKeyDown={event => editor.moveKeys(card.id, event)} onBlur={event => {
        if (event.relatedTarget && editor.move?.id === card.id) editor.cancelMove();
      }}><IconGripHorizontal /></button>
    <button ref={trigger} type="button" className="btn ghost sm icon home-card-menu" aria-label={W.editCard(title)}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><IconMore /></button>
    <Pop open={open} onClose={() => setOpen(false)} title={W.editCard(title)} triggerRef={trigger} floating follow align="right" className="home-card-pop">
      <div className="home-card-actions">
        {/* size: one tile per size, each drawing its shape on the 12-column grid */}
        <fieldset className="hca-section">
          <legend className="hca-label">{W.size}</legend>
          <div className="hca-sizes">
            {def.sizes.map(size => <label key={size} className="hca-size">
              <input type="radio" name={`home-size-${card.id}`} checked={card.size === size}
                onChange={() => editor.resize(card.id, size, true)} />
              <SizeShape size={size} /><span>{W.sizes[size]}</span>
            </label>)}
          </div>
        </fieldset>
        {def.OptionEditor && <fieldset className="hca-section home-card-options">
          <legend className="hca-label">{T.homeOptions.title}</legend>
          <def.OptionEditor options={card.options} update={options => editor.setOptions(card.id, options)} />
        </fieldset>}
        <div className="hca-section">
          <span className="hca-label" aria-hidden="true">{W.order}</span>
          <div className="hca-order">
            <button type="button" className="btn sm" disabled={index <= 0}
              onClick={() => run(() => editor.moveRelative(card.id, -1))}><IconLeft />{W.earlier}</button>
            <button type="button" className="btn sm" disabled={index >= visible.length - 1}
              onClick={() => run(() => editor.moveRelative(card.id, 1))}>{W.later}<IconRight /></button>
          </div>
        </div>
        <button type="button" className="btn ghost sm hca-hide" onClick={() => run(() => editor.hide(card.id))}><IconEyeOff />{W.hide}</button>
      </div>
    </Pop>
  </div>;
}

/** A size drawn small: the card's block on a row of the grid (a tall card two rows high). */
function SizeShape({ size }: { size: string }) {
  const width = size === 'wide' ? 28 : size === 'small' ? 7 : 14, height = size === 'tall' ? 18 : 8;
  return <svg className="hca-shape" viewBox="0 0 30 20" aria-hidden="true">
    <rect x="0.5" y="0.5" width="29" height="19" rx="2.5" fill="none" stroke="currentColor" strokeOpacity=".3" />
    <rect x="1" y="1" width={width} height={height} rx="1.5" fill="currentColor" />
  </svg>;
}
