import { SkHome } from '../components/Skeleton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flip, measure } from '../lib/motion';
import { useWholeRows } from './useWholeRows';
import { featureOn } from "../lib/model";
import { defaultHome, packHome, stockPlaces } from "../lib/homeLayout";
import { longDate } from "../lib/dates";
import { useOverviewData } from "../components/overview/data";
import "./Year.css";
import { ReviewPrompt } from "../components/ReviewPrompt";
import { CardShell, HomeCardControls } from "../components/overview/CardShell";
import { HomeGallery } from "../components/overview/HomeGallery";
import { useHomeEditor } from "../components/overview/HomeEditor";
import { homeRegistry } from "../components/overview/registry";

const stock = defaultHome();

/** The personal grid's columns at this width (they follow home.css: 12, 6 from 601 to 860 px, one below). */
function useHomeColumns() {
  const read = () => matchMedia('(max-width: 600px)').matches ? 1 : matchMedia('(max-width: 860px)').matches ? 6 : 12;
  const [cols, setCols] = useState(read);
  useEffect(() => {
    const queries = ['(max-width: 600px)', '(max-width: 860px)'].map(q => matchMedia(q));
    const update = () => setCols(read());
    for (const q of queries) q.addEventListener('change', update);
    return () => { for (const q of queries) q.removeEventListener('change', update); };
  }, []);
  return cols;
}

export function Home() {
  const data = useOverviewData();
  const { settings, T } = data;
  const W = T.homeEdit;
  const grid = useRef<HTMLDivElement>(null);
  const editor = useHomeEditor(grid);
  const { session, layout, future } = editor;
  // /?customize=1 (from Personalize) opens the editor once the layout has loaded; the query then leaves the address
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || session || editor.busy || !new URLSearchParams(location.search).has('customize')) return;
    opened.current = true;
    history.replaceState(history.state, '', location.pathname + location.hash);
    editor.start();
  }, [session, editor.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const cards = editor.visible(editor.preview ?? layout ?? (session ? editor.seed : stock));
  // a saved layout is packed into full rows, so it stays symmetric whatever the sizes and order
  const cols = useHomeColumns();
  const arranged = layout || editor.preview;
  // cards that only traded places keep the stock arrangement, which also fits the window
  const slots = arranged && cols === 12 ? stockPlaces(cards) : null;
  const places = arranged && !slots && cols > 1 ? packHome(cards, cols) : null;
  // the second row is a strip made for the day's line; another card in it gets a full row, and the page scrolls
  const strip = !slots || cards[2].id === 'timeline';
  const personal = !!layout && (!slots || !strip);
  // While a card is dragged the elements stay in their order and only `order` moves them: a card taken out of the page
  // and put back elsewhere loses the pointer that holds it, which ended the drag in mid-air.
  const held = editor.dragging ? editor.visible(layout ?? editor.seed).map(card => cards.find(x => x.id === card.id) ?? card) : cards;
  // while editing, cards glide to their new place when they move, change size or another card leaves or arrives
  const boxes = useRef<ReturnType<typeof measure>>(new Map());
  const arrangement = cards.map(card => `${card.id}:${card.size}:${places?.get(card.id)?.span ?? slots?.get(card.id) ?? ''}`).join(',');
  useLayoutEffect(() => {
    boxes.current = session ? flip(grid.current, 'data-home-card', boxes.current) : measure(grid.current, 'data-home-card');
  }, [arrangement, !!session, !!layout]); // eslint-disable-line react-hooks/exhaustive-deps
  useWholeRows(grid, '.b-open-row, .b-open-done li, .b-open-done > span', '.b-today-content');
  return (
    <>
      <div className="title-row home-title">
        <div><h1>{T.homeTitle}</h1><p className="sub">{longDate(data.t)}</p></div>
        {!session && <ReviewPrompt />}
        {session ? null : <div className="home-edit-actions">
          {future && <span className="muted">{W.future}</span>}
          {editor.busy && <span role="status">{T.save[editor.status]}</span>}
          {(editor.status === 'error' || editor.status === 'offline')
            && <button type="button" className="btn ghost sm" onClick={editor.retry}>{T.retry}</button>}
          <button ref={editor.customize} type="button" className="btn ghost sm" aria-disabled={future || editor.busy || undefined}
            onClick={() => { if (!editor.busy) editor.start(); }}>{W.customize}</button>
        </div>}
      </div>
      {/* editing: a bar slides in under the title and says so; the grid behind it changes to a work surface */}
      {session && <div className="home-edit-bar" role="group" aria-label={W.toolbar}>
        <div className="home-edit-bar-text"><strong>{W.editingTitle}</strong><span>{W.editingHint}</span></div>
        <div className="home-edit-actions">
          <button ref={editor.addCards} type="button" className="btn sm" onClick={() => editor.setGallery(true)}>{W.addCards}</button>
          <button type="button" className="btn ghost sm" disabled={!session.history.length} onClick={editor.undo}>{T.undo}</button>
          <button type="button" className="btn ghost sm" disabled={!session.layout} onClick={() => editor.apply()}>{W.reset}</button>
          <button type="button" className="btn ghost sm" disabled={editor.saving} onClick={editor.close}>{T.cancel}</button>
          <button type="button" className="btn primary sm" disabled={editor.saving || !!editor.move}
            onClick={() => void editor.save()}>{W.done}</button>
        </div>
      </div>}
      {session && editor.conflict && <div className="home-edit-conflict" role="status">
        <span>{W.changed}</span>
        <button type="button" className="btn sm" onClick={editor.reload}>{W.loadLatest}</button>
        <button type="button" className="btn sm" disabled={editor.saving || future} onClick={() => void editor.save(true)}>{W.replace}</button>
      </div>}
      <div
        ref={grid}
        className={`home overview bento ${personal || !strip ? 'home-personal' : 'home-default'}${strip ? '' : ' home-slots'}${session ? ' home-editing' : ''}${featureOn(settings, "habits") ? "" : " no-habits"}${data.ready ? "" : " is-loading"}`}
        aria-busy={data.ready ? undefined : true}
      >
        {held.map(card => {
          const order = cards.indexOf(card);
          const def = homeRegistry[card.id];
          const content = data.ready ? <def.Render key={card.id} {...data} options={def.normalizeOptions(card.options)} size={layout || session ? card.size : undefined} /> : <SkHome key={card.id} id={card.id} />;
          if (!layout && !session) return data.ready ? content : <section key={card.id} className={`panel ${card.id === 'today' ? 'b-open b-today' : def.className}`}>{content}</section>;
          const place = places?.get(card.id);
          return <CardShell key={card.id} card={card} title={def.title(T, card.options)} scrollLabel={layout ? def.title(T, card.options) : undefined}
            style={place || slots || session ? { ...(place && { gridColumn: `${place.at ? `${place.at.col} / ` : ''}span ${place.span}`, gridRow: `${place.at ? `${place.at.row} / ` : ''}span ${place.rows}` }), ...(slots && { gridArea: slots.get(card.id) }),
              ...(editor.dragging && { order }), ['--i' as string]: order } : undefined}
            className={arranged ? undefined : card.id === 'today' ? 'b-open b-today' : def.className}
            controls={session && <HomeCardControls card={card} editor={editor} />}>{content}</CardShell>;
        })}
        {!cards.length && <div className="empty home-empty">
          <p>{W.empty}</p>
          {!session && <button type="button" className="btn sm" disabled={editor.busy} onClick={() => editor.start(true)}>{W.addCards}</button>}
        </div>}
      </div>
      {session && <>
        <span id="home-move-help" className="sr-only">{W.moveHelp}</span>
        <span className="sr-only" role="status" aria-live="polite">{editor.announcement}</span>
        <HomeGallery open={editor.gallery} layout={layout ?? editor.seed} settings={settings} triggerRef={editor.addCards}
          onClose={() => editor.setGallery(false)} onShow={editor.show} />
      </>}
    </>
  );
}
